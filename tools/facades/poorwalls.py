"""The street walls of a block the photomesh missed (left to the game by the bake: narrow streets,
trees, glass): flat fronts on the game's wall line, painted from the street pictures like the rest.

poor_walls(bid, plan, slice) -> [dict(name, wall=(x0, z0, x1, z1) game frame, pos, nor)] (texel grids
at TARGET, real frame, row 0 at the eaves)"""
import os, json, numpy as np

OFF = (166.55, 36.35)
_B = None


def buildings():
    global _B
    if _B is None:
        from conf import DATA
        bs = json.load(open(os.path.join(DATA, 'batiments.json')))
        for b in bs:
            r = np.array(b['ring'], np.float64) - OFF  # game frame
            b['r'] = r
            b['box'] = (r[:, 0].min(), r[:, 1].min(), r[:, 0].max(), r[:, 1].max())
        _B = {b['id']: b for b in bs}
    return _B


def inside(p, r):
    x, z = p
    xs, zs = r[:, 0], r[:, 1]
    xs2, zs2 = np.roll(xs, -1), np.roll(zs, -1)
    c = ((zs > z) != (zs2 > z)) & (x < (xs2 - xs) * (z - zs) / (zs2 - zs + 1e-12) + xs)
    return c.sum() % 2 == 1


def poor_walls(bid, block, slice_plan, target, cut):
    B = buildings()
    known = {(w[0], round(w[1], 2), round(w[2], 2), round(w[3], 2), round(w[4], 2)) for w in slice_plan['walls']}
    ground = -block['y']  # real frame height of the game's level ground here
    out = []
    for name in block['buildings']:
        b = B.get(name[2:] if name.startswith('S_') else name)
        if b is None:
            continue
        r = b['r']
        if np.allclose(r[0], r[-1]):
            r = r[:-1]
        area = 0.5 * np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1])
        top = b['y1']
        if top - cut < 2.5:
            continue
        for i in range(len(r)):
            (x0, z0), (x1, z1) = r[i], r[(i + 1) % len(r)]
            L = np.hypot(x1 - x0, z1 - z0)
            if L < 3:
                continue
            key = (name, round(x0, 2), round(z0, 2), round(x1, 2), round(z1, 2))
            key2 = (name, round(x1, 2), round(z1, 2), round(x0, 2), round(z0, 2))
            if key in known or key2 in known:
                continue
            tx, tz = (x1 - x0) / L, (z1 - z0) / L
            # outward normal: (tz, -tx) for a counter-clockwise ring in (x, z), else the other way
            nx, nz = (tz, -tx) if area > 0 else (-tz, tx)
            mid = np.array([(x0 + x1) / 2 + 0.8 * nx, (z0 + z1) / 2 + 0.8 * nz])
            if inside(mid, r):
                nx, nz = -nx, -nz
                mid = np.array([(x0 + x1) / 2 + 0.8 * nx, (z0 + z1) / 2 + 0.8 * nz])
            # against another building (party wall): not a street front
            shared = False
            for o in B.values():
                bx0, bz0, bx1, bz1 = o['box']
                if o is b or mid[0] < bx0 or mid[0] > bx1 or mid[1] < bz0 or mid[1] > bz1:
                    continue
                if inside(mid, o['r']):
                    shared = True
                    break
            if shared:
                continue
            # a courtyard's (12 m out of it, still within the block's box): no street picture sees it
            far_ = np.array([(x0 + x1) / 2 + 12 * nx, (z0 + z1) / 2 + 12 * nz])
            bx0, bz0, bx1, bz1 = block['box']
            if bx0 < far_[0] < bx1 and bz0 < far_[1] < bz1:
                continue
            w, h = int(L / target), int((top - cut) / target)
            s = (np.arange(w) + 0.5) * target
            yy = top - (np.arange(h) + 0.5) * target
            X = (x0 + OFF[0]) + tx * s
            Z = (z0 + OFF[1]) + tz * s
            pos = np.zeros((h, w, 3), np.float32)
            pos[..., 0] = X[None]; pos[..., 2] = Z[None]; pos[..., 1] = (yy + ground)[:, None]
            nor = np.zeros((h, w, 3), np.float32); nor[..., 0] = nx; nor[..., 2] = nz
            out.append(dict(name=name, wall=[float(x0), float(z0), float(x1), float(z1)], pos=pos, nor=nor, top=float(top)))
    return out
