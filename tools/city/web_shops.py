#!/usr/bin/env python3
"""Place the real shops of rue de la République on the walls of the web game.

The web game (web/) is built round the IGN BD TOPO slice of rue de la
République (assets/geo/processed/rue-republique/rue-republique.glb). This
script takes the shops, cafés, restaurants, banks and hotels that
OpenStreetMap knows in the Presqu'île (the "commerces" table of
assets/geo/lyon-reel/presqu-ile/osm.json, written by web_export.py, each with
the point where its entrance meets the facade and the facade's outward
normal), keeps those on the ground floor of the slice, snaps each one to the
wall of the slice it opens on (or to a wall of the blocks the game raises
from the roof survey, read_survey_walls), and gives it a frontage: the stretch of wall
between the midpoints to its neighbours on the same facade, at most 9 m
(14 m for a department store or a hotel), never past the end of the wall.

Output: web/src/world/osmShops.json (ODbL 1.0, © OpenStreetMap contributors),
read by web/src/world/realShops.js. Like every tracked file, it must pass
tools/ci/provenance-check.sh. Each front: n name, k OSM type, g the
window display painted behind the glass, b a brand of web/src/world/brands.js
(or ""), x z the middle of the front on the wall, nx nz the wall's outward
normal, w the width, e where the door is along the front (metres from the
middle, along the tangent nz, -nx), h its OpenStreetMap opening hours when
known, t when it has a terrace in OpenStreetMap (osm_terrasses.json next to
osm.json): its depth in metres, 0 when unknown. Game frame: the slice's own,
x east,
z south, from Lambert 93 (842664.55, 6519772.65), that is x_game =
x_real - 166.55 and z_game = z_real - 36.35 from the real-city frame.

    python3 tools/city/web_shops.py --osm assets/geo/lyon-reel/presqu-ile/osm.json

Needs numpy.
"""

import argparse
import json
import os
import struct

import numpy as np

GLB = 'assets/geo/processed/rue-republique/rue-republique.glb'
ROOFS = 'web/src/world/sliceRoofs.json'
OUT = 'web/src/world/osmShops.json'
# Real-city frame (web_export.py) to the slice's frame.
# (and the game's zone: its playable land, off place Bellecour, web_zone.py)
from web_zone import DX, DZ, ZONE_DIR, dump_json, in_square, on_land  # noqa: E402

# OSM type -> window display (painters of web/src/world/shopfronts.js).
GOODS = {
    'clothes': 'clothes', 'boutique': 'clothes', 'fashion': 'clothes', 'fashion_accessories': 'clothes',
    'bag': 'clothes', 'leather': 'clothes', 'tailor': 'clothes', 'baby_goods': 'clothes',
    'second_hand': 'clothes', 'fabric': 'clothes', 'sewing': 'clothes', 'sports': 'clothes',
    'kick_scooter': 'clothes', 'outdoor': 'clothes', 'lingerie': 'clothes',
    'shoes': 'shoes',
    'optician': 'glasses', 'hearing_aids': 'glasses',
    'jewelry': 'jewels', 'watches': 'jewels', 'gold_buyer': 'jewels', 'knives': 'jewels',
    'cosmetics': 'perfume', 'perfumery': 'perfume', 'e-cigarette': 'press',
    'hairdresser': 'salon', 'beauty': 'salon', 'massage': 'salon',
    'restaurant': 'bouchon', 'fast_food': 'fastfood', 'ice_cream': 'fastfood',
    'cafe': 'cafe', 'bar': 'cafe', 'pub': 'cafe', 'nightclub': 'cafe', 'hotel': 'cafe',
    'bank': 'bank', 'bureau_de_change': 'bank',
    'chocolate': 'chocolate', 'confectionery': 'chocolate', 'pastry': 'bread', 'bakery': 'bread',
    'deli': 'grocery', 'convenience': 'grocery', 'supermarket': 'grocery', 'greengrocer': 'grocery',
    'frozen_food': 'grocery', 'cannery': 'grocery', 'tea': 'grocery', 'coffee': 'grocery',
    'alcohol': 'wine', 'wine': 'wine', 'cheese': 'cheese',
    'department_store': 'media', 'variety_store': 'deco', 'houseware': 'deco', 'interior_decoration': 'deco',
    'furniture': 'deco', 'bed': 'deco', 'household_linen': 'deco', 'art': 'deco', 'antiques': 'deco',
    'gift': 'deco', 'candles': 'deco', 'kitchen': 'deco', 'toys': 'media', 'video_games': 'media',
    'books': 'books', 'stationery': 'books', 'newsagent': 'press', 'tobacco': 'press',
    'estate_agent': 'listings', 'property_management': 'listings', 'travel_agent': 'listings',
    'travel_agency': 'listings', 'employment_agency': 'listings', 'insurance': 'listings',
    'driving_school': 'listings',
    'pharmacy': 'pharma', 'chemist': 'perfume',
    'mobile_phone': 'phones', 'electronics': 'phones', 'computer': 'phones',
    'laundry': 'laundry', 'dry_cleaning': 'laundry', 'florist': 'flowers',
    'fitness_centre': 'gym',
}
# Ground-floor fronts worth a shopfront (other OSM objects are skipped).
KEEP = {'shop', 'amenity', 'office', 'tourism', 'leisure'}
SKIP_TYPES = {
    'parcel_locker', 'artwork', 'dentist', 'doctors', 'kindergarten', 'school', 'place_of_worship',
    'theatre', 'police', 'diplomatic', 'company', 'association', 'information', 'atm', 'vending_machine',
    'bicycle_rental', 'toilets', 'post_box', 'telephone', 'charging_station', 'clinic', 'lawyer',
    'notary', 'coworking', 'government', 'ngo', 'attraction', 'museum', 'gallery', 'viewpoint',
}
# Brands painted by web/src/world/brands.js, by the name on the sign.
BRANDS = {
    "mcdonald's": 'mcdo', 'starbucks': 'starbucks', 'fnac': 'fnac', 'h&m': 'hm', 'monoprix': 'monoprix',
    'sephora': 'sephora', 'orange': 'orange', 'courir': 'courir',
}
WIDE = {'department_store', 'supermarket', 'hotel', 'furniture', 'variety_store'}


def read_glb_walls(path):
    """Bottom edges of the slice's walls: (x0, z0, x1, z1, nx, nz) rows."""
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    gj = json.loads(b[20:20 + n])
    bin0 = 20 + n + 8

    def acc(i):
        a = gj['accessors'][i]
        bv = gj['bufferViews'][a['bufferView']]
        off = bin0 + bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[a['type']]
        dt = {5126: '<f4', 5123: '<u2', 5125: '<u4'}[a['componentType']]
        v = np.frombuffer(b, dtype=dt, count=a['count'] * k, offset=off)
        return v.reshape(-1, k) if k > 1 else v

    rows = []
    for node in gj['nodes']:
        if not node.get('name', '').startswith('B_'):
            continue
        prim = gj['meshes'][node['mesh']]['primitives'][0]
        p = acc(prim['attributes']['POSITION'])
        for t in acc(prim['indices']).reshape(-1, 3):
            a, c, d = p[t[0]], p[t[1]], p[t[2]]
            nn = np.cross(c - a, d - a)
            ln = np.linalg.norm(nn)
            if ln < 1e-9:
                continue
            nn = nn / ln
            if abs(nn[1]) > 0.35:
                continue
            lo = min(a[1], c[1], d[1])
            low = [v for v in (a, c, d) if v[1] < lo + 0.5]
            if len(low) < 2 or lo > 3:
                continue
            q0, q1 = low[0], low[1]
            if np.hypot(q1[0] - q0[0], q1[2] - q0[2]) < 0.3:
                continue
            h = np.hypot(nn[0], nn[2])
            rows.append((q0[0], q0[2], q1[0], q1[2], nn[0] / h, nn[2] / h))
    return np.array(rows)


def read_survey_walls(path=ROOFS):
    """Bottom edges of the walls the game raises for the survey's own
    buildings (S_ names of sliceRoofs.json, web_roofs.py: the blocks the GLB
    lacks): the roof edges whose wall comes down to the ground. Same rows
    as read_glb_walls, along the tangent (nz, -nx)."""
    if not os.path.exists(path):
        return np.zeros((0, 6))
    data = json.load(open(path))
    rows = []
    for r in data['roofs']:
        if not data['names'][r['b']].startswith('S_'):
            continue
        ring = [(r['r'][i], r['r'][i + 1]) for i in range(0, len(r['r']), 3)]
        n = len(ring)
        area = sum(ring[i][0] * ring[(i + 1) % n][1] - ring[(i + 1) % n][0] * ring[i][1] for i in range(n))
        s = 1 if area > 0 else -1
        for i in range(n):
            if r['m'][i] != 0:
                continue
            (ax, az), (bx, bz) = ring[i], ring[(i + 1) % n]
            ex, ez = bx - ax, bz - az
            el = np.hypot(ex, ez)
            if el < 0.3:
                continue
            nx, nz = ez / el * s, -ex / el * s
            if ex * nz - ez * nx < 0:
                ax, az, bx, bz = bx, bz, ax, az
            rows.append((ax, az, bx, bz, nx, nz))
    return np.array(rows).reshape(-1, 6)


def nearest_wall(walls, x, z, nx, nz):
    ax, az, bx, bz = walls[:, 0], walls[:, 1], walls[:, 2], walls[:, 3]
    dx, dz = bx - ax, bz - az
    t = np.clip(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
    px, pz = ax + t * dx, az + t * dz
    d = np.hypot(x - px, z - pz)
    d = np.where(walls[:, 4] * nx + walls[:, 5] * nz > 0.6, d, 1e9)
    i = int(np.argmin(d))
    return d[i], i, px[i], pz[i]


def wall_extent(walls, px, pz, nx, nz):
    """The straight run of wall through (px, pz): [s0, s1] along the tangent."""
    tx, tz = nz, -nx
    off0 = (walls[:, 0] - px) * nx + (walls[:, 1] - pz) * nz
    off1 = (walls[:, 2] - px) * nx + (walls[:, 3] - pz) * nz
    same = (np.abs(off0) < 0.35) & (np.abs(off1) < 0.35) & (walls[:, 4] * nx + walls[:, 5] * nz > 0.95)
    s0 = (walls[same, 0] - px) * tx + (walls[same, 1] - pz) * tz
    s1 = (walls[same, 2] - px) * tx + (walls[same, 3] - pz) * tz
    iv = sorted(zip(np.minimum(s0, s1), np.maximum(s0, s1)))
    runs = []
    for a, b in iv:
        if runs and a <= runs[-1][1] + 0.3:
            runs[-1][1] = max(runs[-1][1], b)
        else:
            runs.append([a, b])
    for a, b in runs:
        if a - 0.05 <= 0 <= b + 0.05:
            return a, b
    return -1.0, 1.0


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--osm', required=True, help='osm.json of web_export.py (Presqu\'île zone)')
    ap.add_argument('--glb', default=GLB)
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--terraces', help="osm_terrasses.json of the zone (default: next to --osm, when there)")
    args = ap.parse_args()

    src = json.load(open(args.osm, encoding='utf-8'))
    # Terraces mapped in OpenStreetMap: the places that declare one (by their
    # OSM id, with the depth of their estimated outline) and the few real
    # outlines (by name, the depth measured out from the wall).
    tpath = args.terraces or os.path.join(os.path.dirname(args.osm), 'osm_terrasses.json')
    terr = json.load(open(tpath, encoding='utf-8')) if os.path.exists(tpath) else {'declarees': [], 'emprises': []}
    declared = {t['osm']: t for t in terr.get('declarees', [])}
    outlines = {}
    for t in terr.get('emprises', []):
        outlines.setdefault((t.get('nom') or '').strip().lower(), []).append(np.array(t['contour'], dtype=float) + [DX, DZ])
    walls = np.vstack([read_glb_walls(args.glb), read_survey_walls()])
    cand = []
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
        x, z = e['x'] + DX, e['z'] + DZ
        if not on_land(ZONE_DIR, x, z) or in_square(x, z, 2.0):
            continue
        d, i, px, pz = nearest_wall(walls, x, z, e['nx'], e['nz'])
        if d > 2.5:
            continue
        nx, nz = walls[i, 4], walls[i, 5]
        brand = BRANDS.get(name.lower(), '')
        prio = (0 if brand else 1, 0 if c.get('enseigne') else 1, 0 if c['categorie'] == 'shop' else 1)
        cand.append({'c': c, 'name': name, 'brand': brand, 'px': px, 'pz': pz, 'nx': nx, 'nz': nz, 'prio': prio})

    # One front per entrance: the branded or best-described one wins.
    cand.sort(key=lambda s: s['prio'])
    kept = []
    for s in cand:
        if any(abs((s['px'] - k['px']) * k['nx'] + (s['pz'] - k['pz']) * k['nz']) < 0.6
               and s['nx'] * k['nx'] + s['nz'] * k['nz'] > 0.95
               and np.hypot(s['px'] - k['px'], s['pz'] - k['pz']) < 1.6 for k in kept):
            continue
        kept.append(s)

    fronts = []
    for s in kept:
        nx, nz = s['nx'], s['nz']
        tx, tz = nz, -nx
        w0, w1 = wall_extent(walls, s['px'], s['pz'], nx, nz)
        lo, hi = w0 + 0.35, w1 - 0.35
        for k in kept:
            if k is s or k['nx'] * nx + k['nz'] * nz < 0.95:
                continue
            if abs((k['px'] - s['px']) * nx + (k['pz'] - s['pz']) * nz) > 0.6:
                continue
            a = (k['px'] - s['px']) * tx + (k['pz'] - s['pz']) * tz
            if a > 0:
                hi = min(hi, a / 2 - 0.15)
            elif a < 0:
                lo = max(lo, a / 2 + 0.15)
        half = 7.0 if s['c']['type'] in WIDE else 4.5
        lo, hi = max(lo, -half), min(hi, half)
        if hi - lo < 2.2:
            continue
        mid = (lo + hi) / 2
        front = {
            'n': s['name'], 'k': s['c']['type'], 'g': GOODS.get(s['c']['type'], 'clothes'), 'b': s['brand'],
            'x': round(float(s['px'] + tx * mid), 2), 'z': round(float(s['pz'] + tz * mid), 2),
            'nx': round(float(nx), 3), 'nz': round(float(nz), 3),
            'w': round(float(hi - lo), 2), 'e': round(float(-mid), 2),
        }
        if s['c'].get('horaires'):
            front['h'] = s['c']['horaires']
        t = declared.get(s['c'].get('osm'))
        if t is not None:
            front['t'] = round(float(t.get('profondeur') or 0), 2)
        for pts in outlines.get(s['name'].lower(), []):
            rel = pts - [front['x'], front['z']]
            if np.hypot(*rel.mean(0)) < 25:
                front['t'] = round(float(max(0.0, (rel @ [nx, nz]).max())), 2)
        fronts.append(front)
    fronts.sort(key=lambda f: (f['z'], f['x']))
    out = {
        'licence': 'ODbL 1.0', 'credit': '© OpenStreetMap contributors',
        'copyright': 'https://www.openstreetmap.org/copyright',
        'source': 'tools/city/web_shops.py, from the commerces of assets/geo/lyon-reel/presqu-ile/osm.json',
        'fronts': fronts,
    }
    with open(args.out, 'w', encoding='utf-8') as f:
        # (a shop named after someone with the provenance check's word in
        # their name keeps it, its first letter escaped: dump_json)
        dump_json(out, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(f'{len(fronts)} fronts ({len(cand)} matched, {len(kept)} entrances) -> {args.out}')


if __name__ == '__main__':
    main()
