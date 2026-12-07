"""After align.py: 3D fit of the SfM model on the photomesh blocks' wall texels (point-to-plane, robust)
and on the ground model through the camera heights (the rig rides at a constant height), 7 DoF + height.
Writes <root>/icp<idx>.json (w, cen, h): world = world_of(w, apply(p, X))."""
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))
from conf import WORK, DATA  # noqa: E402
SFM = _os.path.join(WORK, 'sfm')
import sys, os, json, glob, numpy as np, pycolmap
from blk import ground
from scipy.spatial import cKDTree
from scipy.spatial.transform import Rotation as Rot
from scipy.optimize import least_squares
name = globals().get('NAME') or sys.argv[1]
idx = os.environ.get('IDX', '0')
root = f'{SFM}/{name}'
al = json.load(open(f'{root}/align{idx}.json'))
R0 = np.array(al['R0']); p = al['p']
def apply(P):
    P = P @ R0.T
    s, th, tx, tz, ty = p
    c, sn = np.cos(th), np.sin(th)
    return np.stack([s * (c * P[:, 0] - sn * P[:, 2]) + tx, s * P[:, 1] + ty, s * (sn * P[:, 0] + c * P[:, 2]) + tz], 1)
rec = pycolmap.Reconstruction(f'{root}/sparse/{idx}')
pts = [q for q in rec.points3D.values() if q.track.length() >= 3 and q.error < 2.0]
X = apply(np.array([q.xyz for q in pts]))
IM = list(rec.images.values())
C = []
for im in IM:
    T = im.cam_from_world(); R = T.rotation.matrix(); C.append(-R.T @ T.translation)
C = apply(np.array(C))
lo = C[:, [0, 2]].min(0) - 50; hi = C[:, [0, 2]].max(0) + 50
M, N = [], []
for fz in glob.glob(_os.path.join(WORK, 'ctx', '*.npz')):
    z = np.load(fz)
    Z = z['X']; m = (Z[:, 0] > lo[0]) & (Z[:, 0] < hi[0]) & (Z[:, 2] > lo[1]) & (Z[:, 2] < hi[1]) & (np.abs(z['N'][:, 1]) < 0.3)
    if m.any(): M.append(Z[m]); N.append(z['N'][m])
M = np.concatenate(M).astype(np.float64); N = np.concatenate(N).astype(np.float64)
N[:, 1] = 0; N /= np.linalg.norm(N, axis=1, keepdims=True)
kd = cKDTree(M)
dd, _ = cKDTree(C[:, [0, 2]]).query(X[:, [0, 2]])
near = (dd < float(os.environ.get('NEAR_R', 30))) & (X[:, 1] - ground(X[:, 0], X[:, 2]) > 4.6)


def world_of(w, P, cen):
    r = Rot.from_rotvec(w[:3]).as_matrix()
    return (P - cen) @ r.T * np.exp(w[3]) + cen + w[4:7]


def wres(w, P, trunc, cen):
    Q = world_of(w, P, cen)
    d, j = kd.query(Q, distance_upper_bound=trunc * 3)
    ok = np.isfinite(d)
    r = np.full(len(P), trunc)
    jj = j[ok]
    r[ok] = np.clip(np.abs(((Q[ok] - M[jj]) * N[jj]).sum(1)), 0, trunc)
    return r


def hres(w, Cs, cen):
    Q = world_of(w, Cs, cen)
    return Q[:, 1] - ground(Q[:, 0], Q[:, 2]) - HCAM * np.exp(w[3])


# the rig's height above the pavement, measured in the model itself (points under each camera)
_kc = cKDTree(C[:, [0, 2]])
_d, _j = _kc.query(X[:, [0, 2]])
_g = (_d < 3) & (X[:, 1] < C[_j, 1] - 0.8) & (X[:, 1] > C[_j, 1] - 4.0)
_hs = [np.median(C[k, 1] - X[_g & (_j == k), 1]) for k in range(len(C)) if (_g & (_j == k)).sum() >= 5]
HCAM = float(np.median(_hs)) if len(_hs) >= 5 else float('nan')
if not np.isfinite(HCAM):
    # (too few pavement points under the cameras, models mapped on their GPS: their height there)
    HCAM = float(np.median(C[:, 1] - ground(C[:, 0], C[:, 2])))
print('rig height above the pavement', round(HCAM, 3), 'spread', round(float(np.std(_hs)), 3), len(_hs))


# (models mapped on their GPS, prior_align.py: their vertical is held by the camera heights over the
# whole model; the walls, a few long fronts, would rather tilt them: only turned about the vertical)
LEVEL = bool(al.get('prior')) and os.environ.get('LEVEL', '1') == '1'


def fit(P, Cs, cen, w=None, truncs=(2.0, 1.0, 0.5, 0.3), scale=True, hw=3.0, verbose=True):
    if w is None:
        w = np.zeros(8); w[7] = HCAM
    k = np.sqrt(len(P) / len(Cs)) * hw / 3
    for trunc in truncs:
        def f(v):
            ww = v if scale else np.r_[v[:3], 0, v[3:]]
            if LEVEL:
                ww = ww.copy(); ww[0] = ww[2] = 0.0
            return np.r_[wres(ww, P, trunc, cen), k * np.clip(hres(ww, Cs, cen), -3, 3)]
        v0 = w if scale else np.r_[w[:3], w[4:]]
        r = least_squares(f, v0, diff_step=1e-4, loss='soft_l1', f_scale=trunc / 3, max_nfev=60)
        w = r.x if scale else np.r_[r.x[:3], 0, r.x[3:]]
        if LEVEL:
            w[0] = w[2] = 0.0
        if verbose:
            d1 = wres(w, P, trunc, cen); hh = hres(w, Cs, cen)
            print(f'  trunc {trunc}: wall median {np.median(d1):.3f}, <0.1 {np.mean(d1 < 0.1):.3f}', 'rot', np.round(np.degrees(w[:3]), 3), 'scale', round(float(np.exp(w[3])), 4), 'shift', np.round(w[4:7], 2), 'h', round(w[7], 2), 'h std', round(float(hh.std()), 3))
    return w


if __name__ == '__main__':
    cen = C.mean(0)
    sel = X[near]
    sel = sel[np.random.default_rng(1).choice(len(sel), min(len(sel), 40000), replace=False)]
    print('wall texels', len(M), 'points', len(sel))
    w = fit(sel, C, cen)
    d1 = wres(w, sel, 0.3, cen); hh = hres(w, C, cen)
    json.dump(dict(w=w.tolist(), cen=cen.tolist(), inl=float(np.mean(d1 < 0.1)), hstd=float(hh.std()), n=len(C)), open(f'{root}/icp{idx}.json', 'w'))
