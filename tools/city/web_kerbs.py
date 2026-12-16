#!/usr/bin/env python3
"""The kerbs of the game's streets, as the Métropole surveyed them.

The game's ground comes in 1 m cells (sliceStreet.json of
web_slice_street.py): along a street that slants across the grid, the edge
between carriageway and pavement is a staircase, and the kerb the ground
shader draws on it zigzags in steps of a few metres. This script takes the
real lines instead:

  - the PCRS of the Métropole de Lyon (plan corps de rue simplifié, 2022,
    10 cm): its road limits (pub_pcrs.limitevoiriepcrs), fetched from the
    Métropole's WFS over the game's zone (cached in assets/geo/raw/lyon,
    never committed);
  - the kerb lines of its older base map (voirie.json bordures of
    web_export.py), where the PCRS has none.

A line is a kerb where it parts carriageway from pavement on the game's own
ground: across each piece of it (2 m at most) the cells must go once from
the pavement (or a lawn, the square's gravel) to the carriageway, their edge
within 1.4 m of the line (the cells come from another survey); the pieces
along a wall, round a tree pit, between two lanes, are dropped (and small
closed loops: a tree pit, a pole's base), short gaps between kept pieces of
one line filled. The game
then sets its cells by these lines (kerbs.js). Of two lines a few
metres apart along the same kerb (its top and its foot, a parking lane's
edge, the base map's), the one nearest the cells' edge stays, the PCRS's
first.

Output: web/src/world/kerbs.json (Licence Ouverte 2.0, Métropole de Lyon):
  lines: each kerb as a flat list of centimetres in the game frame, x0, z0,
  then the steps dx, dz from one point to the next; the carriageway on the
  left going along it (+x east, +z south: left of +z is +x).

  python3 tools/city/web_kerbs.py --zone /mnt/project-files/gtp-data/presqu-ile-3
"""

import argparse
import json
import os
import re
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from web_zone import DX, DZ, ZONE, ZONE_DIR, dump_json  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(REPO, 'web', 'src', 'world', 'kerbs.json')
GROUND = os.path.join(REPO, 'web', 'src', 'world', 'sliceStreet.json')
RAW = os.path.join(REPO, 'assets', 'geo', 'raw', 'lyon', 'grandlyon_pcrs_limite_voirie.geojson')
LAYER = 'metropole-de-lyon:pub_pcrs.limitevoiriepcrs'
# Lambert-93 of the frame's origin (gtp-data/README.md).
E0, N0 = 842498.0, 6519809.0
ROAD = set('rd')
WALK = set('wfgp')
PIECE = 2.0
# Where the cells are looked at across a piece (metres, left +), and how far
# from the line their edge may pass.
ACROSS = tuple(np.arange(-3.8, 3.81, 0.4))
SLACK = 1.4
# Gaps along a kerb filled (pieces), closed loops left out (metres round).
GAP = 3
LOOP = 16.0
REACH = 2.4


def load_ground():
    G = json.load(open(GROUND, encoding='utf-8'))['ground']
    g = np.full((G['h'], G['w']), ord('n'), np.uint8)
    for j, row in enumerate(G['rows']):
        i = 0
        for c, n in re.findall(r'([a-z])(\d+)', row):
            n = int(n)
            g[j, i:i + n] = ord(c)
            i += n
    return g, G['x0'], G['z0']


def fetch_pcrs():
    if not os.path.exists(RAW):
        import grandlyon
        env = (ZONE[0] - DX + E0, N0 - (ZONE[3] - DZ), ZONE[1] - DX + E0, N0 - (ZONE[2] - DZ))
        fc = grandlyon.fetch_layer(LAYER, env)
        os.makedirs(os.path.dirname(RAW), exist_ok=True)
        with open(RAW, 'w', encoding='utf-8') as f:
            json.dump(fc, f)
    lines = []
    for f in json.load(open(RAW, encoding='utf-8'))['features']:
        gm = f['geometry']
        for ln in gm['coordinates'] if gm['type'] == 'MultiLineString' else [gm['coordinates']]:
            lines.append(np.array([(p[0] - E0 + DX, -(p[1] - N0) + DZ) for p in ln]))
    return lines


def pieces(line):
    """The line cut in pieces of PIECE metres at most: (a, b) pairs."""
    out = []
    for a, b in zip(line[:-1], line[1:]):
        L = float(np.hypot(*(b - a)))
        if L < 1e-3:
            continue
        n = max(1, int(np.ceil(L / PIECE)))
        for k in range(n):
            out.append((a + (b - a) * k / n, a + (b - a) * (k + 1) / n))
    return out


def sides(g, x0, z0, P):
    """For each piece of the line P (pieces of PIECE metres at most, as
    pairs a, b): +1 with the carriageway on its left, -1 on its right, 0 no
    kerb; and how far from it the cells' edge passes.

    Across a piece's middle, the cells must go from pavement to carriageway
    once, their edge within SLACK of the line (the cells are a staircase
    round the real edge, and the survey the cells were drawn from is not
    the PCRS: a metre or two apart in places), counted within REACH of that
    edge; and each side of the line must show its own kind (a line along a
    wall, round a tree pit, between two lanes does not)."""
    A, B = P[:, 0], P[:, 1]
    M = (A + B) / 2
    t = (B - A) / np.hypot(*(B - A).T)[:, None]
    n = np.stack([t[:, 1], -t[:, 0]], 1)  # left of the way along (x east, z south)
    o = np.array(ACROSS)
    q = M[:, None, :] + n[:, None, :] * o[None, :, None]
    i = np.floor(q[..., 1] - z0).astype(int)
    j = np.floor(q[..., 0] - x0).astype(int)
    H, W = g.shape
    ok = (i >= 0) & (i < H) & (j >= 0) & (j < W)
    c = np.where(ok, g[np.clip(i, 0, H - 1), np.clip(j, 0, W - 1)], ord('n'))
    road = np.isin(c, [ord(x) for x in ROAD])
    walk = np.isin(c, [ord(x) for x in WALK])
    out = np.zeros(len(P), int)
    best = np.full(len(P), 99)
    edge = np.zeros(len(P))
    for k in range(1, len(o)):
        e = (o[k - 1] + o[k]) / 2
        if abs(e) > SLACK:
            continue
        near = np.abs(o - e) <= REACH
        lo, hi = near & (o < e), near & (o > e)
        for sgn in (1, -1):
            # sgn 1: road on the left (o > 0): pavement below e, road above
            mis = (road & lo).sum(1) + (walk & hi).sum(1) if sgn > 0 else (road & hi).sum(1) + (walk & lo).sum(1)
            better = mis < best
            best = np.where(better, mis, best)
            out = np.where(better, sgn, out)
            edge = np.where(better, e, edge)
    own_l = (road & (o > 0)).sum(1) >= 2
    own_r = (walk & (o < 0)).sum(1) >= 2
    own_l2 = (walk & (o > 0)).sum(1) >= 2
    own_r2 = (road & (o < 0)).sum(1) >= 2
    good = (best <= 2) & np.where(out > 0, own_l & own_r, own_l2 & own_r2)
    return np.where(good, out, 0), np.abs(edge)


def kerb_pieces(g, x0, z0, lines, src):
    """The kerb pieces of the lines: (a, b) with the carriageway on the
    left, the line and the piece's rank on it, the source, the cells'
    edge's distance."""
    out = []
    for li, line in enumerate(lines):
        P = pieces(line)
        if not P:
            continue
        # (a tree pit, a bollard's base, a pole's: a small closed loop)
        if np.hypot(*(line[0] - line[-1])) < 0.05 and len(P) * PIECE < 2 * LOOP:
            if np.hypot(*np.diff(line, axis=0).T).sum() < LOOP:
                continue
        P = np.array(P)
        S, E = sides(g, x0, z0, P)
        # Short gaps along a kerb (where the cells' staircase confused the
        # test) are kerb too: between two pieces of the same side.
        for k in np.nonzero(S == 0)[0]:
            a = [S[j] for j in range(max(0, k - GAP), k) if S[j]]
            b = [S[j] for j in range(k + 1, min(len(S), k + GAP + 1)) if S[j]]
            if a and b and a[-1] == b[0]:
                S[k] = a[-1]
                E[k] = 0.5 * (E[k - 1] + E[min(k + 1, len(E) - 1)])
        for k in np.nonzero(S)[0]:
            a, b = (P[k, 0], P[k, 1]) if S[k] > 0 else (P[k, 1], P[k, 0])
            out.append((a, b, (src, li), k * int(S[k]), src, E[k]))
    return out


def dedupe(P):
    """Two surveyed lines a few metres apart along the same kerb (its top
    and its foot, a parking lane's edge, the old base map's): the one
    nearest the cells' edge (the PCRS's first, the longer) stays, the other
    goes, or the pavement would come back between them. Decided run by run
    (the pieces of one line in a row), not piece by piece, or the two
    lines would take turns."""
    from scipy.spatial import cKDTree
    M = np.array([(a + b) / 2 for a, b, *_ in P])
    T = np.array([(b - a) / np.hypot(*(b - a)) for a, b, *_ in P])
    # the runs: pieces of one line, in a row
    run = np.zeros(len(P), int)
    idx = sorted(range(len(P)), key=lambda i: (P[i][2], P[i][3]))
    r = -1
    for n, i in enumerate(idx):
        if n == 0 or P[i][2] != P[idx[n - 1]][2] or P[i][3] != P[idx[n - 1]][3] + 1:
            r += 1
        run[i] = r
    members = [[] for _ in range(r + 1)]
    for i in range(len(P)):
        members[run[i]].append(i)
    score = [(P[m[0]][4], float(np.mean([P[i][5] for i in m])), -len(m)) for m in members]
    tree = cKDTree(M)
    kept = np.zeros(len(P), bool)

    def clashes(i):
        for j in tree.query_ball_point(M[i], 5.0):
            if not kept[j] or T[i] @ T[j] < 0.8:
                continue
            d = M[j] - M[i]
            if abs(d @ T[i]) < 1.6 and abs(d[0] * T[i][1] - d[1] * T[i][0]) < 4.6:
                return True
        return False
    for r in sorted(range(len(members)), key=lambda r: score[r]):
        c = [clashes(i) for i in members[r]]
        if sum(c) > 0.5 * len(c):
            continue
        for i, ci in zip(members[r], c):
            kept[i] = not ci
    return [p for p, k in zip(P, kept) if k]


def runs_of(P):
    """The kept pieces joined back into lines, piece after piece."""
    by = {}
    for a, b, line, k, *_ in P:
        by.setdefault(line, []).append((k, a, b))
    runs = []
    for v in by.values():
        v.sort(key=lambda t: t[0])
        cur, last = [], None
        for k, a, b in v:
            if cur and last is not None and k == last + 1 and np.hypot(*(cur[-1] - a)) < 1e-6:
                cur.append(b)
            else:
                if len(cur) > 1:
                    runs.append(np.array(cur))
                cur = [a, b]
            last = k
        if len(cur) > 1:
            runs.append(np.array(cur))
    return runs


def simplify(p, eps=0.03):
    """Douglas-Peucker."""
    if len(p) < 3:
        return p
    a, b = p[0], p[-1]
    ab = b - a
    L = np.hypot(*ab)
    q = p - a
    d = np.abs(ab[0] * q[:, 1] - ab[1] * q[:, 0]) / L if L > 1e-9 else np.hypot(q[:, 0], q[:, 1])
    k = int(np.argmax(d))
    if d[k] <= eps:
        return np.array([a, b])
    return np.vstack([simplify(p[:k + 1], eps)[:-1], simplify(p[k:], eps)])


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--zone', default=ZONE_DIR, help='folder of web_export.py (voirie.json)')
    ap.add_argument('--out', default=OUT)
    args = ap.parse_args()
    g, x0, z0 = load_ground()
    voirie = json.load(open(os.path.join(args.zone, 'voirie.json'), encoding='utf-8'))
    P = kerb_pieces(g, x0, z0, fetch_pcrs(), 0)
    P += kerb_pieces(g, x0, z0, [np.array(ln, float) + (DX, DZ) for ln in voirie['bordures']], 1)
    n_all = len(P)
    P = dedupe(P)
    n_pcrs = sum(p[4] == 0 for p in P)
    print(f'{n_all} kerb pieces, {len(P)} kept ({n_pcrs} from the PCRS)')
    runs = runs_of(P)
    out, metres = [], 0.0
    for r in runs:
        r = simplify(r)
        metres += float(np.hypot(*np.diff(r, axis=0).T).sum())
        c = np.round(r * 100).astype(int)
        flat = [int(c[0, 0]), int(c[0, 1])]
        for d in np.diff(c, axis=0):
            flat += [int(d[0]), int(d[1])]
        out.append(flat)
    with open(args.out, 'w', encoding='utf-8') as f:
        dump_json({
            'licence': 'Licence Ouverte 2.0', 'credit': 'Métropole de Lyon',
            'source': 'PCRS (limites de voirie, 2022) and base map kerbs of the Métropole de Lyon, kept where they part carriageway from pavement on the game ground',
            'lines': out,
        }, f, separators=(',', ':'))
    print(f'{len(out)} kerbs, {metres / 1000:.1f} km -> {args.out}')


if __name__ == '__main__':
    main()
