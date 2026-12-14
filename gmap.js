/* G track — 地図（MapLibre GL JS ラッパー）
 * 走行軌跡（色分け・走行済み/未走行）、ライブ軌跡、比較軌跡、ゲート、車アイコン、距離吹き出し、距離ラベル
 */
(function (root) {
  'use strict';
  let map = null, carMk = null, bubMk = null, carEl = null, bubEl = null, kmMks = [], ready = false;
  const data = { trk: fc([]), live: fc([]), cmp: fc([]), pts: fc([]), gates: fc([]) };
  let gateR = 15, prog = Infinity, progOn = true, opts = {};
  function fc(f) { return { type: 'FeatureCollection', features: f }; }
  const shade = (hex, p) => { const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255; const f = v => Math.round(p < 0 ? v * (1 + p) : v + (255 - v) * p); return '#' + [f(r), f(g), f(b)].map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join(''); };
  // オリジナルの車アイコン（上から見たスポーツクーペ、前が上）。陰影で立体感を出す
  function carSVG(col) {
    const id = 'c' + Math.random().toString(36).slice(2, 7), d1 = shade(col, -0.45), d2 = shade(col, -0.2), l1 = shade(col, 0.35);
    return `<svg viewBox="0 0 64 128" width="30" height="60" xmlns="http://www.w3.org/2000/svg"><defs>
<linearGradient id="${id}b" x1="0" x2="1"><stop offset="0" stop-color="${d1}"/><stop offset=".2" stop-color="${d2}"/><stop offset=".5" stop-color="${l1}"/><stop offset=".8" stop-color="${d2}"/><stop offset="1" stop-color="${d1}"/></linearGradient>
<linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4b5d72"/><stop offset="1" stop-color="#0e1620"/></linearGradient>
<radialGradient id="${id}h" cx=".5" cy=".3" r=".6"><stop offset="0" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
<rect x="2" y="18" width="9" height="22" rx="3" fill="#111"/><rect x="53" y="18" width="9" height="22" rx="3" fill="#111"/><rect x="2" y="84" width="10" height="24" rx="3" fill="#111"/><rect x="52" y="84" width="10" height="24" rx="3" fill="#111"/>
<path d="M32 4C46 4 55 9 56 22L57 58C57.5 80 59 98 57 112C55 121 45 124 32 124C19 124 9 121 7 112C5 98 6.5 80 7 58L8 22C9 9 18 4 32 4Z" fill="url(#${id}b)" stroke="rgba(0,0,0,.5)" stroke-width="1"/>
<ellipse cx="32" cy="22" rx="16" ry="13" fill="url(#${id}h)"/>
<path d="M20 9Q32 6 44 9" stroke="rgba(0,0,0,.25)" fill="none"/>
<ellipse cx="15" cy="11" rx="6" ry="2.4" transform="rotate(-22 15 11)" fill="#fff4cf"/><ellipse cx="49" cy="11" rx="6" ry="2.4" transform="rotate(22 49 11)" fill="#fff4cf"/>
<path d="M13 40Q32 32 51 40L47 56Q32 52 17 56Z" fill="url(#${id}g)"/>
<rect x="12.5" y="56" width="4" height="26" rx="2" fill="#1a2430"/><rect x="47.5" y="56" width="4" height="26" rx="2" fill="#1a2430"/>
<rect x="17" y="56" width="30" height="26" rx="5" fill="url(#${id}b)"/><rect x="20" y="58" width="24" height="10" rx="4" fill="#fff" opacity=".14"/>
<path d="M17 82Q32 85 47 82L49 95Q32 98 15 95Z" fill="url(#${id}g)"/>
<ellipse cx="8" cy="46" rx="4" ry="2.6" fill="${d1}"/><ellipse cx="56" cy="46" rx="4" ry="2.6" fill="${d1}"/>
<rect x="5" y="103" width="54" height="6" rx="2" fill="${d1}"/><rect x="14" y="99" width="3" height="5" fill="${d1}"/><rect x="47" y="99" width="3" height="5" fill="${d1}"/>
<rect x="10" y="118" width="13" height="3.5" rx="1.5" fill="#ff3a33"/><rect x="41" y="118" width="13" height="3.5" rx="1.5" fill="#ff3a33"/></svg>`;
  }
  function carScale() { if (!carEl || !map || !carEl.firstElementChild) return; const s = Math.min(3, Math.pow(2, Math.max(0, map.getZoom() - 16) / 2)); carEl.firstElementChild.style.transform = `scale(${s.toFixed(3)})`; }
  function setCarLook(col, img) {
    if (!carEl) return;
    carEl.innerHTML = img ? `<img src="${img}" style="width:34px;height:60px;object-fit:contain;display:block" alt="">` : carSVG(col || '#2d5b9a');
    carScale();
  }
  function overlays() {
    const add = (id, d) => { if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: d }); };
    for (const k in data) add(k, data[k]);
    const L = (o) => { if (!map.getLayer(o.id)) map.addLayer(o); };
    L({ id: 'gate-fill', type: 'circle', source: 'gates', paint: { 'circle-color': 'rgba(214,32,27,.12)', 'circle-stroke-color': '#d6201b', 'circle-stroke-width': 2, 'circle-radius': gateRadiusExpr() } });
    L({ id: 'gate-lbl', type: 'symbol', source: 'gates', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, -1.6] }, paint: { 'text-color': '#b3150f', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
    L({ id: 'cmp-line', type: 'line', source: 'cmp', layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 4, 'line-dasharray': [1.5, 1.5], 'line-opacity': .9 } });
    L({ id: 'trk-case', type: 'line', source: 'trk', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 11 } });
    L({ id: 'trk-rest', type: 'line', source: 'trk', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#9aa3ad', 'line-opacity': .55, 'line-width': 6 } });
    L({ id: 'trk-done', type: 'line', source: 'trk', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 6.5 } });
    L({ id: 'live-case', type: 'line', source: 'live', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 9 } });
    L({ id: 'live-line', type: 'line', source: 'live', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#2f6fdf', 'line-width': 5 } });
    L({ id: 'pts', type: 'circle', source: 'pts', paint: { 'circle-radius': 8, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
    applyProg();
    if (root.Car3D) root.Car3D.attach(map); // 3D車両は一番上に
  }
  function gateRadiusExpr() { // メートル → ピクセル（Web メルカトル: 156543 m/px @z0）
    const lat = data.gates.features[0] ? data.gates.features[0].geometry.coordinates[1] : 35, k = gateR / (156543.03 * Math.cos(lat * Math.PI / 180));
    return ['interpolate', ['exponential', 2], ['zoom'], 0, k, 22, k * Math.pow(2, 22)];
  }
  function applyProg() {
    if (!ready || !map.style || !map.getLayer('trk-done')) return;
    if (!progOn) { map.setFilter('trk-done', null); map.setFilter('trk-rest', ['==', 1, 0]); return; }
    map.setFilter('trk-done', ['<=', ['get', 't0'], prog]); map.setFilter('trk-rest', ['>', ['get', 't0'], prog]);
  }
  function setData(k, d) { data[k] = d; if (ready && map.style && map.getSource(k)) map.getSource(k).setData(d); }
  const GM = {
    ok: () => !!map,
    init(container, o) {
      opts = o || {};
      if (map) return true;
      if (!root.maplibregl) { document.getElementById(container).innerHTML = '<div style="padding:60px 16px;color:#555;text-align:center">地図ライブラリを読み込めません（オフライン？）<br>Gと波形は使えます。</div>'; return false; }
      try {
        map = new maplibregl.Map({ container, style: GStyle.get(o.style || 'apple'), center: [139.76, 35.68], zoom: 15, attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, maxPitch: 60, fadeDuration: 0, pixelRatio: o.pixelRatio || undefined, canvasContextAttributes: { antialias: true }, localIdeographFontFamily: "'Hiragino Sans','Hiragino Kaku Gothic ProN','Noto Sans JP',sans-serif" });
      } catch (e) { document.getElementById(container).innerHTML = '<div style="padding:60px 16px;color:#555;text-align:center">この端末では地図を表示できません（WebGL非対応）</div>'; map = null; return false; }
      // 2本指で回転（Googleマップと同じ）。回転・拡大を始めたら自車追従を止める（現在地ボタンで戻る）
      map.on('rotatestart', e => { if (e.originalEvent && opts.onDrag) opts.onDrag(); });
      // 2Dの車アイコンも、ズームに合わせて少し大きく（3Dと同じ割合）
      map.on('zoom', carScale);
      map.on('style.load', () => { ready = true; overlays(); });
      root.addEventListener('car3d-ready', () => { if (ready) root.Car3D.attach(map); });
      map.on('click', e => opts.onClick && opts.onClick(e.lngLat, e.point));
      map.on('dragstart', () => opts.onDrag && opts.onDrag());
      // 追従中は毎フレーム中心を合わせるため、地図側のドラッグより先に指の動きを検出して追従を外す
      { const el = map.getContainer(); let sx = null, sy = null;
        el.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; }, true);
        el.addEventListener('pointermove', e => { if (sx != null && Math.hypot(e.clientX - sx, e.clientY - sy) > 6) { sx = null; opts.onDrag && opts.onDrag(); } }, true);
        el.addEventListener('pointerup', () => { sx = null; }, true);
        el.addEventListener('touchstart', e => { if (e.touches.length > 1) opts.onDrag && opts.onDrag(); }, { capture: true, passive: true });
        el.addEventListener('wheel', () => opts.onDrag && opts.onDrag(), { capture: true, passive: true }); }
      map.on('error', e => { if (opts.onError) opts.onError(e); });
      carEl = document.createElement('div'); carEl.className = 'carI'; setCarLook(o.carColor, o.carImg);
      carMk = new maplibregl.Marker({ element: carEl, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat([139.76, 35.68]).addTo(map);
      bubEl = document.createElement('div'); bubEl.className = 'bub hidden';
      bubMk = new maplibregl.Marker({ element: bubEl, anchor: 'bottom', offset: [0, -32] }).setLngLat([139.76, 35.68]).addTo(map);
      return true;
    },
    setStyle(k) { if (!map) return; ready = false; map.setStyle(GStyle.get(k), { diff: false }); },
    resize() { if (map) map.resize(); },
    setCarLook,
    setCar(lat, lon, hdg) { if (!map) return; carMk.setLngLat([lon, lat]); bubMk.setLngLat([lon, lat]); if (hdg != null && isFinite(hdg)) carMk.setRotation(hdg); if (root.Car3D) root.Car3D.setPose(lat, lon, hdg); },
    set2D(v) { if (carEl) carEl.style.display = v ? '' : 'none'; },
    pitch(deg) { if (map) map.easeTo({ pitch: deg, duration: 500 }); },
    getPitch: () => map ? map.getPitch() : 0,
    setBubble(txt) { if (!bubEl) return; if (txt == null) bubEl.classList.add('hidden'); else { bubEl.textContent = txt; bubEl.classList.remove('hidden'); } },
    pan(lat, lon) { if (map) map.jumpTo({ center: [lon, lat] }); },
    // 追従表示: 中心・方位（進行方向アップ時は車を画面の下寄りに置く）
    // 地図の描画解像度（発熱対策で端末の最大より下げられる）
    setPixelRatio(r) { if (map && map.setPixelRatio) map.setPixelRatio(r); },
    // 前回とほぼ同じ表示なら地図を動かさない（描き直しを減らす）
    view(lat, lon, bearing, padTop) {
      if (!map) return; const k = [lat.toFixed(7), lon.toFixed(7), (bearing || 0).toFixed(1), padTop || 0].join();
      if (k === this._lastView && !map.isMoving()) return; this._lastView = k;
      const h = map.getContainer().clientHeight; map.jumpTo({ center: [lon, lat], bearing: bearing || 0, padding: { top: Math.round(h * (padTop || 0)), bottom: 0, left: 0, right: 0 } });
    },
    zoom(z) { if (map) map.jumpTo({ zoom: z }); },
    inView(lat, lon, pad) { if (!map) return true; const p = map.project([lon, lat]), c = map.getContainer(), m = Math.min(c.clientWidth, c.clientHeight) * (pad || 0.12); return p.x > m && p.y > m && p.x < c.clientWidth - m && p.y < c.clientHeight - m; },
    fit(coords) { if (!map || coords.length < 2) return; let a = [180, 90], b = [-180, -90]; for (const [x, y] of coords) { a = [Math.min(a[0], x), Math.min(a[1], y)]; b = [Math.max(b[0], x), Math.max(b[1], y)]; } map.fitBounds([a, b], { padding: 40, duration: 0, maxZoom: 17, bearing: 0 }); },
    center() { if (!map) return null; const c = map.getCenter(); return { lat: c.lat, lon: c.lng }; },
    project(lat, lon) { return map ? map.project([lon, lat]) : { x: 0, y: 0 }; },
    // 再生用の軌跡: segs=[{coords:[[lon,lat],...], c:'#rrggbb', t0}], pts=[{lon,lat,c}], kms=[{lon,lat,label}]
    setTrack(segs, pts, kms) {
      setData('trk', fc(segs.map(s => ({ type: 'Feature', properties: { c: s.c, t0: s.t0 }, geometry: { type: 'LineString', coordinates: s.coords } }))));
      setData('pts', fc((pts || []).map(p => ({ type: 'Feature', properties: { c: p.c }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }))));
      kmMks.forEach(m => m.remove()); kmMks = [];
      for (const k of kms || []) { const el = document.createElement('div'); el.className = 'kmL'; el.textContent = k.label; kmMks.push(new maplibregl.Marker({ element: el }).setLngLat([k.lon, k.lat]).addTo(map)); }
    },
    clearTrack() { GM.setTrack([], [], []); },
    setProgress(t, on) { prog = t; progOn = on !== false; applyProg(); },
    setLive(coords) { setData('live', fc(coords.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] : [])); },
    setCmp(list) { setData('cmp', fc(list.filter(l => l.coords.length > 1).map(l => ({ type: 'Feature', properties: { c: l.color }, geometry: { type: 'LineString', coordinates: l.coords } })))); },
    setGates(gates, r) { gateR = r; setData('gates', fc(gates.map(g => ({ type: 'Feature', properties: { name: g.name }, geometry: { type: 'Point', coordinates: [g.lon, g.lat] } })))); if (ready && map.style && map.getLayer('gate-fill')) map.setPaintProperty('gate-fill', 'circle-radius', gateRadiusExpr()); }
  };
  root.GMap = GM;
})(window);
