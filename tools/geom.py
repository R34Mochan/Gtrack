import numpy as np
def mat(n):
    return np.array(n['m'], dtype=np.float64).reshape(4, 4) if n['cls'] == 1 else np.eye(4)
def world(path):
    W = np.eye(4)
    for n in path:  # root → leaf, 行ベクトル規約: v' = v @ (L_leaf @ ... @ L_root)
        W = mat(n) @ W if False else W
    M = np.eye(4)
    for n in reversed(path):
        M = M @ mat(n)
    return M
def verts(n):
    st = 44 if n['cls'] == 2 else 76
    a = np.frombuffer(n['vtx'], dtype=np.float32).reshape(n['nv'], st // 4)
    return a[:, 0:3].astype(np.float64), a[:, 3:6].astype(np.float64), a[:, 6:8].copy()
def xform(n, path):
    p, nm, uv = verts(n)
    M = world(path[:-1] + [n])
    P = np.c_[p, np.ones(len(p))] @ M
    N = nm @ M[:3, :3]
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    return P[:, :3], N, uv
