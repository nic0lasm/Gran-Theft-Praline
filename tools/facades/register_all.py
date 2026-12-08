"""Phase A: register the panoramas of every block, nearest the start first (3 workers).
Phase B (texture_all.py) follows the markers in done/."""
import os, json, sys, numpy as np
from multiprocessing import Pool
from geo import load_meta
from conf import wpath
from register import PLAN, neighbours, candidates, work

DONE = wpath('done')
os.makedirs(DONE, exist_ok=True)
START = (-110, 528)  # game frame: Bellecour's NE corner, by the start
# (BLOCKS=nord: only the blocks of one quarter, from FROM=x,z outwards)
ONLY = os.environ.get('BLOCKS')
if os.environ.get('FROM'):
    START = tuple(float(v) for v in os.environ['FROM'].split(','))


def order():
    def d(b):
        x0, z0, x1, z1 = PLAN[b]['box']
        return np.hypot(max(x0 - START[0], 0, START[0] - x1), max(z0 - START[1], 0, START[1] - z1))
    return sorted((b for b in PLAN if not ONLY or b.startswith(ONLY + '-')), key=d)


if __name__ == '__main__':
    meta = load_meta()
    blocks = order()
    if len(sys.argv) > 1:
        blocks = blocks[:int(sys.argv[1])]
    with Pool(3) as pool:
        for bid in blocks:
            if os.path.exists(f'{DONE}/{bid}'):
                continue
            nb = neighbours(bid)
            cs = candidates(meta, bid)
            print(bid, len(cs), 'panoramas', flush=True)
            list(pool.imap_unordered(work, [(p, nb) for p in cs], chunksize=2))
            open(f'{DONE}/{bid}', 'w').write(json.dumps([p['id'] for p in cs]))
