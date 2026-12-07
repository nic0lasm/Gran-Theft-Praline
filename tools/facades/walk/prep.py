"""Prepare a COLMAP project of walk panoramas: python3 prep.py <name> <ids json or 'block:ilot-101,...'>"""
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))
from conf import WORK, DATA  # noqa: E402
SFM = _os.path.join(WORK, 'sfm')
import sys, os, json, numpy as np, cv2, pycolmap
W = WORK
meta = {p['id']: p for p in json.load(open(f'{W}/walk.json'))}
name = sys.argv[1]
sel = sys.argv[2]
if sel.startswith('block:'):
    per = json.load(open(_os.path.join(SFM, 'per_block.json')))
    ids = sorted({i for b in sel[6:].split(',') for i in per[b]})
elif sel == 'all':
    ids = sorted(meta)
else:
    ids = json.load(open(sel))
root = f'{SFM}/{name}'
os.makedirs(f'{root}/images', exist_ok=True); os.makedirs(f'{root}/masks', exist_ok=True)
names = {}
for i in ids:
    p = meta[i]
    src = f'{W}/img/{i}.jpg'
    if not os.path.exists(src) or os.path.getsize(src) < 100000: continue
    n = f"{p['coll'][:8]}_{p['rank']:05d}.jpg"
    names[n] = i
    d = f'{root}/images/{n}'
    if not os.path.exists(d): os.symlink(src, d)
    w, h = p['size']
    mf = f'{root}/masks/{n}.png'
    if not os.path.exists(mf):
        m = np.full((h, w), 255, np.uint8); m[int(h * 0.66):] = 0
        cv2.imwrite(mf, m)
json.dump(names, open(f'{root}/names.json', 'w'))
print(len(names), 'panoramas')
