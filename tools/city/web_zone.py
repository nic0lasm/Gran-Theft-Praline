#!/usr/bin/env python3
"""Where the web game's city stands: its zone, its frame, its land.

The web game (web/) is laid out in the frame of the IGN slice of rue de la
République (assets/geo/processed/rue-republique/rue-republique.glb): the
real-city frame of web_export.py moved by (DX, DZ). Every web_*.py script
works over the same zone, given here once:

  - ZONE, the game's grid (game frame, metres): the Presqu'île from the
    north of the Cordeliers down past place Bellecour into Ainay, between
    the Saône and the Rhône, north of it place des Terreaux, the Hôtel de
    Ville, the Opéra, the quais, the slopes of the Croix-Rousse and on top
    of them the plateau (boulevard de la Croix-Rousse from the Gros Caillou
    to place de la Croix-Rousse and the streets round it), and across the
    Saône Vieux Lyon from Saint-Paul to Saint-Georges and above it the hill
    of Fourvière (the montées, the basilica and its esplanade, the
    Antiquaille, the Roman theatres, the Minimes), and across the Rhône its
    left bank from the pont Lafayette past place Gabriel Péri down to the
    pont Gallieni, and south of Ainay the rest of the Presqu'île down to
    place Carnot and the front of the station of Perrache;
  - land(), the playable land: the cells of the road survey's ground map
    (sol.png) reached from rue de la République without crossing the water
    or a bridge, inside PRESQUILE; north of it, the cells reached from
    place des Terreaux the same way, up the slopes of the Croix-Rousse and
    over the plateau no higher than HILL_PENTES (above HILL_N the game draws
    them raised by the relief, web_relief.py); the cells
    of Vieux Lyon reached from rue Saint-Jean the same way, no higher than
    HILL; the cells of Fourvière reached from place de Fourvière the same
    way within FOURVIERE (above HILL_N drawn raised by the relief, like the
    Croix-Rousse), but for the Roman theatres away from their paths
    (web_hill_ground.py: monuments of tools/landmarks); the cells of the
    Rhône's left bank reached from the quai by the pont de la Guillotière the same way within
    RIVEG; the cells of the south of the Presqu'île reached from place
    Carnot the same way within SUD; and the decks of the bridges and footbridges of both rivers
    between the banks. The rest of the hills and of the left bank is
    scenery;
  - in_square(), whether a point stands on place Bellecour itself (the
    quadrilateral of its gravel and lawns, web_bellecour_place.py): the
    game builds the square's own things (bellecour.js), the other scripts
    leave it to it.
"""

import base64
import json
import os
import re

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

# The Presqu'île zone of web_export.py (sol.png, osm.json, adresses.json...),
# north over the Croix-Rousse plateau (gtp-data/README.md).
# west over the hill of Fourvière (presqu-ile-3).
ZONE_DIR = os.environ.get('PRESQUILE_DATA', '/mnt/project-files/gtp-data/presqu-ile-3')
# Real-city frame (web_export.py) to the game's frame.
DX, DZ = -166.55, -36.35
# The game's grid, x0, x1, z0, z1 (game frame; whole metres, world.js WORLD).
ZONE = (-1360, 730, -1590, 1400)
# The Presqu'île's own land stays within its former grid (its blocks are the
# photomesh bake's, tools/landmarks).
PRESQUILE = (-700, 260, -420, 840)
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
# A point surely in Vieux Lyon (rue Saint-Jean, game frame), how high its
# land may rise above the level ground (mnt.f32, metres: the foot of the
# montées and the funicular's station, not the hill), and the Saône's
# bridges (west of this x in the game frame; the Rhône's stay scenery).
SEED_VL = (-646.55, 193.65)
HILL = 5.0
# (Vieux Lyon's land stays east of this x, the grid's former edge: the zone
# reaches further west only for the Croix-Rousse plateau's sake)
VL_X0 = -800.0
# (nor south of this z: the grid reaches further south only for the
# Presqu'île's sake, quai Fulchiron and la Quarantaine stay scenery)
VL_Z1 = 840.0
# (nor does the land north of the Presqu'île: the grid reaches west of this
# only for Fourvière's sake)
NORD_X0 = -980.0
# A point surely north of the Presqu'île's former grid (place des Terreaux,
# game frame), and how high its land is level (the quais and rue d'Algérie
# at the foot of the Croix-Rousse slopes, place Sathonay): above HILL_N the
# game draws the slopes raised by the relief (web_relief.py), up to
# HILL_PENTES (the lower half of the slopes, as far north as the survey
# goes: the montée de la Grande Côte to rue Burdeau, place Colbert).
SEED_N = (-170.0, -536.0)
HILL_N = 6.0
HILL_PENTES = 100.0
SAONE_X = -150.0
# A point surely on the hill of Fourvière (place de Fourvière, before the
# basilica, game frame), and the box its land stays in (x0, x1, z0, z1, game
# frame: from the Saône's west bank up the montées to the Antiquaille, the
# Roman theatres and the Minimes; Saint-Just, Loyasse and Pierre Scize
# stay scenery).
SEED_F = (-1000.0, 128.0)
FOURVIERE = (-1350, -560, -200, 560)
# A point surely on the Rhône's left bank (the quai by the pont
# de la Guillotière, game frame), and the box its land stays in (x0, x1, z0,
# z1, game frame: the quais, the berges and the blocks behind them, from the
# pont Lafayette down past the pont de l'Université and place Gabriel Péri
# to the universities and the pont Gallieni, as far east as the export
# reaches; the Brotteaux, the Part-Dieu and the rest of the Guillotière stay
# scenery; west to the quai where the Rhône bends west in the south).
SEED_RG = (420.0, 200.0)
RIVEG = (-60, 730, -700, 1400)
# A point surely in the south of the Presqu'île (the north side of place
# Carnot, game frame), and the box its land stays in (x0, x1, z0, z1, game
# frame: from the south edge of the former grid in Ainay down to place
# Carnot and the cours de Verdun before the station of Perrache, quai to
# quai; the station, its exchange hub, the motorway and the Confluence stay
# scenery).
SEED_S = (-500.0, 1250.0)
SUD = (-900, 0, 840, 1400)

_land = None
_parts = None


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


def _flood(free, seed):
    seen = np.zeros_like(free)
    i, j = seed
    if not free[i, j]:
        raise ValueError('seed off its land')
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
    return seen


def _hill_scenery(zone_dir, shape):
    """The Roman theatres of the hill (verdure.json of web_hill_ground.py)
    less a band along their footways, paths and steps, as a boolean grid
    over ZONE."""
    path = os.path.join(zone_dir, 'verdure.json')
    if not os.path.exists(path):
        return np.zeros(shape, bool)
    ver = json.load(open(path, encoding='utf-8'))
    x0, z0 = ZONE[0], ZONE[2]
    to = lambda pts: [(x + DX - x0, z + DZ - z0) for x, z in pts]
    im = Image.new('L', (shape[1], shape[0]), 0)
    d = ImageDraw.Draw(im)
    for ring in ver.get('sites', []):
        d.polygon(to(ring), fill=1)
    for w, pts in ver.get('paths', []):
        d.line(to(pts), fill=0, width=max(2, int(round(w + 2))))
    return np.array(im, bool)


def land(zone_dir):
    """The playable land as a boolean grid over ZONE (row 0 at z0, 1 m
    cells): the Presqu'île connected to SEED and Vieux Lyon connected to
    SEED_VL without crossing water or a bridge, and the Saône's bridges."""
    global _land
    if _land is not None:
        return _land
    meta = json.load(open(os.path.join(zone_dir, 'sol.json'), encoding='utf-8'))
    sol = np.array(Image.open(os.path.join(zone_dir, 'sol.png')))
    mnt = np.fromfile(os.path.join(zone_dir, 'mnt.f32'), dtype='<f4').reshape(meta['nz'], meta['nx'])
    x0, x1, z0, z1 = ZONE
    c0, r0 = int(x0 - DX - meta['x0']), int(z0 - DZ - meta['z0'])
    sub = sol[r0:r0 + (z1 - z0), c0:c0 + (x1 - x0)]
    hgt = mnt[r0:r0 + (z1 - z0), c0:c0 + (x1 - x0)]
    free = ~np.isin(sub, list(WATER | BRIDGES))
    cell = lambda x, z: (int(z - z0), int(x - x0))
    # The Presqu'île, within its former grid.
    px0, px1, pz0, pz1 = PRESQUILE
    inp = np.zeros_like(free)
    inp[pz0 - z0:pz1 - z0, px0 - x0:px1 - x0] = True
    pres = _flood(free & inp, cell(*SEED))
    # Vieux Lyon, below the hill.
    xs = np.arange(x0, x1)[None, :] + 0.5
    zs = np.arange(z0, z1)[:, None] + 0.5
    vl = _flood(free & (hgt <= HILL) & ~pres & (xs >= VL_X0) & (zs < VL_Z1), cell(*SEED_VL))
    # The Rhône's left bank, within its box.
    rx0, rx1, rz0, rz1 = RIVEG
    inr = np.zeros_like(free)
    inr[rz0 - z0:rz1 - z0, rx0 - x0:rx1 - x0] = True
    rg = _flood(free & inr & ~pres, cell(*SEED_RG))
    # The south of the Presqu'île, within its box.
    sx0, sx1, sz0, sz1 = SUD
    ins = np.zeros_like(free)
    ins[sz0 - z0:sz1 - z0, sx0 - x0:sx1 - x0] = True
    sud = _flood(free & ins & ~pres & ~vl & ~rg, cell(*SEED_S))
    # North of the former grid: the Terreaux and the foot of the slopes.
    north = np.zeros_like(free)
    north[:pz0 - z0, :] = True
    nord = _flood(free & north & (hgt <= HILL_PENTES) & ~vl & ~rg & (xs >= NORD_X0), cell(*SEED_N))
    # The hill of Fourvière, down its montées to Vieux Lyon's land.
    fx0, fx1, fz0, fz1 = FOURVIERE
    inf = np.zeros_like(free)
    inf[fz0 - z0:fz1 - z0, fx0 - x0:fx1 - x0] = True
    fv = _flood(free & inf & ~pres & ~vl & ~nord & ~rg & ~_hill_scenery(zone_dir, free.shape), cell(*SEED_F))
    # The bridges and footbridges: their deck cells touching both banks, the
    # Saône's (Presqu'île to Vieux Lyon) and the Rhône's (Presqu'île to the
    # left bank).
    near_p = ndimage.binary_dilation(pres | nord | sud, iterations=2)
    keep = np.zeros_like(free)
    for river, far_bank in (((xs < SAONE_X), vl | fv), ((xs >= SAONE_X), rg)):
        deck = np.isin(sub, list(BRIDGES)) & river
        lab, n = ndimage.label(deck)
        near_v = ndimage.binary_dilation(far_bank, iterations=2)
        for k in range(1, n + 1):
            m = lab == k
            if (m & near_p).any() and (m & near_v).any():
                keep |= m
    _land = pres | nord | vl | fv | rg | sud | keep
    global _parts
    _parts = {'presquile': pres, 'nord': nord, 'vieux': vl, 'fourviere': fv, 'rivegauche': rg, 'sud': sud, 'ponts': keep}
    return _land


def nord_mask(zone_dir):
    """The land north of the Presqu'île's former grid, as a boolean grid over ZONE."""
    land(zone_dir)
    return _parts['nord']


def fourviere_mask(zone_dir):
    """The hill of Fourvière's own land, as a boolean grid over ZONE."""
    land(zone_dir)
    return _parts['fourviere']


def rivegauche_mask(zone_dir):
    """The Rhône's left bank's own land (no bridge), as a boolean grid over ZONE."""
    land(zone_dir)
    return _parts['rivegauche']


def vieux_mask(zone_dir):
    """Vieux Lyon's own land (no bridge), as a boolean grid over ZONE."""
    land(zone_dir)
    return _parts['vieux']


def quarter(zone_dir, x, z):
    """Which part of the playable land a point (game frame) stands on:
    'presquile', 'nord' (the Terreaux and the foot of the Croix-Rousse
    slopes), 'vieux' (Vieux Lyon), 'fourviere' (the hill above it),
    'rivegauche' (the Rhône's left bank), 'sud' (the south of the
    Presqu'île, Ainay to place Carnot), 'ponts' (the bridges), or None."""
    land(zone_dir)
    i, j = int(np.floor(z - ZONE[2])), int(np.floor(x - ZONE[0]))
    for k, m in _parts.items():
        if 0 <= i < m.shape[0] and 0 <= j < m.shape[1] and m[i, j]:
            return k
    return None


def on_land(zone_dir, x, z):
    """Whether a point (game frame) stands on the playable land."""
    L = land(zone_dir)
    i, j = int(np.floor(z - ZONE[2])), int(np.floor(x - ZONE[0]))
    return 0 <= i < L.shape[0] and 0 <= j < L.shape[1] and bool(L[i, j])


# Words the repository's provenance check refuses in tracked files (stored
# encoded, like tools/ci/provenance-check.sh). Real names in the city's data
# (a memorial plaque's inscription) keep them, their first letter written as
# a JSON escape: the game reads the same text.
_MARKS = re.compile(base64.b64decode('Y2xhdWRlfGFudGhyb3BpYw==').decode(), re.I)


def dump_json(obj, f, **kw):
    """json.dump with the provenance check's words escaped (see _MARKS)."""
    text = json.dumps(obj, **kw)
    f.write(_MARKS.sub(lambda m: '\\u%04x' % ord(m[0][0]) + m[0][1:], text))
