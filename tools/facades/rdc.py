"""Ground floors painted from the street pictures (RDC=1 python3 texture.py <block>).

The blocks are cut at the top of the game's ground floor (groundH over the block's ground): the photomesh
has nothing under it, and the game drew its own ground floors there (dressed stone, the shops of
OpenStreetMap, doors). The street pictures see the real ground floors best of all, a few metres away:
shopfronts, carriage doors, shutters, the stone of the piers. Each sharp street wall of the block (its
upper floors are painted, `sharp` in the plan) gets a sheet from a little under the ground to the cut,
painted by the same pass as the fronts above it, with a band over the cut (BAND) where both meet: the
pictures are brought to the colours of the front above through that band (the front itself was brought to
the photomesh's), so the two join without a step of light.

Down there parked cars, vans, bins and passers-by stand between the pictures and the wall; seen from
several places and days they move against the wall, and the weighted median of the pass drives them out
where most pictures see past them. Where the pictures disagree (AGREE) or see nothing, the texel is not
trusted; a wall goes to the game (`rdc` in the plan) only where its sheet is trusted over most of its
length and height (RDC_COVER), and over most of its lowest 1.6 m (RDC_LOW), the cars' height."""
import os, json, numpy as np, cv2
from blk import ground as street_y

OFF = (166.55, 36.35)
BAND = 0.6  # metres of the front above the cut painted with the ground floor (colour match)
UNDER = 0.4  # metres under the block's ground the sheet goes down (streets that slope)
# The poses of pictures on foot carry a lift (walk/export.py LIFT) that puts the upper floors on the photomesh's
# own; the ground does not have that offset, and the pavement came up the foot of the walls by as much.
# RDC_LIFT=<that lift>: taken back at the pavement, less and less up to the front above, which keeps it; and
# so is what the street rises or falls along the wall from the block's ground, where the game's street is.
RDC_LIFT = float(os.environ.get('RDC_LIFT', 0))
MAX_BACK = float(os.environ.get('RDC_BACK', 0.6))  # walls whose photographed front stands further behind the game's wall line are left


def rdc_fronts(block, plan, target, fr):
    """The ground-floor sheets of the sharp walls among the fronts `fr` (fronts.py): texel grids from
    BAND over the cut down to UNDER under the ground, on the photographed plane, the front's colours in
    the band (base, bm)."""
    ground = -block['y']
    y_cut = ground + plan['groundH']
    y_top = y_cut + BAND
    out = []
    for f in fr:
        w0 = plan['walls'][f['wi']]
        sharp = len(w0) > 6 and w0[6]
        if not sharp or f['back'] > MAX_BACK:
            continue
        x0, z0, x1, z1 = f['wall']
        L = float(np.hypot(x1 - x0, z1 - z0))
        tx, tz = (x1 - x0) / L, (z1 - z0) / L
        nx, nz = f['n']
        ox, oz = x0 + OFF[0], z0 + OFF[1]
        w = f['pos'].shape[1]
        h = int(np.ceil((y_top - (ground - UNDER)) / target))
        us = (np.arange(w) + 0.5) * target
        ys = y_top - (np.arange(h) + 0.5) * target
        off = -f['back']
        pos = np.empty((h, w, 3), np.float32)
        pos[..., 0] = ox + tx * us[None, :] + nx * off
        pos[..., 2] = oz + tz * us[None, :] + nz * off
        sink = np.zeros(w, np.float32)
        if RDC_LIFT:
            d = street_y(pos[0, :, 0] + nx, pos[0, :, 2] + nz) - ground
            sink = RDC_LIFT + np.clip(np.where(np.isfinite(d), d, 0), -0.8, 0.8)
        pos[..., 1] = ys[:, None] + np.clip((y_top - ys) / (y_top - ground), 0, 1)[:, None] * sink[None, :]
        # (the columns the front above stands on: its own ok mask's columns)
        col = f['ok'].any(0)
        pos[:, ~col] = np.nan
        nor = np.zeros((h, w, 3), np.float32); nor[..., 0] = nx; nor[..., 2] = nz
        # the front's own colours in the band: its rows at the same heights
        base = np.zeros((h, w, 3), np.float32); bm = np.zeros((h, w), bool)
        fy = f['y_top'] - (np.arange(f['pos'].shape[0]) + 0.5) * target
        for r in range(h):
            if ys[r] < y_cut:
                break
            k = int(np.argmin(np.abs(fy - ys[r])))
            if abs(fy[k] - ys[r]) < target:
                m = f['ok'][k] & col
                base[r, m] = f['base'][k, m]; bm[r, m] = True
        out.append(dict(wi=f['wi'], name=f['name'], wall=f['wall'], n=f['n'], back=f['back'], pos=pos, nor=nor, base=base, bm=bm,
                        ok=~np.isnan(pos[..., 0]), y_top=y_top, y_cut=y_cut, ground=ground, rdc=True))
    return out


def ground_points(plan, bids, step=0.25):
    """Points of the ground floors of the blocks `bids` (their street walls, on the photographed plane, from
    the ground to the cut), real frame (x, y, z): the occluders the photomesh lacks under the cut (a corner
    seen past from down the street)."""
    blocks = {b['id']: b for b in plan['blocks']}
    own = {}
    for bid in bids:
        for k in blocks[bid]['buildings']:
            own[k] = -float(blocks[bid]['y'])
    P = []
    for wall in plan['walls']:
        name, x0, z0, x1, z1, *rest = wall
        if name not in own:
            continue
        back = rest[0] if rest else 0
        L = float(np.hypot(x1 - x0, z1 - z0))
        if L < 0.3:
            continue
        tx, tz = (x1 - x0) / L, (z1 - z0) / L
        nx, nz = -tz, tx
        us = np.arange(0, L, step) + step / 2
        ys = own[name] + np.arange(-0.2, plan['groundH'], step)
        U, Y = np.meshgrid(us, ys)
        # (a metre inside the building: they hide what lies behind a corner, never the wall's own stone)
        X = x0 + OFF[0] + tx * U - nx * (back + 1.0)
        Z = z0 + OFF[1] + tz * U - nz * (back + 1.0)
        P.append(np.stack([X.ravel(), Y.ravel(), Z.ravel()], -1))
    return np.concatenate(P) if P else np.zeros((0, 3))


def clone_fill(u8, has, hole):
    """The holes filled by copying, span of columns by span, the texels of the same rows from the nearest
    place along the wall that saw them (left or right). Returns the picture and the holes still left."""
    out, hole = u8.copy(), hole.copy()
    H, W = hole.shape
    c = np.flatnonzero(hole.any(0))
    if not len(c):
        return out, hole
    cuts = np.flatnonzero(np.diff(c) > 6)
    spans = []
    for a, b in zip(np.r_[c[0], c[cuts + 1]], np.r_[c[cuts], c[-1]]):
        k = int(np.ceil((b + 1 - a) / 96))  # (in pieces of at most ~1.5 m, each from its own place)
        e = np.linspace(a, b + 1, k + 1).round().astype(int)
        spans += list(zip(e[:-1], e[1:]))
    for c0, c1 in spans:
        for _ in range(3):  # (a second and third donor for what the first one lacked)
            need = hole[:, c0:c1]
            nn = need.sum()
            if not nn:
                break
            w, best = c1 - c0, None
            for d in range(max(4, w // 2), min(W, 3 * w + 400), max(2, w // 6)):
                for sh in (-d, d):
                    a, b = c0 + sh, c1 + sh
                    if a < 0 or b > W:
                        continue
                    don = has[:, a:b] & ~hole[:, a:b] & need
                    sc = don.sum() / nn - 0.15 * d / W
                    if best is None or sc > best[0]:
                        best = (sc, a, don)
            if best is None or best[2].sum() < 0.05 * nn:
                break
            _, a, don = best
            out[:, c0:c1][don] = u8[:, a:a + (c1 - c0)][don]
            hole[:, c0:c1][don] = False
    return out, hole


def save(t, img, has, bid, j, out_dir, target):
    """The ground floor's picture: brought to the front's colours through the band (a gain per column,
    smoothed over ~2 m), cut at the cut; what is not trusted filled from around (and marked in the mask)."""
    f = t['front']
    bm = f['bm'] & has
    h, w = img.shape[:2]
    nb = int(np.ceil(BAND / target))
    sg = 2.0 / target
    num = (f['base'][:nb] * bm[:nb, :, None]).sum(0)
    den = (img[:nb] * bm[:nb, :, None]).sum(0)
    cnt = bm[:nb].sum(0).astype(np.float32)
    num = cv2.GaussianBlur(num[None], (0, 0), sigmaX=sg, sigmaY=0.1)[0]
    den = cv2.GaussianBlur(den[None], (0, 0), sigmaX=sg, sigmaY=0.1)[0]
    cs = cv2.GaussianBlur(cnt[None], (0, 0), sigmaX=sg, sigmaY=0.1)[0]
    gain = np.where((cs > 0.5)[:, None], np.clip(num / np.maximum(den, 1e-3), 0.6, 1.7), np.nan)
    if np.isfinite(gain).any():
        gm = np.nanmedian(gain, 0)
        gain = np.where(np.isfinite(gain), gain, gm)
    else:
        gain = np.ones((w, 3), np.float32)
    # (a sunny pavement or a pale shop front under a front seen in the shade: held under the white)
    lit = np.where(has, img.max(-1), np.nan)[nb:]
    seen = np.isfinite(lit).sum(0) > 0.2 * lit.shape[0]
    if seen.any():
        p = np.full(w, np.nan, np.float32)
        p[seen] = np.nanpercentile(lit[:, seen], 85, axis=0)
        p = np.interp(np.arange(w), np.flatnonzero(seen), p[seen]).astype(np.float32)
        p = cv2.GaussianBlur(p[None], (0, 0), sigmaX=sg / 2, sigmaY=0.1)[0]
        gain = gain * np.minimum(1.0, 0.86 / np.maximum(p * gain.max(-1), 1e-3))[:, None]
    img = np.clip(img * gain[None], 0, 1)
    # rows under the cut only
    img, has_, ok = img[nb:], has[nb:], f['ok'][nb:]
    u8 = (img * 255).astype(np.uint8)
    hole = (~has_ & ok).astype(np.uint8)
    if hole.any() and has_.any():
        # what a parked car hid: first the same rows of the wall a little along it (the plinth, the sills,
        # the bottoms of the windows run along the street), the rest smoothed from around
        # (only the wide holes: a small one, smoothed, is the better guess in the middle of a shop window)
        nc, lab, st, _ = cv2.connectedComponentsWithStats(hole, connectivity=8)
        wide = np.flatnonzero(st[:, cv2.CC_STAT_AREA] >= (0.6 / target) ** 2)
        big = np.isin(lab, wide[wide > 0])
        cl, left = clone_fill(u8, has_, big)
        left |= (hole > 0) & ~big
        sm = cv2.resize(cl, (max(1, u8.shape[1] // 4), max(1, u8.shape[0] // 4)), interpolation=cv2.INTER_AREA)
        hs = cv2.resize(left.astype(np.uint8), (sm.shape[1], sm.shape[0]), interpolation=cv2.INTER_AREA)
        hs = cv2.dilate((hs > 0).astype(np.uint8), np.ones((3, 3), np.uint8))  # (the small picture's edge texels mix in the empty ones)
        fill = cv2.resize(cv2.inpaint(sm, hs, 6, cv2.INPAINT_TELEA), (u8.shape[1], u8.shape[0]), interpolation=cv2.INTER_CUBIC)
        fill = np.where((hole > 0)[..., None] & ~left[..., None], cl, fill)
        # (the holes take the fill first, then the edges blend: no dark ring of the empty texels)
        u8 = np.where(has_[..., None], u8, fill)
        a = cv2.GaussianBlur(has_.astype(np.float32), (0, 0), 2.0)[..., None]
        u8 = (u8 * a + fill * (1 - a)).astype(np.uint8)
    file = f'{out_dir}/{bid}-r{j}.png'
    cv2.imwrite(file, u8[:, :, ::-1])
    cv2.imwrite(f'{out_dir}/{bid}-r{j}-m.png', (has_ * 255).astype(np.uint8))
    # trust: over the ground floor (ground to cut), and over its lowest 1.6 m (cars, bins, people)
    ys = f['y_cut'] - (np.arange(has_.shape[0]) + 0.5) * target
    inn = ok & (ys[:, None] >= f['ground'])[:, :] & (ys[:, None] < f['y_cut'])
    low = inn & (ys[:, None] < f['ground'] + 1.6)
    cover = float(has_[inn].mean()) if inn.any() else 0.0
    cover_low = float(has_[low].mean()) if low.any() else 0.0
    okc = ok.any(0).astype(np.int8)
    edges = np.flatnonzero(np.diff(np.concatenate([[0], okc, [0]])))
    runs = [[int(a), int(b)] for a, b in zip(edges[::2], edges[1::2]) if b - a >= 8]
    return dict(j=j, runs=runs, wi=int(f['wi']), name=f['name'], wall=f['wall'], n=f['n'], back=f['back'], y_cut=f['y_cut'], ground=f['ground'],
                under=UNDER, size=[u8.shape[1], u8.shape[0]], cover=cover, cover_low=cover_low, file=file)
