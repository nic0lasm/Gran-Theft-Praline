#!/usr/bin/env python3
"""The real shops and house numbers of place Bellecour and its streets.

The web game (web/) lays place Bellecour out at its real size south of the
IGN slice of rue de la République, with the streets that leave it, but its
blocks are its own: they do not stand where the real ones do. This script
takes, on each side of the real square that the game builds (east, south
and west; the game's north side is the slice itself) and on each side of
the streets the game has round it (rue de la Barre to the Rhône, and the
first block of rue Victor-Hugo, rue de la Charité and rue Boissac):

  - the shops, cafés, banks and hotels that OpenStreetMap knows there (the
    "commerces" of osm.json, with the point where the entrance meets the
    facade and the facade's outward normal), on the ground floor, facing the
    square or the street. Each one gets its frontage: the stretch between
    the midpoints to its neighbours on the same side, at most 9 m (14 m for
    a department store or a hotel);
  - their house numbers (adresses.json, Base Adresse Nationale).

and gives each its place along its side, as a distance, so that
web/src/world/bellecourFronts.js can put them, in their real order and at
their real spacing, on the matching side of the game's square and streets.

Outputs:
  web/src/world/osmBellecour.json (ODbL 1.0, © OpenStreetMap contributors):
    sides, each: its real stretch (ends) and, where the game has a street
    across it, where the real one crosses (via: the Cour du Midi on rue de
    la Barre, rue Paul Lintier on the west side of the square); fronts,
    each: n name, k OSM type, g the window display, b a brand of brands.js
    (or ""), h its opening hours when known, t when it declares a terrace
    (its depth, 0 when unknown), s the side, r where its door is and c the
    middle of its frontage (metres along the side), w the frontage's width.
    It also has the memorial plaques (memoriaux of osm.json with an
    inscription) on those sides: memorials, each: t the inscription, m its
    material, p 1 when it stands on a post, s the side, r its place.
  web/src/world/bellecourNumbers.json (Licence Ouverte 2.0, Base Adresse
  Nationale): numbers, each: n the number, s the side, r its place along it.

Sides: E, S, W, the square's, r running north to south (east and west
sides) or west to east (south side); for the streets, "<street>:L" and
"<street>:R", the left and right hand walking away from the square, r the
distance from the square along the street's axis (voirie.json). Real frame
of web_export.py: x = E - 842498, z = -(N - 6519809).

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
# The west side's front is cut by rue Paul Lintier (via: where its axis
# meets the line of the front, u = -150).
SIDES = {
    'E': {'face': (-1, 0), 'u': (150, 200), 'v': (-82, 62), 'along': 'v', 'ends': (-78, 56)},
    'W': {'face': (1, 0), 'u': (-166, -118), 'v': (-110, 95), 'along': 'v', 'ends': (-107, 90), 'via': ('Rue Paul Lintier', -150)},
    'S': {'face': (0, -1), 'u': (-172, 152), 'v': (94, 116), 'along': 'u', 'ends': (-165, 148)},
}
# The streets: their name in voirie.json, where their axis leaves the
# square, and the crossing that ends the stretch the game builds (the whole
# street when None). Rue de la Barre also keeps where the Cour du Midi
# crosses it: the game's ring road stands there.
STREETS = {
    'Barre': {'name': 'Rue de la Barre', 'start': (62.7, 560.0), 'end': None, 'via': 'Cour du Midi'},
    'Hugo': {'name': 'Rue Victor Hugo', 'start': (-137.0, 690.2), 'end': 'Rue François Dauphin'},
    'Charite': {'name': 'Rue de la Charité', 'start': (7.4, 731.1), 'end': 'Rue Charles Biennier'},
    'Boissac': {'name': 'Rue Boissac', 'start': (-207.3, 672.7), 'end': 'Rue Sala'},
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


def chain(axes, name, start):
    """The street's axis as one polyline from its end at `start`."""
    segs = [np.array(a['pts'], dtype=float)[:, :2] for a in axes if a.get('nom') == name and len(a.get('pts') or []) > 1]
    cur, used, pts = np.array(start), set(), []
    while True:
        best = None
        for i, s in enumerate(segs):
            if i in used:
                continue
            for ss in (s, s[::-1]):
                d = np.linalg.norm(ss[0] - cur)
                if best is None or d < best[0]:
                    best = (d, i, ss)
        if best is None or (pts and best[0] > 15):
            break
        used.add(best[1])
        pts.extend(best[2].tolist() if not pts else best[2][1:].tolist())
        cur = best[2][-1]
    return np.array(pts)


def project(P, cum, p):
    """Distance along the polyline, distance from it, foot, tangent."""
    best = None
    for i in range(len(P) - 1):
        a, b = P[i], P[i + 1]
        ab = b - a
        t = float(np.clip((p - a) @ ab / (ab @ ab), 0, 1))
        q = a + t * ab
        d = float(np.linalg.norm(p - q))
        if best is None or d < best[1]:
            best = (cum[i] + t * (cum[i + 1] - cum[i]), d, q, ab / np.linalg.norm(ab))
    return best


def street_of(streets, p, n=None):
    """The street side a point (and a shop facing that street) is on."""
    for key, st in streets.items():
        s, d, q, t = project(st['P'], st['cum'], p)
        if not (0 <= s <= st['ends'][1] + 3) or d > 14 or d < 0.5:
            continue
        o = (p - q) / d
        if n is not None and -(n @ o) < 0.7:
            continue
        # Left hand walking along t (x east, z south): (t_z, -t_x).
        hand = 'L' if o @ np.array([t[1], -t[0]]) > 0 else 'R'
        return f'{key}:{hand}', float(s)
    return None, None


def crossings(axes, P, cum, own):
    out = {}
    for a in axes:
        n = a.get('nom') or ''
        if n == own or len(a.get('pts') or []) < 2:
            continue
        pts = np.array(a['pts'], dtype=float)[:, :2]
        for e in (pts[0], pts[-1]):
            s, d, _, _ = project(P, cum, e)
            if d < 6 and (n not in out or s < out[n]):
                out[n] = s
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--zone', required=True, help='folder of web_export.py (osm.json, adresses.json, voirie.json, osm_terrasses.json)')
    ap.add_argument('--shops', default=OUT_SHOPS)
    ap.add_argument('--numbers', default=OUT_NUMBERS)
    args = ap.parse_args()

    src = json.load(open(os.path.join(args.zone, 'osm.json'), encoding='utf-8'))
    axes = json.load(open(os.path.join(args.zone, 'voirie.json'), encoding='utf-8'))['axes']
    tpath = os.path.join(args.zone, 'osm_terrasses.json')
    terr = json.load(open(tpath, encoding='utf-8')) if os.path.exists(tpath) else {'declarees': []}
    declared = {t['osm']: t for t in terr.get('declarees', [])}

    sides = {s: {'ends': list(d['ends'])} for s, d in SIDES.items()}
    for s, d in SIDES.items():
        if d.get('via'):
            name, u0 = d['via']
            for a in axes:
                pts = np.array(a.get('pts') or [], dtype=float)
                if a.get('nom') != name or len(pts) < 2:
                    continue
                uu, vv = (pts[:, :2] - C) @ U, (pts[:, :2] - C) @ V
                o = np.argsort(uu)
                if uu.min() <= u0 <= uu.max():
                    sides[s]['via'] = round(float(np.interp(u0, uu[o], vv[o])), 1)
                    sides[s]['viaName'] = name
    streets = {}
    for key, st in STREETS.items():
        P = chain(axes, st['name'], st['start'])
        cum = np.concatenate([[0.0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        cross = crossings(axes, P, cum, st['name'])
        end = cross[st['end']] if st['end'] else float(cum[-1])
        streets[key] = {'P': P, 'cum': cum, 'ends': (0.0, end)}
        for hand in 'LR':
            sides[f'{key}:{hand}'] = {'ends': [0, round(end, 1)], 'name': st['name']}
            if st.get('via'):
                sides[f'{key}:{hand}']['via'] = round(cross[st['via']], 1)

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
        p, n = np.array([e['x'], e['z']]), np.array([e['nx'], e['nz']])
        s, r = side_of(p, n)
        if s is None:
            s, r = street_of(streets, p, n)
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
    for s in sides:
        row = sorted((f for f in shops if f['s'] == s), key=lambda f: f['r'])
        for i, f in enumerate(row):
            half = 7.0 if f['k'] in WIDE else 4.5
            lo = f['r'] - half if i == 0 else max(f['r'] - half, (row[i - 1]['r'] + f['r']) / 2 + 0.15)
            hi = f['r'] + half if i == len(row) - 1 else min(f['r'] + half, (row[i + 1]['r'] + f['r']) / 2 - 0.15)
            if hi - lo < 2.2:
                continue
            out.append({**f, 'c': round((lo + hi) / 2, 2), 'w': round(hi - lo, 2)})

    # The memorial plaques, with their real inscriptions.
    memorials = []
    for o in src['objets'].get('memoriaux', []):
        text = (o.get('inscription') or '').strip()
        if not text:
            continue
        p = np.array([o['x'], o['z']])
        s, r = side_of(p)
        if s is None:
            s, r = street_of(streets, p)
        if s is None:
            continue
        m = {'t': text, 'm': o.get('material') or '', 's': s, 'r': round(r, 2)}
        if o.get('support') == 'pole':
            m['p'] = 1
        memorials.append(m)

    numbers = []
    names = {st['name']: key for key, st in STREETS.items()}
    for a in json.load(open(os.path.join(args.zone, 'adresses.json'), encoding='utf-8')):
        p = np.array([a['x'], a['z']])
        if a.get('voie') == 'Place Bellecour':
            s, r = side_of(p)
        elif a.get('voie') in names:
            key = names[a['voie']]
            s, r = street_of({key: streets[key]}, p)
        else:
            continue
        if s is not None:
            numbers.append({'n': a['numero'] + (a.get('rep') or ''), 's': s, 'r': round(r, 2)})
    key = lambda o: (o['s'], o['r'])
    out.sort(key=key)
    numbers.sort(key=key)

    with open(args.shops, 'w', encoding='utf-8') as f:
        json.dump({
            'licence': 'ODbL 1.0', 'credit': '© OpenStreetMap contributors',
            'copyright': 'https://www.openstreetmap.org/copyright',
            'source': 'tools/city/web_bellecour.py, from the commerces of assets/geo/lyon-reel/presqu-ile/osm.json',
            'sides': sides, 'fronts': out, 'memorials': memorials,
        }, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    with open(args.numbers, 'w', encoding='utf-8') as f:
        json.dump({
            'licence': 'Licence Ouverte 2.0', 'credit': 'Base Adresse Nationale',
            'source': 'tools/city/web_bellecour.py, from assets/geo/lyon-reel/presqu-ile/adresses.json',
            'numbers': numbers,
        }, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    per = {s: sum(1 for f in out if f['s'] == s) for s in sides}
    num = {s: sum(1 for f in numbers if f['s'] == s) for s in sides}
    print(f'{len(out)} fronts {per}, {len(memorials)} memorial plaques\n{len(numbers)} numbers {num}\n-> {args.shops}, {args.numbers}')


if __name__ == '__main__':
    main()
