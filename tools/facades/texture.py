"""High-resolution street texture of a block's photographed street fronts, from registered panoramas.

python3 texture.py ilot-145  -> out/ilot-145-near.png (+ .json: the new uv rects)

For every side piece of the block's atlas a texel grid at TARGET metres; each texel's world point is
projected into every registered panorama that sees it (z-buffer of the blocks round it); the samples
are brought to the photomesh's colours (gain per panorama), the trees and passers-by voted out
(samples far from the weighted median dropped) and blended by how squarely and closely each
panorama sees the texel."""
import sys, os, json, glob, numpy as np, cv2, time
from blk import Block
from pano import Pano, project, sample, rot
from register import neighbours
from conf import wpath

TARGET = 0.025
OUT = wpath('out')
os.makedirs(OUT, exist_ok=True)


def zbuf_hi(Xall, q, W=4096, H=2048):
    u, v, d = project(Xall, q)
    x = np.clip((u * W).astype(int), 0, W - 1); y = np.clip((v * H).astype(int), 0, H - 1)
    zb = np.full(H * W, np.inf, np.float32)
    np.minimum.at(zb, y * W + x, d.astype(np.float32))
    zb = zb.reshape(H, W)
    return cv2.erode(zb, np.ones((5, 5), np.uint8))


def bays(img, occ, good):
    """Fills the occluded texels from the same place one, two or three bays aside (the period of
    the facade, from the autocorrelation of its columns), nearest first; the rest by OpenCV inpaint."""
    h, w = occ.shape
    if not occ.any() or good.sum() < 1000:
        return img
    g = img.mean(-1)
    prof = np.where(good, np.abs(np.gradient(g, axis=1)), 0).sum(0) / np.maximum(good.sum(0), 1)
    prof = prof - prof.mean()
    ac = np.correlate(prof, prof, 'full')[w - 1:]
    lo, hi = int(2.4 / TARGET), min(w // 2, int(6.5 / TARGET))  # bays 2.4-6.5 m
    if hi <= lo:
        return img
    P = lo + int(np.argmax(ac[lo:hi]))
    out = img.copy(); left = occ.copy()
    for k in (1, -1, 2, -2, 3, -3, 4, -4):
        s = k * P
        src = np.zeros_like(good); srci = np.zeros_like(img)
        if s > 0:
            src[:, :-s] = good[:, s:]; srci[:, :-s] = img[:, s:]
        else:
            src[:, -s:] = good[:, :s]; srci[:, -s:] = img[:, :s]
        take = left & src
        out[take] = srci[take]
        left &= ~take
    if left.any():
        u8 = (out * 255).astype(np.uint8)
        out = cv2.inpaint(u8, left.astype(np.uint8), 5, cv2.INPAINT_TELEA).astype(np.float32) / 255
    # soften the seams of the filled patches
    m = cv2.GaussianBlur(occ.astype(np.float32), (0, 0), 1.5)[..., None]
    return np.clip(out * m + img * (1 - m) * 0 + out * (1 - m), 0, 1)


def vegetation(rgb):
    """Leaves (yellow-green) and sky (blue, bright) in a panorama: 0..1, dilated."""
    small = cv2.resize(rgb, (2048, 1024), interpolation=cv2.INTER_AREA)
    hsv = cv2.cvtColor(small, cv2.COLOR_RGB2HSV_FULL).astype(np.float32)
    h, s_, v = hsv[..., 0] * 360 / 255, hsv[..., 1] / 255, hsv[..., 2] / 255
    leaf = (h > 45) & (h < 150) & (s_ > 0.22) & (v > 0.12)
    sky = (h > 190) & (h < 250) & (s_ > 0.18) & (v > 0.45)
    m = (leaf | sky).astype(np.uint8)
    m = cv2.dilate(m, np.ones((5, 5), np.uint8))
    return cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.5)


def main(bid, regs_min=0.3):
    B = Block(bid)
    nb = [Block(b) for b in neighbours(bid, 60)]
    # occluders: dense points of every block near (scale 1.5)
    Xall = []
    for b in nb:
        for p in b.piece:
            x0, y0, x1, y1 = p['rect']
            if x1 - x0 < 4 or y1 - y0 < 4:
                continue
            pos, _ = b.raster(p['tris'], x0, y0, x1 - x0, y1 - y0, 1.5)
            Xall.append(pos[~np.isnan(pos[..., 0])])
    Xall = np.concatenate(Xall).astype(np.float64)
    # registered panoramas round the block
    regs = []
    for f in glob.glob(os.path.join(wpath('reg'), '*.json')):
        r = json.load(open(f))
        if r['reg'] and r['meta']['prov'].startswith('grand') and r['reg']['score'] >= regs_min and r['reg']['margin'] > 0.01:
            regs.append(r)
    pieces = [p for p in B.piece if p['side'] and p['rect'][2] - p['rect'][0] >= 8 and p['rect'][3] - p['rect'][1] >= 8]
    if not pieces:
        print(bid, 'no street piece'); sys.exit(3)
    texels = []
    for p in pieces:
        k = p['mpp'] / TARGET
        x0, y0, x1, y1 = p['rect']
        pos, nor = B.raster(p['tris'], x0, y0, x1 - x0, y1 - y0, k)
        texels.append(dict(p=p, k=k, pos=pos, nor=nor))
    # keep the panoramas that see some of it
    allpos = np.concatenate([t['pos'][~np.isnan(t['pos'][..., 0])][::50] for t in texels])
    use = []
    for r in regs:
        q = np.array(r['reg']['q'])
        if abs(q[0] - allpos[:, 0].mean()) > 200 or abs(q[1] - allpos[:, 2].mean()) > 200:
            continue
        d = np.linalg.norm(allpos - [q[0], q[2], q[1]], axis=1)
        f = (d < 40).mean()
        if f > 0.05:
            use.append((f * (2.0 if int(r['meta']['t'][5:7]) in (12, 1, 2) else 1.0), r))
    use = [r for _, r in sorted(use, key=lambda c: -c[0])[:28]]
    if not use:
        print(bid, 'no panorama sees it'); sys.exit(3)
    print(bid, len(pieces), 'pieces', sum(t['pos'].shape[0] * t['pos'].shape[1] for t in texels) / 1e6, 'Mtexels', len(use), 'panoramas', flush=True)
    # per texel: the NT best samples (colour, weight, luminance), kept as the panoramas come
    NT = 10
    for t in texels:
        h, w = t['pos'].shape[:2]
        t['cols'] = np.zeros((NT, h, w, 3), np.float32)
        t['wts'] = np.zeros((NT, h, w), np.float32)
        t['wall'] = np.zeros((h, w), np.float32)  # weight of every view that sees the texel
        t['wveg'] = np.zeros((h, w), np.float32)  # of those that see a tree (or sky) there
    atlas_lin = B.atlas.astype(np.float32) / 255
    gains = []
    for i, r in enumerate(use):
        t0 = time.time()
        P = Pano(r['meta'], full=True)
        q = np.array(r['reg']['q'])
        full = P.full
        veg = vegetation(P.full)
        month = int(r['meta']['t'][5:7])
        season = 1.0 if month in (12, 1, 2) else 0.5 if month in (3, 11) else 0.25
        C0 = np.array([q[0], q[2], q[1]])
        zb = zbuf_hi(Xall[np.abs(Xall - C0).max(1) < 60], q)
        refs, smp, per = [], [], []
        C = np.array([q[0], q[2], q[1]])
        for t in texels:
            pos, nor = t['pos'], t['nor']
            ok = ~np.isnan(pos[..., 0])
            X = pos[ok].astype(np.float64)
            if not len(X) or np.abs(X - C).max(1).min() > 52:
                per.append((ok, np.zeros((len(X), 3), np.float32), np.zeros(len(X), np.float32)))
                continue
            dvec = C - X
            dist = np.linalg.norm(dvec, axis=1)
            cos = (dvec * nor[ok]).sum(1) / np.maximum(dist, 1e-6)
            u, v, d = project(X, q)
            H, W = zb.shape
            xi = np.clip((u * W).astype(int), 0, W - 1); yi = np.clip((v * H).astype(int), 0, H - 1)
            px_per_m = (full.shape[1] / (2 * np.pi)) / np.maximum(dist, 1) * np.maximum(cos, 0.2)
            # (seen squarely enough to hold some 8 cm a pixel: grazing views only smear)
            vis = (d <= zb[yi, xi] + 0.6 + 0.02 * d) & (cos > 0.2) & (dist < 50) & (v < 0.6) & (px_per_m * TARGET >= 0.3)
            wgt = np.where(vis, season * (cos ** 2) * np.minimum(1.0, px_per_m * TARGET) ** 2 / np.maximum(dist, 4) ** 0.5, 0)
            col = np.zeros((len(X), 3), np.float32)
            if vis.any():
                col[vis] = sample(full, u[vis], v[vis]) / 255.0
                vv = np.clip(sample(veg, u[vis], v[vis]), 0, 1)
                w0 = wgt[vis].copy()
                wa = np.zeros(ok.shape, np.float32); wa[ok] = wgt; t['wall'] += wa
                wgt[vis] *= 1 - vv
                wv = np.zeros(ok.shape, np.float32); wv[np.nonzero(ok)[0][vis], np.nonzero(ok)[1][vis]] = w0 * vv; t['wveg'] += wv
            p = t['p']; x0, y0 = p['rect'][:2]
            ax = np.clip((np.nonzero(ok)[1] / t['k'] + x0).astype(int), 0, B.W - 1)
            ay = np.clip((np.nonzero(ok)[0] / t['k'] + y0).astype(int), 0, B.H - 1)
            good = vis & (wgt > 0.05 * season)
            if good.any():
                refs.append(atlas_lin[ay[good], ax[good]]); smp.append(col[good])
            per.append((ok, col, wgt))
        if refs:
            R = np.concatenate(refs); S = np.concatenate(smp)
            g = np.median(R, 0) / np.maximum(np.median(S, 0), 1e-3)
        else:
            g = np.ones(3)
        gains.append(g)
        for t, (ok, col, wgt) in zip(texels, per):
            # insert where better than the worst kept sample
            pos_ = wgt > 0
            if not pos_.any():
                continue
            yy, xx = np.nonzero(ok)
            yy, xx, wv_, cv_ = yy[pos_], xx[pos_], wgt[pos_], col[pos_] * g
            cur = t['wts'][:, yy, xx]
            k = np.argmin(cur, 0)
            rep = wv_ > cur[k, np.arange(len(k))]
            t['wts'][k[rep], yy[rep], xx[rep]] = wv_[rep]
            t['cols'][k[rep], yy[rep], xx[rep]] = cv_[rep]
        print(f'  {r["meta"]["id"][:8]} {r["meta"]["prov"][:8]} {r["meta"]["t"][:7]} gain {np.round(g, 2)} {time.time() - t0:.0f}s', flush=True)
    # one level for the block: the panoramas' own (not the photomesh's paler one)
    G = np.median(np.array(gains), 0) if gains else np.ones(3)
    print('  block gain', np.round(G, 2))
    G = np.ones(3)  # (the photomesh's colours are kept: the far model is the same picture)
    out = []
    for t in texels:
        cols, wts = t['cols'] / G, t['wts']
        tot = wts.sum(0)
        has = tot > 1e-6
        # weighted median by luminance, then the mean of the samples near it
        lum = cols.mean(-1)
        order = np.argsort(lum, 0)
        ws = np.take_along_axis(wts, order, 0)
        cs = np.cumsum(ws, 0) / np.maximum(tot, 1e-9)
        mi = np.argmax(cs >= 0.5, 0)
        med = np.take_along_axis(cols, np.take_along_axis(order, mi[None], 0)[..., None], 0)[0]
        dev = np.linalg.norm(cols - med[None], axis=-1)
        w2 = wts * (dev < 0.07)
        tot2 = w2.sum(0)
        mean = np.where((tot2 > 1e-6)[..., None], (cols * w2[..., None]).sum(0) / np.maximum(tot2, 1e-6)[..., None], med)
        # hidden by trees in most views (or barely seen once they are out): filled from the
        # facade's own bays (inpaint below)
        occ = (t['wveg'] > 0.55 * np.maximum(t['wall'], 1e-9)) | (tot2 < 0.15 * np.maximum(t['wall'], 1e-9))
        occ &= has
        t['img'] = np.clip(mean, 0, 1)
        t['has'] = has & ~occ
        t['cover'] = float(has[~np.isnan(t['pos'][..., 0])].mean()) if (~np.isnan(t['pos'][..., 0])).any() else 0
        print('  piece', t['p']['k'], t['img'].shape, 'cover', round(t['cover'], 2))
        out.append(t)
    # save: each piece's picture (the far atlas where no panorama sees it) and how it maps
    meta = dict(id=bid, target=TARGET, pieces=[])
    for t in out:
        img = t['img'].astype(np.float32)
        x0, y0, x1, y1 = t['p']['rect']
        base = cv2.resize(B.atlas[y0:y1, x0:x1], (img.shape[1], img.shape[0]), interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255
        good = t['has'].astype(np.float32)
        # the street pictures brought to the photomesh's tone, smoothly (a gain over ~1 m)
        sg = 1.0 / TARGET
        num = cv2.GaussianBlur(base * good[..., None], (0, 0), sg); den = cv2.GaussianBlur(img * good[..., None], (0, 0), sg)
        gain = np.clip(num / np.maximum(den, 1e-3), 0.6, 1.7)
        wsum = cv2.GaussianBlur(good, (0, 0), sg)[..., None]
        gain = np.where(wsum > 0.05, gain, 1.0)
        img = np.clip(img * gain, 0, 1)
        has = cv2.GaussianBlur(good, (0, 0), 3.0)[..., None]
        im = ((img * has + base * (1 - has)) * 255).astype(np.uint8)
        f = f'{OUT}/{bid}-p{t["p"]["k"]}.png'
        cv2.imwrite(f, im[:, :, ::-1])
        cv2.imwrite(f'{OUT}/{bid}-p{t["p"]["k"]}-m.png', (t['has'] * 255).astype(np.uint8))
        meta['pieces'].append(dict(k=int(t['p']['k']), rect=[int(v) for v in t['p']['rect']], scale=float(t['k']), size=[im.shape[1], im.shape[0]], cover=t['cover'], file=f))
    json.dump(meta, open(f'{OUT}/{bid}.json', 'w'))


if __name__ == '__main__':
    main(sys.argv[1])
