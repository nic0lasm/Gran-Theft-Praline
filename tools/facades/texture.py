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
from register import neighbours, PLAN, OFF
from conf import wpath, SLICE as SLICE_PATH
from poorwalls import poor_walls
from fronts import fronts as make_fronts
import rdc as RDCM

TARGET = float(os.environ.get('TEX_TARGET', 0.025))  # texel (m); 0.016 for the sharper slopes (SHARP)
SHARP = os.environ.get('SHARP') == '1'  # each texel from one picture (pick), not the blend
AGREE = float(os.environ.get('AGREE', 0.5))  # share of the weight of a texel's views that agree, over ~1 m, to trust them
SLICE = json.load(open(SLICE_PATH))
# (RDC=1: the ground floors under the sharp fronts, rdc.py, instead of the fronts and pieces)
RDC = os.environ.get('RDC') == '1'
RDC_LEAF = os.environ.get('RDC_LEAF') == '1'  # (the leaf mask on the ground floors too)
RDC_VEH_H = float(os.environ.get('RDC_VEH_H', 2.4))  # (metres over the pavement under which a vehicle hides the wall)
# (the static parts of the Grand Lyon car's pictures, made once from their median: rig.png in the scratch
# folder, 255 where the car's roof, mast and nadir stand; see README "Ground floors")
_rf = os.path.join(os.environ.get('FACADES_WORK', ''), 'rig.png')
RIG = (cv2.imread(_rf, cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255) if RDC and os.path.exists(_rf) else None
# (the pictures taken on foot: each rig's own, rig-<src>.png, rig.py SRC=<src>: the trike, the pole, the walker)
RIGS = {}


def rig_of(meta):
    src = meta.get('src') or ''
    if not RDC or not meta.get('walk') or meta.get('car') or src == 'grandlyon':
        return RIG
    if src not in RIGS:
        f = os.path.join(os.environ.get('FACADES_WORK', ''), f'rig-{src}.png')
        RIGS[src] = cv2.imread(f, cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255 if os.path.exists(f) else None
        if RIGS[src] is None:
            print('  no rig mask for', src, '(rig.py SRC=...)')
    return RIGS[src]
# (how far under the horizon a picture is used: the ground floors are seen downwards)
VMAX = float(os.environ.get('VMAX', 0.78 if RDC else 0.6))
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
    # (not the sky: the windows mirror it; not ochre stone: hue over 55°)
    leaf = (h > 55) & (h < 150) & (s_ > 0.25) & (v > 0.12)
    m = leaf.astype(np.uint8)
    m = cv2.dilate(m, np.ones((5, 5), np.uint8))
    return cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.5)


def spread(regs, texels, want=6, most=64):
    """Pictures on foot are taken every few metres down the street: the ones that see the block's
    texels squarely and near, chosen so that each texel is seen some `want` times (greedy), at most `most`."""
    X = np.concatenate([t['pos'][~np.isnan(t['pos'][..., 0])][::97] for t in texels]).astype(np.float32)
    N = np.concatenate([t['nor'][~np.isnan(t['pos'][..., 0])][::97] for t in texels]).astype(np.float32)
    good = []
    for r in regs:
        q = np.array(r['reg']['q'], np.float32)
        d = np.array([q[0], q[2], q[1]], np.float32) - X
        dist = np.linalg.norm(d, axis=1)
        cos = (d * N).sum(1) / np.maximum(dist, 1e-6)
        good.append(np.clip(cos, 0, 1) * (dist < 30) * (cos > 0.35) * np.clip(12 / np.maximum(dist, 12), 0, 1))
    good = np.array(good)
    have = np.zeros(len(X), np.float32)
    out = []
    for _ in range(min(most, len(regs))):
        gain = (np.minimum(have[None] + good, want) - np.minimum(have, want)[None]).sum(1)
        k = int(np.argmax(gain))
        if gain[k] < 0.002 * len(X):
            break
        out.append(regs[k]); have += good[k]; good[k] = 0
    return out


def relight(t, mean, n, F=8, sigma=0.6):
    """Brings each picture's samples of a texel grid to the consensus `mean` by a smooth gain map
    (cells of F texels, Gaussian over `sigma` metres), in place."""
    h, w = mean.shape[:2]
    hl, wl = (h + F - 1) // F, (w + F - 1) // F
    S = np.zeros((n, hl, wl, 3), np.float32); Cm = np.zeros((n, hl, wl, 3), np.float32)
    yl = (np.arange(h) // F)[:, None].repeat(w, 1); xl = (np.arange(w) // F)[None].repeat(h, 0)
    for j in range(t['ids'].shape[0]):
        ids = t['ids'][j]; m = (ids >= 0) & (t['wts'][j] > 0)
        if not m.any():
            continue
        k, a, b = ids[m], yl[m], xl[m]
        np.add.at(S, (k, a, b), t['cols'][j][m].astype(np.float32))
        np.add.at(Cm, (k, a, b), mean[m])
    sg = sigma / TARGET / F
    G = np.ones_like(S)
    for k in range(n):
        if not S[k].any():
            continue
        num = cv2.GaussianBlur(Cm[k], (0, 0), sg); den = cv2.GaussianBlur(S[k], (0, 0), sg)
        lum_n, lum_d = num.mean(-1, keepdims=True), den.mean(-1, keepdims=True)
        # (the brightness fully, the colour mostly: shade is bluer than sun)
        g = np.where(den > 1e-4, num / np.maximum(den, 1e-6), 1.0)
        G[k] = np.clip(np.where(lum_d > 1e-4, g, 1.0), 0.35, 3.0)
    for j in range(t['ids'].shape[0]):
        ids = t['ids'][j]; m = (ids >= 0) & (t['wts'][j] > 0)
        if m.any():
            c = t['cols'][j][m].astype(np.float32) * G[ids[m], yl[m], xl[m]]
            t['cols'][j][m] = np.clip(c, 0, 1).astype(np.float16)


def nblur(img, m, s):
    """Gaussian blur of img over the mask m only (normalised)."""
    mf = m.astype(np.float32)
    den = cv2.GaussianBlur(mf, (0, 0), s)
    num = cv2.GaussianBlur(img * mf[..., None], (0, 0), s)
    return num / np.maximum(den, 1e-6)[..., None], den


def pick(t, mean, share=None, lam=0.8, dev_ok=0.10, dev_far=0.08, feather=2.0):
    """SHARP=1: each texel from ONE picture rather than the blend of up to ten (whose small misplacements
    against one another blur every edge), the picture chosen by cells of C texels (~40 cm), the one whose
    samples weigh most among those that agree with the consensus, kept over neighbouring cells where it
    can (labels smoothed, seams feathered over a few texels). The consensus (`mean`, the weighted median)
    still rules where the chosen picture does not agree with it over some 10 cm (a passer-by, a car, a
    branch in that picture), and where no picture is chosen.
    PICK_SPLIT=s: where the views themselves are split (`share`, the weight of the samples near the median,
    under s over ~10 cm: window glass, each picture with its own reflection and the recess seen from its own
    side), the consensus is only a ghost of them all: there the chosen picture stands as it is."""
    cols, wts, ids = t['cols'], t['wts'], t['ids']
    C = max(4, int(round(0.4 / TARGET)))
    sb = 0.1 / TARGET
    h, w = mean.shape[:2]
    NT = ids.shape[0]
    split = float(os.environ.get('PICK_SPLIT', 0))
    apart = None
    if split > 0 and share is not None:
        apart = cv2.GaussianBlur(share.astype(np.float32), (0, 0), sb) < split
        if os.environ.get('TEX_DEBUG'):
            print('    split', round(float(apart.mean()), 3), flush=True)
    n = int(ids.max()) + 1
    if n <= 0:
        return mean
    hc, wc = (h + C - 1) // C, (w + C - 1) // C
    cy = np.arange(h) // C; cx = np.arange(w) // C
    cell = cy[:, None] * wc + cx[None, :]
    S = np.zeros(hc * wc * n, np.float64)
    for j in range(NT):
        m = (ids[j] >= 0) & (wts[j] > 0)
        if not m.any():
            continue
        dev = np.abs(cols[j].astype(np.float32) - mean).max(-1)
        ok = m & ((dev < dev_ok) | apart) if apart is not None else m & (dev < dev_ok)
        S += np.bincount((cell * n + ids[j])[ok], weights=wts[j][ok], minlength=len(S))
    S = S.reshape(hc, wc, n)
    top = S.max(-1)
    Sn = S / np.maximum(top, 1e-12)[..., None]
    lab = np.where(top > 0, S.argmax(-1), -1)
    eye = np.vstack([np.eye(n, dtype=np.float32), np.zeros((1, n), np.float32)])
    for _ in range(5):
        V = np.zeros_like(Sn)
        pad = np.pad(lab, 1, constant_values=-1)
        for dy, dx in ((0, 1), (2, 1), (1, 0), (1, 2)):
            V += eye[pad[dy:dy + hc, dx:dx + wc]]
        lab = np.where(top > 0, (Sn + lam * V / 4 * (Sn > 0.2)).argmax(-1), -1)
    labt = lab[cy[:, None], cx[None, :]]
    out = np.zeros((h, w, 3), np.float32); W = np.zeros((h, w), np.float32)
    mb, _ = nblur(mean, np.ones((h, w), bool), sb)
    for L in np.unique(labt[labt >= 0]):
        col = np.zeros((h, w, 3), np.float32); has = np.zeros((h, w), bool)
        for j in range(NT):
            m = (ids[j] == L) & (wts[j] > 0)
            col[m] = cols[j][m]; has |= m
        if not has.any():
            continue
        # (agreement over ~10 cm: the sharp picture's own edges against the blurred consensus do not count)
        cb, den = nblur(col, has, sb)
        bad = (np.abs(cb - mb).max(-1) > dev_far)
        if apart is not None:
            bad &= ~apart
        bad |= den < 0.3
        good = has & ~cv2.dilate(bad.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
        oh = cv2.GaussianBlur((labt == L).astype(np.float32), (0, 0), feather)
        wgt = oh * good
        out += wgt[..., None] * col; W += wgt
    a = np.clip(W / 0.6, 0, 1)[..., None]
    res = np.where(W[..., None] > 1e-4, out / np.maximum(W, 1e-4)[..., None], mean)
    t['picked'] = float((W > 0.3).mean())
    out = np.clip(res * a + mean * (1 - a), 0, 1).astype(np.float32)
    # (the pictures' colour fringes along sharp edges, red and cyan teeth: the colour is softened over a
    # texel or so, the luminance kept as it is)
    ycc = cv2.cvtColor(out, cv2.COLOR_RGB2YCrCb)
    ycc[..., 1] = cv2.GaussianBlur(ycc[..., 1], (0, 0), 1.2); ycc[..., 2] = cv2.GaussianBlur(ycc[..., 2], (0, 0), 1.2)
    return np.clip(cv2.cvtColor(ycc, cv2.COLOR_YCrCb2RGB), 0, 1)


def on_stone(texels):
    """Pictures on foot: the fronts and missed walls are painted where the pictures' own points say the
    stone stands (walkdepth.py), not at the photomesh's depth, which these streets' fronts lack."""
    from walkdepth import offsets
    from poorwalls import OFF as O
    for t in texels:
        f = t.get('front') or t.get('quad')
        if f is None:
            continue
        x0, z0, x1, z1 = f['wall']
        L = float(np.hypot(x1 - x0, z1 - z0))
        tx, tz = (x1 - x0) / L, (z1 - z0) / L
        nx, nz = float(t['nor'][0, 0, 0]), float(t['nor'][0, 0, 2])
        ox, oz = x0 + O[0], z0 + O[1]
        pos = t['pos']
        ok = ~np.isnan(pos[..., 0])
        if not ok.any():
            continue
        r = offsets(ox, oz, tx, tz, nx, nz, L, float(np.nanmin(pos[..., 1])), float(np.nanmax(pos[..., 1])))
        if r is None:
            continue
        off, share = r
        h, w = pos.shape[:2]
        us = (np.arange(w) + 0.5) * TARGET
        o = np.interp(us, (np.arange(len(off)) + 0.5) * 0.25, off)
        new = pos.copy()
        new[..., 0] = ox + tx * us[None, :] + nx * o[None, :]
        new[..., 2] = oz + tz * us[None, :] + nz * o[None, :]
        new[~ok] = np.nan
        t['pos'] = new
        print('  on stone:', f.get('name'), 'depth', np.round(np.percentile(o, [10, 50, 90]), 2).tolist(), 'seen', round(share, 2))


def main(bid, regs_min=0.3):
    B = Block(bid)
    # occluders: the texels of every block near (registration's cache)
    from regist import block_points
    Xall = []
    for b in neighbours(bid, 60):
        X_, _, _, Xa_ = block_points(b)
        Xall += [X_, Xa_]
    Xall = np.concatenate(Xall).astype(np.float64)
    if RDC and os.environ.get('RDC_GROUND', '0') == '1':
        Xall = np.concatenate([Xall, RDCM.ground_points(SLICE, neighbours(bid, 60))])
    Xall = Xall[np.argsort(Xall[:, 0])]
    # registered panoramas round the block
    regs = []
    # (pictures registered under another licence only helped place these ones: see walk/README)
    lics = set(os.environ.get('PAINT_LICENCES', 'etalab-2.0').split(','))
    for f in glob.glob(os.path.join(wpath('reg'), '*.json')):
        r = json.load(open(f))
        if r['meta'].get('lic', 'etalab-2.0') not in lics:
            continue
        # (car pictures placed by structure from motion, walk/README "car pictures": painted as car
        # pictures, at the photomesh's depth, which their wide streets' fronts have)
        if r['meta'].get('car'):
            r['meta']['walk'] = False
        # (pictures on foot: only once refine_walk.py has brought them onto the painted fronts, v 5,
        # or for the first painting it starts from, WALK_FIRST)
        walk = r['meta'].get('walk') and (r.get('v') == 5 or (os.environ.get('WALK_FIRST') and r.get('v') == 4))
        if r['reg'] and (r['meta']['prov'].startswith('grand') or walk) and r['reg']['score'] >= regs_min and r['reg']['margin'] > 0.01:
            regs.append(r)
    # the street walls rebuilt on the game's wall lines (fronts.py): the photomesh triangles they
    # replace are left out of the pieces
    names = set(PLAN[bid]['buildings'])
    fr = make_fronts(B, PLAN[bid], SLICE, TARGET, [i for i, w in enumerate(SLICE['walls']) if w[0] in names])
    # (SCAFFOLD=<front j,...>: walls under scaffolding when the photomesh was flown, bare in the street pictures:
    # the scaffolding, up to 2.5 m before them, hides nothing)
    for f in [fr[int(j)] for j in os.environ.get('SCAFFOLD', '').split(',') if j]:
        (x0, z0, x1, z1), (nx, nz) = f['wall'], f['n']
        px, pz = Xall[:, 0] - OFF[0] - x0, Xall[:, 2] - OFF[1] - z0
        L = np.hypot(x1 - x0, z1 - z0)
        u, d = (px * (x1 - x0) + pz * (z1 - z0)) / L, px * nx + pz * nz + f['back']
        gone = (d > 0.15) & (d < 2.5) & (u > -1.5) & (u < L + 1.5)
        Xall = Xall[~gone]
        print('  scaffolding before front', f['wi'], int(gone.sum()), 'points left out')
    dropped = np.zeros(len(B.I), bool)
    for f in fr:
        dropped[f['drop']] = True
    pieces = [p for p in B.piece if p['side'] and p['rect'][2] - p['rect'][0] >= 8 and p['rect'][3] - p['rect'][1] >= 8]
    if RDC:
        plan = SLICE
        wf = os.path.join(OUT, f'{bid}-walls.json')
        if os.environ.get('RDC_WALLS') == 'out' and os.path.exists(wf):
            # (the sharp walls of this bake's own fronts, walls.py, before mark.py writes them in the plan)
            sharp = set(json.load(open(wf))['walls'])
            plan = dict(SLICE, walls=[w[:6] + [0] * (6 - len(w[:6])) + ([1] if i in sharp else []) for i, w in enumerate(SLICE['walls'])])
        fr = RDCM.rdc_fronts(PLAN[bid], plan, TARGET, fr)
        pieces = []
    texels = []
    uvp = B.UV * [B.W, B.H]
    for p in pieces:
        tris = p['tris'][~dropped[p['tris']]]
        if not len(tris):
            continue
        # (the piece's rectangle cut down to what is left of it)
        u = uvp[B.I[tris].ravel()]
        x0, y0 = max(p['rect'][0], int(np.floor(u[:, 0].min()))), max(p['rect'][1], int(np.floor(u[:, 1].min())))
        x1, y1 = min(p['rect'][2], int(np.ceil(u[:, 0].max()))), min(p['rect'][3], int(np.ceil(u[:, 1].max())))
        if x1 - x0 < 8 or y1 - y0 < 8:
            continue
        p = dict(p, rect=[x0, y0, x1, y1], tris=tris)
        k = p['mpp'] / TARGET
        pos, nor = B.raster(p['tris'], x0, y0, x1 - x0, y1 - y0, k)
        texels.append(dict(p=p, k=k, pos=pos, nor=nor))
    for j, f in enumerate(fr):
        texels.append(dict(p=dict(k=2000 + j, rect=None), k=1.0, pos=f['pos'], nor=f['nor'], front=f))
    if not texels:
        print(bid, 'no street piece'); sys.exit(3)
    # the street walls the photomesh missed: flat fronts on the game's wall line (poorwalls.py)
    for j, q in enumerate([] if RDC else poor_walls(bid, PLAN[bid], SLICE, TARGET, SLICE['groundH'])):
        texels.append(dict(p=dict(k=1000 + j, rect=None), k=1.0, pos=q['pos'], nor=q['nor'], quad=q))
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
    use = [r for _, r in sorted(use, key=lambda c: -c[0])]
    # (WALK_MIX=1: blocks of narrow lanes seen on foot and of streets seen from the car, as in the
    # Vieux Lyon: the walk treatment as soon as one picture on foot sees the block)
    mix = os.environ.get('WALK_MIX') == '1' and any(r['meta'].get('walk') for r in use)
    if use and (mix or all(r['meta'].get('walk') for r in use)):
        # (SPREAD_MOST: at most that many pictures; each costs the same time to read and project)
        use = spread(use, texels, most=int(os.environ.get('SPREAD_MOST', 64)))
        on_stone(texels)
    else:
        use = use[:28]
    if not use:
        print(bid, 'no panorama sees it'); sys.exit(3)
    print(bid, len(pieces), 'pieces', sum(t['pos'].shape[0] * t['pos'].shape[1] for t in texels) / 1e6, 'Mtexels', len(use), 'panoramas', flush=True)
    # per texel: the NT best samples (colour, weight, luminance), kept as the panoramas come
    NT = int(os.environ.get('TEX_NT', 10))  # (6 is enough with SHARP and halves the memory of big blocks)
    for t in texels:
        h, w = t['pos'].shape[:2]
        t['cols'] = np.zeros((NT, h, w, 3), np.float16)
        t['wts'] = np.zeros((NT, h, w), np.float32)
        t['ids'] = np.full((NT, h, w), -1, np.int16)  # (which picture each sample is from)
        t['wall'] = np.zeros((h, w), np.float32)  # weight of every view that sees the texel
        t['wveg'] = np.zeros((h, w), np.float32)  # of those that see a tree (or sky) there
    atlas_lin = B.atlas.astype(np.float32) / 255
    gains = []
    def load(r):
        # (the picture, its trees and its z-buffer: read ahead in a thread while the one before paints)
        q = np.array(r['reg']['q'])
        full = Pano(r['meta'], full=True).full
        C0 = np.array([q[0], q[2], q[1]])
        lo, hi = np.searchsorted(Xall[:, 0], [C0[0] - 60, C0[0] + 60])
        Xw = Xall[lo:hi]
        veg = vegetation(full)
        if RDC:
            # (the ground floors: cars, vans, bicycles and people hide them too, seg.py)
            import seg
            sm = seg.get(r['meta']['id'])
            if sm is None:
                sm = seg.mask_of(full)
                cv2.imwrite(f"{seg.SEG}/{r['meta']['id']}-v{seg.SEG_V}.png", sm)
            # (no leaves: down there the green the pictures see is mostly the trees across the street
            # mirrored in the shop windows, which punched holes in every window)
            vm = cv2.GaussianBlur((sm >= 200).astype(np.float32), (0, 0), 1.5)
            veg = np.maximum(veg, vm) if RDC_LEAF else vm
            pers = cv2.GaussianBlur(((sm >= 100) & (sm < 200)).astype(np.float32), (0, 0), 1.5)
        else:
            pers = None
        return full, veg, zbuf_hi(Xw[(np.abs(Xw[:, 1] - C0[1]) < 60) & (np.abs(Xw[:, 2] - C0[2]) < 60)], q), pers
    from concurrent.futures import ThreadPoolExecutor
    pool = ThreadPoolExecutor(1)
    ahead = pool.submit(load, use[0]) if use else None
    for i, r in enumerate(use):
        t0 = time.time()
        full, veg, zb, pers = ahead.result()
        ahead = pool.submit(load, use[i + 1]) if i + 1 < len(use) else None
        q = np.array(r['reg']['q'])
        month = int(r['meta']['t'][5:7])
        season = 1.0 if month in (12, 1, 2) else 0.5 if month in (3, 11) else 0.25
        # (pictures on foot paint the stone behind the photomesh's own wall: a looser depth test)
        ZTOL = 1.0 if r['meta'].get('walk') else 0.6
        refs, smp, per = [], [], []
        C = np.array([q[0], q[2], q[1]])
        for t in texels:
            if 'X' not in t:  # (once per piece: its texels as flat arrays)
                ok = ~np.isnan(t['pos'][..., 0])
                t['ok'] = ok
                t['X'] = t['pos'][ok].astype(np.float32)
                t['N'] = t['nor'][ok].astype(np.float32)
                t['iy'], t['ix'] = np.nonzero(ok)
                p = t['p']
                if p['rect'] is not None:
                    x0, y0 = p['rect'][:2]
                    t['ax'] = np.clip((t['ix'] / t['k'] + x0).astype(int), 0, B.W - 1)
                    t['ay'] = np.clip((t['iy'] / t['k'] + y0).astype(int), 0, B.H - 1)
                else:
                    t['ax'] = None
            ok, X = t['ok'], t['X']
            n = len(X)
            col = np.zeros((n, 3), np.float32); wgt = np.zeros(n, np.float32)
            per.append((ok, col, wgt))
            if not n:
                continue
            dvec = C.astype(np.float32) - X
            dist = np.sqrt((dvec * dvec).sum(1))
            cos = (dvec * t['N']).sum(1) / np.maximum(dist, 1e-6)
            px_per_m = (full.shape[1] / (2 * np.pi)) / np.maximum(dist, 1) * np.maximum(cos, 0.2)
            # (seen squarely enough to hold some 8 cm a pixel: grazing views only smear)
            idx = np.nonzero((cos > 0.2) & (dist < 50) & (px_per_m * 0.025 >= 0.3))[0]
            if not len(idx):
                continue
            u, v, d = project(X[idx].astype(np.float64), q)
            H, W = zb.shape
            xi = np.clip((u * W).astype(int), 0, W - 1); yi = np.clip((v * H).astype(int), 0, H - 1)
            vis = (d <= zb[yi, xi] + ZTOL + 0.02 * d) & (v < VMAX)
            idx, u, v = idx[vis], u[vis], v[vis]
            rg = rig_of(r['meta'])
            if RDC and rg is not None:
                # (the survey car's own roof, mast and the black nadir, at the bottom of every picture:
                # never a sample of the wall; on foot the trike or the walker under the camera)
                keep = sample(rg, u, v) <= 0.3
                idx, u, v = idx[keep], u[keep], v[keep]
            if not len(idx):
                continue
            c_, dd, pp = cos[idx], dist[idx], px_per_m[idx]
            w0 = season * (c_ ** 2) * np.minimum(1.0, pp * TARGET) ** 2 / np.maximum(dd, 4) ** 0.5
            col[idx] = sample(full, u, v) / 255.0
            vv = np.clip(sample(veg, u, v), 0, 1)
            vfac = 1.0
            if RDC and 'front' in t:
                # (a vehicle seen over RDC_VEH_H above the pavement is a reflection in a shop window, a
                # bus behind, a van's roof: turned down like a passer-by, not dropped)
                high = (X[idx, 1] - t['front']['ground']) > RDC_VEH_H
                vfac = np.where(high & (vv > 0.4), 0.02, 1.0)
                vv = np.where(high, 0.0, vv)
            t['wall'][t['iy'][idx], t['ix'][idx]] += w0
            t['wveg'][t['iy'][idx], t['ix'][idx]] += w0 * vv
            wgt[idx] = w0 * (1 - vv) * vfac
            if RDC:
                wgt[idx[vv > 0.4]] = 0  # (a car, a van, a bicycle: none of that sample)
                # (a passer-by: the pictures without one win; a mannequin, in all of them, stays)
                wgt[idx[np.clip(sample(pers, u, v), 0, 1) > 0.4]] *= 0.02
            good = idx[wgt[idx] > 0.05 * season]
            if len(good) and t['ax'] is not None:
                refs.append(atlas_lin[t['ay'][good], t['ax'][good]]); smp.append(col[good])
            elif len(good) and 'front' in t:
                if 'bm' in t['front']:
                    good = good[t['front']['bm'][t['iy'][good], t['ix'][good]]]
                refs.append(t['front']['base'][t['iy'][good], t['ix'][good]]); smp.append(col[good])
        if refs:
            R = np.concatenate(refs); S = np.concatenate(smp)
            g = np.median(R, 0) / np.maximum(np.median(S, 0), 1e-3)
        else:
            g = np.ones(3)
        if RDC:
            # (the band shared with the front is often a dark fascia or a shadow under a cornice: brought to the
            # front's stone, the whole shop burnt out, in false colours)
            m = g.mean()
            g = np.clip(g / m, 0.8, 1.25) * np.clip(m, 0.5, 2.2)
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
            t['ids'][k[rep], yy[rep], xx[rep]] = i
        print(f'  {r["meta"]["id"][:8]} {r["meta"]["prov"][:8]} {r["meta"]["t"][:7]} gain {np.round(g, 2)} {time.time() - t0:.0f}s', flush=True)
    # one level for the block: the panoramas' own (not the photomesh's paler one)
    G = np.median(np.array(gains), 0) if gains else np.ones(3)
    print('  block gain', np.round(G, 2))
    G = np.ones(3)  # (the photomesh's colours are kept: the far model is the same picture)
    out = []
    def blend(cols, wts):
        """Weighted median by luminance, then the mean of the samples near it -> (mean, tot, tot2)."""
        tot = wts.sum(0)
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
        return mean, tot, tot2
    walk = mix or all(r['meta'].get('walk') for r in use)
    for t in texels:
        # (by bands of rows: the samples of a big piece in float would not fit in memory at once)
        h, w = t['wts'].shape[1:]
        def blended():
            mean = np.zeros((h, w, 3), np.float32); tot = np.zeros((h, w), np.float32); tot2 = np.zeros((h, w), np.float32)
            for r0 in range(0, h, 128):
                m_, a_, b_ = blend(t['cols'][:, r0:r0 + 128].astype(np.float32) / G, t['wts'][:, r0:r0 + 128])
                mean[r0:r0 + 128], tot[r0:r0 + 128], tot2[r0:r0 + 128] = m_, a_, b_
            return mean, tot, tot2
        mean, tot, tot2 = blended()
        if walk or SHARP:
            # pictures on foot are taken on different days and hours: a front lit in one is in the shade
            # in another. Each picture is brought to the consensus by a gain map over ~1 m, then blended again
            # (SHARP: so are the car pictures, whose texels then come from one picture each: no seams of light)
            relight(t, mean, len(use))
            mean, tot, tot2 = blended()
        if SHARP and t['ids'].max() >= 0:
            mean = pick(t, mean, tot2 / np.maximum(tot, 1e-9))
            print('    picked', round(t['picked'], 2), flush=True)
        # (how many pictures see the texel clear of trees: OCC_CLEAR, below)
        nclear = ((t['ids'] >= 0) & (t['wts'] > 0)).sum(0)
        t.pop('ids', None)
        t['cols'] = None
        has = tot > 1e-6
        if walk:
            # (texels a few centimetres wide left out of every view by the occluders' z-buffer, the
            # stone being painted behind the photomesh's own surface: dotted columns; taken from around)
            small = (cv2.morphologyEx(has.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)) > 0) & ~has
            if small.any():
                hf = has.astype(np.float32)
                den = np.maximum(cv2.GaussianBlur(hf, (0, 0), 1.2), 1e-6)
                mean[small] = (cv2.GaussianBlur(mean * hf[..., None], (0, 0), 1.2) / den[..., None])[small]
                ag = cv2.GaussianBlur(np.where(has, tot2 / np.maximum(tot, 1e-9), 0).astype(np.float32), (0, 0), 1.2) / den
                tot[small] = 1.0; tot2[small] = ag[small]
                has = has | small
        # hidden by trees in most views (or barely seen once they are out): filled from the
        # facade's own bays (inpaint below)
        # (where the views disagree, glass mostly, the weighted median stands)
        occ = t['wveg'] > 0.55 * np.maximum(t['wall'], 1e-9)
        # (OCC_CLEAR=n: unless n pictures at least see it clear: the car pictures placed by structure from
        # motion are many, most of them through the quais' plane trees, while a few see the front between them)
        if int(os.environ.get('OCC_CLEAR', 0)) > 0:
            occ &= nclear < int(os.environ['OCC_CLEAR'])
        occ &= has
        t['img'] = np.clip(mean, 0, 1)
        # where the views keep disagreeing over a metre or so (not a window: a front seen through
        # a misplaced geometry, ghosts), the pictures are not trusted
        agree = cv2.GaussianBlur(np.where(has, tot2 / np.maximum(tot, 1e-9), 0).astype(np.float32), (0, 0), 1.0 / TARGET)
        agree /= np.maximum(cv2.GaussianBlur(has.astype(np.float32), (0, 0), 1.0 / TARGET), 1e-3)
        t['has'] = has & ~occ & (agree >= AGREE)
        if os.environ.get('TEX_DEBUG') and has.any():
            print('    has', round(float(has.mean()), 2), 'trees', round(float(occ[has].mean()), 2), 'agree', round(float((agree[has] >= AGREE).mean()), 2), 'agree median', round(float(np.median(agree[has])), 2))
        t['cover'] = float(has[~np.isnan(t['pos'][..., 0])].mean()) if (~np.isnan(t['pos'][..., 0])).any() else 0
        print('  piece', t['p']['k'], t['img'].shape, 'cover', round(t['cover'], 2))
        out.append(t)
    # save: each piece's picture (the far atlas where no panorama sees it) and how it maps
    meta = dict(id=bid, target=TARGET, pieces=[], quads=[], fronts=[], rdc=[])
    for t in out:
        img = t['img'].astype(np.float32)
        if t.get('front', {}).get('rdc'):
            meta['rdc'].append(RDCM.save(t, img, t['has'], bid, t['p']['k'] - 2000, OUT, TARGET))
            print('  rdc', meta['rdc'][-1]['name'], meta['rdc'][-1]['size'], 'cover', round(meta['rdc'][-1]['cover'], 2), 'low', round(meta['rdc'][-1]['cover_low'], 2), flush=True)
            continue
        if 'quad' in t:
            # (no photomesh under it: the mean colour of what the pictures see, where they do not)
            q = t['quad']; good = t['has']
            # (no photomesh under it: what the pictures do not see is filled from around, at a quarter size)
            u8 = (np.clip(img, 0, 1) * 255).astype(np.uint8)
            hole = (~good).astype(np.uint8)
            if hole.any() and good.any():
                sm = cv2.resize(u8, (u8.shape[1] // 4, u8.shape[0] // 4), interpolation=cv2.INTER_AREA)
                hs = cv2.resize(hole, (sm.shape[1], sm.shape[0]), interpolation=cv2.INTER_NEAREST)
                fill = cv2.resize(cv2.inpaint(sm, hs, 6, cv2.INPAINT_TELEA), (u8.shape[1], u8.shape[0]), interpolation=cv2.INTER_CUBIC)
                has = cv2.GaussianBlur(good.astype(np.float32), (0, 0), 3.0)[..., None]
                im = (u8 * has + fill * (1 - has)).astype(np.uint8)
            else:
                im = u8
            j = t['p']['k'] - 1000
            f = f'{OUT}/{bid}-q{j}.png'
            cv2.imwrite(f, im[:, :, ::-1])
            cv2.imwrite(f'{OUT}/{bid}-q{j}-m.png', (good * 255).astype(np.uint8))
            meta['quads'].append(dict(j=j, name=q['name'], wall=q['wall'], top=q['top'], n=[float(q['nor'][0, 0, 0]), float(q['nor'][0, 0, 2])], ground=-PLAN[bid]['y'], cut=SLICE['groundH'],
                                      size=[im.shape[1], im.shape[0]], cover=float(good.mean()), file=f))
            continue
        if 'front' in t:
            base = t['front']['base']
        else:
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
        if 'front' in t:
            fr_ = t['front']; j = t['p']['k'] - 2000
            f = f'{OUT}/{bid}-f{j}.png'
            cv2.imwrite(f, im[:, :, ::-1])
            cv2.imwrite(f'{OUT}/{bid}-f{j}-m.png', (t['has'] * 255).astype(np.uint8))
            np.savez_compressed(f'{OUT}/{bid}-f{j}.npz', relief=fr_['relief'].astype(np.float16), top=fr_['top'], ok=fr_['ok'], drop=fr_['drop'])
            okm = fr_['ok']
            meta['fronts'].append(dict(j=j, wi=int(fr_['wi']), name=fr_['name'], wall=fr_['wall'], n=fr_['n'], back=fr_['back'], y_top=fr_['y_top'], y_cut=fr_['y_cut'],
                                       size=[im.shape[1], im.shape[0]], cover=float(t['has'][okm].mean()) if okm.any() else 0.0, hole=fr_['hole'], file=f))
            continue
        f = f'{OUT}/{bid}-p{t["p"]["k"]}.png'
        cv2.imwrite(f, im[:, :, ::-1])
        cv2.imwrite(f'{OUT}/{bid}-p{t["p"]["k"]}-m.png', (t['has'] * 255).astype(np.uint8))
        meta['pieces'].append(dict(k=int(t['p']['k']), rect=[int(v) for v in t['p']['rect']], scale=float(t['k']), size=[im.shape[1], im.shape[0]], cover=t['cover'], file=f))
    json.dump(meta, open(f'{OUT}/{bid}{"-rdc" if RDC else ""}.json', 'w'))


if __name__ == '__main__':
    main(sys.argv[1])
