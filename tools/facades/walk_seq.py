"""Skyline poses of the pictures on foot, sequence by sequence (after register_walk.py has fetched them).

Down a straight street the skyline fixes a picture across the street, hardly along it, and the GPS of a
hand-held rig wanders by metres. The error of a sequence's GPS changes slowly, though, and the street's
cross streets and changes of height fix it: each picture's skyline cost over offsets of its GPS position
(heading near the published azimuth or its reverse: these rigs look either way) is summed with its
neighbours' along the sequence (within WIN m), the common offset taken, then each picture's own pose
refined round it.

python3 walk_seq.py [ilot ...]  -> reg/<id>.json v 4 (the pose by the skyline), ready for refine_walk.py"""
import os, sys, json, numpy as np
from multiprocessing import Pool
from scipy.optimize import minimize
from conf import wpath, SLICE
from skyline import sky_profile, predicted, heights, cost, NCOL, CELL
from blk import ground
from pano import Pano

REG = wpath('reg')
CACHE = wpath('sky')
R, STEP = 10.0, 1.0  # offsets searched round the GPS position (m)
YAW_TOL = 30  # degrees round the azimuth or its reverse
WIN = 35.0


def cost_map(rid):
    f = f'{CACHE}/{rid}.npz'
    if os.path.exists(f):
        z = np.load(f)
        return z['C'], z['Y'], z['obs']
    o = json.load(open(f'{REG}/{rid}.json'))
    p = o['meta']
    P = Pano(p)
    obs = sky_profile(P.small_u8)
    H = heights()
    offs = np.arange(-R, R + 0.01, STEP)
    C = np.full((len(offs), len(offs)), 9.0, np.float32); Y = np.zeros_like(C)
    m = np.isfinite(obs)
    g = float(ground(p['x'], p['z']))
    az = p['az'] or 0
    shifts = [s for s in range(NCOL) if min(abs((s * 360 / NCOL - az + 180) % 360 - 180), abs((s * 360 / NCOL - az) % 360 - 180)) <= YAW_TOL]
    if m.mean() > 0.12:
        for i, dx in enumerate(offs):
            for j, dz in enumerate(offs):
                q = np.array([p['x'] + dx, p['z'] + dz, g + 2.0, 0, 0, 0])
                Hr, x0, z0 = H
                if Hr[int((q[1] - z0) / CELL), int((q[0] - x0) / CELL)] > 0:
                    continue
                pr = predicted(q, H)
                best = (9.0, 0)
                for s in shifts:
                    e = float(np.mean(np.minimum(np.abs(np.roll(pr, -s)[m] - obs[m]), 0.25)))
                    if e < best[0]:
                        best = (e, s * 360 / NCOL)
                C[i, j], Y[i, j] = best
    np.savez(f, C=C, Y=Y, obs=obs)
    return C, Y, obs


def refine(args):
    rid, dx, dz, yaw = args
    o = json.load(open(f'{REG}/{rid}.json'))
    p = o['meta']
    obs = np.load(f'{CACHE}/{rid}.npz')['obs']
    H = heights()
    g = float(ground(p['x'], p['z']))
    q0 = np.array([p['x'] + dx, p['z'] + dz, g + 2.0, yaw, 0, 0])
    # (round the sequence's offset: the picture's own small move, its height and heading)
    def f(w):
        q = q0 + np.array([w[0], w[1], w[2], w[3], 0, 0])
        return cost(q, obs, H) + 0.002 * (w[0] ** 2 + w[1] ** 2) + 0.01 * w[2] ** 2
    r = minimize(f, np.zeros(4), method='Nelder-Mead', options=dict(maxiter=300, xatol=0.01, fatol=1e-6))
    q = q0 + np.array([r.x[0], r.x[1], r.x[2], r.x[3], 0, 0])
    c = cost(q, obs, H)
    o['reg'] = dict(q=q.tolist(), score=float(max(0.0, 1 - c * 5)), margin=1.0, sky=float(c), n=int(np.isfinite(obs).sum()))
    o['v'] = 4
    o.pop('sky_q', None)
    json.dump(o, open(f'{REG}/{rid}.json', 'w'))
    return rid, c


if __name__ == '__main__':
    blocks = sys.argv[1:] or sorted(os.listdir(wpath('done_walk')))
    ids = sorted({i for b in blocks for i in json.load(open(os.path.join(wpath('done_walk'), b)))})
    ids = [i for i in ids if os.path.exists(f'{REG}/{i}.json')]
    with Pool(int(os.environ.get('WALK_WORKERS', 2))) as pool:
        maps = dict(zip(ids, pool.map(cost_map, ids, chunksize=2)))
    metas = {i: json.load(open(f'{REG}/{i}.json'))['meta'] for i in ids}
    offs = np.arange(-R, R + 0.01, STEP)
    jobs = []
    for i in ids:
        p = metas[i]
        C = np.zeros_like(maps[i][0]); n = 0
        for k in ids:
            pk = metas[k]
            if pk['coll'] != p['coll'] or np.hypot(pk['x'] - p['x'], pk['z'] - p['z']) > WIN:
                continue
            Ck = maps[k][0]
            if (Ck < 9).sum() < 10:
                continue
            C += np.minimum(Ck, 0.25) * (2.0 if k == i else 1.0); n += 1
        if n == 0 or (maps[i][0] < 9).sum() < 10:
            continue
        C = np.where(maps[i][0] < 9, C, np.inf)  # (not inside a building for this picture)
        a, b = np.unravel_index(np.argmin(C + 0.0005 * n * (offs[:, None] ** 2 + offs[None] ** 2)), C.shape)
        jobs.append((i, float(offs[a]), float(offs[b]), float(maps[i][1][a, b])))
    with Pool(int(os.environ.get('WALK_WORKERS', 2))) as pool:
        res = pool.map(refine, jobs)
    cs = np.array([c for _, c in res])
    print(len(res), 'pictures placed by the skyline, cost median', round(float(np.median(cs)), 4), 'under 0.06:', int((cs < 0.06).sum()))
