import kn5
EXCL_ROOT = {'COCKPIT_HR', 'GEO_MFD_SCREEN'}
EXCL_NAME = ('coverON', '_vray', 'DISPLAY', 'SHADOW', 'shadow')
def meshes(k):
    out = []
    def walk(n, path, mats_chain):
        p = path + [n]
        if n['cls'] != 1:
            out.append((p, n))
        for c in n['children']:
            walk(c, p, mats_chain)
    for c in k['root']['children']:
        if c['name'] in EXCL_ROOT: continue
        walk(c, [k['root']], None)
    # backfaces: ボディ外板の裏側（車外からは見えず、地図上の描画で外板とちらつくため除外）
    return [(p, n) for p, n in out if not any(x in n['name'] for x in EXCL_NAME) and k['mats'][n['mat']]['name'] != 'backfaces']
