"""Marks in the game's plan the walls whose ground floor is photographed (rdc_glb.py): `rdc`, [building,
x0, z0, x1, z1] in the game frame, for the blocks of the version that have an <id>-rdc.glb.

python3 rdc_mark.py   (PHOTOS_VERSION: the version holding the models; a block with no out/<id>-rdc.json
here keeps the walls the plan lists for it) -> web/src/world/sliceBaked.json

RDC_MERGE=<file>: a block painted again keeps, besides its new walls, those the plan listed for it that no
new wall covers (painted in an earlier bake from other pictures, and turned down or not painted this time);
they are written to <file> ({block: [[x0, z0, x1, z1], ...]}) for ../landmarks/rdcmerge.mjs, which puts
their quads from the earlier version's <id>-rdc.glb into the new one."""
import os, json
import numpy as np
from conf import PHOTOS, VERSION, SLICE, wpath
from rdc_glb import kept

have = {f[:-8] for f in os.listdir(os.path.join(PHOTOS, VERSION)) if f.endswith('-rdc.glb')}
plan = json.load(open(SLICE))
plan['photos'] = VERSION
# (a block painted in an earlier bake whose out/ files are not here keeps the walls the plan already lists)
old = {}
blocks = {b['id']: set(b['buildings']) for b in plan['blocks']}
for w in plan.get('rdc', []):
    for bid, names in blocks.items():
        if w[0] in names:
            old.setdefault(bid, []).append(w)


def covers(n, o):
    """True when the new wall n lies along the old wall o over most of o (both [x0, z0, x1, z1])."""
    a, b = np.array(n[:2], float), np.array(n[2:4], float)
    d = b - a
    L = np.linalg.norm(d)
    if L < 0.1:
        return False
    d /= L
    p, q = np.array(o[:2], float), np.array(o[2:4], float)
    nrm = np.array([-d[1], d[0]])
    if max(abs((p - a) @ nrm), abs((q - a) @ nrm)) > 0.6:
        return False
    t0, t1 = sorted(((p - a) @ d, (q - a) @ d))
    return min(t1, L) - max(t0, 0) > 0.5 * max(t1 - t0, 0.1)


MERGE = os.environ.get('RDC_MERGE')
merged = {}
out = []
for bid in sorted(have):
    f = wpath('out', f'{bid}-rdc.json')
    if not os.path.exists(f):
        out += old.get(bid, [])
        continue
    meta = json.load(open(f))
    new = []
    for r in kept(meta, bid):
        x0, z0, x1, z1 = r['wall']
        new.append([r['name'], round(x0, 2), round(z0, 2), round(x1, 2), round(z1, 2)])
    out += new
    if MERGE:
        rest = [w for w in old.get(bid, []) if not any(covers(n[1:], w[1:]) for n in new)]
        out += rest
        merged[bid] = [w[1:] for w in rest]
plan['rdc'] = out
json.dump(plan, open(SLICE, 'w'), separators=(',', ':'), ensure_ascii=False)
if MERGE:
    json.dump(merged, open(MERGE, 'w'))
    print(sum(map(len, merged.values())), 'earlier ground floors kept beside the new ones ->', MERGE)
print(len(have), 'blocks,', len(out), 'ground floors photographed,', VERSION)
