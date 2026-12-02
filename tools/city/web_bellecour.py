#!/usr/bin/env python3
"""The real shops and house numbers of place Bellecour, side by side.

The web game (web/) lays place Bellecour out at its real size south of the
IGN slice of rue de la République, but its blocks are its own: they do not
stand where the real ones do. This script takes, on each side of the real
square that the game builds (east, south and west; the game's north side is
the slice itself):

  - the shops, cafés, banks and hotels that OpenStreetMap knows there (the
    "commerces" of osm.json, with the point where the entrance meets the
    facade and the facade's outward normal), on the ground floor, facing the
    square. Each one gets its frontage: the stretch between the midpoints to
    its neighbours on the same side, at most 9 m (14 m for a department
    store or a hotel);
  - the house numbers of place Bellecour (adresses.json, Base Adresse
    Nationale) on that side.

and gives each its place along its side, as a distance along the real
square, so that web/src/world/bellecourFronts.js can put them, in their
real order and at their real spacing, on the matching side of the game's
square.

Outputs:
  web/src/world/osmBellecour.json (ODbL 1.0, © OpenStreetMap contributors):
    fronts, each: n name, k OSM type, g the window display, b a brand of
    brands.js (or ""), h its opening hours when known, t when it declares a
    terrace (its depth, 0 when unknown), s the side (E, S, W), r where its
    door is and c the middle of its frontage (metres along the side), w the
    frontage's width.
  web/src/world/bellecourNumbers.json (Licence Ouverte 2.0, Base Adresse
  Nationale): numbers, each: n the number, s the side, r its place along it.

Along each side, r runs from the corner at the square's north end (east and
west sides) or west end (south side): north to south, west to east. Real
frame of web_export.py: x = E - 842498, z = -(N - 6519809).

    python3 tools/city/web_bellecour.py --zone assets/geo/lyon-reel/presqu-ile

Needs numpy.
"""

import argparse
import json
import os

import numpy as np

from web_shops import BRANDS, GOODS, KEEP, SKIP_TYPES, WIDE

OUT_SHOPS = 'web/src/world/osmBellecour.json'
OUT_NUMBERS = 'web/src/world/bellecourNumbers.json'
# The square in the real frame: its middle, the way along its long axis
# (west to east) and across it (north to south).
C = np.array([-112.6, 596.8])
U = np.array([0.971, 0.239])
V = np.array([-0.239, 0.971])
# Each side: which way its fronts face (in the square's axes), the band of
# the square's axes where they stand, the coordinate along it, and the
# real stretch the game's side stands for (its two ends along r).
SIDES = {
    'E': {'face': (-1, 0), 'u': (150, 200), 'v': (-82, 62), 'along': 'v', 'ends': (-78, 56)},
    'W': {'face': (1, 0), 'u': (-166, -118), 'v': (-110, 95), 'along': 'v', 'ends': (-107, 90)},
    'S': {'face': (0, -1), 'u': (-172, 152), 'v': (94, 116), 'along': 'u', 'ends': (-165, 148)},
}


def side_of(p, n=None):
    """The side of the square a point (and, for a shop, its facing) is on."""
    a, b = (p - C) @ U, (p - C) @ V
    for s, d in SIDES.items():
        if not (d['u'][0] < a < d['u'][1] and d['v'][0] < b < d['v'][1]):
            continue
        if n is not None and (n @ U) * d['face'][0] + (n @ V) * d['face'][1] < 0.8:
            continue
        return s, float(a if d['along'] == 'u' else b)
    return None, None


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--zone', required=True, help='folder of web_export.py (osm.json, adresses.json, osm_terrasses.json)')
    ap.add_argument('--shops', default=OUT_SHOPS)
    ap.add_argument('--numbers', default=OUT_NUMBERS)
    args = ap.parse_args()

    src = json.load(open(os.path.join(args.zone, 'osm.json'), encoding='utf-8'))
    tpath = os.path.join(args.zone, 'osm_terrasses.json')
    terr = json.load(open(tpath, encoding='utf-8')) if os.path.exists(tpath) else {'declarees': []}
    declared = {t['osm']: t for t in terr.get('declarees', [])}

    shops = []
    for c in src['commerces']:
        e = c.get('entree')
        if not e or c['categorie'] not in KEEP or c['type'] in SKIP_TYPES:
            continue
        if c['categorie'] == 'tourism' and c['type'] != 'hotel':
            continue
        if c.get('etage') not in (None, '0', 0):
            continue
        name = (c.get('enseigne') or c.get('nom') or '').strip()
        if not name:
            continue
        s, r = side_of(np.array([e['x'], e['z']]), np.array([e['nx'], e['nz']]))
        if s is None:
            continue
        shop = {'n': name, 'k': c['type'], 'g': GOODS.get(c['type'], 'clothes'), 'b': BRANDS.get(name.lower(), ''), 's': s, 'r': round(r, 2)}
        if c.get('horaires'):
            shop['h'] = c['horaires']
        t = declared.get(c.get('osm'))
        if t is not None:
            shop['t'] = round(float(t.get('profondeur') or 0), 2)
        shops.append(shop)

    # Frontages: to the midpoints with the neighbours on the same side.
    out = []
    for s in SIDES:
        row = sorted((f for f in shops if f['s'] == s), key=lambda f: f['r'])
        for i, f in enumerate(row):
            half = 7.0 if f['k'] in WIDE else 4.5
            lo = f['r'] - half if i == 0 else max(f['r'] - half, (row[i - 1]['r'] + f['r']) / 2 + 0.15)
            hi = f['r'] + half if i == len(row) - 1 else min(f['r'] + half, (row[i + 1]['r'] + f['r']) / 2 - 0.15)
            if hi - lo < 2.2:
                continue
            out.append({**f, 'c': round((lo + hi) / 2, 2), 'w': round(hi - lo, 2)})

    numbers = []
    for a in json.load(open(os.path.join(args.zone, 'adresses.json'), encoding='utf-8')):
        if a.get('voie') != 'Place Bellecour':
            continue
        s, r = side_of(np.array([a['x'], a['z']]))
        if s is not None:
            numbers.append({'n': a['numero'] + (a.get('rep') or ''), 's': s, 'r': round(r, 2)})
    key = lambda o: (o['s'], o['r'])
    out.sort(key=key)
    numbers.sort(key=key)
    sides = {s: {'ends': d['ends']} for s, d in SIDES.items()}

    with open(args.shops, 'w', encoding='utf-8') as f:
        json.dump({
            'licence': 'ODbL 1.0', 'credit': '© OpenStreetMap contributors',
            'copyright': 'https://www.openstreetmap.org/copyright',
            'source': 'tools/city/web_bellecour.py, from the commerces of assets/geo/lyon-reel/presqu-ile/osm.json',
            'sides': sides, 'fronts': out,
        }, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    with open(args.numbers, 'w', encoding='utf-8') as f:
        json.dump({
            'licence': 'Licence Ouverte 2.0', 'credit': 'Base Adresse Nationale',
            'source': 'tools/city/web_bellecour.py, from assets/geo/lyon-reel/presqu-ile/adresses.json',
            'sides': sides, 'numbers': numbers,
        }, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    per = {s: sum(1 for f in out if f['s'] == s) for s in SIDES}
    print(f'{len(out)} fronts {per}, {len(numbers)} numbers -> {args.shops}, {args.numbers}')


if __name__ == '__main__':
    main()
