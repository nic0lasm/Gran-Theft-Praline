#!/usr/bin/env python3
"""The relief of the web game: how far the slopes of the Croix-Rousse and
the hill of Fourvière rise above the game's level ground.

The game's ground is level (y 0): the Presqu'île, the Terreaux and Vieux Lyon
are drawn flat, their real few metres of rise left out. The slopes of the
Croix-Rousse climb 40 m and more in a few hundred metres: the game draws them
bent, every vertex raised by the relief under it (web/src/world/relief.js),
while it keeps walking and driving on its level grid.

The relief comes from IGN's LiDAR HD terrain model (MNT, bare ground, 0.5 m,
Licence Ouverte 2.0), read at 1 m from the Géoplateforme's WMS as raw
floats and kept in tools/city/cache (not tracked). Above the level ground
y = NGF - 167.8 (web_export.py), a cell rises by

    h = 0                       g <= Y0
    h = (g - Y0)^2 / (2 W)      Y0 < g < Y0 + W
    h = g - Y0 - W / 2          g >= Y0 + W

(g the ground, smoothed over SMOOTH m), only on the land reached from the
slopes (SEEDS: the Croix-Rousse, between the Saône and the Rhône, and
Fourvière across the Saône) without crossing a river: the Presqu'île and
Vieux Lyon stay level. Y0 is HILL_N of web_zone.py: the land kept level
north of the Presqu'île rises no higher, so nothing of it moves. It fades to
0 over the last FADE m of the grid.

Writes web/src/world/relief.json: the grid in the game frame (x0, z0 of the
first cell's centre, step, nx, nz, row 0 north), heights in centimetres as
little-endian uint16, base64.

    python3 tools/city/web_relief.py        (from the repository's root)
"""

import base64
import json
import os
import sys
import urllib.request

import numpy as np
from scipy import ndimage

sys.path.insert(0, os.path.dirname(__file__))
from web_zone import DX, DZ, HILL_N  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'cache')
OUT = os.path.join(HERE, '..', '..', 'web', 'src', 'world', 'relief.json')
# Lambert-93 box of the LiDAR read (E0, N0, E1, N1), 1 m pixels.
BOX = (841100, 6519200, 843098, 6521420)
LAYER = 'IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93'
WMS = 'https://data.geopf.fr/wms-r/wms'
# web_export.py's real frame: x = E - E0, z = -(N - N0), y = NGF - Y_NGF.
E0, N0, Y_NGF = 842498, 6519809, 167.8
Y0, W = HILL_N, 2.0
SMOOTH = 3.0
FADE = 40.0
STEP = 2
# Points surely on the slopes (montée de la Grande Côte; place de
# Fourvière, across the Saône), game frame.
SEEDS = ((-150.0, -900.0), (-1000.0, 128.0))
# Below this the ground is a river's water (y, metres).
WATER_Y = -3.5


def lidar():
    os.makedirs(CACHE, exist_ok=True)
    w, h = BOX[2] - BOX[0], BOX[3] - BOX[1]
    path = os.path.join(CACHE, 'lidar-hd-mnt-%d-%d-%d-%d.f32' % BOX)
    if not os.path.exists(path):
        url = (f'{WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS={LAYER}&STYLES='
               f'&CRS=EPSG:2154&BBOX={BOX[0]},{BOX[1]},{BOX[2]},{BOX[3]}&WIDTH={w}&HEIGHT={h}'
               '&FORMAT=image/x-bil;bits=32')
        with urllib.request.urlopen(url, timeout=300) as r:
            data = r.read()
        if len(data) != w * h * 4:
            raise SystemExit(f'LiDAR read: {len(data)} bytes, expected {w * h * 4}')
        open(path, 'wb').write(data)
    a = np.fromfile(path, dtype='<f4').reshape(h, w)
    # Row 0 north (N1), column 0 west (E0); cell centres.
    return a


def main():
    a = lidar()
    g = a - Y_NGF
    g = ndimage.gaussian_filter(g, SMOOTH)
    h, w = g.shape
    # Game frame of the cell centres.
    gx0 = BOX[0] - E0 + 0.5 + DX
    gz0 = -(BOX[3] - N0) + 0.5 + DZ
    land = ndimage.binary_erosion(g > WATER_Y, iterations=2)
    lab, _ = ndimage.label(land)
    keep = np.zeros_like(land)
    for sx, sz in SEEDS:
        i, j = int(round(sz - gz0)), int(round(sx - gx0))
        if not lab[i, j]:
            raise SystemExit('seed off the land')
        keep |= lab == lab[i, j]
    mask = ndimage.binary_dilation(keep, iterations=3).astype(np.float32)
    mask = ndimage.gaussian_filter(mask, 2.0)
    t = g - Y0
    hgt = np.where(t <= 0, 0.0, np.where(t < W, t * t / (2 * W), t - W / 2))
    hgt *= mask
    # Fade to 0 at the grid's edges.
    yy, xx = np.mgrid[0:h, 0:w]
    edge = np.minimum.reduce([yy, xx, h - 1 - yy, w - 1 - xx]).astype(np.float32)
    hgt *= np.clip(edge / FADE, 0, 1)
    hgt = hgt[::STEP, ::STEP]
    # (cell centres of the subsampled grid)
    x0, z0 = gx0, gz0
    cm = np.clip(np.round(hgt * 100), 0, 65535).astype('<u2')
    out = {
        'licence': 'Licence Ouverte 2.0',
        'credit': 'IGN, LiDAR HD (MNT)',
        'source': 'tools/city/web_relief.py',
        'x0': round(x0, 2), 'z0': round(z0, 2), 'step': STEP,
        'nx': int(cm.shape[1]), 'nz': int(cm.shape[0]),
        'y0': Y0, 'w': W, 'max': round(float(hgt.max()), 2),
        'cm': base64.b64encode(cm.tobytes()).decode(),
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, separators=(',', ':'))
        f.write('\n')
    print(f'relief {cm.shape[1]} x {cm.shape[0]} cells of {STEP} m, max {hgt.max():.1f} m, '
          f'{(hgt > 0.05).mean() * 100:.0f} % raised, {os.path.getsize(OUT) / 1e3:.0f} kB')


def field(path=OUT):
    """The relief written by main() as a function h(x, z) of the game frame
    (bilinear, 0 off the grid), and LIFT: what real heights lose where it
    rises fully (h = g - Y0 - W / 2)."""
    d = json.load(open(path, encoding='utf-8'))
    a = np.frombuffer(base64.b64decode(d['cm']), dtype='<u2').reshape(d['nz'], d['nx']).astype(np.float32) / 100
    x0, z0, st, nx, nz = d['x0'], d['z0'], d['step'], d['nx'], d['nz']

    def h(x, z):
        gx, gz = (x - x0) / st, (z - z0) / st
        i, j = int(np.floor(gx)), int(np.floor(gz))
        if i < 0 or j < 0 or i >= nx - 1 or j >= nz - 1:
            return 0.0
        fx, fz = gx - i, gz - j
        top = a[j, i] + (a[j, i + 1] - a[j, i]) * fx
        bot = a[j + 1, i] + (a[j + 1, i + 1] - a[j + 1, i]) * fx
        return float(top + (bot - top) * fz)
    return h, d['y0'] + d['w'] / 2


def drop(h, lift, x, z, dy=0.0):
    """How much lower to give a real height (y_real + dy) standing at (x, z)
    so that, raised by the relief there, it stands at y_real - lift on the
    slopes (where h passes 2 m; nothing on the level land, in between a
    blend): the game's own buildings keep their real roofs, level."""
    r = h(x, z)
    k = min(1.0, r / 2.0)
    k = k * k * (3 - 2 * k)
    return k * (r + lift + dy)


if __name__ == '__main__':
    main()
