"""Cuts the matches of a project into sequence segments: runs of ranks of one sequence (a gap of more
than 3 pictures or a jump of more than 25 m starts a new one). The pedestrian streets' fronts repeat
(rue de la République): matched all together, whole sequences were merged 50-250 m off. Each segment
is mapped on its own (sfm.py <name> map) and aligned on its own (align.py, icp.py).

python3 segments.py <name>   (after sfm.py <name> match)"""
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))
from conf import WORK  # noqa: E402
import sys, json, collections, numpy as np, pycolmap

root = _os.path.join(WORK, 'sfm', sys.argv[1])
meta = {p['id']: p for p in json.load(open(_os.path.join(WORK, 'walk.json')))}
names = json.load(open(f'{root}/names.json'))
by = collections.defaultdict(list)
for n, i in names.items():
    by[meta[i]['coll']].append((meta[i]['rank'], n))
seg, k = {}, 0
for c, l in by.items():
    l.sort()
    prev = None
    for r, n in l:
        p = meta[names[n]]
        if prev is None or r - prev[0] > 3 or np.hypot(p['x'] - prev[1]['x'], p['z'] - prev[1]['z']) > 25:
            k += 1
        seg[n] = k
        prev = (r, p)
json.dump(seg, open(f'{root}/segments.json', 'w'))
with pycolmap.Database.open(f'{root}/database.db') as d:
    ims = {im.image_id: im.name for im in d.read_all_images()}
    pair_ids, _ = d.read_two_view_geometry_num_inliers()
    gone = 0
    for pid in pair_ids:
        a, b = pycolmap.pair_id_to_image_pair(pid)
        if seg[ims[a]] != seg[ims[b]]:
            d.delete_two_view_geometry(a, b)
            gone += 1
print(k, 'segments,', gone, 'of', len(pair_ids), 'pairs between segments dropped')
