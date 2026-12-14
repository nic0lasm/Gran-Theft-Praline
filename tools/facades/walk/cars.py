"""The Grand Lyon car pictures round a set of blocks, for structure from motion (README, "Car pictures").
Pictures within R m of the blocks' plan walls, a picture every SP m of each sequence, written as the
walk.json entries prep.py and sfm.py read (rig 'grandlyon', flagged 'car': texture.py paints them as car
pictures, at the photomesh's depth).
python3 cars.py <json list of block ids> [out walk.json]   (R=22 SP=5; fetch_panoramas.py first)"""
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))
import json, sys, os, numpy as np
from collections import Counter
from scipy.spatial import cKDTree
from geo import load_meta
from conf import SLICE

S = json.load(open(SLICE))
OFF = (166.55, 36.35)
tg = set(json.load(open(sys.argv[1])))
R = float(os.environ.get('R', 22))
SP = float(os.environ.get('SP', 5))
names = set()
for b in S['blocks']:
    if b['id'] in tg:
        bs = b['buildings']
        names |= set(json.loads(bs.replace("'", '"')) if isinstance(bs, str) else bs)
pts = []
for w in S['walls']:
    if w[0] in names:
        a, c = np.array(w[1:3]), np.array(w[3:5])
        for t in np.linspace(0, 1, max(2, int(np.hypot(*(c - a)) / 2))):
            pts.append(a + (c - a) * t + OFF)
kd = cKDTree(np.array(pts))
m = [p for p in load_meta() if p['lic'] == 'etalab-2.0' and p['prov'] in ('grand lyon', 'grand-lyon')]
d, _ = kd.query(np.array([[p['x'], p['z']] for p in m]))
near = sorted((p for p, dd in zip(m, d) if dd < R), key=lambda p: (p['coll'], p['rank'] or 0))
out, last = [], {}
for p in near:
    l = last.get(p['coll'])
    if l is None or np.hypot(p['x'] - l[0], p['z'] - l[1]) >= SP:
        out.append(p)
        last[p['coll']] = (p['x'], p['z'])
for k, v in sorted(Counter(p['t'][:7] for p in out).items()):
    print(k, v)
print(len(near), 'near the walls,', len(out), 'kept')
if len(sys.argv) > 2:
    for p in out:
        p.update(src='grandlyon', walk=True, car=True)
    json.dump(out, open(sys.argv[2], 'w'))
