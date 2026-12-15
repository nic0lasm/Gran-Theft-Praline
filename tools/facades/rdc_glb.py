"""The ground floors painted from the street pictures (rdc.py) as one model per block, <id>-rdc.glb: a flat
sheet a few centimetres in front of each kept wall's line in the game, from a little under its ground to
the cut, on one atlas. Uncompressed (JPEG); tools/landmarks/pack.mjs makes it KTX2 + meshopt.

python3 rdc_glb.py ilot-044 [...]   (the walls kept: out/<id>-rdc.json, `cover` >= RDC_COVER and
`cover_low` >= RDC_LOW, less those listed in out/<id>-rdc-veto.json, turned down by eye; when
out/<id>-rdc-keep.json exists, exactly the walls it lists, picked by eye on a contact sheet)"""
import sys, os, json, numpy as np, cv2
from conf import wpath
from build_glb import shelf, jpeg, write_glb, OFF

OUT = wpath('glb')
COVER = float(os.environ.get('RDC_COVER', 0.9))
LOW = float(os.environ.get('RDC_LOW', 0.86))
PROUD = 0.03  # metres in front of the game's wall line (over its stone, under its plates)


def kept(meta, bid):
    kf = wpath('out', f'{bid}-rdc-keep.json')
    if os.path.exists(kf):
        keep = set(json.load(open(kf)))
        return [r for r in meta['rdc'] if r['j'] in keep and r.get('runs')]
    veto = set()
    vf = wpath('out', f'{bid}-rdc-veto.json')
    if os.path.exists(vf):
        veto = set(json.load(open(vf)))
    return [r for r in meta['rdc'] if r['cover'] >= COVER and r['cover_low'] >= LOW and r['j'] not in veto and r.get('runs')]


def build(bid):
    meta = json.load(open(wpath('out', f'{bid}-rdc.json')))
    T = meta['target']
    rs = kept(meta, bid)
    if not rs:
        return None
    pieces = []
    for r in rs:
        im = cv2.imread(r['file'])[:, :, ::-1]
        for c0, c1 in r['runs']:
            pieces.append((r, c0, c1, im[:, c0:c1]))
    at, W, H = shelf([(p[3].shape[1], p[3].shape[0]) for p in pieces], 8192)
    atlas = np.zeros((H, W, 3), np.uint8); atlas[:] = (120, 116, 110)
    P, N, UV, I = [], [], [], []
    for (r, c0, c1, im), (x, y) in zip(pieces, at):
        h, w = im.shape[:2]
        atlas[y:y + h, x:x + w] = im
        # (gutters: the edge texels repeated, no seam of the fill colour at a distance)
        atlas[y:y + h, max(0, x - 2):x] = im[:, :1]; atlas[y:y + h, x + w:x + w + 2] = im[:, -1:]
        x0, z0, x1, z1 = r['wall']
        L = np.hypot(x1 - x0, z1 - z0); tx, tz = (x1 - x0) / L, (z1 - z0) / L
        nx, nz = r['n']
        y_top, y_bot = r['y_cut'], r['y_cut'] - h * T
        ax, az = x0 + OFF[0] + tx * c0 * T + nx * PROUD, z0 + OFF[1] + tz * c0 * T + nz * PROUD
        bx, bz = ax + tx * w * T, az + tz * w * T
        n0 = len(P)
        P += [(ax, y_top, az), (bx, y_top, bz), (bx, y_bot, bz), (ax, y_bot, az)]
        N += [(nx, 0, nz)] * 4
        UV += [(x / W, y / H), ((x + w) / W, y / H), ((x + w) / W, (y + h) / H), (x / W, (y + h) / H)]
        a_, b_, c_ = (np.array(P[n0 + k]) for k in (0, 1, 2))
        if np.dot(np.cross(b_ - a_, c_ - a_), (nx, 0, nz)) > 0:
            I += [(n0, n0 + 1, n0 + 2), (n0, n0 + 2, n0 + 3)]
        else:
            I += [(n0, n0 + 2, n0 + 1), (n0, n0 + 3, n0 + 2)]
    prim = (np.array(P), np.array(N), np.array(UV), np.array(I), jpeg(atlas, 92), 'rdc')
    os.makedirs(OUT, exist_ok=True)
    write_glb(f'{OUT}/{bid}-rdc.glb', bid, [prim])
    return [[r['name'], *r['wall']] for r in rs]


if __name__ == '__main__':
    for bid in sys.argv[1:]:
        w = build(bid)
        print(bid, 'no wall kept' if not w else f'{len(w)} walls')
