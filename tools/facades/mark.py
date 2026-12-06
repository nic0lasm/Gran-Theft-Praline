"""Names the version in the game's plan, marks the blocks that have a sharp model and the plan walls
the street pictures cover (walls.py).

python3 mark.py   (after publish.sh) -> web/src/world/sliceBaked.json: "photos", blocks' "pres",
                                        7th field of the walls (1: sharp up close)"""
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
sharp = set()
for bid in have:
    f = os.path.join(wpath('out'), f'{bid}-walls.json')
    if os.path.exists(f):
        sharp |= set(json.load(open(f))['walls'])
for i, w in enumerate(plan['walls']):
    w[:] = w[:6] + [0] * (6 - len(w[:6])) + ([1] if i in sharp else [])
json.dump(plan, open(SLICE, 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(have), 'blocks with a sharp model,', len(sharp), 'sharp walls,', VERSION)
