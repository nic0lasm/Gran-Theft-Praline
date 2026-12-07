"""Brings the pictures taken on foot round a block onto the fronts painted from all of them.

Their first pose (register_walk.py, by the skyline) is good to some decimetres: painted with it, the
block's fronts (texture.py with WALK_FIRST=1) are a blurred but faithful consensus. Each picture is then
registered on that consensus like the car pictures on the photomesh (grey NCC, a narrow search round its
first pose), and the fronts painted again from the refined poses, which agree to a few centimetres.

python3 refine_walk.py ilot-101 [...]  -> reg/<id>.json v 5 (the pose on the painted fronts)"""
import os, sys, json, numpy as np, cv2
from multiprocessing import Pool
from conf import wpath
from register import neighbours, PLAN
from regist import block_points, register
from pano import Pano

OUT = wpath('out')
REG = wpath('reg')
OFF = (166.55, 36.35)


class Painted:
    """Target points of the painted fronts of a block (texels every STRIDE, where the pictures agreed),
    with the occluders of the blocks round it."""
    STRIDE = 3

    def __init__(self, bid):
        meta = json.load(open(f'{OUT}/{bid}.json'))
        T = meta['target']
        X, A, N = [], [], []
        for q in meta.get('quads', []):
            im = cv2.imread(q['file'], cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255
            m = cv2.imread(q['file'][:-4] + '-m.png', cv2.IMREAD_GRAYSCALE) > 127
            x0, z0, x1, z1 = q['wall']
            L = np.hypot(x1 - x0, z1 - z0); tx, tz = (x1 - x0) / L, (z1 - z0) / L
            h, w = im.shape
            r, c = np.mgrid[0:h:self.STRIDE, 0:w:self.STRIDE]
            sel = m[r, c]
            r, c = r[sel], c[sel]
            s = (c + 0.5) * T
            X.append(np.stack([x0 + OFF[0] + tx * s, q['ground'] + q['top'] - (r + 0.5) * T, z0 + OFF[1] + tz * s], -1))
            A.append(im[r, c]); N.append(np.tile([q['n'][0], 0, q['n'][1]], (len(r), 1)))
        for f in meta.get('fronts', []):
            im = cv2.imread(f['file'], cv2.IMREAD_GRAYSCALE).astype(np.float32) / 255
            m = cv2.imread(f['file'][:-4] + '-m.png', cv2.IMREAD_GRAYSCALE) > 127
            z = np.load(f['file'][:-4] + '.npz')
            rel = z['relief'].astype(np.float32)
            x0, z0, x1, z1 = f['wall']
            L = np.hypot(x1 - x0, z1 - z0); tx, tz = (x1 - x0) / L, (z1 - z0) / L
            nx, nz = f['n']
            h, w = im.shape
            r, c = np.mgrid[0:h:self.STRIDE, 0:w:self.STRIDE]
            sel = m[r, c] & z['ok'][r, c]
            r, c = r[sel], c[sel]
            s = (c + 0.5) * T
            off = rel[r, c] - f['back']
            X.append(np.stack([x0 + OFF[0] + tx * s + nx * off, f['y_top'] - (r + 0.5) * T, z0 + OFF[1] + tz * s + nz * off], -1))
            A.append(im[r, c]); N.append(np.tile([nx, 0, nz], (len(r), 1)))
        self.X = np.concatenate(X).astype(np.float64) if X else np.zeros((0, 3))
        self.A = np.concatenate(A).astype(np.float32) if A else np.zeros(0, np.float32)
        self.N = np.concatenate(N).astype(np.float32) if N else np.zeros((0, 3), np.float32)
        occ = [block_points(b)[3] for b in neighbours(bid, 60)]
        self.Xall = np.concatenate(occ + [self.X[::4]]).astype(np.float64)


_ctx = {}


def work(args):
    rid, bid = args
    f = f'{REG}/{rid}.json'
    o = json.load(open(f))
    if not o.get('reg') or not o['meta'].get('walk'):
        return None
    if bid not in _ctx:
        _ctx.clear(); _ctx[bid] = Painted(bid)
    ctx = _ctx[bid]
    q_sky = o.get('sky_q') or o['reg']['q']
    try:
        P = Pano(o['meta'])
        r = register(P, ctx, near=q_sky)
    except Exception as e:
        print('fail', rid[:8], e, flush=True)
        r = None
    if r is None:
        return None
    o2 = dict(meta=o['meta'], reg=r, v=5, sky_q=q_sky, block=bid)
    json.dump(o2, open(f, 'w'))
    print(rid[:8], bid, 'ncc', round(r['score'], 3), 'moved', np.round(np.array(r['q']) - q_sky, 2).tolist(), flush=True)
    return r['score']


if __name__ == '__main__':
    jobs = []
    for bid in sys.argv[1:]:
        ids = json.load(open(os.path.join(wpath('done_walk'), bid)))
        jobs += [(i, bid) for i in ids]
    jobs.sort(key=lambda j: j[1])
    with Pool(int(os.environ.get('WALK_WORKERS', 2))) as pool:
        sc = [s for s in pool.imap(work, jobs, chunksize=4) if s is not None]
    print(len(sc), 'refined, median NCC', round(float(np.median(sc)), 3) if sc else None)
