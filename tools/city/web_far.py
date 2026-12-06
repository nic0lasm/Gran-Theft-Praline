#!/usr/bin/env python3
"""What the web game shows round its playable land: the rivers, the bridges,
the far banks and the city beyond the zone, as they are.

The web game (web/) plays on the Presqu'île (web_zone.py). Round it this
script takes, from the zone exported by web_export.py, in the game's frame:

  - the rivers (fleuves.json): the water of the Rhône and the Saône as
    polygons, their banks (the edges of the water, cut at the bridges), the
    bridges (their footprint and the deck over the water), the piers, the
    centre lines (last point downstream);
  - the ground (mnt.f32, the Métropole's spot heights), every 8 m over the
    whole zone, with what lies there (sol.png: water, green, street,
    building), for a far terrain: the hills of Fourvière and the Croix-Rousse
    begin within it;
  - every roof facet of the survey off the playable land (toits.json): the
    far banks, Vieux Lyon and the Guillotière, and the Presqu'île past the
    zone's north and south edges. Each as its ring, the height of the
    ground under it and of each of its vertices, for the game to raise as
    plain buildings in the distance.

Output: web/src/world/farCity.json (Licence Ouverte 2.0, Métropole de Lyon,
IGN). Lengths in decimetres (integers) to keep it small: buildings
[[g ground, x0, z0, y0, x1, z1, y1, ...]], terrain {x0, z0, step, nx, nz,
h (dm), k (0 street, 1 building, 2 green, 3 water)}, rivers {water [ring
[x, z]...] in metres, banks, bridges [{name (OSM), ring, deck}], piers,
axes}.

Usage (from the repository root):
  python3 tools/city/web_far.py
"""

import json
import os

import numpy as np
from PIL import Image

from web_zone import DX, DZ, ZONE, ZONE_DIR, land, on_land

OUT = 'web/src/world/farCity.json'
# Far buildings within this distance (m) of the zone's edges.
REACH = 700
DY = 0.4  # the slice's 167.4 m NGF against the real-city tables' 167.8 m
STEP = 8


def r2(v):
    return round(float(v), 2)


def in_ring(x, y, ring):
    c = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def bridge_name(ring, ponts):
    """The OSM name of the way with most of its points on the bridge."""
    best, n = '', 0
    for p in ponts:
        # (along the way every 2 m: a footbridge's way may have no vertex on it)
        k = 0
        for a, b in zip(p['pts'], p['pts'][1:]):
            n = max(1, int(((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) ** 0.5 / 2))
            k += sum(in_ring(a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n, ring) for t in range(n))
        if k > n:
            best, n = p['nom'], k
    if not best:
        # (else the way passing nearest the footprint's centre, within 20 m)
        cx = sum(q[0] for q in ring) / len(ring)
        cy = sum(q[1] for q in ring) / len(ring)
        dmin = 20.0
        for p in ponts:
            for a, b in zip(p['pts'], p['pts'][1:]):
                ex, ey = b[0] - a[0], b[1] - a[1]
                t = max(0.0, min(1.0, ((cx - a[0]) * ex + (cy - a[1]) * ey) / (ex * ex + ey * ey or 1)))
                d = ((a[0] + ex * t - cx) ** 2 + (a[1] + ey * t - cy) ** 2) ** 0.5
                if d < dmin:
                    best, dmin = p['nom'], d
    return best.replace('Pont Alphonse Juin', 'pont Maréchal Juin').replace(' - Rive Droite', '').replace(' - Rive Gauche', '') \
        .replace('Passerelle - Palais', 'Passerelle du Palais').replace('Pont ', 'pont ').replace('Passerelle ', 'passerelle ')


def main():
    z = lambda n: os.path.join(ZONE_DIR, n)
    x0, x1, z0, z1 = ZONE

    # ---- Rivers -------------------------------------------------------------
    fl = json.load(open(z('fleuves.json'), encoding='utf-8'))
    ponts = [p for p in json.load(open(z('osm.json'), encoding='utf-8'))['ponts_noms'] if p.get('voie') != 'rail']
    gm = lambda pts: [[r2(p[0] + DX), r2(p[1] + DZ)] for p in pts]
    rivers = {
        'water': [gm(s['ext']) for s in fl['surfaces']],
        'holes': [[gm(h) for h in s.get('trous', [])] for s in fl['surfaces']],
        'banks': [gm(b) for b in fl['berges']],
        'parapets': [gm(b) for b in fl['parapets']],
        'bridges': [{'name': bridge_name(p['emprise'], ponts), 'ring': gm(p['emprise']), 'deck': [gm(t) for t in p['tablier_sur_eau']]}
                    for p in fl['ponts'] if p.get('tablier_sur_eau')],
        'piers': [gm(p) for p in fl['piles']],
        'axes': [{'name': a.get('nom') or '', 'pts': gm(a['pts'])} for a in fl['axes']],
    }

    # ---- Terrain -------------------------------------------------------------
    mm = json.load(open(z('mnt.json'), encoding='utf-8'))
    mnt = np.fromfile(z('mnt.f32'), dtype='<f4').reshape(mm['nz'], mm['nx'])
    sol = np.array(Image.open(z('sol.png')))
    gx0, gz0 = mm['x0'] + DX, mm['z0'] + DZ
    nx, nz = mm['nx'] // STEP + 1, mm['nz'] // STEP + 1
    hs, ks = [], []
    WATER, GREEN, BUILD = {4}, {5, 13, 14}, {3, 11}
    for j in range(nz):
        r = min(mm['nz'] - 1, j * STEP)
        for i in range(nx):
            c = min(mm['nx'] - 1, i * STEP)
            # (the code of the 8 m cell: water if any of it is)
            blk = sol[max(0, r - 3):r + 4, max(0, c - 3):c + 4]
            if np.isin(blk, list(WATER)).any():
                k = 3
            else:
                code = int(sol[r, c])
                k = 1 if code in BUILD else 2 if code in GREEN else 0
            hs.append(int(round((float(mnt[r, c]) + DY) * 10)))
            ks.append(k)
    terrain = {'x0': r2(gx0), 'z0': r2(gz0), 'step': STEP, 'nx': nx, 'nz': nz, 'h': hs, 'k': ks}

    # ---- Far buildings -------------------------------------------------------
    L = land(ZONE_DIR)
    far = []
    for t in json.load(open(z('toits.json'), encoding='utf-8')):
        ring = [(q[0] + DX, q[1] + DZ, q[2] + DY) for q in t['toit']]
        xs = [q[0] for q in ring]
        zs = [q[1] for q in ring]
        cx, cz = sum(xs) / len(xs), sum(zs) / len(zs)
        if cx < x0 - REACH or cx > x1 + REACH or cz < z0 - REACH or cz > z1 + REACH:
            continue
        if t['faite'] - t['sol'] < 2.5:
            continue
        # (on the playable land the game raises its own)
        if on_land(ZONE_DIR, cx, cz):
            continue
        if x0 <= cx < x1 and z0 <= cz < z1 and L[int(cz - z0), int(cx - x0)]:
            continue
        row = [int(round((t['sol'] + DY) * 10))]
        for q in ring:
            row += [int(round(q[0] * 10)), int(round(q[1] * 10)), int(round(q[2] * 10))]
        far.append(row)

    out = {
        'licence': 'Licence Ouverte 2.0', 'credit': 'Métropole de Lyon, IGN',
        'source': 'tools/city/web_far.py, from fleuves.json, mnt.f32, sol.png and toits.json of web_export.py (Presqu\'île zone)',
        'rivers': rivers, 'terrain': terrain, 'buildings': far,
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(f'{len(rivers["water"])} rivers, {len(rivers["bridges"])} bridges, {len(rivers["piers"])} piers; terrain {nx} x {nz}; '
          f'{len(far)} far roofs -> {OUT} ({os.path.getsize(OUT) // 1024} KB)')


if __name__ == '__main__':
    main()
