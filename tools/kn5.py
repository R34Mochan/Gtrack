"""Assetto Corsa kn5 reader (textures, materials, node tree with meshes)."""
import struct


class R:
    def __init__(self, b):
        self.b, self.o = b, 0

    def i32(self):
        v = struct.unpack_from('<i', self.b, self.o)[0]; self.o += 4; return v

    def u8(self):
        v = self.b[self.o]; self.o += 1; return v

    def f32(self, n=1):
        v = struct.unpack_from('<%df' % n, self.b, self.o); self.o += 4 * n; return v if n > 1 else v[0]

    def s(self):
        n = self.i32(); v = self.b[self.o:self.o + n].decode('latin1'); self.o += n; return v

    def raw(self, n):
        v = self.b[self.o:self.o + n]; self.o += n; return v


def read(path, load_tex=True):
    b = open(path, 'rb').read(); r = R(b)
    assert r.raw(6) == b'sc6969'
    ver = r.i32()
    if ver > 5: r.i32()
    tex = {}
    ntex = r.i32()
    # v6: 未使用の4バイトがある/ないファイルの両方がある → 直後が画像エントリかで判定
    def _is_tex(o):
        typ, L = struct.unpack_from('<ii', b, o)
        return typ == 1 and 0 < L < 300 and b[o + 8:o + 8 + L].lower().endswith((b'.dds', b'.png', b'.jpg', b'.tga'))
    if ver > 5 and ntex > 0 and not _is_tex(r.o): r.i32()
    # 件数が実際とずれているファイルがあるため、各エントリが画像かを確かめながら読む
    while True:
        save = r.o
        typ = r.i32(); L = r.i32()
        name = r.b[r.o:r.o + L].decode('latin1') if 0 < L < 300 else ''
        if typ != 1 or not name.lower().endswith(('.dds', '.png', '.jpg', '.tga')):
            r.o = save; break
        r.o += L; sz = r.i32(); data = r.raw(sz)
        tex[name] = data if load_tex else sz
    mats = []
    for _ in range(r.i32()):
        m = {'name': r.s(), 'shader': r.s()}
        m['alphaBlend'] = r.u8(); m['alphaTested'] = r.u8(); m['depthMode'] = r.i32()
        props = {}
        for _ in range(r.i32()):
            pn = r.s(); pv = r.f32(); r.raw(36); props[pn] = pv
        m['props'] = props
        ts = {}
        for _ in range(r.i32()):
            sn = r.s(); r.i32(); tn = r.s(); ts[sn] = tn
        m['tex'] = ts
        mats.append(m)
    nodes = []

    def node(parent, depth):
        cls = r.i32(); name = r.s(); nch = r.i32(); r.u8()
        n = {'cls': cls, 'name': name, 'parent': parent, 'depth': depth, 'children': []}
        if cls == 1:
            n['m'] = r.f32(16)
        elif cls == 2:
            n['castShadows'] = r.u8(); n['visible'] = r.u8(); n['transparent'] = r.u8()
            nv = r.i32(); n['vtx'] = r.raw(nv * 44); n['nv'] = nv
            ni = r.i32(); n['idx'] = r.raw(ni * 2); n['ni'] = ni
            n['mat'] = r.i32(); n['layer'] = r.i32(); n['lod'] = r.f32(2); n['bs'] = r.f32(4); n['renderable'] = r.u8()
        elif cls == 3:
            n['castShadows'] = r.u8(); n['visible'] = r.u8(); n['transparent'] = r.u8()
            bones = []
            for _ in range(r.i32()):
                bones.append((r.s(), r.f32(16)))
            n['bones'] = bones
            nv = r.i32(); n['vtx'] = r.raw(nv * 76); n['nv'] = nv
            ni = r.i32(); n['idx'] = r.raw(ni * 2); n['ni'] = ni
            n['mat'] = r.i32(); n['layer'] = r.i32(); r.raw(8)
        else:
            raise ValueError('unknown node class %d at %d' % (cls, r.o))
        nodes.append(n)
        for _ in range(nch):
            n['children'].append(node(n, depth + 1))
        return n

    root = node(None, 0)
    return {'ver': ver, 'tex': tex, 'mats': mats, 'root': root, 'nodes': nodes, 'end': r.o, 'size': len(b)}
