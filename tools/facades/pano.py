"""Equirectangular street panoramas: projection, visibility, registration on the photomesh blocks."""
import os, subprocess, numpy as np, cv2
from scipy.optimize import minimize
from blk import ground
from conf import wpath

IMG = wpath('img')


def fetch(p):
    f = f'{IMG}/{p["id"]}.jpg'
    if not os.path.exists(f) or os.path.getsize(f) < 100000:
        for k in range(4):
            subprocess.run(['curl', '-sL', '-m', '120', '-o', f + '.part', p['hd']])
            if os.path.exists(f + '.part') and os.path.getsize(f + '.part') > 100000:
                os.replace(f + '.part', f)
                break
    return f


def rot(yaw, pitch, roll):
    """World direction -> camera frame. yaw: compass bearing (deg) of the image centre column."""
    y, p, r = np.radians([yaw, pitch, roll])
    # world: x east, y up, z south.  bearing b: direction (sin b, 0, -cos b)
    Ry = np.array([[np.cos(y), 0, np.sin(y)], [0, 1, 0], [-np.sin(y), 0, np.cos(y)]])  # rotate about up by yaw
    Rp = np.array([[1, 0, 0], [0, np.cos(p), -np.sin(p)], [0, np.sin(p), np.cos(p)]])
    Rr = np.array([[np.cos(r), -np.sin(r), 0], [np.sin(r), np.cos(r), 0], [0, 0, 1]])
    return Rr @ Rp @ Ry


def project(X, q):
    """X (n,3) world; q = [x, z, y, yaw, pitch, roll] -> u in [0,1) (col), v in [0,1] (row), dist."""
    d = X - np.array([q[0], q[2], q[1]])
    R = rot(q[3], q[4], q[5])
    c = d @ R.T
    # camera frame: forward = -z (north at yaw 0), right = +x, up = +y
    lon = np.arctan2(c[:, 0], -c[:, 2])
    lat = np.arctan2(c[:, 1], np.hypot(c[:, 0], c[:, 2]))
    u = (0.5 + lon / (2 * np.pi)) % 1.0
    v = 0.5 - lat / np.pi
    return u, v, np.linalg.norm(d, axis=1)


def dog(gray, s1, s2):
    return cv2.GaussianBlur(gray, (0, 0), s1) - cv2.GaussianBlur(gray, (0, 0), s2)


def sample(img, u, v):
    """Bilinear sample with horizontal wrap. img (H,W[,C])."""
    H, W = img.shape[:2]
    x = u * W - 0.5
    y = np.clip(v * H - 0.5, 0, H - 1.001)
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int)
    fx = x - x0; fy = y - y0
    x0 %= W; x1 = (x0 + 1) % W; y1 = np.minimum(y0 + 1, H - 1)
    if img.ndim == 3:
        fx = fx[:, None]; fy = fy[:, None]
    if img.dtype == np.uint8:
        return (img[y0, x0] * ((1 - fx) * (1 - fy)) + img[y0, x1] * (fx * (1 - fy)) + img[y1, x0] * ((1 - fx) * fy) + img[y1, x1] * (fx * fy)).astype(np.float32)
    return (img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x1] * fx * (1 - fy) + img[y1, x0] * (1 - fx) * fy + img[y1, x1] * fx * fy)


class Pano:
    def __init__(self, p, full=False):
        self.meta = p
        f = fetch(p)
        im = cv2.imread(f, cv2.IMREAD_COLOR if full else cv2.IMREAD_REDUCED_COLOR_2)[:, :, ::-1]
        self.full = im if full else None
        self.small_u8 = cv2.resize(im, (4096, 2048), interpolation=cv2.INTER_AREA)
        self.small = cv2.resize(im, (2048, 1024), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
        g = self.small.mean(2)
        self.g = g
        self.d = dog(g, 0.8, 3.0)
        self.q0 = np.array([p['x'], p['z'], float(ground(p['x'], p['z'])) + 2.6, p['az'] or 0, 0, 0], float)
        self.q = self.q0.copy()


def zbuffer(Xall, q, W=1024, H=512):
    u, v, d = project(Xall, q)
    x = np.clip((u * W).astype(int), 0, W - 1); y = np.clip((v * H).astype(int), 0, H - 1)
    zb = np.full(H * W, np.inf)
    np.minimum.at(zb, y * W + x, d)
    zb = zb.reshape(H, W)
    zb = cv2.erode(zb.astype(np.float32), np.ones((3, 3), np.uint8))  # min filter: fill splat gaps
    return zb


def visible(X, q, zb, tol=1.0):
    H, W = zb.shape
    u, v, d = project(X, q)
    x = np.clip((u * W).astype(int), 0, W - 1); y = np.clip((v * H).astype(int), 0, H - 1)
    return d <= zb[y, x] + tol + 0.03 * d, u, v, d


def ncc(a, b):
    a = a - a.mean(); b = b - b.mean()
    return float((a * b).sum() / (np.sqrt((a * a).sum() * (b * b).sum()) + 1e-12))


def register(P, X, val, nrm, Xall, verbose=False):
    """X target points (n,3) with atlas DoG values `val`, normals nrm; Xall: occluders.
    Returns best q and score."""
    q = P.q0.copy()
    # points facing the camera and near
    def usable(q):
        dvec = np.array([q[0], q[2], q[1]]) - X
        dist = np.linalg.norm(dvec, axis=1)
        face = (dvec * nrm).sum(1) / np.maximum(dist, 1e-6)
        return (face > 0.25) & (dist < 70) & (dist > 3)
    m = usable(q)
    zb = zbuffer(Xall, q)
    vis, *_ = visible(X, q, zb, tol=1.5)
    m &= vis
    if m.sum() < 500:
        return None, 0, m
    Xs, vs = X[m], val[m]
    pd = cv2.GaussianBlur(P.d, (0, 0), 1.0)

    def score(qq):
        u, v, _ = project(Xs, qq)
        return ncc(vs, sample(pd, u, v))
    # coarse yaw sweep
    best = (-2, None)
    for yaw in np.arange(0, 360, 2.0):
        qq = q.copy(); qq[3] = yaw
        s = score(qq)
        if s > best[0]:
            best = (s, qq)
    q = best[1]
    # position/yaw grid
    for step in (1.0, 0.5):
        cand = []
        for dx in np.arange(-3, 3.01, step * 2 if step == 1.0 else step):
            for dz in np.arange(-3, 3.01, step * 2 if step == 1.0 else step):
                for dy in (0,):
                    for dyaw in np.arange(-3, 3.01, 1.0):
                        qq = q.copy(); qq[0] += dx; qq[1] += dz; qq[3] += dyaw
                        cand.append((score(qq), qq))
        s, qb = max(cand, key=lambda c: c[0])
        if s > best[0]:
            best = (s, qb); q = qb
        if step == 1.0:
            pass
    # local refinement, all 6
    sc = np.array([0.3, 0.3, 0.3, 0.5, 0.5, 0.5])
    res = minimize(lambda z: -score(q + z * sc), np.zeros(6), method='Nelder-Mead', options=dict(xatol=0.02, fatol=1e-4, maxiter=600))
    q = q + res.x * sc
    s = -res.fun
    if verbose:
        print('  yaw sweep', round(best[0], 3), 'final', round(s, 3), 'q', np.round(q - P.q0, 2), 'n', int(m.sum()))
    return q, s, m
