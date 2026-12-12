/* G track — 計算コア（UI非依存）
 * 座標系: ISO 8855 車両座標 x:前方 / y:左 / z:上。出力のGは [G] (= m/s² / 9.80665)
 *   Gx>0: 加速, Gx<0: 制動 / Gy>0: 左向きの加速度(=左旋回) / yaw>0: 左回り(上から見て反時計回り)
 * センサー生データ1サンプル = [t, fx,fy,fz, ux,uy,uz, wa,wb,wg]
 *   f: accelerationIncludingGravity(端末座標, m/s²)  u: acceleration(重力除去済, 端末座標)  w: rotationRate alpha,beta,gamma (deg/s)
 */
(function (root) {
  'use strict';
  const G0 = 9.80665, D2R = Math.PI / 180, NS = 10;

  // ---------- ベクトル ----------
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => Math.hypot(a[0], a[1], a[2]);
  const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const unit = a => { const n = norm(a); return n > 1e-9 ? scale(a, 1 / n) : [0, 0, 0]; };
  const mulRv = (R, v) => [dot(R[0], v), dot(R[1], v), dot(R[2], v)];

  // ---------- キャリブレーション ----------
  // 静止中の f の平均 f0 から上方向 z を決め、前方向 x は「端末の背面(-Z)方向」を水平面へ投影して仮決め。
  // 端末がほぼ水平(ダッシュボード置き)なら「端末の上端(+Y)方向」を前とする。prevX があればそれを優先(再0点合わせ時)。
  function calibFromRest(samples, invert, prevX) {
    const n = samples.length;
    if (n < 10) throw new Error('サンプル不足');
    const sg = invert ? -1 : 1;
    let f0 = [0, 0, 0], w0 = [0, 0, 0];
    for (const s of samples) { f0 = [f0[0] + s[1] * sg, f0[1] + s[2] * sg, f0[2] + s[3] * sg]; w0 = [w0[0] + s[8], w0[1] + s[9], w0[2] + s[7]]; }
    f0 = scale(f0, 1 / n); w0 = scale(w0, 1 / n); // w0: 端末軸(x,y,z)周りの角速度バイアス [deg/s]
    let v = 0;
    for (const s of samples) { const d = sub([s[1] * sg, s[2] * sg, s[3] * sg], f0); v += dot(d, d); }
    const std = Math.sqrt(v / n);
    const z = unit(f0);
    const proj = c => sub(c, scale(z, dot(c, z)));
    let x = null;
    if (prevX) { const p = proj(prevX); if (norm(p) > 0.3) x = unit(p); }
    if (!x) { const p = proj([0, 0, -1]); x = norm(p) > 0.35 ? unit(p) : unit(proj([0, 1, 0])); }
    const y = cross(z, x);
    return { R: [x, y, z], f0, w0, std, g: norm(f0), invert: !!invert, fwdMethod: prevX ? 'keep' : 'guess', time: Date.now() };
  }
  // 直進加速中のサンプルから前方向を確定
  function calibForward(calib, samples, minG) {
    const sg = calib.invert ? -1 : 1, z = calib.R[2];
    let h = [0, 0, 0], cnt = 0;
    for (const s of samples) {
      const d = sub([s[1] * sg, s[2] * sg, s[3] * sg], calib.f0);
      const hz = sub(d, scale(z, dot(d, z)));
      if (norm(hz) > (minG || 0.08) * G0) { h = [h[0] + hz[0], h[1] + hz[1], h[2] + hz[2]]; cnt++; }
    }
    if (cnt < 15) return null;
    const x = unit(h), y = cross(z, x);
    return Object.assign({}, calib, { R: [x, y, z], fwdMethod: 'accel', fwdCount: cnt, time: Date.now() });
  }
  // 取付け角(表示用): 端末の各軸と車両軸のなす角
  function calibAngles(c) {
    const z = c.R[2];
    const tilt = Math.acos(Math.min(1, Math.abs(z[2]))) / D2R; // 端末画面法線と鉛直のなす角
    return { tiltDeg: tilt, std: c.std / G0, g: c.g };
  }

  // ---------- ローパスフィルタ ----------
  // type: none | iir1(1次RC) | bw2(2次バターワース, 双一次変換+プリワープ) | ma(移動平均, -3dB≈0.443fs/N)
  function makeFilter(type, fc, fs) {
    fc = Math.min(fc, 0.45 * fs);
    if (type === 'iir1') {
      const a = 1 - Math.exp(-2 * Math.PI * fc / fs); let y = NaN;
      return { step: x => (y = isNaN(y) ? x : y + a * (x - y)), reset() { y = NaN; } };
    }
    if (type === 'bw2') {
      const K = Math.tan(Math.PI * fc / fs), q = Math.SQRT2, nrm = 1 / (1 + q * K + K * K);
      const b0 = K * K * nrm, b1 = 2 * b0, b2 = b0, a1 = 2 * (K * K - 1) * nrm, a2 = (1 - q * K + K * K) * nrm;
      let x1 = NaN, x2, y1, y2;
      return {
        step(x) {
          if (isNaN(x1)) { x1 = x2 = y1 = y2 = x; }
          const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
          x2 = x1; x1 = x; y2 = y1; y1 = y; return y;
        }, reset() { x1 = NaN; }
      };
    }
    if (type === 'ma') {
      const N = Math.max(1, Math.round(0.443 * fs / fc)); const buf = []; let s = 0;
      return { N, step(x) { buf.push(x); s += x; if (buf.length > N) s -= buf.shift(); return s / buf.length; }, reset() { buf.length = 0; s = 0; } };
    }
    return { step: x => x, reset() { } };
  }
  // ゼロ位相(前向き→後ろ向き)。位相遅れ0、振幅特性は2乗
  function filtfilt(arr, type, fc, fs) {
    if (type === 'none') return Float64Array.from(arr);
    const n = arr.length, out = new Float64Array(n);
    let f = makeFilter(type, fc, fs);
    for (let i = 0; i < n; i++) out[i] = f.step(arr[i]);
    f = makeFilter(type, fc, fs);
    for (let i = n - 1; i >= 0; i--) out[i] = f.step(out[i]);
    if (type === 'ma') { // 移動平均は群遅延(N-1)/2を前後で相殺済み
    }
    return out;
  }

  // ---------- 信号処理パイプライン ----------
  // mode: raw = R·(f−f0) （0点合わせのみ。路面勾配/カント/ロールの重力成分を含む: a_meas = a + g·sinφ）
  //       A   = R·u （OSのセンサフュージョンで重力除去した加速度。姿勢推定の誤差に依存）
  //       B   = raw − b,  b = LPF(raw − a_kin)  a_kin: Gx→dV/dt, Gy→V·γ （GPS車速とヨーレートによる相補補正）
  class Processor {
    constructor(calib, set) {
      this.c = calib; this.s = set; this.fs = set.fsHint || 60; this.fsN = 0; this.lastT = NaN;
      this.sx = set.flipX ? -1 : 1; this.sy = set.flipY ? -1 : 1; this.sw = set.flipYaw ? -1 : 1;
      this.uSign = set.uSign || 0; this.uAcc = 0;
      this.bx = 0; this.by = 0; this.bOk = false;
      this.acc = this._newAcc(); this.prevFix = null;
      this.v = 0; this.vGps = NaN; this.tFix = -1e9;
      this.wb = [0, 0, 0];
      this.filt = null; this._mkFilt();
    }
    _newAcc() { return { n: 0, ax: 0, ay: 0, w: 0 }; }
    _mkFilt() {
      const t = this.s.filter || 'none', fc = this.s.fc || 5;
      this.filt = ['ax', 'ay', 'az', 'yaw'].map(() => makeFilter(t, fc, this.fs)); this.filtFs = this.fs;
    }
    gps(fx) { // fx: {t, spd(m/s|null), lat, lon}
      const p = this.prevFix, a = this.acc;
      const spd = fx.spd != null && fx.spd >= 0 ? fx.spd : NaN;
      if (p && !isNaN(spd) && !isNaN(p.spd) && a.n > 3) {
        const dt = fx.t - p.t, Vm = (spd + p.spd) / 2;
        if (dt > 0.2 && dt < 2.5 && Vm > (this.s.bVmin || 5)) {
          const k = 1 - Math.exp(-dt * 2 * Math.PI * (this.s.bfc || 0.1));
          const axk = (spd - p.spd) / dt / G0, ayk = Vm * (a.w / a.n) / G0;
          const ex = a.ax / a.n - axk, ey = a.ay / a.n - ayk, lim = 0.25;
          this.bx += k * (Math.max(-lim, Math.min(lim, ex)) - this.bx);
          this.by += k * (Math.max(-lim, Math.min(lim, ey)) - this.by);
          this.bOk = true;
        }
      }
      this.prevFix = { t: fx.t, spd }; this.acc = this._newAcc();
      if (!isNaN(spd)) {
        this.v = this.tFix < fx.t - 3 ? spd : this.v + 0.75 * (spd - this.v);
        if (spd < 0.3) this.v = spd;
        this.vGps = spd; this.tFix = fx.t;
      }
    }
    step(s) { // s: 生データ配列(長さ10)、t[s]
      const t = s[0], c = this.c, sg = c.invert ? -1 : 1;
      const dt = isNaN(this.lastT) ? 0 : t - this.lastT; this.lastT = t;
      if (dt > 0.001 && dt < 0.2) {
        this.fs = this.fsN < 50 ? (this.fs * this.fsN + 1 / dt) / (this.fsN + 1) : this.fs * 0.995 + 0.005 / dt; this.fsN++;
        if (Math.abs(this.fs - this.filtFs) / this.filtFs > 0.15) this._mkFilt();
      }
      const f = [s[1] * sg, s[2] * sg, s[3] * sg];
      const d = sub(f, c.f0);
      const raw = mulRv(c.R, d);
      // u(重力除去)の符号はOS実装依存のため、f−f0 との相関で自動判定
      const hasU = !isNaN(s[4]);
      let u = hasU ? [s[4], s[5], s[6]] : null;
      if (u && Math.hypot(d[0], d[1], d[2]) > 0.8) { this.uAcc += dot(u, d); }
      const us = this.uSign || (this.uAcc < 0 ? -1 : 1);
      // ヨーレート: 端末角速度(x,y,z)=(beta,gamma,alpha) を上方向へ射影
      const w = [(s[8] - c.w0[0]) * D2R, (s[9] - c.w0[1]) * D2R, (s[7] - c.w0[2]) * D2R];
      let yaw = dot(c.R[2], w) * this.sw;
      let ax, ay, az;
      if (this.s.mode === 'A' && u) { const a = mulRv(c.R, scale(u, us)); ax = a[0]; ay = a[1]; az = a[2]; }
      else { ax = raw[0]; ay = raw[1]; az = raw[2]; }
      ax = ax / G0 * this.sx; ay = ay / G0 * this.sy; az = az / G0;
      const rx = ax, ry = ay;
      if (this.s.mode === 'B') { ax -= this.bx; ay -= this.by; }
      const A = this.acc; A.n++; A.ax += rx; A.ay += ry; A.w += yaw;
      // 車速: GPS車速(1Hz程度)の間を加速度積分で補間
      // 停止判定: 直近のGPS車速<0.5m/s の間は、明確な発進加速(>0.05G)が無い限り積分しない(ドリフト防止)
      if (dt > 0 && dt < 0.2 && t - this.tFix < 3) {
        if (this.vGps < 0.5 && this.v < 0.5 && ax < 0.05) this.v = Math.max(0, Math.min(this.v, this.vGps));
        else this.v = Math.max(0, this.v + ax * G0 * dt);
      }
      const F = this.filt;
      const o = { t, ax: F[0].step(ax), ay: F[1].step(ay), az: F[2].step(az), yaw: F[3].step(yaw), v: this.v };
      o.G = Math.hypot(o.ax, o.ay);
      return o;
    }
  }

  // u符号を記録全体から判定
  function detectUSign(samples, calib) {
    const sg = calib.invert ? -1 : 1; let acc = 0;
    for (let i = 0; i < samples.length; i += NS) {
      if (isNaN(samples[i + 4])) continue;
      const d = sub([samples[i + 1] * sg, samples[i + 2] * sg, samples[i + 3] * sg], calib.f0);
      if (norm(d) > 0.8) acc += samples[i + 4] * d[0] + samples[i + 5] * d[1] + samples[i + 6] * d[2];
    }
    return acc < 0 ? -1 : 1;
  }

  // 記録1本を一括処理。zeroPhase=trueなら処理後にfiltfilt
  function processRun(run, set) {
    const S = run.samples, n = Math.floor(S.length / NS), gps = run.gps || [];
    let fs = 60;
    if (n > 20) { const dts = []; for (let i = 1; i < Math.min(n, 2000); i++) dts.push(S[i * NS] - S[(i - 1) * NS]); dts.sort((a, b) => a - b); const m = dts[dts.length >> 1]; if (m > 0) fs = 1 / m; }
    const zp = set.zeroPhase && set.filter !== 'none';
    const ps = Object.assign({}, set, { fsHint: fs, uSign: detectUSign(S, run.calib), filter: zp ? 'none' : set.filter });
    const P = new Processor(run.calib, ps);
    const o = { n, fs, t: new Float64Array(n), ax: new Float64Array(n), ay: new Float64Array(n), az: new Float64Array(n), yaw: new Float64Array(n), v: new Float64Array(n), G: new Float64Array(n) };
    let gi = 0; const s = new Array(NS);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < NS; k++) s[k] = S[i * NS + k];
      while (gi < gps.length && gps[gi].t <= s[0]) P.gps(gps[gi++]);
      const r = P.step(s);
      o.t[i] = r.t; o.ax[i] = r.ax; o.ay[i] = r.ay; o.az[i] = r.az; o.yaw[i] = r.yaw; o.v[i] = r.v;
    }
    if (zp) for (const k of ['ax', 'ay', 'az', 'yaw']) o[k] = filtfilt(o[k], set.filter, set.fc, fs);
    for (let i = 0; i < n; i++) o.G[i] = Math.hypot(o.ax[i], o.ay[i]);
    o.bias = { bx: P.bx, by: P.by, ok: P.bOk }; o.uSign = ps.uSign;
    return o;
  }

  // ---------- 補間・検索 ----------
  function bisect(arr, x) { let lo = 0, hi = arr.length - 1; if (hi < 0) return -1; if (x <= arr[0]) return 0; if (x >= arr[hi]) return hi; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (arr[m] <= x) lo = m; else hi = m; } return lo; }
  function gpsAt(gps, t) { // 位置を線形補間
    if (!gps.length) return null;
    let lo = 0, hi = gps.length - 1;
    if (t <= gps[0].t) return gps[0]; if (t >= gps[hi].t) return gps[hi];
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (gps[m].t <= t) lo = m; else hi = m; }
    const a = gps[lo], b = gps[hi], k = (t - a.t) / (b.t - a.t);
    return { t, lat: a.lat + (b.lat - a.lat) * k, lon: a.lon + (b.lon - a.lon) * k, alt: a.alt, hdg: bearing(a, b), acc: a.acc, spd: a.spd };
  }

  // ---------- 地理 ----------
  const RE = 6371008.8;
  function dist(a, b) { const p1 = a.lat * D2R, p2 = b.lat * D2R, dp = p2 - p1, dl = (b.lon - a.lon) * D2R; const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2; return 2 * RE * Math.asin(Math.sqrt(h)); }
  function bearing(a, b) { const p1 = a.lat * D2R, p2 = b.lat * D2R, dl = (b.lon - a.lon) * D2R; const y = Math.sin(dl) * Math.cos(p2), x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl); return (Math.atan2(y, x) / D2R + 360) % 360; }
  // 局所平面(m)
  function toXY(o, p) { return [(p.lon - o.lon) * D2R * RE * Math.cos(o.lat * D2R), (p.lat - o.lat) * D2R * RE]; }

  // ---------- FFT ----------
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]];[im[i], im[j]] = [im[j], im[i]]; } }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }
  // 不等間隔→等間隔(fs)へ線形補間、平均除去、Hann窓、片側振幅スペクトル(窓補正済み: 正弦波振幅Aがピーク≈A)
  // win: 'hann'(周波数分解能重視) | 'flattop'(振幅精度重視, スカロッピング損失<0.1dB)
  function winFn(win, k, m) {
    const p = 2 * Math.PI * k / (m - 1);
    if (win === 'flattop') return 0.21557895 - 0.41663158 * Math.cos(p) + 0.277263158 * Math.cos(2 * p) - 0.083578947 * Math.cos(3 * p) + 0.006947368 * Math.cos(4 * p);
    if (win === 'rect') return 1;
    return 0.5 - 0.5 * Math.cos(p);
  }
  function spectrum(t, x, i0, i1, fs, win) {
    const T0 = t[i0], T1 = t[i1];
    // サンプル間隔のばらつき(変動係数)が10%未満なら補間せずそのまま使う(線形補間は sinc²(f/fs) の減衰を生む)
    let sd = 0, md = 0, cnt = i1 - i0;
    if (cnt < 16) return null;
    for (let i = i0 + 1; i <= i1; i++) md += t[i] - t[i - 1];
    md /= cnt; for (let i = i0 + 1; i <= i1; i++) sd += (t[i] - t[i - 1] - md) ** 2; sd = Math.sqrt(sd / cnt);
    const direct = sd / md < 0.10;
    let y, m;
    if (direct) { m = cnt + 1; fs = 1 / md; y = Float64Array.from(x.subarray ? x.subarray(i0, i1 + 1) : x.slice(i0, i1 + 1)); }
    else {
      m = Math.floor((T1 - T0) * fs) + 1; y = new Float64Array(m); let j = i0;
      for (let k = 0; k < m; k++) { const tk = T0 + k / fs; while (j < i1 - 1 && t[j + 1] < tk) j++; const a = t[j], b = t[j + 1]; const r = b > a ? Math.max(0, Math.min(1, (tk - a) / (b - a))) : 0; y[k] = x[j] + (x[j + 1] - x[j]) * r; }
    }
    let N = 1; while (N < m) N <<= 1;
    const re = new Float64Array(N), im = new Float64Array(N);
    let mean = 0; for (let k = 0; k < m; k++) mean += y[k]; mean /= m;
    let wsum = 0;
    for (let k = 0; k < m; k++) { const w = winFn(win, k, m); re[k] = (y[k] - mean) * w; wsum += w; }
    fft(re, im);
    const half = N / 2, f = new Float64Array(half), a = new Float64Array(half);
    for (let k = 0; k < half; k++) { f[k] = k * fs / N; a[k] = 2 * Math.hypot(re[k], im[k]) / wsum; }
    return { f, a, N, m, fs, df: fs / N, dur: T1 - T0, direct };
  }
  function peaks(sp, nPk, fmin) {
    const r = [];
    for (let k = 1; k < sp.a.length - 1; k++) if (sp.f[k] >= (fmin || 0.2) && sp.a[k] > sp.a[k - 1] && sp.a[k] >= sp.a[k + 1]) r.push({ f: sp.f[k], a: sp.a[k] });
    return r.sort((p, q) => q.a - p.a).slice(0, nPk || 3);
  }

  // ---------- 区間計測 ----------
  const KMH = 3.6;
  function crossT(t, v, i, lvl) { const a = v[i - 1], b = v[i]; return b === a ? t[i] : t[i - 1] + (lvl - a) / (b - a) * (t[i] - t[i - 1]); }
  function integ(t, v, t0, t1) { let s = 0; const i0 = Math.max(1, bisect(t, t0)), i1 = bisect(t, t1); for (let i = i0; i <= i1 && i < t.length; i++) { const a = Math.max(t[i - 1], t0), b = Math.min(t[i], t1); if (b > a) s += (v[i - 1] + v[i]) / 2 * (b - a); } return s; }
  // def: {type:'acc'|'dec', from, to}(km/h)。v[m/s]
  function speedIntervals(d, def) {
    const t = d.t, v = d.v, n = t.length, res = [], stop = 1 / KMH; // 1km/h未満を停止
    const lo = def.type === 'acc' ? def.from : def.to, hi = def.type === 'acc' ? def.to : def.from;
    const L = lo / KMH, H = hi / KMH;
    let i = 1;
    while (i < n) {
      if (def.type === 'acc') {
        // 開始: from=0 → 停止(<1km/h)から動き出した瞬間 / それ以外 → fromを上向きに通過
        let t0 = null;
        for (; i < n; i++) {
          if (lo === 0 ? (v[i - 1] < stop && v[i] >= stop) : (v[i - 1] < L && v[i] >= L)) { t0 = lo === 0 ? t[i - 1] : crossT(t, v, i, L); break; }
        }
        if (t0 == null) break;
        let t1 = null;
        for (i++; i < n; i++) {
          if (v[i] < (lo === 0 ? stop * 0.5 : L - 2 / KMH)) break;
          if (v[i - 1] < H && v[i] >= H) { t1 = crossT(t, v, i, H); break; }
        }
        if (t1 != null) res.push({ t0, t1, dt: t1 - t0, dist: integ(t, v, t0, t1) });
      } else {
        let t0 = null;
        for (; i < n; i++) if (v[i - 1] > H && v[i] <= H) { t0 = crossT(t, v, i, H); break; }
        if (t0 == null) break;
        let t1 = null;
        const tgt = lo === 0 ? stop : L;
        for (i++; i < n; i++) {
          if (v[i] > H + 2 / KMH) break;
          if (v[i - 1] > tgt && v[i] <= tgt) { t1 = crossT(t, v, i, tgt); break; }
        }
        if (t1 != null) res.push({ t0, t1, dt: t1 - t0, dist: integ(t, v, t0, t1) });
      }
      i++;
    }
    for (const r of res) { const i0 = bisect(t, r.t0), i1 = bisect(t, r.t1); let s = 0, c = 0; for (let k = i0; k <= i1; k++) { s += d.ax[k]; c++; } r.meanGx = c ? s / c : 0; }
    return res;
  }
  // ゲート通過: GPS軌跡の各線分でゲート点への最近接点を求め、距離 ≤ 許容半径なら通過(時刻は線分内で線形補間)
  function gatePasses(gps, gate, radius) {
    const res = []; let last = -1e9;
    for (let i = 1; i < gps.length; i++) {
      const a = gps[i - 1], b = gps[i]; if (b.t - a.t > 5) continue;
      const P = toXY(a, b), G = toXY(a, gate);
      const L2 = P[0] * P[0] + P[1] * P[1]; if (L2 < 0.01) continue;
      const k = Math.max(0, Math.min(1, (G[0] * P[0] + G[1] * P[1]) / L2));
      const dd = Math.hypot(G[0] - k * P[0], G[1] - k * P[1]);
      if (dd <= radius) { const tt = a.t + k * (b.t - a.t); if (tt - last > 5) { res.push({ t: tt, miss: dd }); last = tt; } else if (dd < res[res.length - 1].miss) { res[res.length - 1] = { t: tt, miss: dd }; last = tt; } }
    }
    return res;
  }
  function sectionTimes(d, gps, A, B, radius) {
    const pa = gatePasses(gps, A, radius), pb = A === B ? pa : gatePasses(gps, B, radius), res = [];
    for (const p of pa) { const q = pb.find(x => x.t > p.t + 1); if (!q) continue; res.push({ t0: p.t, t1: q.t, dt: q.t - p.t, dist: integ(d.t, d.v, p.t, q.t), miss: Math.max(p.miss, q.miss) }); }
    return { res, pa: pa.length, pb: pb.length };
  }

  // ---------- 整合チェック ----------
  // GPS 1区間ごとに平均した Gx, Gy, γ と、GPS由来の dV/dt, V·γ, −dψ/dt(進行方位の変化率, 左回り正) を比較
  function consistency(d, gps) {
    const rows = [];
    for (let k = 1; k < gps.length - 1; k++) {
      const a = gps[k - 1], b = gps[k], c = gps[k + 1];
      if (!(b.t - a.t < 2.5 && c.t - b.t < 2.5)) continue;
      const va = a.spd, vb = b.spd; if (va == null || vb == null || va < 0 || vb < 0) continue;
      const Vm = (va + vb) / 2; if (Vm < 5) continue;
      const i0 = bisect(d.t, a.t), i1 = bisect(d.t, b.t); if (i1 - i0 < 3) continue;
      let sx = 0, sy = 0, sw = 0; for (let i = i0; i < i1; i++) { sx += d.ax[i]; sy += d.ay[i]; sw += d.yaw[i]; }
      const n = i1 - i0, w = sw / n;
      const d1 = dist(a, b), d2 = dist(b, c);
      let psi = NaN; if (d1 > 3 && d2 > 3) { let dpsi = bearing(b, c) - bearing(a, b); dpsi = ((dpsi + 540) % 360) - 180; psi = -dpsi * D2R / ((c.t - a.t) / 2); }
      // ヨーの比較は方位変化と同じ時間窓（a-b中点〜b-c中点）で平均する
      const j0 = bisect(d.t, (a.t + b.t) / 2), j1 = bisect(d.t, (b.t + c.t) / 2); let sw2 = 0; for (let i = j0; i < j1; i++) sw2 += d.yaw[i]; const w2 = j1 > j0 ? sw2 / (j1 - j0) : w;
      rows.push({ ax: sx / n, ay: sy / n, w, w2, dvdt: (vb - va) / (b.t - a.t) / G0, vw: Vm * w / G0, psi });
    }
    const corr = (X, Y) => { const n = X.length; if (n < 5) return { r: NaN, n }; let mx = 0, my = 0; for (let i = 0; i < n; i++) { mx += X[i]; my += Y[i]; } mx /= n; my /= n; let sxx = 0, syy = 0, sxy = 0; for (let i = 0; i < n; i++) { const p = X[i] - mx, q = Y[i] - my; sxx += p * p; syy += q * q; sxy += p * q; } const slope = sxx > 0 ? sxy / sxx : NaN; let e = 0; for (let i = 0; i < n; i++) { const r = Y[i] - (my + slope * (X[i] - mx)); e += r * r; } return { r: sxy / Math.sqrt(sxx * syy), n, slope, icpt: my - slope * mx, rms: Math.sqrt(e / n), bias: my - mx }; };
    const R = rows.filter(r => !isNaN(r.psi));
    const cYaw = corr(R.map(r => r.psi), R.map(r => r.w2));
    const cX = corr(rows.map(r => r.dvdt), rows.map(r => r.ax));
    const cY = corr(rows.map(r => r.vw), rows.map(r => r.ay));
    const sg = c => isNaN(c.r) || Math.abs(c.r) < 0.3 ? 0 : Math.sign(c.r);
    // need: 各出力に掛けるべき符号(1=そのまま, -1=反転, 0=判定不能)。Gy は V·γ との比較なので γ の符号を正してから判定
    const ny = sg(cYaw), nyS = sg(cY);
    return { rows, cYaw, cX, cY, need: { yaw: ny, x: sg(cX), y: ny ? nyS * ny : nyS } };
  }

  // ---------- 軌跡の平滑化 ----------
  // GPS(約1Hz)の点列を、時間で媒介変数化した3次エルミート補間（接線=前後点の差分速度）で hz[Hz] の滑らかな曲線にする
  function smoothPath(gps, hz) {
    hz = hz || 5; const n = gps.length, out = { t: [], lat: [], lon: [], hdg: [], dist: [] };
    if (n < 2) return out;
    const o = gps[0], kx = RE * Math.cos(o.lat * D2R) * D2R, ky = RE * D2R;
    const P = gps.map(g => [(g.lon - o.lon) * kx, (g.lat - o.lat) * ky]);
    const tan = i => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dt = gps[b].t - gps[a].t; return dt > 0 && dt < 6 ? [(P[b][0] - P[a][0]) / dt, (P[b][1] - P[a][1]) / dt] : [0, 0]; };
    let px = null, py = null, dsum = 0;
    const push = (t, x, y, hx, hy, dt) => { if (px != null) dsum += Math.hypot(x - px, y - py); px = x; py = y; out.t.push(t); out.lat.push(o.lat + y / ky); out.lon.push(o.lon + x / kx); out.hdg.push(Math.hypot(hx, hy) / (dt || 1) > 2 ? (Math.atan2(hx, hy) / D2R + 360) % 360 : (out.hdg.length ? out.hdg[out.hdg.length - 1] : 0)); out.dist.push(dsum); };
    for (let i = 0; i < n - 1; i++) {
      const a = gps[i], b = gps[i + 1], dt = b.t - a.t; if (!(dt > 0)) continue;
      const A = P[i], B = P[i + 1];
      const lin = dt > 5; const m0 = lin ? [0, 0] : tan(i), m1 = lin ? [0, 0] : tan(i + 1);
      const steps = Math.max(1, Math.round(dt * hz));
      for (let k = 0; k < steps; k++) {
        const s = k / steps, s2 = s * s, s3 = s2 * s;
        const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
        const x = lin ? A[0] + (B[0] - A[0]) * s : h00 * A[0] + h10 * dt * m0[0] + h01 * B[0] + h11 * dt * m1[0];
        const y = lin ? A[1] + (B[1] - A[1]) * s : h00 * A[1] + h10 * dt * m0[1] + h01 * B[1] + h11 * dt * m1[1];
        const d00 = 6 * s2 - 6 * s, d10 = 3 * s2 - 4 * s + 1, d01 = -6 * s2 + 6 * s, d11 = 3 * s2 - 2 * s;
        const hx = lin ? B[0] - A[0] : d00 * A[0] + d10 * dt * m0[0] + d01 * B[0] + d11 * dt * m1[0];
        const hy = lin ? B[1] - A[1] : d00 * A[1] + d10 * dt * m0[1] + d01 * B[1] + d11 * dt * m1[1];
        push(a.t + s * dt, x, y, hx, hy, dt);
      }
    }
    const L = P[n - 1]; push(gps[n - 1].t, L[0], L[1], 0, 0, 1);
    return out;
  }
  root.Core = { G0, NS, D2R, dot, cross, norm, unit, mulRv, calibFromRest, calibForward, calibAngles, makeFilter, filtfilt, Processor, processRun, detectUSign, bisect, gpsAt, dist, bearing, toXY, fft, spectrum, peaks, speedIntervals, gatePasses, sectionTimes, consistency, integ, smoothPath };
  if (typeof module !== 'undefined') module.exports = root.Core;
})(typeof window !== 'undefined' ? window : globalThis);
