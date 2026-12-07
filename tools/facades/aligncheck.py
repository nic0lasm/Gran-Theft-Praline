"""Checks each painted front against the photomesh's own picture of it (fronts.py `base`, its orthographic
atlas unfolded): the street pictures must agree with it where they painted, with no shift along the
wall. Pictures on foot are registered by structure from motion along streets whose fronts repeat (bays,
storeys): a sequence placed a bay or two off would paint a sharp, coherent and wrong front.

python3 aligncheck.py ilot-101 [...]  -> out/<id>-check.json {"reject": [front j...], "fronts": {j: [ncc, dx, dy]}}
(walls.py leaves the rejected fronts to the game: not sharp)"""
import sys, os, json, numpy as np, cv2
from blk import Block
from register import PLAN
from conf import wpath, SLICE as SLICE_PATH
from fronts import fronts as make_fronts

OUT = wpath('out')
SLICE = json.load(open(SLICE_PATH))
CELL = 4  # texels (2.5 cm) per check cell: 10 cm
SHIFT = 25  # cells searched each way along the wall (2.5 m)
VSHIFT = int(os.environ.get("VSHIFT", 5))  # and up and down (0.5 m)
TOL = 5  # cells (50 cm) along the wall; the soft photomesh does not say the height better than its storeys
MIN_NCC = 0.2


def gray(im):
    g = cv2.cvtColor(im.astype(np.float32), cv2.COLOR_RGB2GRAY) if im.ndim == 3 else im.astype(np.float32)
    g = cv2.resize(g, (g.shape[1] // CELL, g.shape[0] // CELL), interpolation=cv2.INTER_AREA)
    return cv2.GaussianBlur(g, (0, 0), 0.8) - cv2.GaussianBlur(g, (0, 0), 4.0)


def check(a, b, m):
    """NCC of a and b over mask m for shifts of b; -> (best ncc, dx, dy, ncc at 0)."""
    h, w = a.shape
    best = (-2, 0, 0)
    at0 = -2
    for dy in range(-VSHIFT, VSHIFT + 1):
        for dx in range(-SHIFT, SHIFT + 1):
            y0, y1 = max(0, dy), min(h, h + dy)
            x0, x1 = max(0, dx), min(w, w + dx)
            if y1 - y0 < 10 or x1 - x0 < 10:
                continue
            A = a[y0:y1, x0:x1]; B = b[y0 - dy:y1 - dy, x0 - dx:x1 - dx]; M = m[y0:y1, x0:x1] & m[y0 - dy:y1 - dy, x0 - dx:x1 - dx]
            if M.sum() < 200:
                continue
            x = A[M] - A[M].mean(); y = B[M] - B[M].mean()
            c = float((x * y).sum() / (np.sqrt((x * x).sum() * (y * y).sum()) + 1e-9))
            if dx == 0 and dy == 0:
                at0 = c
            if c > best[0]:
                best = (c, dx, dy)
    return best[0], best[1], best[2], at0


def main(bid):
    meta = json.load(open(f'{OUT}/{bid}.json'))
    if not meta.get('fronts'):
        json.dump(dict(reject=[], fronts={}), open(f'{OUT}/{bid}-check.json', 'w'))
        return
    B = Block(bid)
    names = set(PLAN[bid]['buildings'])
    fr = {f['wi']: f for f in make_fronts(B, PLAN[bid], SLICE, meta['target'], [i for i, w in enumerate(SLICE['walls']) if w[0] in names])}
    out, reject = {}, []
    for f in meta['fronts']:
        base = fr.get(f['wi'])
        if base is None:
            continue
        img = cv2.imread(f['file'])[:, :, ::-1].astype(np.float32) / 255
        has = cv2.imread(f['file'][:-4] + '-m.png', cv2.IMREAD_GRAYSCALE) > 127
        known = base['ok'] & (base['base'].sum(-1) > 0)
        a, b = gray(img), gray(base['base'])
        m = cv2.resize((has & known).astype(np.uint8), (a.shape[1], a.shape[0]), interpolation=cv2.INTER_NEAREST) > 0
        m = cv2.erode(m.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        if m.sum() < 400:
            out[f['j']] = None
            continue
        c, dx, dy, c0 = check(a, b, m)
        out[f['j']] = [round(c, 3), dx * CELL * meta['target'], dy * CELL * meta['target'], round(c0, 3)]
        bad = c < MIN_NCC or abs(dx) > TOL
        if bad:
            reject.append(f['j'])
        print(bid, 'front', f['j'], f['name'], 'ncc', round(c, 3), 'at 0', round(c0, 3), 'shift', round(dx * CELL * meta['target'], 2), round(dy * CELL * meta['target'], 2), 'REJECT' if bad else 'ok', flush=True)
    json.dump(dict(reject=reject, fronts=out), open(f'{OUT}/{bid}-check.json', 'w'))


if __name__ == '__main__':
    for b in sys.argv[1:]:
        main(b)
