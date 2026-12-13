import json, numpy as np
CT={5126:np.float32,5125:np.uint32,5123:np.uint16}; NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
def load(path):
    g=json.load(open(path)); b=open(path.rsplit('/',1)[0]+'/'+g['buffers'][0]['uri'],'rb').read()
    def acc(i):
        a=g['accessors'][i]; bv=g['bufferViews'][a['bufferView']]
        o=bv.get('byteOffset',0)+a.get('byteOffset',0)
        return np.frombuffer(b,dtype=CT[a['componentType']],count=a['count']*NC[a['type']],offset=o).reshape(a['count'],-1)
    return g,acc
def mesh(g,acc,name):
    for i,m in enumerate(g['meshes']):
        if m['name']==name:
            p=m['primitives'][0]; return i,acc(p['attributes']['POSITION']).copy(),acc(p['attributes']['NORMAL']).copy(),acc(p['indices']).ravel().copy()
