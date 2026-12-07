"""Register the street panoramas round a block.  python3 register.py ilot-145 [more ids]"""
import sys, os, json, numpy as np, time
from multiprocessing import Pool
from blk import Block
from geo import load_meta
from conf import wpath, SLICE

PLAN = {b['id']: b for b in json.load(open(SLICE))['blocks']}
OFF = (166.55, 36.35)
REG = wpath('reg')
os.makedirs(REG, exist_ok=True)
PROV = {'grand-lyon', 'grand lyon'}


def real_box(bid, m=0):
    x0, z0, x1, z1 = PLAN[bid]['box']
    return x0 + OFF[0] - m, z0 + OFF[1] - m, x1 + OFF[0] + m, z1 + OFF[1] + m


def neighbours(bid, r=70):
    x0, z0, x1, z1 = real_box(bid, r)
    out = []
    for k in PLAN:
        a, b, c, d = real_box(k)
        if c > x0 and a < x1 and d > z0 and b < z1:
            out.append(k)
    return out


WINTER = (12, 1, 2)


def candidates(meta, bid, reach=25):
    x0, z0, x1, z1 = real_box(bid, reach)
    ps = [p for p in meta if p['prov'] in PROV and p['lic'] == 'etalab-2.0' and x0 < p['x'] < x1 and z0 < p['z'] < z1]
    # thin each sequence: a picture every 6 m in winter (bare trees), every 14 m otherwise
    ps.sort(key=lambda p: (p['coll'], p['rank'] or 0))
    out, last = [], {}
    for p in ps:
        spacing = 6.0 if int(p['t'][5:7]) in WINTER else 14.0
        l = last.get(p['coll'])
        if l is None or np.hypot(p['x'] - l[0], p['z'] - l[1]) >= spacing:
            out.append(p); last[p['coll']] = (p['x'], p['z'])
    # at most 18: the nearest to the block's fronts, winter first
    x0, z0, x1, z1 = real_box(bid)
    def rank(p):
        d = np.hypot(max(x0 - p['x'], 0, p['x'] - x1), max(z0 - p['z'], 0, p['z'] - z1))
        return d - (8 if int(p['t'][5:7]) in WINTER else 0)
    return sorted(out, key=rank)[:18]


_ctx = {}


def work(args):
    p, nb = args
    from regist import Ctx, register
    from pano import Pano
    f = f'{REG}/{p["id"]}.json'
    if os.path.exists(f):
        o = json.load(open(f))
        if o['reg'] and (p['prov'].startswith('grand') or o.get('v') == 3):
            return o
    key = tuple(nb)
    if key not in _ctx:
        _ctx.clear()
        _ctx[key] = Ctx(nb)
    t = time.time()
    try:
        P = Pano(p)
        r = register(P, _ctx[key], back=not p['prov'].startswith('grand'))
    except Exception as e:
        r = None
        print('fail', p['id'], e, flush=True)
    out = dict(meta=p, reg=r, v=3)
    json.dump(out, open(f, 'w'))
    print(p['id'][:8], p['prov'], p['t'][:7], 'score', r and round(r['score'], 3), 'margin', r and round(r['margin'], 3), f'{time.time() - t:.0f}s', flush=True)
    return out


if __name__ == '__main__':
    meta = load_meta()
    jobs = []
    for bid in sys.argv[1:]:
        nb = neighbours(bid)
        cs = candidates(meta, bid)
        print(bid, len(nb), 'neighbours', len(cs), 'panoramas', flush=True)
        jobs += [(p, nb) for p in cs]
    with Pool(int(os.environ.get('REG_WORKERS', 4))) as pool:
        for _ in pool.imap_unordered(work, jobs, chunksize=4):
            pass
