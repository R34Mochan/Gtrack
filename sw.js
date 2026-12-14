// G track — オフライン用キャッシュ（アプリ本体は「ネット優先・失敗時キャッシュ」で更新を取り込む）
const CACHE = 'gtrack-v12';
const SHELL = ['./', './index.html', './app.js', './core.js', './sim.js', './manifest.webmanifest', './icon-192.png', './icon-512.png',
  './maplibre-gl.js', './maplibre-gl.css', './mapstyle.js', './gmap.js', './car3d.js', './three/three.module.min.js', './three/jsm/loaders/GLTFLoader.js', './three/jsm/utils/BufferGeometryUtils.js', './three/jsm/environments/RoomEnvironment.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // 地図タイル・地名検索はキャッシュしない（タイル提供元の利用規約に配慮）
  if (/cyberjapandata|openstreetmap|cartocdn|nominatim|openfreemap/.test(u.host)) return;
  // 同じサイトのファイルは毎回更新を確認（ブラウザの一時保存で古い版が使われないように）
  const req = u.origin === location.origin ? new Request(e.request, { cache: 'no-cache' }) : e.request;
  e.respondWith(fetch(req).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)).catch(() => {}); return r; }).catch(() => caches.match(e.request)));
});
