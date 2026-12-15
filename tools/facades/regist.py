"""Registration of a street panorama on the photomesh blocks round it (gray NCC, random search + Nelder-Mead,
with priors on the GPS position, camera height and level)."""
import numpy as np, cv2
from scipy.optimize import minimize
from conf import wpath
from pano import project, zbuffer, visible, sample, ncc

SIG = np.array([2.0, 2.0, 0.6, 6.0, 3.0, 3.0])  # prior sigmas: x, z, h, yaw, pitch, roll
BOX = np.array([3.0, 3.0, 1.2, 6.0, 5.0, 5.0])
LAM = 0.006


CACHE = wpath('ctx')


def block_points(b):
    """Side texels (X, gray A, normals N) and every texel (occluders) of a block, cached on disk."""
    import os
    os.makedirs(CACHE, exist_ok=True)
    f = f'{CACHE}/{b}.npz'
    if os.path.exists(f):
        z = np.load(f)
        return z['X'], z['A'], z['N'], z['Xall']
    from blk import Block
    B = Block(b)
    g = cv2.cvtColor(B.atlas, cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
    X, A, Nn, Xall = [np.zeros((0, 3), np.float32)], [np.zeros(0, np.float32)], [np.zeros((0, 3), np.float32)], [np.zeros((0, 3), np.float32)]
    for p in B.piece:
        x0, y0, x1, y1 = p['rect']
        if x1 - x0 < 8 or y1 - y0 < 8:
            continue
        pos, nor = B.raster(p['tris'], x0, y0, x1 - x0, y1 - y0, 1.0)
        ok = ~np.isnan(pos[..., 0])
        Xall.append(pos[ok][::2])
        if not p['side']:
            continue
        X.append(pos[ok]); A.append(g[y0:y1, x0:x1][:pos.shape[0], :pos.shape[1]][ok]); Nn.append(nor[ok])
    X, A, Nn, Xall = np.concatenate(X), np.concatenate(A), np.concatenate(Nn), np.concatenate(Xall)
    tmp = f"{f[:-4]}.{os.getpid()}.npz"  # (written aside then renamed: the other workers never read half a file)
    np.savez(tmp, X=X, A=A, N=Nn, Xall=Xall)
    os.replace(tmp, f)
    return X, A, Nn, Xall


class Ctx:
    """Target points of the blocks near a place: X (side texels), A (gray), N (normals), Xall (occluders)."""
    def __init__(self, names):
        parts = [block_points(b) for b in names]
        self.X = np.concatenate([p[0] for p in parts]).astype(np.float64)
        self.A = np.concatenate([p[1] for p in parts])
        self.N = np.concatenate([p[2] for p in parts])
        self.Xall = np.concatenate([p[3] for p in parts]).astype(np.float64)


def register(P, ctx, seed=1, n_rand=150, verbose=False, sweep=False, back=False, walk=False, near=None):
    q0 = P.q0.copy()
    box = BOX.copy()
    sig = SIG.copy()
    if near is not None:
        # from a pose already close (refine_walk.py): a narrow search round it, no height shift
        q0 = np.array(near, float)
        box = np.array([1.2, 1.2, 0.5, 3.0, 3.0, 3.0]); sig = np.array([1.5, 1.5, 0.6, 4.0, 3.0, 3.0])
    if walk:
        # on foot (hand-held 360° rigs): heading unknown, GPS looser, the camera lower
        sweep = True
        q0[2] -= 0.8
        box[:2] = 5.0; box[2] = 0.8
        sig[:2] = 4.0
    if back:
        # GoPro Max rigs: the picture's centre looks backwards, the heading is noisy
        q0[3] = (q0[3] + 180) % 360
        box[3] = 15.0
    if near is None:
        q0[2] += 0.2  # (q0: ground + 2.6; Grand Lyon's car rig stands about 2.8 m)
    C0 = np.array([q0[0], q0[2], q0[1]])
    near = np.abs(ctx.X - C0).max(1) < 58
    X, A, NN = ctx.X[near], ctx.A[near], ctx.N[near]
    Xocc = ctx.Xall[np.abs(ctx.Xall - C0).max(1) < 62]
    dvec = C0 - X
    dist = np.linalg.norm(dvec, axis=1)
    use = ((dvec * NN).sum(1) / np.maximum(dist, 1e-6) > 0.3) & (dist < 55) & (dist > 4)
    if use.sum() < 2000:
        return None
    zb = zbuffer(Xocc, q0)
    vis, u, v, _ = visible(X, q0, zb, tol=1.5)
    use &= vis & (v < 0.62)  # (not under the rig)
    if use.sum() < 2000:
        return None
    idx = np.nonzero(use)[0]
    idx = idx[np.random.default_rng(seed).permutation(len(idx))[:14000]]
    Xs, As = X[idx], A[idx]
    blurred = {}

    def f(z, blur):
        if blur not in blurred:
            blurred[blur] = cv2.GaussianBlur(P.g, (0, 0), blur)
        u, v, _ = project(Xs, q0 + z)
        s = ncc(As, sample(blurred[blur], u, v))
        zz = z.copy()
        if sweep:
            zz[3] = 0  # (no prior on an unknown heading)
        elif back:
            zz[3] /= 2.5
        return s - LAM * float(((zz / sig) ** 2).sum())
    rng = np.random.default_rng(seed)
    starts = [np.zeros(6)]
    if sweep:
        # heading unknown: every 2 degrees round, keep the three best
        ys = []
        for yaw in np.arange(-180, 180, 2.0):
            z = np.zeros(6); z[3] = yaw
            ys.append((f(z, 4.0) + LAM * (yaw / sig[3]) ** 2, yaw))
        ys.sort(key=lambda c: -c[0])
        starts = []
        for s_, yaw in ys:
            if all(abs((yaw - z[3] + 180) % 360 - 180) > 8 for z in starts):
                z = np.zeros(6); z[3] = yaw; starts.append(z)
            if len(starts) == 3:
                break
    cand = []
    for z0 in starts:
        cand.append((f(z0, 4.0), z0))
        for k in range(n_rand // len(starts)):
            z = z0 + rng.uniform(-1, 1, 6) * box
            cand.append((f(z, 4.0), z))
    cand.sort(key=lambda c: -c[0])
    res = []
    picked = []
    for s0, z0 in cand:
        if any(np.abs((z0 - p) / box).max() < 0.15 for p in picked):
            continue
        picked.append(z0)
        if len(picked) > 1:
            break
    for z in picked:
        for blur in (2.5, 1.2):
            r = minimize(lambda w: -f(w, blur), z, method='Nelder-Mead', options=dict(maxiter=300, xatol=0.01, fatol=1e-5))
            z = r.x
        res.append((-r.fun, z))
    res.sort(key=lambda c: -c[0])
    s, z = res[0]
    margin = s - res[1][0] if len(res) > 1 and np.abs((res[1][1] - z) / box).max() > 0.1 else 1
    if verbose:
        print('   ', [(round(a, 3), np.round(b, 2).tolist()) for a, b in res[:3]])
    return dict(q=(q0 + z).tolist(), score=float(s), margin=float(margin), n=int(use.sum()))
