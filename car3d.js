/* G track — 地図上の3D車両（three.js / MapLibre カスタムレイヤー）
 * モデル: car/r34.gltf（BNR34 Z-tune。作者提供のアセットコルサ用データから外側の部品のみ変換）
 */
import * as THREE from 'three';
import { GLTFLoader } from './three/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from './three/jsm/environments/RoomEnvironment.js';

const CAR_LEN = 4.52; // m（モデルの全長）
const st = { map: null, model: null, ready: false, loading: false, enabled: false, lng: 139.76, lat: 35.68, hdg: 0, paint: '#0a3d9e', iri: false, body: 'ztune', cust: { recolor: false, color: '#0a3d9e', iri: false, paint: [], rot: 0, flip: false }, rim: '#ffffff', size: 'fixed', px: 64, onState: null };
const mats = { paint: [], rim: [] };
const RIM_MATS = ['Rim_Base', 'EXT_rim'];
// ---- タイヤの回転 ----
// 転がり（滑りなし）: ω = V / r。回転軸 = 上(Y) × 前方向。
// 画面の更新は1秒に15〜60回なので、1回の描画で回す角度を 0.45rad（約26°）までに抑える
// （それ以上だとスポークが止まって見えたり逆回転に見える「車輪の錯覚」が起きるため）
const SPIN_MAX = 0.45;
const spin = { a: 0, t: 0 };
function findWheels(root) {
  const out = [];
  root.traverse(o => { if (/^WHEEL_(LF|RF|LR|RR)$/.test(o.name)) out.push(o); });
  return out.map(o => ({ o, r: wheelRadius(o) }));
}
// 車輪ノードの中の形の高さ/2 = タイヤ半径（車輪ノードの座標系で計算。部品は車輪ノード直下で移動・回転なし）
function wheelRadius(o) {
  let lo = Infinity, hi = -Infinity;
  o.traverse(m => { if (m.isMesh) { const g = m.geometry; if (!g.boundingBox) g.computeBoundingBox(); lo = Math.min(lo, g.boundingBox.min.y + m.position.y); hi = Math.max(hi, g.boundingBox.max.y + m.position.y); } });
  return isFinite(hi - lo) ? Math.max(0.15, (hi - lo) / 2) : 0.32;
}
function spinWheels(wheels, yaw) {
  if (!wheels || !wheels.length) return;
  const now = performance.now(), dt = spin.t ? Math.min(0.2, (now - spin.t) / 1000) : 0; spin.t = now;
  const r = wheels[0].r, v = Math.max(0, st.v || 0);
  spin.a = (spin.a + Math.min(v / r * dt, SPIN_MAX)) % (Math.PI * 2);
  const f = new THREE.Vector3(Math.sin(-yaw), 0, Math.cos(-yaw)), ax = new THREE.Vector3(0, 1, 0).cross(f).normalize();
  const q = new THREE.Quaternion().setFromAxisAngle(ax, spin.a);
  wheels.forEach(w => w.o.quaternion.copy(q));
}
// 「見やすい大きさ」をズームに合わせて少し大きく: 地図が2倍(ズーム+1)になると車は√2倍。ズーム16までは設定の大きさ、最大3倍
const zoomGrow = z => Math.min(3, Math.pow(2, Math.max(0, z - 16) / 2));


function applyColors() {
  mats.paint.forEach(m => {
    m.color.set(st.paint);
    // ミッドナイトパープル等：薄膜干渉（iridescence）で見る角度により色味が変わる塗装を近似
    m.iridescence = st.iri ? 1 : 0; m.iridescenceIOR = 1.6; m.iridescenceThicknessRange = [250, 600];
  });
  mats.rim.forEach(m => m.color.set(st.rim));
  if (st.map) st.map.triggerRepaint();
}
// ---- 自分のモデル（端末内に保存したもの）----
const cust = { obj: null, info: null, loading: false, paintMats: new Map() };
let CC = null; // carcustom.js（必要になった時だけ読み込む）
const ccMod = async () => CC || (CC = await import('./carcustom.js'));
const active = () => (st.body === 'custom' && cust.obj) ? cust.obj : (st.ready ? st.model : null);
function applyCustom() {
  if (!cust.obj) return;
  // 自分のモデルの色は Z-tune の色設定とは別（c.color / c.iri）。recolor=false なら元の色のまま
  const c = st.cust || {}, sel = new Set(c.recolor ? (c.paint || []) : []);
  cust.obj.rotation.y = ((c.rot || 0) * 90 + (c.flip ? 180 : 0)) * Math.PI / 180;
  const paintFor = m => {
    let p = cust.paintMats.get(m);
    if (!p) { p = new THREE.MeshPhysicalMaterial({ name: m.name, normalMap: m.normalMap, metalness: 0.35, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.08, side: m.side }); cust.paintMats.set(m, p); }
    p.color.set(c.color || '#0a3d9e'); p.iridescence = c.iri ? 1 : 0; p.iridescenceIOR = 1.6; p.iridescenceThicknessRange = [250, 600];
    return p;
  };
  cust.obj.traverse(o => {
    if (!o.isMesh) return;
    const orig = o.userData.orig || (o.userData.orig = o.material);
    const f = m => sel.has(m.name || '(名前なし)') ? paintFor(m) : m;
    o.material = Array.isArray(orig) ? orig.map(f) : f(orig);
  });
  if (st.map) st.map.triggerRepaint();
}
async function loadCustom() {
  if (cust.obj || cust.loading) return;
  cust.loading = true; status('loading', 0);
  try {
    const m = await ccMod(), f = await m.readFile();
    if (!f) throw new Error('自分のモデルがまだ読み込まれていません');
    const r = await m.parse(f.name, f.buf, s => { mark('load:' + s); status('loading', { unzip: 10, parse: 30, tex: 70, fit: 90 }[s] || 0); });
    mark(null);
    cust.obj = r.obj; cust.info = r.info; cust.wheels = r.wheels; cust.paintMats = new Map(); applyCustom();
    cust.loading = false; status('ready');
  } catch (e) { mark(null); cust.loading = false; status('error', String(e.message || e)); if (!st.model) load(); }
}
// 読み込み中の段階を記録（iPhoneのメモリ不足で画面ごと落ちた時に、次回起動で分かるように）
function mark(s) { try { s ? localStorage.setItem('gtrack.custStage', JSON.stringify({ s, t: Date.now() })) : localStorage.removeItem('gtrack.custStage'); } catch (e) { } }
function status(s, p) { if (s === 'loading' && st.ready && st.body !== 'custom') return; if (st.onState) st.onState(s, p); }

function load() {
  if (st.loading || st.model) return; st.loading = true; status('loading', 0);
  const mgr = new THREE.LoadingManager();
  mgr.onProgress = (url, done, total) => status('loading', Math.round(done / total * 100));
  new GLTFLoader(mgr).load('./car/r34.gltf', g => {
    st.model = g.scene; st.wheels = null;
    st.model.traverse(o => {
      if (!o.isMesh) return;
      const n = o.material.name;
      if (n === 'EXT_CARPAINT') { mats.paint.push(o.material); o.material.metalness = 0.35; o.material.roughness = 0.38; }
      if (RIM_MATS.includes(n)) mats.rim.push(o.material);
      o.frustumCulled = false;
      // 外板に貼り付いた薄い部品（バッジ・ステッカー・シール）は少し手前に描いてちらつきを防ぐ
      if (/badge|sticker|seams|rubber|plate|nismo|logo|text/i.test(n)) { o.material.polygonOffset = true; o.material.polygonOffsetFactor = -1; o.material.polygonOffsetUnits = -4; }
    });
    applyColors(); st.ready = true; st.loading = false; status('ready');
    if (st.map) st.map.triggerRepaint();
  }, ev => { if (ev.lengthComputable) status('loading', Math.round(ev.loaded / ev.total * 100)); }, err => { st.loading = false; status('error', String(err)); });
}

const layer = {
  id: 'car3d', type: 'custom', renderingMode: '3d',
  onAdd(map, gl) {
    this.map = map;
    this.camera = new THREE.Camera();
    this.scene = new THREE.Scene();
    // 地図の座標（メルカトル: x東・y南・z上）で照明を置く
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x6a6a6a, 0.9); this.hemi.position.set(0, 0, 1); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.8); this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.0;
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    this.scene.environmentIntensity = 0.7;
    this.scene.environmentRotation.set(Math.PI / 2, 0, 0); // 映り込み環境の「上」を地図の上(z)に合わせる
    this.renderer.resetState();
    this.holder = new THREE.Group(); this.holder.matrixAutoUpdate = false; this.scene.add(this.holder);
  },
  render(gl, args) {
    const model = active();
    if (!st.enabled || !model) return;
    if (model.parent !== this.holder) { [...this.holder.children].forEach(c => this.holder.remove(c)); this.holder.add(model); }
    const mc = maplibregl.MercatorCoordinate.fromLngLat([st.lng, st.lat], 0);
    const mpu = mc.meterInMercatorCoordinateUnits();
    let k = 1;
    if (st.size === 'fixed') { // 画面上の全長が約 st.px ピクセルになるよう拡大（実寸より小さくはしない）
      const mpp = 40075016.686 * Math.cos(st.lat * Math.PI / 180) / (512 * Math.pow(2, this.map.getZoom()));
      k = Math.max(1, st.px * zoomGrow(this.map.getZoom()) * mpp / (model === cust.obj ? cust.info.len : CAR_LEN));
    }
    if (model === cust.obj) spinWheels(cust.wheels, cust.obj.rotation.y);
    else { if (!st.wheels) st.wheels = findWheels(st.model); spinWheels(st.wheels, 0); }
    const s = mpu * k;
    // 描画用の「世界座標」= メルカトルの y を反転（x東・y北・z上の右手系）。モデル: Y上・Z前・X左
    // 方位 hdg（北から時計回り）を向ける
    const phi = (180 - st.hdg) * Math.PI / 180;
    this.holder.matrix.makeTranslation(mc.x, -mc.y, mc.z)
      .scale(new THREE.Vector3(s, s, s))
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
      .multiply(new THREE.Matrix4().makeRotationY(phi));
    this.holder.matrixWorldNeedsUpdate = true;
    // 地図の投影行列 PV からカメラ位置 c を逆算（クリップ空間の (0,0,1,0) の逆像）し、
    // view=T(-c), projection=PV·T(c) とする → 光の反射・映り込みが正しい視線方向で計算される
    const pvArr = (args.defaultProjectionData && args.defaultProjectionData.mainMatrix) || args.modelViewProjectionMatrix;
    const PV = new THREE.Matrix4().fromArray(pvArr).multiply(new THREE.Matrix4().makeScale(1, -1, 1)); // 世界座標→メルカトル→クリップ
    const e = new THREE.Vector4(0, 0, 1, 0).applyMatrix4(PV.clone().invert());
    const c = new THREE.Vector3(e.x / e.w, e.y / e.w, e.z / e.w);
    this.camera.position.copy(c); this.camera.updateMatrixWorld(true);
    this.camera.projectionMatrix.copy(PV).multiply(new THREE.Matrix4().makeTranslation(c.x, c.y, c.z));
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    // 太陽: 南西やや上から
    const d = 100 * s; this.sun.target.position.set(mc.x, -mc.y, mc.z); this.sun.position.set(mc.x - 0.4 * d, -mc.y - 0.6 * d, mc.z + d);
    this.sun.target.updateMatrixWorld();
    this.renderer.resetState();
    this.renderer.clearDepth(); // 地図の深度と切り離して車だけの奥行きで描く
    this.renderer.render(this.scene, this.camera);
  }
};

const Car3D = {
  // map: MapLibre の Map。スタイル切替のたびに attach() を呼ぶ
  attach(map) { st.map = map; if (!map.getLayer('car3d')) { try { map.addLayer(layer); } catch (e) { status('error', String(e)); } } },
  enable(on, opts) {
    Object.assign(st, opts || {}); st.enabled = !!on;
    if (on) { if (st.body === 'custom') loadCustom(); else load(); }
    applyColors(); applyCustom();
  },
  // 位置・向きがほとんど変わっていない時は描き直さない（発熱・電池対策）
  setPose(lat, lon, hdg) {
    const h = (hdg != null && isFinite(hdg)) ? hdg : st.hdg;
    const moved = Math.abs(lat - st.lat) > 1e-7 || Math.abs(lon - st.lng) > 1e-7 || Math.abs(((h - st.hdg + 540) % 360) - 180) > 0.05;
    st.lat = lat; st.lng = lon; st.hdg = h;
    if (moved && st.map) st.map.triggerRepaint();
  },
  setOpts(o) { Object.assign(st, o); if (st.enabled) { if (st.body === 'custom') loadCustom(); else load(); } applyColors(); applyCustom(); },
  // 自分のモデル: ファイルを読み込み（読めることを確かめてから端末に保存）
  async importFile(file, onStage) {
    const say = s => { mark('import:' + s); if (onStage) onStage(s); };
    say('read'); const m = await ccMod(), buf = await file.arrayBuffer();
    let r;
    try { r = await m.parse(file.name, buf, say); } catch (e) { mark(null); throw e; }
    say('save');
    try { await m.saveFile(file.name, buf); } catch (e) { r.info.saveError = String(e.message || e.name || e); }
    mark(null);
    cust.obj = r.obj; cust.info = r.info; cust.wheels = r.wheels; cust.paintMats = new Map(); applyCustom(); status('ready');
    return r.info;
  },
  async customInfo() {
    if (cust.info) return cust.info;
    try { const f = await (await ccMod()).readFile(); return f ? { name: f.name, pending: true } : null; } catch (e) { return null; }
  },
  async removeCustom() { await (await ccMod()).deleteFile(); cust.obj = null; cust.info = null; cust.wheels = null; if (st.map) st.map.triggerRepaint(); },
  isReady: () => st.enabled && !!active(),
  // 車速 [m/s]（タイヤの回転用）
  setSpeed(v) { st.v = isFinite(v) ? v : 0; },
  debug: () => ({ spin: spin.a, v: st.v, wheels: (st.wheels || []).length }),
  zoomGrow,
  onState(cb) { st.onState = cb; }
};
window.Car3D = Car3D;
window.dispatchEvent(new Event('car3d-ready'));
