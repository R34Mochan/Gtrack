/* G track — 画面・センサー・記録・解析 */
{
'use strict';
const VER = '1.12.0';
const $ = id => document.getElementById(id);
const C = window.Core, G0 = C.G0, NS = C.NS;
const DPR = Math.min(window.devicePixelRatio || 1, 3);
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nowAbs = () => performance.timeOrigin + performance.now();
const pad = (n, w = 2) => String(Math.floor(n)).padStart(w, '0');
const fmtDT = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const fmtEl = s => { s = Math.max(0, s); return `${pad(s / 60)}:${pad(s % 60)}.${pad((s * 100) % 100)}`; };
const f2 = (x, d = 2) => (isFinite(x) ? x : 0).toFixed(d);

// ================= 設定 =================
const DEF = {
  maxG: 0.4, trailLen: 14, showPeak: true,
  ch: { gx: true, gy: true, yaw: true, spd: true, gz: false, G: false }, showMax: true,
  gch: { gx: true, gy: true, yaw: true, yacc: false, gz: false, G: false, spd: true }, yawUnit: 'deg', gzMax: 0.5, yawMaxDeg: 30, autoRange: false,
  mode: 'B', bfc: 0.1, filter: 'bw2', fc: 2, zeroPhase: true,
  invert: 'auto', flipX: false, flipY: false, flipYaw: false,
  trigThr: 0.3, trigStop: 0.1, trigHold: 5, trigPre: 5, trigMaxMin: 30,
  wakeLock: true, geocode: true,
  intervals: [{ type: 'acc', from: 0, to: 100 }, { type: 'dec', from: 100, to: 0 }],
  gates: [], sections: [], gateR: 15,
  markersOn: false, markerLabels: '段差,異音,振動,その他',
  tiles: 'apple', follow: true, trackColor: 'G', trkGMax: 0, trkProg: true, recMode: 'manual', sv: 3, playSpan: 0,
  mapHeadUp: true, layoutPlay: 'mg', hdgTau: 0.8,
  carColor: '#0a3d9e', carIri: false, carBody: 'ztune', cust: { recolor: false, color: '#0a3d9e', iri: false, paint: [], rot: 0, flip: false }, power: 'normal', liveTrail: false, rimColor: '#ffffff', car3d: true, carSize: 'fixed', carPx: 64,
  col: { G: '#f0a868', gx: '#e6c86e', gy: '#ef6b6b', gz: '#86d0c8', yaw: '#8fd19e', yacc: '#f0964f', spd: '#6cc6d9' },
  vehicle: '', condition: '',
  layout: 'mbg', sizes: {},
  span: 30, spdMax: 120, playRate: 1
};
let S = Object.assign({}, DEF);
try { const s = JSON.parse(localStorage.getItem('gtrack.settings') || '{}'); S = Object.assign({}, DEF, s); S.col = Object.assign({}, DEF.col, s.col || {}); if (!s.sv || s.sv < 3) { S.tiles = 'apple'; S.trackColor = 'G'; } if (!s.sv || s.sv < 4) { S.carColor = DEF.carColor; }
  if (!s.sv || s.sv < 5) { S.col = Object.assign({}, DEF.col); if (!s.fc || s.fc === 5) S.fc = 2; }
  // v6: 数値バーと波形の表示項目・表示レンジを一本化
  if (!s.sv || s.sv < 6) { const hv = s.hv || {}, gc = s.gch || {}; S.ch = Object.assign({}, DEF.ch); for (const k in S.ch) if (k in hv || k in gc) S.ch[k] = !!(hv[k] || gc[k]); if (s.showGz) S.ch.gz = true; S.trkGMax = 0; S.sv = 6; }
  // v7: 数値バーと波形のチェックを再び別々に（v6で共通だった設定をそのまま両方へ）
  if (!s.sv || s.sv < 7) { S.gch = Object.assign({}, DEF.gch, S.ch || {}); S.sv = 7; }
  // v8: 純正風を廃止。自分のモデルの色は Z-tune と別設定にし、最初は元の色のまま
  if (!s.sv || s.sv < 8) { if (S.carBody !== 'custom') S.carBody = 'ztune'; S.cust = Object.assign({}, DEF.cust, S.cust || {}, { recolor: false }); S.sv = 8; }
  S.ch = Object.assign({}, DEF.ch, S.ch); delete S.ch.yacc; S.gch = Object.assign({}, DEF.gch, S.gch); S.col = Object.assign({}, DEF.col, S.col); } catch (e) { }
const saveS = () => { try { localStorage.setItem('gtrack.settings', JSON.stringify(S)); } catch (e) { } };
const procSet = () => ({ mode: S.mode, bfc: S.bfc, filter: S.filter, fc: S.fc, zeroPhase: S.zeroPhase, flipX: S.flipX, flipY: S.flipY, flipYaw: S.flipYaw });
const trkGMax = () => S.trkGMax > 0 ? S.trkGMax : S.maxG; // 0 = Gボールの最大Gと同じ
const invertNow = () => S.invert === 'on' ? true : S.invert === 'off' ? false : IOS;

// ================= UI小物 =================
let toastT;
function toast(m, ms = 2400) { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }
function dlg(msg, btns, html) {
  return new Promise(res => {
    $('dlgMsg').innerHTML = (msg ? `<div>${esc(msg)}</div>` : '') + (html || '');
    $('dlgBtns').innerHTML = btns.map((b, i) => `<button class="btn ${b.c || ''}" data-i="${i}">${esc(b.t)}</button>`).join('');
    $('dlg').classList.remove('hidden');
    $('dlgBtns').onclick = e => { const i = e.target.dataset.i; if (i == null) return; const b = btns[+i]; const extra = b.read ? b.read() : undefined; $('dlg').classList.add('hidden'); res(extra !== undefined ? extra : b.v); };
  });
}
function openSheet(title, html, after) { $('sheetTitle').textContent = title; $('sheetBody').innerHTML = html; $('sheet').classList.remove('hidden'); $('sheetBody').scrollTop = 0; if (after) after($('sheetBody')); }
function closeSheet() { $('sheet').classList.add('hidden'); $('sheetBody').innerHTML = ''; state.trail = []; if (state.phase !== 'start') { layout(); } }
$('sheetClose').onclick = closeSheet;

// ================= IndexedDB =================
const DB = {
  db: null,
  open() { return new Promise((res, rej) => { if (this.db) return res(this.db); const r = indexedDB.open('gtrack', 1); r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('runs', { keyPath: 'id' }); const c = d.createObjectStore('chunks', { keyPath: ['runId', 'seq'] }); c.createIndex('runId', 'runId'); }; r.onsuccess = () => { this.db = r.result; res(this.db); }; r.onerror = () => rej(r.error); }); },
  async tx(stores, mode, fn) { const d = await this.open(); return new Promise((res, rej) => { const t = d.transaction(stores, mode); let out; Promise.resolve(fn(t)).then(v => out = v); t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); },
  req: r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }),
  putRun(m) { return this.tx(['runs'], 'readwrite', t => t.objectStore('runs').put(m)); },
  putChunk(c) { return this.tx(['chunks'], 'readwrite', t => t.objectStore('chunks').put(c)); },
  listRuns() { return this.tx(['runs'], 'readonly', t => this.req(t.objectStore('runs').getAll())); },
  async getRun(id) {
    return this.tx(['runs', 'chunks'], 'readonly', async t => {
      const meta = await this.req(t.objectStore('runs').get(id));
      const chunks = await this.req(t.objectStore('chunks').index('runId').getAll(id));
      chunks.sort((a, b) => a.seq - b.seq);
      let n = 0; for (const c of chunks) n += c.s.length;
      const samples = new Float64Array(n); let o = 0; const gps = [], markers = [];
      for (const c of chunks) { samples.set(c.s, o); o += c.s.length; gps.push(...(c.g || [])); markers.push(...(c.m || [])); }
      return { meta, samples, gps, markers, calib: meta && meta.calib };
    });
  },
  delRun(id) { return this.tx(['runs', 'chunks'], 'readwrite', async t => { t.objectStore('runs').delete(id); const keys = await this.req(t.objectStore('chunks').index('runId').getAllKeys(id)); for (const k of keys) t.objectStore('chunks').delete(k); }); }
};

// ================= 状態 =================
const state = {
  phase: 'start', sensors: false, demo: false, calib: null, proc: null, t0: 0,
  last: { ax: 0, ay: 0, az: 0, yaw: 0, v: 0, G: 0, t: 0 }, gpsLast: null, gpsCnt: 0,
  live: { t: [], ax: [], ay: [], az: [], yaw: [], v: [], G: [] },
  trail: [], peak: newPeak(), pre: [], preG: [],
  rec: null, auto: false, quiet: null, collector: null,
  play: null, wake: null, frame: 0
};
function newPeak() { return { bins: new Float32Array(72), brake: 0, acc: 0, left: 0, right: 0, up: 0, down: 0 }; }
function addPeak(P, ax, ay, az) {
  const g = Math.hypot(ax, ay), a = Math.atan2(ax, ay); const k = ((Math.round(a / (Math.PI * 2) * 72) % 72) + 72) % 72;
  if (g > P.bins[k]) P.bins[k] = g;
  if (-ax > P.brake) P.brake = -ax; if (ax > P.acc) P.acc = ax; if (ay > P.left) P.left = ay; if (-ay > P.right) P.right = -ay;
  if (az > P.up) P.up = az; if (-az > P.down) P.down = -az;
}
try { const c = JSON.parse(localStorage.getItem('gtrack.calib') || 'null'); if (c && c.R) state.calib = c; } catch (e) { }

// ================= レイアウト =================
const LAYOUTS = [['mbg', '地図+G+波形'], ['bg', 'G+波形'], ['mb', '地図+G'], ['mg', '地図+波形'], ['b', 'Gのみ'], ['g', '波形のみ'], ['m', '地図のみ'], ['gb', '波形+G']];
const PANE = { m: $('pMap'), b: $('pBall'), g: $('pGraph') };
const DEFSZ = { m: 1.4, b: 2, g: 1.15 };
const LAY = () => state.phase === 'play' ? S.layoutPlay : S.layout; // 計測中と再生中で別々の表示モード
function layout() {
  const P = $('panes'), keys = LAY().split('');
  P.querySelectorAll('.split').forEach(e => e.remove());
  for (const k in PANE) PANE[k].classList.toggle('hidden', !keys.includes(k));
  const sz = S.sizes[LAY()] || {};
  keys.forEach((k, i) => {
    const el = PANE[k]; P.appendChild(el); el.style.flexGrow = sz[k] || DEFSZ[k];
    if (i < keys.length - 1) { const sp = document.createElement('div'); sp.className = 'split'; sp.innerHTML = '<i></i>'; sp.dataset.a = k; sp.dataset.b = keys[i + 1]; P.insertBefore(sp, el.nextSibling); bindSplit(sp); }
  });
  if (keys.includes('m')) { ensureMap(); if (mapOK && state.phase === 'play' && state.play && !state.play.drawn) drawPlayTrack(); }
  if (mapOK) setTimeout(() => GMap.resize(), 60);
  dialCache = null;
}
function bindSplit(sp) {
  const h = sp.firstChild;
  h.onpointerdown = e => {
    e.preventDefault(); h.setPointerCapture(e.pointerId);
    const A = PANE[sp.dataset.a], B = PANE[sp.dataset.b], ha = A.clientHeight, hb = B.clientHeight, ga = +A.style.flexGrow, gb = +B.style.flexGrow, y0 = e.clientY, tot = ga + gb;
    h.onpointermove = ev => { const na = Math.max(60, Math.min(ha + hb - 60, ha + ev.clientY - y0)); A.style.flexGrow = tot * na / (ha + hb); B.style.flexGrow = tot * (ha + hb - na) / (ha + hb); dialCache = null; if (sp.dataset.a === 'm' || sp.dataset.b === 'm') GMap.resize(); };
    h.onpointerup = () => { h.onpointermove = null; const keys = LAY().split(''); S.sizes[LAY()] = Object.fromEntries(keys.map(k => [k, +PANE[k].style.flexGrow])); saveS(); GMap.resize(); };
  };
}

// ================= ツールバー =================
function bigState() {
  const r = state.rec && !state.rec.paused;
  if (S.recMode === 'manual') return r ? ['b-rec', '停止'] : ['b-idle', '記録開始'];
  if (r) return ['b-rec', '停止'];
  return state.auto ? ['b-arm', '待機をやめる'] : ['b-aidle', '自動待機'];
}
function bar() {
  const B = $('bar');
  $('recStrip').classList.toggle('hidden', state.phase !== 'live'); $('peakBtn').classList.toggle('hidden', state.phase === 'play'); $('seek').classList.toggle('hidden', state.phase !== 'play');
  if (state.phase === 'play') {
    const p = state.play;
    B.innerHTML = `<button data-a="edit">データ</button><button data-a="first">|&lt;</button><button data-a="rew">&lt;&lt;</button><button data-a="pp">${p && p.playing ? '❚❚' : '▶'}</button><button data-a="ff">&gt;&gt;</button><button data-a="last">&gt;|</button><button data-a="mode">モード</button><button data-a="opt">設定</button>`; B.className = 'play';
  } else {
    const [cls, cap] = bigState();
    B.innerHTML = `<button data-a="edit">データ</button><button data-a="zero">0G合わせ</button><button data-a="big" id="bigBtn" class="${cls}"><span class="ring"><i></i></span><small>${cap}</small></button><button data-a="mode">モード</button><button data-a="opt">設定</button>`; B.className = '';
  }
  document.querySelectorAll('#rsSeg button').forEach(b => b.classList.toggle('sel', b.dataset.m === S.recMode));
}
$('bar').onclick = async e => {
  const a = e.target.closest('button')?.dataset.a; if (!a) return;
  const p = state.play;
  if (a === 'edit') return runsSheet();
  if (a === 'opt') return optSheet();
  if (a === 'mode') return modeSheet();
  if (a === 'big') {
    const rec = state.rec && !state.rec.paused;
    if (S.recMode === 'manual') return rec ? stopRec('手動停止') : startRec(false);
    if (rec) { state.auto = false; await stopRec('手動停止'); toast('保存して自動待機を終了しました'); return bar(); }
    if (!state.calib) return toast('先に0点合わせをしてください');
    state.auto = !state.auto; toast(state.auto ? `自動待機を開始：${S.trigThr}Gを超えると記録します` : '自動待機をやめました'); return bar();
  }
  if (a === 'zero') return calibFlow(false);
  if (!p) return;
  const T = p.d.t, t0 = T[0], t1 = T[p.d.n - 1];
  if (a === 'first') p.t = t0; if (a === 'last') p.t = t1;
  if (a === 'rew') p.t = Math.max(t0, p.t - 5); if (a === 'ff') p.t = Math.min(t1, p.t + 5);
  if (a === 'pp') { if (p.t >= t1) p.t = t0; p.playing = !p.playing; p.lastF = performance.now(); bar(); }
  updMapPlay(true);
};
// 記録モード切替（手動 / 自動）
$('rsSeg').onclick = async e => {
  const m = e.target.dataset.m; if (!m || m === S.recMode) return;
  if (state.rec && !state.rec.paused) { const ok = await dlg('記録中です。停止して保存してから切り替えますか？', [{ t: '停止して切替', v: 1 }, { t: 'キャンセル', v: 0, c: 'g' }]); if (!ok) return; await stopRec('モード切替'); }
  S.recMode = m; state.auto = false; saveS(); bar();
  toast(m === 'manual' ? '手動記録：ボタンで開始・停止' : '自動記録：ボタンで待機を開始');
};
// 記録状態の帯（いま何をしているかを常に文章で表示）
let stripKey = '';
function recStrip() {
  const R = state.rec, rec = R && !R.paused, el = rec ? fmtEl((nowAbs() - R.t0) / 1000).slice(0, 5) : '';
  let cls = 'idle', txt;
  if (state.savedMsg && Date.now() < state.savedMsg.until && !rec) { cls = 'saved'; txt = state.savedMsg.txt; }
  else if (!state.calib) { cls = 'warn'; txt = '0点合わせが未設定です（0点ボタン）'; }
  else if (rec && R.auto) { cls = 'rec'; txt = `自動記録中 ${el}（${S.trigHold}秒静かになると自動保存）`; }
  else if (rec) { cls = 'rec'; txt = `記録中 ${el}／停止で保存`; }
  else if (S.recMode === 'auto' && state.auto) { cls = 'arm'; txt = `待機中：${S.trigThr}G超で記録開始`; }
  else if (S.recMode === 'auto') { txt = '自動記録オフ／下のボタンで待機'; }
  else { txt = '記録していません／赤いボタンで開始'; }
  const k = cls + txt; if (k !== stripKey) { stripKey = k; $('recStrip').className = cls + (state.phase === 'live' ? '' : ' hidden'); $('rsTxt').textContent = txt; }
  const bb = $('bigBtn'); if (bb) { const [c, cap] = bigState(); if (bb.className !== c) { bb.className = c; bb.querySelector('small').textContent = cap; } }
}

// ================= 地図 =================
// 発熱・電池対策: 画面の更新回数と地図の解像度（eco=省電力 / normal=標準 / high=なめらか）
const POWER = { eco: { fps: 15, pr: 1.5 }, normal: { fps: 30, pr: 2 }, high: { fps: 60, pr: 3 } };
const pw = () => POWER[S.power] || POWER.normal;
function applyPower() { if (mapOK) GMap.setPixelRatio(Math.min(window.devicePixelRatio || 1, pw().pr)); }
let follow = S.follow, mapOK = false, liveLL = [];
// 走った軌跡: 記録中は常に表示、記録していない時は設定（S.liveTrail、最初はオフ）
const liveShown = () => (S.liveTrail || !!state.rec) ? liveLL : [];
function updLive() { if (mapOK && state.phase === 'live') GMap.setLive(liveShown()); }
const carImg = () => { try { return localStorage.getItem('gtrack.carimg') || ''; } catch (e) { return ''; } };
function ensureMap() {
  if (mapOK) return;
  mapOK = GMap.init('map', { pixelRatio: Math.min(window.devicePixelRatio || 1, pw().pr), style: S.tiles, carColor: S.carColor, carImg: carImg(), onClick: ll => seekByMap(ll.lat, ll.lng), onDrag: () => setFollow(false) });
  if (mapOK) { GMap.setGates(S.gates, S.gateR); GMap.setLive(liveShown()); start3D(); }
}
// 3D車両（three.js）。読み込み完了までは2Dアイコンを表示
const car3dOpts = () => ({ body: S.carBody, cust: S.cust, paint: S.carColor, iri: !!S.carIri, rim: S.rimColor, size: S.carSize, px: S.carPx });
// 前回、自分のモデルの読み込み中にアプリごと止まっていたら知らせる（iPhoneのメモリ不足対策）
function checkCustCrash() {
  let m = null; try { m = JSON.parse(localStorage.getItem('gtrack.custStage') || 'null'); localStorage.removeItem('gtrack.custStage'); } catch (e) { }
  if (!m || !m.s) return;
  const [kind, s] = m.s.split(':'), STG = { read: 'ファイルの読み込み', unzip: 'zipの展開', parse: '3D形状の解析', tex: 'テクスチャの読み込み', fit: '向き・大きさ合わせ', save: '端末への保存' };
  let msg = `前回、自分のモデルの「${STG[s] || s}」の途中でアプリが止まりました。iPhoneのメモリが足りなかった可能性があります。`;
  if (kind === 'load' && S.carBody === 'custom') { S.carBody = 'ztune'; saveS(); msg += ' 繰り返し止まらないよう、使うモデルをR34 Z-tuneに戻しました。'; }
  setTimeout(() => dlg(msg, [{ t: 'OK', v: 1 }]), 800);
}
function start3D() {
  if (!window.Car3D) { window.addEventListener('car3d-ready', start3D, { once: true }); return; }
  checkCustCrash();
  Car3D.onState((s, p) => {
    const m = $('car3dMsg');
    if (s === 'loading') { m.textContent = `3D車両を読み込み中… ${p || 0}%`; m.classList.remove('hidden'); }
    else if (s === 'ready') { m.classList.add('hidden'); GMap.set2D(!S.car3d); }
    else { m.textContent = '3D車両を読み込めませんでした（2Dで表示）'; m.classList.remove('hidden'); setTimeout(() => m.classList.add('hidden'), 4000); GMap.set2D(true); }
  });
  Car3D.enable(S.car3d, car3dOpts()); if (!S.car3d || !Car3D.isReady()) GMap.set2D(true); else GMap.set2D(false);
}
$('pitchBtn').onclick = () => { if (!mapOK) return; const on = GMap.getPitch() < 10; GMap.pitch(on ? 55 : 0); $('pitchBtn').textContent = on ? '2D' : '3D'; };
function setTiles() { if (mapOK) GMap.setStyle(S.tiles); }
function drawGates() { if (mapOK) GMap.setGates(S.gates, S.gateR); }
function setCar(lat, lon, hdg) { if (mapOK) GMap.setCar(lat, lon, hdg); }
// ---- 車の表示位置と向き（毎フレーム）----
// 向き: 目標方位へ一次遅れ（時定数 S.hdgTau 秒）で近づける。低速（7km/h未満）では方位を更新しない
// 位置: 計測中は最後のGPS点から車速×経過時間で先読みし（GPSは約1秒ごと）、0.25秒の一次遅れで滑らかにつなぐ
const view = { lat: null, lon: null, hdg: null, tgtHdg: null, lastTs: 0, lastPlayT: null };
const wrap180 = a => ((a + 540) % 360) - 180;
function setFollow(on) { follow = on; $('locBtn').classList.toggle('on', on); if (on) view.lastTs = 0; }
function mapTick(ts) {
  if (!mapOK) return;
  const dt = view.lastTs ? Math.min(0.5, (ts - view.lastTs) / 1000) : 1; view.lastTs = ts;
  let lat, lon, tgt = view.tgtHdg, snap = false;
  if (state.phase === 'play' && state.play) {
    const p = state.play, q = posAt(p, p.t); if (!q) return;
    lat = q.lat; lon = q.lon; tgt = q.hdg;
    if (view.lastPlayT == null || Math.abs(p.t - view.lastPlayT) > 2) snap = true; view.lastPlayT = p.t;
  } else {
    const g = state.gpsLast; if (!g) return; view.lastPlayT = null;
    const el = Math.min(1.5, Math.max(0, (nowAbs() - state.gpsLastAbs) / 1000)), v = state.last.v || 0, h = (view.tgtHdg ?? 0) * Math.PI / 180;
    const d = v > 1 ? v * el : 0;
    lat = g.lat + d * Math.cos(h) / 111320; lon = g.lon + d * Math.sin(h) / (111320 * Math.cos(g.lat * Math.PI / 180));
  }
  if (tgt == null) tgt = view.hdg ?? 0;
  if (view.hdg == null || snap) view.hdg = tgt; else view.hdg = (view.hdg + wrap180(tgt - view.hdg) * (1 - Math.exp(-dt / Math.max(0.05, S.hdgTau))) + 360) % 360;
  if (view.lat == null || snap || state.phase === 'play') { view.lat = lat; view.lon = lon; }
  else { const k = 1 - Math.exp(-dt / 0.25); view.lat += (lat - view.lat) * k; view.lon += (lon - view.lon) * k; }
  GMap.setCar(view.lat, view.lon, view.hdg);
  if (follow) GMap.view(view.lat, view.lon, S.mapHeadUp ? view.hdg : 0, S.mapHeadUp ? 0.3 : 0);
}
$('locBtn').onclick = () => { setFollow(true); toast(S.mapHeadUp ? '自車に追従（進行方向が上）' : '自車に追従（北が上）', 1500); };
$('hdgBtn').onclick = () => { S.mapHeadUp = !S.mapHeadUp; saveS(); updHdgBtn(); if (!S.mapHeadUp && mapOK) GMap.view(view.lat ?? 35.68, view.lon ?? 139.76, 0, 0); };
function updHdgBtn() { $('hdgBtn').textContent = S.mapHeadUp ? '進行↑' : '北↑'; }
// 軌跡の色分けに使える項目（max: 真っ赤になる値。Gの系統は表示レンジの「Gの最大値」と連動）
const TRKC = {
  G: { name: '合成G', unit: 'G', max: () => trkGMax() }, gy: { name: '横G（左右の大きさ）', unit: 'G', max: () => trkGMax() },
  gx: { name: '前後G', unit: 'G', max: () => trkGMax(), signed: true }, spd: { name: '車速', unit: 'km/h', max: () => S.spdMax },
  yaw: { name: 'ヨーレート（大きさ）', unit: '°/s', max: () => S.yawMaxDeg * (S.yawUnit === 'rad' ? Math.PI / 180 : 1) },
  gz: { name: '上下G（大きさ）', unit: 'G', max: () => S.gzMax }, none: { name: '', unit: '', max: () => 1 }
};
const TRK_OPTS = [['G', '合成G: 青=0 → 赤=高G'], ['gy', '横G: 青=0 → 赤=高G（左右とも）'], ['gx', '前後G: 赤=減速 / 黄=0 / 緑=加速'], ['speed', '車速: 青=低速 → 赤=高速'], ['yaw', 'ヨーレート: 青=0 → 赤=大'], ['gz', '上下G: 青=0 → 赤=大'], ['none', '単色']];
// 発散型: -1=赤（減速） → 0=黄 → +1=緑（加速）
function rampDiv(x) { x = Math.max(-1, Math.min(1, x)); const a = [255, 59, 48], m = [245, 210, 58], g = [46, 204, 64]; const [p, q, k] = x < 0 ? [m, a, -x] : [m, g, x]; return '#' + p.map((c, j) => Math.round(c + (q[j] - c) * k).toString(16).padStart(2, '0')).join(''); }
// 色: 青(低) → 水色 → 緑 → 黄 → 赤(高)
const RAMP = [[0, [43, 108, 255]], [0.25, [34, 195, 230]], [0.5, [60, 207, 90]], [0.75, [245, 210, 58]], [1, [255, 59, 48]]];
function ramp(x) { x = Math.max(0, Math.min(1, x)); for (let i = 1; i < RAMP.length; i++) if (x <= RAMP[i][0]) { const [a, ca] = RAMP[i - 1], [b, cb] = RAMP[i], k = (x - a) / (b - a); return '#' + ca.map((c, j) => Math.round(c + (cb[j] - c) * k).toString(16).padStart(2, '0')).join(''); } return '#ff3b30'; }
// 再生位置(時刻)→ 平滑化した軌跡上の位置
function posAt(p, t) {
  const P = p.path; if (!P || P.t.length < 2) return null;
  const i = Math.max(0, Math.min(P.t.length - 2, C.bisect(P.t, t))), k = Math.max(0, Math.min(1, (t - P.t[i]) / ((P.t[i + 1] - P.t[i]) || 1)));
  const dh = ((P.hdg[i + 1] - P.hdg[i] + 540) % 360) - 180;
  return { lat: P.lat[i] + (P.lat[i + 1] - P.lat[i]) * k, lon: P.lon[i] + (P.lon[i + 1] - P.lon[i]) * k, hdg: (P.hdg[i] + dh * k + 360) % 360, dist: P.dist[i] + (P.dist[i + 1] - P.dist[i]) * k };
}
// 再生用の軌跡を作る: 0.2秒ごとの区間をGまたは速度で色分けし、走行済み=色 / 未走行=グレー
function drawPlayTrack() {
  const p = state.play; if (!mapOK || !p) return;
  p.path = p.path || C.smoothPath(p.run.gps, 5); const P = p.path, n = P.t.length;
  if (n < 2) { GMap.clearTrack(); $('legend').classList.add('hidden'); return; }
  const mode = S.trackColor === 'speed' ? 'spd' : S.trackColor, segs = [], TC = TRKC[mode] || TRKC.none;
  // 区間ごとの値: 速度は中央の値、それ以外は区間内で絶対値が最大の値（符号付きの前後Gは符号を保つ）
  const val = (ta, tb) => {
    const d = p.d, i0 = C.bisect(d.t, ta), i1 = Math.max(i0, C.bisect(d.t, tb));
    if (mode === 'spd') return d.v[C.bisect(d.t, (ta + tb) / 2)] * 3.6 / S.spdMax;
    let best = 0; for (let k = i0; k <= i1; k++) { const v = chVal(d, mode, k); if (Math.abs(v) > Math.abs(best)) best = v; }
    return TC.signed ? best / TC.max() : Math.abs(best) / TC.max();
  };
  let cur = null;
  for (let i = 0; i < n - 1; i++) {
    const c = mode === 'none' ? '#2f6fdf' : TC.signed ? rampDiv(Math.round(val(P.t[i], P.t[i + 1]) * 12) / 12) : ramp(Math.round(val(P.t[i], P.t[i + 1]) * 16) / 16);
    if (cur && cur.c === c && P.t[i] - cur.t0 < 1) cur.coords.push([P.lon[i + 1], P.lat[i + 1]]);
    else { cur = { c, t0: P.t[i], coords: [[P.lon[i], P.lat[i]], [P.lon[i + 1], P.lat[i + 1]]] }; segs.push(cur); }
  }
  const tot = P.dist[n - 1], step = tot < 2500 ? 500 : tot < 15000 ? 1000 : 5000, kms = [];
  for (let dm = step, i = 1; dm < tot; dm += step) { while (i < n - 1 && P.dist[i] < dm) i++; const k = (dm - P.dist[i - 1]) / ((P.dist[i] - P.dist[i - 1]) || 1); kms.push({ lat: P.lat[i - 1] + (P.lat[i] - P.lat[i - 1]) * k, lon: P.lon[i - 1] + (P.lon[i] - P.lon[i - 1]) * k, label: `${step < 1000 ? (dm / 1000).toFixed(1) : dm / 1000} km` }); }
  GMap.setTrack(segs, [{ lat: P.lat[0], lon: P.lon[0], c: '#2ecc40' }, { lat: P.lat[n - 1], lon: P.lon[n - 1], c: '#e3231b' }], kms);
  GMap.setProgress(p.t, S.trkProg); p.drawn = true;
  const lg = $('legend'); lg.classList.toggle('hidden', mode === 'none');
  if (mode !== 'none') { const mx = TC.max(), u = TC.unit, fmt = v => (v >= 10 ? Math.round(v) : +v.toFixed(2)) + u;
    lg.innerHTML = TC.signed ? `<b>${TC.name}</b><i style="background:linear-gradient(90deg,#ff3b30,#f5d23a 50%,#2ecc40)"></i><span>減速 ${fmt(mx)}</span><span>加速 ${fmt(mx)}</span>` : `<b>${TC.name}</b><i></i><span>0</span><span>${fmt(mx)}</span>`; }
}
// 地図の軌跡をタップ → その地点の時刻へ移動
function seekByMap(lat, lon) {
  const p = state.play; if (state.phase !== 'play' || !p || !p.path) return;
  const P = p.path, Q = GMap.project(lat, lon); let best = 1e9, bt = null;
  for (let i = 0; i < P.t.length; i += 1) { const a = GMap.project(P.lat[i], P.lon[i]), d = Math.hypot(a.x - Q.x, a.y - Q.y); if (d < best) { best = d; bt = P.t[i]; } }
  if (best < 40) { p.t = Math.max(p.d.t[0], Math.min(p.d.t[p.d.n - 1], bt)); p.playing = false; bar(); updMapPlay(true); }
}
$('mapMode').onclick = () => mapSheet();

// ================= センサー =================
async function startSensors(demo) {
  state.demo = demo;
  if (!demo) {
    if (!window.isSecureContext) { await dlg('センサーとGPSはHTTPSで開いたページでしか使えません。READMEの手順でHTTPS公開したURLから開いてください。', [{ t: 'OK' }]); return false; }
    try { if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') { const r = await DeviceMotionEvent.requestPermission(); if (r !== 'granted') { await dlg('モーションセンサーの使用が許可されませんでした。iPhoneの「設定 > Safari > モーションと画面の向きのアクセス」も確認してください。', [{ t: 'OK' }]); return false; } } } catch (e) { await dlg('モーションセンサーの許可要求に失敗しました: ' + e.message, [{ t: 'OK' }]); return false; }
    window.addEventListener('devicemotion', onMotionEv);
    if ('geolocation' in navigator) navigator.geolocation.watchPosition(onPos, err => { state.gpsTxt = 'GPS × ' + (err.code === 1 ? '未許可' : '取得不可'); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
    setTimeout(() => { if (!state.gotMotion) dlg('加速度センサーの値が届いていません。PCのブラウザや、モーションのアクセスが無効な場合はデモモードのみ使えます。', [{ t: 'OK' }]); }, 2500);
  } else startDemo();
  state.sensors = true; state.t0 = nowAbs();
  reqWake();
  return true;
}
function onMotionEv(e) {
  const a = e.accelerationIncludingGravity; if (!a || a.x == null) return;
  state.gotMotion = true;
  const u = e.acceleration, r = e.rotationRate || {};
  onSample(nowAbs(), [a.x, a.y, a.z], u && u.x != null ? [u.x, u.y, u.z] : [NaN, NaN, NaN], [r.alpha || 0, r.beta || 0, r.gamma || 0]);
}
function onPos(p) {
  const c = p.coords;
  onFix(nowAbs(), { lat: c.latitude, lon: c.longitude, alt: c.altitude, spd: c.speed != null && c.speed >= 0 ? c.speed : null, hdg: c.heading != null && isFinite(c.heading) ? c.heading : null, acc: c.accuracy });
}
// デモ: 60Hzで模擬データを流す
let demoTimer = null, sim = null;
function startDemo() {
  sim = GSim.createSim({ seed: (Date.now() % 100000) + 1 });
  let last = nowAbs(), simT = 0;
  demoTimer = setInterval(() => {
    const now = nowAbs(); if (now - last > 1000) last = now - 1000 / 60; let steps = Math.min(30, Math.round((now - last) / (1000 / 60))); if (steps <= 0) return;
    for (let k = 0; k < steps; k++) {
      const tAbs = last + (k + 1) * 1000 / 60, o = sim.step(1 / 60);
      onSample(tAbs, o.f, o.u, o.w);
      if (o.gps) onFix(tAbs, o.gps);
    }
    last += steps * 1000 / 60;
  }, 16);
}
function onSample(tAbs, f, u, w) {
  const tr = (tAbs - state.t0) / 1000, raw = [tr, f[0], f[1], f[2], u[0], u[1], u[2], w[0], w[1], w[2]];
  if (state.collector) state.collector(raw);
  // プリトリガー用リングバッファ
  state.pre.push([tAbs, ...raw.slice(1)]); const keep = tAbs - (S.trigPre + 1) * 1000; while (state.pre.length && state.pre[0][0] < keep) state.pre.shift();
  const R = state.rec;
  if (R && !R.paused) { R.samples.push((tAbs - R.t0) / 1000, f[0], f[1], f[2], u[0], u[1], u[2], w[0], w[1], w[2]); }
  if (!state.proc) return;
  const o = state.proc.step(raw); state.last = o;
  const L = state.live; L.t.push(o.t); L.ax.push(o.ax); L.ay.push(o.ay); L.az.push(o.az); L.yaw.push(o.yaw); L.v.push(o.v); L.G.push(o.G);
  if (L.t.length > 13000) for (const k in L) L[k].splice(0, 3000);
  addPeak(state.peak, o.ax, o.ay, o.az);
  // 自動記録トリガー
  if (state.auto && !R && o.G >= S.trigThr) startRec(true);
  if (R && R.auto && !R.paused) {
    if (o.G < S.trigStop) { if (state.quiet == null) state.quiet = tAbs; else if (tAbs - state.quiet > S.trigHold * 1000) stopRec('自動停止'); } else state.quiet = null;
  }
  if (R && !R.paused && (tAbs - R.t0) > S.trigMaxMin * 60000) stopRec('最大記録時間');
}
function onFix(tAbs, g) {
  const tr = (tAbs - state.t0) / 1000, fx = Object.assign({ t: tr }, g);
  if (fx.hdg == null && state.gpsLast && C.dist(state.gpsLast, fx) > 2) fx.hdg = C.bearing(state.gpsLast, fx);
  state.gpsLast = fx; state.gpsCnt++; state.gpsLastAbs = tAbs;
  { const sp = g.spd != null ? g.spd : state.last.v; if (fx.hdg != null && sp > 2) view.tgtHdg = fx.hdg; }
  state.preG.push(Object.assign({ tAbs }, g)); while (state.preG.length > 2 && state.preG[1].tAbs < tAbs - (S.trigPre + 2) * 1000) state.preG.shift();
  if (state.proc) state.proc.gps(fx);
  const R = state.rec; if (R && !R.paused) R.gps.push(Object.assign({ t: (tAbs - R.t0) / 1000 }, g, { hdg: fx.hdg }));
  state.gpsTxt = `GPS ±${g.acc != null ? Math.round(g.acc) : '?'}m`;
  liveLL.push([g.lon, g.lat]); if (liveLL.length > 4000) liveLL.splice(0, 1000);
  updLive();
}
function newProc() {
  if (!state.calib) return; const old = state.proc;
  state.proc = new C.Processor(state.calib, Object.assign(procSet(), { fsHint: old ? old.fs : 60 }));
  if (old) { const P = state.proc; P.v = old.v; P.vGps = old.vGps; P.tFix = old.tFix; P.lastT = old.lastT; if (S.mode === old.s.mode) { P.bx = old.bx; P.by = old.by; } } // 車速・補正Bの状態を引き継ぐ
}

// ================= キャリブレーション =================
function collect(sec, onEach) { return new Promise(res => { const arr = [], t0 = performance.now(); state.collector = raw => { arr.push(raw); const el = (performance.now() - t0) / 1000; const done = onEach ? onEach(arr, el) : el >= sec; if (done || el > (sec || 1e9)) { state.collector = null; res(arr); } }; }); }
function calUI(t, msg, btns, val) { $('cal').classList.remove('hidden'); $('calT').textContent = t; $('calMsg').textContent = msg; $('calVal').textContent = val || ''; $('calBar').style.width = '0'; $('calBtns').innerHTML = (btns || []).map((b, i) => `<button class="btn ${b.c || ''}" data-i="${i}">${esc(b.t)}</button>`).join(''); return new Promise(res => { $('calBtns').onclick = e => { const i = e.target.dataset.i; if (i != null) res(btns[+i].v); }; if (!btns || !btns.length) res(null); }); }
const calHide = () => $('cal').classList.add('hidden');
async function calibFlow(withFwd, auto) {
  if (!state.sensors) return toast('センサーが開始されていません');
  if (!auto) { const go = await calUI('0点合わせ（静止）', 'スマホをスタンドに固定し、車を平らな場所で完全に停止させてください。\nエンジンはかけたままで構いません。\n約2秒間、車内で動かないでください。', [{ t: '開始', v: 1 }, { t: 'キャンセル', v: 0, c: 'g' }]); if (!go) return calHide(); }
  else calUI('0点合わせ（静止）', 'デモ: 停車中のデータで自動実行します。');
  calUI('0点合わせ（静止）', '計測中…');
  const arr = await collect(2.0, (a, el) => { $('calBar').style.width = Math.min(100, el / 2 * 100) + '%'; return el >= 2; });
  let c;
  try { c = C.calibFromRest(arr, state.demo ? false : invertNow(), state.calib && state.calib.fwdMethod === 'accel' && !withFwd ? state.calib.R[0] : null); } catch (e) { await calUI('エラー', e.message, [{ t: '閉じる', v: 1 }]); return calHide(); }
  const ang = C.calibAngles(c);
  if (ang.std > 0.05 && !auto) {
    const r = await calUI('揺れが大きいです', `静止中のばらつきが ${f2(ang.std, 3)} G あります（目安 0.05G 未満）。\n停車し直して再実行することをおすすめします。`, [{ t: 'やり直す', v: 1 }, { t: 'このまま使う', v: 2, c: 'g' }]);
    if (r === 1) return calibFlow(withFwd);
  }
  state.calib = c; newProc(); state.peak = newPeak();
  let msg = `完了しました。\n端末の傾き（画面と鉛直のなす角）: ${f2(ang.tiltDeg, 1)}°\n静止中のばらつき: ${f2(ang.std, 3)} G\n前方向: ${c.fwdMethod === 'keep' ? '前回の加速キャリブ結果を維持' : '端末の向きから推定（取付けが斜めだと前後/左右が混ざります）'}`;
  let next = withFwd;
  if (!auto && !withFwd) next = await calUI('0点合わせ 完了', msg + '\n\n前方向キャリブ（直進で加速）を行うと、取付けのヨー方向のずれも補正できます。', [{ t: '前方向キャリブへ', v: true }, { t: '完了', v: false, c: 'g' }]);
  if (next) {
    if (!auto) await calUI('前方向キャリブ（加速）', '安全な直線路で、まっすぐ加速してください（0.1G以上・数秒）。\nハンドルは切らないでください。', [{ t: '開始', v: 1 }]);
    calUI('前方向キャリブ（加速）', auto ? 'デモ: 発進加速のデータで自動実行します。' : 'まっすぐ加速してください…');
    const need = 40;
    const acc = await collect(30, (a, el) => {
      const r = a[a.length - 1], sg = c.invert ? -1 : 1, d = [r[1] * sg - c.f0[0], r[2] * sg - c.f0[1], r[3] * sg - c.f0[2]], z = c.R[2], dz = C.dot(d, z), h = Math.hypot(d[0] - z[0] * dz, d[1] - z[1] * dz, d[2] - z[2] * dz) / G0;
      a.cnt = (a.cnt || 0) + (h > 0.08 ? 1 : 0); $('calVal').textContent = f2(h) + ' G'; $('calBar').style.width = Math.min(100, a.cnt / need * 100) + '%';
      return a.cnt >= need * 2.5;
    });
    const c2 = C.calibForward(c, acc, 0.08);
    if (!c2) await calUI('前方向キャリブ', '十分な加速が検出できませんでした（0.08G超が不足）。静止0点のみ適用しています。', [{ t: 'OK', v: 1 }]);
    else {
      const dAng = Math.acos(Math.max(-1, Math.min(1, C.dot(c.R[0], c2.R[0])))) * 180 / Math.PI;
      state.calib = c2; newProc();
      msg = `前方向を確定しました（推定からの補正量 ${f2(dAng, 1)}°）。`;
      if (!auto) await calUI('キャリブレーション完了', msg + '\n\n確認: 軽くブレーキ → 玉が上へ、右カーブ → 玉が右（=Gyはマイナス）へ動けばOKです。逆なら Opt. > キャリブレーション の符号設定、または解析の「整合チェック」で自動判定できます。', [{ t: 'OK', v: 1 }]);
    }
  } else if (!auto) await calUI('完了', msg, [{ t: 'OK', v: 1 }]);
  if (!state.demo) try { localStorage.setItem('gtrack.calib', JSON.stringify(state.calib)); } catch (e) { }
  calHide();
}

// ================= 記録 =================
async function startRec(auto) {
  if (!state.calib) { toast('先に0点合わせをしてください'); return; }
  if (state.phase === 'play') return;
  const now = nowAbs();
  const t0 = auto && state.pre.length ? (state.pre.find(p => p[0] >= now - S.trigPre * 1000) || [now])[0] : now;
  const id = 'r' + Date.now().toString(36);
  setTimeout(updLive, 0);
  const R = state.rec = { id, auto, t0, samples: [], gps: [], markers: [], fS: 0, fG: 0, fM: 0, seq: 0, paused: false };
  if (auto) {
    for (const p of state.pre) if (p[0] >= t0) R.samples.push((p[0] - t0) / 1000, ...p.slice(1));
    for (const g of state.preG) R.gps.push(Object.assign({}, g, { t: (g.tAbs - t0) / 1000 }));
    R.gps.forEach(g => delete g.tAbs);
  }
  R.meta = { id, name: fmtDT(Date.now() - (now - t0)) + (auto ? ' AUTO' : ''), start: Date.now() - (now - t0), status: 'recording', calib: state.calib, vehicle: S.vehicle, condition: S.condition, notes: '', place: '', demo: state.demo, app: 'G track ' + VER, set: procSet() };
  await DB.putRun(R.meta).catch(e => toast('保存エラー: ' + e.message));
  R.timer = setInterval(() => flushRec(), 3000);
  state.quiet = null; reqWake(); bar(); toast(auto ? `自動記録開始（${S.trigPre}秒前から）` : '記録開始');
}
async function flushRec(status, Rin) {
  const R = Rin || state.rec; if (!R) return;
  const c = { runId: R.id, seq: R.seq, s: R.samples.slice(R.fS), g: R.gps.slice(R.fG), m: R.markers.slice(R.fM) };
  if (c.s.length || c.g.length || c.m.length) { R.seq++; R.fS = R.samples.length; R.fG = R.gps.length; R.fM = R.markers.length; }
  R.meta.n = R.samples.length / NS; R.meta.dur = R.samples.length ? R.samples[R.samples.length - NS] : 0; if (status) R.meta.status = status;
  try { if (c.s.length || c.g.length || c.m.length) await DB.putChunk(c); await DB.putRun(R.meta); } catch (e) { toast('自動保存エラー: ' + e.message); }
}
async function stopRec(why) {
  const R = state.rec; if (!R) return; clearInterval(R.timer); state.rec = null; bar(); updLive();
  await flushRec('done', R);
  try {
    const run = { samples: R.samples, gps: R.gps, calib: R.meta.calib };
    const d = C.processRun(run, procSet()); R.meta.sum = summary(d, R.gps); R.meta.fs = d.fs;
    if (R.gps.length) { R.meta.lat = R.gps[0].lat; R.meta.lon = R.gps[0].lon; }
    await DB.putRun(R.meta);
    if (S.geocode && R.gps.length && !R.meta.demo) geocode(R.meta);
  } catch (e) { console.warn(e); }
  if (state.phase !== 'live') toast(`保存しました（${why} / ${f2(R.meta.dur, 1)}秒）`);
  state.savedMsg = { txt: `保存しました：${R.meta.name}（${f2(R.meta.dur, 1)}秒）／ Edit で確認`, until: Date.now() + 5000 };
}
function summary(d, gps) {
  const P = newPeak(); let vmax = 0; for (let i = 0; i < d.n; i++) { addPeak(P, d.ax[i], d.ay[i], d.az[i]); if (d.v[i] > vmax) vmax = d.v[i]; }
  return { brake: P.brake, acc: P.acc, left: P.left, right: P.right, up: P.up, down: P.down, vmax: vmax * 3.6, n: d.n, gps: gps.length };
}
async function geocode(meta) {
  try { const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&accept-language=ja&lat=${meta.lat}&lon=${meta.lon}`); const j = await r.json(); if (j && j.display_name) { meta.place = j.display_name.split(',').slice(0, 3).join(','); await DB.putRun(meta); } } catch (e) { }
}
function addMarker(label) {
  const R = state.rec; if (!R || R.paused) return toast('記録中のみマーカーを付けられます');
  R.markers.push({ t: (nowAbs() - R.t0) / 1000, label }); toast('マーカー: ' + label);
}
// 画面OFF・アプリ切替: 即保存して一時停止 → 復帰時に再開/終了を選択
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { if (state.rec && !state.rec.paused) { state.rec.paused = true; await flushRec('interrupted'); } return; }
  reqWake();
  const R = state.rec;
  if (R && R.paused) {
    const r = await dlg(`記録「${R.meta.name}」は画面OFF/アプリ切替で一時停止し、そこまで自動保存しました。`, [{ t: '続きから再開', v: 1 }, { t: '終了して保存', v: 2, c: 'g' }]);
    if (r === 1) { R.paused = false; R.markers.push({ t: (nowAbs() - R.t0) / 1000, label: '再開' }); R.meta.status = 'recording'; bar(); toast('記録を再開しました（中断区間は空白）'); }
    else await stopRec('中断後に終了');
  }
});
window.addEventListener('pagehide', () => { if (state.rec) flushRec('interrupted'); });
async function recoverRuns() {
  try { const runs = await DB.listRuns(); const bad = runs.filter(r => r.status !== 'done'); for (const m of bad) { m.status = 'done'; m.recovered = true; await DB.putRun(m); } if (bad.length) toast(`前回中断した記録 ${bad.length} 件を保存済みとして復元しました`, 4000); } catch (e) { }
}
async function reqWake() { if (!S.wakeLock || !('wakeLock' in navigator) || !state.sensors) return; try { if (!state.wake || state.wake.released) state.wake = await navigator.wakeLock.request('screen'); } catch (e) { } }

// ================= 描画: Gボール =================
let dialCache = null;
const FONT = '"Arial Rounded MT Bold","Arial Black","Helvetica Neue",Arial,sans-serif';
function fit(c) { const w = c.clientWidth, h = c.clientHeight; if (c.width !== Math.round(w * DPR) || c.height !== Math.round(h * DPR)) { c.width = Math.round(w * DPR); c.height = Math.round(h * DPR); return true; } return false; }
// HUDが上に重なる場合はその高さを避けて配置
const hudTop = () => 0; // 数値は上のバーに固定表示（地図やGボールには重ねない）
function geo(W, H) { const top = hudTop('b'), h = H - top, D = Math.min(W * 0.985, h * 0.985), Ro = D / 2; return { cx: W / 2, cy: top + h / 2, Ro, Ri: Ro * 0.73, top }; }
function arcText(x, txt, ang, r, cx, cy) {
  const w = [...txt].map(ch => x.measureText(ch).width), tot = w.reduce((a, b) => a + b, 0) * 1.04;
  let acc = -tot / 2;
  [...txt].forEach((ch, i) => { const a = ang + (acc + w[i] * 0.52) / r; x.save(); x.translate(cx + r * Math.cos(a), cy + r * Math.sin(a)); x.rotate(a + Math.PI / 2); x.fillText(ch, 0, 0); x.restore(); acc += w[i] * 1.04; });
}
function buildDial(W, H) {
  const oc = document.createElement('canvas'); oc.width = W * DPR; oc.height = H * DPR; const x = oc.getContext('2d'); x.scale(DPR, DPR);
  const { cx, cy, Ro, Ri } = geo(W, H);
  // 外周の白リング
  let g = x.createRadialGradient(cx, cy, Ri, cx, cy, Ro); g.addColorStop(0, '#e2e2e2'); g.addColorStop(0.12, '#fbfbfb'); g.addColorStop(0.9, '#ffffff'); g.addColorStop(1, '#e9e9e9');
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, Ro, 0, 7); x.fill();
  // 内側の同心円（外→内）
  x.save(); x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = Ro * 0.05; x.fillStyle = '#0a1b34'; x.beginPath(); x.arc(cx, cy, Ri, 0, 7); x.fill(); x.restore();
  x.save(); x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = Ro * 0.03; x.fillStyle = '#7891a7'; x.beginPath(); x.arc(cx, cy, Ri * 0.75, 0, 7); x.fill();
  x.fillStyle = '#8ca5ba'; x.beginPath(); x.arc(cx, cy, Ri * 0.5, 0, 7); x.fill(); x.restore();
  // リングの文字
  const rw = Ro - Ri;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `900 ${rw * 0.24}px ${FONT}`; x.fillStyle = '#1a4fc4';
  arcText(x, 'BRAKE', -Math.PI / 2, Ri + rw * 0.33, cx, cy);
  arcText(x, 'ACCELERATION', Math.PI / 2, Ri + rw * 0.33, cx, cy);
  x.font = `900 ${rw * 0.2}px ${FONT}`;
  arcText(x, 'STEERING', Math.PI, Ri + rw * 0.4, cx, cy); arcText(x, 'STEERING', 0, Ri + rw * 0.4, cx, cy);
  x.font = `900 ${rw * 0.34}px ${FONT}`; x.fillStyle = '#d8251d';
  for (const a of [-3, -1, 1, 3]) arcText(x, 'Gtrack', a * Math.PI / 4, Ri + rw * 0.52, cx, cy);
  // 赤い三角（左右=STEERING, 上=BRAKE）
  x.fillStyle = '#e0301f';
  const tri = (a, r0, len, wid) => { const c = Math.cos(a), s = Math.sin(a), px = -s, py = c; x.beginPath(); x.moveTo(cx + c * (r0 + len), cy + s * (r0 + len)); x.lineTo(cx + c * r0 + px * wid, cy + s * r0 + py * wid); x.lineTo(cx + c * r0 - px * wid, cy + s * r0 - py * wid); x.closePath(); x.fill(); };
  tri(Math.PI, Ri + rw * 0.66, rw * 0.3, rw * 0.22); tri(0, Ri + rw * 0.66, rw * 0.3, rw * 0.22);
  x.save(); x.beginPath(); x.arc(cx, cy, Ri + rw * 0.08, -Math.PI / 2 - 0.12, -Math.PI / 2 + 0.12); x.lineWidth = rw * 0.08; x.strokeStyle = '#e0301f'; x.stroke(); x.restore();
  // 中央ロゴ
  x.fillStyle = '#d8251d'; x.font = `900 ${Ri * 0.36}px ${FONT}`; x.fillText('G', cx, cy - Ri * 0.06);
  x.font = `900 ${Ri * 0.15}px ${FONT}`; x.fillText('track', cx, cy + Ri * 0.2);
  // 目盛り（黄）
  const lab = v => (Math.round(v * 100) / 100).toString().replace(/^0(?=\.)/, '0');
  const fs1 = Ri * 0.085;
  for (const fr of [0.5, 0.75, 1]) {
    const rr = Ri * fr - Ri * 0.125, t = lab(S.maxG * fr);
    for (const [ax, rot] of [[0, Math.PI / 2], [Math.PI, -Math.PI / 2], [Math.PI / 2, Math.PI], [-Math.PI / 2, 0]]) {
      x.save(); x.translate(cx + rr * Math.cos(ax), cy + rr * Math.sin(ax)); x.rotate(rot);
      x.font = `900 ${fs1}px ${FONT}`; const w1 = x.measureText(t).width; x.font = `900 ${fs1 * 0.62}px ${FONT}`; const w2 = x.measureText('G').width;
      x.fillStyle = '#f2de1b'; x.textAlign = 'left';
      x.font = `900 ${fs1}px ${FONT}`; x.fillText(t, -(w1 + w2) / 2, 0); x.font = `900 ${fs1 * 0.62}px ${FONT}`; x.fillText('G', -(w1 + w2) / 2 + w1 + 1, fs1 * 0.12);
      x.restore();
    }
  }
  return { oc, W, H, maxG: S.maxG };
}
function ballPos(gm, ax, ay) { const { cx, cy, Ri } = gm; let px = ay / S.maxG, py = ax / S.maxG; const r = Math.hypot(px, py); if (r > 1) { px /= r; py /= r; } return [cx + px * Ri, cy + py * Ri]; }
function drawBall(cur, cmps, peak) {
  const c = $('cBall'); if (!c.offsetParent) return; fit(c);
  const W = c.clientWidth, H = c.clientHeight, x = c.getContext('2d');
  if (!dialCache || dialCache.W !== W || dialCache.H !== H || dialCache.maxG !== S.maxG || dialCache.top !== hudTop('b')) { dialCache = buildDial(W, H); dialCache.top = hudTop('b'); }
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.drawImage(dialCache.oc, 0, 0); x.scale(DPR, DPR);
  const gm = geo(W, H), br = gm.Ri * 0.17;
  // ピーク外周（摩擦円の最大値）: 方向別最大値の点群の凸包で描く
  if (S.showPeak && peak) {
    const pts = [[gm.cx, gm.cy]];
    for (let k = 0; k < 72; k++) { const g = peak.bins[k]; if (g > 0.01) { const a = k / 72 * Math.PI * 2; pts.push(ballPos(gm, g * Math.sin(a), g * Math.cos(a))); } }
    if (pts.length > 2) {
      pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
      for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
      for (const p of pts.slice().reverse()) { while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
      const hull = lo.slice(0, -1).concat(up.slice(0, -1));
      x.beginPath(); hull.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath();
      x.fillStyle = 'rgba(255,230,80,.12)'; x.fill(); x.strokeStyle = 'rgba(255,232,90,.85)'; x.lineWidth = 1.5; x.setLineDash([5, 4]); x.stroke(); x.setLineDash([]);
    }
  }
  // 比較の玉
  (cmps || []).forEach(cm => { const [px, py] = ballPos(gm, cm.ax, cm.ay); x.beginPath(); x.arc(px, py, br * 0.75, 0, 7); x.fillStyle = cm.color + 'aa'; x.fill(); x.lineWidth = 2; x.strokeStyle = '#000'; x.stroke(); });
  // 軌跡
  const tr = state.trail, n = tr.length;
  for (let i = 0; i < n; i++) { const [px, py] = ballPos(gm, tr[i][0], tr[i][1]); x.beginPath(); x.arc(px, py, br * 0.5, 0, 7); x.fillStyle = `rgba(244,160,50,${0.35 + 0.5 * i / n})`; x.fill(); x.lineWidth = 2; x.strokeStyle = 'rgba(200,40,210,.85)'; x.stroke(); }
  // 玉
  const [bx, by] = ballPos(gm, cur.ax, cur.ay);
  x.save(); x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = br * 0.5; x.shadowOffsetY = br * 0.15;
  const g = x.createRadialGradient(bx - br * 0.35, by - br * 0.4, br * 0.05, bx, by, br); g.addColorStop(0, '#fff6e6'); g.addColorStop(0.18, '#f6a24a'); g.addColorStop(0.7, '#e07320'); g.addColorStop(1, '#a84b10');
  x.fillStyle = g; x.beginPath(); x.arc(bx, by, br, 0, 7); x.fill(); x.restore();
}

// ================= 描画: 波形 =================
const CH = { spd: [0, '車速'], gx: [0, '前後G'], gy: [0, '横G'], yaw: [0, 'ヨーレート'], yacc: [0, 'ヨー角加速度（波形のみ）'], gz: [0, '上下G'], G: [0, '合成G'] };
const colOf = k => S.col[k] || DEF.col[k];
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
function applyColors() {
  const m = { vG: 'G', vX: 'gx', vY: 'gy', vZ: 'gz', vW: 'yaw', spd: 'spd' };
  for (const id in m) { const el = $(id); el.style.color = colOf(m[id]); el.previousElementSibling.style.color = colOf(m[id]); }
  applyHV();
}
// 表示する項目（数値バーと波形で共通。ヨー角加速度は波形のみ）
function applyHV() {
  document.querySelectorAll('#hudV .hv').forEach(e => e.classList.toggle('hidden', !S.ch[e.dataset.k]));
  $('hudM').classList.toggle('hidden', !S.showMax);
  $('uW').textContent = S.yawUnit === 'rad' ? 'rad/s' : '°/s';
}
$('hudV').onclick = () => optSheet('items');
// ---- 波形: 項目ごとに段を分けて縦に並べる（参考: 段組みのテレメトリ表示）----
const PANELS = ['gx', 'gy', 'yaw', 'yacc', 'gz', 'G', 'spd']; // 車速はいちばん下
const yawK = () => S.yawUnit === 'rad' ? 1 : 180 / Math.PI;
const PNAME = k => ({ spd: 'SPEED (km/h)', gx: 'LON G (G)', gy: 'LAT G (G)', gz: 'VERT G (G)', G: 'TOTAL G (G)', yaw: `YAW RATE (${S.yawUnit === 'rad' ? 'rad/s' : '°/s'})`, yacc: `YAW ACC (${S.yawUnit === 'rad' ? 'rad/s²' : '°/s²'})` }[k]);
function chVal(d, k, i) {
  if (k === 'spd') return d.v[i] * 3.6; if (k === 'G') return d.G[i]; if (k === 'gx') return d.ax[i]; if (k === 'gy') return d.ay[i]; if (k === 'gz') return d.az[i];
  if (k === 'yaw') return d.yaw[i] * yawK();
  // ヨー角加速度: 約0.1秒離れた2点の差分
  let j = i - 6; if (j < 0) j = 0; const dt = d.t[i] - d.t[j]; return dt > 0 ? (d.yaw[i] - d.yaw[j]) / dt * yawK() : 0;
}
const niceCeil = v => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1e-6)))); for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (v <= m * p * 1.0001) return m * p; return 10 * p; };
// 縦軸の範囲: 再生時は記録全体の最大値に合わせる / 計測中は設定値で固定
function pRange(k, d, isPlay, p) {
  const yk = S.yawUnit === 'rad' ? Math.PI / 180 : 1;
  const fixed = { spd: S.spdMax, gx: S.maxG, gy: S.maxG, gz: S.gzMax, G: S.maxG, yaw: S.yawMaxDeg * yk, yacc: S.yawMaxDeg * yk * 3 }[k];
  if (!isPlay || !S.autoRange) return fixed;
  p.rng = p.rng || {}; const key = k + S.yawUnit; if (p.rng[key]) return p.rng[key];
  let m = 0; const step = Math.max(1, Math.floor(d.n / 4000)); for (let i = 0; i < d.n; i += step) { const v = Math.abs(chVal(d, k, i)); if (v > m) m = v; }
  const floor = { spd: 20, gx: 0.2, gy: 0.2, gz: 0.1, G: 0.2, yaw: 5 * (yawK() > 1 ? 1 : 1 / 57.3), yacc: 20 * (yawK() > 1 ? 1 : 1 / 57.3) }[k];
  return (p.rng[key] = niceCeil(Math.max(m * 1.08, floor)));
}
// 1ピクセル列ごとの平均値で描く（最大/最小の帯で描くとノイズが太く見えるため）
function pline(x, d, k, i0, i1, ts, span, W, yOf, off, style) {
  const n = Math.ceil(W) + 1, sum = new Float64Array(n), cnt = new Uint16Array(n);
  for (let i = i0; i <= i1; i++) { const px = Math.round((d.t[i] - off - ts) / span * W); if (px < 0 || px >= n) continue; sum[px] += chVal(d, k, i); cnt[px]++; }
  x.beginPath(); let first = true;
  for (let px = 0; px < n; px++) { if (!cnt[px]) continue; const y = yOf(sum[px] / cnt[px]); first ? x.moveTo(px, y) : x.lineTo(px, y); first = false; }
  x.strokeStyle = style.color; x.lineWidth = style.w || 1.6; x.setLineDash(style.dash || []); x.globalAlpha = style.a || 1; x.stroke(); x.setLineDash([]); x.globalAlpha = 1;
}
let lastGraph = { ts: 0, span: 1, W: 1 };
function drawGraph() {
  const c = $('cGraph'); if (!c.offsetParent) return; fit(c);
  const W = c.clientWidth, H = c.clientHeight, x = c.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0);
  x.fillStyle = '#0e0f12'; x.fillRect(0, 0, W, H);
  const isPlay = state.phase === 'play' && state.play, p = state.play;
  let d, tc, ts, span = S.span, cmps = [], marks = [], head = '', el = 0, cursor;
  if (isPlay) { d = p.d; tc = p.t; if (S.playSpan > 0) { span = S.playSpan; ts = tc - span / 2; cursor = W / 2; } else { span = (d.t[d.n - 1] - d.t[0]) * 1.02 || 1; ts = d.t[0] - span * 0.01; cursor = (tc - ts) / span * W; } cmps = p.cmp; marks = p.run.markers || []; const g = C.gpsAt(p.run.gps, tc); head = `${fmtDT(p.run.meta.start + tc * 1000)}${g && g.alt != null ? ' · ' + Math.round(g.alt) + 'm' : ''}`; el = tc - d.t[0]; }
  else { const L = state.live; d = { t: L.t, ax: L.ax, ay: L.ay, az: L.az, yaw: L.yaw, v: L.v, G: L.G, n: L.t.length }; if (!d.n) return; span = S.span > 0 ? S.span : 30; tc = d.t[d.n - 1]; ts = tc - span; cursor = W - 2; head = `${fmtDT(Date.now())} · ${state.demo ? 'DEMO' : 'LIVE'}`; el = state.rec ? (nowAbs() - state.rec.t0) / 1000 : tc; }
  lastGraph = { ts, span, W };
  const HH = 20, list = PANELS.filter(k => S.gch[k]); if (!list.length) list.push('spd');
  const ph = (H - HH - 2) / list.length;
  // ヘッダ（日時・経過時間）
  state.hudTime = { head, el };
  x.textBaseline = 'middle';
  if (cmps.length) { x.font = '500 10px -apple-system,sans-serif'; let cx = 8; cmps.forEach((cm, j) => { x.fillStyle = cm.color; x.fillText(`┄ ${cm.name}`, cx, HH / 2); cx += x.measureText(`┄ ${cm.name}`).width + 10; }); }
  // 時間の目盛り（縦の点線）
  const tick = niceCeil(span / 6); x.strokeStyle = '#1d2026'; x.lineWidth = 1; x.setLineDash([2, 3]); x.beginPath();
  for (let t = Math.ceil(ts / tick) * tick; t < ts + span; t += tick) { const px = Math.round((t - ts) / span * W) + .5; x.moveTo(px, HH); x.lineTo(px, H); } x.stroke(); x.setLineDash([]);
  const i0 = Math.max(0, C.bisect(d.t, ts) - 1), i1 = Math.min(d.n - 1, C.bisect(d.t, ts + span) + 1), ic = Math.max(0, Math.min(d.n - 1, C.bisect(d.t, tc)));
  list.forEach((k, j) => {
    const y0 = HH + j * ph, top = y0 + 16, bot = y0 + ph - 5, signed = k !== 'spd' && k !== 'G';
    const R = pRange(k, d, isPlay, p), yOf = signed ? v => (top + bot) / 2 - Math.max(-1.05, Math.min(1.05, v / R)) * (bot - top) / 2 : v => bot - Math.max(0, Math.min(1.05, v / R)) * (bot - top);
    x.strokeStyle = '#23262c'; x.lineWidth = 1; x.beginPath(); x.moveTo(0, Math.round(y0) + .5); x.lineTo(W, Math.round(y0) + .5); x.stroke();
    if (signed) { x.strokeStyle = '#353941'; x.setLineDash([3, 3]); x.beginPath(); x.moveTo(0, Math.round(yOf(0)) + .5); x.lineTo(W, Math.round(yOf(0)) + .5); x.stroke(); x.setLineDash([]); }
    // 項目名と目盛り
    x.font = '600 10px -apple-system,sans-serif'; x.textBaseline = 'top'; if ('letterSpacing' in x) x.letterSpacing = '1px';
    x.fillStyle = colOf(k); x.fillText(PNAME(k), 8, y0 + 4); let lx = 8 + x.measureText(PNAME(k)).width + 10;
    if (k === 'yaw') { x.fillStyle = '#8b9099'; x.fillText('理論 ay·g/V', lx, y0 + 4); }
    if ('letterSpacing' in x) x.letterSpacing = '0px';
    x.fillStyle = '#5d626b'; x.font = '500 10px -apple-system,sans-serif'; const rt = (signed ? '±' : '') + (R >= 10 ? Math.round(R) : +R.toFixed(2)); x.fillText(rt, W - 6 - x.measureText(rt).width, y0 + 4);
    // 理論ヨーレート γ = ay·g / V（定常旋回）: 実測との差は横すべり角の変化率 β̇
    if (k === 'yaw') {
      const dd = { t: d.t, n: d.n, v: d.v, ay: d.ay, ax: d.ax, az: d.az, G: d.G, yaw: { length: d.n } };
      const th = new Proxy({}, { get: (_, i) => { const v = d.v[i]; return v > 3 ? d.ay[i] * G0 / v : NaN; } });
      dd.yaw = th; pline(x, dd, 'yaw', i0, i1, ts, span, W, yOf, 0, { color: '#8b9099', w: 1.2, dash: [4, 3], a: 0.9 });
    }
    for (const cm of cmps) { const a0 = Math.max(0, C.bisect(cm.d.t, ts + cm.off) - 1), a1 = Math.min(cm.d.n - 1, C.bisect(cm.d.t, ts + span + cm.off) + 1); pline(x, cm.d, k, a0, a1, ts, span, W, yOf, cm.off, { color: cm.color === '#ffffff' ? colOf(k) : cm.color, w: 1.3, dash: [5, 4], a: 0.75 }); }
    pline(x, d, k, i0, i1, ts, span, W, yOf, 0, { color: colOf(k), w: 1.7 });
    // カーソル位置の点
    const cv = chVal(d, k, ic); if (isFinite(cv)) { x.fillStyle = colOf(k); x.beginPath(); x.arc(cursor, yOf(cv), 3, 0, 7); x.fill(); }
  });
  // マーカー
  x.font = '600 10px -apple-system,sans-serif'; x.textBaseline = 'top';
  for (const m of marks) { const px = (m.t - ts) / span * W; if (px < 0 || px > W) continue; x.strokeStyle = 'rgba(255,255,255,.35)'; x.setLineDash([2, 3]); x.beginPath(); x.moveTo(px, HH); x.lineTo(px, H); x.stroke(); x.setLineDash([]); x.fillStyle = '#ffe27a'; x.fillText(m.label, px + 3, HH + 2); }
  // カーソル（赤）
  x.strokeStyle = '#e5484d'; x.lineWidth = 1.6; x.beginPath(); x.moveTo(Math.round(cursor) + .5, HH); x.lineTo(Math.round(cursor) + .5, H); x.stroke();
}
// 再生時のドラッグでシーク（全体表示=指の位置へ / 拡大表示=波形を左右に送る）・ダブルタップで表示幅切替
{
  const c = $('cGraph'); let sx = null, st = 0, lastTap = 0;
  const absT = e => { const r = c.getBoundingClientRect(), g = lastGraph; return g.ts + (e.clientX - r.left) / r.width * g.span; };
  const clampT = t => { const p = state.play; return Math.max(p.d.t[0], Math.min(p.d.t[p.d.n - 1], t)); };
  c.addEventListener('pointerdown', e => {
    const now = Date.now(); if (now - lastTap < 300) { const sp = [10, 30, 60, 120, 0], k = state.phase === 'play' ? 'playSpan' : 'span'; S[k] = sp[(sp.indexOf(S[k]) + 1) % sp.length]; if (k === 'span' && S.span === 0) S.span = 10; saveS(); toast('表示幅: ' + (S[k] ? S[k] + '秒' : '全体')); } lastTap = now;
    if (state.phase !== 'play') return; const p = state.play; c.setPointerCapture(e.pointerId); sx = e.clientX; st = p.t;
    if (S.playSpan === 0) { p.t = clampT(absT(e)); p.playing = false; bar(); updMapPlay(true); }
  });
  c.addEventListener('pointermove', e => { if (sx == null || !state.play) return; const p = state.play; p.t = clampT(S.playSpan === 0 ? absT(e) : st - (e.clientX - sx) / c.clientWidth * S.playSpan); updMapPlay(); });
  c.addEventListener('pointerup', () => { sx = null; });
}
$('graphBtn').onclick = () => optSheet('wave');
$('peakBtn').onclick = e => { e.stopPropagation(); if (state.phase === 'play') return toast('再生中は記録全体の最大値を表示しています'); state.peak = newPeak(); toast('最大値をリセットしました'); };

// ================= HUD・ループ =================
function hud(v) {
  const set = (id, txt) => { const e = $(id); if (e && e.textContent !== txt) e.textContent = txt; };
  set('vG', f2(v.G)); set('vX', f2(v.ax)); set('vY', f2(v.ay)); set('vZ', f2(v.az)); set('vW', S.yawUnit === 'rad' ? f2(v.yaw) : f2(v.yaw * 180 / Math.PI, 1)); set('spd', f2(v.v * 3.6, 1));
  // 最大値（加速/減速/左/右）
  const P = state.phase === 'play' ? state.play.peak : state.peak;
  set('mA', f2(P.acc)); set('mB', f2(P.brake)); set('mL', f2(P.left)); set('mR', f2(P.right));
  // 下段: 左=日付・タイム / 右=状態（1つにまとめる）
  const ht = state.hudTime; set('hudT', ht ? `${ht.head.split(' · ')[0]}　${fmtEl(ht.el)}` : fmtDT(Date.now()));
  const ch = $('chip'), R = state.rec, gps = state.phase === 'play' ? '' : ` · ${state.gpsTxt || 'GPS --'}`;
  let t, c = '';
  if (state.phase === 'play') t = state.play.playing ? `▶ ×${S.playRate}` : 'PLAY';
  else if (R && !R.paused) { t = '● REC'; c = 'rec'; }
  else if (state.auto) { t = '自動待機中'; c = 'arm'; }
  else t = state.demo ? 'DEMO' : (state.calib ? 'LIVE' : '0G未設定');
  set('chip', t + gps); if (ch.className !== c) ch.className = c;
  if (state.phase === 'live') recStrip();
}
function valAt(d, t) { const i = Math.max(0, Math.min(d.n - 1, C.bisect(d.t, t))); return { ax: d.ax[i], ay: d.ay[i], az: d.az[i], yaw: d.yaw[i], v: d.v[i], G: d.G[i], i }; }
let lastMapUpd = 0;
let lastProg = 0;
function updMapPlay(force) {
  const p = state.play; if (!p || !mapOK) return; const now = performance.now(); if (!force && now - lastMapUpd < 80) return; lastMapUpd = now;
  if (!p.path) p.path = C.smoothPath(p.run.gps, 5);
  const q = posAt(p, p.t); if (!q) return; GMap.setBubble(`${(q.dist / 1000).toFixed(2)}km`);
  if (force || now - lastProg > 150) { lastProg = now; GMap.setProgress(p.t, S.trkProg); }
}
let lastDraw = 0;
const mapVisible = () => { const m = $('map'); return !!(m && m.offsetParent && m.clientWidth > 0); };
function loop(ts) {
  requestAnimationFrame(loop);
  if (state.phase === 'start' || !$('sheet').classList.contains('hidden')) return;
  if (ts - lastDraw < 1000 / pw().fps - 4) return; lastDraw = ts;
  state.frame++;
  let cur, cmps = [], peak;
  if (state.phase === 'play' && state.play) {
    const p = state.play;
    if (p.playing) { const dt = (ts - (p.lastF || ts)) / 1000; p.t += dt * S.playRate; if (p.t >= p.d.t[p.d.n - 1]) { p.t = p.d.t[p.d.n - 1]; p.playing = false; bar(); } }
    p.lastF = ts;
    cur = valAt(p.d, p.t);
    // 軌跡は記録データから再構成（約0.47秒分）
    state.trail = []; const dtr = 2 / 60; for (let k = S.trailLen; k >= 1; k--) { const v = valAt(p.d, p.t - k * dtr); state.trail.push([v.ax, v.ay]); }
    cmps = p.cmp.map(cm => Object.assign(valAt(cm.d, p.t + cm.off), { color: cm.color }));
    peak = p.peak; updMapPlay(); seekUI();
  } else {
    cur = state.last; peak = state.peak;
    if (state.frame % 2 === 0) { state.trail.push([cur.ax, cur.ay]); while (state.trail.length > S.trailLen) state.trail.shift(); }
  }
  drawBall(cur, cmps, peak); drawGraph(); hud(cur);
  if (window.Car3D) Car3D.setSpeed(state.phase === 'play' ? (state.play && state.play.playing ? (cur.v || 0) * S.playRate : 0) : (cur.v || 0));
  if (mapVisible()) mapTick(ts);
}

// ================= 再生 =================
// シークバー: 動かすと地図の車・軌跡の色付け・波形のカーソルが一緒に動く
let seeking = false;
function seekUI() {
  const p = state.play; if (!p) return; const t0 = p.d.t[0], t1 = p.d.t[p.d.n - 1];
  if (!seeking) $('skR').value = Math.round((p.t - t0) / ((t1 - t0) || 1) * 1000);
  $('skT').textContent = fmtEl(p.t - t0).slice(0, 7);
  const q = mapOK || p.path ? posAt(p, p.t) : null; const tot = p.path && p.path.dist.length ? p.path.dist[p.path.dist.length - 1] : 0;
  $('skD').textContent = q ? `${(q.dist / 1000).toFixed(2)} / ${(tot / 1000).toFixed(2)}km` : fmtEl(t1 - t0).slice(0, 7);
}
{
  const r = $('skR');
  r.addEventListener('input', () => { const p = state.play; if (!p) return; seeking = true; const t0 = p.d.t[0], t1 = p.d.t[p.d.n - 1]; p.t = t0 + (+r.value) / 1000 * (t1 - t0); if (p.playing) { p.playing = false; bar(); } updMapPlay(true); });
  r.addEventListener('change', () => { seeking = false; });
  r.addEventListener('pointerup', () => { seeking = false; });
}
async function loadRun(id) {
  const r = await DB.getRun(id); if (!r.meta) throw new Error('記録が見つかりません');
  r.calib = r.meta.calib; if (r.samples.length < NS * 10) throw new Error('データが短すぎます');
  return r;
}
function procRun(r) { const d = C.processRun(r, procSet()); const P = newPeak(); for (let i = 0; i < d.n; i++) addPeak(P, d.ax[i], d.ay[i], d.az[i]); return { d, peak: P }; }
async function playRun(id, cmpIds) {
  try {
    const run = await loadRun(id); const { d, peak } = procRun(run);
    if (!run.gps.length) toast('この記録にはGPSが無いため、地図には表示されません', 3500);
    state.play = { run, d, peak, t: d.t[0], playing: false, cmp: [], path: C.smoothPath(run.gps, 5) };
    const cols = ['#ffffff', '#ff9b3d', '#5ee0ff'];
    for (const [j, cid] of (cmpIds || []).entries()) { const cr = await loadRun(cid); state.play.cmp.push({ id: cid, run: cr, d: procRun(cr).d, off: 0, color: cols[j % 3], name: cr.meta.name }); }
    state.phase = 'play'; $('start').classList.add('hidden'); $('backBtn').classList.remove('hidden');
    closeSheet(); bar(); layout();
    if (mapOK) {
      const ll = run.gps.map(g => [g.lon, g.lat]); GMap.setLive([]); drawPlayTrack();
      GMap.setCmp(state.play.cmp.map(cm => ({ coords: cm.run.gps.map(g => [g.lon, g.lat]), color: cm.color === '#ffffff' ? '#555' : cm.color })));
      if (ll.length > 1) { setTimeout(() => { GMap.resize(); GMap.zoom(16); }, 80); } setFollow(true); view.lastPlayT = null;
    }
    updMapPlay(true);
  } catch (e) { toast('読み込みエラー: ' + e.message, 4000); }
}
function reprocessPlay() { const p = state.play; if (!p) return; const r = procRun(p.run); p.d = r.d; p.peak = r.peak; p.cmp.forEach(cm => cm.d = procRun(cm.run).d); drawPlayTrack(); }
$('backBtn').onclick = () => {
  state.play = null; $('backBtn').classList.add('hidden'); if (mapOK) { GMap.clearTrack(); GMap.setCmp([]); GMap.setBubble(null); GMap.setLive(liveShown()); } $('legend').classList.add('hidden'); follow = S.follow;
  if (state.sensors) { state.phase = 'live'; bar(); layout(); } else { state.phase = 'start'; $('start').classList.remove('hidden'); }
};

// ================= シート: 記録一覧 =================
async function runsSheet() {
  let runs = []; try { runs = await DB.listRuns(); } catch (e) { toast('保存領域を開けません: ' + e.message); }
  runs.sort((a, b) => b.start - a.start);
  let est = ''; try { const q = await navigator.storage.estimate(); est = `使用量 ${(q.usage / 1e6).toFixed(1)}MB / 上限目安 ${(q.quota / 1e6).toFixed(0)}MB`; } catch (e) { }
  const item = m => { const s = m.sum || {}; return `<div class="run"><input type="checkbox" data-sel="${esc(m.id)}"><div class="info"><div class="nm">${esc(m.name)}${m.demo ? '（デモ）' : ''}${m.recovered ? '（中断復元）' : ''}</div>
    <div class="sub">${fmtDT(m.start)} ・ ${f2(m.dur || 0, 1)}秒 ・ ${m.fs ? f2(m.fs, 0) + 'Hz' : ''} ${m.place ? '・' + esc(m.place) : ''}</div>
    <div class="sub">制動 ${f2(s.brake)} / 加速 ${f2(s.acc)} / 左 ${f2(s.left)} / 右 ${f2(s.right)} G ・ 最高 ${f2(s.vmax || 0, 0)}km/h ${m.vehicle ? '・' + esc(m.vehicle) : ''}</div>
    <div class="acts"><button data-a="play" data-id="${esc(m.id)}">再生</button><button data-a="ana" data-id="${esc(m.id)}">解析</button><button data-a="csv" data-id="${esc(m.id)}">CSV出力</button><button data-a="meta" data-id="${esc(m.id)}">名前・情報</button><button data-a="del" data-id="${esc(m.id)}" style="color:#c01">削除</button></div></div></div>`; };
  openSheet('記録データ', `${state.play ? `<div class="grp"><div class="btns"><button class="btn" id="anaCur">再生中の記録を解析（区間・FFT・整合チェック）</button></div></div>` : ''}<div class="grp"><div class="btns"><button class="btn" id="cmpGo">選択した記録を重ね比較</button></div><div class="muted">チェックした1つ目が基準、2つ目以降（最大3つ）が点線で重なります。</div></div>
    <div class="grp runs">${runs.length ? runs.map(item).join('') : '<p class="muted">まだ記録がありません。計測画面の「● REC」または「AUTO」で記録できます。</p>'}</div>
    <div class="grp"><h3>バックアップ</h3><div class="btns"><button class="btn g" id="bkOut">全データを書き出し(JSON)</button><label class="btn g">読み込み<input type="file" id="bkIn" accept=".json,application/json" hidden></label></div><div class="muted">${esc(est)}<br>データはこの端末のブラウザ内に保存されます。Safariの履歴・Webサイトデータを消すと消えるため、大事な記録はCSVやバックアップで書き出してください。</div></div>`, B => {
    B.onclick = async e => {
      const b = e.target.closest('button'); if (!b) return; const id = b.dataset.id, a = b.dataset.a;
      if (b.id === 'cmpGo') { const sel = [...B.querySelectorAll('[data-sel]:checked')].map(x => x.dataset.sel); if (sel.length < 2) return toast('2つ以上選んでください'); return playRun(sel[0], sel.slice(1, 4)); }
      if (b.id === 'bkOut') return backupOut(runs);
      if (b.id === 'anaCur') return anaSheet();
      if (state.rec && state.rec.id === id) return toast('記録中のデータです。停止してから操作してください');
      if (a === 'play') return playRun(id);
      if (a === 'ana') { if (!state.play || state.play.run.meta.id !== id) await playRun(id); return anaSheet(); }
      if (a === 'csv') return exportCSV(id);
      if (a === 'meta') return editMeta(runs.find(r => r.id === id));
      if (a === 'del') { const ok = await dlg('この記録を削除しますか？元に戻せません。', [{ t: '削除', v: 1, c: 'r' }, { t: 'キャンセル', v: 0, c: 'g' }]); if (ok) { await DB.delRun(id); runsSheet(); } }
    };
    $('bkIn').onchange = e => backupIn(e.target.files[0]);
  });
}
async function editMeta(m) {
  const html = `<div style="display:grid;gap:8px;margin-top:8px">${[['name', '名前'], ['vehicle', '車両'], ['condition', '条件（路面・タイヤ・積載など）'], ['notes', 'メモ'], ['place', '場所']].map(([k, l]) => `<label style="font-size:13px;color:#555">${l}<input type="text" id="mt_${k}" value="${esc(m[k] || '')}" style="width:100%;max-width:none"></label>`).join('')}</div>`;
  const r = await dlg('記録の情報（CSVのヘッダに入ります）', [{ t: '保存', v: 1, read: () => Object.fromEntries(['name', 'vehicle', 'condition', 'notes', 'place'].map(k => [k, $('mt_' + k).value])) }, { t: 'キャンセル', v: 0, c: 'g' }], html);
  if (r && typeof r === 'object') { Object.assign(m, r); await DB.putRun(m); runsSheet(); }
}

// ================= CSV・バックアップ =================
function csvCell(v) { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
async function exportCSV(id) {
  try { await exportCSV_(id); } catch (e) { toast('CSV出力できません: ' + e.message, 3500); }
}
async function exportCSV_(id) {
  const run = await loadRun(id), m = run.meta, d = C.processRun(run, procSet()), c = run.calib;
  const st = new Date(m.start), tz = -st.getTimezoneOffset(), tzs = `${tz >= 0 ? '+' : '-'}${pad(Math.abs(tz) / 60)}:${pad(Math.abs(tz) % 60)}`;
  const modeTxt = { raw: 'raw (zero offset only; includes gravity components of grade/cant/roll)', A: 'A (OS sensor-fusion gravity removal)', B: `B (kinematic complementary: Gx->dV/dt, Gy->V*yaw, cutoff ${S.bfc}Hz)` }[S.mode];
  const H = [['# G track CSV', VER], ['# run_name', m.name], ['# start_local', fmtDT(m.start) + ' (UTC' + tzs + ')'], ['# start_epoch_ms', m.start], ['# duration_s', f2(m.dur, 3)],
  ['# place', m.place || ''], ['# start_lat', m.lat ?? ''], ['# start_lon', m.lon ?? ''], ['# vehicle', m.vehicle || ''], ['# condition', m.condition || ''], ['# notes', m.notes || ''],
  ['# sampling_hz_mean', f2(d.fs, 2)], ['# samples', d.n], ['# gps_fixes', run.gps.length],
  ['# axes', 'ISO 8855 vehicle axes: x forward / y left / z up. Gx>0 acceleration, Gx<0 braking, Gy>0 leftward (left turn), yaw>0 counter-clockwise (left)'],
  ['# correction_mode', modeTxt], ['# lowpass', S.filter === 'none' ? 'none' : `${S.filter} fc=${S.fc}Hz ${S.zeroPhase ? 'zero-phase (forward-backward)' : 'causal'}`],
  ['# sign_flips', `x:${S.flipX} y:${S.flipY} yaw:${S.flipYaw}`], ['# sensor_invert', c.invert],
  ['# calib_R_row_x (device->vehicle)', c.R[0].map(v => v.toFixed(6)).join(' ')], ['# calib_R_row_y', c.R[1].map(v => v.toFixed(6)).join(' ')], ['# calib_R_row_z', c.R[2].map(v => v.toFixed(6)).join(' ')],
  ['# calib_f0_m_s2', c.f0.map(v => v.toFixed(4)).join(' ')], ['# calib_gyro_bias_deg_s', c.w0.map(v => v.toFixed(4)).join(' ')], ['# calib_forward_method', c.fwdMethod], ['# calib_time', fmtDT(c.time)],
  ['# raw_columns', 'fx..fz=accelerationIncludingGravity, ux..uz=acceleration (device frame m/s2), rot_*=rotationRate deg/s'], ['# demo_data', !!m.demo]];
  const cols = ['time_s', 'datetime_local', 'Gx_G', 'Gy_G', 'Gz_G', 'G_horizontal_G', 'yaw_rate_rad_s', 'speed_kmh', 'lat', 'lon', 'gps_fix', 'gps_speed_kmh', 'gps_alt_m', 'gps_acc_m', 'gps_heading_deg', 'marker', 'fx', 'fy', 'fz', 'ux', 'uy', 'uz', 'rot_alpha', 'rot_beta', 'rot_gamma'];
  const out = H.map(r => r.map(csvCell).join(',')); out.push(cols.join(','));
  const S0 = run.samples; let gi = 0, mi = 0; const mk = (run.markers || []).slice().sort((a, b) => a.t - b.t);
  for (let i = 0; i < d.n; i++) {
    const t = d.t[i]; let fix = null; while (gi < run.gps.length && run.gps[gi].t <= t) fix = run.gps[gi++];
    let mlab = ''; while (mi < mk.length && mk[mi].t <= t) mlab += (mlab ? '/' : '') + mk[mi++].label;
    const p = C.gpsAt(run.gps, t), dt = new Date(m.start + t * 1000);
    const row = [t.toFixed(4), `${fmtDT(dt.getTime())}.${String(dt.getMilliseconds()).padStart(3, '0')}`, d.ax[i].toFixed(4), d.ay[i].toFixed(4), d.az[i].toFixed(4), d.G[i].toFixed(4), d.yaw[i].toFixed(4), (d.v[i] * 3.6).toFixed(2),
    p ? p.lat.toFixed(7) : '', p ? p.lon.toFixed(7) : '', fix ? 1 : 0, fix && fix.spd != null ? (fix.spd * 3.6).toFixed(2) : '', fix && fix.alt != null ? fix.alt.toFixed(1) : '', fix && fix.acc != null ? fix.acc.toFixed(1) : '', fix && fix.hdg != null ? fix.hdg.toFixed(1) : '', csvCell(mlab)];
    for (let k = 1; k < NS; k++) { const v = S0[i * NS + k]; row.push(isNaN(v) ? '' : v.toFixed(4)); }
    out.push(row.join(','));
  }
  const name = `Gtrack_${m.name.replace(/[^0-9A-Za-z_\- ]/g, '').replace(/\s+/g, '_')}.csv`;
  shareOrDownload(new Blob(['﻿' + out.join('\r\n')], { type: 'text/csv' }), name);
}
async function shareOrDownload(blob, name) {
  try { const f = new File([blob], name, { type: blob.type }); if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: name }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
async function backupOut(runs) {
  const all = []; for (const m of runs) { const r = await DB.getRun(m.id); all.push({ meta: m, samples: Array.from(r.samples), gps: r.gps, markers: r.markers }); }
  shareOrDownload(new Blob([JSON.stringify({ app: 'G track', ver: VER, settings: S, runs: all })], { type: 'application/json' }), `Gtrack_backup_${fmtDT(Date.now()).replace(/[: ]/g, '-')}.json`);
}
async function backupIn(file) {
  if (!file) return;
  try { const j = JSON.parse(await file.text()); let n = 0; for (const r of j.runs || []) { await DB.putRun(r.meta); await DB.putChunk({ runId: r.meta.id, seq: 0, s: r.samples, g: r.gps || [], m: r.markers || [] }); n++; } toast(`${n} 件を読み込みました`); runsSheet(); } catch (e) { toast('読み込み失敗: ' + e.message, 4000); }
}

// ================= シート: 設定 =================
const sel = (k, opts) => `<select data-k="${k}">${opts.map(([v, l]) => `<option value="${v}" ${String(S[k]) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
const num = (k, step, min, max) => `<input type="number" data-k="${k}" value="${S[k]}" step="${step}" min="${min}" max="${max}" inputmode="decimal">`;
const chk = k => `<input type="checkbox" data-k="${k}" ${S[k] ? 'checked' : ''}>`;
const txt = k => `<input type="text" data-k="${k}" value="${esc(S[k])}">`;
const row = (l, ctl, note) => `<div class="row"><label>${l}${note ? `<span class="note">${note}</span>` : ''}</label>${ctl}</div>`;
function bindSettings(B, after) {
  B.querySelectorAll('[data-k]').forEach(el => el.onchange = () => {
    const k = el.dataset.k; let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? parseFloat(el.value) : el.value;
    if (el.type === 'number' && !isFinite(v)) return; S[k] = v; if (k === 'carColor') S.carIri = false; saveS(); applySettings(k); if (after) after(k);
  });
}
function applySettings(k) {
  if (['mode', 'bfc', 'filter', 'fc', 'zeroPhase', 'flipX', 'flipY', 'flipYaw'].includes(k)) { newProc(); if (state.play) reprocessPlay(); }
  if (k === 'maxG') { dialCache = null; drawPlayTrack(); }
  if (k === 'yawUnit') applyHV();
  if (['autoRange', 'yawUnit', 'maxG', 'gzMax', 'yawMaxDeg', 'spdMax'].includes(k) && state.play) state.play.rng = null;
  if (['fc', 'filter', 'mode', 'zeroPhase'].includes(k) && state.play) state.play.rng = null;
  if (k === 'power') applyPower();
  if (k === 'liveTrail') updLive();
  if (k === 'tiles') setTiles(); if (['trackColor', 'spdMax', 'trkGMax', 'trkProg', 'gzMax', 'yawMaxDeg', 'yawUnit'].includes(k)) drawPlayTrack(); if (k === 'showMax') applyHV(); if (k === 'carColor' && mapOK) GMap.setCarLook(S.carColor, carImg());
  if (k === 'carBody' && !$('sheet').classList.contains('hidden')) setTimeout(() => optSheet('car'), 0);
  if (['car3d', 'carSize', 'carPx', 'carColor', 'rimColor', 'carBody', 'cust'].includes(k) && window.Car3D && mapOK) { Car3D.enable(S.car3d, car3dOpts()); GMap.set2D(!(S.car3d && Car3D.isReady())); } if (k === 'follow') setFollow(S.follow); if (k === 'mapHeadUp') updHdgBtn(); if (k === 'gateR') drawGates();
  if (k === 'markersOn') updMarkBtn(); if (k === 'wakeLock') reqWake();
  if (k === 'invert') toast('センサー符号は次回の0点合わせから反映されます');
}
// R34 GT-R の当時の販売色（カラーコード＋色名）。RGBはメーカー非公表のため見た目からの近似色。
// 3番目の true = 見る角度で色が変わる塗装（虹色の干渉効果で近似）
const PAINTS = [
  ['#0a3d9e', 'TV2 ベイサイドブルー'], ['#2a2448', 'LV4 ミッドナイトパープルII', true], ['#3b2a63', 'LX0 ミッドナイトパープルIII', true],
  ['#85898e', 'KV2 アスリートシルバー'], ['#b8bcc0', 'KR4 ソニックシルバー'], ['#a6a9ae', 'WV2 スパークリングシルバー'],
  ['#f2f2ef', 'QM1 ホワイト'], ['#eceae4', 'QX1 ホワイトパール'], ['#121316', 'GV1 ブラックパール'],
  ['#b3121b', 'AR2 アクティブレッド'], ['#efc11a', 'EV1 ライトニングイエロー'], ['#b8a17e', 'EY0 シリカブレス'],
  ['#9aa58a', 'JW0 ミレニアムジェイド'], ['#b4b6b8', 'KY0 Z-tune専用シルバー'], ['#e8e8e6', 'ニスモホワイト（参考）']];
const RIMS = [['#ffffff', '元の色'], ['#5a5e66', 'ガンメタ'], ['#2a2a2c', 'ブラック'], ['#b08a4a', 'ブロンズ'], ['#d9dde3', 'ハイパーシルバー']];
// ---- 設定: カテゴリごとに折りたたみ。開いていたカテゴリは記憶 ----
const optOpen = new Set(['items']);
const colorIn = (attr, v) => `<input type="color" ${attr} value="${esc(v)}" style="width:46px;height:34px;border:0;background:none;padding:0">`;
const chipBtns = (list, attr, cur) => `<div class="btns">${list.map(([c, l, f], i) => `<button class="btn g" ${attr}="${c}" data-i="${i}" style="padding:6px 10px${cur && cur === c ? ';outline:2px solid #6cc6d9' : ''}"><span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${f ? `linear-gradient(135deg,${c},#5a8a7a 55%,#8a6a3a)` : c};border:1px solid #999;vertical-align:-2px;margin-right:4px"></span>${l}</button>`).join('')}</div>`;
let custAll = false;
const polys = n => n >= 1e4 ? `${(n / 1e4).toFixed(1)}万ポリゴン` : `${n}ポリゴン`;
const escH = t => String(t).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
// 自分の3Dモデル（端末内のみ）の設定欄。色は Z-tune とは別の設定（S.cust.color）で、最初は元の色のまま
async function renderCust() {
  const box = $('custBox'); if (!box) return;
  if (!window.Car3D) { box.innerHTML = '<div class="muted">3Dの準備中です。少し待ってから開き直してください。</div>'; return; }
  const info = await Car3D.customInfo(), c = S.cust;
  const pick = `<label class="btn g">${info ? '別のファイル' : 'ファイルを選ぶ'}<input type="file" id="custF" hidden></label>`;
  let h = row('モデルのファイル', pick, '.zip（FBX＋テクスチャ、解凍不要）/ .fbx / .glb / .gltf。この端末の中だけに保存し、外部へは送信しません');
  if (info) {
    h += `<div class="muted" style="padding:4px 0">${escH(info.name)}${info.tris ? ` ・ ${polys(info.tris)} ・ テクスチャ ${info.tex}枚 ・ 全長 ${info.len.toFixed(2)}m<br>${info.wheels ? `タイヤ ${info.wheels}本を検出（車速に合わせて回転）` : 'タイヤの部品が見つからないため、タイヤは回りません'}` : '（保存済み・読み込み待ち）'}</div>
      <div class="btns"><button class="btn g" id="custRot">90°回転</button><button class="btn g" id="custFlip">前後反転</button><button class="btn g" id="custDel">削除</button></div>`;
    h += row('色', `<select id="custMode"><option value="0"${c.recolor ? '' : ' selected'}>元の色のまま</option><option value="1"${c.recolor ? ' selected' : ''}>ボディ色を変える</option></select>`);
    if (c.recolor && info.mats) {
      h += row('ボディ色', colorIn('id="custCol"', c.color)) + chipBtns(PAINTS, 'data-cpreset', c.color);
      const cands = info.mats.filter(m => m[2] && m[2].cand), list = custAll ? info.mats : (cands.length ? cands : info.mats.slice(0, 5));
      const short = n => n.replace(/^.*[:|]/, '').replace(/_Material\d*$/i, '') || n;
      h += `<div class="muted" style="padding:8px 0 2px">塗る部品</div>` + list.slice(0, custAll ? 40 : 6).map(([n, t, lk]) => `<label class="row" style="justify-content:flex-start;gap:8px"><input type="checkbox" data-cpaint="${escH(n)}"${c.paint.includes(n) ? ' checked' : ''}><span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${lk ? lk.hex : '#000'};border:1px solid #999"></span><span>${escH(short(n))}</span><span class="note" style="margin-left:auto">${(t / 1e3).toFixed(1)}k</span></label>`).join('') +
        `<div class="btns"><button class="btn g" id="custAll">${custAll ? '候補だけ表示' : 'すべての部品を表示'}</button></div>`;
    }
  }
  box.innerHTML = h;
  const upd = () => { saveS(); applySettings('cust'); };
  $('custF').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    const STG = { read: 'ファイルを読み込み中', unzip: 'zipを展開中', parse: '3D形状を解析中', tex: 'テクスチャを読み込み中', fit: '向き・大きさを合わせ中', save: '端末に保存中' };
    try {
      const inf = await Car3D.importFile(f, st => toast(`${STG[st] || st}…（${(f.size / 1048576).toFixed(1)}MB）`, 120000));
      S.cust = Object.assign({}, DEF.cust, { color: S.cust.color, iri: S.cust.iri }); custAll = false; // 最初は元の色のまま
      S.carBody = 'custom'; S.car3d = true; saveS(); applySettings('carBody');
      toast(`読み込みました（${polys(inf.tris)}）`); optSheet('car');
      if (inf.saveError) dlg('表示はできましたが、端末に保存できませんでした。次にアプリを開いた時は、もう一度ファイルを選んでください。', [{ t: 'OK', v: 1 }], `<p class="muted">${escH(inf.saveError)}</p>`);
    } catch (er) { toast('', 1); dlg('モデルを読み込めませんでした', [{ t: 'OK', v: 1 }], `<p>${escH(String(er && er.message || er))}</p><p class="muted">この画面のスクリーンショットを送ってもらえれば原因を調べます。</p>`); }
  };
  if (!info) return;
  $('custRot').onclick = () => { c.rot = ((c.rot || 0) + 1) % 4; upd(); };
  $('custFlip').onclick = () => { c.flip = !c.flip; upd(); };
  $('custDel').onclick = async () => { await Car3D.removeCustom(); S.carBody = 'ztune'; S.cust = Object.assign({}, DEF.cust); saveS(); applySettings('carBody'); optSheet('car'); };
  $('custMode').onchange = e => {
    c.recolor = e.target.value === '1';
    if (c.recolor && !c.paint.length) { const cd = (info.mats || []).find(m => m[2] && m[2].cand); if (cd) c.paint = [cd[0]]; }
    if (!c.recolor) custAll = false;
    upd(); renderCust();
  };
  if ($('custCol')) $('custCol').onchange = e => { c.color = e.target.value; c.iri = false; upd(); renderCust(); };
  box.querySelectorAll('[data-cpreset]').forEach(b => b.onclick = () => { c.color = b.dataset.cpreset; c.iri = !!PAINTS[+b.dataset.i][2]; upd(); renderCust(); });
  if ($('custAll')) $('custAll').onclick = () => { custAll = !custAll; renderCust(); };
  box.querySelectorAll('[data-cpaint]').forEach(el => el.onchange = () => { const n = el.dataset.cpaint; c.paint = c.paint.filter(x => x !== n); if (el.checked) c.paint.push(n); upd(); });
}

function optSheet(focus) {
  if (focus) optOpen.add(focus);
  const c = state.calib, ang = c ? C.calibAngles(c) : null;
  const iv = S.intervals.map((v, i) => `<div class="row"><label>${v.type === 'acc' ? '加速' : '減速'} ${v.from}→${v.to} km/h</label><button class="btn g" data-del-iv="${i}">削除</button></div>`).join('');
  const gt = S.gates.map((g, i) => `<div class="row"><label>${esc(g.name)}<span class="note">${g.lat.toFixed(6)}, ${g.lon.toFixed(6)}</span></label><button class="btn g" data-del-gt="${i}">削除</button></div>`).join('');
  const gopt = S.gates.map((g, i) => `<option value="${i}">${esc(g.name)}</option>`).join('');
  const sc = S.sections.map((s, i) => `<div class="row"><label>${esc(S.gates[s.a]?.name || '?')} → ${esc(S.gates[s.b]?.name || '?')} ${s.a === s.b ? '（ラップ）' : ''}</label><button class="btn g" data-del-sc="${i}">削除</button></div>`).join('');
  const sec = (id, title, sub, body) => `<details class="osec" data-sec="${id}" ${optOpen.has(id) ? 'open' : ''}><summary><b>${title}</b><span>${sub}</span></summary><div class="grp">${body}</div></details>`;
  const ITEMS = [['gx', '前後G'], ['gy', '横G'], ['yaw', 'ヨーレート'], ['spd', '車速'], ['gz', '上下G'], ['G', '合成G'], ['yacc', 'ヨー角加速度（波形のみ）']];
  openSheet('設定', [
    sec('items', '表示する項目と色', '数値バー・波形・最大値バー',
      `<div class="row" style="min-height:0;padding:8px 0 2px;border:0"><label class="muted">項目</label><span class="muted" style="width:46px;text-align:center">色</span><span class="muted" style="width:40px;text-align:center">数値</span><span class="muted" style="width:40px;text-align:center">波形</span></div>
      ${ITEMS.map(([k, l]) => `<div class="row"><label>${l}</label>${colorIn(`data-col="${k}"`, colOf(k))}<span style="width:40px;text-align:center">${k === 'yacc' ? '<span class="muted">—</span>' : `<input type="checkbox" data-chon="${k}" ${S.ch[k] ? 'checked' : ''}>`}</span><span style="width:40px;text-align:center"><input type="checkbox" data-gon="${k}" ${S.gch[k] ? 'checked' : ''}></span></div>`).join('')}
      ${row('最大値のバー（MAX 加速・減速・左・右）を表示', chk('showMax'))}
      ${row('ヨーレートの単位', sel('yawUnit', [['deg', '°/s'], ['rad', 'rad/s']]))}
      <div class="btns"><button class="btn g" id="colR">色を初期値に戻す</button></div>
      <div class="muted" style="padding-bottom:8px">「数値」は上のバー、「波形」は波形の段の表示です。色は両方で共通です。波形の並びは上から 前後G → 横G → ヨー → … → 車速（いちばん下）です。</div>`),
    sec('range', '表示レンジ（最大値）', 'Gボール・波形・地図の色 共通',
      `${row('Gの最大値', num('maxG', 0.05, 0.1, 3), 'Gボールの外周、波形の前後G・横G・合成Gの縦軸、地図の軌跡が真っ赤になるG')}
      ${row('上下Gの最大値', num('gzMax', 0.05, 0.1, 3))}
      ${row(`ヨーレートの最大値（°/s）`, num('yawMaxDeg', 5, 5, 180), 'ヨー角加速度の段はこの3倍（°/s²）')}
      ${row('車速の最大値（km/h）', num('spdMax', 10, 20, 400))}
      ${row('再生時は記録の最大値に自動で合わせる', chk('autoRange'), 'オフ＝上の値で固定（計測中と同じ目盛りで比べられる）')}`),
    sec('ball', 'Gボール', '軌跡・最大値の外周',
      `${row('玉の残像の数', num('trailLen', 1, 0, 40))}${row('最大値の外周（摩擦円）を表示', chk('showPeak'))}`),
    sec('wave', '波形・ノイズ（なまし）', `いま ${S.fc}Hz`,
      `${row('なまし（カットオフ周波数 Hz）', sel('fc', [[0.5, '0.5（かなり滑らか）'], [1, '1'], [2, '2（標準）'], [3, '3'], [5, '5'], [10, '10（細かい振動も見る）']]), '低いほど滑らか。速い動きやピーク値も丸まります。数値バー・Gボール・波形すべてに効きます')}
      ${row('フィルタの種類', sel('filter', [['bw2', '2次バターワース（標準）'], ['iir1', '1次'], ['ma', '移動平均'], ['none', 'なし']]))}
      ${row('再生・解析はゼロ位相（遅れ0）', chk('zeroPhase'))}
      ${row('表示幅（計測中）', sel('span', [[10, '10秒'], [30, '30秒'], [60, '60秒'], [120, '120秒']]))}
      ${row('表示幅（再生時）', sel('playSpan', [[0, '全体（カーソルが動く）'], [10, '10秒'], [30, '30秒'], [60, '60秒'], [120, '120秒']]), '波形をダブルタップでも切り替え')}
      ${row('再生速度', sel('playRate', [[0.25, '×0.25'], [0.5, '×0.5'], [1, '×1'], [2, '×2'], [4, '×4']]))}`),
    sec('map', '地図', S.tiles === 'apple' ? 'Apple風' : '画像タイル',
      `${row('地図の種類', sel('tiles', GStyle.LIST))}
      ${row('走った軌跡を表示（記録していない時）', chk('liveTrail'), '記録中は常に表示します')}
      ${row('軌跡の色分け（再生時）', sel('trackColor', TRK_OPTS))}
      ${row('軌跡が真っ赤になるG（0＝Gの最大値と同じ）', num('trkGMax', 0.05, 0, 3))}
      ${row('再生位置まで色付け（未走行はグレー）', chk('trkProg'))}
      ${row('自車に追従', chk('follow'))}${row('進行方向を上にする（車は上向きに固定）', chk('mapHeadUp'))}
      ${row('向きの追従の滑らかさ（秒）', num('hdgTau', 0.1, 0.1, 3), '大きいほどゆっくり回る')}`),
    sec('car', '地図の車', S.car3d ? (S.carBody === 'custom' ? '3D（自分のモデル）' : '3D（R34 Z-tune）') : '2D',
      `${row('3Dで表示', chk('car3d'))}
      ${row('車の大きさ', sel('carSize', [['fixed', '見やすい大きさ（ズームしても一定）'], ['real', '実寸']]))}
      ${row('見やすい大きさの全長（px）', num('carPx', 4, 24, 200))}
      <h3>車のモデル</h3>
      ${row('使うモデル', sel('carBody', [['ztune', 'R34 Z-tune（標準）'], ['custom', '自分のモデル（この端末内）']]), S.carBody === 'ztune' ? '初回は約22MBを読み込みます（2回目以降は端末に保存）' : '')}
      ${S.carBody === 'custom' ? '<div id="custBox"></div>' : `${row('ボディ色', colorIn('data-k="carColor"', S.carColor))}${chipBtns(PAINTS, 'data-paint', S.carColor)}
      ${row('ホイール色', colorIn('data-k="rimColor"', S.rimColor), '白＝元の色のまま')}${chipBtns(RIMS, 'data-rim', S.rimColor)}`}
      <h3>2D表示</h3>
      ${row('2D表示の時に自分の画像を使う', `<label class="btn g">画像を選ぶ<input type="file" id="carF" accept="image/*" hidden></label>`, '真上から見た画像で、車の前が上向きのもの')}
      ${carImg() ? '<div class="btns"><button class="btn g" id="carX">画像をやめて標準の車に戻す</button></div>' : ''}`),
    sec('power', '発熱・電池', { eco: '省電力', normal: '標準', high: 'なめらか' }[S.power] || '標準',
      `${row('画面の動き', sel('power', [['eco', '省電力（1秒に15回・地図の解像度を下げる）'], ['normal', '標準（1秒に30回）'], ['high', 'なめらか（1秒に60回・発熱しやすい）']]), 'スマホが熱くなる時は「省電力」に。記録・計測の精度は変わりません（センサーは別に動いています）')}`),
    sec('rec', '記録', `自動 ${S.trigThr}G で開始`,
      `${row('自動記録: 開始G', num('trigThr', 0.05, 0.05, 2))}${row('自動記録: 停止G', num('trigStop', 0.02, 0.01, 1))}
      ${row('停止Gを下回ってから停止までの秒数', num('trigHold', 1, 1, 60))}${row('開始前のさかのぼり秒数（プリトリガー）', num('trigPre', 1, 0, 30))}
      ${row('最大記録時間（分）', num('trigMaxMin', 5, 1, 240))}
      ${row('計測中は画面を消さない', chk('wakeLock'), '画面が消えると記録は一時停止します（そこまでは自動保存）')}
      ${row('記録地点の地名を自動取得', chk('geocode'), 'OpenStreetMap Nominatimに開始地点の座標を1回送信')}
      ${row('マーカーボタンを表示', chk('markersOn'))}${row('マーカーのラベル（カンマ区切り）', txt('markerLabels'))}
      ${row('車両（記録に付ける情報）', txt('vehicle'))}${row('条件（路面・タイヤなど）', txt('condition'))}`),
    sec('lap', '区間計測・ラップ', `速度区間 ${S.intervals.length} / ゲート ${S.gates.length}`,
      `<h3>速度区間</h3>${iv}
      <div class="btns"><select id="ivT" style="max-width:none"><option value="acc">加速</option><option value="dec">減速</option></select><input type="number" id="ivA" value="0" style="width:70px"> → <input type="number" id="ivB" value="100" style="width:70px"> km/h <button class="btn g" id="ivAdd">追加</button></div>
      <div class="muted">0km/h起点は「停止(1km/h未満)から動き出した瞬間」、0km/h終点は「1km/h未満になった瞬間」。時間には±0.3秒程度の誤差があり得ます。</div>
      <h3>GPSゲート（ラップ・区間タイム）</h3>${gt || '<p class="muted">ゲートがありません。地図の「Mode」から現在地や地図中心を登録できます。</p>'}
      ${row('ゲートの許容半径 m（GPS誤差の許容）', num('gateR', 1, 3, 100))}
      ${S.gates.length ? `<div class="btns"><select id="scA">${gopt}</select> → <select id="scB">${gopt}</select><button class="btn g" id="scAdd">区間を追加</button></div><div class="muted">同じゲート同士を選ぶとラップタイムになります。</div>` : ''}${sc}`),
    sec('sensor', 'センサー・0G合わせ・補正', c ? '0G合わせ済み' : '0G未設定',
      `<div class="muted" style="padding:8px 0">${c ? `設定 ${fmtDT(c.time)} ／ 端末の傾き ${f2(ang.tiltDeg, 1)}° ／ 静止ばらつき ${f2(ang.std, 3)}G ／ 前方向: ${c.fwdMethod === 'accel' ? '加速で確定' : c.fwdMethod === 'keep' ? '加速キャリブを維持' : '端末の向きから推定'}` : '未設定'}</div>
      <div class="btns"><button class="btn" id="calZ">0G合わせ（静止）</button><button class="btn" id="calF">0G合わせ＋前方向（加速）</button></div>
      ${row('補正モード', sel('mode', [['raw', '生値（0G合わせのみ）'], ['A', '補正A：OS姿勢推定で重力除去'], ['B', '補正B：GPS車速×ヨーレートで相補補正']]), '生値は勾配・カント・ロールの影響を含みます（横G誤差 ≈ g·sinφ、φ=1°で0.017G）')}
      ${row('補正Bのカットオフ Hz', num('bfc', 0.02, 0.02, 1))}
      ${row('センサー符号', sel('invert', [['auto', `自動（${IOS ? 'iPhone: 反転' : '仕様どおり'}）`], ['on', '反転する'], ['off', '反転しない']]))}
      ${row('前後Gを反転', chk('flipX'))}${row('横Gを反転', chk('flipY'))}${row('ヨーレートを反転', chk('flipYaw'))}
      <div class="muted" style="padding:6px 0 10px">確認方法: 軽くブレーキ → 玉が上へ。右カーブ → 玉が右へ。逆なら反転を切り替えるか、「データ → 解析 → 整合チェック」で推奨設定を自動判定できます。</div>`),
    sec('about', 'このアプリについて・初期化', `v${VER}`,
      `<div class="muted" style="padding:8px 0">G track ${VER}<br>座標系: ISO 8855（x前方・y左・z上）。前後G&gt;0 加速 / &lt;0 減速、横G&gt;0 左向き（左旋回）、ヨー&gt;0 左回り。Gボールは体が受ける慣性力の向き（減速で上、左旋回で右）に動きます。<br>サンプリング周波数（推定）: ${state.proc ? f2(state.proc.fs, 1) + ' Hz' : '-'}</div>
      <div class="btns"><button class="btn g" id="rstS">設定を初期値に戻す</button></div>`)
  ].join(''), B => {
    bindSettings(B, k => { if (['span', 'playSpan', 'playRate', 'fc'].includes(k)) { S[k] = +S[k]; saveS(); applySettings(k); } });
    B.querySelectorAll('details.osec').forEach(d => d.addEventListener('toggle', () => { d.open ? optOpen.add(d.dataset.sec) : optOpen.delete(d.dataset.sec); }));
    if (focus) { const d = B.querySelector(`[data-sec="${focus}"]`); if (d) setTimeout(() => d.scrollIntoView({ block: 'start' }), 30); }
    B.querySelectorAll('[data-chon]').forEach(el => el.onchange = () => { S.ch[el.dataset.chon] = el.checked; saveS(); applyHV(); });
    B.querySelectorAll('[data-gon]').forEach(el => el.onchange = () => { S.gch[el.dataset.gon] = el.checked; saveS(); });
    B.querySelectorAll('[data-col]').forEach(el => el.oninput = () => { S.col[el.dataset.col] = el.value; saveS(); applyColors(); });
    renderCust();
    B.querySelectorAll('[data-paint]').forEach(b => b.onclick = () => { S.carColor = b.dataset.paint; S.carIri = !!PAINTS[+b.dataset.i][2]; saveS(); applySettings('carColor'); optSheet(); });
    B.querySelectorAll('[data-rim]').forEach(b => b.onclick = () => { S.rimColor = b.dataset.rim; saveS(); applySettings('rimColor'); optSheet(); });
    $('colR').onclick = () => { S.col = Object.assign({}, DEF.col); saveS(); applyColors(); optSheet(); };
    $('carF').onchange = e => { const f = e.target.files[0]; if (!f) return; const img = new Image(); img.onload = () => { const k = Math.min(1, 160 / Math.max(img.width, img.height)), cv = document.createElement('canvas'); cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k); cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height); const u = cv.toDataURL('image/png'); try { localStorage.setItem('gtrack.carimg', u); } catch (er) { return toast('画像を保存できませんでした'); } if (mapOK) GMap.setCarLook(S.carColor, u); toast('車の画像を変更しました'); optSheet(); }; img.src = URL.createObjectURL(f); };
    if ($('carX')) $('carX').onclick = () => { try { localStorage.removeItem('gtrack.carimg'); } catch (e) { } if (mapOK) GMap.setCarLook(S.carColor, ''); optSheet(); };
    $('calZ').onclick = () => { closeSheet(); calibFlow(false); }; $('calF').onclick = () => { closeSheet(); calibFlow(true); };
    $('ivAdd').onclick = () => { const a = +$('ivA').value, b = +$('ivB').value, t = $('ivT').value; if (t === 'acc' ? a >= b : a <= b) return toast(t === 'acc' ? '加速は 開始 < 終了 にしてください' : '減速は 開始 > 終了 にしてください'); S.intervals.push({ type: t, from: a, to: b }); saveS(); optSheet(); };
    if ($('scAdd')) $('scAdd').onclick = () => { S.sections.push({ a: +$('scA').value, b: +$('scB').value }); saveS(); optSheet(); };
    $('rstS').onclick = async () => { if (await dlg('設定を初期値に戻しますか？（記録データは消えません）', [{ t: '戻す', v: 1, c: 'r' }, { t: 'キャンセル', v: 0, c: 'g' }])) { const keep = { gates: S.gates, sections: S.sections }; S = Object.assign(JSON.parse(JSON.stringify(DEF)), keep); saveS(); newProc(); dialCache = null; applyColors(); optSheet(); } };
    B.addEventListener('click', e => {
      const t = e.target; if (t.dataset.delIv != null) { S.intervals.splice(+t.dataset.delIv, 1); saveS(); optSheet(); }
      if (t.dataset.delGt != null) { const i = +t.dataset.delGt; S.gates.splice(i, 1); S.sections = S.sections.filter(s => s.a !== i && s.b !== i).map(s => ({ a: s.a > i ? s.a - 1 : s.a, b: s.b > i ? s.b - 1 : s.b })); saveS(); drawGates(); optSheet(); }
      if (t.dataset.delSc != null) { S.sections.splice(+t.dataset.delSc, 1); saveS(); optSheet(); }
    });
  });
}
function modeSheet() {
  const mini = k => k.split('').map(c => `<i class="${c}" style="flex:${DEFSZ[c]}">${c === 'm' ? '地図' : c === 'b' ? 'G' : '波形'}</i>`).join('');
  openSheet(state.phase === 'play' ? '表示モード（再生中）' : '表示モード（計測中）', `<div class="muted" style="padding:0 2px 8px">計測中と再生中で、別々の表示モードを記憶します。</div><div class="grp"><div class="lay">${LAYOUTS.map(([k, l]) => `<button data-l="${k}" class="${LAY() === k ? 'sel' : ''}">${mini(k)}<span>${l}</span></button>`).join('')}</div>
  <div class="muted" style="padding-bottom:10px">各表示の境目にある灰色のつまみを上下にドラッグすると大きさを変えられます（モードごとに記憶）。</div><div class="btns"><button class="btn g" id="szR">このモードの大きさを初期値に戻す</button></div></div>`, B => {
    B.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { S[state.phase === 'play' ? 'layoutPlay' : 'layout'] = b.dataset.l; saveS(); closeSheet(); });
    $('szR').onclick = () => { delete S.sizes[LAY()]; saveS(); closeSheet(); };
  });
}
function mapSheet() {
  openSheet('地図 (Mode)', `<div class="grp">${row('地図の種類', sel('tiles', GStyle.LIST))}${row('軌跡の色分け（再生時）', sel('trackColor', TRK_OPTS))}${row('軌跡が真っ赤になるG', num('trkGMax', 0.05, 0.1, 3))}${row('再生位置まで色付け（未走行はグレー）', chk('trkProg'))}${row('自車に追従（左下の◎ボタンでも戻れます）', chk('follow'))}${row('進行方向を上にする（車は上向きに固定）', chk('mapHeadUp'))}${row('向きの追従の滑らかさ（秒）', num('hdgTau', 0.1, 0.1, 3), '大きいほどゆっくり回る。ふらつく場合は大きく')}</div>
  <div class="grp"><div class="muted" style="padding:8px 0">再生中は、地図の軌跡をタップするとその地点の時刻へ移動します。</div></div>
  <div class="grp"><h3>GPSゲートを登録</h3><div class="btns"><button class="btn" id="gtCur">現在地をゲートに</button><button class="btn g" id="gtCtr">地図の中心をゲートに</button></div><div class="muted">登録したゲートは Opt. の「GPSゲート」で区間（ラップ）に設定します。地図の中心は、地図をドラッグして合わせてください。</div></div>
  <div class="grp"><div class="btns"><button class="btn g" id="fitT">軌跡全体を表示</button></div></div>`, B => {
    bindSettings(B);
    const add = async (lat, lon) => { const name = await dlg('ゲート名', [{ t: '登録', v: 1, read: () => $('gtName').value || `G${S.gates.length + 1}` }, { t: 'キャンセル', v: 0, c: 'g' }], `<input type="text" id="gtName" value="G${S.gates.length + 1}" style="width:100%;max-width:none;margin-top:8px">`); if (!name) return; S.gates.push({ name, lat, lon }); saveS(); drawGates(); toast('ゲートを登録しました'); };
    $('gtCur').onclick = () => { const g = state.phase === 'play' ? posAt(state.play, state.play.t) : state.gpsLast; if (!g) return toast('位置がまだ取得できていません'); add(g.lat, g.lon); };
    $('gtCtr').onclick = () => { const c = GMap.center(); if (!c) return; add(c.lat, c.lon); };
    $('fitT').onclick = () => { const ll = state.play ? state.play.run.gps.map(g => [g.lon, g.lat]) : liveLL; if (mapOK && ll.length > 1) { closeSheet(); setFollow(false); setTimeout(() => GMap.fit(ll), 100); } };
  });
}

// ================= シート: 解析 =================
function anaSheet() {
  const p = state.play; if (!p) return toast('記録を再生中に開いてください');
  const d = p.d, run = p.run, m = run.meta, P = p.peak;
  const ivHtml = S.intervals.map(def => { const r = C.speedIntervals(d, def); return `<h3>${def.type === 'acc' ? '加速' : '減速'} ${def.from}→${def.to} km/h</h3>${r.length ? `<table class="t"><tr><th>#</th><th>開始</th><th>時間</th><th>距離</th><th>平均Gx</th><th></th></tr>${r.map((x, i) => `<tr><td>${i + 1}</td><td>${fmtEl(x.t0 - d.t[0])}</td><td><b>${f2(x.dt)} s</b></td><td>${f2(x.dist, 1)} m</td><td>${f2(x.meanGx)}</td><td><button class="btn g" style="padding:4px 8px;min-height:0" data-go="${x.t0}">表示</button></td></tr>`).join('')}</table>` : '<p class="muted">該当区間なし</p>'}`; }).join('');
  const scHtml = S.sections.map(s => { const A = S.gates[s.a], B = S.gates[s.b]; if (!A || !B) return ''; const r = C.sectionTimes(d, run.gps, A, B, S.gateR); return `<h3>${esc(A.name)} → ${esc(B.name)} ${s.a === s.b ? '（ラップ）' : ''}　通過 ${r.pa}回</h3>${r.res.length ? `<table class="t"><tr><th>#</th><th>開始</th><th>タイム</th><th>距離</th><th>ゲートからのずれ</th></tr>${r.res.map((x, i) => `<tr><td>${i + 1}</td><td>${fmtEl(x.t0 - d.t[0])}</td><td><b>${f2(x.dt)} s</b></td><td>${f2(x.dist, 0)} m</td><td>${f2(x.miss, 1)} m</td></tr>`).join('')}</table>` : '<p class="muted">該当区間なし（許容半径を広げると拾える場合があります）</p>'}`; }).join('');
  const cc = C.consistency(d, run.gps);
  const cr = (c, l) => `<tr><td>${l}</td><td>${isNaN(c.r) ? '-' : f2(c.r, 3)}</td><td>${isNaN(c.slope) ? '-' : f2(c.slope, 3)}</td><td>${isNaN(c.icpt) ? '-' : f2(c.icpt, 3)}</td><td>${isNaN(c.rms) ? '-' : f2(c.rms, 3)}</td><td>${c.n}</td></tr>`;
  const need = cc.need, bad = need.x < 0 || need.y < 0 || need.yaw < 0;
  const cmpHtml = p.cmp.map((cm, j) => `<div class="row"><label><span style="color:${cm.color === '#ffffff' ? '#333' : cm.color}">■</span> 比較${j + 1}: ${esc(cm.name)}<span class="note">時間オフセット ${f2(cm.off)} s（比較側の時刻 = 基準 + オフセット）</span></label></div><div class="btns">${[-1, -0.1, 0.1, 1].map(v => `<button class="btn g" data-off="${j}:${v}">${v > 0 ? '+' : ''}${v}</button>`).join('')}<select data-align="${j}" style="max-width:none"><option value="">自動で揃える…</option><option value="start">記録開始</option><option value="trig">最初に開始Gを超えた時刻</option><option value="iv">最初の速度区間の開始</option><option value="gate">最初のゲート通過</option></select></div>`).join('');
  openSheet('解析', `
  <div class="grp"><h3>概要</h3><div class="muted" style="padding:6px 0">${esc(m.name)} ／ ${fmtDT(m.start)} ／ ${f2(d.t[d.n - 1] - d.t[0], 1)} 秒 ／ ${f2(d.fs, 1)} Hz ／ GPS ${run.gps.length} 点 ／ 補正 ${S.mode}${S.mode === 'B' ? `（推定バイアス Gx ${f2(d.bias.bx, 3)} / Gy ${f2(d.bias.by, 3)} G）` : ''}</div>
    <table class="t"><tr><th>最大値</th><th>G</th></tr><tr><td>制動</td><td>${f2(P.brake)}</td></tr><tr><td>加速</td><td>${f2(P.acc)}</td></tr><tr><td>左（左旋回）</td><td>${f2(P.left)}</td></tr><tr><td>右（右旋回）</td><td>${f2(P.right)}</td></tr><tr><td>上下（＋/−）</td><td>${f2(P.up)} / ${f2(P.down)}</td></tr><tr><td>最高速</td><td>${f2(d.v.reduce((a, b) => Math.max(a, b), 0) * 3.6, 1)} km/h</td></tr></table></div>
  ${p.cmp.length ? `<div class="grp"><h3>重ね比較の位置合わせ</h3>${cmpHtml}</div>` : ''}
  <div class="grp"><h3>区間計測（速度）</h3>${ivHtml || '<p class="muted">Opt. で区間を追加してください</p>'}</div>
  <div class="grp"><h3>GPSゲート区間</h3>${scHtml || '<p class="muted">Opt. でゲートと区間を設定してください</p>'}</div>
  <div class="grp"><h3>FFT（周波数解析）</h3>
    ${row('チャンネル', `<select id="fCh"><option value="az">Gz（上下）</option><option value="ax">Gx（前後）</option><option value="ay">Gy（左右）</option><option value="yaw">ヨーレート</option><option value="G">G（合成）</option></select>`)}
    ${row('範囲', `<select id="fRg"><option value="view">波形の表示範囲</option><option value="all">記録全体</option></select>`)}
    ${row('窓関数', `<select id="fWin"><option value="hann">ハニング（周波数を見る）</option><option value="flattop">フラットトップ（振幅を正確に）</option><option value="rect">矩形</option></select>`)}
    ${row('ローパス前のデータで計算', `<input type="checkbox" id="fRaw" checked>`, 'ONにすると設定中のローパスで落とした成分も見えます')}
    ${row('縦軸を対数', `<input type="checkbox" id="fLog">`)}
    <div class="btns"><button class="btn" id="fGo">計算</button></div><div class="fig"><canvas id="cF"></canvas></div><div class="muted" id="fRes"></div></div>
  <div class="grp"><h3>整合チェック（センサーとGPSの突き合わせ）</h3>
    <div class="muted" style="padding:6px 0">GPS 1点ごと（約1秒）の平均値で比較。ヨー: 進行方位の変化率 −dψ/dt、Gx: dV/dt、Gy: V·γ（定常旋回で a_y ≈ V·γ。横すべり角の変化 β̇ を無視）。r=相関係数、傾き≈1・切片≈0 が理想。ヨーの行はGPS位置のノイズで相関が低めに出るため、主に符号の判定に使います。</div>
    <table class="t"><tr><th>比較</th><th>r</th><th>傾き</th><th>切片G</th><th>RMS</th><th>点数</th></tr>${cr(cc.cYaw, 'ヨー vs −dψ/dt')}${cr(cc.cX, 'Gx vs dV/dt')}${cr(cc.cY, 'Gy vs V·γ')}</table>
    <div class="muted" style="padding:6px 0">${cc.rows.length < 5 ? '判定には 18km/h 以上で走行した GPS 付きの記録が必要です。' : bad ? `符号が逆の可能性があります: ${[need.x < 0 ? 'Gx' : '', need.y < 0 ? 'Gy' : '', need.yaw < 0 ? 'ヨー' : ''].filter(Boolean).join('・')}` : '符号は整合しています。'}</div>
    ${bad ? '<div class="btns"><button class="btn r" id="applyN">推奨の反転設定を適用</button></div>' : ''}
    <div class="fig"><canvas id="cS"></canvas></div><div class="muted">散布図: 横軸 V·γ [G]、縦軸 Gy [G]。対角線上に乗るほど正確です。切片は路面カントや取付けの残差、傾きのずれは車速・ヨーの誤差を示します。</div></div>`, B => {
    B.addEventListener('click', e => {
      const t = e.target.closest('[data-go],[data-off]'); if (!t) return;
      if (t.dataset.go) { p.t = +t.dataset.go; closeSheet(); updMapPlay(true); }
      if (t.dataset.off) { const [j, v] = t.dataset.off.split(':'); p.cmp[+j].off = Math.round((p.cmp[+j].off + +v) * 100) / 100; anaSheet(); }
    });
    B.querySelectorAll('[data-align]').forEach(s => s.onchange = () => { const j = +s.dataset.align, cm = p.cmp[j]; const ev = (dd, rr) => { const v = s.value; if (v === 'start') return dd.t[0]; if (v === 'trig') { for (let i = 0; i < dd.n; i++) if (dd.G[i] >= S.trigThr) return dd.t[i]; return null; } if (v === 'iv') { const r = S.intervals[0] && C.speedIntervals(dd, S.intervals[0]); return r && r.length ? r[0].t0 : null; } if (v === 'gate') { const g = S.gates[0]; const r = g && C.gatePasses(rr.gps, g, S.gateR); return r && r.length ? r[0].t : null; } }; const a = ev(p.d, p.run), b = ev(cm.d, cm.run); if (a == null || b == null) return toast('どちらかの記録で該当イベントが見つかりません'); cm.off = Math.round((b - a) * 100) / 100; p.t = a; anaSheet(); });
    if ($('applyN')) $('applyN').onclick = () => { if (need.x < 0) S.flipX = !S.flipX; if (need.y < 0) S.flipY = !S.flipY; if (need.yaw < 0) S.flipYaw = !S.flipYaw; saveS(); newProc(); reprocessPlay(); toast('反転設定を更新しました（Opt.で確認できます）'); anaSheet(); };
    $('fGo').onclick = () => fftRun(); setTimeout(() => { scatter(cc); fftRun(); }, 30);
  });
  function fftRun() {
    const k = $('fCh').value; let dd = d;
    if ($('fRaw').checked) dd = C.processRun(run, Object.assign(procSet(), { filter: 'none' }));
    let i0 = 0, i1 = dd.n - 1;
    if ($('fRg').value === 'view') { const span = S.span > 0 ? S.span : 1e9; i0 = Math.max(0, C.bisect(dd.t, p.t - span / 2)); i1 = Math.min(dd.n - 1, C.bisect(dd.t, p.t + span / 2)); }
    const sp = C.spectrum(dd.t, dd[k], i0, i1, dd.fs, $('fWin').value);
    if (!sp) { $('fRes').textContent = 'データが短すぎます'; return; }
    const pk = C.peaks(sp, 5, 0.3), unit = k === 'yaw' ? 'rad/s' : 'G';
    $('fRes').innerHTML = `サンプリング ${f2(sp.fs, 1)} Hz ／ 分解能 ${f2(sp.df, 3)} Hz ／ 区間 ${f2(sp.dur, 1)} s ／ 上限（ナイキスト）${f2(sp.fs / 2, 1)} Hz${sp.direct ? '' : ' ／ 間隔のばらつきが大きいため補間（高周波ほど振幅が小さく出ます）'}<br>ピーク: ${pk.map(x => `<b>${f2(x.f, 2)} Hz</b> (${x.a.toPrecision(2)} ${unit})`).join('、 ')}`;
    const c = $('cF'); fit(c); const W = c.clientWidth, H = c.clientHeight, x = c.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0); x.fillStyle = '#0b0f14'; x.fillRect(0, 0, W, H);
    const fmax = sp.fs / 2, lg = $('fLog').checked; let amax = 0, amin = 1e9; for (let i = 1; i < sp.a.length; i++) { amax = Math.max(amax, sp.a[i]); if (sp.a[i] > 0) amin = Math.min(amin, sp.a[i]); } amin = Math.max(amin, amax * 1e-4);
    const yv = a => lg ? H - 18 - (Math.log10(Math.max(a, amin)) - Math.log10(amin)) / (Math.log10(amax) - Math.log10(amin)) * (H - 30) : H - 18 - a / amax * (H - 30);
    x.strokeStyle = '#1e5a1e'; x.fillStyle = '#9bb'; x.font = '11px -apple-system,sans-serif'; x.lineWidth = 1;
    const stepF = fmax > 20 ? 5 : fmax > 8 ? 2 : 1; for (let f = 0; f <= fmax; f += stepF) { const px = 30 + f / fmax * (W - 36); x.beginPath(); x.moveTo(px, 4); x.lineTo(px, H - 18); x.stroke(); x.fillText(f + 'Hz', px - 8, H - 4); }
    x.strokeStyle = '#4af'; x.lineWidth = 1.5; x.beginPath(); for (let i = 1; i < sp.a.length; i++) { const px = 30 + sp.f[i] / fmax * (W - 36); i === 1 ? x.moveTo(px, yv(sp.a[i])) : x.lineTo(px, yv(sp.a[i])); } x.stroke();
    x.fillStyle = '#ffe27a'; pk.slice(0, 3).forEach(q => { const px = 30 + q.f / fmax * (W - 36); x.beginPath(); x.arc(px, yv(q.a), 3, 0, 7); x.fill(); x.fillText(f2(q.f, 1), px + 4, yv(q.a) - 4); });
    x.fillStyle = '#9bb'; x.fillText(amax.toPrecision(2) + ' ' + unit, 2, 12);
  }
  function scatter(cc) {
    const c = $('cS'); fit(c); const W = c.clientWidth, H = c.clientHeight, x = c.getContext('2d'); x.setTransform(DPR, 0, 0, DPR, 0, 0); x.fillStyle = '#0b0f14'; x.fillRect(0, 0, W, H);
    let mx = 0.1; cc.rows.forEach(r => { mx = Math.max(mx, Math.abs(r.vw), Math.abs(r.ay)); }); mx *= 1.1;
    const X = v => W / 2 + v / mx * (W / 2 - 10), Y = v => H / 2 - v / mx * (H / 2 - 10);
    x.strokeStyle = '#334'; x.beginPath(); x.moveTo(0, H / 2); x.lineTo(W, H / 2); x.moveTo(W / 2, 0); x.lineTo(W / 2, H); x.stroke();
    x.strokeStyle = '#7a7'; x.setLineDash([5, 4]); x.beginPath(); x.moveTo(X(-mx), Y(-mx)); x.lineTo(X(mx), Y(mx)); x.stroke(); x.setLineDash([]);
    x.fillStyle = 'rgba(80,170,255,.75)'; cc.rows.forEach(r => { x.beginPath(); x.arc(X(r.vw), Y(r.ay), 2.5, 0, 7); x.fill(); });
    x.fillStyle = '#9bb'; x.font = '11px -apple-system,sans-serif'; x.fillText('±' + f2(mx) + ' G', 4, 12);
  }
}

// ================= マーカー =================
function updMarkBtn() { $('markBtn').classList.toggle('hidden', !(S.markersOn && state.phase === 'live')); }
$('markBtn').onclick = () => {
  const old = document.getElementById('markPop'); if (old) return old.remove();
  const pop = document.createElement('div'); pop.id = 'markPop';
  pop.innerHTML = S.markerLabels.split(',').map(s => s.trim()).filter(Boolean).map(l => `<button>${esc(l)}</button>`).join('');
  pop.onclick = e => { if (e.target.tagName === 'BUTTON') { addMarker(e.target.textContent); pop.remove(); } };
  document.body.appendChild(pop);
};

// ================= 起動 =================
async function goLive(demo) {
  const ok = await startSensors(demo); if (!ok) return;
  state.phase = 'live'; $('start').classList.add('hidden'); bar(); layout(); updMarkBtn();
  if (demo) { state.calib = null; await calibFlow(true, true); bar(); toast('デモ: 下の赤いボタンで記録を試せます（上の「自動」で自動記録）', 3500); }
  else if (!state.calib) calibFlow(false);
  else { newProc(); toast('前回の0点を使用中（ずれていれば「0点」で再設定）', 3500); }
}
$('goLive').onclick = () => goLive(false);
$('goDemo').onclick = () => goLive(true);
$('goRuns').onclick = () => runsSheet();
window.addEventListener('resize', () => { dialCache = null; GMap.resize(); });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
applyColors(); updHdgBtn(); setFollow(S.follow); recoverRuns(); bar(); requestAnimationFrame(loop);
window.__gt = { state, S: () => S, C, DB };
}
