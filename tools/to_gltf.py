"""kn5（外側の部品のみ）→ glTF 2.0（.gltf + .bin + テクスチャ画像）
形状は間引かず全頂点をそのまま出力。テクスチャは元の解像度のまま PNG/JPEG に変換。
使い方: python3 to_gltf.py <in.kn5> <outdir>
"""
import sys, os, io, json, struct, collections
import numpy as np
from PIL import Image
import kn5, sel34, geom

PAINT = {'EXT_CARPAINT'}
RIM = {'Rim_Base'}


def dds_decode(d):
    """DDS → PIL Image（最上位ミップのみ）。DXT系は Pillow、非圧縮はマスクで自前展開"""
    h, w = struct.unpack_from('<II', d, 12)
    pf_flags, fourcc, bpp = struct.unpack_from('<I4sI', d, 80)
    if pf_flags & 4:  # FourCC（DXT1/3/5 等）
        return Image.open(io.BytesIO(d)).convert('RGBA')
    rm, gm, bm, am = struct.unpack_from('<IIII', d, 92)
    has_a = bool(pf_flags & 1) and am
    n = w * h
    off = 128
    if bpp == 32:
        px = np.frombuffer(d, dtype='<u4', count=n, offset=off)
    elif bpp == 16:
        px = np.frombuffer(d, dtype='<u2', count=n, offset=off).astype(np.uint32)
    elif bpp == 24:
        b = np.frombuffer(d, dtype=np.uint8, count=n * 3, offset=off).reshape(n, 3).astype(np.uint32)
        px = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
    else:
        raise ValueError('bpp %d' % bpp)

    def ch(mask):
        if not mask: return np.full(n, 255, np.uint8)
        sh = (mask & -mask).bit_length() - 1; mx = mask >> sh
        return ((((px & mask) >> sh).astype(np.float32)) * (255.0 / mx) + 0.5).astype(np.uint8)
    a = ch(am) if has_a else np.full(n, 255, np.uint8)
    if (pf_flags & 0x20000) or (not gm and not bm):  # 輝度(L / L+A)形式 → R=G=B
        L = ch(rm); rgba = np.stack([L, L, L, a], 1).reshape(h, w, 4)
    else:
        rgba = np.stack([ch(rm), ch(gm), ch(bm), a], 1).reshape(h, w, 4)
    return Image.fromarray(rgba, 'RGBA')


def main(src, out):
    os.makedirs(os.path.join(out, 'tex'), exist_ok=True)
    k = kn5.read(src)
    # 保護（暗号化）された kn5 は、テクスチャが1×1のダミーで形状もわざと崩した代替データしか読めない。
    # 暗号化の解除は行わないので、保護前の元データ（未保護の kn5 / FBX 等）を使うこと
    if k['tex'] and all(len(v) < 200 for v in k['tex'].values()):
        sys.exit('protected kn5 (placeholder textures / scrambled geometry): use the unprotected original')
    ms = sel34.meshes(k)
    # マテリアルごとに頂点をまとめる（描画回数を減らすため。形状は一切変えない）
    # タイヤ（WHEEL_LF/RF/LR/RR の下の部品＝ホイール・タイヤ・ディスク）は回転できるよう車輪ごとに別にする
    groups = collections.OrderedDict()
    for path, n in ms:
        P, N, UV = geom.xform(n, path)
        idx = np.frombuffer(n['idx'], dtype='<u2').astype(np.uint32)
        wh = next((a['name'] for a in path if a['name'].upper() in ('WHEEL_LF', 'WHEEL_RF', 'WHEEL_LR', 'WHEEL_RR')), None)
        groups.setdefault((wh, n['mat']), []).append((P, N, UV, idx))
    # 車輪の中心（回転軸の位置）: その車輪のタイヤ部品の外形の中心
    centers = {}
    for (wh, mi), parts in groups.items():
        if wh and 'tyre' in k['mats'][mi]['name'].lower():
            Pa = np.concatenate([p[0] for p in parts]); centers[wh] = ((Pa.min(0) + Pa.max(0)) / 2).astype(np.float32)
    for (wh, mi), parts in groups.items():
        if wh and wh not in centers:
            Pa = np.concatenate([p[0] for p in parts]); centers[wh] = ((Pa.min(0) + Pa.max(0)) / 2).astype(np.float32)
    bin_ = bytearray(); views = []; accs = []; meshes_gl = []; mats_gl = []; tex_gl = []; img_gl = []; samplers = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]
    img_index = {}

    def view(b, target=None):
        while len(bin_) % 4: bin_.append(0)
        views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': len(b), **({'target': target} if target else {})}); bin_.extend(b); return len(views) - 1

    def acc(arr, ctype, typ, target, minmax=False):
        a = {'bufferView': view(arr.tobytes(), target), 'componentType': ctype, 'count': len(arr), 'type': typ}
        if minmax: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        accs.append(a); return len(accs) - 1

    def image(name, kind, need_alpha):
        key = (name, kind)
        if key in img_index: return img_index[key]
        d = k['tex'].get(name)
        if d is None or len(d) < 200: return None
        try:
            im = dds_decode(d)
        except Exception as e:
            print('  skip tex', name, e); return None
        if im.width <= 16 and im.height <= 16 and kind == 'color':  # 小さな単色テクスチャ → 平均色として扱う
            arr = np.asarray(im, dtype=np.float32) / 255.0; c = arr.reshape(-1, 4).mean(0)
            lin = [float(((v + 0.055) / 1.055) ** 2.4 if v > 0.04045 else v / 12.92) for v in c[:3]]
            img_index[key] = ('factor', lin + [float(c[3])]); return img_index[key]
        if im.width <= 4 and im.height <= 4: return None
        base = os.path.splitext(name)[0].replace(' ', '_')
        if kind == 'normal':
            arr = np.array(im.convert('RGB')); arr[..., 1] = 255 - arr[..., 1]  # DirectX→OpenGL（緑反転）
            fn = f'tex/{base}_n.png'; Image.fromarray(arr).save(os.path.join(out, fn))
        elif need_alpha and np.array(im)[..., 3].min() < 250:
            fn = f'tex/{base}.png'; im.save(os.path.join(out, fn))
        else:
            fn = f'tex/{base}.jpg'; im.convert('RGB').save(os.path.join(out, fn), quality=92)
        img_gl.append({'uri': fn}); tex_gl.append({'source': len(img_gl) - 1, 'sampler': 0})
        img_index[key] = len(tex_gl) - 1
        return img_index[key]

    mat_of = {}; wheel_meshes = collections.defaultdict(list)
    for (wh, mi), parts in groups.items():
        m = k['mats'][mi]; name = m['name']; lname = name.lower(); sh = m['shader']
        P = np.concatenate([p[0] for p in parts]).astype(np.float32)
        if wh: P = P - centers[wh]
        N = np.concatenate([p[1] for p in parts]).astype(np.float32)
        UV = np.concatenate([p[2] for p in parts]).astype(np.float32)
        off = 0; I = []
        for p in parts: I.append(p[3] + off); off += len(p[0])
        I = np.concatenate(I).astype(np.uint32)
        if mi in mat_of:
            prim = {'attributes': {'POSITION': acc(P, 5126, 'VEC3', 34962, True), 'NORMAL': acc(N, 5126, 'VEC3', 34962), 'TEXCOORD_0': acc(UV, 5126, 'VEC2', 34962)},
                    'indices': acc(I, 5125, 'SCALAR', 34963), 'material': mat_of[mi]}
            meshes_gl.append({'name': name, 'primitives': [prim]})
            if wh: wheel_meshes[wh].append(len(meshes_gl) - 1)
            continue
        glass = any(s in lname for s in ('glass', 'window', 'wind', 'quarter', 'bulb', 'mirror')) or sh == 'ksPerPixelAlpha'
        blend = m['alphaBlend'] == 1 or glass
        mask = m['alphaTested'] == 1 and not blend
        mat = {'name': name, 'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0.0, 'roughnessFactor': 0.6}}
        pbr = mat['pbrMetallicRoughness']
        if name in PAINT:
            pbr.update(baseColorFactor=[0.12, 0.33, 0.66, 1], metallicFactor=0.55, roughnessFactor=0.32)
            mat['extensions'] = {'KHR_materials_clearcoat': {'clearcoatFactor': 1.0, 'clearcoatRoughnessFactor': 0.04}}
        else:
            t = None if glass and sh != 'ksPerPixelAlpha' else image(m['tex'].get('txDiffuse', ''), 'color', blend or mask)
            if isinstance(t, tuple): pbr['baseColorFactor'] = t[1] if (blend or mask) else t[1][:3] + [1.0]
            elif t is not None: pbr['baseColorTexture'] = {'index': t}
            if any(s in lname for s in ('chrome', 'metal', 'steel', 'alloy', 'exhaust', 'rim', 'nuts', 'disc', 'hub')):
                pbr.update(metallicFactor=0.85, roughnessFactor=0.28)
            if 'carbon' in lname: pbr.update(baseColorFactor=[0.06, 0.06, 0.065, 1], roughnessFactor=0.35)
            if any(s in lname for s in ('rubber', 'tyre', 'tire', 'backfaces', 'plastic')):
                pbr.update(roughnessFactor=0.9)
            if glass:
                pbr.update(roughnessFactor=0.05, metallicFactor=0.0)
                if 'baseColorTexture' not in pbr:
                    red = 'red' in lname or 'tail' in lname or 'brake' in lname
                    amber = 'indi' in lname or 'turn' in lname
                    win = any(x in lname for x in ('window', 'wind', 'quarter'))
                    pbr['baseColorFactor'] = [0.5, 0.02, 0.02, 0.75] if red else [0.6, 0.3, 0.02, 0.7] if amber else [0.015, 0.02, 0.025, 0.88] if win else [0.8, 0.82, 0.85, 0.25]
                    if 'mirror' in lname: pbr.update(baseColorFactor=[0.7, 0.7, 0.72, 1], metallicFactor=1.0, roughnessFactor=0.02)
            tn = m['tex'].get('txNormal')
            if tn and not blend:
                nt = image(tn, 'normal', False)
                if nt is not None: mat['normalTexture'] = {'index': nt}
        if blend: mat['alphaMode'] = 'BLEND'; mat['doubleSided'] = True
        if mask: mat['alphaMode'] = 'MASK'; mat['alphaCutoff'] = 0.5; mat['doubleSided'] = True
        mats_gl.append(mat); mat_of[mi] = len(mats_gl) - 1
        prim = {'attributes': {'POSITION': acc(P, 5126, 'VEC3', 34962, True), 'NORMAL': acc(N, 5126, 'VEC3', 34962), 'TEXCOORD_0': acc(UV, 5126, 'VEC2', 34962)},
                'indices': acc(I, 5125, 'SCALAR', 34963), 'material': len(mats_gl) - 1}
        meshes_gl.append({'name': name, 'primitives': [prim]})
        if wh: wheel_meshes[wh].append(len(meshes_gl) - 1)
    nodes = [{'name': m['name'], 'mesh': i} for i, m in enumerate(meshes_gl)]
    in_wheel = {i for v in wheel_meshes.values() for i in v}
    top = [i for i in range(len(meshes_gl)) if i not in in_wheel]
    for wh, ids in wheel_meshes.items():   # 車輪ノード: 中心に置き、その下に部品（app側でX軸まわりに回す）
        nodes.append({'name': wh, 'translation': centers[wh].tolist(), 'children': ids}); top.append(len(nodes) - 1)
    nodes.append({'name': 'car', 'children': top})
    g = {'asset': {'version': '2.0', 'generator': 'G track kn5 converter'}, 'extensionsUsed': ['KHR_materials_clearcoat'],
         'scene': 0, 'scenes': [{'nodes': [len(nodes) - 1]}], 'nodes': nodes, 'meshes': meshes_gl, 'materials': mats_gl,
         'textures': tex_gl, 'images': img_gl, 'samplers': samplers, 'accessors': accs, 'bufferViews': views,
         'buffers': [{'uri': 'r34.bin', 'byteLength': len(bin_)}]}
    open(os.path.join(out, 'r34.bin'), 'wb').write(bin_)
    json.dump(g, open(os.path.join(out, 'r34.gltf'), 'w'), ensure_ascii=False, separators=(',', ':'))
    tris = sum(accs[mm['primitives'][0]['indices']]['count'] for mm in meshes_gl) // 3
    print('wheels', {w: [round(float(c), 3) for c in centers[w]] for w in wheel_meshes})
    print('materials', len(mats_gl), 'tris', tris, 'images', len(img_gl), 'bin MB', round(len(bin_) / 1e6, 2))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
