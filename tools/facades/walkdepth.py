"""Where the stone of a front really stands, from the points the pictures on foot were registered with
(walk.py: structure from motion, in the real frame).

Painted from pictures taken a few metres from a front and at a slant, a texel sampled a few decimetres
off the stone lands on a different spot in each picture: the windows double and the cornices wave. The
photomesh does not see these streets well enough to say where the stone is; the pictures' own points do.

offsets(ox, oz, tx, tz, nx, nz, L, y0, y1) -> per 25 cm along the wall, how far in front of the line
(outwards, metres) the stone stands, or None where the points are too few."""
import os, glob, numpy as np
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter1d, median_filter
from conf import wpath

_P = None
STEP = 0.25  # along the wall (m)
WIN = 3.0  # window over which a depth is taken (m)
REACH = 1.6  # points kept in front of and behind the line (m)
MIN = 25  # points a window needs


def points():
    global _P
    if _P is None:
        fs = sorted(glob.glob(os.path.join(wpath('walkpts'), '*.npy')))
        P = np.concatenate([np.load(f) for f in fs]) if fs else np.zeros((0, 3), np.float32)
        _P = (P, cKDTree(P[:, [0, 2]]) if len(P) else None)
    return _P


def mode(d):
    """The densest depth (5 cm bins, smoothed): the stone, not the window recesses nor the balconies."""
    h, e = np.histogram(d, bins=np.arange(-REACH, REACH + 0.001, 0.05))
    h = gaussian_filter1d(h.astype(float), 1.2)
    k = int(np.argmax(h))
    c = 0.5 * (e[k] + e[k + 1])
    near = np.abs(d - c) < 0.12
    return float(np.median(d[near])) if near.sum() >= 5 else c


def offsets(ox, oz, tx, tz, nx, nz, L, y0, y1):
    P, kd = points()
    if kd is None:
        return None
    mid = np.array([ox + tx * L / 2, oz + tz * L / 2])
    idx = kd.query_ball_point(mid, L / 2 + REACH + 1)
    if len(idx) < MIN:
        return None
    Q = P[idx]
    s = (Q[:, 0] - ox) * tx + (Q[:, 2] - oz) * tz
    d = (Q[:, 0] - ox) * nx + (Q[:, 2] - oz) * nz
    keep = (s > -0.5) & (s < L + 0.5) & (np.abs(d) < REACH) & (Q[:, 1] > y0 + 0.3) & (Q[:, 1] < y1)
    s, d = s[keep], d[keep]
    if len(s) < MIN:
        return None
    n = max(1, int(np.ceil(L / STEP)))
    cs = (np.arange(n) + 0.5) * STEP
    out = np.full(n, np.nan)
    order = np.argsort(s)
    s, d = s[order], d[order]
    for i, c in enumerate(cs):
        a, b = np.searchsorted(s, [c - WIN / 2, c + WIN / 2])
        if b - a >= MIN:
            out[i] = mode(d[a:b])
    ok = np.isfinite(out)
    if ok.mean() < 0.3:
        return None
    whole = mode(d)
    out = np.interp(cs, cs[ok], out[ok]) if ok.sum() > 1 else np.full(n, out[ok][0])
    out = median_filter(out, size=max(3, int(2.0 / STEP) | 1), mode='nearest')
    out = gaussian_filter1d(out, 0.75 / STEP, mode='nearest')
    # (where the points are few along the wall, the wall's own depth)
    far = ~ok
    if far.any():
        w = gaussian_filter1d((~far).astype(float), 1.0 / STEP)
        out = out * np.clip(w * 2, 0, 1) + whole * (1 - np.clip(w * 2, 0, 1))
    return out, float(ok.mean())
