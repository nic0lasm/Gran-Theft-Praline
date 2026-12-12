#!/usr/bin/env python3
"""The real streets of the rue de la République slice: their ground, trees,
lamps and street furniture.

The web game (web/) is built round the IGN BD TOPO slice of rue de la
République, in the slice's own frame (see web_shops.py: x_game = x_real -
166.55, z_game = z_real - 36.35). Its roads were the IGN carriageway axes
widened across the street, leaving 3 m pavements everywhere: rue de la
République, a pedestrian street, was a road. This script takes, over the
game's whole zone (web_zone.py: the Presqu'île from the Cordeliers to Ainay,
on its playable land; place Bellecour's own things are bellecour.js's):

  - the ground of the Métropole's road survey (sol.png of web_export.py, 1 m
    cells): carriageway (with the bus and cycle lanes), pavement and
    pedestrian ground, lawns and beds, buildings, as runs of cells on the
    game's 1 m grid;
  - the trees of the Métropole's tree inventory (arbres.json): genus,
    height, crown, a grate when it has one, each moved onto the trunk the
    PCRS survey measured within 5 m of it; the surveyed trunks the
    inventory does not hold (generic broadleaves); the empty pits and the
    stumps (pits only);
  - the street furniture of the Métropole's inventory (mobilier.json): bins,
    bike hoops, advertising panels and bus shelters, the TCL stops' poles,
    glass bins, textile containers, drinking fountains, public toilets, taxi
    ranks, and the Vélo'v stations (name, docks);
  - the small public equipment: the inventory's textile containers,
    delivery bays (length, places, hours), motorbike bays and their posts,
    defibrillators out of doors; OpenStreetMap's defibrillators, e-scooter
    bays, post boxes and motorbike bays (a defibrillator or a post box
    mapped a few metres into a building is on its front);
  - the stair wells of the metro: the Métropole's metro accesses (each at
    the top of its stairs) with the steps and low walls its road survey
    (voirie.json marches) draws round them: the box of the well, the way
    down, the stair and escalator lanes across it;
  - from OpenStreetMap (osm.json): the traffic lights, pole by pole; the
    street lamps (standing ones, and
    apart those fixed on a wall; the lights set in the ground are left
    out), the benches (heading, stone or not), and
    what the inventory does not hold: bollards, fire hydrants, telecom
    cabinets, Morris columns, parking meters (vending machines ref H...),
    video surveillance cameras (3 m up or more; on a lamp post within a
    metre: lamp; against a wall: wall, with their height), the metro's dry
    riser inlets, the TCL lifts down to the metro, the stops' passenger
    information boards (their clocks), and bins, hoops,
    panels, glass bins and fountains the inventory misses (an item a few
    metres from the inventory's own of the same kind is the same);
  - the monuments (OpenStreetMap): the busts (name, inscription), the
    memorial plaques on the wall they are mapped against, the mark set in
    the paving by one of them (Carnot's red slab), the heritage panels.

Outputs (game frame, metres):
  web/src/world/sliceStreet.json (Licence Ouverte 2.0, Métropole de Lyon,
    IGN): ground {x0, z0, w, h, rows}, each row a run-length string of
    codes r (carriageway), w (pavement, pedestrian), g (lawn, bed), b
    (building), x (off the playable land: the far banks and the bridges), q
    (water), p (the gravel of place Bellecour), n (nothing known: rails)
    from x0, one per 1 m row
    from z0; trees [{x, z, g genus, h height, c crown, gr 1 with a grate}],
    pits [{x, z}], street [{k kind, x, z, c? capacity, name?}], velov
    [{x, z, docks, name}], metro [{x, z the top of the stairs (the middle
    of the well's open end), r the way down, l length, w width, lanes [{o0,
    o1 across from the middle line, e 1 an escalator}], name}], kit [{k
    textile, delivery (l length, c places, h [from, to] hours or None),
    motoposts (c posts, w 1 on the pavement), aed (wall 1 on a front), x,
    z}], motos [{x, z, l length}].
  web/src/world/osmSliceStreet.json (ODbL 1.0, © OpenStreetMap
    contributors): lamps [{x, z}], wallLamps [{x, z}], benches [{x, z, r?, k 1 for stone}],
    street (as above; cameras with c count, lamp 1, wall height y),
    crossings [{a, b}] (the kerbs of the marked crossings without lights),
    lifts [{x, z, ref, name}] (the TCL lifts), kit (aed, scooters, postbox,
    as above), motos [{x, z}], busts [{x, z, r facing, name, t
    inscription, m material}], plaques [{t, m, x, z on the wall, nx, nz its
    normal, r0, r1 the run of wall round it}], slabs [{x, z}], panels [{x,
    z, name, t?, m?}],
    signals [{x, z, r the way of the cars it stops, n crossing, j 1 at a
    junction, l 1 on the left kerb of a one-way street}].

A bench's heading (r): 0 faces +z, pi/2 faces +x, as in the data. The
other items face the nearest carriageway in the game.

Usage (from tools/city):
  python3 web_slice_street.py --zone <folder of web_export.py>
"""

import argparse
import json
import os

import numpy as np
from PIL import Image, ImageDraw

from web_bellecour_place import delivery_hours
from web_plates import read_walls, seg_foot
from web_shops import GLB, ROOFS, read_survey_walls, wall_extent
from web_zone import DX, DZ, ZONE, dump_json, fourviere_mask, in_square, land, vieux_mask
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
OUT = '../../web/src/world/sliceStreet.json'
OUT_OSM = '../../web/src/world/osmSliceStreet.json'
# The game's zone (whole 1 m cells of its grid) and frame, its playable
# land and place Bellecour (web_zone.py).
X0, X1, Z0, Z1 = ZONE
ROAD = {1, 8, 9, 16, 17}       # road, bridge, tram, bus, cycle
WALK = {2, 6, 7, 11, 12, 15, 18, 19}  # sidewalk, gravel, pedestrian, courtyard, quay, steps, footbridges
GREEN = {5, 13, 14}            # lawn, park, island
BUILDING = {3}
WATER = {4}
DECKS = {8, 18, 19}            # bridge, footbridge, bridge sidewalk
HILL_WALK = 4.0                # (hill_ground)


def r2(v):
    return round(float(v), 2)


def hill_ground(G, zone_dir, sol, sx0, sz0):
    """The hill of Fourvière's open ground (web_hill_ground.py, verdure.json):
    its pavement and courtyard cells more than HILL_WALK m from a
    carriageway, a pedestrian street or steps of the survey become green
    unless a paved area of OpenStreetMap holds them (squares, the
    esplanade, car parks, the Roman theatres), and its footways, paths and
    steps are laid across the green."""
    path = os.path.join(zone_dir, 'verdure.json')
    if not os.path.exists(path):
        return
    ver = json.load(open(path, encoding='utf-8'))
    fv = fourviere_mask(zone_dir)
    h, w = G.shape

    def raster(rings=(), lines=()):
        im = Image.new('L', (w, h), 0)
        d = ImageDraw.Draw(im)
        for ring in rings:
            d.polygon([(x + DX - X0, z + DZ - Z0) for x, z in ring], fill=1)
        for width, pts in lines:
            d.line([(x + DX - X0, z + DZ - Z0) for x, z in pts], fill=1, width=max(1, int(round(width))))
        return np.array(im, bool)

    # The survey's own ways on the hill: carriageways, pedestrian streets, steps.
    codes = np.zeros(G.shape, np.uint8)
    zz, xx = np.mgrid[Z0:Z1, X0:X1]
    c, r = np.floor(xx + 0.5 - DX - sx0).astype(int), np.floor(zz + 0.5 - DZ - sz0).astype(int)
    ok = (r >= 0) & (r < sol.shape[0]) & (c >= 0) & (c < sol.shape[1])
    codes[ok] = sol[r[ok], c[ok]]
    ways = (G == 'r') | np.isin(codes, [7, 15])
    far = ndimage.distance_transform_edt(~ways) > HILL_WALK
    soft = fv & far & np.isin(codes, [2, 11]) & (G == 'w')
    paved = raster(ver['paved'])
    G[soft & ~paved] = 'g'
    paths = raster(lines=ver['paths'])
    G[fv & paths & (G == 'g')] = 'w'


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--zone', required=True, help='folder of web_export.py (sol.png, sol.json, arbres.json, mobilier.json, osm.json, voirie.json)')
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--osm', default=OUT_OSM)
    args = ap.parse_args()
    z = lambda name: os.path.join(args.zone, name)

    # ---- Ground -----------------------------------------------------------
    meta = json.load(open(z('sol.json'), encoding='utf-8'))
    sol = np.array(Image.open(z('sol.png')))
    sx0, sz0 = meta['x0'], meta['z0']

    def code(xr, zr):
        c, r = int(np.floor(xr - sx0)), int(np.floor(zr - sz0))
        if 0 <= r < sol.shape[0] and 0 <= c < sol.shape[1]:
            return int(sol[r, c])
        return 0

    def letter(c):
        if c in WATER:
            return 'q'
        if c in ROAD:
            return 'r'
        if c in WALK:
            return 'w'
        if c in GREEN:
            return 'g'
        if c in BUILDING:
            return 'b'
        return 'n'

    # Off the playable land (the far banks, the bridges): x, unless water. On place Bellecour: p for its gravel (the square's own
    # ground in the game), g for its lawns. On the bridges of the Saône
    # (playable since Vieux Lyon is): d, f.
    L = land(args.zone)
    grid = []
    for gz in range(Z0, Z1):
        cells = []
        for gx in range(X0, X1):
            c = letter(code(gx + 0.5 - DX, gz + 0.5 - DZ))
            if not L[gz - Z0, gx - X0]:
                c = 'q' if c == 'q' else 'x'
            elif c == 'w' and code(gx + 0.5 - DX, gz + 0.5 - DZ) == 6 and in_square(gx + 0.5, gz + 0.5, -3):
                c = 'p'
            elif code(gx + 0.5 - DX, gz + 0.5 - DZ) in DECKS:
                # (the deck of a bridge of the Saône: d its carriageway, f its
                # footways and the footbridges; the game draws them over the water)
                c = 'd' if c == 'r' else 'f'
            cells.append(c)
        grid.append(cells)
    # In Vieux Lyon the survey's kerbs have gaps, which leave the edges of
    # the carriageways ragged (1 m teeth): a 5 m majority between road and
    # pavement there.
    G = np.array(grid)
    vl = vieux_mask(args.zone)
    soft = (G == 'r') | (G == 'w')
    road = ndimage.median_filter((G == 'r').astype(np.uint8), size=5).astype(bool)
    fix = vl & soft
    G[fix & road] = 'r'
    G[fix & ~road] = 'w'
    hill_ground(G, args.zone, sol, sx0, sz0)
    rows = []
    for cells in G:
        out, k = [], 0
        while k < len(cells):
            j = k
            while j < len(cells) and cells[j] == cells[k]:
                j += 1
            out.append(f'{cells[k]}{j - k}')
            k = j
        rows.append(''.join(out))
    ground = {'x0': X0, 'z0': Z0, 'w': X1 - X0, 'h': Z1 - Z0, 'rows': rows}

    def inside(x, zz, m=0):
        # (in the zone, on its land, off place Bellecour: bellecour.js
        # builds the square's own trees, lamps, benches and furniture)
        if not (X0 + m <= x < X1 - m and Z0 + m <= zz < Z1 - m):
            return False
        i, j = int(np.floor(zz - Z0)), int(np.floor(x - X0))
        return bool(L[i, j]) and not in_square(x, zz, 1.5)

    def game(o):
        return o['x'] + DX, o['z'] + DZ

    def ground_at(x, zz):
        return letter(code(x - DX, zz - DZ))

    # ---- Trees ------------------------------------------------------------
    arbres = json.load(open(z('arbres.json'), encoding='utf-8'))
    inv = [a for a in arbres if a.get('genre') and a.get('genre') not in ('Emplacement libre', 'Souche')
           and a.get('architecture') != 'Sans arbre' and inside(*game(a))]
    pits = [a for a in arbres if a.get('genre') in ('Emplacement libre', 'Souche') and inside(*game(a))]
    pcrs = [np.array(game(a)) for a in arbres if a.get('source') == 'pcrs' and inside(*game(a))]
    pos, used = [None] * len(inv), set()
    pairs = sorted((np.hypot(c[0] - game(a)[0], c[1] - game(a)[1]), i, j) for i, a in enumerate(inv) for j, c in enumerate(pcrs))
    for dist, i, j in pairs:
        if dist < 5 and pos[i] is None and j not in used:
            used.add(j)
            pos[i] = pcrs[j]
    trees = []
    for a, p in zip(inv, pos):
        x, zz = p if p is not None else game(a)
        tr = {'x': r2(x), 'z': r2(zz), 'g': a['genre'], 'h': a.get('hauteur') or 0, 'c': a.get('couronne') or 0}
        if 'Grille' in (a.get('grille') or ''):
            tr['gr'] = 1
        trees.append(tr)
    for j, c in enumerate(pcrs):
        if j in used or ground_at(*c) in ('b', 'x'):
            continue
        trees.append({'x': r2(c[0]), 'z': r2(c[1])})
    # The hill of Fourvière's gardens and woods: the tops of the LiDAR canopy
    # (web_hill_ground.py) on its green ground, away from the trees above.
    vpath = z('verdure.json')
    if os.path.exists(vpath):
        fv = fourviere_mask(args.zone)
        have = np.array([(t['x'], t['z']) for t in trees]) if trees else np.zeros((0, 2))
        for x, zz, h, c in json.load(open(vpath, encoding='utf-8')).get('trees', []):
            gx, gz = x + DX, zz + DZ
            i, j = int(np.floor(gz - Z0)), int(np.floor(gx - X0))
            if not (0 <= i < fv.shape[0] and 0 <= j < fv.shape[1]) or not fv[i, j] or G[i, j] != 'g':
                continue
            if len(have) and np.hypot(have[:, 0] - gx, have[:, 1] - gz).min() < 4:
                continue
            trees.append({'x': r2(gx), 'z': r2(gz), 'h': h, 'c': c})
        # (w: a tree of the hill, the game draws those in wide cells: seen
        # from the Saône, a thousand of them in a few draws)
        for t in trees:
            i, j = int(np.floor(t['z'] - Z0)), int(np.floor(t['x'] - X0))
            if 0 <= i < fv.shape[0] and 0 <= j < fv.shape[1] and fv[i, j]:
                t['w'] = 1
    trees.sort(key=lambda t: (t['z'], t['x']))
    pit_list = sorted(({'x': r2(game(a)[0]), 'z': r2(game(a)[1])} for a in pits), key=lambda t: (t['z'], t['x']))

    # ---- Street furniture ---------------------------------------------------
    mob = json.load(open(z('mobilier.json'), encoding='utf-8'))
    osm_all = json.load(open(z('osm.json'), encoding='utf-8'))
    osm = osm_all['objets']
    lamps_osm = [o for o in osm.get('lampadaires', []) if inside(*game(o))]
    lamp_xz = np.array([game(o) for o in lamps_osm]) if lamps_osm else np.zeros((0, 2))

    def near_lamp(x, zz):
        return len(lamp_xz) and np.hypot(lamp_xz[:, 0] - x, lamp_xz[:, 1] - zz).min() < 1.0

    def against_wall(x, zz):
        # A building cell within 1.5 m of the point.
        for a in np.linspace(0, 2 * np.pi, 12, endpoint=False):
            for d in (0.75, 1.5):
                if ground_at(x + np.sin(a) * d, zz + np.cos(a) * d) == 'b':
                    return True
        return False

    STREET = [
        ('mob', 'abris_et_mupi', None), ('mob', 'arrets_tcl', 'stop'),
        ('mob', 'corbeilles', 'bin'), ('osm', 'corbeilles', 'bin'),
        ('mob', 'arceaux_velo', 'rack'), ('osm', 'arceaux_velo', 'rack'),
        ('osm', 'mupi', 'mupi'), ('osm', 'publicite', 'mupi'), ('osm', 'colonnes_morris', 'column'),
        ('osm', 'armoires_techniques', 'cabinet'),
        ('mob', 'stations_taxi', 'taxi'), ('osm', 'stations_taxi', 'taxi'),
        ('mob', 'silos_verre', 'silo'), ('osm', 'points_recyclage', 'silo'),
        ('mob', 'fontaines_eau_potable', 'fountain'), ('osm', 'fontaines_eau_potable', 'fountain'),
        ('mob', 'toilettes', 'toilet'), ('osm', 'toilettes', 'toilet'),
        ('osm', 'bouches_incendie', 'hydrant'), ('osm', 'potelets', 'bollard'),
        ('osm', 'cameras', 'camera'), ('osm', 'distributeurs', 'meter'),
        ('osm', 'colonnes_seches', 'riser'), ('osm', 'horloges', 'board'), ('osm', 'boites_a_livres', 'books'),
    ]
    street = {'mob': [], 'osm': []}
    kept = []
    for src, cat, kind in STREET:
        for o in (mob if src == 'mob' else osm).get(cat, []):
            if 'x' not in o:
                continue
            x, zz = game(o)
            if not inside(x, zz, 1):
                continue
            k = kind or ('shelter' if (o.get('famillemobilier') or '').startswith('Abri') else 'mupi')
            # (of the vending machines, the parking meters: ref H...)
            if k == 'meter' and not (o.get('ref') or '').startswith('H'):
                continue
            # (of the clocks, those of the stops' realtime passenger
            # information boards; the others are on walls)
            if k == 'board' and not any(w in (o.get('support') or '') for w in ('realtime', 'departures_board')):
                continue
            wall_y = 0
            if k == 'camera':
                try:
                    h = float(o.get('height'))
                except (TypeError, ValueError):
                    h = 4.0
                if h < 3:
                    continue  # (a shop's own, on its front)
                if not near_lamp(x, zz) and (o.get('support') == 'building' or against_wall(x, zz)):
                    wall_y = min(8.0, h)
            # (what stands in a building is that building's own, or a
            # courtyard's)
            if k != 'camera' and ground_at(x, zz) == 'b':
                continue
            # (the two sources place the same bin, hoop or panel a few
            # metres apart)
            gap = {'stop': 4.0, 'taxi': 4.0, 'bin': 8.0, 'rack': 8.0, 'mupi': 6.0, 'silo': 6.0, 'fountain': 12.0, 'toilet': 12.0}.get(k, 2.5)
            same = [it for kk, a, b, it in kept if np.hypot(x - a, zz - b) < gap and (kk == k or (k in ('stop', 'mupi') and kk == 'shelter'))]
            if same:
                if k == 'camera':
                    same[0]['c'] = same[0].get('c', 1) + 1  # one more on that mast
                continue
            it = {'k': k, 'x': r2(x), 'z': r2(zz)}
            if k == 'rack':
                it['c'] = int(o.get('capacite') or o.get('capacity') or 6)
            if k == 'camera':
                it['c'] = 1
                if wall_y:
                    it['y'] = round(wall_y, 1)
                elif near_lamp(x, zz):
                    it['lamp'] = 1
            name = o.get('nom_abri') or o.get('nom') or o.get('name')
            if name and k in ('shelter', 'stop', 'taxi'):
                it['name'] = name.strip()
            kept.append((k, x, zz, it))
            street[src].append(it)
    for lst in street.values():
        lst.sort(key=lambda o: (o['k'], o['z'], o['x']))

    # The stair wells of the metro (the Métropole's metro accesses, each at
    # the top of its stairs, and the steps and low walls of its road
    # survey, voirie.json marches, round it): the well's box from the top
    # along the way down (r, as the benches' headings), its length and
    # width, and the lanes across it (o0, o1 from the box's middle line,
    # e 1 for an escalator: its steps drawn further apart).
    voirie = json.load(open(z('voirie.json'), encoding='utf-8'))
    marches = [np.array(m, float)[:, :2] + (DX, DZ) for m in voirie.get('marches', []) if len(m) >= 2]
    mboxes = [(m.min(0), m.max(0)) for m in marches]
    metro = []
    for o in mob.get('acces_metro', []):
        x, zz = game(o)
        if not inside(x, zz, 1):
            continue
        p = np.array([x, zz])
        # (the survey's lines within 3 m of the access, and those touching
        # them, up to a box of 16 m)
        cl = {i for i, (a, b) in enumerate(mboxes) if np.hypot(*np.maximum(np.maximum(a - p, 0), p - b)) < 3}
        grow = bool(cl)
        while grow:
            grow = False
            lo = np.min([mboxes[i][0] for i in cl], 0)
            hi = np.max([mboxes[i][1] for i in cl], 0)
            for i, (a, b) in enumerate(mboxes):
                if i not in cl and (a < hi + 0.6).all() and (b > lo - 0.6).all() and np.hypot(*(np.maximum(b, hi) - np.minimum(a, lo))) < 16:
                    cl.add(i)
                    grow = True
        feats = [marches[i] for i in cl]
        steps = [m for m in feats if len(m) == 2 and 0.2 < np.hypot(*(m[1] - m[0])) < 4]
        if len(steps) < 3:
            continue
        # The way down: across the steps, from the access into the well.
        ref, acc = None, np.zeros(2)
        for m in steps:
            d = (m[1] - m[0]) / np.linalg.norm(m[1] - m[0])
            ref = d if ref is None else ref
            acc += d if d @ ref >= 0 else -d
        t = acc / np.linalg.norm(acc)
        d = np.array([t[1], -t[0]])
        if (np.mean(np.vstack(feats), 0) - p) @ d < 0:
            d = -d
        t = np.array([-d[1], d[0]])
        pts = np.vstack(feats) - p
        u, w = pts @ d, pts @ t
        u0, u1, w0, w1 = u.min(), u.max(), w.min(), w.max()
        wm = (w0 + w1) / 2
        lanes = []
        for m in steps:
            a = (m - p) @ t
            lo_, hi_ = a.min(), a.max()
            for ln in lanes:
                if min(hi_, ln['hi']) - max(lo_, ln['lo']) > 0.7 * max(hi_ - lo_, ln['hi'] - ln['lo']):
                    ln['u'].append(float(((m - p) @ d).mean()))
                    break
            else:
                lanes.append({'lo': lo_, 'hi': hi_, 'u': [float(((m - p) @ d).mean())]})
        lanes = [ln for ln in lanes if len(ln['u']) >= 3]
        top = p + d * u0 + t * wm
        well = {'x': r2(top[0]), 'z': r2(top[1]), 'r': round(float(np.arctan2(d[0], d[1])), 3), 'l': r2(u1 - u0), 'w': r2(w1 - w0),
                'lanes': [{'o0': r2(ln['lo'] - wm), 'o1': r2(ln['hi'] - wm), **({'e': 1} if np.median(np.diff(sorted(ln['u']))) > 0.33 else {})}
                          for ln in sorted(lanes, key=lambda ln: ln['lo'])],
                'name': o.get('nom') or ''}
        metro.append(well)
    metro.sort(key=lambda o: (o['z'], o['x']))

    velov = []
    for o in mob.get('velov', []):
        x, zz = game(o)
        if inside(x, zz, 1):
            velov.append({'x': r2(x), 'z': r2(zz), 'docks': int(o.get('nbbornettes') or 20), 'name': o.get('nom') or ''})
    velov.sort(key=lambda o: (o['z'], o['x']))

    lamps, wall_lamps = [], []
    for o in lamps_osm:
        # (the lights set in the ground of the garden by Saint-Bonaventure
        # are left out)
        if o.get('lamp_mount') == 'ground' or o.get('height') == '0':
            continue
        x, zz = game(o)
        if 'wall' in (o.get('support') or '') or o.get('lamp_mount') == 'wall':
            wall_lamps.append({'x': r2(x), 'z': r2(zz)})
        elif ground_at(x, zz) != 'b':
            lamps.append({'x': r2(x), 'z': r2(zz)})
    lamps.sort(key=lambda o: (o['z'], o['x']))
    wall_lamps.sort(key=lambda o: (o['z'], o['x']))

    # The traffic lights: one per pole, turned to the cars it stops (r,
    # their way), its crossing's index (n) and kind (j 1 at a junction,
    # else a pedestrian crossing). A pole on the left of the cars it is
    # mapped for stops the other way, but on a one-way street both stop the
    # same cars: the left one is marked l 1.
    feux = osm_all['feux']
    signals, nodes = [], 0
    for o in feux:
        x, zz = game(o)
        if not inside(x, zz, 1):
            continue
        poles = [(f, *game(f)) for f in o.get('feux', [])]
        if not poles:
            continue
        # The street's middle: between the two kerbs' poles (else the node).
        cx, cz = x, zz
        if len(poles) == 2 and np.hypot(poles[0][1] - poles[1][1], poles[0][2] - poles[1][2]) > 4:
            cx, cz = (poles[0][1] + poles[1][1]) / 2, (poles[0][2] + poles[1][2]) / 2
        n = None
        for f, px, pz in poles:
            fx, fz = np.sin(f['sert_cap']), np.cos(f['sert_cap'])
            # Which kerb: right (> 0) or left of the cars it serves.
            side = (px - cx) * -fz + (pz - cz) * fx
            left = side < -1 and bool((o.get('voie') or {}).get('sens_unique'))
            if side < -1 and not left:
                fx, fz = -fx, -fz
            r = round(float(np.arctan2(fx, fz)), 2)
            if any(np.hypot(g['x'] - px, g['z'] - pz) < 3 and abs(((g['r'] - r + np.pi) % (2 * np.pi)) - np.pi) < 0.5 for g in signals):
                continue
            if n is None:
                n, nodes = nodes, nodes + 1
            sg = {'x': r2(px), 'z': r2(pz), 'r': r, 'n': n}
            if left:
                sg['l'] = 1
            if o.get('type') == 'carrefour':
                sg['j'] = 1
            signals.append(sg)

    # The marked pedestrian crossings (OpenStreetMap crossing nodes, with the
    # two kerbs of their street, a and b): the zebras of the uncontrolled
    # ones (the lit ones get theirs from their lights in the game).
    crossings = []
    for o in osm_all.get('passages_pietons', []):
        if not o.get('a') or o.get('type') in ('traffic_signals', 'unmarked') or o.get('marquage') == 'no':
            continue
        if o.get('type') is None and o.get('marquage') is None:
            continue
        ax, az = o['a'][0] + DX, o['a'][1] + DZ
        bx, bz = o['b'][0] + DX, o['b'][1] + DZ
        if not (inside(ax, az) and inside(bx, bz)) or np.hypot(bx - ax, bz - az) < 2:
            continue
        crossings.append({'a': [r2(ax), r2(az)], 'b': [r2(bx), r2(bz)]})

    # The small public equipment (the game's publicKit.js builds it): the
    # textile containers, the delivery bays (length, places, hours: None at
    # all hours) and the posts of the motorbike bays (how many) of the
    # inventory; the defibrillators out of doors (both sources: the
    # inventory says where they are, OpenStreetMap whether on a wall), the
    # e-scooter bays and the post boxes of OpenStreetMap. And the
    # motorbike bays, for the game's parked scooters (both sources).
    kit = {'mob': [], 'osm': []}
    KIT = [
        ('mob', 'conteneurs_textile', 'textile'), ('mob', 'aires_livraison', 'delivery'),
        ('mob', 'stationnement_2rm', 'motoposts'), ('mob', 'defibrillateurs', 'aed'), ('osm', 'defibrillateurs', 'aed'),
        ('osm', 'stationnement_trottinettes', 'scooters'), ('osm', 'boites_aux_lettres', 'postbox'),
    ]
    kept_kit = []
    for src, cat, k in KIT:
        for o in (mob if src == 'mob' else osm).get(cat, []):
            if 'x' not in o:
                continue
            x, zz = game(o)
            if not inside(x, zz, 1):
                continue
            if k == 'motoposts' and 'otelet' not in (o.get('mobilier2rm') or ''):
                continue  # (hoops and the like: the racks')
            # (a defibrillator or a post box mapped on a building is on its
            # front when the inventory says it is out of doors or
            # OpenStreetMap that it is on a wall (a post box always), the
            # pavement within 4.5 m (a porch, an arcade); else it is indoors)
            on_wall = (o.get('support') or '') == 'wall'
            if k in ('aed', 'postbox') and ground_at(x, zz) == 'b':
                outdoors = o.get('accesenviront') == 'Extérieur' or on_wall or k == 'postbox'
                if not outdoors or not any(ground_at(x + np.sin(a) * d, zz + np.cos(a) * d) != 'b'
                                           for a in np.linspace(0, 2 * np.pi, 16, endpoint=False) for d in (0.75, 1.5, 2.25, 3.0, 3.75, 4.5)):
                    continue
                on_wall = True
            elif k == 'aed' and o.get('accesenviront') == 'Intérieur':
                continue
            elif k not in ('delivery', 'motoposts') and ground_at(x, zz) == 'b':
                continue
            gap = {'aed': 15.0, 'postbox': 4.0}.get(k, 3.0)
            if any(kk == k and np.hypot(x - a, zz - b) < gap for kk, a, b in kept_kit):
                continue
            kept_kit.append((k, x, zz))
            it = {'k': k, 'x': r2(x), 'z': r2(zz)}
            if k == 'delivery':
                it['l'] = int(o.get('longueur') or 10)
                it['c'] = int(o.get('nb_places') or 2)
                it['h'] = delivery_hours(o.get('horaires'))
            if k == 'motoposts':
                it['c'] = int(o.get('nbarceaux') or 2)
                if o.get('localisation') == 'Sur trottoir':
                    it['w'] = 1
            if on_wall:
                it['wall'] = 1
            kit[src].append(it)
    for lst in kit.values():
        lst.sort(key=lambda o: (o['k'], o['z'], o['x']))
    motos = {'mob': [], 'osm': []}
    for src, cat in (('mob', 'places_moto'), ('osm', 'stationnement_2rm')):
        for o in (mob if src == 'mob' else osm).get(cat, []):
            if 'x' not in o:
                continue
            x, zz = game(o)
            if not inside(x, zz, 1) or any(np.hypot(x - m['x'], zz - m['z']) < 6 for m in motos['mob'] + motos['osm']):
                continue
            m = {'x': r2(x), 'z': r2(zz)}
            if o.get('longueur'):
                m['l'] = int(o['longueur'])
            motos[src].append(m)

    # The TCL lifts down to the metro (OpenStreetMap, with their TCL number).
    lifts = []
    for o in osm.get('ascenseurs', []):
        x, zz = game(o)
        if inside(x, zz, 2) and 'TCL' in (o.get('ref') or ''):
            lifts.append({'x': r2(x), 'z': r2(zz), 'ref': o['ref'], 'name': o.get('name') or ''})

    # The monuments (OpenStreetMap): the busts on their pedestals (name,
    # inscription, material, facing away from the building they stand
    # before); the memorial plaques with their inscription on the wall
    # within 2 m of them (snapped to it, with the run of wall round them,
    # as the house numbers of web_plates.py; those mapped further into a
    # building are in its courtyard or hall); a memorial node with nothing
    # else on the pavement within 5 m of a plaque: the mark set in the
    # paving where the event took place (Carnot's red slab, rue de la
    # République); the heritage panels with a title (and their text where
    # OpenStreetMap has it), not the fire hydrants' plates on sign posts.
    walls = np.vstack([read_walls(os.path.join(ROOT, GLB)), read_survey_walls(os.path.join(ROOT, ROOFS))])

    def wall_near(x, zz):
        d, px, pz = seg_foot(walls, x, zz)
        i = int(np.argmin(d))
        return d[i], px[i], pz[i], walls[i, 4], walls[i, 5]

    monuments = {'busts': [], 'plaques': [], 'slabs': [], 'panels': []}
    for o in osm.get('oeuvres', []):
        x, zz = game(o)
        if not inside(x, zz, 2) or o.get('artwork_type') != 'bust' or ground_at(x, zz) == 'b':
            continue
        d, px, pz, nx, nz = wall_near(x, zz)
        monuments['busts'].append({'x': r2(x), 'z': r2(zz), 'r': round(float(np.arctan2(nx, nz)), 3), 'name': o.get('name') or '',
                                   't': o.get('inscription') or '', 'm': o.get('material') or 'stone'})
    bare = []
    for o in osm.get('memoriaux', []):
        x, zz = game(o)
        if not inside(x, zz, 2):
            continue
        if not o.get('inscription'):
            if not set(o) - {'x', 'z', 'y', 'osm', 'ry'} and ground_at(x, zz) == 'w':
                bare.append((x, zz))
            continue
        d, px, pz, nx, nz = wall_near(x, zz)
        if d > 2:
            continue
        r0, r1 = wall_extent(walls, px, pz, nx, nz)
        monuments['plaques'].append({'t': o['inscription'], 'm': o.get('material') or 'stone', 'x': r2(px), 'z': r2(pz),
                                     'nx': round(float(nx), 3), 'nz': round(float(nz), 3), 'r0': r2(r0), 'r1': r2(r1)})
    for x, zz in bare:
        if any(np.hypot(x - p['x'], zz - p['z']) < 5 for p in monuments['plaques']):
            monuments['slabs'].append({'x': r2(x), 'z': r2(zz)})
    for o in osm.get('information_touristique', []):
        x, zz = game(o)
        if not inside(x, zz, 2) or not o.get('name') or 'traffic_sign' in (o.get('support') or ''):
            continue
        d, px, pz, nx, nz = wall_near(x, zz)
        if o.get('support') in ('wall', 'building') and d > 2:
            continue
        pn = {'x': r2(x), 'z': r2(zz), 'name': o['name'].strip()}
        if o.get('inscription'):
            pn['t'] = o['inscription']
        if o.get('material'):
            pn['m'] = o['material']
        monuments['panels'].append(pn)

    benches = []
    for o in osm.get('bancs', []):
        x, zz = game(o)
        if not inside(x, zz, 1) or ground_at(x, zz) == 'b':
            continue
        b = {'x': r2(x), 'z': r2(zz)}
        if o.get('ry') is not None:
            b['r'] = round(float(o['ry']), 2)
        if 'stone' in (o.get('material') or '') and o.get('backrest') != 'yes':
            b['k'] = 1
        benches.append(b)
    benches.sort(key=lambda o: (o['z'], o['x']))

    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump({
            'licence': 'Licence Ouverte 2.0', 'credit': 'Métropole de Lyon, IGN',
            'source': 'tools/city/web_slice_street.py, from sol.png, arbres.json and mobilier.json of assets/geo/lyon-reel/presqu-ile',
            'ground': ground, 'trees': trees, 'pits': pit_list, 'street': street['mob'], 'velov': velov, 'metro': metro,
            'kit': kit['mob'], 'motos': motos['mob'],
        }, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    with open(args.osm, 'w', encoding='utf-8') as f:
        dump_json({
            'licence': 'ODbL 1.0', 'credit': '© OpenStreetMap contributors',
            'copyright': 'https://www.openstreetmap.org/copyright',
            'source': 'tools/city/web_slice_street.py, from the objets of assets/geo/lyon-reel/presqu-ile/osm.json',
            'lamps': lamps, 'wallLamps': wall_lamps, 'benches': benches, 'street': street['osm'], 'signals': signals,
            'crossings': crossings, 'lifts': lifts, 'kit': kit['osm'], 'motos': motos['osm'], **monuments,
        }, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    kinds = {}
    for lst in street.values():
        for it in lst:
            kinds[it['k']] = kinds.get(it['k'], 0) + 1
    print(f'ground {ground["w"]} x {ground["h"]}, {sum(len(r) for r in rows)} chars\n'
          f'{len(trees)} trees ({sum(1 for t in trees if "g" in t)} of the inventory), {len(pit_list)} pits, {len(lamps)} lamps (+ {len(wall_lamps)} on walls), {len(benches)} benches '
          f'({sum(1 for b in benches if b.get("k"))} stone), {len(velov)} Vélo\'v, {len(signals)} traffic lights at {nodes} crossings, {len(crossings)} zebras without lights, {len(metro)} metro wells, {len(lifts)} TCL lifts, {len(motos['mob']) + len(motos['osm'])} motorbike bays\n'
          f'monuments {[(k, len(v)) for k, v in monuments.items()]}\nstreet {kinds}\nkit {[(k, sum(1 for lst in kit.values() for it in lst if it['k'] == k)) for k in dict.fromkeys(kk for _, _, kk in KIT)]}\n-> {args.out}, {args.osm}')


if __name__ == '__main__':
    main()
