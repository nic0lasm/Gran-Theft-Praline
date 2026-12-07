#!/usr/bin/env python3
"""The setts of Vieux Lyon's lanes for the web game (web/src/world/vieuxPaving.json).

Rue Saint-Jean, rue du Bœuf, rue Juiverie, place du Change and the other
lanes of Vieux Lyon are paved with granite setts, not slabs (as the 360°
pictures taken there on foot show). The cells to pave so: Vieux Lyon's own
land (web_zone.vieux_mask) where the road survey's ground map (sol.png)
gives pedestrian street space (code 7).

  python3 tools/city/web_paving.py [--zone <presqu-ile export>]

Output: the zone's grid (game frame, 1 m cells, row 0 at z0) cut to the
box of those cells, each row as runs: [[start, length], ...]."""
import argparse, json, os
import numpy as np
from PIL import Image
from web_zone import DX, DZ, ZONE, ZONE_DIR, vieux_mask

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'web', 'src', 'world', 'vieuxPaving.json')
PEDESTRIAN = 7


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--zone', default=ZONE_DIR)
    ap.add_argument('--out', default=OUT)
    a = ap.parse_args()
    meta = json.load(open(os.path.join(a.zone, 'sol.json'), encoding='utf-8'))
    sol = np.array(Image.open(os.path.join(a.zone, 'sol.png')))
    x0, x1, z0, z1 = ZONE
    c0, r0 = int(x0 - DX - meta['x0']), int(z0 - DZ - meta['z0'])
    sub = sol[r0:r0 + (z1 - z0), c0:c0 + (x1 - x0)]
    m = vieux_mask(a.zone) & (sub == PEDESTRIAN)
    rs, cs = np.nonzero(m)
    i0, i1, j0, j1 = rs.min(), rs.max() + 1, cs.min(), cs.max() + 1
    rows = []
    for i in range(i0, i1):
        row, j = [], j0
        line = m[i, j0:j1]
        k = 0
        while k < len(line):
            if line[k]:
                s = k
                while k < len(line) and line[k]:
                    k += 1
                row.append([s, k - s])
            else:
                k += 1
        rows.append(row)
    out = {'_doc': 'tools/city/web_paving.py: cells of Vieux Lyon paved with granite setts (game frame, 1 m cells), from sol.png (pedestrian street space) of the Métropole de Lyon road survey, Licence Ouverte',
           'x0': int(x0 + j0), 'z0': int(z0 + i0), 'w': int(j1 - j0), 'h': int(i1 - i0), 'rows': rows}
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, separators=(',', ':'))
    print(int(m.sum()), 'cells', out['w'], 'x', out['h'], os.path.getsize(a.out), 'bytes')


if __name__ == '__main__':
    main()
