/* G track — デモ用 走行シミュレータ
 * オーバルコース(直線500m×2 + R70mの半円×2)を周回し、3周ごとに停止。
 * スマホは縦置き・背面が前方・15°上向き・5°右向きに取付けた想定で、W3C仕様の符号で端末座標のセンサー値を生成する。
 * 車体ロール 4°/G・ピッチ 2°/G・コーナーのバンク 2°・12Hz振動・1.3Hzの上下動・ノイズを含む。
 */
(function (root) {
  'use strict';
  const G = 9.80665, D2R = Math.PI / 180;
  function rotX(a) { const c = Math.cos(a), s = Math.sin(a); return [[1, 0, 0], [0, c, -s], [0, s, c]]; }
  function rotY(a) { const c = Math.cos(a), s = Math.sin(a); return [[c, 0, s], [0, 1, 0], [-s, 0, c]]; }
  function rotZ(a) { const c = Math.cos(a), s = Math.sin(a); return [[c, -s, 0], [s, c, 0], [0, 0, 1]]; }
  const mm = (A, B) => A.map((r, i) => [0, 1, 2].map(j => A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j]));
  const mv = (A, v) => A.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const tr = A => [0, 1, 2].map(i => [0, 1, 2].map(j => A[j][i]));

  function createSim(opt) {
    opt = Object.assign({ lat0: 34.80, lon0: 137.40, seed: 1, mountYawDeg: 5, mountPitchDeg: -15 }, opt || {});
    let seed = opt.seed; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const gauss = () => { let u = 0, v = 0; while (u === 0) u = rnd(); v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    // --- コース ---
    const Ls = 500, Rc = 70, Lc = Math.PI * Rc, L = 2 * Ls + 2 * Lc, LAPS = 3, LL = L * LAPS;
    const kappa = s => { s = ((s % L) + L) % L; return (s >= Ls && s < Ls + Lc) || s >= 2 * Ls + Lc ? 1 / Rc : 0; };
    function pose(s) { // 局所座標(m, 東・北)と方位(rad, 東=0, 左回り正)
      s = ((s % L) + L) % L;
      if (s < Ls) return [s, 0, 0];
      if (s < Ls + Lc) { const a = (s - Ls) / Rc; return [Ls + Rc * Math.sin(a), Rc - Rc * Math.cos(a), a]; }
      if (s < 2 * Ls + Lc) { const d = s - Ls - Lc; return [Ls - d, 2 * Rc, Math.PI]; }
      const a = (s - 2 * Ls - Lc) / Rc; return [-Rc * Math.sin(a), Rc + Rc * Math.cos(a), Math.PI + a];
    }
    // --- 許容速度(後ろ向きパス: 制動0.6G, 横0.55G, 最高120km/h, 3周目終わりで停止) ---
    const ds = 1, NSg = Math.ceil(LL / ds) + 1, vAllow = new Float64Array(NSg);
    for (let i = 0; i < NSg; i++) { const k = kappa(i * ds); vAllow[i] = Math.min(120 / 3.6, k > 0 ? Math.sqrt(0.55 * G / k) : 1e9); }
    vAllow[NSg - 1] = 0;
    for (let i = NSg - 2; i >= 0; i--) vAllow[i] = Math.min(vAllow[i], Math.sqrt(vAllow[i + 1] ** 2 + 2 * 0.6 * G * ds));
    const vA = s => vAllow[Math.max(0, Math.min(NSg - 1, Math.round(s / ds)))];
    // --- 取付け ---
    const M0 = [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]; // 列=端末x,y,z を車両座標で表したもの: 端末x→右(-y), y→上(+z), z→後(-x)
    const M = mm(rotZ(-opt.mountYawDeg * D2R), mm(rotY(opt.mountPitchDeg * D2R), M0)); // 車両←端末
    const Mt = tr(M);
    // --- 状態 ---
    let stopping = false, t = 0, s = 0, v = 0, ax = 0, hold = 3, lap = 0, gpsT = 0.5, rollP = 0, pitchP = 0;
    const st = { M };
    function step(dt) {
      t += dt;
      let axCmd;
      if (hold > 0) { hold -= dt; axCmd = 0; v = 0; ax = 0; }
      else if (stopping) { // 停止直前は一定減速で止める
        ax = -0.35 * G; v = Math.max(0, v + ax * dt); s += v * dt;
        if (v === 0) { ax = 0; s = 0; hold = 4; lap += LAPS; stopping = false; }
      } else {
        const aAcc = 0.42 * G * Math.max(0.15, 1 - v / 42);
        const vt = Math.min(v + aAcc * dt, vA(s + v * 0.3));
        axCmd = (vt - v) / dt;
        ax += (axCmd - ax) * Math.min(1, dt / 0.12);
        v = Math.max(0, v + ax * dt); s += v * dt;
        if (s > LL - 25 && v < 2.5) stopping = true;
      }
      const k = kappa(s), ay = v * v * k, yaw = v * k;
      const bank = 0; // カント無し(ロールの影響だけを見る)
      const roll = (4 * D2R) * (ay / G) - bank, pitch = -(2 * D2R) * (ax / G);
      const rollRate = (roll - rollP) / dt, pitchRate = (pitch - pitchP) / dt; rollP = roll; pitchP = pitch;
      const Rb = mm(rotY(pitch), rotX(roll)); // 車体←水平
      const Rbt = tr(Rb);
      const vib = v > 1 ? 0.03 * Math.sin(2 * Math.PI * 12 * t) + 0.02 * Math.sin(2 * Math.PI * 1.3 * t) : 0.002 * Math.sin(2 * Math.PI * 30 * t);
      const aLevel = [ax, ay, vib * G];
      const fBody = mv(Rbt, [aLevel[0], aLevel[1], aLevel[2] + G]);
      const uBody = mv(Rbt, aLevel);
      const n = () => gauss() * 0.012 * G;
      const f = mv(Mt, fBody).map(x => x + n());
      const u = mv(Mt, uBody).map(x => x + n() * 0.6);
      const wv = mv(Mt, [rollRate, pitchRate, yaw]).map(x => (x + gauss() * 0.004) / D2R); // deg/s
      const out = { t, f, u, w: [wv[2], wv[0], wv[1]], truth: { ax: ax / G, ay: ay / G, yaw, v, s, lap: lap + Math.floor(s / L) } };
      if (t >= gpsT) {
        gpsT += 1;
        const p = pose(s), c = Math.cos(opt.lat0 * D2R);
        const e = p[0] + gauss() * 1.2, nn = p[1] + gauss() * 1.2;
        const hdg = ((90 - p[2] / D2R) % 360 + 360) % 360;
        out.gps = { lat: opt.lat0 + nn / 6371008.8 / D2R, lon: opt.lon0 + e / (6371008.8 * c) / D2R, alt: 68 + gauss() * 0.5, spd: Math.max(0, v + gauss() * 0.08), hdg: v > 1 ? hdg : null, acc: 4 };
      }
      return out;
    }
    return { step, st, L, Ls, Rc, lapLen: L, start: (() => { const c = Math.cos(opt.lat0 * D2R); return { lat: opt.lat0, lon: opt.lon0 }; })() };
  }
  root.GSim = { createSim };
  if (typeof module !== 'undefined') module.exports = root.GSim;
})(typeof window !== 'undefined' ? window : globalThis);
