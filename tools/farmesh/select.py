# Picks the photomesh tiles of the far city and downloads them (curl: Python's
# own HTTP gets its connection reset by data.grandlyon.com).
#
#   python3 select.py <x0,z0,x1,z1> <out.json> [<x0,z0,x1,z1>]
#
# The first box (game frame) takes the photomesh pyramid's level-8 tiles
# touching it ("tops", ~300 m); for those touching the second box (default:
# the first), all their ~150 m blocks (level-9 external tilesets) with their
# root content (L0) and first children (L1). Files are cached under RAW
# (default assets/geo/raw/photomesh, out of Git). <out.json> lists them for
# build.mjs.
import json, math, os, subprocess, sys, concurrent.futures as cf
from pyproj import Transformer
BASE = 'https://data.grandlyon.com/files/grandlyon/2023/mesh/'
RAW = os.environ.get('RAW', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../assets/geo/raw/photomesh'))
DX, DZ = -166.55, -36.35
x0, z0, x1, z1 = map(float, sys.argv[1].split(','))   # game frame: the top tiles
out = sys.argv[2]
# (blocks only for the top tiles touching this box, game frame: further out a top tile is all one sees)
inner = list(map(float, sys.argv[3].split(','))) if len(sys.argv) > 3 else [x0, z0, x1, z1]
toll = Transformer.from_crs(2154, 4326, always_xy=True)
def region(x0, z0, x1, z1):
    cs = []
    for x in (x0, x1):
        for z in (z0, z1):
            E = x - DX + 842498; N = 6519809 - (z - DZ)
            lo, la = toll.transform(E, N); cs.append((math.radians(lo), math.radians(la)))
    return min(c[0] for c in cs), min(c[1] for c in cs), max(c[0] for c in cs), max(c[1] for c in cs)
W, S, Ea, Nn = region(x0, z0, x1, z1)
IW, IS, IE, IN = region(*inner)
def get(rel):
    f = os.path.join(RAW, rel)
    if os.path.exists(f) and os.path.getsize(f) > 0: return f
    os.makedirs(os.path.dirname(f), exist_ok=True)
    for a in range(4):
        r = subprocess.run(['curl', '-sSf', '--retry', '3', '-m', '120', '-o', f + '.part', BASE + rel])
        if r.returncode == 0:
            os.rename(f + '.part', f); return f
    raise RuntimeError(rel)
pyr = json.load(open(get('pyramid/tileset.json')))
# Pyramid tiles of level 8 (~300 m, geometric error ~4.6 m) touching the box,
# each with ALL its blocks (a tile is drawn either whole or as its blocks).
tops = []
def walk(n, d):
    r = n['boundingVolume']['region']
    if not (r[0] <= Ea and r[2] >= W and r[1] <= Nn and r[3] >= S): return
    if d == 8:
        near = r[0] <= IE and r[2] >= IW and r[1] <= IN and r[3] >= IS
        kids = [] if not near else [os.path.normpath(os.path.join('pyramid', c['content']['uri'])) for c in n.get('children', [])
                if c.get('content', {}).get('uri', '').endswith('.json')]
        tops.append({'uri': 'pyramid/' + n['content']['uri'], 'region': r, 'ge': n['geometricError'], 'blocks': kids})
        return
    for c in n.get('children', []): walk(c, d + 1)
walk(pyr['root'], 0)
ext = [b for t in tops for b in t['blocks']]
for t in tops: get(t['uri'])
print(len(tops), 'top tiles,', len(ext), 'blocks')
def block(rel):
    t = json.load(open(get(rel)))
    d = os.path.dirname(rel); root = t['root']
    l0 = os.path.join(d, root['content']['uri'])
    l1 = [os.path.join(d, c['content']['uri']) for c in root.get('children', []) if 'content' in c]
    for f in [l0] + l1: get(f)
    return {'id': d, 'region': root['boundingVolume']['region'], 'ge': root['geometricError'], 'l0': l0, 'l1': l1}
with cf.ThreadPoolExecutor(12) as ex:
    res = list(ex.map(block, ext))
for t in tops: t['blocks'] = [os.path.dirname(b) for b in t['blocks']]
json.dump({'tops': tops, 'blocks': res}, open(out, 'w'), indent=0)
print('done', sum(len(r['l1']) for r in res), 'L1 tiles')
