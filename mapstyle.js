/* G track — 地図スタイル
 * apple : OpenStreetMap のベクタータイル（OpenFreeMap / OpenMapTiles スキーマ）を Apple マップ風の配色で描く独自スタイル
 * その他: 画像タイル（CARTO / OpenStreetMap / 国土地理院）
 */
(function (root) {
  'use strict';
  const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
  const OSM_ATTR = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';
  const NAME = ['coalesce', ['get', 'name:ja'], ['get', 'name']];
  const R = 'Noto Sans Regular', B = 'Noto Sans Bold';
  const z = (...st) => ['interpolate', ['exponential', 1.5], ['zoom'], ...st];
  const cls = list => ['match', ['get', 'class'], list, true, false];
  const notTunnel = ['!=', ['get', 'brunnel'], 'tunnel'];
  // 道路の階層: [class一覧, 塗り色, ふち色, 幅(zoom→px)の組, 表示開始zoom]
  const ROADS = [
    ['minor', ['minor', 'service', 'street', 'street_limited', 'residential', 'living_street'], '#ffffff', '#dcd8d0', [13, 0.6, 15, 3.5, 17, 9, 19, 22], 13],
    ['sec', ['secondary', 'tertiary'], '#ffffff', '#d2cec5', [9, 0.6, 12, 1.6, 15, 6, 17, 12, 19, 28], 9],
    ['pri', ['primary', 'trunk'], '#fffbe8', '#dccd9a', [6, 0.6, 10, 1.6, 13, 3.6, 15, 8, 17, 14, 19, 32], 6],
    ['mwy', ['motorway'], '#fde6a2', '#dfbd62', [5, 0.7, 9, 1.8, 12, 3.4, 15, 8, 17, 14, 19, 34], 5]
  ];
  function appleStyle() {
    const L = [];
    L.push({ id: 'bg', type: 'background', paint: { 'background-color': '#f5f3ee' } });
    L.push({ id: 'lc-grass', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls(['grass', 'wood', 'wetland']), paint: { 'fill-color': '#ddeecf', 'fill-opacity': 0.9 } });
    L.push({ id: 'lc-farm', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls(['farmland']), paint: { 'fill-color': '#eef0e2' } });
    L.push({ id: 'lu-res', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls(['residential', 'suburb', 'neighbourhood']), paint: { 'fill-color': '#f2efe9' } });
    L.push({ id: 'lu-com', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls(['commercial', 'retail']), paint: { 'fill-color': '#fbf0dc' } });
    L.push({ id: 'lu-hosp', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls(['hospital']), paint: { 'fill-color': '#fbe3e6' } });
    L.push({ id: 'lu-sch', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls(['school', 'university', 'college', 'kindergarten']), paint: { 'fill-color': '#f5efd9' } });
    L.push({ id: 'lu-ind', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls(['industrial', 'railway']), paint: { 'fill-color': '#eeedf0' } });
    L.push({ id: 'lu-green', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: cls(['cemetery', 'pitch', 'stadium', 'playground']), paint: { 'fill-color': '#d8ecc6' } });
    L.push({ id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': '#d4eac0' } });
    L.push({ id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': '#aad3f2' } });
    L.push({ id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway', paint: { 'line-color': '#aad3f2', 'line-width': z(10, 0.6, 14, 1.6, 18, 5) } });
    L.push({ id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 15, paint: { 'fill-color': '#ebe8e2', 'fill-outline-color': '#ddd9d0', 'fill-opacity': z(15, 0, 16, 1) } });
    // 道路（ふち → 塗り）。トンネルは薄く
    for (const [id, list, fill, cas, w, minz] of ROADS) {
      const wf = z(...w), wc = z(...w.map((v, i) => i % 2 ? v + (v < 2 ? 0.8 : 2) : v));
      L.push({ id: 'case-' + id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: minz, filter: ['all', cls(list), notTunnel], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': cas, 'line-width': wc } });
    }
    for (const [id, list, fill, cas, w, minz] of ROADS) {
      L.push({ id: 'road-' + id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: minz, filter: ['all', cls(list), notTunnel], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': fill, 'line-width': z(...w) } });
      L.push({ id: 'tun-' + id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: minz, filter: ['all', cls(list), ['==', ['get', 'brunnel'], 'tunnel']], paint: { 'line-color': cas, 'line-opacity': 0.45, 'line-width': z(...w), 'line-dasharray': [2, 1.5] } });
    }
    L.push({ id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 9, filter: ['all', cls(['rail', 'transit']), notTunnel], paint: { 'line-color': '#c4c7cd', 'line-width': z(9, 0.8, 14, 2, 18, 4) } });
    L.push({ id: 'rail-dash', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 14, filter: ['all', cls(['rail', 'transit']), notTunnel], paint: { 'line-color': '#ffffff', 'line-width': z(14, 0.8, 18, 2), 'line-dasharray': [3, 3] } });
    // 文字
    const halo = { 'text-halo-color': 'rgba(255,255,255,0.95)', 'text-halo-width': 1.6 };
    L.push({ id: 'lbl-water', type: 'symbol', source: 'omt', 'source-layer': 'water_name', layout: { 'text-field': NAME, 'text-font': [R], 'text-size': 12 }, paint: Object.assign({ 'text-color': '#4f86b9' }, halo) });
    L.push({ id: 'lbl-road', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 12, filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'street'], true, false], layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': [R], 'text-size': z(12, 10, 17, 13), 'text-max-angle': 30, 'symbol-spacing': 320 }, paint: Object.assign({ 'text-color': '#6b6b70' }, halo) });
    L.push({ id: 'stn-dot', type: 'circle', source: 'omt', 'source-layer': 'poi', minzoom: 12, filter: ['all', ['==', ['get', 'class'], 'railway'], ['match', ['get', 'subclass'], ['station', 'halt'], true, false]], paint: { 'circle-radius': z(12, 3, 16, 5), 'circle-color': '#2f6fdf', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 } });
    L.push({ id: 'lbl-stn', type: 'symbol', source: 'omt', 'source-layer': 'poi', minzoom: 12, filter: ['all', ['==', ['get', 'class'], 'railway'], ['match', ['get', 'subclass'], ['station', 'halt'], true, false]], layout: { 'text-field': NAME, 'text-font': [B], 'text-size': z(12, 11, 16, 14), 'text-offset': [0, 1.0], 'text-anchor': 'top' }, paint: Object.assign({ 'text-color': '#2f6fdf' }, halo) });
    L.push({ id: 'lbl-small', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 12, filter: cls(['suburb', 'quarter', 'neighbourhood', 'hamlet', 'village']), layout: { 'text-field': NAME, 'text-font': [B], 'text-size': z(12, 11, 16, 15) }, paint: Object.assign({ 'text-color': '#8a8a8e' }, halo) });
    L.push({ id: 'lbl-town', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 8, filter: cls(['town']), layout: { 'text-field': NAME, 'text-font': [B], 'text-size': z(8, 12, 14, 18) }, paint: Object.assign({ 'text-color': '#55555a' }, halo) });
    L.push({ id: 'lbl-city', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 4, filter: cls(['city']), layout: { 'text-field': NAME, 'text-font': [B], 'text-size': z(4, 12, 10, 18, 15, 26) }, paint: Object.assign({ 'text-color': '#3a3a3e' }, halo) });
    return { version: 8, name: 'G track Apple風', glyphs: GLYPHS, sources: { omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: OSM_ATTR } }, layers: L };
  }
  const RASTER = {
    carto: [['a', 'b', 'c', 'd'].map(s => `https://${s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png`), '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/attributions">CARTO</a>', 20, 512],
    carto_light: [['a', 'b', 'c', 'd'].map(s => `https://${s}.basemaps.cartocdn.com/rastertiles/light_all/{z}/{x}/{y}@2x.png`), '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/attributions">CARTO</a>', 20, 512],
    osm: [['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', 19, 256],
    gsi_pale: [['https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png'], '<a href="https://maps.gsi.go.jp/development/ichiran.html">国土地理院</a>', 18, 256],
    gsi_std: [['https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png'], '<a href="https://maps.gsi.go.jp/development/ichiran.html">国土地理院</a>', 18, 256]
  };
  function rasterStyle(k) {
    const r = RASTER[k] || RASTER.carto;
    return { version: 8, glyphs: GLYPHS, sources: { r: { type: 'raster', tiles: r[0], tileSize: r[3] === 512 ? 256 : 256, maxzoom: r[2], attribution: r[1] } }, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#f2efe9' } }, { id: 'r', type: 'raster', source: 'r' }] };
  }
  root.GStyle = {
    LIST: [['apple', 'Apple風（OpenStreetMap・シンプル）'], ['carto', 'OpenStreetMap シンプル（CARTO Voyager）'], ['carto_light', 'OpenStreetMap 淡色（CARTO Positron）'], ['osm', 'OpenStreetMap 標準（情報多め）'], ['gsi_pale', '国土地理院 淡色地図'], ['gsi_std', '国土地理院 標準地図']],
    get: k => k === 'apple' ? appleStyle() : rasterStyle(k)
  };
  if (typeof module !== 'undefined') module.exports = root.GStyle;
})(typeof window !== 'undefined' ? window : globalThis);
