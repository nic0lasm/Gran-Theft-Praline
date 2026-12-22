"""Which of a block's photographed street walls (plan walls of sliceBaked.json) the street pictures
make sharp, and so which triangles of the block go to its sharp model: the game keeps its own
upper floors near the camera on the other walls, whose photomesh is shown from afar only.

python3 walls.py ilot-145 [...]  -> out/<id>-walls.json: {"walls": plan wall indices, "tris": per triangle 0/1}"""
import sys, os, json, numpy as np, cv2
from blk import Block
from register import PLAN, OFF
from conf import wpath, DATA, SLICE as SLICE_PATH
from fronts import _slope
slope_at, lift = _slope()

OUT = wpath('out')
SLICE = json.load(open(SLICE_PATH))
WALL_COVER = 0.75  # share of a wall's photographed front the pictures must cover
QUAD_COVER = 0.65  # share of a missed wall's flat front (texture.py quads), the rest filled from around
WALL_FILL = 0.8  # share of the wall's rectangle its photomesh fills, seen square on (holes, shards)
FRONT_COVER = 0.55  # share of a rebuilt front (fronts.py) the pictures must cover
TREE_SHADE = 0.3  # share of the wall's length behind street trees (bare in winter pictures: branches)
GAP = 0.6  # how far (m) the level cut of a block on the slopes may stand over the game's ground floor (walls without a front)
TREES = None


def trees():
    """Street trees of the Métropole's inventory over 5 m: game x, z, crown radius."""
    global TREES
    if TREES is None:
        ARBRES = os.path.join(DATA, 'arbres.json')
        TREES = np.array([(t['x'] - OFF[0], t['z'] - OFF[1], max(2.5, t.get('couronne') or 0) / 2 + 1.5)
                          for t in json.load(open(ARBRES)) if (t.get('hauteur') or 0) > 5], float).reshape(-1, 3)
    return TREES


def filled(B, sel, x0, z0, x1, z1, L, cell=0.25):
    """Share of the wall's rectangle (its length, from the cut to 90 % of its height) its photomesh
    triangles fill, seen square on: holes and torn floors lower it."""
    T = B.P[B.I[sel]]  # (n, 3, 3) real frame
    u = (T[:, :, 0] - OFF[0] - x0) * (x1 - x0) / L + (T[:, :, 2] - OFF[1] - z0) * (z1 - z0) / L
    y = T[:, :, 1]
    y0, y1 = np.percentile(y, 2), np.percentile(y, 90)
    if y1 - y0 < 1:
        return 0.0
    W, H = max(1, int(L / cell)), max(1, int((y1 - y0) / cell))
    m = np.zeros((H, W), np.uint8)
    pts = np.stack([u / cell, (y - y0) / cell], -1).round().astype(np.int32)
    cv2.fillPoly(m, list(pts), 1)
    return float(m.mean())


def shaded(x0, z0, x1, z1, nx, nz, L):
    """Share of the wall's length that street trees standing in front of it hide."""
    T = trees()
    u = (T[:, 0] - x0) * (x1 - x0) / L + (T[:, 1] - z0) * (z1 - z0) / L
    d = (T[:, 0] - x0) * nx + (T[:, 1] - z0) * nz
    sel = (d > 0.5) & (d < 14) & (u > -T[:, 2]) & (u < L + T[:, 2])
    cov = np.zeros(max(1, int(L * 4)), bool)
    for uu, r in zip(u[sel], T[sel, 2]):
        cov[max(0, int((uu - r) * 4)):max(0, int((uu + r) * 4))] = True
    return cov.mean()


def main(bid):
    B = Block(bid)
    meta_f = f'{OUT}/{bid}.json'
    meta = json.load(open(meta_f)) if os.path.exists(meta_f) else {}
    pieces = {p['k']: p for p in meta.get('pieces', [])}
    fronts = meta.get('fronts', [])
    # fronts whose painting disagrees with the photomesh's own picture (aligncheck.py), if checked
    cf = f'{OUT}/{bid}-check.json'
    rejected = set(json.load(open(cf))['reject']) if os.path.exists(cf) else set()
    # fronts behind street trees whose painting was looked over and is clear of them (`accept`): pictures
    # taken on foot under the crowns, or in winter, see the wall that TREE_SHADE would leave to the game
    accepted = set(json.load(open(cf)).get('accept', [])) if os.path.exists(cf) else set()
    # the photomesh triangles some front (fronts.py) stands for: not painted as pieces
    replaced = np.zeros(len(B.I), bool)
    drops = {}
    for f in fronts:
        drops[f['j']] = np.load(f['file'][:-4] + '.npz')['drop']
        replaced[drops[f['j']]] = True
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
    has &= ~replaced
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
    # On the slopes the block is cut level and the game's ground floor climbs with the street: a wall
    # painted on the photomesh (no front of its own, fronts.py) whose cut stands over the game's floor
    # would show the sky under it up close; it stays the game's there.
    bx = PLAN[bid]['box']
    steep = float(slope_at((bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2)) > 0.5

    def gap(x0, z0, x1, z1):
        if not steep:
            return 0.0
        t = np.linspace(0, 1, 8)
        return float((-PLAN[bid]['y'] - lift - slope_at(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)).max())
    sharp_walls, sharp_fronts = [], []
    front_of = {f['wi']: f for f in fronts}
    for wi, (name, x0, z0, x1, z1, *rest) in walls:
        if wi in front_of:
            # rebuilt on its wall line: sharp where the pictures cover most of it, trees aside
            f = front_of[wi]
            L = np.hypot(x1 - x0, z1 - z0)
            shade = shaded(x0, z0, x1, z1, -(z1 - z0) / L, (x1 - x0) / L, L)
            if os.environ.get('WALLS_DEBUG'):
                print('  front', wi, name, 'cover', round(f['cover'], 2), 'trees', round(shade, 2), 'holes', round(f.get('hole', 0), 2))
            if f['cover'] >= FRONT_COVER and (shade <= TREE_SHADE or f['j'] in accepted) and f['j'] not in rejected:
                sharp_walls.append(wi); sharp_fronts.append(f['j'])
            continue
        sel = best == wi
        tot = B.area[sel].sum()
        if tot < 0.5 * np.hypot(x1 - x0, z1 - z0):
            continue
        if os.environ.get('WALLS_DEBUG'):
            print('  wall', wi, name, round(float(tot)), 'm2 cover', round(float(B.area[sel & has].sum() / tot), 2))
        L = np.hypot(x1 - x0, z1 - z0)
        nx, nz = -(z1 - z0) / L, (x1 - x0) / L
        fill = filled(B, sel, x0, z0, x1, z1, L)
        shade = shaded(x0, z0, x1, z1, nx, nz, L)
        cover = B.area[sel & has].sum() / tot
        if os.environ.get('WALLS_DEBUG'):
            print('     fill', round(fill, 2), 'trees', round(shade, 2))
        if cover >= WALL_COVER and fill >= WALL_FILL and shade <= TREE_SHADE and gap(x0, z0, x1, z1) <= GAP:
            sharp_walls.append(wi)
    drop = np.zeros(len(B.I), bool)
    for j in sharp_fronts:
        drop[drops[j]] = True
    tri = np.where(best >= 0, np.isin(best, sharp_walls), False) & ~replaced
    # the rest of a sharp wall's relief (balcony returns, oblique bits) goes with it, or it would
    # fade to the game up close and leave a hole in the wall (wherever its piece has a picture)
    keep = np.zeros(len(B.I), bool)
    pictured = np.isin(B.tri_piece, [k for k in pieces if os.path.exists(f'{OUT}/{bid}-p{k}-m.png')])
    for wi in sharp_walls:
        if wi in front_of:
            continue  # (its front has its own sheet; what stands above its eaves is kept below)
        name, x0, z0, x1, z1, *rest = SLICE['walls'][wi]
        back = rest[0] if rest else 0
        L = np.hypot(x1 - x0, z1 - z0)
        tx, tz = (x1 - x0) / L, (z1 - z0) / L
        u = (cx - x0) * tx + (cz - z0) * tz
        d = (cx - x0) * -tz + (cz - z0) * tx
        tri |= side & pictured & (best < 0) & (u > -0.3) & (u < L + 0.3) & (d < 2.0) & (d > -back - 2.5)
        # set-back attic storeys above it: the game hides its own upper floors there, so the
        # photomesh stays (far texture) instead of fading out near the camera
        keep |= side & (u > -0.3) & (u < L + 0.3) & (d < 2.0) & (d > -back - 9.0)
    # street triangles on no plan wall: sharp where a picture covers them
    tri |= (best < 0) & side & has
    quads = [q['j'] for q in (json.load(open(meta_f)).get('quads', []) if os.path.exists(meta_f) else []) if q['cover'] >= QUAD_COVER]
    # (missed walls looked over and turned down: painted from grazing views, the street on them)
    quads = [j for j in quads if j not in set(json.load(open(cf)).get('reject_quads', []) if os.path.exists(cf) else [])]
    quads = [q['j'] for q in meta.get('quads', []) if q['j'] in quads and gap(*q['wall']) <= GAP]
    # above a sharp front (mansards, dormers, set-back storeys): the photomesh stays near the camera
    for wi in sharp_walls:
        if wi not in front_of:
            continue
        name, x0, z0, x1, z1, *rest = SLICE['walls'][wi]
        back = rest[0] if rest else 0
        L = np.hypot(x1 - x0, z1 - z0)
        tx, tz = (x1 - x0) / L, (z1 - z0) / L
        u = (cx - x0) * tx + (cz - z0) * tz
        d = (cx - x0) * -tz + (cz - z0) * tx
        keep |= side & (u > -0.3) & (u < L + 0.3) & (d < 2.0) & (d > -back - 9.0)
    tri &= ~drop
    keep &= ~tri & ~drop
    json.dump(dict(walls=sharp_walls, fronts=sharp_fronts, drop=np.nonzero(drop)[0].tolist(), tris=tri.astype(int).tolist(), keep=np.nonzero(keep)[0].tolist(), quads=quads), open(f'{OUT}/{bid}-walls.json', 'w'))
    print(bid, len(sharp_walls), 'of', len(walls), 'walls sharp (', len(sharp_fronts), 'fronts of', len(fronts), '),', len(quads), 'missed walls painted,', round(float(B.area[tri | drop].sum() / max(1e-9, B.area[side].sum())), 2), 'of the street front')


if __name__ == '__main__':
    for b in sys.argv[1:]:
        main(b)
