#!/usr/bin/env python3
"""Where the web game's city stands: its zone, its frame, its land.

The web game (web/) is laid out in the frame of the IGN slice of rue de la
République (assets/geo/processed/rue-republique/rue-republique.glb): the
real-city frame of web_export.py moved by (DX, DZ). Every web_*.py script
works over the same zone, given here once:

  - ZONE, the game's grid (game frame, metres): the Presqu'île from the
    north of the Cordeliers down past place Bellecour into Ainay, between
    the Saône and the Rhône, with a strip of water and of the far banks;
  - land(), the playable land: the cells of the road survey's ground map
    (sol.png) reached from rue de la République without crossing the water
    or a bridge, inside ZONE. The far banks are scenery;
  - in_square(), whether a point stands on place Bellecour itself (the
    quadrilateral of its gravel and lawns, web_bellecour_place.py): the
    game builds the square's own things (bellecour.js), the other scripts
    leave it to it.
"""

import json
import os

import numpy as np
from PIL import Image

# The Presqu'île zone of web_export.py (sol.png, osm.json, adresses.json...).
ZONE_DIR = '/mnt/project-files/gtp-data/presqu-ile'
# Real-city frame (web_export.py) to the game's frame.
DX, DZ = -166.55, -36.35
# The game's grid, x0, x1, z0, z1 (game frame; whole metres, world.js WORLD).
ZONE = (-700, 260, -420, 840)
# Place Bellecour: its centre and axes (web_bellecour.py, real-city frame)
# and its quadrilateral NW, NE, SE, SW in (u, v) (bellecourPlace.json quad).
SQ_C = np.array([-112.6, 596.8])
SQ_U = np.array([0.971, 0.239])
SQ_V = np.array([-0.239, 0.971])
SQ_QUAD = [(-119.0, -100.9), (156.0, -71.8), (137.1, 91.5), (-163.3, 90.6)]
# sol.png codes that stop the flood: water, bridges and footbridges.
WATER = {4}
BRIDGES = {8, 18, 19}
# A point surely on the Presqu'île (rue de la République, game frame).
SEED = (10.0, 0.0)

_land = None


def inside(x, z, m=0.0):
    """Within ZONE (game frame), m metres in from its edges."""
    return ZONE[0] + m <= x < ZONE[1] - m and ZONE[2] + m <= z < ZONE[3] - m


def _quad():
    return [SQ_C + u * SQ_U + v * SQ_V + (DX, DZ) for u, v in SQ_QUAD]


def square_st(x, z):
    """(s, t) of a point (game frame) in the square's quadrilateral: s from
    its west side (0) to its east side (1), t from north (0) to south (1)."""
    nw, ne, se, sw = _quad()
    p = np.array([x, z], float)
    s, t = 0.5, 0.5
    for _ in range(30):
        f = (1 - s) * (1 - t) * nw + s * (1 - t) * ne + s * t * se + (1 - s) * t * sw - p
        ds = (1 - t) * (ne - nw) + t * (se - sw)
        dt = (1 - s) * (sw - nw) + s * (se - ne)
        step = np.linalg.solve(np.array([ds, dt]).T, f)
        s, t = s - step[0], t - step[1]
        if abs(step).max() < 1e-7:
            break
    return float(s), float(t)


def in_square(x, z, m=0.0):
    """On place Bellecour (game frame), m metres in from its edges (a
    negative m takes a band round it too)."""
    s, t = square_st(x, z)
    ms, mt = m / 290.0, m / 180.0
    return ms <= s <= 1 - ms and mt <= t <= 1 - mt


def land(zone_dir):
    """The playable land as a boolean grid over ZONE (row 0 at z0, 1 m
    cells): connected to SEED without crossing water or a bridge."""
    global _land
    if _land is not None:
        return _land
    meta = json.load(open(os.path.join(zone_dir, 'sol.json'), encoding='utf-8'))
    sol = np.array(Image.open(os.path.join(zone_dir, 'sol.png')))
    x0, x1, z0, z1 = ZONE
    c0, r0 = int(x0 - DX - meta['x0']), int(z0 - DZ - meta['z0'])
    sub = sol[r0:r0 + (z1 - z0), c0:c0 + (x1 - x0)]
    free = ~np.isin(sub, list(WATER | BRIDGES))
    seen = np.zeros_like(free)
    i, j = int(SEED[1] - z0), int(SEED[0] - x0)
    stack = [(i, j)]
    seen[i, j] = True
    h, w = free.shape
    while stack:
        a, b = stack.pop()
        for da, db in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            p, q = a + da, b + db
            if 0 <= p < h and 0 <= q < w and free[p, q] and not seen[p, q]:
                seen[p, q] = True
                stack.append((p, q))
    _land = seen
    return seen


def on_land(zone_dir, x, z):
    """Whether a point (game frame) stands on the playable land."""
    L = land(zone_dir)
    i, j = int(np.floor(z - ZONE[2])), int(np.floor(x - ZONE[0]))
    return 0 <= i < L.shape[0] and 0 <= j < L.shape[1] and bool(L[i, j])
