#!/usr/bin/env python3
"""The real steps of the Croix-Rousse slopes (the montées, passages and the
steps up to doors) for the web game.

The relief (web_relief.py) draws the slopes as smooth ramps: it is the
LiDAR ground smoothed over a few metres, and the game walks on it level.
The Métropole's road survey (voirie.json « marches », Licence Ouverte 2.0)
draws every step of the city, mostly as its nosing (a line), a few as an
outline. Each one on the slopes (where the relief rises) is kept here, a
nosing given its tread up the slope to the next nosing of its flight, so
that the game lays it as a stone block over the ramp
(web/src/world/steps.js): its tread level at the ramp's height under its
upper edge, its riser down to the ramp below it. Nosings with no rise across
them (doorsteps along a street climbing beside them) are left out.

Writes web/src/world/steps.json: {"pts": [x, z, ...] (game frame, cm
rounded), "n": [corners of each step], "top": [tread heights above the level
ground, cm]}.

    python3 tools/city/web_steps.py        (from the repository's root)
"""

import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from web_relief import field  # noqa: E402
from web_zone import DX, DZ, ZONE, ZONE_DIR, dump_json, on_land  # noqa: E402

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'web', 'src', 'world', 'steps.json')
# where the relief rises less, the steps stay as the level ground draws them
MIN_RISE = 0.3
# a step's outline: at most this long and this deep (else not a step:
# a landing, or a survey slip)
MAX_LEN, MAX_DEPTH = 30.0, 1.2
# the top step's tread, when no nosing follows it up
NOSE = 0.35


def main():
    voirie = json.load(open(os.path.join(ZONE_DIR, 'voirie.json'), encoding='utf-8'))
    h, _lift = field()
    x0, x1, z0, z1 = ZONE
    polys, lines = [], []
    for m in voirie.get('marches', []):
        p = np.array(m, float)[:, :2] + (DX, DZ)
        if len(p) > 3 and np.allclose(p[0], p[-1]):
            p = p[:-1]
        c = p.mean(0)
        if not (x0 < c[0] < x1 and z0 < c[1] < z1) or min(h(x, z) for x, z in p) < MIN_RISE:
            continue
        if not on_land(ZONE_DIR, *c):  # (off the land the photomesh draws them)
            continue
        (lines if len(p) == 2 else polys).append(p)
    # Most steps are drawn as their nosing, a line: the tread runs from it up
    # the slope to the next nosing of the flight (or NOSE m at the top step).
    mids = np.array([l.mean(0) for l in lines]) if lines else np.zeros((0, 2))
    dirs = []
    for l in lines:
        e = l[1] - l[0]
        dirs.append(e / max(np.hypot(*e), 1e-6))
    for k, l in enumerate(lines):
        u = dirs[k]
        n = np.array([-u[1], u[0]])
        c = mids[k]
        rise = h(*(c + n * 0.6)) - h(*(c - n * 0.6))
        if abs(rise) < 0.03:
            continue  # (no slope across it: a doorstep, its rise not in the relief)
        if rise < 0:
            n = -n
        L = np.hypot(*(l[1] - l[0]))
        if L > MAX_LEN or L < 0.4:
            continue
        d = NOSE
        near = np.nonzero(np.hypot(*(mids - c).T) < L / 2 + 1.2)[0]
        for j in near:
            if j == k or abs(dirs[j] @ u) < 0.9:
                continue
            off = (mids[j] - c) @ n
            lat = abs((mids[j] - c) @ u)
            if 0.15 < off < d and lat < L / 2 + 0.5:
                d = off
        polys.append(np.array([l[0], l[1], l[1] + n * d, l[0] + n * d]))
    pts, ns, tops = [], [], []
    for p in polys:
        e = np.roll(p, -1, 0) - p
        Ls = np.hypot(e[:, 0], e[:, 1])
        k = int(np.argmax(Ls))
        u = e[k] / max(Ls[k], 1e-6)
        depth = np.ptp((p - p[0]) @ np.array([-u[1], u[0]]))
        if Ls[k] > MAX_LEN or depth > MAX_DEPTH or depth < 0.05:
            continue
        pts += [round(float(v), 2) for xy in p for v in xy]
        ns.append(len(p))
        tops.append(round(max(h(x, z) for x, z in p) * 100))
    dump_json({'pts': pts, 'n': ns, 'top': tops}, open(OUT, 'w', encoding='utf-8'), separators=(',', ':'))
    print(len(ns), 'steps')


if __name__ == '__main__':
    main()
