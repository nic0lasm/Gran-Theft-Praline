#!/usr/bin/env python3
"""The real square of place Bellecour: its trees, lawns, monuments and lamps.

The web game (web/) lays place Bellecour out as a rectangle at about its
real size, while the real square is a slightly skewed quadrilateral (its
north side runs at an angle). This script finds that quadrilateral (the
edges of the square's gravel and lawns in sol.png) and gives every object
standing on the square its place in it as two fractions, s from the west
side to the east side and t from the north side to the south side, so that
web/src/world/bellecour.js can put each one where it stands, relative to
the edges, on the game's square:

  - the trees of the Métropole's tree inventory (arbres.json): genus,
    height and crown diameter when known (with the row of oaks just off
    the gravel along the north side);
  - the lawns (sol.png), as runs of 1 m cells on the game's 312 x 200 m
    square;
  - the tourist office pavilion (batiments.json: its footprint and height)
    and the other low buildings on the square (kiosks and their terraces,
    the exhibition hall, the pavilion's annexe);
  - from OpenStreetMap (osm.json): the equestrian statue of Louis XIV, the
    Saint-Exupéry column, the street lamps, the metro entrances, the
    benches (stone blocks or with a backrest; those without a heading face
    the most open gravel, stone ones in a line lie along it), litter bins,
    drinking fountains, the public toilets, the bike hoops, the book box,
    the stone blocks barring cars and the glass bins, the kiosks'
    and the exhibition hall's names, kinds and opening hours, the flag
    masts, the playground's equipment, gates and information panels, the
    traffic lights on the streets round the square;
  - the street furniture of the pavements round the square (OpenStreetMap
    and the Métropole's furniture inventory, mobilier.json), each with its
    distance from the nearest kerb (voirie.json), and the Vélo'v stations
    (OpenStreetMap's clocks there are those of the stops' realtime
    passenger information boards: kind board).

Outputs:
  web/src/world/bellecourPlace.json (Licence Ouverte 2.0, Métropole de
    Lyon, SYTRAL Mobilités, IGN): trees [{s, t, g genus, h height m, c
    crown m}], lawn runs [[row, col0, col1]] on a cols x rows grid, the
    pavilion {s, t, w, d, h} (w along s, d along t, metres), buildings
    [{s, t, h, ring [[s, t]...]}], street (the inventory's items round
    the square) [{k kind, s, t, d metres from the kerb, n game heading
    from the kerb to it, r?, c? hoops, name?}], velov [{s, t, name,
    docks}].
  web/src/world/osmBellecourPlace.json (ODbL 1.0, © OpenStreetMap
    contributors): statue {s, t}, column {s, t}, lamps and metro
    entrances [{s, t}], benches [{s, t, r heading in the game, k 1 for
    stone}], furniture [{kind, s, t, r?}], kiosks [{s, t, name, type,
    hours?}], flags [{s, t, subject?}], playground {items [{s, t,
    name?}], gates [{s, t}], panels [{s, t, name}]}, signals [{s, t, r
    heading of the cars served in the game (on their right), n crossing,
    x 1 at a junction}], street (as for bellecourPlace.json).

Usage (from tools/city):
  python3 web_bellecour_place.py --zone <folder of web_export.py>
"""

import argparse
import json
import re
import os

import numpy as np
from PIL import Image

from web_bellecour import C, U, V

OUT = '../../web/src/world/bellecourPlace.json'
OUT_OSM = '../../web/src/world/osmBellecourPlace.json'
# The game's square, in 1 m cells (world.js: plaza).
COLS, ROWS = 312, 200
SQUARE = (5, 6)  # sol.png: lawn, gravel


def uv(x, z):
    p = np.array([x, z], dtype=float) - C
    return float(p @ U), float(p @ V)


def fit(pts):
    """Least-squares line b = k0 + k1 a through (a, b) pairs."""
    a, b = np.array(pts, dtype=float).T
    k1, k0 = np.polyfit(a, b, 1)
    return k0, k1


def corners(code):
    """The square's quadrilateral (NW, NE, SE, SW) in (u, v): lines fitted
    to the edges of its gravel and lawns, intersected."""
    def run(fixed, rng, axis):
        out = []
        for f in fixed:
            vals = [x for x in rng if code(x, f) in SQUARE] if axis == 'u' else [x for x in rng if code(f, x) in SQUARE]
            if vals:
                out.append((f, min(vals), max(vals)))
        return out
    us = np.arange(-200, 200, 0.5)
    vs = np.arange(-130, 120, 0.5)
    # (the north-east corner is cut off by the street across it, the
    # south-west one rounded: their rows and columns are left out)
    rows = run(range(-65, 85, 5), us, 'u')
    cols = run(range(-110, 135, 5), vs, 'v')
    west = fit([(v, lo) for v, lo, _ in rows])        # u = f(v)
    east = fit([(v, hi) for v, _, hi in rows])
    north = fit([(u, lo) for u, lo, _ in cols])        # v = f(u)
    south = fit([(u, hi) for u, _, hi in cols])

    def meet(side_uv, side_vu):
        # u = a0 + a1 v, v = b0 + b1 u
        a0, a1 = side_uv
        b0, b1 = side_vu
        u = (a0 + a1 * b0) / (1 - a1 * b1)
        return np.array([u, b0 + b1 * u])
    return [meet(west, north), meet(east, north), meet(east, south), meet(west, south)]


def to_st(q, u, v):
    """Inverse of the bilinear map (s, t) -> point of the quadrilateral."""
    nw, ne, se, sw = q
    p = np.array([u, v])
    s, t = 0.5, 0.5
    for _ in range(30):
        f = (1 - s) * (1 - t) * nw + s * (1 - t) * ne + s * t * se + (1 - s) * t * sw - p
        ds = (1 - t) * (ne - nw) + t * (se - sw)
        dt = (1 - s) * (sw - nw) + s * (se - ne)
        J = np.array([ds, dt]).T
        step = np.linalg.solve(J, f)
        s, t = s - step[0], t - step[1]
        if abs(step).max() < 1e-7:
            break
    return float(s), float(t)


def from_st(q, s, t):
    nw, ne, se, sw = q
    return (1 - s) * (1 - t) * nw + s * (1 - t) * ne + s * t * se + (1 - s) * t * sw


def delivery_hours(text):
    """'de 8h à 19h' -> [8, 19]; '24h/24 7j/7', 'en permanence' -> None."""
    m = re.search(r'(\d+)\s*h\D+?(\d+)\s*h', text or '')
    if not m or '24h/24' in (text or ''):
        return None
    return [int(m.group(1)), int(m.group(2))]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--zone', required=True, help='folder of web_export.py (arbres.json, sol.png, sol.json, batiments.json, osm.json)')
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--osm', default=OUT_OSM)
    args = ap.parse_args()
    z = lambda name: os.path.join(args.zone, name)

    sol = json.load(open(z('sol.json'), encoding='utf-8'))
    img = np.array(Image.open(z('sol.png')))

    def code(u, v):
        p = C + u * U + v * V
        i, j = int((p[1] - sol['z0']) / sol['step']), int((p[0] - sol['x0']) / sol['step'])
        return int(img[i, j]) if 0 <= i < img.shape[0] and 0 <= j < img.shape[1] else 0

    q = corners(code)
    inside = lambda s, t, m=0.0: -m <= s <= 1 + m and -m <= t <= 1 + m
    r4 = lambda x: round(x, 4)

    # Trees: those standing on the square (not on the pavements round it).
    trees, tree_uv = [], []
    for a in json.load(open(z('arbres.json'), encoding='utf-8')):
        if a.get('genre') == 'Emplacement libre' or a.get('architecture') == 'Sans arbre':
            continue
        s, t = to_st(q, *uv(a['x'], a['z']))
        # (with the row of oaks on the north edge, just off the gravel)
        if not inside(s, t, 0.005):
            continue
        tr = {'s': r4(s), 't': r4(t)}
        tree_uv.append(uv(a['x'], a['z']))
        if a.get('genre'):
            tr['g'] = a['genre']
        if a.get('hauteur'):
            tr['h'] = a['hauteur']
        if a.get('couronne'):
            tr['c'] = a['couronne']
        if 'Grille' in (a.get('grille') or ''):
            tr['gr'] = 1  # (a cast-iron grate round the trunk; the others in bare gravel)
        trees.append(tr)
    trees.sort(key=lambda o: (o['t'], o['s']))

    # Lawns, cell by cell on the game's square.
    lawn = []
    for r in range(ROWS):
        run = None
        for c in range(COLS + 1):
            on = c < COLS and code(*from_st(q, (c + 0.5) / COLS, (r + 0.5) / ROWS)) == 5
            if on and run is None:
                run = c
            elif not on and run is not None:
                if c - run >= 2:
                    lawn.append([r, run, c - 1])
                run = None

    # The tourist office: the tallest building standing on the square's
    # east half, south of the statue (its glass hall; the lower annexe is
    # left out).
    pav = None
    for b in json.load(open(z('batiments.json'), encoding='utf-8')):
        ring = np.array(b['ring'], dtype=float)
        pu, pv = (ring - C) @ U, (ring - C) @ V
        s, t = to_st(q, (pu.min() + pu.max()) / 2, (pv.min() + pv.max()) / 2)
        h = b['y1'] - b['y0']
        if inside(s, t) and s > 0.6 and t > 0.5 and h > 4 and (pav is None or h > pav['h']):
            pav = {'s': r4(s), 't': r4(t), 'w': round(float(pu.max() - pu.min()), 1), 'd': round(float(pv.max() - pv.min()), 1), 'h': round(h, 1)}

    # The other low buildings standing on the square (kiosks, café
    # pavilions, the exhibition hall, the tourist office's annexe): their
    # footprints, corner by corner; the façades round it are left out.
    buildings = []
    for b in json.load(open(z('batiments.json'), encoding='utf-8')):
        ring = np.array(b['ring'], dtype=float)
        pu, pv = (ring - C) @ U, (ring - C) @ V
        s, t = to_st(q, (pu.min() + pu.max()) / 2, (pv.min() + pv.max()) / 2)
        h = b['y1'] - b['y0']
        if not inside(s, t, -0.02) or h > 8 or (pav and abs(s - pav['s']) < 1e-3 and abs(t - pav['t']) < 1e-3):
            continue
        st = [to_st(q, a, c) for a, c in zip(pu, pv)]
        if np.allclose(ring[0], ring[-1]):
            st = st[:-1]
        buildings.append({'s': r4(s), 't': r4(t), 'h': round(h, 1), 'ring': [[r4(a), r4(c)] for a, c in st]})
    buildings.sort(key=lambda o: (o['t'], o['s']))

    # OpenStreetMap: the monuments and the street lamps.
    osm = json.load(open(z('osm.json'), encoding='utf-8'))
    statue = column = None
    su, sv = 0.0, 0.0
    for o in osm['objets'].get('oeuvres', []):
        s, t = to_st(q, *uv(o['x'], o['z']))
        if not inside(s, t):
            continue
        if o.get('name') == 'Statue équestre de Louis XIV':
            statue = {'s': r4(s), 't': r4(t)}
            su, sv = uv(o['x'], o['z'])
        elif 'Saint-Exupéry' in (o.get('name') or ''):
            column = {'s': r4(s), 't': r4(t)}
    # (A light mapped on a lamp post, support=street_lamp, is that post
    # again: one lamp within a metre.)
    lamps, lamp_kept = [], []
    for o in sorted(osm['objets'].get('lampadaires', []), key=lambda o: 'street_lamp' in (o.get('support') or '')):
        u, v = uv(o['x'], o['z'])
        s, t = to_st(q, u, v)
        if not inside(s, t) or any(np.hypot(u - a, v - b) < 1.0 for a, b in lamp_kept):
            continue
        lamp_kept.append((u, v))
        lamps.append({'s': r4(s), 't': r4(t)})
    lamps.sort(key=lambda o: (o['t'], o['s']))
    metro = []
    for o in osm['objets'].get('acces_metro', []):
        s, t = to_st(q, *uv(o['x'], o['z']))
        if inside(s, t):
            metro.append({'s': r4(s), 't': r4(t)})

    # Street furniture. A heading (ry: 0 faces +z, pi/2 faces +x) is turned
    # from the data frame into the game's: the point 1 m ahead, mapped.
    tu = np.array(tree_uv)

    def game_ry(u, v, fu, fv):
        s0, t0 = to_st(q, u, v)
        s1, t1 = to_st(q, u + fu, v + fv)
        return round(float(np.arctan2((s1 - s0) * COLS, (t1 - t0) * ROWS)), 2)

    def heading(ry):
        # data-frame heading -> direction in the square's axes
        d = np.array([np.sin(ry), np.cos(ry)])
        return float(d @ U), float(d @ V)

    def openness(u, v, fu, fv):
        # Gravel ahead, clear of trunks; a lawn counts a little.
        score = 0.0
        for d in (1.5, 2.5, 3.5, 4.5, 6.0):
            pu, pv = u + fu * d, v + fv * d
            c = code(pu, pv)
            if c == 6 and (len(tu) == 0 or np.hypot(tu[:, 0] - pu, tu[:, 1] - pv).min() > 1.5):
                score += 1
            elif c == 5:
                score += 0.3
            elif c not in SQUARE:
                score -= 1
        return score

    def objs(kind):
        for o in osm['objets'].get(kind, []):
            u, v = uv(o['x'], o['z'])
            s, t = to_st(q, u, v)
            if inside(s, t):
                yield o, u, v, s, t

    benches = []
    raw = list(objs('bancs'))
    stone = [(u, v) for o, u, v, _, _ in raw if 'stone' in (o.get('material') or '') and o.get('backrest') != 'yes']
    for o, u, v, s, t in raw:
        k = 1 if (u, v) in stone else 0
        if o.get('ry') is not None:
            fu, fv = heading(o['ry'])
        else:
            # Facing the most open way; a stone bench in a line of them
            # lies along the line.
            cands = [(np.sin(a), np.cos(a)) for a in np.linspace(0, 2 * np.pi, 16, endpoint=False)]
            if k:
                near = sorted((np.hypot(a - u, b - v), a, b) for a, b in stone if (a, b) != (u, v))
                if near and near[0][0] < 5:
                    _, a, b = near[0]
                    lu, lv = (a - u) / near[0][0], (b - v) / near[0][0]
                    cands = [(-lv, lu), (lv, -lu)]
            toward = np.array([su - u, sv - v])
            toward = toward / (np.linalg.norm(toward) or 1)
            fu, fv = max(cands, key=lambda c: openness(u, v, c[0], c[1]) + 0.1 * (c[0] * toward[0] + c[1] * toward[1]))
        b = {'s': r4(s), 't': r4(t), 'r': game_ry(u, v, fu, fv)}
        if k:
            b['k'] = 1
        benches.append(b)
    benches.sort(key=lambda o: (o['t'], o['s']))
    furniture = []
    for kind, osm_kind in (('bin', 'corbeilles'), ('fountain', 'fontaines_eau_potable'), ('toilet', 'toilettes'), ('rack', 'arceaux_velo'),
                           ('books', 'boites_a_livres'), ('block', 'blocs'), ('silo', 'points_recyclage')):
        for o, u, v, s, t in objs(osm_kind):
            it = {'kind': kind, 's': r4(s), 't': r4(t)}
            if kind == 'block' and o.get('material') == 'concrete':
                it['m'] = 1
            if o.get('ry') is not None:
                it['r'] = game_ry(u, v, *heading(o['ry']))
            furniture.append(it)
    # The video surveillance cameras (several on one mast count as one item,
    # c of them; a lamp post within a metre carries it: lamp), leaving out
    # the low ones of the shops' fronts; the metro's dry riser inlets; the
    # counter on its lamp post; the shrubs (their genus).
    lamp_uv = [uv(o['x'], o['z']) for o in osm['objets'].get('lampadaires', [])]
    on_lamp = lambda u, v: any(np.hypot(u - a, v - b) < 1.0 for a, b in lamp_uv)
    cams = []
    for o, u, v, s, t in objs('cameras'):
        try:
            h = float(o.get('height'))
        except (TypeError, ValueError):
            h = None
        if h is not None and h < 3:
            continue
        near = next((c for c in cams if np.hypot(c[0] - u, c[1] - v) < 2), None)
        if near:
            near[2]['c'] += 1
            continue
        it = {'kind': 'camera', 's': r4(s), 't': r4(t), 'c': 1}
        if on_lamp(u, v):
            it['lamp'] = 1
        cams.append((u, v, it))
    furniture += [it for _, _, it in cams]
    for o, u, v, s, t in objs('colonnes_seches'):
        furniture.append({'kind': 'riser', 's': r4(s), 't': r4(t)})
    for o, u, v, s, t in objs('stations_mesure'):
        if 'street_lamp' in (o.get('support') or '') and on_lamp(u, v):
            furniture.append({'kind': 'counter', 's': r4(s), 't': r4(t), 'lamp': 1})
    for o, u, v, s, t in objs('arbustes'):
        furniture.append({'kind': 'shrub', 's': r4(s), 't': r4(t), 'genus': o.get('genus') or ''})
    # The defibrillators standing in the square (each in its cabinet on a
    # post) and the heritage panels with their text (not the playground's,
    # nor the tourist office's own sign).
    for o, u, v, s, t in objs('defibrillateurs'):
        furniture.append({'kind': 'aed', 's': r4(s), 't': r4(t)})
    for o, u, v, s, t in objs('information_touristique'):
        if o.get('inscription') and 'jeux' not in (o.get('name') or '').lower():
            furniture.append({'kind': 'panel', 's': r4(s), 't': r4(t), 'name': o.get('name') or '', 'text': o['inscription']})

    # The kiosks' and the hall's names, kinds and opening hours, and the
    # flag masts.
    kiosks = []
    for o in osm['commerces']:
        if 'x' not in o or o.get('type') not in ('cafe', 'florist', 'bicycle', 'museum'):
            continue
        s, t = to_st(q, *uv(o['x'], o['z']))
        if inside(s, t, -0.02):
            k = {'s': r4(s), 't': r4(t), 'name': o['nom'], 'type': o['type']}
            if o.get('horaires'):
                k['hours'] = o['horaires']
            kiosks.append(k)
    flags = []
    for o, u, v, s, t in objs('mats_drapeau'):
        f = {'s': r4(s), 't': r4(t)}
        if o.get('subject'):
            f['subject'] = o['subject']
        flags.append(f)

    # The traffic lights on the streets round the square: one per pole,
    # each pole kerbside, turned to the cars driving on its right, its
    # crossing's index (n) and kind (x 1 at a junction, else a pedestrian
    # crossing). On a one-way street (OpenStreetMap's way) both poles stop
    # the same cars: the one on their left kerb is marked l 1.
    signals, nodes = [], []
    for o in osm['feux']:
        u, v = uv(o['x'], o['z'])
        s, t = to_st(q, u, v)
        if not (-0.12 < s < 1.12 and -0.12 < t < 1.12) or (0.02 < s < 0.98 and 0.02 < t < 0.98):
            continue
        if np.abs(from_st(q, s, t) - np.array([u, v])).max() > 0.5:
            continue
        n = None
        poles = [(f, *uv(f['x'], f['z'])) for f in o.get('feux', [])]
        # The street's middle: between the two kerbs' poles (else the node).
        cu, cv = u, v
        if len(poles) == 2 and np.hypot(poles[0][1] - poles[1][1], poles[0][2] - poles[1][2]) > 4:
            cu, cv = (poles[0][1] + poles[1][1]) / 2, (poles[0][2] + poles[1][2]) / 2
        for f, pu, pv in poles:
            ps, pt = to_st(q, pu, pv)
            fu, fv = heading(f['sert_cap'])
            # Which kerb: right (> 0) or left of the cars it serves.
            side = (pu - cu) * -fv + (pv - cv) * fu
            left = side < -1 and (o.get('voie') or {}).get('sens_unique')
            if side < -1 and not left:
                fu, fv = -fu, -fv
            r = game_ry(pu, pv, fu, fv)
            if any(abs(g['s'] - ps) * COLS < 3 and abs(g['t'] - pt) * ROWS < 3 and abs(((g['r'] - r + np.pi) % (2 * np.pi)) - np.pi) < 0.5 for g in signals):
                continue
            if n is None:
                n = len(nodes)
                nodes.append({'s': r4(s), 't': r4(t)})
            sg = {'s': r4(ps), 't': r4(pt), 'r': r, 'n': n}
            if left:
                sg['l'] = 1
            if o.get('type') == 'carrefour':
                sg['x'] = 1
            signals.append(sg)

    # The street furniture of the pavements round the square, from
    # OpenStreetMap and from the Métropole's furniture inventory
    # (mobilier.json): its kind, its distance from the nearest kerb (d,
    # metres; voirie.json kerb lines) and the way from that kerb to it (n,
    # a game heading), so the game can stand it as far from its own kerb
    # (its streets are wider). Where both sources hold the same item, the
    # inventory's is kept; each goes to the file of its source. With them
    # the defibrillators and the e-scooter bays.
    voirie = json.load(open(z('voirie.json'), encoding='utf-8'))
    ka = np.array([a for line in voirie['bordures'] for a in line[:-1]], dtype=float)
    kb = np.array([b for line in voirie['bordures'] for b in line[1:]], dtype=float)

    def kerb(x, zz):
        pt = np.array([x, zz])
        dd = kb - ka
        l2 = (dd * dd).sum(1) + 1e-9
        k = np.clip(((pt - ka) * dd).sum(1) / l2, 0, 1)
        foot = ka + dd * k[:, None]
        dist = np.hypot(*(pt - foot).T)
        i = int(dist.argmin())
        tx, tz = dd[i] / np.sqrt(l2[i])
        nx, nz = -tz, tx
        if (pt - foot[i]) @ np.array([nx, nz]) < 0:
            nx, nz = -nx, -nz
        return float(dist[i]), nx, nz

    mob = json.load(open(z('mobilier.json'), encoding='utf-8'))
    STREET = [
        ('mob', 'abris_et_mupi', None), ('mob', 'arrets_tcl', 'stop'), ('osm', 'arrets_bus', 'stop'),
        ('mob', 'corbeilles', 'bin'), ('osm', 'corbeilles', 'bin'),
        ('mob', 'arceaux_velo', 'rack'), ('osm', 'arceaux_velo', 'rack'), ('osm', 'bancs', 'bench'),
        ('osm', 'mupi', 'mupi'), ('osm', 'publicite', 'mupi'), ('osm', 'colonnes_morris', 'column'),
        ('osm', 'horloges', 'board'), ('osm', 'armoires_techniques', 'cabinet'), ('osm', 'blocs', 'block'),
        ('mob', 'stations_taxi', 'taxi'), ('osm', 'stations_taxi', 'taxi'),
        ('mob', 'silos_verre', 'silo'), ('osm', 'points_recyclage', 'silo'),
        ('osm', 'bouches_incendie', 'hydrant'), ('osm', 'potelets', 'bollard'),
        ('osm', 'cameras', 'camera'), ('osm', 'distributeurs', 'meter'),
        ('osm', 'defibrillateurs', 'aed'), ('osm', 'stationnement_trottinettes', 'scooters'),
        ('mob', 'aires_livraison', 'delivery'), ('mob', 'conteneurs_textile', 'textile'),
        ('mob', 'stationnement_2rm', 'motoposts'),
    ]
    street = {'mob': [], 'osm': []}
    kept = []
    for src, cat, kind in STREET:
        for o in (mob if src == 'mob' else osm['objets']).get(cat, []):
            if 'x' not in o:
                continue
            u, v = uv(o['x'], o['z'])
            s, t = to_st(q, u, v)
            if not (-0.12 < s < 1.12 and -0.12 < t < 1.12) or inside(s, t):
                continue
            k = kind or ('shelter' if (o.get('famillemobilier') or '').startswith('Abri') else 'mupi')
            # (of the motorbike stands, the posts: the hoops are the racks')
            if k == 'motoposts' and 'otelet' not in (o.get('mobilier2rm') or ''):
                continue
            # (of the vending machines, the parking meters: ref H...)
            if k == 'meter' and not (o.get('ref') or '').startswith('H'):
                continue
            if k == 'camera':
                try:
                    if float(o.get('height')) < 3:
                        continue  # (a shop's own, on its front)
                except (TypeError, ValueError):
                    pass
            # (the clocks round the square are those of the stops'
            # realtime passenger information boards)
            if k == 'board' and not any(w in (o.get('support') or '') for w in ('realtime', 'departures_board')):
                continue
            # (a defibrillator mapped inside a building is that building's
            # own, indoors)
            if k == 'aed' and code(u, v) == 3:
                continue
            d, nx, nz = kerb(o['x'], o['z'])
            if d > 8:
                continue
            # the same item from the other source, or a stop's pole or an
            # advertising panel that belongs to a shelter
            gap = 4.0 if k in ('stop', 'taxi') else 2.5
            same = [it for kk, a, b, it in kept if np.hypot(u - a, v - b) < gap and (kk == k or (k in ('stop', 'mupi') and kk == 'shelter'))]
            if same:
                if k == 'camera':
                    same[0]['c'] = same[0].get('c', 1) + 1  # one more on that mast
                continue
            fu, fv = np.array([nx, nz]) @ U, np.array([nx, nz]) @ V
            it = {'k': k, 's': r4(s), 't': r4(t), 'd': round(d, 1), 'n': game_ry(u, v, fu, fv)}
            kept.append((k, u, v, it))
            if k == 'camera':
                it['c'] = 1
                if on_lamp(u, v):
                    it['lamp'] = 1
            if k == 'bench' and o.get('ry') is not None:
                it['r'] = game_ry(u, v, *heading(o['ry']))
            if k == 'rack':
                it['c'] = int(o.get('capacite') or 6)
            # A delivery bay: its length, places and hours (None: at all
            # hours); the posts of a motorbike bay: how many.
            if k == 'delivery':
                it['l'] = int(o.get('longueur') or 10)
                it['c'] = int(o.get('nb_places') or 2)
                it['h'] = delivery_hours(o.get('horaires'))
            if k == 'motoposts':
                it['c'] = int(o.get('nbarceaux') or 2)
            name = o.get('nom_abri') or o.get('nom') or o.get('name')
            if name and k in ('shelter', 'stop', 'taxi'):
                it['name'] = name
            street[src].append(it)
    for lst in street.values():
        lst.sort(key=lambda o: (o['k'], o['t'], o['s']))

    # The Vélo'v stations on the square and by it (the inventory's: name
    # and number of docks).
    velov = []
    for o in mob.get('velov', []):
        s, t = to_st(q, *uv(o['x'], o['z']))
        if -0.15 < s < 1.15 and -0.15 < t < 1.15:
            velov.append({'s': r4(s), 't': r4(t), 'name': o.get('nom'), 'docks': int(o.get('nbbornettes') or 20)})

    # The playground: its equipment (as OpenStreetMap names it), the gates
    # of its two fenced areas and their information panels.
    play = {'items': [], 'gates': [], 'panels': []}
    for o, u, v, s, t in objs('aires_de_jeux'):
        it = {'s': r4(s), 't': r4(t)}
        if o.get('name'):
            it['name'] = o['name']
        play['items'].append(it)
    if play['items']:
        s0, s1 = min(i['s'] for i in play['items']) - 0.03, max(i['s'] for i in play['items']) + 0.03
        t0, t1 = min(i['t'] for i in play['items']) - 0.04, max(i['t'] for i in play['items']) + 0.03
        near = lambda s, t: s0 <= s <= s1 and t0 <= t <= t1
        play['gates'] = [{'s': r4(s), 't': r4(t)} for o, u, v, s, t in objs('portails') if near(s, t)]
        play['panels'] = [{'s': r4(s), 't': r4(t), 'name': o['name']} for o, u, v, s, t in objs('information_touristique')
                          if near(s, t) and 'jeux' in (o.get('name') or '').lower()]
    for k in play.values():
        k.sort(key=lambda o: (o['t'], o['s']))

    # The motorbike parking bays round the square (on the carriageway, by
    # the kerb).
    motos = []
    for o in osm['objets'].get('stationnement_2rm', []):
        s, t = to_st(q, *uv(o['x'], o['z']))
        if -0.12 < s < 1.12 and -0.12 < t < 1.12 and not inside(s, t):
            motos.append({'s': r4(s), 't': r4(t)})

    # The east pavement (about 12 m wide in Lyon, as in the game): its row of
    # plane trees (the inventory's genus, height and crown; the young ones in
    # their corset, a grate where it has one), its lamps, the metro entrance and the TCL lift, each at
    # its place along the side (t) and its distance from the kerb (d).
    def east(x, zz):
        u, v = uv(x, zz)
        s, t = to_st(q, u, v)
        if not (1.0 < s < 1.09 and 0 < t < 1):
            return None
        d, nx, nz = kerb(x, zz)
        if np.array([nx, nz]) @ U < 0.5 or d > 12:
            return None  # (the item is not on the buildings' side of its kerb)
        return u, v, t, d
    walk = {'trees': [], 'metro': []}
    walk_osm = {'lamps': [], 'lift': []}
    # (The inventory's trees there stand about 2 m off the trunks the PCRS
    # survey measured, some of them on the kerb: each takes its surveyed
    # trunk within 5 m, the others the row's mean shift.)
    arbres = json.load(open(z('arbres.json'), encoding='utf-8'))
    inv = [a for a in arbres if a.get('genre') and a.get('genre') != 'Emplacement libre' and a.get('architecture') != 'Sans arbre' and east(a['x'], a['z'])]
    pcrs = [np.array([a['x'], a['z']]) for a in arbres if a.get('source') == 'pcrs' and east(a['x'], a['z'])]
    pos, shifts, used = [None] * len(inv), [], set()
    pairs = sorted((np.hypot(c[0] - a['x'], c[1] - a['z']), i, j) for i, a in enumerate(inv) for j, c in enumerate(pcrs))
    for dist, i, j in pairs:
        if dist < 5 and pos[i] is None and j not in used:
            used.add(j)
            pos[i] = pcrs[j]
            shifts.append(pcrs[j] - np.array([inv[i]['x'], inv[i]['z']]))
    mean = np.mean(shifts, axis=0) if shifts else np.zeros(2)
    for a, p in zip(inv, pos):
        x, zz = p if p is not None else np.array([a['x'], a['z']]) + mean
        e = east(x, zz)
        if e:
            tr = {'t': r4(e[2]), 'd': round(e[3], 1), 'g': a['genre'], 'h': a.get('hauteur') or 0, 'c': a.get('couronne') or 0}
            grille = a.get('grille') or ''
            if 'Corset' in grille:
                tr['corset'] = 1
            if 'Grille' in grille:
                tr['grate'] = 1  # (the others stand in a pit of bare soil)
            walk['trees'].append(tr)
    for o in mob.get('acces_metro', []):
        e = east(o['x'], o['z'])
        if e:
            m = {'t': r4(e[2]), 'd': round(e[3], 1)}
            if o.get('ry') is not None:
                m['r'] = game_ry(e[0], e[1], *heading(o['ry']))
            walk['metro'].append(m)
    for kind, cat in (('lamps', 'lampadaires'), ('lift', 'ascenseurs')):
        for o in osm['objets'].get(cat, []):
            e = east(o['x'], o['z'])
            if e:
                walk_osm[kind].append({'t': r4(e[2]), 'd': round(e[3], 1)})
    for k in list(walk.values()) + list(walk_osm.values()):
        k.sort(key=lambda o: o['t'])

    quad = [[round(float(c), 1) for c in p] for p in q]
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump({
            'licence': 'Licence Ouverte 2.0', 'credit': 'Métropole de Lyon, SYTRAL Mobilités, IGN',
            'source': 'tools/city/web_bellecour_place.py, from arbres.json, sol.png, batiments.json, mobilier.json and voirie.json of assets/geo/lyon-reel/presqu-ile',
            'quad': quad, 'grid': [COLS, ROWS], 'trees': trees, 'lawn': lawn, 'pavilion': pav, 'buildings': buildings,
            'street': street['mob'], 'velov': velov, 'walk': walk,
        }, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    with open(args.osm, 'w', encoding='utf-8') as f:
        json.dump({
            'licence': 'ODbL 1.0', 'credit': '© OpenStreetMap contributors',
            'copyright': 'https://www.openstreetmap.org/copyright',
            'source': 'tools/city/web_bellecour_place.py, from the objets of assets/geo/lyon-reel/presqu-ile/osm.json',
            'statue': statue, 'column': column, 'lamps': lamps, 'metro': metro,
            'benches': benches, 'furniture': furniture, 'kiosks': kiosks, 'flags': flags, 'playground': play,
            'signals': signals, 'street': street['osm'], 'motos': motos, 'walk': walk_osm,
        }, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(f'quad {quad}\n{len(trees)} trees, {len(lawn)} lawn runs, pavilion {pav}\nstatue {statue}, column {column}, {len(lamps)} lamps, {len(metro)} metro entrances, {len(benches)} benches ({sum(1 for b in benches if b.get('k'))} stone), {len(furniture)} other, {len(buildings)} buildings, {len(kiosks)} kiosks, {len(flags)} flags, playground {len(play['items'])} items {len(play['gates'])} gates {len(play['panels'])} panels, {len(signals)} traffic lights at {len(nodes)} crossings\nround the square {len(street['mob'])} + {len(street['osm'])} street items, {len(velov)} bike share stations, {len(motos)} motorbike bays\neast pavement {len(walk['trees'])} trees, {len(walk_osm['lamps'])} lamps, {len(walk['metro'])} metro entrances, {len(walk_osm['lift'])} lifts\n-> {args.out}, {args.osm}')


if __name__ == '__main__':
    main()
