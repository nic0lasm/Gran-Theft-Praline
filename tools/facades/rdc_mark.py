"""Marks in the game's plan the walls whose ground floor is photographed (rdc_glb.py): `rdc`, [building,
x0, z0, x1, z1] in the game frame, for the blocks of the version that have an <id>-rdc.glb.

python3 rdc_mark.py   (PHOTOS_VERSION: the version holding the models) -> web/src/world/sliceBaked.json"""
import os, json
from conf import PHOTOS, VERSION, SLICE, wpath
from rdc_glb import kept

have = {f[:-8] for f in os.listdir(os.path.join(PHOTOS, VERSION)) if f.endswith('-rdc.glb')}
plan = json.load(open(SLICE))
plan['photos'] = VERSION
out = []
for bid in sorted(have):
    meta = json.load(open(wpath('out', f'{bid}-rdc.json')))
    for r in kept(meta, bid):
        x0, z0, x1, z1 = r['wall']
        out.append([r['name'], round(x0, 2), round(z0, 2), round(x1, 2), round(z1, 2)])
plan['rdc'] = out
json.dump(plan, open(SLICE, 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(have), 'blocks,', len(out), 'ground floors photographed,', VERSION)
