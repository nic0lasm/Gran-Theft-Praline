"""Street fronts of a block rebuilt on its plan walls: a sheet on the game's wall line, from the top of the
ground floor to the eaves, with only the photomesh's broad relief (bays, set-backs over a metre or so).

The photomesh blocks are heightfields of orthographic views simplified to a few thousand triangles: seen
from the pavement their fronts fold round the windows (zigzags), and where the aircraft did not see the
wall they are torn (holes onto the sky, shreds of storeys). A front drawn on its wall line instead keeps
the street pictures (texture.py paints its texels) straight, has no hole, and where no picture sees it,
shows the photomesh's own picture of it (its orthographic atlas, unfolded).

fronts(B, block, plan) -> [dict(wi, name, wall, n, pos, nor, base, ok, top, drop)]: texel grids at TARGET
(real frame, row 0 at the top), the photomesh's colour under each texel (base, 0..1), the texels of the
front (ok: below its eaves), the eaves per column (top, metres) and the photomesh triangles it replaces
(drop, indices into B.I)."""
import numpy as np, cv2

OFF = (166.55, 36.35)
SLAB = (-2.5, 2.0)  # what lies on a wall: from 2.5 m behind its photographed plane to 2 m in front
FACE = 0.8  # the wall face: within that of its plane (a mansard leans back further, a balcony stands out less)
COARSE = 0.5  # cell of the broad relief (m)
RELIEF = (-0.4, 0.6)  # broad relief kept, from the plane (m)


def _slope():
    """The game's relief (web/src/world/relief.js): its height over the level ground at a point of the game
    frame, and what real heights lose where it rises fully (the blocks on the slopes are drawn at their
    real height less that, unbent)."""
    import base64, json, os
    R = json.load(open(os.path.join(os.path.dirname(__file__), '..', '..', 'web', 'src', 'world', 'relief.json')))
    H = np.frombuffer(base64.b64decode(R['cm']), '<u2').astype(np.float32).reshape(R['nz'], R['nx']) / 100

    def at(x, z):
        gx, gz = (np.asarray(x, np.float64) - R['x0']) / R['step'], (np.asarray(z, np.float64) - R['z0']) / R['step']
        i, j = np.floor(gx).astype(int), np.floor(gz).astype(int)
        inside = (i >= 0) & (j >= 0) & (i < R['nx'] - 1) & (j < R['nz'] - 1)
        i, j = np.clip(i, 0, R['nx'] - 2), np.clip(j, 0, R['nz'] - 2)
        fx, fz = gx - i, gz - j
        a = H[j, i] + (H[j, i + 1] - H[j, i]) * fx
        b = H[j + 1, i] + (H[j + 1, i + 1] - H[j + 1, i]) * fx
        return np.where(inside, a + (b - a) * fz, 0.0)
    return at, R['y0'] + R['w'] / 2


SLOPE = None


def raster(T3, vals, w, h, T, y_top):
    """Rasterises triangles given in wall coordinates T3 (n, 3, [u, y, d]) on a texel grid (row 0 at y_top),
    keeping the front-most (largest d). vals (n, 3, k): per-vertex values interpolated. -> (d, vals, tri)"""
    D = np.full((h, w), -np.inf, np.float32)
    V = np.zeros((h, w, vals.shape[2]), np.float32)
    TRI = np.full((h, w), -1, np.int32)
    px = T3[:, :, 0] / T - 0.5
    py = (y_top - T3[:, :, 1]) / T - 0.5
    for t in range(len(T3)):
        a, b, c = np.stack([px[t], py[t]], -1)
        x0, x1 = max(int(np.floor(min(a[0], b[0], c[0]))), 0), min(int(np.ceil(max(a[0], b[0], c[0]))), w - 1)
        y0, y1 = max(int(np.floor(min(a[1], b[1], c[1]))), 0), min(int(np.ceil(max(a[1], b[1], c[1]))), h - 1)
        if x1 < x0 or y1 < y0:
            continue
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-9:
            continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        l1 = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / den
        l2 = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / den
        l3 = 1 - l1 - l2
        m = (l1 >= -0.01) & (l2 >= -0.01) & (l3 >= -0.01)
        if not m.any():
            continue
        L1, L2, L3 = l1[m], l2[m], l3[m]
        d = L1 * T3[t, 0, 2] + L2 * T3[t, 1, 2] + L3 * T3[t, 2, 2]
        yy, xx = Y[m], X[m]
        win = d > D[yy, xx]
        yy, xx, d = yy[win], xx[win], d[win]
        D[yy, xx] = d
        V[yy, xx] = (L1[win, None] * vals[t, 0] + L2[win, None] * vals[t, 1] + L3[win, None] * vals[t, 2])
        TRI[yy, xx] = t
    return D, V, TRI


def bilinear(img, x, y):
    """img (H, W, C) sampled at pixel coordinates x, y (centres at integers)."""
    H, W = img.shape[:2]
    x = np.clip(x, 0, W - 1.001); y = np.clip(y, 0, H - 1.001)
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - x0)[:, None], (y - y0)[:, None]
    i = img.astype(np.float32)
    return (i[y0, x0] * (1 - fx) * (1 - fy) + i[y0, x0 + 1] * fx * (1 - fy) + i[y0 + 1, x0] * (1 - fx) * fy + i[y0 + 1, x0 + 1] * fx * fy)


def fill(a, m, sigma):
    """Fills a (h, w) where m is False by normalised convolution, widening until every cell is reached."""
    a = np.where(m, a, 0).astype(np.float32)
    w = m.astype(np.float32)
    out = a.copy()
    left = ~m
    s = sigma
    while left.any() and s < 4 * max(a.shape):
        num = cv2.GaussianBlur(a, (0, 0), s); den = cv2.GaussianBlur(w, (0, 0), s)
        ok = left & (den > 1e-3)
        out[ok] = num[ok] / den[ok]
        left &= ~ok
        s *= 2
    out[left] = 0
    return out


def eaves(ox, oz, tx, tz, nx, nz, L, name):
    """Gutter heights (real y) of the surveyed buildings behind a wall, sampled along it: (u, y) or None."""
    from poorwalls import buildings, inside
    Bs = buildings()
    own = Bs.get(name[2:]) if name.startswith('S_') else None
    us, ys = [], []
    for u in np.linspace(0.08, 0.92, 7) * L:
        p = np.array([ox + tx * u - nx * 1.0 - OFF[0], oz + tz * u - nz * 1.0 - OFF[1]])  # game frame, 1 m in
        hit = None
        if own is not None and inside(p, own['r']):
            hit = own
        else:
            for b in Bs.values():
                x0, z0, x1, z1 = b['box']
                if x0 <= p[0] <= x1 and z0 <= p[1] <= z1 and inside(p, b['r']):
                    hit = b
                    break
        if hit is not None and hit.get('y1') is not None:
            us.append(u); ys.append(hit['y1'])
    return (np.array(us), np.array(ys)) if us else None


def fronts(B, block, plan, target, walls_of_block, atlas=None):
    cut = plan['groundH']
    ground = -block['y']  # real height of the game's level ground of the block
    y_cut = ground + cut
    atlas = B.atlas if atlas is None else atlas
    global SLOPE
    if SLOPE is None:
        SLOPE = _slope()
    bx = block['box']
    steep = float(SLOPE[0]((bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2)) > 0.5  # (as web/src/world/sliceBlocks.js)
    P = B.P
    U, Vv = B.UV[:, 0] * B.W, B.UV[:, 1] * B.H
    out = []
    for wi in walls_of_block:
        name, x0, z0, x1, z1, *rest = plan['walls'][wi]
        back = rest[0] if rest else 0
        L = float(np.hypot(x1 - x0, z1 - z0))
        if L < 2.0:
            continue
        tx, tz = (x1 - x0) / L, (z1 - z0) / L
        nx, nz = -tz, tx  # outward (as the game and walls.py take it)
        ox, oz = x0 + OFF[0], z0 + OFF[1]
        u = (P[:, 0] - ox) * tx + (P[:, 2] - oz) * tz
        d = (P[:, 0] - ox) * nx + (P[:, 2] - oz) * nz + back  # from the photographed plane, outwards
        y = P[:, 1]
        I = B.I
        uc, dc, yc = u[I].mean(1), d[I].mean(1), y[I].mean(1)
        al = B.fn[:, 0] * nx + B.fn[:, 2] * nz
        slab = (uc > 0) & (uc < L) & (dc > SLAB[0]) & (dc < SLAB[1]) & (y[I].max(1) > y_cut - 0.3)
        face = slab & (al > 0.2)
        if face.sum() < 4:
            continue
        sel = np.nonzero(face)[0]
        T3 = np.stack([u[I[sel]], y[I[sel]], d[I[sel]]], -1)
        y_top = float(min(y[I[sel]].max(), y_cut + 60)) + 0.5
        w, h = int(np.ceil(L / target)), int(np.ceil((y_top - y_cut) / target))
        if h < 40:
            continue
        # On the slopes the game's ground floor climbs with the street while the block is cut level:
        # the front starts at the top of the game's ground floor in front of each column (a little
        # under it), down into the gap the cut left or up out of the game's floor.
        ybot = None
        if steep:
            ug = (np.arange(w) + 0.5) * target
            ybot = SLOPE[0](x0 + tx * ug, z0 + tz * ug) + SLOPE[1] + cut - 0.3
            h = int(np.ceil((y_top - min(y_cut, float(ybot.min()))) / target))
        vals = np.stack([U[I[sel]], Vv[I[sel]], np.repeat(np.abs(B.fn[sel, 1])[:, None], 3, 1)], -1)
        D, VAL, TRI = raster(T3, vals, w, h, target, y_top)
        cov = np.isfinite(D)
        wallface = cov & (np.abs(D) < FACE) & (VAL[..., 2] < 0.35)
        # the eaves, per column of 25 cm: the highest wall face, steadied over some 2 m
        k = max(1, int(round(0.25 / target)))
        nc = int(np.ceil(w / k))
        rows = np.arange(h)[:, None]
        topr = np.full(nc, h, np.float32)
        for c in range(nc):
            col = wallface[:, c * k:(c + 1) * k].any(1)
            if col.any():
                topr[c] = np.argmax(col)
        good = topr < h
        if good.mean() < 0.3:
            continue
        topr = np.where(good, topr, np.median(topr[good]))
        topr = cv2.medianBlur(topr.astype(np.float32).reshape(1, -1), 5).ravel() if nc >= 5 else topr
        top_m = y_top - topr * target  # eaves height per 25 cm column (real y)
        # (a mansard stands within reach of the wall plane too: no higher than the gutters of the
        # Métropole's roof survey, where it knows the building behind the wall)
        eav = eaves(ox, oz, tx, tz, nx, nz, L, name)
        if eav is not None:
            uc_ = (np.arange(nc) + 0.5) * k * target
            top_m = np.minimum(top_m, np.interp(uc_, eav[0], eav[1]) + 0.3)
        top_m = np.maximum(top_m, y_cut + 2.0)
        colt = np.repeat(top_m, k)[:w]
        ok = (y_top - (rows + 0.5) * target) <= colt[None, :] + 0.25
        if ybot is not None:
            ok &= (y_top - (rows + 0.5) * target) >= ybot[None, :]
        # broad relief: median depth of the wall face per COARSE cell, filled, clamped, smoothed
        kc = max(1, int(round(COARSE / target)))
        hc, wc = int(np.ceil(h / kc)), int(np.ceil(w / kc))
        Dp = np.full((hc * kc, wc * kc), np.nan, np.float32)
        Dp[:h, :w] = np.where(wallface, D, np.nan)
        blocks = Dp.reshape(hc, kc, wc, kc).transpose(0, 2, 1, 3).reshape(hc, wc, -1)
        cnt = np.isfinite(blocks).sum(-1)
        with np.errstate(all='ignore'):
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter('ignore')
                med = np.nanmedian(blocks, -1)
        mm = np.isfinite(med) & (cnt > kc * kc * 0.2)
        rel = fill(np.nan_to_num(med), mm, 2.0)
        rel = np.clip(rel, *RELIEF)
        rel = cv2.GaussianBlur(rel, (0, 0), 1.5)
        relf = cv2.resize(rel, (wc * kc, hc * kc), interpolation=cv2.INTER_LINEAR)[:h, :w]
        # texel positions (real frame) and the photomesh's colour under them
        us = (np.arange(w) + 0.5) * target
        ys = y_top - (np.arange(h) + 0.5) * target
        # (the texels are painted where the photomesh says the stone is, window recesses and all: the
        # views then agree, and the sheet shows the front as a straight, sharp picture)
        sure = cov & (np.abs(D) < 1.2)
        off = np.where(sure, np.where(np.isfinite(D), D, 0), relf) - back
        pos = np.empty((h, w, 3), np.float32)
        pos[..., 0] = ox + tx * us[None, :] + nx * off
        pos[..., 2] = oz + tz * us[None, :] + nz * off
        pos[..., 1] = ys[:, None]
        pos[~ok] = np.nan
        nor = np.zeros((h, w, 3), np.float32); nor[..., 0] = nx; nor[..., 2] = nz
        base = np.zeros((h, w, 3), np.float32)
        hb = cov & ok
        if hb.any():
            xs = np.clip(VAL[..., 0][hb], 0, B.W - 1.001); ys_ = np.clip(VAL[..., 1][hb], 0, B.H - 1.001)
            base[hb] = bilinear(atlas, xs - 0.5, ys_ - 0.5) / 255
        # where the photomesh has a hole: filled from around (quarter size)
        if (ok & ~hb).any():
            u8 = (base * 255).astype(np.uint8)
            sm = cv2.resize(u8, (max(1, w // 4), max(1, h // 4)), interpolation=cv2.INTER_AREA)
            hole = cv2.resize((~hb).astype(np.uint8), (sm.shape[1], sm.shape[0]), interpolation=cv2.INTER_NEAREST)
            fl = cv2.resize(cv2.inpaint(sm, hole, 6, cv2.INPAINT_TELEA), (w, h), interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255
            base = np.where(hb[..., None], base, fl)
        # the photomesh triangles the front replaces: on the wall (any slant), under its eaves
        tu = np.clip((u[I] / target / k).astype(int), 0, nc - 1)
        under = (y[I] <= top_m[tu] + 0.3).all(1)
        drop = np.nonzero(slab & under & ((al > 0.2) | (np.abs(B.fn[:, 1]) > 0.5)))[0]
        out.append(dict(wi=wi, name=name, wall=[float(x0), float(z0), float(x1), float(z1)], n=[float(nx), float(nz)], back=float(back),
                        pos=pos, nor=nor, base=base, ok=ok, top=top_m, y_top=y_top, y_cut=y_cut, relief=relf, drop=drop,
                        hole=float(1 - (hb.sum() / max(1, ok.sum())))))
    return out


def mesh(f, target, step=0.5):
    """The front's sheet: a grid every `step` metres (its broad relief), cut along its eaves; neighbouring
    strips share their edge's vertices (no crack). -> P (n, 3) real frame, UV (n, 2) in texels of the
    front's picture, I (m, 3), front faces outward."""
    h, w = f['ok'].shape
    k = max(1, int(round(step / target)))
    cols = sorted(set(list(range(0, w, k)) + [w]))
    x0, z0, x1, z1 = f['wall']
    L = np.hypot(x1 - x0, z1 - z0)
    tx, tz = (x1 - x0) / L, (z1 - z0) / L
    nx, nz = f['n']
    ox, oz = x0 + OFF[0], z0 + OFF[1]
    ktop = max(1, int(round(0.25 / target)))
    top = f['top']
    relief = f['relief']
    nrow = int(np.ceil(h / k)) + 1
    # (the bottom of each column: its last texel in, the front following the street on the slopes)
    okc = f['ok'].any(0)
    bot = np.where(okc, h - np.argmax(f['ok'][::-1], 0), h)
    P, UV = [], []
    for c in cols:
        # the edge's eaves: the lower of the two columns of 25 cm it parts
        ta = top[min(len(top) - 1, max(0, c - 1) // ktop)]; tb = top[min(len(top) - 1, min(c, w - 1) // ktop)]
        r0 = max(0.0, (f['y_top'] - (min(ta, tb) + 0.25)) / target)
        r1 = float(max(bot[max(0, c - 1)], bot[min(c, w - 1)]))
        for r in np.linspace(r0, r1, nrow):
            ri = int(np.clip(round(r), 0, h - 1)); cc = int(np.clip(c, 0, w - 1))
            off = relief[ri, cc] - f['back']
            uu = c * target
            P.append((ox + tx * uu + nx * off, f['y_top'] - r * target, oz + tz * uu + nz * off))
            UV.append((c, r))
    I = []
    for ci in range(len(cols) - 1):
        a0, b0 = ci * nrow, (ci + 1) * nrow
        for j in range(nrow - 1):
            I += [(a0 + j, b0 + j, a0 + j + 1), (a0 + j + 1, b0 + j, b0 + j + 1)]
    P, UV, I = np.array(P, np.float64), np.array(UV, np.float64), np.array(I, np.int64)
    if len(I):
        A, Bv, C = P[I[:, 0]], P[I[:, 1]], P[I[:, 2]]
        fn = np.cross(Bv - A, C - A)
        flip = (fn[:, 0] * nx + fn[:, 2] * nz) < 0
        I[flip] = I[flip][:, [0, 2, 1]]
    return P, UV, I
