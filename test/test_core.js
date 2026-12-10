// 計算コアの数値検証: node test/test_core.js
const C = require('../core.js'), S = require('../sim.js');
const NS = C.NS;
function gen(sec, opt) {
  const sim = S.createSim(opt), run = { samples: [], gps: [], truth: [] };
  let t = 0;
  while (t < sec) {
    const dt = 1 / 60 * (0.97 + 0.06 * Math.random()); t += dt;
    const o = sim.step(dt);
    run.samples.push(o.t, ...o.f, ...o.u, ...o.w);
    run.truth.push(o.truth);
    if (o.gps) run.gps.push(Object.assign({ t: o.t }, o.gps));
  }
  run.sim = sim; return run;
}
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const run = gen(400);
const n = run.samples.length / NS;
const rows = i => run.samples.slice(i * NS, i * NS + NS);
// 1) 静止キャリブ(最初の2秒)
const rest = []; for (let i = 0; i < 120; i++) rest.push(rows(i));
let cal = C.calibFromRest(rest, false);
console.log('static std[G]=', (cal.std / C.G0).toFixed(4), ' |f0|=', cal.g.toFixed(3));
// 真の取付け行列との比較
const M = run.sim.st.M; // 車両←端末
const angErr = (a, b) => Math.acos(Math.min(1, C.dot(a, b))) * 180 / Math.PI;
console.log('x軸誤差(推定) deg=', angErr(cal.R[0], M[0]).toFixed(2), ' z軸誤差 deg=', angErr(cal.R[2], M[2]).toFixed(2));
ok(angErr(cal.R[2], M[2]) < 1.0, 'z軸(上)が1°以内');
// 2) 前方向キャリブ(発進加速 3〜8秒)
const acc = []; for (let i = 0; i < n; i++) { const tt = run.samples[i * NS]; if (tt > 3.2 && tt < 9) acc.push(rows(i)); }
const cal2 = C.calibForward(cal, acc, 0.08);
console.log('x軸誤差(加速キャリブ後) deg=', angErr(cal2.R[0], M[0]).toFixed(2), ' 使用点数', cal2.fwdCount);
ok(angErr(cal2.R[0], M[0]) < angErr(cal.R[0], M[0]) && angErr(cal2.R[0], M[0]) < 3, '加速キャリブで前方向が改善(3°以内)');
run.calib = cal2;
// 3) モード別の誤差
const base = { filter: 'none', fc: 5, zeroPhase: false, bfc: 0.1 };
const truthAt = i => run.truth[i];
for (const mode of ['raw', 'A', 'B']) {
  const d = C.processRun(run, Object.assign({}, base, { mode }));
  let ex = 0, ey = 0, c = 0, ey2 = 0, c2 = 0, eyaw = 0;
  for (let i = 0; i < d.n; i++) {
    const tr = truthAt(i); if (d.t[i] < 60) continue;
    ex += (d.ax[i] - tr.ax) ** 2; ey += (d.ay[i] - tr.ay) ** 2; eyaw += (d.yaw[i] - tr.yaw) ** 2; c++;
    if (tr.ay > 0.4) { ey2 += d.ay[i] - tr.ay; c2++; }
  }
  console.log(`mode ${mode}: RMS Gx=${Math.sqrt(ex / c).toFixed(4)}G  Gy=${Math.sqrt(ey / c).toFixed(4)}G  旋回中Gyの平均誤差=${(ey2 / c2).toFixed(4)}G  yaw RMS=${Math.sqrt(eyaw / c).toFixed(4)}rad/s  bias=${JSON.stringify(d.bias)}`);
  if (mode === 'raw') var rawEy = ey2 / c2;
  if (mode === 'B') ok(Math.abs(ey2 / c2) < Math.abs(rawEy), 'モードBで旋回中のロール/バンク誤差が減少');
}
// 4) ローパス特性(正弦波の通過振幅)
for (const ty of ['iir1', 'bw2', 'ma']) {
  const amp = f0 => { const F = C.makeFilter(ty, 5, 60); let mx = 0; for (let i = 0; i < 1200; i++) { const y = F.step(Math.sin(2 * Math.PI * f0 * i / 60)); if (i > 600) mx = Math.max(mx, Math.abs(y)); } return mx; };
  console.log(`${ty}: 1Hz=${amp(1).toFixed(3)} 5Hz(fc)=${amp(5).toFixed(3)} 12Hz=${amp(12).toFixed(3)}`);
  ok(Math.abs(amp(5) - 0.707) < 0.08, `${ty} のfcで約-3dB`);
}
// 5) FFT: Gz の12Hzと1.3Hz
const dz = C.processRun(run, Object.assign({}, base, { mode: 'raw' }));
const i0 = C.bisect(dz.t, 60), i1 = C.bisect(dz.t, 180);
const sp = C.spectrum(dz.t, dz.az, i0, i1, 60);
const pk = C.peaks(sp, 3, 0.5);
console.log('FFT peaks', pk.map(p => p.f.toFixed(2) + 'Hz/' + p.a.toFixed(4) + 'G').join(', '));
ok(pk.some(p => Math.abs(p.f - 12) < 0.1), '12Hz を検出(Hann)');
const spF = C.spectrum(dz.t, dz.az, i0, i1, 60, 'flattop'), pkF = C.peaks(spF, 3, 0.5);
console.log('FFT flattop', pkF.map(p => p.f.toFixed(2) + 'Hz/' + p.a.toFixed(4) + 'G').join(', '));
ok(pkF.some(p => Math.abs(p.f - 12) < 0.15 && Math.abs(p.a - 0.03) < 0.003), 'フラットトップ窓で12Hz振幅0.03Gを±10%以内');
ok(pk.some(p => Math.abs(p.f - 1.3) < 0.1), '1.3Hz を検出');
// 6) 区間計測(真値と比較)
const d = C.processRun(run, Object.assign({}, base, { mode: 'B' }));
const tv = { t: d.t, v: Float64Array.from(run.truth.map(x => x.v)), ax: d.ax };
for (const def of [{ type: 'acc', from: 0, to: 100 }, { type: 'dec', from: 100, to: 0 }, { type: 'acc', from: 60, to: 100 }]) {
  const r = C.speedIntervals(d, def), rt = C.speedIntervals(tv, def);
  console.log(JSON.stringify(def), '推定', r.map(x => x.dt.toFixed(2) + 's/' + x.dist.toFixed(1) + 'm').join(' '), ' 真値', rt.map(x => x.dt.toFixed(2) + 's/' + x.dist.toFixed(1) + 'm').join(' '));
  ok(r.length === rt.length && r.every((x, k) => Math.abs(x.dt - rt[k].dt) < 0.35), `${def.from}→${def.to} の時間誤差 0.35s以内`);
}
// 7) ゲート(スタート地点から250m先の直線上) ラップ
const sim = run.sim, c = Math.cos(34.8 * Math.PI / 180);
const gate = { lat: 34.8, lon: 137.4 + 250 / (6371008.8 * c) / (Math.PI / 180) };
const sec = C.sectionTimes(d, run.gps, gate, gate, 15);
// 真のラップ: s が 250 を通過する時刻
const passT = []; for (let i = 1; i < run.truth.length; i++) { const a = run.truth[i - 1], b = run.truth[i]; const sa = (a.s % sim.L), sb = (b.s % sim.L); if (sa < 250 && sb >= 250 && b.s - a.s < 10) passT.push(run.samples[i * NS]); }
const tl = []; for (let k = 1; k < passT.length; k++) tl.push(passT[k] - passT[k - 1]);
console.log('ラップ 推定', sec.res.map(x => x.dt.toFixed(2)).join(' '), ' 真値', tl.map(x => x.toFixed(2)).join(' '));
ok(sec.res.length === tl.length && sec.res.every((x, k) => Math.abs(x.dt - tl[k]) < 0.3), 'ラップ誤差 0.3s以内(GPS 1Hz, ノイズ1.2m)');
// 8) 整合チェック(正しい符号 / 意図的に反転)
const cc = C.consistency(d, run.gps);
console.log('整合 yaw r=', cc.cYaw.r.toFixed(3), ' Gx r=', cc.cX.r.toFixed(3), ' Gy r=', cc.cY.r.toFixed(3), ' Gy傾き', cc.cY.slope.toFixed(3), ' バイアス', cc.cY.icpt.toFixed(4), ' need', JSON.stringify(cc.need));
ok(cc.need.yaw === 1 && cc.need.x === 1 && cc.need.y === 1, '正しい符号を判定');
const dInv = C.processRun(Object.assign({}, run, { calib: Object.assign({}, cal2, { invert: true, f0: cal2.f0.map(x => -x) }) }), Object.assign({}, base, { mode: 'raw' }));
// invert誤り相当: f0 反転で z が下向き → x, yaw が反転するはず
const cc2 = C.consistency(dInv, run.gps);
console.log('符号誤り時 need', JSON.stringify(cc2.need));
// 9) ゼロ位相フィルタの遅れ
const F1 = C.processRun(run, Object.assign({}, base, { mode: 'B', filter: 'bw2', fc: 2, zeroPhase: false }));
const F2 = C.processRun(run, Object.assign({}, base, { mode: 'B', filter: 'bw2', fc: 2, zeroPhase: true }));
const lag = (D) => { let best = 0, bv = -1; for (let L = 0; L < 30; L++) { let s = 0; for (let i = 3600; i < 20000; i++) s += D.ax[i + L] * run.truth[i].ax; if (s > bv) { bv = s; best = L; } } return best / 60; };
console.log('2Hz BW2 遅れ: 片方向', lag(F1).toFixed(3), 's  ゼロ位相', lag(F2).toFixed(3), 's');
ok(lag(F2) < 0.02, 'ゼロ位相で遅れ≈0');
// 10) センサー符号が仕様と逆の端末(fとuを反転)を invert=false で処理 → yaw と x の反転を検出できるか
{
  const r2 = { samples: run.samples.slice(), gps: run.gps };
  for (let i = 0; i < r2.samples.length; i += NS) for (const k of [1, 2, 3, 4, 5, 6]) r2.samples[i + k] *= -1;
  const rr = []; for (let i = 0; i < 120; i++) rr.push(r2.samples.slice(i * NS, i * NS + NS));
  r2.calib = C.calibFromRest(rr, false);
  const dd = C.processRun(r2, { mode: 'raw', filter: 'none' });
  const c3 = C.consistency(dd, r2.gps);
  console.log('逆符号端末 need', JSON.stringify(c3.need));
  ok(c3.need.yaw === -1 && c3.need.x === -1 && c3.need.y === 1, '逆符号端末で yaw と Gx の反転を検出');
  r2.calib = C.calibFromRest(rr, true);
  const c4 = C.consistency(C.processRun(r2, { mode: 'raw', filter: 'none' }), r2.gps);
  ok(c4.need.yaw === 1 && c4.need.x === 1 && c4.need.y === 1, 'invert=true で正常');
}
