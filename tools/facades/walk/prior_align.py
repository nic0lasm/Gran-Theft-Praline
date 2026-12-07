"""For models mapped with their GPS as priors (sfm.py, MAPPER=inc PRIORS=1): the model is already in
metres, east-north-up round the right place, so align.py's wide search (headings, shifts of tens of
metres, gravity from the panoramas, whose own vertical can be some 10° off) is not needed and can only
mislead. Writes the same align<idx>.json (the frame turned into the game's) with the fit's quality on
the photomesh walls, for icp.py and trust.py.  python3 prior_align.py <name> <model idx>"""
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))
from conf import WORK  # noqa: E402
import sys, json, glob, numpy as np, pycolmap
from scipy.spatial import cKDTree
from blk import ground

name, idx = sys.argv[1], sys.argv[2]
root = f'{WORK}/sfm/{name}'
meta = {p['id']: p for p in json.load(open(f'{WORK}/walk.json'))}
names = json.load(open(f'{root}/names.json'))
rec = pycolmap.Reconstruction(f'{root}/sparse/{idx}')
R0 = np.array([[1.0, 0, 0], [0, 0, 1], [0, -1, 0]])  # (east, north, up) -> (x east, y up, z south)
C, gps = [], []
for im in rec.images.values():
    T = im.cam_from_world(); R = T.rotation.matrix()
    C.append(R0 @ (-R.T @ T.translation))
    p = meta[names[im.name]]; gps.append([p['x'], p['z']])
C, gps = np.array(C), np.array(gps)
pts = [q for q in rec.points3D.values() if q.track.length() >= 3 and q.error < 2.0]
X = np.array([q.xyz for q in pts]) @ R0.T
lo = C[:, [0, 2]].min(0) - 40; hi = C[:, [0, 2]].max(0) + 40
M = []
for fz in glob.glob(_os.path.join(WORK, 'ctx', '*.npz')):
    z = np.load(fz); Z = z['X']
    m = (np.abs(z['N'][:, 1]) < 0.3) & (Z[:, 0] > lo[0]) & (Z[:, 0] < hi[0]) & (Z[:, 2] > lo[1]) & (Z[:, 2] < hi[1])
    if m.any(): M.append(Z[m][:, [0, 2]])
M = np.concatenate(M) if M else np.zeros((1, 2))
dd, _ = cKDTree(C[:, [0, 2]]).query(X[:, [0, 2]])
up = X[:, 1] - ground(X[:, 0], X[:, 2])
F = X[(dd < 25) & (up > 4.6) & (up < 25)]
d1 = cKDTree(M).query(F[:, [0, 2]])[0] if len(F) else np.array([9.0])
h = C[:, 1] - ground(C[:, 0], C[:, 2])
gr = np.linalg.norm(C[:, [0, 2]] - gps, axis=1)
print('cameras', len(C), 'facade points', len(F), 'wall distance median', np.median(d1).round(3), '< 0.25', (d1 < 0.25).mean().round(3))
print('camera height above ground', np.median(h).round(2), 'std', h.std().round(2), 'GPS residual median', np.median(gr).round(2))
json.dump(dict(R0=R0.tolist(), p=[1.0, 0.0, 0.0, 0.0, 0.0], model=idx, margin=1.0, wall_med=float(np.median(d1)), wall_q=float((d1 < 0.25).mean()), prior=True), open(f'{root}/align{idx}.json', 'w'))
