#!/usr/bin/env python3
"""Put the real roofs of rue de la République on the buildings of the web game.

The slice of the web game (assets/geo/processed/rue-republique/rue-republique.glb,
IGN BD TOPO) has flat-topped buildings, cut near the height of the ridge.
The Métropole de Lyon surveys every roof in 3D (the toits.json table of
assets/geo/lyon-reel/presqu-ile/, written by web_export.py): each roof
facet is a ring of points with their height, the height of its eaves and
of its ridge, whether it is flat, and for each edge how far down its wall
goes. This script keeps the facets standing on a building of the slice and
gives each one the building it belongs to.

Output: web/src/world/sliceRoofs.json (Licence Ouverte 2.0, Métropole de
Lyon), read by web/src/world/roofs.js. Like every tracked file, it must pass
tools/ci/provenance-check.sh. Game frame: the slice's own, x_game = x_real
- 166.55, z_game = z_real - 36.35, y_game = y_real + 0.4 (the slice is
referred to 167.4 m NGF, the real-city tables to 167.8 m).

Beyond the slice's GLB the game's whole zone is the survey's (web_zone.py):
facets standing on no building of the slice, on the zone's playable land
(the Presqu'île between the two rivers) and off place Bellecour, are kept
as buildings of their own, named S_<facet id> after the B_ meshes in
`names`; the game raises their walls from the survey
(roofs.js surveyMeshes).

Each roof: b the index of its building in `names` (the slice's B_ meshes,
then the survey's own S_ buildings),
p 1 when flat, e the eaves and f the ridge height, r the ring (x, z, y in
turn), m for each edge (vertex i to i + 1) the height its wall comes down
to: 0 for the ground, a height when it stands on a lower roof, null when it
meets a roof as high (no wall).

    python3 tools/city/web_roofs.py --toits assets/geo/lyon-reel/presqu-ile/toits.json

Needs numpy.
"""

import argparse
import json
import struct

import numpy as np

from web_relief import drop, field
from web_zone import DX, DZ, ZONE, ZONE_DIR, in_square, on_land

GLB = 'assets/geo/processed/rue-republique/rue-republique.glb'
OUT = 'web/src/world/sliceRoofs.json'
DY = 0.4


def read_glb_tops(path):
    """Each building of the slice: its name and its flat top (triangles in plan)."""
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

    out = []
    for node in gj['nodes']:
        name = node.get('name', '')
        if not name.startswith('B_'):
            continue
        prim = gj['meshes'][node['mesh']]['primitives'][0]
        p = acc(prim['attributes']['POSITION']).astype(np.float64)
        tris = []
        for t in acc(prim['indices']).reshape(-1, 3):
            a, c, d = p[t[0]], p[t[1]], p[t[2]]
            nn = np.cross(c - a, d - a)
            ln = np.linalg.norm(nn)
            if ln > 1e-9 and abs(nn[1]) / ln > 0.35:
                tris.append(((a[0], a[2]), (c[0], c[2]), (d[0], d[2])))
        if tris:
            out.append((name, tris))
    return out


def in_tri(x, z, t):
    (ax, az), (bx, bz), (cx, cz) = t
    d1 = (x - bx) * (az - bz) - (ax - bx) * (z - bz)
    d2 = (x - cx) * (bz - cz) - (bx - cx) * (z - cz)
    d3 = (x - ax) * (cz - az) - (cx - ax) * (z - az)
    neg = d1 < 0 or d2 < 0 or d3 < 0
    pos = d1 > 0 or d2 > 0 or d3 > 0
    return not (neg and pos)


def in_ring(x, z, ring):
    c = False
    for i in range(len(ring)):
        x1, z1 = ring[i][0], ring[i][1]
        x2, z2 = ring[(i + 1) % len(ring)][0], ring[(i + 1) % len(ring)][1]
        if (z1 > z) != (z2 > z) and x < x1 + (z - z1) * (x2 - x1) / (z2 - z1):
            c = not c
    return c


def inner_point(ring):
    """A point inside the ring: its centroid when inside, else the middle of
    the widest span of a horizontal line through it."""
    xs = [q[0] for q in ring]
    zs = [q[1] for q in ring]
    cx, cz = sum(xs) / len(xs), sum(zs) / len(zs)
    if in_ring(cx, cz, ring):
        return cx, cz
    for f in (0.5, 0.3, 0.7, 0.15, 0.85):
        z = min(zs) + (max(zs) - min(zs)) * f
        cuts = []
        for i in range(len(ring)):
            x1, z1 = ring[i][0], ring[i][1]
            x2, z2 = ring[(i + 1) % len(ring)][0], ring[(i + 1) % len(ring)][1]
            if (z1 > z) != (z2 > z):
                cuts.append(x1 + (z - z1) * (x2 - x1) / (z2 - z1))
        cuts.sort()
        spans = [(cuts[k + 1] - cuts[k], (cuts[k] + cuts[k + 1]) / 2) for k in range(0, len(cuts) - 1, 2)]
        if spans:
            return max(spans)[1], z
    return cx, cz


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--toits', required=True)
    ap.add_argument('--glb', default=GLB)
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--zone', default=ZONE_DIR, help='folder of web_export.py (sol.png: the playable land)')
    args = ap.parse_args()
    zx0, zx1, zz0, zz1 = (float(v) for v in ZONE)

    blds = read_glb_tops(args.glb)
    names = [n for n, _ in blds]
    lo = np.array([[min(min(p[0] for p in t) for t in tr), min(min(p[1] for p in t) for t in tr)] for _, tr in blds])
    hi = np.array([[max(max(p[0] for p in t) for t in tr), max(max(p[1] for p in t) for t in tr)] for _, tr in blds])
    r2 = lambda v: round(float(v), 2)

    # Where the slice's buildings stand, by half metre.
    S = 0.5
    gx0, gz0 = zx0 - 10, zz0 - 10
    nx, nz = int((zx1 - zx0 + 20) / S) + 1, int((zz1 - zz0 + 20) / S) + 1
    built = np.zeros((nz, nx), bool)
    for _, tr in blds:
        for t in tr:
            xs = [p[0] for p in t]
            zs = [p[1] for p in t]
            i0, i1 = max(0, int((min(xs) - gx0) / S)), min(nx - 1, int((max(xs) - gx0) / S) + 1)
            j0, j1 = max(0, int((min(zs) - gz0) / S)), min(nz - 1, int((max(zs) - gz0) / S) + 1)
            for j in range(j0, j1 + 1):
                for i in range(i0, i1 + 1):
                    if not built[j, i] and in_tri(gx0 + (i + 0.5) * S, gz0 + (j + 0.5) * S, t):
                        built[j, i] = True

    # Within 1.5 m of them: the survey's outlines stand up to a couple of
    # metres off the IGN walls, and a facet lying mostly along one is the
    # same building seen by the other survey (a sliver in front of its
    # front), not a building the slice lacks.
    close = built.copy()
    for dj in range(-3, 4):
        for di in range(-3, 4):
            if di * di + dj * dj > 9:
                continue
            sh = np.zeros_like(built)
            sh[max(0, dj):nz + min(0, dj), max(0, di):nx + min(0, di)] = built[max(0, -dj):nz + min(0, -dj), max(0, -di):nx + min(0, -di)]
            close |= sh

    def covered(ring):
        """Shares of the ring's area on a building of the slice and within
        1.5 m of one (half-metre samples)."""
        xs = [q[0] for q in ring]
        zs = [q[1] for q in ring]
        n = hit = near = 0
        for z in np.arange(min(zs) + S / 2, max(zs), S):
            for x in np.arange(min(xs) + S / 2, max(xs), S):
                if not in_ring(x, z, ring):
                    continue
                n += 1
                i, j = int((x - gx0) / S), int((z - gz0) / S)
                ok = 0 <= i < nx and 0 <= j < nz
                hit += bool(ok and built[j, i])
                near += bool(ok and close[j, i])
        return n, (hit / n if n else 1.0), (near / n if n else 1.0)

    relief, lift = field()
    roofs = []
    own = 0
    for t in json.load(open(args.toits)):
        ring = [(q[0] + DX, q[1] + DZ, q[2] + DY) for q in t['toit']]
        x, z = inner_point(ring)
        near = np.where((lo[:, 0] - 0.5 <= x) & (x <= hi[:, 0] + 0.5) & (lo[:, 1] - 0.5 <= z) & (z <= hi[:, 1] + 0.5))[0]
        owner = next((int(i) for i in near if any(in_tri(x, z, tr) for tr in blds[i][1])), None)
        if owner is None:
            # A facet on no building of the slice: a building of its own when
            # it lies in the zone, on its land, off place Bellecour (the
            # square's pavilions and kiosks are the game's own) and off the
            # slice's buildings, and is more than a shelter.
            xs = [q[0] for q in ring]
            zs = [q[1] for q in ring]
            if min(xs) < zx0 or max(xs) > zx1 or min(zs) < zz0 or max(zs) > zz1:
                continue
            if not on_land(args.zone, x, z) or in_square(x, z, 2.0):
                continue
            if t['faite'] - t['sol'] < 2.5:
                continue
            n, share, near = covered(ring)
            if n < 8 or share > 0.2 or near > 0.3:
                continue
            owner = len(names)
            names.append('S_' + t['id'])
            own += 1
        # On the slopes the game raises everything by the relief (web_relief.py):
        # each point of the roof comes down by as much as the relief there
        # and the real ground below the slopes' level, so the roof stays level
        # at its real height less LIFT; walls rise from the street.
        dr = [drop(relief, lift, q[0], q[1], DY) for q in ring]
        ring = [(q[0], q[1], q[2] - d) for q, d in zip(ring, dr)]
        n = len(ring)
        edge = [(dr[i] + dr[(i + 1) % n]) / 2 for i in range(n)]
        roofs.append({
            'b': owner, 'p': 1 if t['plat'] else 0,
            'e': r2(t['egout'] + DY - max(dr)), 'f': r2(t['faite'] + DY - min(dr)),
            'r': [r2(v) for q in ring for v in q],
            'm': [0 if w == 'sol' else (None if w is None else r2(w + DY - edge[i])) for i, w in enumerate(t['murs'])],
        })
    out = {
        'licence': 'Licence Ouverte 2.0',
        'credit': 'Métropole de Lyon, relevé 3D des toitures',
        'names': names,
        'roofs': roofs,
    }
    with open(args.out, 'w') as fh:
        json.dump(out, fh, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(roofs)} roofs on {len(set(r["b"] for r in roofs))} of {len(names)} buildings ({own} of the survey\'s own) -> {args.out}')


if __name__ == '__main__':
    main()
