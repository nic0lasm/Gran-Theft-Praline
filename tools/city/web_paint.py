#!/usr/bin/env python3
"""The paint on the game's carriageways, as the Métropole photographed it.

The web game's streets had almost no markings of their own: lanes round
place Bellecour (bellecourLanes.js), the zebras of the crossings it knows,
nothing else. This script takes the real paint off the Métropole de Lyon's
orthophotograph of 2023 (5 cm, Licence Ouverte 2.0, WMS of
imagerie.data.grandlyon.com, layer ortho_2023): centre lines, lane and edge
lines, dashes, zebras, stop and give-way lines, arrows, cycle-lane bicycles,
speed numbers, parking bays, words.

  - the picture is fetched in tiles of T metres with a margin of M round them
    (cached in assets/geo/raw/lyon/ortho2023, never committed), only where
    the game has carriageway (sliceStreet.json, cells r and d, one metre
    round them for the other survey);
  - paint is a RIDGE of light: brighter than the ground on both sides of it
    across some direction, at 0.2 or 0.45 m (a sun/shade edge is brighter
    on one side only), white (little saturation) or yellow;
  - what is left out: the trees (excess green over 1.5 m round), the kerbs
    and island borders (0.25 m round the PCRS road limits, the light top of
    a kerb is a ridge too), LEAN round the buildings (the picture is not a
    true orthophotograph: roofs lean over the street), car outlines, broad light things (more than 0.32 m from their
    edge inward: car roofs, vans), thin glints (car edges), sun flecks
    under the trees (neither straight nor brighter than the sunlit road);
  - and what the orthophotograph of 2022 does not show painted too: cars,
    vans, people, glints have moved in a year, the paint has not (what was
    repainted otherwise in between is lost);
  - each piece of paint is kept straight (a rectangle) when it fills its
    oriented box, as drawn otherwise (its outline and holes, simplified to
    a centimetre or two), cut to its tile, then cut in triangles;
  - its wear: how much brighter than the road it stands, 0 (faint) to 1.

Output: web/src/world/roadPaint.json (Licence Ouverte 2.0, Métropole de
Lyon, orthophotographie 2023):
  t: the tile side; tiles: each { x, z (game frame, its corner), n vertices,
  v (base64 Int16 centimetres from the corner, x then z per vertex), i (base64
  Uint16 triangles, Uint32 when big), c (base64 Uint8 per vertex: bit 7 yellow, bits 0-6 wear 0-127) };
  seen: a 2 m grid over the zone, 1 where the carriageway was seen from
  above (not under a tree), base64 bits (row by row, x0, z0, w, h, step):
  where nothing is painted and nothing was seen, the game may keep paint of
  its own (the zebras of its crossings).

  python3 tools/city/web_paint.py [--jobs 4] [--only x0,z0] [--debug dir]
"""

import argparse
import base64
import json
import os
import subprocess
import sys
from multiprocessing import Pool

import cv2
import numpy as np
import mapbox_earcut as earcut
from shapely import affinity
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from web_zone import DX, DZ, ZONE  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(REPO, 'web', 'src', 'world', 'roadPaint.json')
GROUND = os.path.join(REPO, 'web', 'src', 'world', 'sliceStreet.json')
CACHE = os.path.join(REPO, 'assets', 'geo', 'raw', 'lyon', 'ortho2023')
PCRS = os.path.join(REPO, 'assets', 'geo', 'raw', 'lyon', 'grandlyon_pcrs_limite_voirie.geojson')
E0, N0 = 842498.0, 6519809.0
URL = ('https://imagerie.data.grandlyon.com/wms/grandlyon?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap'
       '&LAYERS=ortho_2023&STYLES=&CRS=EPSG:2154&BBOX={},{},{},{}&WIDTH={}&HEIGHT={}&FORMAT=image/png')
PX = 0.05          # metres per pixel
T = 100            # tile side (metres)
M = 4              # margin round a tile (metres)
SEEN = 2           # step of the seen grid (metres)
LEAN = 1.5         # metres round the buildings left out
VOTE_R = 0.1       # misfit between the two years' pictures (metres)
CAR_D = 0.7        # a light body holds a disk this wide (metres)...
CAR_A = 1.2        # ...over this much ground (square metres)
CAR_L = 20         # and is this much lighter than the carriageway round it
YEAR2 = 2022       # the other year
ROADC = (ord('r'), ord('d'))


def load_ground():
    import re
    G = json.load(open(GROUND, encoding='utf-8'))['ground']
    g = np.full((G['h'], G['w']), ord('n'), np.uint8)
    for j, row in enumerate(G['rows']):
        i = 0
        for c, n in re.findall(r'([a-z])(\d+)', row):
            n = int(n)
            g[j, i:i + n] = ord(c)
            i += n
    return g, G['x0'], G['z0']


def fetch(x0, z0, year=2023):
    """The picture of the tile at (x0, z0) and its margin (BGR)."""
    os.makedirs(CACHE, exist_ok=True)
    f = os.path.join(CACHE, f'{x0}_{z0}_m{M}.png' if year == 2023 else f'{x0}_{z0}_m{M}_{year}.png')
    if not os.path.exists(f):
        e0 = x0 - M - DX + E0
        n1 = N0 - (z0 - M - DZ)
        S = T + 2 * M
        n = int(round(S / PX))
        url = URL.replace('ortho_2023', f'ortho_{year}').format(e0, n1 - S, e0 + S, n1, n, n)
        for _ in range(5):
            r = subprocess.run(['curl', '-s', '-f', '-m', '240', '-o', f + '.tmp', url])
            if r.returncode == 0 and cv2.imread(f + '.tmp') is not None:
                os.rename(f + '.tmp', f)
                break
        else:
            raise RuntimeError(f'ortho tile {x0},{z0} not fetched')
    return cv2.imread(f)


G = GX0 = GZ0 = None
LIMITS = None


def init():
    global G, GX0, GZ0, LIMITS
    G, GX0, GZ0 = load_ground()
    LIMITS = []
    for f in json.load(open(PCRS, encoding='utf-8'))['features']:
        gm = f['geometry']
        for ln in gm['coordinates'] if gm['type'] == 'MultiLineString' else [gm['coordinates']]:
            LIMITS.append(np.array([(p[0] - E0 + DX, -(p[1] - N0) + DZ) for p in ln]))


def road_mask(x0, z0):
    """Carriageway cells (and one metre round) over the tile and margin."""
    S = T + 2 * M
    sub = np.zeros((S + 2, S + 2), np.uint8)
    H, W = G.shape
    i0, j0 = x0 - M - 1 - GX0, z0 - M - 1 - GZ0
    for dj in range(S + 2):
        j = j0 + dj
        if 0 <= j < H:
            a, b = max(0, i0), min(W, i0 + S + 2)
            if b > a:
                sub[dj, a - i0:b - i0] = np.isin(G[j, a:b], ROADC)
    sub = cv2.dilate(sub, np.ones((3, 3), np.uint8))
    k = int(round(1 / PX))
    big = cv2.resize(sub, ((S + 2) * k, (S + 2) * k), interpolation=cv2.INTER_NEAREST)
    n = int(round(S / PX))
    return big[k:k + n, k:k + n].astype(bool)


def build_mask(x0, z0):
    """Within LEAN of the buildings (their roofs lean over the street in
    the picture: its cornices are long light lines)."""
    S = T + 2 * M
    P = int(np.ceil(LEAN)) + 1
    sub = np.zeros((S + 2 * P, S + 2 * P), np.uint8)
    H, W = G.shape
    i0, j0 = x0 - M - P - GX0, z0 - M - P - GZ0
    for dj in range(S + 2 * P):
        j = j0 + dj
        if 0 <= j < H:
            a, b = max(0, i0), min(W, i0 + S + 2 * P)
            if b > a:
                sub[dj, a - i0:b - i0] = G[j, a:b] == ord('b')
    k = int(round(1 / PX))
    big = cv2.resize(sub, ((S + 2 * P) * k, (S + 2 * P) * k), interpolation=cv2.INTER_NEAREST)
    r = int(round(LEAN / PX))
    big = cv2.dilate(big, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)))
    n = int(round(S / PX))
    return big[P * k:P * k + n, P * k:P * k + n].astype(bool)


def limits_mask(x0, z0, n):
    """The PCRS road limits (kerbs, islands, pits) drawn 0.5 m wide."""
    m = np.zeros((n, n), np.uint8)
    ox, oz = x0 - M, z0 - M
    S = T + 2 * M
    for ln in LIMITS:
        if ln[:, 0].max() < ox or ln[:, 0].min() > ox + S or ln[:, 1].max() < oz or ln[:, 1].min() > oz + S:
            continue
        p = np.round((ln - [ox, oz]) / PX * 4).astype(np.int32)
        cv2.polylines(m, [p], False, 1, int(round(0.5 / PX)), lineType=cv2.LINE_8, shift=2)
    return m.astype(bool)


def ridges(L):
    """How much brighter than both sides of it, across the direction where
    that is most, at 0.2 or 0.45 m; and the brighter side's light."""
    H, W = L.shape
    rid = np.zeros_like(L)
    side = np.zeros_like(L)
    for d in (0.2, 0.45):
        for t in range(8):
            ang = np.pi * t / 8
            dx, dy = int(round(np.cos(ang) * d / PX)), int(round(np.sin(ang) * d / PX))
            a1 = cv2.warpAffine(L, np.float32([[1, 0, dx], [0, 1, dy]]), (W, H), borderMode=cv2.BORDER_REPLICATE)
            a2 = cv2.warpAffine(L, np.float32([[1, 0, -dx], [0, 1, -dy]]), (W, H), borderMode=cv2.BORDER_REPLICATE)
            r_ = np.minimum(L - a1, L - a2)
            better = r_ > rid
            rid = np.where(better, r_, rid)
            side = np.where(better, np.maximum(a1, a2), side)
    return rid, side


def vegetation(im):
    b, g, r = [im[..., c].astype(np.float32) for c in range(3)]
    veg = ((2 * g - r - b) > 10).astype(np.float32)
    kd = int(1.5 / PX) | 1
    return cv2.dilate((cv2.blur(veg, (kd, kd)) > 0.2).astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool)


def contrast(im):
    """The ridges of a picture as a share of the light round them."""
    L = cv2.GaussianBlur(cv2.cvtColor(im, cv2.COLOR_BGR2LAB)[..., 0].astype(np.float32), (0, 0), 0.7)
    rid, side = ridges(L)
    return rid / np.maximum(side, 40.0), rid, side, L


def detect(im, im2, road, limits):
    """Paint pieces of one picture: their labels, and per piece its facts.
    A pixel is paint where BOTH years show a ridge there (the other year's
    within VOTE_R, the pictures' misfit): what moved in between (cars,
    vans, people, glints) is not. Streets marked anew in between keep their
    plain lines from this year alone (judged harder)."""
    c1, rid, side, L = contrast(im)
    c2 = contrast(im2)[0]
    r = int(round(VOTE_R / PX))
    c2 = cv2.dilate(c2, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)))
    both = np.minimum(c1, c2)
    hsv = cv2.cvtColor(im, cv2.COLOR_BGR2HSV)
    sat = hsv[..., 1].astype(np.float32)
    hue = hsv[..., 0]
    both = cv2.GaussianBlur(both, (0, 0), 1.0)
    # hysteresis: weak ridges joined to strong ones
    strong = ((both > 0.22) & (rid > 12)).astype(np.uint8)
    weak = ((both > 0.12) & (rid > 7)).astype(np.uint8)
    def hyst(strong, weak):
        k, wl = cv2.connectedComponents(weak.astype(np.uint8), connectivity=8)
        hit = np.zeros(k, bool)
        hit[np.unique(wl[strong > 0])] = True
        hit[0] = False
        return hit[wl]
    voted = hyst(strong, weak)
    # a street marked anew since the other year (its old paint gone, its new
    # paint not there yet) shows its lines in this year only: crisp, plain
    # lines clear of cars and trees are taken from this year alone
    c1b = cv2.GaussianBlur(c1, (0, 0), 1.0)
    alone = hyst((c1b > 0.32) & (rid > 16), (c1b > 0.16) & (rid > 9))
    vmask = vegetation(im)

    def pieces_of(paint):
        white = paint & ((sat < 50) | ((L < 125) & (sat < 95)))  # (shade is blue)
        yellow = paint & (hue >= 18) & (hue <= 32) & (sat > 90) & (L > 110)
        m = ((white | yellow) & road & ~vmask & ~limits).astype(np.uint8)
        m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
        return cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)), yellow
    mv, yv = pieces_of(voted)
    ma, ya = pieces_of(alone)
    ma[cv2.dilate(mv, np.ones((9, 9), np.uint8)) > 0] = 0
    yellow = yv | ya
    nv, lab, st, _ = cv2.connectedComponentsWithStats(mv, 8)
    na, la, sta, _ = cv2.connectedComponentsWithStats(ma, 8)
    lab = np.where(la > 0, la + nv - 1, lab)
    st = np.concatenate([st, sta[1:]])
    n = nv + na - 1
    m = mv | ma
    rl = L[road & ~vmask]
    Lsun = float(np.percentile(rl, 75)) if rl.size > 1000 else 140.0
    # light bodies (car roofs, vans) and their rims
    rb = int(round(CAR_D / PX / 2))
    # (against the carriageway's light round about: sun and shade differ)
    rf = road.astype(np.float32)
    Lbg = cv2.blur(L * rf, (121, 121)) / np.maximum(cv2.blur(rf, (121, 121)), 1e-3)
    Lbg = cv2.blur(np.minimum(L, Lbg + 10) * rf, (121, 121)) / np.maximum(cv2.blur(rf, (121, 121)), 1e-3)
    light = cv2.morphologyEx(((L > Lbg + CAR_L) & road).astype(np.uint8), cv2.MORPH_OPEN,
                             cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rb + 1, 2 * rb + 1)))
    k, bl, bst, _ = cv2.connectedComponentsWithStats(light, 8)
    big = bst[:, 4] * PX * PX >= CAR_A
    big[0] = False
    rr = int(round(0.25 / PX))
    carb = big[bl].astype(np.uint8)
    # dark bodies (dark cars with their shadow), not a building's shade
    dark = cv2.morphologyEx(((L < Lbg - 25) & road).astype(np.uint8), cv2.MORPH_OPEN,
                            cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rb + 1, 2 * rb + 1)))
    k, dl, dst, _ = cv2.connectedComponentsWithStats(dark, 8)
    da = dst[:, 4] * PX * PX
    dbig = (da >= 1.5) & (da <= 40)
    dbig[0] = False
    rd = int(round(0.6 / PX))
    r3 = int(round(0.3 / PX))
    ondark = cv2.dilate(dbig[dl].astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r3 + 1, 2 * r3 + 1))) > 0
    neardark = cv2.dilate(dbig[dl].astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rd + 1, 2 * rd + 1))) > 0
    carish = cv2.dilate(carb, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rr + 1, 2 * rr + 1))) > 0
    # what is not a plain line (arrows, bicycles, words) must stand clear of
    # cars and of trees (sunflecks through a crown are bright blobs too)
    rv = int(round(3.0 / PX))
    nearveg = cv2.dilate(vmask.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rv + 1, 2 * rv + 1))) > 0
    rc = int(round(0.8 / PX))
    nearcar = cv2.dilate(carb, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rc + 1, 2 * rc + 1))) > 0
    out = []
    nxt = [n]

    def judge(i, x, y, w, h, split, strict):
        sub = lab[y:y + h, x:x + w] == i
        area = sub.sum() * PX * PX
        if area < 0.025:
            return
        ys, xs = np.nonzero(sub)
        rect = cv2.minAreaRect(np.stack([xs, ys], 1).astype(np.float32))
        rw, rh = rect[1][0] + 1, rect[1][1] + 1
        Lm = max(rw, rh) * PX
        if Lm < 0.6:
            return
        dt = cv2.distanceTransform(np.pad(sub.astype(np.uint8), 1), cv2.DIST_L2, 3)
        width = area / Lm
        fill = area / (rw * rh * PX * PX)
        lum = float(np.percentile(L[y:y + h, x:x + w][sub], 80))
        bc = float(np.median(both[y:y + h, x:x + w][sub]))
        short = min(rw, rh) * PX
        straight = (fill >= 0.55 and Lm >= 1.0 and width >= 0.045) or (fill >= 0.42 and Lm >= 1.5 and short <= 0.75)
        bright = (lum >= Lsun + 10 or bc >= 0.24) and width >= 0.06 and fill >= 0.15
        # the outline of a car (a ring or a corner round 1.6-2.2 x 3.5-5.5 m)
        car = 1.1 <= short <= 2.4 and 2.8 <= Lm <= 6.5 and fill < 0.5
        # (what is neither a plain line nor a compact sign, a long crooked
        # thing, is paint grown into cars or kerbs: cut, or left out)
        crooked = not straight and Lm > 3.0
        if dt.max() * PX > 0.32 or not (straight or bright) or car or crooked:
            # pieces joined by a thin bridge (zebra bars touching an edge
            # line, a dash and a glint): cut the bridges, judge each part
            if split:
                part = cv2.morphologyEx(sub.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3)))
                k, pl, pst, _ = cv2.connectedComponentsWithStats(part, 8)
                if k > 2:
                    lab[y:y + h, x:x + w][sub] = 0
                    for j in range(1, k):
                        nid = nxt[0]
                        nxt[0] += 1
                        lab[y:y + h, x:x + w][pl == j] = nid
                        px_, py_, pw, ph = pst[j, :4]
                        judge(nid, x + px_, y + py_, pw, ph, False, strict)
            return
        # a sliver of a light car parked there in both years: it rims a
        # broad light body (paint is never broad enough to hold a 0.7 m disk
        # over 1.2 m2)
        if carish[y:y + h, x:x + w][sub].mean() > 0.3:
            return
        # a glint on a dark car (its roof's edge, its windscreen)
        if Lm < 2.5 and ondark[y:y + h, x:x + w][sub].mean() > 0.5:
            return
        if strict:
            # seen this year only: a plain line or bar, nothing near it that
            # could have drawn it
            line = fill >= 0.7 and Lm >= 1.0 and (short <= 0.35 or short <= 0.7 and Lm >= 2.0)
            near = nearveg | nearcar | neardark
            if not line or near[y:y + h, x:x + w][sub].mean() > 0.05 or np.median(c1b[y:y + h, x:x + w][sub]) < 0.3:
                return
        if not straight and (bc < 0.2 or (nearveg | nearcar | neardark)[y:y + h, x:x + w][sub].any()):
            return
        con = float(np.median(rid[y:y + h, x:x + w][sub]) / max(30.0, float(np.median(side[y:y + h, x:x + w][sub]))))
        out.append(dict(i=i, box=(x, y, w, h), rect=rect, straight=straight and (fill >= 0.7 or short <= 0.75 and Lm >= 1.5),
                        yellow=bool(yellow[y:y + h, x:x + w][sub].mean() > 0.5),
                        wear=float(np.clip((con - 0.25) / 0.9, 0, 1))))

    lab = lab.astype(np.int32)
    for i in range(1, n):
        judge(i, *st[i, :4], True, i >= nv)
    seen = road & ~vmask
    return lab, out, seen


def polys(lab, piece, ox, oz):
    """The piece's shape in the game frame (shapely), tile margin included."""
    def to_game(pts):
        return [(ox + (px + 0.5) * PX, oz + (py + 0.5) * PX) for px, py in pts]
    if piece['straight']:
        (cx, cy), (rw, rh), ang = piece['rect']
        rw, rh = rw + 1, rh + 1
        # a line's paint is 12 cm at least (the picture blurs thin ones)
        if rw < rh:
            rw = max(rw, 0.12 / PX)
        else:
            rh = max(rh, 0.12 / PX)
        pts = cv2.boxPoints(((cx, cy), (rw, rh), ang))
        x, y = piece['box'][:2]
        return Polygon(to_game([(px + x, py + y) for px, py in pts]))
    x, y, w, h = piece['box']
    sub = np.pad((lab[y:y + h, x:x + w] == piece['i']).astype(np.uint8), 1)
    cs, hier = cv2.findContours(sub, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    if not cs:
        return None
    shapes = []
    for k, c in enumerate(cs):
        if hier[0][k][3] != -1:
            continue
        c = cv2.approxPolyDP(c, 0.6, True)[:, 0, :]
        if len(c) < 3:
            continue
        holes = []
        ch = hier[0][k][2]
        while ch != -1:
            hc = cv2.approxPolyDP(cs[ch], 0.6, True)[:, 0, :]
            if len(hc) >= 3:
                holes.append(to_game([(px + x - 1, py + y - 1) for px, py in hc]))
            ch = hier[0][ch][0]
        p = Polygon(to_game([(px + x - 1, py + y - 1) for px, py in c]), holes)
        if not p.is_valid:
            p = p.buffer(0)
        shapes.append(p)
    if not shapes:
        return None
    # the outline runs through the edge pixels' centres: half a pixel out
    return unary_union(shapes).buffer(PX * 0.5, join_style=2)


def triangulate(poly):
    """Triangles of a polygon (or multipolygon): vertices, indices."""
    V, I = [], []
    parts = poly.geoms if hasattr(poly, 'geoms') else [poly]
    for p in parts:
        if p.is_empty or p.area < 1e-4 or p.geom_type != 'Polygon':
            continue
        p = p.simplify(0.01)
        if p.is_empty or p.geom_type != 'Polygon':
            continue
        rings = [np.array(p.exterior.coords)[:-1]] + [np.array(r.coords)[:-1] for r in p.interiors]
        rings = [r for r in rings if len(r) >= 3]
        if not rings:
            continue
        verts = np.concatenate(rings)
        ends = np.cumsum([len(r) for r in rings]).astype(np.uint32)
        tri = earcut.triangulate_float64(verts, ends)
        base = len(V)
        V.extend(verts.tolist())
        I.extend((np.asarray(tri) + base).tolist())
    return V, I


def tile_has_road(x0, z0):
    i0, j0 = x0 - GX0, z0 - GZ0
    sub = G[max(0, j0):max(0, j0 + T), max(0, i0):max(0, i0 + T)]
    return sub.size and np.isin(sub, ROADC).sum() > 40


def do_tile(args):
    x0, z0, debug = args
    if not tile_has_road(x0, z0):
        return None
    im = fetch(x0, z0)
    n = im.shape[0]
    road = road_mask(x0, z0)
    if road.shape != im.shape[:2]:
        road = cv2.resize(road.astype(np.uint8), (im.shape[1], im.shape[0]), interpolation=cv2.INTER_NEAREST).astype(bool)
    limits = limits_mask(x0, z0, n) | build_mask(x0, z0)
    lab, pieces, seen = detect(im, fetch(x0, z0, YEAR2), road, limits)
    core = box(x0, z0, x0 + T, z0 + T)
    V, I, C = [], [], []
    for pc in pieces:
        p = polys(lab, pc, x0 - M, z0 - M)
        if p is None or p.is_empty:
            continue
        p = p.intersection(core)
        if p.is_empty or p.area < 0.01:
            continue
        v, i = triangulate(p)
        if not i:
            continue
        base = len(V)
        V.extend(v)
        I.extend(k + base for k in i)
        code = (128 if pc['yellow'] else 0) | int(round(pc['wear'] * 127))
        C.extend([code] * len(v))
    if debug:
        dbg = im.copy()
        dbg[~road] = (dbg[~road] * 0.45).astype(np.uint8)
        for pc in pieces:
            x, y, w, h = pc['box']
            sub = lab[y:y + h, x:x + w] == pc['i']
            dbg[y:y + h, x:x + w][sub] = (0, 255, 255) if pc['yellow'] else (255, 0, 255)
        cv2.imwrite(os.path.join(debug, f'{x0}_{z0}.jpg'), dbg, [cv2.IMWRITE_JPEG_QUALITY, 80])
    # seen: per SEEN-metre cell of the core, any carriageway seen from above
    k = int(round(M / PX))
    s = seen[k:k + int(T / PX), k:k + int(T / PX)]
    c = int(round(SEEN / PX))
    sg = s.reshape(T // SEEN, c, T // SEEN, c).mean(axis=(1, 3)) > 0.3
    if not I:
        return dict(x=x0, z=z0, seen=sg, v=None)
    V = np.round((np.array(V) - [x0, z0]) * 100).astype(np.int16)
    return dict(x=x0, z=z0, seen=sg, v=V, i=np.array(I, np.uint16 if len(V) < 65536 else np.uint32), c=np.array(C, np.uint8))


def b64(a):
    return base64.b64encode(np.ascontiguousarray(a).tobytes()).decode('ascii')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--jobs', type=int, default=4)
    ap.add_argument('--only', default=None, help='x0,z0 of one tile (a test)')
    ap.add_argument('--debug', default=None, help='folder for overlay pictures')
    args = ap.parse_args()
    if args.debug:
        os.makedirs(args.debug, exist_ok=True)
    x0s = range(ZONE[0] // T * T, ZONE[1], T)
    z0s = range(ZONE[2] // T * T, ZONE[3], T)
    jobs = [(x, z, args.debug) for z in z0s for x in x0s]
    if args.only:
        ox, oz = (int(v) for v in args.only.split(','))
        jobs = [(ox, oz, args.debug)]
    with Pool(args.jobs, initializer=init) as pool:
        res = [r for r in pool.imap_unordered(do_tile, jobs, chunksize=1) if r is not None]
    if args.only:
        r = res[0] if res else None
        print('triangles', 0 if not r or r['v'] is None else len(r['i']) // 3)
        return
    res.sort(key=lambda r: (r['z'], r['x']))
    gx0, gz0 = ZONE[0] // T * T, ZONE[2] // T * T
    gw, gh = (max(x0s) + T - gx0) // SEEN, (max(z0s) + T - gz0) // SEEN
    seen = np.zeros((gh, gw), np.uint8)
    tiles = []
    tri = 0
    for r in res:
        j, i = (r['z'] - gz0) // SEEN, (r['x'] - gx0) // SEEN
        seen[j:j + T // SEEN, i:i + T // SEEN] = r['seen']
        if r['v'] is None:
            continue
        tiles.append({'x': r['x'], 'z': r['z'], 'n': int(len(r['v'])), 'big': int(r['i'].dtype == np.uint32), 'v': b64(r['v']), 'i': b64(r['i']), 'c': b64(r['c'])})
        tri += len(r['i']) // 3
    out = {
        'src': 'Métropole de Lyon, orthophotographie 2023 (Licence Ouverte 2.0)',
        't': T,
        'tiles': tiles,
        'seen': {'x0': gx0, 'z0': gz0, 'w': gw, 'h': gh, 'step': SEEN, 'bits': b64(np.packbits(seen.ravel()))},
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, separators=(',', ':'), ensure_ascii=False)
    print(f'{len(tiles)} tiles, {tri} triangles, {os.path.getsize(OUT) / 1e6:.1f} MB -> {OUT}')


if __name__ == '__main__':
    main()
