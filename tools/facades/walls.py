"""Which of a block's photographed street walls (plan walls of sliceBaked.json) the street pictures
make sharp, and so which triangles of the block go to its sharp model: the game keeps its own
upper floors near the camera on the other walls, whose photomesh is shown from afar only.

python3 walls.py ilot-145 [...]  -> out/<id>-walls.json: {"walls": plan wall indices, "tris": per triangle 0/1}"""
import sys, os, json, numpy as np, cv2
from blk import Block
from register import PLAN, OFF
from conf import wpath, SLICE as SLICE_PATH

OUT = wpath('out')
SLICE = json.load(open(SLICE_PATH))
WALL_COVER = 0.75  # share of a wall's photographed front the pictures must cover
QUAD_COVER = 0.65  # share of a missed wall's flat front (texture.py quads), the rest filled from around


def main(bid):
    B = Block(bid)
    meta_f = f'{OUT}/{bid}.json'
    pieces = {p['k']: p for p in json.load(open(meta_f))['pieces']} if os.path.exists(meta_f) else {}
    names = set(PLAN[bid]['buildings'])
    side = np.isin(B.tri_piece, [p['k'] for p in B.piece if p['side']]) & (np.abs(B.fn[:, 1]) < 0.5)
    A, Bv, C = B.P[B.I[:, 0]], B.P[B.I[:, 1]], B.P[B.I[:, 2]]
    cen = (A + Bv + C) / 3
    cx, cz = cen[:, 0] - OFF[0], cen[:, 2] - OFF[1]  # game frame
    # does a street picture cover the triangle (its centre texel)
    uvc = (B.UV[B.I[:, 0]] + B.UV[B.I[:, 1]] + B.UV[B.I[:, 2]]) / 3 * [B.W, B.H]
    has = np.zeros(len(B.I), bool)
    for k, p in pieces.items():
        mf = f'{OUT}/{bid}-p{k}-m.png'
        if not os.path.exists(mf):
            continue
        m = cv2.imread(mf, cv2.IMREAD_GRAYSCALE) > 127
        sel = np.nonzero(B.tri_piece == k)[0]
        x0, y0 = p['rect'][:2]
        xi = np.clip(((uvc[sel, 0] - x0) * p['scale']).astype(int), 0, m.shape[1] - 1)
        yi = np.clip(((uvc[sel, 1] - y0) * p['scale']).astype(int), 0, m.shape[0] - 1)
        has[sel] = m[yi, xi]
    # each street triangle to the plan wall it lies on (nearest in front of the wall line)
    walls = [(wi, w) for wi, w in enumerate(SLICE['walls']) if w[0] in names]
    best = np.full(len(B.I), -1); bestd = np.full(len(B.I), np.inf)
    for wi, (name, x0, z0, x1, z1, *rest) in walls:
        back = rest[0] if rest else 0
        L = np.hypot(x1 - x0, z1 - z0)
        if L < 0.3:
            continue
        tx, tz = (x1 - x0) / L, (z1 - z0) / L
        nx, nz = -tz, tx  # outward
        u = (cx - x0) * tx + (cz - z0) * tz
        d = (cx - x0) * nx + (cz - z0) * nz
        al = B.fn[:, 0] * nx + B.fn[:, 2] * nz
        ok = side & (u > -0.3) & (u < L + 0.3) & (d < 1.5) & (d > -back - 2.0) & (al > 0.6)
        dd = np.abs(d + back)
        upd = ok & (dd < bestd)
        best[upd] = wi; bestd[upd] = dd[upd]
    sharp_walls = []
    for wi, (name, x0, z0, x1, z1, *rest) in walls:
        sel = best == wi
        tot = B.area[sel].sum()
        if tot < 0.5 * np.hypot(x1 - x0, z1 - z0):
            continue
        if os.environ.get('WALLS_DEBUG'):
            print('  wall', wi, name, round(float(tot)), 'm2 cover', round(float(B.area[sel & has].sum() / tot), 2))
        if B.area[sel & has].sum() >= WALL_COVER * tot:
            sharp_walls.append(wi)
    tri = np.where(best >= 0, np.isin(best, sharp_walls), False)
    # street triangles on no plan wall: sharp where a picture covers them
    tri |= (best < 0) & side & has
    quads = [q['j'] for q in (json.load(open(meta_f)).get('quads', []) if os.path.exists(meta_f) else []) if q['cover'] >= QUAD_COVER]
    json.dump(dict(walls=sharp_walls, tris=tri.astype(int).tolist(), quads=quads), open(f'{OUT}/{bid}-walls.json', 'w'))
    print(bid, len(sharp_walls), 'of', len(walls), 'walls sharp,', len(quads), 'missed walls painted,', round(float(B.area[tri].sum() / max(1e-9, B.area[side].sum())), 2), 'of the street front')


if __name__ == '__main__':
    for b in sys.argv[1:]:
        main(b)
