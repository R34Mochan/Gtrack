# Z-tune のボンネットのダクト部分を、周囲の面から当てはめた滑らかな面で埋める「純正風ボンネット」パッチを作る
import sys, json, numpy as np
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
# 使い方: python3 tools/mkhood.py car/r34.gltf car/hood_std.json
import gl
g, acc = gl.load(sys.argv[1])
_, P, N, I = gl.mesh(g, acc, 'EXT_CARPAINT')
XV, Z0, Z1 = 0.46, 1.36, 2.12          # 埋める範囲（|x|<XV, Z0<z<Z1）
# 当てはめに使う周囲の帯（上向きの面だけ）
up = (N[:, 1] > 0.7) & (P[:, 1] > 0.7)
x, y, z = P[:, 0], P[:, 1], P[:, 2]
ring = up & (((abs(x) > 0.48) & (abs(x) < 0.56) & (z > 1.28) & (z < 2.16)) |
              ((abs(x) < 0.56) & (((z > 1.27) & (z < 1.34)) | ((z > 2.135) & (z < 2.19)))))
# 周囲の点（左右対称にミラー）を通る、曲げの少ない面（薄板スプライン）
from scipy.interpolate import RBFInterpolator
xy = np.concatenate([np.stack([x[ring], z[ring]], 1), np.stack([-x[ring], z[ring]], 1)])
yy = np.concatenate([y[ring], y[ring]])
rbf = RBFInterpolator(xy, yy, kernel='thin_plate_spline', smoothing=1e-4, neighbors=None)
res = rbf(xy) - yy; print('fit pts', ring.sum(), 'rms mm %.2f max %.2f' % (np.sqrt((res**2).mean())*1000, abs(res).max()*1000))
f = lambda xx, zz: rbf(np.stack([np.ravel(xx), np.ravel(zz)], 1).astype(float))
# パッチ（範囲より少し広く作って継ぎ目を隠す。縁では元の面の法線へなめらかにつなぐ）
from scipy.spatial import cKDTree
EX, EZ = 0.006, 0.006
gx = np.linspace(-XV - EX, XV + EX, 53); gz = np.linspace(Z0 - EZ, Z1 + EZ, 41)
GX, GZ = np.meshgrid(gx, gz); px, pz = GX.ravel(), GZ.ravel()
py = f(px, pz) + 0.0004
h = 1e-3
dx = (f(px + h, pz) - f(px - h, pz)) / (2*h); dz = (f(px, pz + h) - f(px, pz - h)) / (2*h)
nrm = np.stack([-dx, np.ones_like(dx), -dz], 1); nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
# 範囲の外側にある元の上面の頂点
outV = ~((abs(x) < XV) & (z > Z0) & (z < Z1))
top = outV & (N[:, 1] > 0.3) & (abs(x) < XV + 0.1) & (z > Z0 - 0.1) & (z < Z1 + 0.1) & (y > 0.6)
tree = cKDTree(np.stack([x[top], z[top]], 1)); ti = np.flatnonzero(top)
dist, nn = tree.query(np.stack([px, pz], 1), k=6)
wv = 1 / np.maximum(dist, 1e-4); wv /= wv.sum(1, keepdims=True)
Nm = (N[ti[nn]] * wv[..., None]).sum(1); Nm /= np.linalg.norm(Nm, axis=1, keepdims=True)
Ym = (y[ti[nn]] * wv).sum(1)
inside = np.minimum.reduce([XV - abs(px), pz - Z0, Z1 - pz])   # 範囲の内側への距離（外側は負）
w = np.clip(1 - inside / 0.04, 0, 1); w = w * w * (3 - 2 * w)
nrm = nrm * (1 - w[:, None]) + Nm * w[:, None]; nrm /= np.linalg.norm(nrm, axis=1, keepdims=True)
bad = np.zeros(len(px), bool)
pos = np.stack([px, py, pz], 1)
n = len(gx); idx = []
for j in range(len(gz) - 1):
    for i in range(n - 1):
        a_ = j*n + i; b_ = a_ + 1; c_ = a_ + n; d_ = c_ + 1
        if bad[[a_, b_, c_, d_]].any(): continue
        idx += [a_, c_, b_, b_, c_, d_]
print('patch bad verts', bad.sum(), 'tris', len(idx)//3)
# 隠す三角形：範囲内でボンネット面に近い（面から8cm下まで）もの
hide = {}
for mi, m in enumerate(g['meshes']):
    p = m['primitives'][0]; Pm = acc(p['attributes']['POSITION']); Im = acc(p['indices']).ravel().reshape(-1, 3)
    C = Pm[Im].mean(1)
    V3 = Pm[Im]   # 3頂点とも範囲内の三角形だけ隠す（範囲外に穴をあけない）
    inV = ((abs(V3[..., 0]) < XV) & (V3[..., 2] > Z0) & (V3[..., 2] < Z1)).all(1)
    if m['name'] not in ('EXT_CARPAINT', 'EXT_GRILLE', 'EXT_rubber', 'EXT_Carbon') or not inV.any(): continue
    near = inV.copy(); near[inV] = C[inV, 1] > f(C[inV, 0], C[inV, 2]) - 0.06
    if near.any(): hide[m['name']] = np.flatnonzero(near).tolist(); print(m['name'], near.sum(), '/', len(Im))
out = {'note': 'BNR34 純正風ボンネット（Z-tuneのダクト部を周囲から当てはめた滑らかな面で埋めた近似形状）',
       'mat': 'EXT_CARPAINT', 'pos': np.round(pos, 5).ravel().tolist(), 'nrm': np.round(nrm, 4).ravel().tolist(),
       'idx': idx, 'hide': hide}
json.dump(out, open(sys.argv[2], 'w'), separators=(',', ':'))
