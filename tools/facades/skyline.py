"""First pose of a picture taken on foot in a street the photomesh blocks lack (narrow pedestrian streets:
their walls were left to the game, so there is nothing to correlate with): its skyline against the
roof survey's buildings (batiments.json, extruded to their gutters), heading swept all round.

sky_profile(rgb) -> per column of the panorama (720), the elevation (rad) where the sky ends
predicted(q, H) -> the same seen from pose q in the height raster H
locate(P) -> q (x, z, y, yaw, pitch, roll), cost"""
import os, json, numpy as np, cv2
from scipy.optimize import minimize
from conf import DATA

OFF = (166.55, 36.35)
CELL = 0.25
NCOL = 720
_H = None


def heights():
    """Gutter heights of the surveyed buildings on a 25 cm raster of the real frame (0 where none)."""
    global _H
    if _H is None:
        bs = json.load(open(os.path.join(DATA, 'batiments.json')))
        x0, z0, x1, z1 = -900, -1500, 700, 1100
        W, Hh = int((x1 - x0) / CELL), int((z1 - z0) / CELL)
        E = np.zeros((Hh, W), np.float32); M = np.zeros((Hh, W), np.float32)
        for b in sorted(bs, key=lambda b: b.get('y1') or 0):
            if b.get('y1') is None:
                continue
            r = np.array(b['ring'], np.float64)
            pts = np.round(((r - [x0, z0]) / CELL)).astype(np.int32)
            cv2.fillPoly(E, [pts], float(b['y1']))
            cv2.fillPoly(M, [pts], float(max(b['y1'], b.get('yMax') or b['y1'])))
        # (the roofs: from the gutters at the street's edge to the ridges 2.5 m in, mansards and all)
        dist = cv2.distanceTransform((E > 0).astype(np.uint8), cv2.DIST_L2, 5) * CELL
        H = np.where(E > 0, E + (M - E) * np.clip(dist / 2.5, 0, 1), 0).astype(np.float32)
        _H = (H, x0, z0)
    return _H


def sky_profile(rgb):
    """Elevation (rad) of the lowest sky pixel reached from the top in each of NCOL columns, NaN where the
    top is not sky (trees, cables, the rig's mast)."""
    small = cv2.resize(rgb, (NCOL * 2, NCOL), interpolation=cv2.INTER_AREA)
    hsv = cv2.cvtColor(small, cv2.COLOR_RGB2HSV_FULL).astype(np.float32) / 255
    s, v = hsv[..., 1], hsv[..., 2]
    b = small[..., 2].astype(np.float32) / 255; r = small[..., 0].astype(np.float32) / 255
    g = cv2.cvtColor(small, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
    grad = np.abs(cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)) + np.abs(cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3))
    sky = ((v > 0.8) & (s < 0.25) | (b > r + 0.06) & (v > 0.45)) & (grad < 0.25)
    sky = cv2.morphologyEx(sky.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
    Hs, Ws = sky.shape
    prof = np.full(NCOL, np.nan)
    for c in range(NCOL):
        col = sky[:, 2 * c] & sky[:, 2 * c + 1]
        if not col[:Hs // 10].all():  # (the zenith band must be sky)
            continue
        k = np.argmin(col) if not col.all() else Hs // 2
        prof[c] = (0.5 - k / Hs) * np.pi
    return prof


def predicted(q, H, maxd=120.0, step=0.4):
    """Skyline elevation per column for pose q = [x, z, y, yaw, pitch, roll] (pitch/roll ignored)."""
    Hr, x0, z0 = H
    az = q[3] + (np.arange(NCOL) + 0.5) / NCOL * 360 - 180  # bearing of each column (centre = yaw)
    a = np.radians(az)
    ds = np.arange(1.0, maxd, step)
    X = q[0] + np.sin(a)[:, None] * ds[None]
    Z = q[1] - np.cos(a)[:, None] * ds[None]
    i = np.clip(((X - x0) / CELL).astype(int), 0, Hr.shape[1] - 1)
    j = np.clip(((Z - z0) / CELL).astype(int), 0, Hr.shape[0] - 1)
    h = Hr[j, i]
    el = np.arctan2(h - q[2], ds[None])
    el = np.where(h > 0, el, -1.0)
    return el.max(1)


def cost(q, obs, H):
    m = np.isfinite(obs)
    if m.sum() < 30:
        return 9.0
    e = predicted(q, H)[m] - obs[m]
    return float(np.mean(np.minimum(np.abs(e), 0.25)))


def locate(x, z, ground, obs, box=8.0, h0=2.0):
    """Best pose round the GPS position (x, z) by the skyline: a grid of positions and headings, then
    Nelder-Mead. -> q, cost"""
    H = heights()
    # predicted profile per position once, headings by rolling the columns
    res = []
    for dx in np.arange(-box, box + 0.1, 1.0):
        for dz in np.arange(-box, box + 0.1, 1.0):
            q = np.array([x + dx, z + dz, ground + h0, 0, 0, 0])
            if H[0][int((q[1] - H[2]) / CELL), int((q[0] - H[1]) / CELL)] > 0:
                continue  # (inside a building)
            pr = predicted(q, H)
            m = np.isfinite(obs)
            for s in range(0, NCOL, 2):
                e = np.roll(pr, -s)[m] - obs[m]
                res.append((float(np.mean(np.minimum(np.abs(e), 0.25))), dx, dz, s * 360 / NCOL))
    res.sort()
    out = []
    for c, dx, dz, yaw in res[:5]:
        q0 = np.array([x + dx, z + dz, ground + h0, yaw, 0, 0])
        r = minimize(lambda w: cost(q0 + np.array([w[0], w[1], w[2], w[3], 0, 0]), obs, H), np.zeros(4), method='Nelder-Mead',
                     options=dict(maxiter=200, xatol=0.01, fatol=1e-5))
        out.append((r.fun, q0 + np.array([r.x[0], r.x[1], r.x[2], r.x[3], 0, 0])))
    out.sort(key=lambda c: c[0])
    return out[0][1], out[0][0], res[:5]
