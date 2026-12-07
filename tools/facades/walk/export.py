"""Final poses of the walk panoramas of a COLMAP model in the game's real frame, written as
reg/<id>.json v 5 for tools/facades/texture.py.

pose = global fit (align.py + icp.py) then a smooth local correction: rigid fits of the model on the
photomesh walls and the ground (camera heights) round anchors every ~10 m, blended per camera
(Gaussian, by confidence; no correction where no wall is seen).
python3 export.py <name> [model idx]"""
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))
from conf import WORK, DATA  # noqa: E402
SFM = _os.path.join(WORK, 'sfm')
import sys, json, os, numpy as np
NAME = sys.argv[1]
exec(open(_os.path.join(_os.path.dirname(_os.path.abspath(__file__)), 'icp.py')).read().split("if __name__")[0])
from scipy.spatial.transform import Rotation as Rot
meta = {p['id']: p for p in json.load(open(_os.path.join(WORK, 'walk.json')))}
names = json.load(open(f'{root}/names.json'))
g = json.load(open(f'{root}/icp{idx}.json'))
wg = np.array(g['w']); cen0 = np.array(g['cen'])
Xw = world_of(wg, X, cen0); Cw = world_of(wg, C, cen0)
# anchors
anc = []
for k in np.random.default_rng(0).permutation(len(Cw)):
    if all(np.hypot(*(Cw[k, [0, 2]] - Cw[a, [0, 2]])) > 10 for a in anc):
        anc.append(k)
A = Cw[anc]
fits = []
for a in A:
    dpt = np.hypot(Xw[:, 0] - a[0], Xw[:, 2] - a[2])
    P = Xw[near & (dpt < 25)]
    cm = np.hypot(Cw[:, 0] - a[0], Cw[:, 2] - a[2]) < 25
    if len(P) < 800:
        fits.append((np.zeros(8), 0.0)); continue
    P = P[np.random.default_rng(1).choice(len(P), min(len(P), 8000), replace=False)]
    w0 = np.zeros(8)
    k_ = np.sqrt(len(P))
    for trunc in (0.5, 0.25):
        def f(v):
            ww = np.r_[v[:3], 0, v[3:6], 0]
            prior = np.r_[np.degrees(v[:3]) / 0.5, v[3:6] / 0.5] * 0.5 * k_ ** 0.5
            return np.r_[wres(ww, P, trunc, a), k_ / np.sqrt(cm.sum()) * np.clip(hres(ww, Cw[cm], a), -1, 1), prior]
        r = least_squares(f, np.r_[w0[:3], w0[4:7]], diff_step=1e-4, loss='soft_l1', f_scale=trunc / 3, max_nfev=40)
        w0 = np.r_[r.x[:3], 0, r.x[3:], 0]
    d1 = wres(w0, P, 0.25, a)
    inl = float((d1 < 0.1).sum())
    fits.append((w0, inl))
conf = np.array([c for _, c in fits])
if os.environ.get('LOCAL') == '0':
    # (no local correction: models mapped on their GPS whose streets the photomesh hardly sees)
    conf[:] = 0.0
print(len(A), 'anchors, wall inliers per anchor: median', np.median(conf), 'none', int((conf < 200).sum()))
SIG = 12.0
# the painted fronts came out this much low against the photomesh's own picture (aligncheck.py)
LIFT = float(os.environ.get('LIFT', 0.4))
os.makedirs(_os.path.join(WORK, 'reg'), exist_ok=True)
out = []
# (HTOL: cameras whose height above the street is that far off the rig's are left out, registered
# wrongly: a few in models of narrow lanes, where neighbours share few matches)
HTOL = float(os.environ.get('HTOL', 'inf'))
hk = hres(wg, C, cen0) if np.isfinite(HTOL) else np.zeros(len(Cw))
for k, im in enumerate(IM):
    c = Cw[k]
    if abs(hk[k]) > HTOL:
        continue
    d = np.hypot(A[:, 0] - c[0], A[:, 2] - c[2])
    wt = np.exp(-0.5 * (d / SIG) ** 2) * np.minimum(conf / 1000.0, 1.0)
    wsum = wt.sum() + 0.05  # (towards no correction where nothing is seen)
    rv = sum(wt[i] * fits[i][0][:3] for i in range(len(A))) / wsum
    disp = sum(wt[i] * (world_of(fits[i][0], c[None], A[i])[0] - c) for i in range(len(A))) / wsum
    cw = c + disp + [0, LIFT, 0]
    # rotation world -> pano camera: COLMAP cam (x right, y down, z fwd) -> pano (x right, y up, z back)
    T = im.cam_from_world(); Rc = T.rotation.matrix()
    # world_of(apply(.)) of a direction: R_icp @ (A2 @ R0) where A2 = the 2D similarity's rotation
    s_, th = p[0], p[1]
    A2 = np.array([[np.cos(th), 0, -np.sin(th)], [0, 1, 0], [np.sin(th), 0, np.cos(th)]])
    Rg = Rot.from_rotvec(wg[:3]).as_matrix() @ A2 @ R0           # SfM -> world (directions)
    Rl = Rot.from_rotvec(rv).as_matrix()                          # local correction
    Rpano = np.diag([1, -1, -1]) @ Rc @ Rg.T @ Rl.T                # world dir -> pano camera
    r_, p_, y_ = Rot.from_matrix(Rpano).as_euler('ZXY', degrees=True)
    q = [float(cw[0]), float(cw[2]), float(cw[1]), float(y_ % 360), float(p_), float(r_)]
    pid = names[im.name]
    o = dict(meta=meta[pid], reg=dict(q=q, score=0.5, margin=1.0, sfm=NAME, local=float(np.linalg.norm(disp)), anchors=float(wt.sum())), v=5)
    json.dump(o, open(f'{WORK}/reg/{pid}.json', 'w'))
    out.append(np.linalg.norm(disp))
print(len(out), 'of', len(IM), 'poses written; local correction median', np.median(out).round(3), 'p90', np.percentile(out, 90).round(3))
# the model's points in the same frame (global fit + the same local field), for the walls' depth
P = Xw[(np.array([q.track.length() for q in pts]) >= 3)]
Wt = np.exp(-0.5 * ((np.hypot(P[:, None, 0] - A[None, :, 0], P[:, None, 2] - A[None, :, 2])) / SIG) ** 2) * np.minimum(conf / 1000.0, 1.0)[None]
den = Wt.sum(1) + 0.05
disp = np.zeros_like(P)
for i in range(len(A)):
    if conf[i] <= 0:
        continue
    disp += Wt[:, i:i + 1] * (world_of(fits[i][0], P, A[i]) - P)
P = P + disp / den[:, None] + [0, LIFT, 0]
os.makedirs(_os.path.join(WORK, 'walkpts'), exist_ok=True)
np.save(f'{WORK}/walkpts/{NAME}-{idx}.npy', P.astype(np.float32))
print(len(P), 'points saved')
