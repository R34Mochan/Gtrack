/* G track — 自分の3Dモデルを読み込む（端末内だけに保存。サーバーには送らない）
 * 対応: .glb / .gltf / .fbx、またはそれらとテクスチャをまとめた .zip（zipの中のzipも3段まで展開）
 * 読み込んだ元ファイルは IndexedDB（gtrack-car / files / 'custom'）に保存し、起動時に読み直す
 */
import * as THREE from 'three';
import { GLTFLoader } from './three/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from './three/jsm/loaders/FBXLoader.js';
import { TGALoader } from './three/jsm/loaders/TGALoader.js';
import { unzipSync } from './three/jsm/libs/fflate.module.js';

// ---- 端末内の保存 ----
function db() {
  return new Promise((ok, ng) => {
    const r = indexedDB.open('gtrack-car', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((ok, ng) => { const t = d.transaction('files', mode); const q = fn(t.objectStore('files')); t.oncomplete = () => { ok(q && q.result); d.close(); }; t.onerror = () => { ng(t.error); d.close(); }; });
}
export const saveFile = (name, buf) => tx('readwrite', s => s.put({ name, buf, time: Date.now() }, 'custom'));
export const readFile = () => tx('readonly', s => s.get('custom'));
export const deleteFile = () => tx('readwrite', s => s.delete('custom'));

// ---- zip の展開（入れ子のzipも展開） ----
const ext = n => (n.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
const base = n => decodeURIComponent(n).replace(/\\/g, '/').split('/').pop().toLowerCase();
function expand(name, u8, out, depth) {
  if (ext(name) === 'zip' && depth < 4) {
    let files; try { files = unzipSync(u8); } catch (e) { throw new Error('zipを開けませんでした'); }
    for (const [n, d] of Object.entries(files)) if (!n.endsWith('/') && !/(^|\/)__MACOSX\//.test(n)) expand(n, d, out, depth + 1);
  } else out.push({ name, data: u8 });
}
const MODEL_ORDER = ['glb', 'gltf', 'fbx'];

// ---- 材質を周りの光・映り込みに反応する標準の材質へそろえる ----
function toStandard(m) {
  if (m.isMeshStandardMaterial) return m;
  // Phong の光沢（Shininess = Blinn-Phong の指数 n）→ 粗さ。Beckmann 分布との対応 α = √(2/(n+2))
  // （Walter et al., "Microfacet Models for Refraction through Rough Surfaces", EGSR 2007）、three.js は α = roughness² なので roughness = √α
  const n = m.isMeshPhongMaterial ? (m.shininess ?? 30) : 0;
  const rough = n > 0 ? Math.min(1, Math.max(0.08, Math.sqrt(Math.sqrt(2 / (n + 2))))) : 0.9;
  const sp = m.specular ? 0.2126 * m.specular.r + 0.7152 * m.specular.g + 0.0722 * m.specular.b : 0;
  const base = {
    name: m.name, color: m.color ? m.color.clone() : new THREE.Color(1, 1, 1), map: m.map || null, normalMap: m.normalMap || null,
    alphaMap: m.alphaMap || null, emissive: m.emissive ? m.emissive.clone() : new THREE.Color(0, 0, 0), emissiveMap: m.emissiveMap || null,
    transparent: !!m.transparent, opacity: m.opacity ?? 1, side: m.side ?? THREE.FrontSide, vertexColors: !!m.vertexColors,
    roughness: rough, metalness: 0
  };
  // 白い強い反射＋高い光沢（n≥100）で模様のない材質＝車の塗装とみなし、クリア層（クリアコート）付きにする
  const s = (sp > 0.5 && n >= 100 && !m.map && !m.transparent)
    ? new THREE.MeshPhysicalMaterial(Object.assign(base, { roughness: 0.4, clearcoat: 1, clearcoatRoughness: Math.max(0.03, rough * 0.3) }))
    : new THREE.MeshStandardMaterial(base);
  if (s.map) s.map.colorSpace = THREE.SRGBColorSpace;
  return s;
}

// ---- タイヤ（回転させる部品）を探す ----
// 1) 部品名（wheel / tire / tyre / rim など）で探す 2) 見つからなければ、材質名がタイヤっぽい部品を前後左右4つに分ける
// どちらも「大きさ0.35〜1.2m・横から見てほぼ丸・下端が地面近く」のものだけをタイヤとみなす
const WHEEL_RE = /wheel|tyre|tire|(^|[^a-z])rims?([^a-z]|$)|whl|reifen|rueda/i;
const NOT_WHEEL_RE = /caliper|calliper|brake(?!.*disc)|steer|arch|well|cover|susp|fender|spat|house|hub_?cap_?logo|bolt|nut/i;
function box(o) { return new THREE.Box3().setFromObject(o, true); }
function wheelLike(b) {
  const sz = b.getSize(new THREE.Vector3());
  return sz.y > 0.35 && sz.y < 1.2 && sz.z / sz.y > 0.7 && sz.z / sz.y < 1.4 && b.min.y < 0.2;
}
function splitByCorner(mesh) {
  const g = mesh.geometry; if (g.groups && g.groups.length > 1) return [mesh];
  const pos = g.attributes.position, idx = g.index ? g.index.array : null, n = idx ? idx.length : pos.count;
  const parts = [[], [], [], []], v = new THREE.Vector3(), w = mesh.matrixWorld;
  for (let i = 0; i < n; i += 3) {
    let cx = 0, cz = 0;
    for (let j = 0; j < 3; j++) { v.fromBufferAttribute(pos, idx ? idx[i + j] : i + j).applyMatrix4(w); cx += v.x; cz += v.z; }
    const q = (cx > 0 ? 1 : 0) + (cz > 0 ? 2 : 0);
    for (let j = 0; j < 3; j++) parts[q].push(idx ? idx[i + j] : i + j);
  }
  const out = [];
  parts.forEach(ix => {
    if (!ix.length) return;
    const ng = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) ng.setAttribute(k, a);
    ng.setIndex(ix); const m = new THREE.Mesh(ng, mesh.material); m.name = mesh.name;
    m.position.copy(mesh.position); m.quaternion.copy(mesh.quaternion); m.scale.copy(mesh.scale); m.frustumCulled = false;
    mesh.parent.add(m); out.push(m);
  });
  mesh.parent.remove(mesh); return out;
}
function findWheels(outer) {
  outer.updateMatrixWorld(true);
  const isW = o => WHEEL_RE.test(o.name || '') && !NOT_WHEEL_RE.test(o.name || '');
  let cands = [];
  outer.traverse(o => { if (o !== outer && isW(o)) { let p = o.parent, top = true; while (p && p !== outer) { if (isW(p)) { top = false; break; } p = p.parent; } if (top) cands.push(o); } });
  cands = cands.filter(o => wheelLike(box(o)));
  if (cands.length < 2) { // 部品名で見つからない → 材質名で探して四隅に分ける
    const ms = []; outer.traverse(o => { if (o.isMesh && !Array.isArray(o.material) && WHEEL_RE.test(o.material.name || '') && !NOT_WHEEL_RE.test(o.material.name || '')) ms.push(o); });
    cands = []; ms.forEach(m => splitByCorner(m).forEach(x => cands.push(x)));
    outer.updateMatrixWorld(true);
    // 同じ角の部品をまとめてから判定
    const byQ = {}; cands.forEach(m => { const c = box(m).getCenter(new THREE.Vector3()); const q = (c.x > 0 ? 1 : 0) + (c.z > 0 ? 2 : 0); (byQ[q] = byQ[q] || []).push(m); });
    cands = Object.values(byQ).map(list => list);
  } else cands = cands.map(o => [o]);
  // 中心が近い（20cm以内）ものは同じタイヤとしてまとめる
  const groups = [];
  cands.forEach(list => {
    const b = new THREE.Box3(); list.forEach(o => b.union(box(o)));
    const c = b.getCenter(new THREE.Vector3()), gr = groups.find(gq => gq.c.distanceTo(c) < 0.2);
    if (gr) { gr.list.push(...list); gr.b.union(b); gr.c = gr.b.getCenter(new THREE.Vector3()); } else groups.push({ list: [...list], b, c });
  });
  const ok = groups.filter(gq => wheelLike(gq.b));
  if (ok.length < 2) return [];
  return ok.map(gq => {
    const wp = new THREE.Group(); wp.name = 'WHEEL_auto'; wp.position.copy(gq.c); outer.add(wp); wp.updateMatrixWorld(true);
    gq.list.forEach(o => wp.attach(o));
    return { o: wp, r: (gq.b.max.y - gq.b.min.y) / 2 };
  });
}

// 元ファイル（ArrayBuffer）→ three.js の物体
// onStage(段階名): 'unzip' 展開 / 'parse' 形状の解析 / 'tex' テクスチャ / 'fit' 向き・大きさ合わせ
export async function parse(name, buf, onStage) {
  const st = s => { if (onStage) onStage(s); };
  st('unzip'); await new Promise(r => setTimeout(r, 30));
  const files = []; expand(name, new Uint8Array(buf), files, 0);
  const pick = MODEL_ORDER.map(e => files.filter(f => ext(f.name) === e).sort((a, b) => b.data.length - a.data.length)[0]).find(Boolean);
  if (!pick) throw new Error('3Dモデル（.glb / .gltf / .fbx）が見つかりません');
  // テクスチャ等はファイル名（フォルダ名は無視、大文字小文字も無視）で探す
  const urls = {}, made = [];
  for (const f of files) if (f !== pick) { const u = URL.createObjectURL(new Blob([f.data])); urls[base(f.name)] = u; made.push(u); }
  const mgr = new THREE.LoadingManager();
  mgr.setURLModifier(u => (u.startsWith('blob:') || u.startsWith('data:')) ? u : (urls[base(u)] || u));
  mgr.addHandler(/\.tga$/i, new TGALoader(mgr));
  let started = false; mgr.onStart = () => { started = true; };
  const done = new Promise(ok => { mgr.onLoad = ok; setTimeout(ok, 15000); }); // テクスチャの読み込み待ち（最大15秒）
  const ab = pick.data.buffer.slice(pick.data.byteOffset, pick.data.byteOffset + pick.data.byteLength);
  const e = ext(pick.name);
  st('parse'); await new Promise(r => setTimeout(r, 30));
  let root;
  if (e === 'fbx') root = new FBXLoader(mgr).parse(ab, '');
  else root = await new Promise((ok, ng) => new GLTFLoader(mgr).parse(e === 'gltf' ? new TextDecoder().decode(pick.data) : ab, '', g => ok(g.scene), ng));
  st('tex');
  if (started) await done;
  st('fit');
  setTimeout(() => made.forEach(u => URL.revokeObjectURL(u)), 30000);
  // 材質をそろえ、材質ごとのポリゴン数を数える
  const mats = {}, texs = new Set(); let tris = 0;
  root.traverse(o => {
    if (!o.isMesh) return;
    o.frustumCulled = false;
    const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3; tris += n;
    if (Array.isArray(o.material)) {
      o.material = o.material.map(toStandard);
      (g.groups.length ? g.groups : [{ materialIndex: 0, count: n * 3 }]).forEach(gr => { const m = o.material[gr.materialIndex]; if (m) mats[m.name || '(名前なし)'] = (mats[m.name || '(名前なし)'] || 0) + gr.count / 3; });
    } else { o.material = toStandard(o.material); const k = o.material.name || '(名前なし)'; mats[k] = (mats[k] || 0) + n; }
  });
  // 完全に透明（不透明度≒0）で模様もない材質は、ガラスとして薄い色付きにする（書き出し時に透明度が1になっているモデルが多いため）
  root.traverse(o => { if (o.isMesh) [].concat(o.material).forEach(m => { if (m.transparent && m.opacity < 0.05 && !m.map && !m.alphaMap) { m.opacity = 0.45; m.color.set('#0b1016'); m.roughness = 0.05; m.metalness = 0.2; m.depthWrite = false; } }); });
  root.traverse(o => { if (o.isMesh) [].concat(o.material).forEach(m => { if (m.map && m.map.image) texs.add(m.map.image); }); });
  // 向き・大きさを自動で合わせる: 一番薄い方向を上(Y)、一番長い水平方向を前後(Z)、底を地面、中心を原点
  const inner = new THREE.Group(); inner.add(root);
  root.updateMatrixWorld(true);
  let b = new THREE.Box3().setFromObject(root), sz = b.getSize(new THREE.Vector3());
  if (sz.x <= sz.y && sz.x <= sz.z) root.rotateZ(Math.PI / 2); else if (sz.z <= sz.y && sz.z <= sz.x) root.rotateX(-Math.PI / 2);
  root.updateMatrixWorld(true); b = new THREE.Box3().setFromObject(root); sz = b.getSize(new THREE.Vector3());
  if (sz.x > sz.z) { root.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.PI / 2); root.updateMatrixWorld(true); b = new THREE.Box3().setFromObject(root); sz = b.getSize(new THREE.Vector3()); }
  // 単位の推定（m / cm / mm）。どれでもなければ全長4.5mにそろえる
  const L = sz.z; let k = 1;
  if (L > 2.5 && L < 7) k = 1; else if (L > 250 && L < 700) k = 0.01; else if (L > 2500 && L < 7000) k = 0.001; else k = 4.5 / (L || 1);
  const c = b.getCenter(new THREE.Vector3());
  root.position.sub(new THREE.Vector3(c.x, b.min.y, c.z)); root.updateMatrixWorld(true);
  inner.scale.setScalar(k);
  const pivot = new THREE.Group(); pivot.add(inner);
  const wheels = findWheels(pivot);
  // 塗り替えの候補: 模様（テクスチャ）がなく、不透明で、黒っぽくない単色の部品
  const look = {};
  root.traverse(o => { if (o.isMesh) [].concat(o.material).forEach(m => { const k = m.name || '(名前なし)'; if (!look[k]) { const c = m.color || new THREE.Color(0, 0, 0); look[k] = { cand: !m.map && !m.transparent && (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) > 0.01, hex: '#' + c.getHexString() }; } }); });
  return { obj: pivot, wheels, info: { name, file: pick.name, tris: Math.round(tris), tex: texs.size, len: L * k, wheels: wheels.length, mats: Object.entries(mats).sort((a, b) => b[1] - a[1]).map(([n, t]) => [n, t, look[n] || { cand: false, hex: '#000000' }]) } };
}
