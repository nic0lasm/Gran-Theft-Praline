#!/usr/bin/env python3
"""The way Lyon's streets are driven, as the Métropole records it.

Most streets of the Presqu'île, of Vieux Lyon and of the slopes are one way.
The Métropole's road sections (voirie.json troncons of web_export.py, from
its road heritage base: each section's centre line, its width and its way,
« Conforme » along the line as drawn, « Inverse » against it, « Double »
both ways) say which, and which way; checked against OpenStreetMap's
one-way ways over the game's zone they agree on 97 % of the length both call
one way (the rest mostly the other carriageway of a divided road matched by
mistake). The other way is still open there to the bicycles where the
Métropole's cycle data has a « double sens cyclable » along the section, and
to the buses where a bus lane runs against the traffic (couloirs_bus,
contresens).

This script writes them for the game, with the « sens interdit » signs (B1)
the Code de la route puts at the end of each one-way section where a driver
could come in the wrong way (a junction: two other sections meet there;
not at a dead end, nor in a pedestrian area, whose entrances carry the zone's
own signs), on the kerbs of the road survey (kerbs.json): the first place,
going back from the junction into the section, where the kerb runs along it
on that side, a little onto the pavement; on the right of the driver who
would come in, and on his left too where the street is wide (from 8 m), with
the « sauf vélos » plate (M9v2) where the bicycles may come in.

Output web/src/world/oneWay.json (Licence Ouverte 2.0, Métropole de Lyon):
  ways: [[flags, half width (dm), x0, z0, dx, dz, ...] (cm, game frame, the
  steps from one point to the next, the points in the way of the traffic)],
  flags: bit 0 bicycles both ways, bit 1 buses both ways, bit 2 a
  pedestrian area;
  signs: [x, z (cm), heading (the way the sign faces, 0-255 for 0-2pi,
  forward = (sin h, cos h)), bicycles allowed in (0/1)].

  python3 tools/city/web_oneway.py [--zone /mnt/project-files/gtp-data/presqu-ile-3]
"""

import argparse
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from web_zone import DX, DZ, ZONE, ZONE_DIR, dump_json  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(REPO, 'web', 'src', 'world', 'oneWay.json')
KERBS = os.path.join(REPO, 'web', 'src', 'world', 'kerbs.json')
# A section with no width recorded: this half width (m).
HALF_DEFAULT = 3.5
# Cycle or bus data along a section: within this of its line (m), running
# within ~25 degrees of it, over at least this share of its length.
NEAR, PARA, SHARE = 6.0, 0.9, 0.3
# Junction: two other sections end within this of a section's end (m).
JUNCTION = 3.0
# The sign: from SIGN_MIN to SIGN_MAX m back from the junction's centre, on
# a kerb within half the width + KERB_SLACK m of the line, running along it,
# ON_WALK m onto the pavement; both sides from WIDE m between kerbs.
SIGN_MIN, SIGN_MAX, KERB_SLACK, ON_WALK, WIDE = 3.0, 22.0, 2.5, 0.45, 8.0


def game(pts):
    return np.array(pts, float) + (DX, DZ)


def inside(p, m=40.0):
    x0, x1, z0, z1 = ZONE
    return ((p[:, 0] > x0 - m) & (p[:, 0] < x1 + m) & (p[:, 1] > z0 - m) & (p[:, 1] < z1 + m)).any()


def samples(p, step=1.0):
    """Points every step m along a line, each with its unit direction."""
    P, D = [], []
    for a, b in zip(p[:-1], p[1:]):
        L = float(np.hypot(*(b - a)))
        if L < 0.05:
            continue
        u = (b - a) / L
        for s in np.arange(step / 2, L, step):
            P.append(a + u * s)
            D.append(u)
    return np.array(P).reshape(-1, 2), np.array(D).reshape(-1, 2)


def along_share(p, lines):
    """The share of line p that one of lines (a KD tree of their samples and
    their directions) runs along."""
    tree, D = lines
    P, U = samples(p, 2.0)
    if not len(P):
        return 0.0
    hit = 0
    for q, u in zip(P, U):
        for i in tree.query_ball_point(q, NEAR):
            if abs(float(np.dot(D[i], u))) > PARA:
                hit += 1
                break
    return hit / len(P)


def load_kerbs():
    """Kerb samples every 0.5 m: point, direction, normal to the pavement
    (the carriageway is on the left going along a line of kerbs.json)."""
    P, D, N = [], [], []
    for flat in json.load(open(KERBS, encoding='utf-8'))['lines']:
        x, z = flat[0] / 100, flat[1] / 100
        pts = [(x, z)]
        for k in range(2, len(flat) - 1, 2):
            x += flat[k] / 100
            z += flat[k + 1] / 100
            pts.append((x, z))
        p = np.array(pts)
        for a, b in zip(p[:-1], p[1:]):
            L = float(np.hypot(*(b - a)))
            if L < 0.05:
                continue
            u = (b - a) / L
            # (left of +z is +x: left of (ux, uz) is (uz, -ux))
            left = np.array([u[1], -u[0]])
            for s in np.arange(0.25, L, 0.5):
                P.append(a + u * s)
                D.append(u)
                N.append(-left)
    return np.array(P), np.array(D), np.array(N)


def sign_spots(end, u, half, kerbs):
    """The sign places at a section's end (end: the junction's centre, u:
    the traffic's way there): the first kerb on each side, going back into
    the section, that runs along it. [(point, side)], side +1 on the right
    of the traffic, -1 on its left."""
    tree, P, D, N = kerbs
    right = np.array([-u[1], u[0]])  # (the traffic's right: (-cos h, sin h) for forward (sin h, cos h))
    found = {}
    for s in np.arange(SIGN_MIN, SIGN_MAX, 0.5):
        c = end - u * s
        for i in tree.query_ball_point(c, half + KERB_SLACK):
            if abs(float(np.dot(D[i], u))) < 0.9:
                continue
            d = P[i] - c
            if abs(float(np.dot(d, u))) > 0.35:
                continue
            lat = float(np.dot(d, right))
            side = 1 if lat > 0 else -1
            # (its pavement away from the line, not a kerb of the middle)
            if side * float(np.dot(N[i], right)) < 0.5 or side in found:
                continue
            found[side] = (P[i] + N[i] * ON_WALK, abs(lat))
        if len(found) == 2:
            break
    return found


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--zone', default=ZONE_DIR, help='folder of web_export.py (voirie.json)')
    a = ap.parse_args()
    from scipy.spatial import cKDTree
    voirie = json.load(open(os.path.join(a.zone, 'voirie.json'), encoding='utf-8'))

    def tree_of(items, ok):
        P, D = [], []
        for it in items:
            if ok(it):
                p, d = samples(game(it['pts']), 1.0)
                P.append(p)
                D.append(d)
        P, D = np.concatenate(P), np.concatenate(D)
        return cKDTree(P), D

    bikes = tree_of(voirie['amenagements_cyclables'], lambda c: c['typeamenagement'] == 'Double sens cyclable')
    buses = tree_of(voirie['couloirs_bus'], lambda c: bool(c.get('contresens')))

    secs = []
    for t in voirie['troncons']:
        p = game(t['pts'])
        if len(p) < 2 or not inside(p):
            continue
        secs.append((t, p))
    # Section ends, for the junctions.
    ends = np.array([q for _, p in secs for q in (p[0], p[-1])])
    etree = cKDTree(ends)
    ktree = load_kerbs()
    kerbs = (cKDTree(ktree[0]),) + ktree

    ways, signs = [], []
    n_one = n_bike = n_bus = 0
    for k, (t, p) in enumerate(secs):
        if t['sens'] not in ('Conforme', 'Inverse'):
            continue
        if t['sens'] == 'Inverse':
            p = p[::-1]
        n_one += 1
        width = t.get('largeur') or 2 * HALF_DEFAULT
        half = max(2.5, width / 2)
        flags = 0
        if along_share(p, bikes) >= SHARE:
            flags |= 1
            n_bike += 1
        if along_share(p, buses) >= SHARE:
            flags |= 2
            n_bus += 1
        walk = t.get('vitesse') == '5'
        if walk:
            flags |= 4
        cm = np.round(p * 100).astype(int)
        flat = [int(flags), int(round(half * 10)), int(cm[0, 0]), int(cm[0, 1])]
        for q0, q1 in zip(cm[:-1], cm[1:]):
            flat += [int(q1[0] - q0[0]), int(q1[1] - q0[1])]
        ways.append(flat)
        # The B1 signs at the end the traffic leaves by, when it is a junction.
        end = p[-1]
        if walk or len(etree.query_ball_point(end, JUNCTION)) < 3:
            continue
        seg = p[-1] - p[-2]
        if np.hypot(*seg) < 1:
            seg = p[-1] - p[0]
        if np.hypot(*seg) < SIGN_MIN + 2:
            continue
        u = seg / np.hypot(*seg)
        spots = sign_spots(end, u, half, kerbs)
        both = sum(v[1] for v in spots.values()) >= WIDE if len(spots) == 2 else False
        # (the right of the driver coming in the wrong way: the traffic's left)
        for side in ((-1, 1) if both else (-1,)):
            if side not in spots:
                continue
            q = spots[side][0]
            h = float(np.arctan2(u[0], u[1])) % (2 * np.pi)
            signs.append([int(round(q[0] * 100)), int(round(q[1] * 100)), int(round(h / (2 * np.pi) * 256)) % 256, 1 if flags & 1 else 0])
    # Two signs of two sections at one place (a section split by a crossing
    # that is not one): the first stays.
    st = cKDTree(np.array([(s[0], s[1]) for s in signs]) / 100)
    drop = set()
    for i, j in sorted(st.query_pairs(1.5)):
        if i not in drop:
            drop.add(j)
    signs = [s for i, s in enumerate(signs) if i not in drop]
    res = {
        'licence': 'Licence Ouverte 2.0',
        'credit': 'Métropole de Lyon',
        'source': "tools/city/web_oneway.py, from the road sections, cycle and bus data of the Métropole de Lyon (voirie.json) and the kerbs of its road survey",
        'ways': ways,
        'signs': signs,
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        dump_json(res, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{len(secs)} sections in the zone, {n_one} one way ({n_bike} open to bicycles the other way, {n_bus} to buses), {len(signs)} no-entry signs')
    print(f'{OUT}: {os.path.getsize(OUT) // 1024} KB')


if __name__ == '__main__':
    main()
