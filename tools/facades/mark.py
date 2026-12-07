"""Names the version in the game's plan, marks the blocks that have a sharp model, the plan walls the
street pictures cover and the missed walls they paint flat (walls.py).

python3 mark.py   (after publish.sh) -> web/src/world/sliceBaked.json: "photos", blocks' "pres",
                                        7th field of the walls (1: sharp up close), "painted\""""
import os, json
from conf import PHOTOS, VERSION, SLICE, wpath

have = {f[:-9] for f in os.listdir(os.path.join(PHOTOS, VERSION)) if f.endswith('-pres.glb')}
plan = json.load(open(SLICE))
plan['photos'] = VERSION
for b in plan['blocks']:
    if b['id'] in have:
        b['pres'] = True
    else:
        b.pop('pres', None)
sharp, painted = set(), []
# (MARK_KEEP=1: a version made on top of the last one, publish.sh with PHOTOS_SOURCE=<last version>:
# the blocks this bake did not redo keep their marks)
redone = {bid for bid in have if os.path.exists(os.path.join(wpath('out'), f'{bid}-walls.json'))}
if os.environ.get('MARK_KEEP'):
    mine = {n for b in plan['blocks'] if b['id'] in redone for n in b['buildings']}
    sharp |= {i for i, w in enumerate(plan['walls']) if len(w) > 6 and w[6] == 1 and w[0] not in mine}
    painted += [p for p in plan.get('painted', []) if p[0] not in mine]
for bid in sorted(have):
    f = os.path.join(wpath('out'), f'{bid}-walls.json')
    if not os.path.exists(f):
        continue
    wj = json.load(open(f))
    sharp |= set(wj['walls'])
    meta = json.load(open(os.path.join(wpath('out'), f'{bid}.json')))
    for q in meta.get('quads', []):
        if q['j'] not in wj.get('quads', []):
            continue
        x0, z0, x1, z1 = q['wall']
        nx, nz = q['n']
        if -(z1 - z0) * nx + (x1 - x0) * nz < 0:  # (the game takes (-ez, ex) for the outward normal)
            x0, z0, x1, z1 = x1, z1, x0, z0
        painted.append([q['name'], round(x0, 2), round(z0, 2), round(x1, 2), round(z1, 2)])
for i, w in enumerate(plan['walls']):
    w[:] = w[:6] + [0] * (6 - len(w[:6])) + ([1] if i in sharp else [])
plan['painted'] = painted
json.dump(plan, open(SLICE, 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(have), 'blocks with a sharp model,', len(sharp), 'sharp walls,', len(painted), 'missed walls painted,', VERSION)
