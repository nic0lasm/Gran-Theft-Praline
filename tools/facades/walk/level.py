"""Levels a model mapped with its GPS as priors (sfm.py, MAPPER=inc PRIORS=1) before prior_align.py.
The position priors do not hold the vertical well enough: on the flat rive gauche a model came out
tilted by 6 % (its cameras from the street up to 6 m above it), and icp.py, which turns a prior-mapped
model about the vertical only, cannot right it (left free, it went 8° astray). Here a robust plane fit
of the cameras' heights above the ground model (rigs: 2.1 m on foot, 2.6 m on the car) gives the tilt;
the model is turned and lifted so that the cameras ride level, and written back in place. The spread
left (resid) tells a bent model from a tilted one.  python3 level.py <name> <model idx> [write]"""
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))
from conf import WORK  # noqa: E402
import sys, json, numpy as np, pycolmap
from scipy.spatial.transform import Rotation as Rot
from blk import ground

name, idx = sys.argv[1], sys.argv[2]
root = f'{WORK}/sfm/{name}'
meta = {p['id']: p for p in json.load(open(f'{WORK}/walk.json'))}
names = json.load(open(f'{root}/names.json'))
rec = pycolmap.Reconstruction(f'{root}/sparse/{idx}')
E, H, S = [], [], []
for im in rec.images.values():
    T = im.cam_from_world(); R = T.rotation.matrix(); c = -R.T @ T.translation  # east, north, up
    p = meta[names[im.name]]
    E.append(c); H.append(c[2] - float(ground(c[0], -c[1]))); S.append(p.get('src') or '')
E, H = np.array(E), np.array(H)
y = H - np.array([2.6 if s == 'grandlyon' else 2.1 for s in S])
A = np.c_[E[:, 0] - E[:, 0].mean(), E[:, 1] - E[:, 1].mean(), np.ones(len(E))]
w = np.ones(len(E))
for _ in range(10):
    k = np.linalg.lstsq(A * w[:, None], y * w, rcond=None)[0]
    r = y - A @ k
    s = 1.4826 * np.median(np.abs(r)) + 1e-3
    w = 1 / np.maximum(1, np.abs(r) / (2 * s))
print(idx, 'cameras', len(E), 'slope east %.4f north %.4f, offset %.2f m, resid std %.2f (before %.2f)' % (k[0], k[1], k[2], r.std(), y.std()))
if len(sys.argv) > 3:
    n = np.array([-k[0], -k[1], 1.0]); n /= np.linalg.norm(n)
    ax = np.cross(n, [0, 0, 1]); ang = np.arcsin(min(1.0, np.linalg.norm(ax)))
    Rm = Rot.from_rotvec(ax / max(np.linalg.norm(ax), 1e-12) * ang).as_matrix()
    cen = E.mean(0)
    rec.transform(pycolmap.Sim3d(1.0, pycolmap.Rotation3d(Rm), cen - Rm @ cen - np.array([0, 0, k[2]])))
    rec.write(f'{root}/sparse/{idx}')
    print('levelled')
