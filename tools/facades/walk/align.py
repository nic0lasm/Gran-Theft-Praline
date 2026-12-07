"""Bring a COLMAP model of walk panoramas into the game's real frame (x east, y up, z south):
gravity from the levelled panoramas, scale/heading/position from GPS, then refined so that the
facade points lie on the building footprints (batiments.json) and the pavement on the ground model.
python3 align.py <name> [model idx]"""
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))
from conf import WORK, DATA  # noqa: E402
SFM = _os.path.join(WORK, 'sfm')
import sys, os, json, numpy as np, pycolmap, cv2
from scipy.optimize import least_squares
from scipy.spatial import cKDTree
from blk import ground

name = sys.argv[1]; idx = sys.argv[2] if len(sys.argv) > 2 else '0'
root = f'{SFM}/{name}'
W = WORK
meta = {p['id']: p for p in json.load(open(f'{W}/walk.json'))}
names = json.load(open(f'{root}/names.json'))
rec = pycolmap.Reconstruction(f'{root}/sparse/{idx}')


def load_edges():
    bs = json.load(open(_os.path.join(DATA, 'batiments.json')))
    E = []
    for b in bs:
        r = np.array(b['ring'], float)
        if np.allclose(r[0], r[-1]): r = r[:-1]
        for i in range(len(r)):
            a, c = r[i], r[(i + 1) % len(r)]
            if np.hypot(*(c - a)) > 0.5:
                E.append([a[0], a[1], c[0], c[1], b['y1']])
    return np.array(E)


EDGES = load_edges()


def seg_dist(P, E):
    """P (n,2), E (m,4): distance of each point to its nearest segment among E, and that segment."""
    a = E[None, :, :2]; b = E[None, :, 2:4]
    ab = b - a
    t = np.clip(((P[:, None] - a) * ab).sum(-1) / np.maximum((ab * ab).sum(-1), 1e-9), 0, 1)
    d = np.linalg.norm(P[:, None] - (a + t[..., None] * ab), axis=-1)
    j = np.argmin(d, 1)
    return d[np.arange(len(P)), j], j


ims = [im for im in rec.images.values() if im.has_pose]
C, D, gps, ids = [], [], [], []
for im in ims:
    T = im.cam_from_world()
    R = T.rotation.matrix(); t = T.translation
    C.append(-R.T @ t); D.append(R.T @ np.array([0, 1, 0.]))
    p = meta[names[im.name]]
    gps.append([p['x'], p['z']]); ids.append(names[im.name])
C, D, gps = np.array(C), np.array(D), np.array(gps)
X = np.array([p.xyz for p in rec.points3D.values()])
trk = np.array([p.track.length() for p in rec.points3D.values()])
err = np.array([p.error for p in rec.points3D.values()])
X = X[(trk >= 3) & (err < 2.0)]
# gravity: the panoramas are levelled, their 'down' axes agree
g = D.mean(0); g /= np.linalg.norm(g)
print('levelling spread (deg)', np.degrees(np.arccos(np.clip(D @ g, -1, 1))).std().round(2))
# rotation taking g to world down (0,-1,0)
def rot_to(a, b):
    v = np.cross(a, b); c = a @ b
    if np.linalg.norm(v) < 1e-9: return np.eye(3)
    vx = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + vx + vx @ vx / (1 + c)
R0 = rot_to(g, np.array([0, -1, 0.]))
C0 = C @ R0.T; X0 = X @ R0.T
# 2D similarity (x, z) from the centres to GPS, robust
def sim2(params, P):
    s, th, tx, tz = params
    c, sn = np.cos(th), np.sin(th)
    return np.stack([s * (c * P[:, 0] - sn * P[:, 2]) + tx, s * (sn * P[:, 0] + c * P[:, 2]) + tz], 1)
# initial: Umeyama in 2D
A = C0[:, [0, 2]]; B = gps
ma, mb = A.mean(0), B.mean(0)
H = (A - ma).T @ (B - mb)
U, S, Vt = np.linalg.svd(H)
Rm = Vt.T @ U.T
if np.linalg.det(Rm) < 0:
    print('reflection!'); Vt[1] *= -1; Rm = Vt.T @ U.T
s0 = S.sum() / ((A - ma) ** 2).sum()
th0 = np.arctan2(Rm[1, 0], Rm[0, 0])
t0 = mb - s0 * Rm @ ma
p0 = np.array([s0, th0, *t0])
r = least_squares(lambda p: (sim2(p, C0) - gps).ravel(), p0, loss='soft_l1', f_scale=3.0)
pg = r.x
res = np.linalg.norm(sim2(pg, C0) - gps, axis=1)
json.dump(dict(R0=R0.tolist(), p=list(pg)+[0.0]), open(f'{root}/gps{idx}.json','w'))
if os.environ.get('GPSONLY'): sys.exit()
print('GPS fit: scale', pg[0].round(4), 'residual median', np.median(res).round(2), 'p90', np.percentile(res, 90).round(2))


def apply(p, P):
    xz = sim2(p[:4], P)
    return np.stack([xz[:, 0], p[0] * P[:, 1] + p[4], xz[:, 1]], 1)


# scale from the rig's height: points under each camera (model units) against 1.70 m
kd0 = cKDTree(C0[:, [0, 2]])
dd0, jj0 = kd0.query(X0[:, [0, 2]])
span = np.median(np.linalg.norm(np.diff(C0[np.argsort([im.name for im in ims])], axis=0), axis=1)) + 1e-9  # ~3 m a step
g0 = (dd0 < 1.2 * span) & (X0[:, 1] < C0[jj0, 1] - 0.4 * span) & (X0[:, 1] > C0[jj0, 1] - 1.5 * span)
hs = [np.median(C0[k, 1] - X0[g0 & (jj0 == k), 1]) for k in range(len(C0)) if (g0 & (jj0 == k)).sum() >= 5]
s_h = 1.70 / np.median(hs) if len(hs) >= 5 else pg[0]
print('scale: GPS', pg[0].round(3), 'rig height', round(float(s_h), 3), len(hs))
# target: footprint edges and the photomesh's walls, rastered at 10 cm, as a distance map
import glob
cen = C0.mean(0)
G0 = sim2(pg, cen[None])[0]
box = np.r_[G0 - 160, G0 + 160]
RS = 0.1
gw, gh = int((box[2] - box[0]) / RS), int((box[3] - box[1]) / RS)
lines = np.full((gh, gw), 255, np.uint8)
for e in EDGES:
    if max(e[0], e[2]) < box[0] or min(e[0], e[2]) > box[2] or max(e[1], e[3]) < box[1] or min(e[1], e[3]) > box[3]:
        continue
    a_ = np.round(((e[:2] - box[:2]) / RS) * 16).astype(int); b_ = np.round(((e[2:4] - box[:2]) / RS) * 16).astype(int)
    cv2.line(lines, tuple(a_), tuple(b_), 0, 1, cv2.LINE_8, 4)
for fz in glob.glob(_os.path.join(WORK, 'ctx', '*.npz')):
    z = np.load(fz); Z = z['X']
    m = (np.abs(z['N'][:, 1]) < 0.3) & (Z[:, 0] > box[0]) & (Z[:, 0] < box[2]) & (Z[:, 2] > box[1]) & (Z[:, 2] < box[3])
    if m.any():
        Z = Z[m][::4]
        lines[((Z[:, 2] - box[1]) / RS).astype(int).clip(0, gh - 1), ((Z[:, 0] - box[0]) / RS).astype(int).clip(0, gw - 1)] = 0
DT = cv2.distanceTransform(lines, cv2.DIST_L2, 5) * RS
from scipy.ndimage import map_coordinates
def chamfer(P):
    return map_coordinates(DT, [(P[:, 1] - box[1]) / RS, (P[:, 0] - box[0]) / RS], order=1, mode='nearest')
# facade points: above the ground floor, near the cameras (model frame, scaled by the rig height)
up = (X0[:, 1] - C0[jj0, 1]) * s_h
F = X0[(up > 2.9) & (up < 22) & (dd0 * s_h < 25)]
sub = F[np.random.default_rng(0).choice(len(F), min(len(F), 30000), replace=False)]
cs = sub[::15]
print('facade points', len(F))
# coarse: scales x headings x shifts round the GPS fit, truncated chamfer
best = (1e9, None)
allc = []
offs = np.arange(-21, 21.1, 1.5)
OX, OZ = np.meshgrid(offs, offs)
OX, OZ = OX.ravel(), OZ.ravel()
for sc in sorted({*(s_h * np.array([0.92, 0.96, 1.0, 1.04, 1.08])), *(pg[0] * np.array([0.9, 1.0, 1.1]))}):
    for th in pg[1] + np.radians(np.arange(-25, 25.1, 1.5)):
        q = np.array([sc, th, 0, 0])
        Q = sim2(q, cs) - sim2(q, cen[None]) + G0  # (the centroid kept on its GPS place)
        xi = ((Q[None, :, 0] + OX[:, None] - box[0]) / RS).astype(int).clip(0, gw - 1)
        zi = ((Q[None, :, 1] + OZ[:, None] - box[1]) / RS).astype(int).clip(0, gh - 1)
        c = np.minimum(DT[zi, xi], 1.5).mean(1)
        allc.append((c, sc, th))
        k = int(np.argmin(c))
        if c[k] < best[0]:
            t_ = G0 - sim2(q, cen[None])[0] + [OX[k], OZ[k]]
            best = (c[k], np.array([sc, th, t_[0], t_[1], 0.0]))
bt = best[1][2:4]
second = 9.0
for c, sc, th in allc:
    q = np.array([sc, th, 0, 0])
    t_ = G0 - sim2(q, cen[None])[0]
    far = np.hypot(t_[0] + OX - bt[0], t_[1] + OZ - bt[1]) > 4
    if far.any(): second = min(second, float(c[far].min()))
MARGIN = second - best[0]
print('coarse margin', round(MARGIN, 3))
print('coarse', round(float(best[0]), 3), 'scale', round(float(best[1][0]), 3), 'dtheta', round(float(np.degrees(best[1][1] - pg[1])), 1))
p1 = best[1]
def fres(p):
    return np.minimum(chamfer(apply(p, sub)[:, [0, 2]]), 1.5)
lo_ = [p1[0] * 0.85, -np.inf, -np.inf, -np.inf, -np.inf]; hi_ = [p1[0] * 1.15, np.inf, np.inf, np.inf, np.inf]
for fs in (0.5, 0.2):
    r = least_squares(fres, p1, loss='soft_l1', f_scale=fs, diff_step=[1e-4, 1e-4, 1e-3, 1e-3, 1e-3], bounds=(lo_, hi_))
    p1 = r.x
p2 = p1.copy()
# height: the pavement under the cameras on the ground model
Xw = apply(p2, X0); Cw = apply(p2, C0)
dd, jj = cKDTree(Cw[:, [0, 2]]).query(Xw[:, [0, 2]])
gmask = (dd < 4) & (Xw[:, 1] < Cw[jj, 1] - 0.8) & (Xw[:, 1] > Cw[jj, 1] - 4.0)
p2[4] = np.median(ground(Xw[gmask, 0], Xw[gmask, 2]) - Xw[gmask, 1]) if gmask.sum() > 20 else np.median(ground(Cw[:, 0], Cw[:, 2]) + 1.7 - Cw[:, 1])
d1 = chamfer(apply(p2, sub)[:, [0, 2]])
print('after: scale', p2[0].round(4), 'dtheta (deg)', np.degrees(p2[1] - pg[1]).round(3),
      'wall distance median', np.median(d1).round(3), 'share < 0.5 m', (d1 < 0.5).mean().round(3), '< 0.25', (d1 < 0.25).mean().round(3))
Cw = apply(p2, C0)
print('camera height above ground', np.median(Cw[:, 1] - ground(Cw[:, 0], Cw[:, 2])).round(2), 'GPS residual median', np.median(np.linalg.norm(Cw[:, [0, 2]] - gps, axis=1)).round(2))
json.dump(dict(R0=R0.tolist(), p=p2.tolist(), model=idx, margin=float(MARGIN), wall_med=float(np.median(d1)), wall_q=float((d1 < 0.25).mean())), open(f'{root}/align{idx}.json', 'w'))
