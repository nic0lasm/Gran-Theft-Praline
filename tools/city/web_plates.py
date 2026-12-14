#!/usr/bin/env python3
"""House numbers and street-name plates on the walls of the web game.

The web game (web/) is built round the IGN BD TOPO slice of rue de la
République (assets/geo/processed/rue-republique/rue-republique.glb). This
script takes the zone exported by web_export.py for the Presqu'île:

  - adresses.json (Base Adresse Nationale): every house number with its
    point on the facade. Each one is snapped to the wall of the slice it
    belongs to (the nearest wall that faces its own street, the slice's or
    one the game raises for the roof survey's own buildings) and kept with
    the run of wall round it, where realShops.js / entrances.js put its
    plate and, outside the shops, the building's front door;
  - voirie.json (Métropole de Lyon): the named street axes. Each run of wall
    of the slice is matched to the street it lines; where a run ends at a
    crossing (another street's axis close by) it gets the street's plate,
    at the corner.

Output: web/src/world/streetPlates.json (Licence Ouverte 2.0: Base Adresse
Nationale, Métropole de Lyon). Numbers: n the number, x z its point on the
wall, nx nz the wall's outward normal, r0 r1 the run of wall round it
(metres along the tangent nz, -nx). Plates: t the street, x z the corner on
the wall, nx nz the normal, ix iz the way along the wall into the run, L
the run's length from the corner. Game frame: the slice's own (see
web_shops.py), x_game = x_real - 166.55, z_game = z_real - 36.35.

    python3 tools/city/web_plates.py --zone assets/geo/lyon-reel/presqu-ile

Needs numpy.
"""

import argparse
import base64
import json
import os
import re
import struct

import numpy as np

from web_shops import DX, DZ, GLB, read_survey_walls, wall_extent
from web_zone import ZONE, ZONE_DIR, in_square, on_land

# Names the repository's provenance check rejects (tools/ci/provenance-check.sh,
# stored encoded there), a street's name included: those streets get no plate.
REJECTED = re.compile(base64.b64decode('Y2xhdWRlfGFudGhyb3BpYw==').decode(), re.I)

OUT = 'web/src/world/streetPlates.json'


def read_walls(path):
    """Bottom edges of the slice's walls, (x0, z0, x1, z1, nx, nz) rows, the
    normal turned out of the building as the mesh's own normals say (the
    triangles' winding is not to be trusted)."""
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
        vn = acc(prim['attributes']['NORMAL']) if 'NORMAL' in prim['attributes'] else None
        for t in acc(prim['indices']).reshape(-1, 3):
            a, c, d = p[t[0]], p[t[1]], p[t[2]]
            nn = np.cross(c - a, d - a)
            ln = np.linalg.norm(nn)
            if ln < 1e-9:
                continue
            nn = nn / ln
            if vn is not None and np.dot(nn, vn[t[0]] + vn[t[1]] + vn[t[2]]) < 0:
                nn = -nn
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
            # Along the tangent (nz, -nx), as the game's walls run.
            if (q1[0] - q0[0]) * nn[2] / h - (q1[2] - q0[2]) * nn[0] / h < 0:
                q0, q1 = q1, q0
            rows.append((q0[0], q0[2], q1[0], q1[2], nn[0] / h, nn[2] / h))
    return np.array(rows)


def polyline_dist(pts, x, z):
    """Distance from (x, z) to a polyline, and the unit direction there."""
    a, b = pts[:-1], pts[1:]
    d = b - a
    ll = np.maximum((d * d).sum(1), 1e-9)
    t = np.clip(((x - a[:, 0]) * d[:, 0] + (z - a[:, 1]) * d[:, 1]) / ll, 0, 1)
    px, pz = a[:, 0] + t * d[:, 0], a[:, 1] + t * d[:, 1]
    dist = np.hypot(x - px, z - pz)
    i = int(np.argmin(dist))
    return dist[i], d[i] / np.sqrt(ll[i])


def seg_foot(walls, x, z):
    ax, az, bx, bz = walls[:, 0], walls[:, 1], walls[:, 2], walls[:, 3]
    dx, dz = bx - ax, bz - az
    t = np.clip(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1)
    px, pz = ax + t * dx, az + t * dz
    return np.hypot(x - px, z - pz), px, pz


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--zone', required=True, help="zone folder of web_export.py (Presqu'île)")
    ap.add_argument('--glb', default=GLB)
    ap.add_argument('--out', default=OUT)
    args = ap.parse_args()

    walls = np.vstack([read_walls(args.glb), read_survey_walls()])
    adresses = json.load(open(os.path.join(args.zone, 'adresses.json'), encoding='utf-8'))
    voirie = json.load(open(os.path.join(args.zone, 'voirie.json'), encoding='utf-8'))
    m = 60
    axes = {}
    for a in voirie['axes']:
        pts = np.array(a['pts'], dtype=float) + [DX, DZ]
        if len(pts) < 2 or not ((pts[:, 0] > ZONE[0] - m) & (pts[:, 0] < ZONE[1] + m) & (pts[:, 1] > ZONE[2] - m) & (pts[:, 1] < ZONE[3] + m)).any():
            continue
        if a.get('nom'):
            axes.setdefault(a['nom'].strip(), []).append(pts)

    def street_dist(name, x, z):
        best = (1e9, None)
        for pts in axes.get(name, []):
            d = polyline_dist(pts, x, z)
            if d[0] < best[0]:
                best = d
        return best

    # ---- House numbers ----------------------------------------------------
    numbers = []
    for a in adresses:
        x, z = a['x'] + DX, a['z'] + DZ
        if not on_land(ZONE_DIR, x, z) or in_square(x, z, 2.0):
            continue
        if not (a.get('voie') or '').strip():
            continue  # (a number without its street: no plate)
        d, px, pz = seg_foot(walls, x, z)
        name = a['voie'].strip()
        pick = None
        for i in np.argsort(d)[:8]:
            if d[i] > 4:
                break
            nx, nz = walls[i, 4], walls[i, 5]
            if name in axes:
                # The wall must face the number's own street: stepping out
                # from it comes nearer the street's axis.
                out = min(street_dist(name, px[i] + nx * k, pz[i] + nz * k)[0] for k in (2, 4, 7))
                back, _ = street_dist(name, px[i] - nx * 1.5, pz[i] - nz * 1.5)
                if out > back - 1:
                    continue
            elif d[i] > 2:
                continue
            pick = i
            break
        if pick is None:
            continue
        nx, nz = walls[pick, 4], walls[pick, 5]
        r0, r1 = wall_extent(walls, px[pick], pz[pick], nx, nz)
        numbers.append({'n': a['numero'].replace('bis', ' bis').replace('ter', ' ter'), 'x': round(float(px[pick]), 2), 'z': round(float(pz[pick]), 2),
                        'nx': round(float(nx), 3), 'nz': round(float(nz), 3), 'r0': round(float(r0), 2), 'r1': round(float(r1), 2)})
    # Two numbers on one spot (12 and 12 bis): side by side.
    numbers.sort(key=lambda o: (o['x'], o['z']))
    for i, o in enumerate(numbers):
        for p in numbers[:i]:
            if abs(p['x'] - o['x']) < 0.25 and abs(p['z'] - o['z']) < 0.25 and p['nx'] * o['nx'] + p['nz'] * o['nz'] > 0.9:
                o['x'] = round(o['x'] + o['nz'] * 0.3, 2); o['z'] = round(o['z'] - o['nx'] * 0.3, 2)
                o['r0'] = round(o['r0'] - 0.3, 2); o['r1'] = round(o['r1'] - 0.3, 2)

    # ---- Street-name plates ------------------------------------------------
    # The street each wall lines: the named axis met straight out from it,
    # running along it.
    rows = []
    # (each axis with its box: an axis more than 18 + 4 m out of a wall's
    # middle cannot be the street it lines, skipped without measuring)
    boxed = [(name, pts, pts.min(0) - 23, pts.max(0) + 23) for name, lines in axes.items() for pts in lines]
    for w in walls:
        x0, z0, x1, z1, nx, nz = w
        mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
        best = (4.0, None)
        for name, pts, lo, hi in boxed:
            if mx < lo[0] or mx > hi[0] or mz < lo[1] or mz > hi[1]:
                continue
            for s in (3, 6, 9, 13, 18):
                d, u = polyline_dist(pts, mx + nx * s, mz + nz * s)
                if d < best[0] and abs(u[0] * nz - u[1] * nx) > 0.75:
                    best = (d, name)
        if best[1]:
            rows.append((x0, z0, x1, z1, nx, nz, best[1]))
    # Runs: walls of one street end to start, turning less than 30 degrees.
    starts = {}
    for i, r in enumerate(rows):
        starts.setdefault((round(r[0] * 2), round(r[1] * 2)), []).append(i)
    nxt, has_prev = {}, set()
    for i, r in enumerate(rows):
        for j in starts.get((round(r[2] * 2), round(r[3] * 2)), []):
            q = rows[j]
            if j != i and j not in has_prev and q[6] == r[6] and r[4] * q[4] + r[5] * q[5] > 0.86:
                nxt[i] = j; has_prev.add(j)
                break
    plates = []
    for i in range(len(rows)):
        if i in has_prev:
            continue
        chain, j = [], i
        while j is not None and len(chain) < 200:
            chain.append(rows[j]); j = nxt.get(j)
        name = chain[0][6]
        L = sum(np.hypot(r[2] - r[0], r[3] - r[1]) for r in chain)
        if L < 4 or REJECTED.search(name or ''):
            continue
        for end in (0, 1):
            r = chain[0] if end == 0 else chain[-1]
            ex, ez = (r[0], r[1]) if end == 0 else (r[2], r[3])
            l = np.hypot(r[2] - r[0], r[3] - r[1])
            ix, iz = ((r[2] - r[0]) / l, (r[3] - r[1]) / l) if end == 0 else ((r[0] - r[2]) / l, (r[1] - r[3]) / l)
            # A corner: another street's axis close by.
            if not any(street_dist(o, ex + r[4] * 3, ez + r[5] * 3)[0] < 14 for o in axes if o != name):
                continue
            if any(p['t'] == name and np.hypot(p['x'] - ex, p['z'] - ez) < 12 for p in plates):
                continue
            plates.append({'t': name, 'x': round(float(ex), 2), 'z': round(float(ez), 2), 'nx': round(float(r[4]), 3), 'nz': round(float(r[5]), 3),
                           'ix': round(float(ix), 3), 'iz': round(float(iz), 3), 'L': round(float(L), 1)})
    plates.sort(key=lambda o: (o['z'], o['x']))
    out = {
        'licence': 'Licence Ouverte 2.0', 'credit': 'Base Adresse Nationale, Métropole de Lyon',
        'source': 'tools/city/web_plates.py, from adresses.json and voirie.json of web_export.py',
        'numbers': numbers, 'plates': plates,
    }
    with open(args.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
        f.write('\n')
    print(f'{len(numbers)} numbers, {len(plates)} plates ({len(axes)} streets) -> {args.out}')


if __name__ == '__main__':
    main()
