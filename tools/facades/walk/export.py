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


def rigid(P, Cs, cen, w, trunc, soft, rounds=25):
    """Small rigid motion of P on the walls it faces and of the cameras Cs on their height (Gauss-Newton,
    one look-up of the nearest walls a round), held towards no motion by `soft` (degrees and metres)."""
    kh = np.sqrt(len(P) / len(Cs))
    hold = 0.5 * len(P) ** 0.25 / soft
    for _ in range(rounds):
        Q = world_of(w, P, cen)
        d, j = kd.query(Q, distance_upper_bound=trunc * 3)
        ok = np.isfinite(d)
        q, n = Q[ok], N[j[ok]]
        r = ((q - M[j[ok]]) * n).sum(1)
        keep = np.abs(r) < trunc
        q, n, r = q[keep], n[keep], r[keep]
        k = 1 / (1 + (3 * r / trunc) ** 2) ** 0.25  # (soft L1)
        J = np.c_[np.cross(q - cen - w[4:7], n), n] * k[:, None]
        c = world_of(w, Cs, cen)
        h = np.clip(c[:, 1] - ground(c[:, 0], c[:, 2]) - HCAM, -HCLIP, HCLIP)
        kc = kh / (1 + (3 * h / trunc) ** 2) ** 0.25
        up = np.tile([0.0, 1.0, 0.0], (len(c), 1))
        Jh = np.c_[np.cross(c - cen - w[4:7], up), up] * kc[:, None]
        v = np.r_[np.degrees(w[:3]), w[4:7]] * hold
        Jp = np.diag(np.r_[np.full(3, np.degrees(1.0)), np.ones(3)]) * hold
        JJ = np.r_[J, Jh, Jp]
        dv = np.linalg.solve(JJ.T @ JJ, -JJ.T @ np.r_[r * k, h * kc, v])
        rv = (Rot.from_rotvec(dv[:3]) * Rot.from_rotvec(w[:3])).as_rotvec()
        w = np.r_[rv, 0, w[4:7] + dv[3:], 0]
        if np.abs(dv).max() < 1e-4:
            break
    return w


def anchored(Xw, Cw, gap, rad, truncs, soft, least=800, most=8000):
    """Rigid fits round anchors every `gap` m on what stands within `rad` m: anchors, fits, wall inliers."""
    anc = []
    for k in np.random.default_rng(0).permutation(len(Cw)):
        if all(np.hypot(*(Cw[k, [0, 2]] - Cw[a, [0, 2]])) > gap for a in anc):
            anc.append(k)
    A = Cw[anc]
    fits = []
    for a in A:
        dpt = np.hypot(Xw[:, 0] - a[0], Xw[:, 2] - a[2])
        P = Xw[near & (dpt < rad)]
        cm = np.hypot(Cw[:, 0] - a[0], Cw[:, 2] - a[2]) < rad
        if len(P) < least:
            fits.append((np.zeros(8), 0.0)); continue
        P = P[np.random.default_rng(1).choice(len(P), min(len(P), most), replace=False)]
        w0 = np.zeros(8)
        for trunc in truncs:
            w0 = rigid(P, Cw[cm], a, w0, trunc, soft)
        fits.append((w0, float((wres(w0, P, truncs[-1], a) < 0.1).sum())))
    return A, fits, np.array([c for _, c in fits])


def carried(P, A, fits, conf, sig):
    """How far the blended fits move the points P, and the weights they were blended with."""
    Wt = np.exp(-0.5 * (np.hypot(P[:, None, 0] - A[None, :, 0], P[:, None, 2] - A[None, :, 2]) / sig) ** 2) * np.minimum(conf / 1000.0, 1.0)[None]
    den = Wt.sum(1) + 0.05  # (towards no correction where nothing is seen)
    mv = np.zeros_like(P)
    for i in range(len(A)):
        if conf[i] > 0:
            mv += Wt[:, i:i + 1] * (world_of(fits[i][0], P, A[i]) - P)
    return mv / den[:, None], Wt / den[:, None]


# COARSE=1: long streets walked in one go bend over hundreds of metres (a metre at their ends) and no
# single rigid fit holds them: wide fits every 25 m first, that catch walls up to 1.5 m off.
HCLIP = 1.0
turn = [Rot.identity()] * len(Cw)
if os.environ.get('COARSE') == '1':
    HCLIP = 3.0
    for gap, rad, truncs in ((40, 70, (2.0, 1.0, 0.5)), (25, 45, (1.0, 0.5, 0.3))):
        A, fits, conf = anchored(Xw, Cw, gap, rad, truncs, 2.0)
        mvX, _ = carried(Xw, A, fits, conf, gap)
        mvC, wC = carried(Cw, A, fits, conf, gap)
        rvs = np.array([f_[0][:3] for f_ in fits])
        turn = [Rot.from_rotvec(wC[k] @ rvs) * turn[k] for k in range(len(Cw))]
        Xw, Cw = Xw + mvX, Cw + mvC
        d1 = wres(np.zeros(8), Xw[near][::7], 0.5, cen0)
        h1 = Cw[:, 1] - ground(Cw[:, 0], Cw[:, 2]) - HCAM
        print('coarse', gap, 'm:', len(A), 'anchors, moved', np.median(np.linalg.norm(mvC, axis=1)).round(2), 'm, wall median', np.median(d1).round(3), '<0.1', np.mean(d1 < 0.1).round(3), 'h std', h1.std().round(3))
    HCLIP = 1.0
A, fits, conf = anchored(Xw, Cw, 10, 25, (0.5, 0.25), 0.5)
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
hk = Cw[:, 1] - ground(Cw[:, 0], Cw[:, 2]) - HCAM * np.exp(wg[3]) if np.isfinite(HTOL) else np.zeros(len(Cw))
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
    Rl = (Rot.from_rotvec(rv) * turn[k]).as_matrix()              # local corrections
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
P = P + carried(P, A, fits, conf, SIG)[0] + [0, LIFT, 0]
os.makedirs(_os.path.join(WORK, 'walkpts'), exist_ok=True)
np.save(f'{WORK}/walkpts/{NAME}-{idx}.npy', P.astype(np.float32))
print(len(P), 'points saved')
