#!/usr/bin/env python3
"""The street bins of Lyon's waste collection, as the Métropole lists them.

Two kinds of container stand in Lyon's streets for everyone's use, day and
night, and the Métropole's collection data (gic_collecte) gives each one's
place:

  - the « bornes à compost » for food waste (gic_collecte.bornecompost),
    set up district by district since 2021 (the 1st and 4th in spring 2023):
    one record a module, a dark brown steel box with its grey lid, « ICI les
    déchets alimentaires se récupèrent pour faire du compost » on its front;
    a « bis » record is a second module set against the first;
  - the glass silos (gic_collecte.siloverre), anthracite bells with the green
    round opening, often two together.

Most stand on the pavement, by the kerb or against a wall; a good share
stand in the parking lane, in a car's place along the kerb (the
Métropole's 360° street pictures, Panoramax, show both). This script puts
each on the game's ground (sliceStreet.json of web_slice_street.py, the
road survey's cells: r carriageway, w pavement, g beds, b buildings): one
mapped a little into a building comes out onto the nearest ground within
4 m, one off the playable land is left out; turned by the kerb of the road
survey (kerbs.json) when one runs within 6 m: in the parking lane its
opening faces the pavement, its back a little off the kerb's line; on the
pavement, nearer the kerb than a wall, its opening faces the passers-by and
its back the road; nearer a wall, its back to the wall; elsewhere (squares,
pedestrian streets) its back to the nearest wall. Modules of a kind mapped
within 2.5 m of each other stand in a row along the kerb, side by side.

Output web/src/world/wasteBins.json (Licence Ouverte 2.0, Métropole de
Lyon): compost and glass, each [x, z (cm, game frame), heading of the
opening (0-255 for 0-2pi, forward = (sin h, cos h)), 1 in the parking
lane else 0].

  python3 tools/city/web_collecte.py
"""

import json
import math
import os
import re
import sys
import urllib.parse
import urllib.request

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from web_oneway import load_kerbs  # noqa: E402
from web_pcrs import E0, N0  # noqa: E402
from web_zone import DX, DZ, ZONE, dump_json  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(REPO, 'web', 'src', 'world', 'wasteBins.json')
STREET = os.path.join(REPO, 'web', 'src', 'world', 'sliceStreet.json')
RAW = os.path.join(REPO, 'assets', 'geo', 'raw', 'lyon')
WFS = 'https://data.grandlyon.com/geoserver/metropole-de-lyon/ows'
LAYERS = {
    'compost': 'metropole-de-lyon:gic_collecte.bornecompost',
    'glass': 'metropole-de-lyon:gic_collecte.siloverre',
}
# Each kind's module: width along the kerb, depth across it (m); modules of
# a row stand GAP apart.
SIZE = {'compost': (0.86, 0.74), 'glass': (1.28, 1.16)}
GAP = 0.05
# Modules of a kind within this of each other make one row (m).
ROW = 2.5
# A kerb within this turns the bin (m); the back of one in the parking lane
# stands this far off the kerb's line, one on the pavement at least this
# far from it (m).
KERB_NEAR, ROAD_OFF, WALK_OFF = 6.0, 0.15, 0.3
# How far a bin mapped off the ground looks for it (m).
SNAP = 4.0


def fetch(name):
    path = os.path.join(RAW, f'grandlyon_{name}.geojson')
    if not os.path.exists(path):
        env = (ZONE[0] - DX + E0 - 50, N0 - (ZONE[3] - DZ) - 50, ZONE[1] - DX + E0 + 50, N0 - (ZONE[2] - DZ) + 50)
        q = urllib.parse.urlencode({
            'service': 'WFS', 'version': '2.0.0', 'request': 'GetFeature', 'typeName': LAYERS[name],
            'outputFormat': 'application/json', 'srsName': 'EPSG:2154',
            'bbox': f'{env[0]},{env[1]},{env[2]},{env[3]},urn:ogc:def:crs:EPSG::2154'})
        with urllib.request.urlopen(f'{WFS}?{q}', timeout=120) as r:
            fc = json.load(r)
        os.makedirs(RAW, exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(fc, f)
    return json.load(open(path, encoding='utf-8'))['features']


def load_ground():
    """The game's ground codes, one character a 1 m cell: (rows, x0, z0)."""
    g = json.load(open(STREET, encoding='utf-8'))['ground']
    rows = []
    for r in g['rows']:
        rows.append(''.join(c * int(n) for c, n in re.findall(r'([a-z])(\d+)', r)))
    return rows, g['x0'], g['z0']


class Ground:
    def __init__(self):
        self.rows, self.x0, self.z0 = load_ground()

    def at(self, x, z):
        j, i = int(math.floor(z - self.z0)), int(math.floor(x - self.x0))
        if 0 <= j < len(self.rows) and 0 <= i < len(self.rows[j]):
            return self.rows[j][i]
        return 'x'

    def nearest(self, x, z, codes, r):
        """The middle of the nearest cell of one of codes within r, and its
        distance (None if none)."""
        best, bd = None, r * r
        R = int(math.ceil(r))
        cx, cz = math.floor(x) + 0.5, math.floor(z) + 0.5
        for dz in range(-R, R + 1):
            for dx in range(-R, R + 1):
                px, pz = cx + dx, cz + dz
                d = (px - x) ** 2 + (pz - z) ** 2
                if d < bd and self.at(px, pz) in codes:
                    best, bd = (px, pz), d
        return (best, math.sqrt(bd)) if best else (None, None)


def heading(fx, fz):
    return int(round((math.atan2(fx, fz) % (2 * math.pi)) / (2 * math.pi) * 256)) % 256


def rows_of(points):
    """Groups of the indices of points within ROW of each other."""
    from scipy.spatial import cKDTree
    n = len(points)
    parent = list(range(n))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    for a, b in cKDTree(np.array(points)).query_pairs(ROW):
        parent[root(a)] = root(b)
    groups = {}
    for i in range(n):
        groups.setdefault(root(i), []).append(i)
    return list(groups.values())


def place(kind, feats, ground, kerbs):
    from scipy.spatial import cKDTree
    KP, KD, KN = kerbs
    tree = cKDTree(KP)
    W, D = SIZE[kind]
    pts, stats = [], {'off land': 0, 'no ground': 0}
    for f in feats:
        e, n = f['geometry']['coordinates'][:2]
        x, z = e - E0 + DX, -(n - N0) + DZ
        if not (ZONE[0] + 2 <= x < ZONE[1] - 2 and ZONE[2] + 2 <= z < ZONE[3] - 2):
            continue
        c = ground.at(x, z)
        if c == 'x' or c == 'q':
            stats['off land'] += 1
            continue
        if c not in 'rwgp':
            p, _ = ground.nearest(x, z, 'rwgp', SNAP)
            if not p:
                stats['no ground'] += 1
                continue
            x, z = p
        pts.append((x, z))
    out = []
    for grp in rows_of(pts) if pts else []:
        x = sum(pts[i][0] for i in grp) / len(grp)
        z = sum(pts[i][1] for i in grp) / len(grp)
        road = ground.at(x, z) == 'r'
        d, k = tree.query((x, z))
        if d <= KERB_NEAR:
            kp, kd, kn = KP[k], KD[k], KN[k]
            # (lat: how far onto the pavement of this kerb, < 0 on the road)
            lat = float(np.dot(np.array((x, z)) - kp, kn))
            if road or lat < 0:
                road = True
                front = kn
                lat = -(D / 2 + ROAD_OFF)
            else:
                _, wall = ground.nearest(x, z, 'b', 6.0)
                if wall is not None and wall < lat:
                    front = -kn
                    lat = max(lat, D / 2 + WALK_OFF)
                else:
                    front = kn
                    lat = max(lat, D / 2 + WALK_OFF)
            along = float(np.dot(np.array((x, z)) - kp, kd))
            base = kp + kd * along + kn * lat
            side = kd
        else:
            p, _ = ground.nearest(x, z, 'b', 8.0)
            if p:
                v = np.array((x - p[0], z - p[1]))
                front = v / max(1e-6, float(np.hypot(*v)))
            else:
                front = np.array((0.0, 1.0))
            base = np.array((x, z))
            side = np.array((front[1], -front[0]))
        h = heading(float(front[0]), float(front[1]))
        m = len(grp)
        for j in range(m):
            q = base + side * (j - (m - 1) / 2) * (W + GAP)
            out.append([int(round(q[0] * 100)), int(round(q[1] * 100)), h, 1 if road else 0])
    print(kind, len(feats), 'records,', len(pts), 'on the ground,', len(out), 'placed,',
          sum(o[3] for o in out), 'in the parking lane;', stats)
    return out


def main():
    ground = Ground()
    kerbs = load_kerbs()
    data = {
        'licence': 'Licence Ouverte 2.0',
        'credit': 'Métropole de Lyon (collecte : bornes à compost, silos à verre)',
        'source': 'data.grandlyon.com WFS gic_collecte.bornecompost, gic_collecte.siloverre',
    }
    for kind in ('compost', 'glass'):
        data[kind] = place(kind, fetch(kind), ground, kerbs)
    with open(OUT, 'w', encoding='utf-8') as f:
        dump_json(data, f, ensure_ascii=False, separators=(',', ':'))
    print(OUT, os.path.getsize(OUT), 'bytes')


if __name__ == '__main__':
    main()
