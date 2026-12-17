#!/usr/bin/env python3
"""The paint on the game's carriageways, as the Métropole photographed it.

The web game's streets had almost no markings of their own: lanes round
place Bellecour (bellecourLanes.js), the zebras of the crossings it knows,
nothing else. This script takes the real paint off the Métropole de Lyon's
orthophotograph of 2023 (5 cm, Licence Ouverte 2.0, WMS of
imagerie.data.grandlyon.com, layer ortho_2023): centre lines, lane and edge
lines, dashes, zebras, stop and give-way lines, arrows, cycle-lane bicycles,
the word BUS, parking bays.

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
  - its wear: how much brighter than the road it stands, 0 (faint) to 1;
  - the signs (arrows, cycle figurines and their small arrows, the word
    BUS) are drawn as the road signing instruction draws them
    (paint_signs.py), where they fit the picture: what is lighter than the
    asphalt round it (Otsu's threshold over the group) must fill the
    drawing and leave its box round it bare (an arrow's head out to its
    wings, its shaft thin), the light must follow the drawing in the
    picture (correlation 0.7, in 2022 too unless crisp: 0.85), its edges
    sharp; a figurine's small arrow only by a figurine, the letters of BUS
    each in its third of the word's box;
  - by a parked car (light or dark body, 0.6-0.8 m round), only crisp
    paint; a short piece (under 2 m) only on bare asphalt (a light edge
    with a car, a bicycle, a person right by it is theirs); a small blob
    (under 1.5 m) only a dash.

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
    c2, _, _, L2 = contrast(im2)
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
    lab = lab.astype(np.int32)
    # the signs first (an arrow's head is broad, a figurine is crooked: the
    # pieces' judge would drop them)
    # (the game's carriageway is another survey's, a metre or two off in
    # places: a sign there is looked for a little further out)
    rs = int(round(1.5 / PX))
    wide = cv2.dilate(road.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rs + 1, 2 * rs + 1))) > 0
    sm1, sm2 = sign_masks(L, L2, sat, hue, wide & ~vmask & ~limits)
    done = np.zeros(L.shape, bool)
    found = []
    for src_, strict_ in ((sm1 & sm2, False), (sm1 & ~cv2.dilate((sm1 & sm2).astype(np.uint8), np.ones((9, 9), np.uint8)).astype(bool), True)):
        found += signs(src_.astype(np.uint8), carish, L, L2, strict_, done)
    # (a cycle lane's small arrow goes with a figurine: alone, it is the end
    # of a line as likely)
    from paint_signs import SMALL
    bikes = [np.concatenate([o for o, hs in s['rings']]).mean(0) for s in found if s['name'] == 'velo']
    taken = np.zeros(L.shape, bool)
    for s in found:
        c = np.concatenate([o for o, hs in s['rings']]).mean(0)
        if s['name'] in SMALL and (not bikes or min(np.hypot(*(c - b)) for b in bikes) * PX > 3.5):
            continue
        # (its middle on the game's carriageway: a sign on a cycle track
        # up on the pavement, where the game draws pavement, is not drawn)
        ci, cj = int(round(c[0])), int(round(c[1]))
        if not (0 <= cj < road.shape[0] and 0 <= ci < road.shape[1] and road[cj, ci]):
            continue
        sl_y, sl_x, obs = s['px']
        taken[sl_y, sl_x] |= obs
        con = float(np.median(rid[sl_y, sl_x][obs]) / max(30.0, float(np.median(side[sl_y, sl_x][obs]))))
        out.append(dict(sign=s['name'], f=s['f'], tc=s.get('tc', 0), ec=s.get('ec', 0), n1=s.get('n1', 0), n2=s.get('n2', 0), rings=s['rings'], straight=False,
                        yellow=bool(yellow[sl_y, sl_x][obs].mean() > 0.5), wear=float(np.clip((con - 0.25) / 0.9, 0, 1))))
    # their pixels are theirs: no piece of them is judged again
    lab[cv2.dilate(taken.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0] = 0

    k_near = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    k_far = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (41, 41))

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
        # a small blob is a dash or nothing (a tail light, a person, a
        # sunfleck: the signs, arrows and figurines, are matched apart)
        if Lm < 1.5 and not (fill >= 0.7 and short <= 0.35):
            return
        if Lm < 2.0:
            # and a dash lies on bare asphalt: a short light edge with a car
            # (or a bicycle, a person) right by it is that car's
            x0_, y0_ = max(0, x - 22), max(0, y - 22)
            x1_, y1_ = min(L.shape[1], x + w + 22), min(L.shape[0], y + h + 22)
            s2 = np.zeros((y1_ - y0_, x1_ - x0_), np.uint8)
            s2[y - y0_:y - y0_ + h, x - x0_:x - x0_ + w] = sub
            ring = (cv2.dilate(s2, k_far) > 0) & ~(cv2.dilate(s2, k_near) > 0) & road[y0_:y1_, x0_:x1_]
            if ring.sum() > 50:
                dev = np.abs(L[y0_:y1_, x0_:x1_] - Lbg[y0_:y1_, x0_:x1_])[ring]
                if (dev > 28).mean() > 0.22:
                    return
        # by a parked car: only crisp paint (a ragged strip along a car's side
        # is its rim or its shadow's edge, a short blob its chrome)
        nc = float((nearcar | neardark)[y:y + h, x:x + w][sub].mean())
        if nc > 0.3 and not (straight and fill >= 0.7 and (Lm >= 1.0 or short <= 0.3)):
            return
        con = float(np.median(rid[y:y + h, x:x + w][sub]) / max(30.0, float(np.median(side[y:y + h, x:x + w][sub]))))
        out.append(dict(i=i, box=(x, y, w, h), rect=rect, straight=straight and (fill >= 0.7 or short <= 0.75 and Lm >= 1.5),
                        yellow=bool(yellow[y:y + h, x:x + w][sub].mean() > 0.5),
                        wear=float(np.clip((con - 0.25) / 0.9, 0, 1)),
                        nc=nc, lm=Lm, short=short, fill=fill))

    for i in range(1, n):
        judge(i, *st[i, :4], True, i >= nv)
    out = zebras(out, lab, L, L2, road)
    seen = road & ~vmask
    return lab, out, seen



def _axis(pc):
    (cx, cy), (rw, rh), a = pc['rect']
    x, y = pc['box'][:2]
    t = np.radians(a if rw >= rh else a + 90)
    return np.array([x + cx, y + cy]), np.array([np.cos(t), np.sin(t)])


def _bar_mask(c, u, length, width, shape):
    """A bar's pixels: centre c and axis u in pixels, sizes in metres."""
    ang = np.degrees(np.arctan2(u[1], u[0]))
    pts = cv2.boxPoints(((float(c[0]), float(c[1])), (length / PX, width / PX), float(ang)))
    m = np.zeros(shape, np.uint8)
    cv2.fillPoly(m, [np.round(pts * 4).astype(np.int32)], 1, shift=2)
    return m.astype(bool)


def zebras(out, lab, L, L2, road):
    """Zebras made whole: a car or a passer-by on a crossing in one year
    hides a bar or cuts it short. Along a row of three whole bars or more
    (parallel, a metre or so apart), each place of the row, and the next
    places on, gets its bar where either year shows a light bar there
    against the dark gaps beside it."""
    bars = [pc for pc in out if pc['straight'] and pc['fill'] >= 0.65
            and 0.35 <= pc['short'] <= 0.7 and 2.0 <= pc['lm'] <= 6.5]
    ax = [_axis(pc) for pc in bars]
    n = len(bars)
    root = list(range(n))
    def find(i):
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i
    for i in range(n):
        for j in range(i + 1, n):
            (c, u), (c2, u2) = ax[i], ax[j]
            if abs(float(u @ u2)) < 0.97 or abs(bars[i]['lm'] - bars[j]['lm']) > 0.35 * max(bars[i]['lm'], bars[j]['lm']):
                continue
            d = (c2 - c) * PX
            if 0.8 <= abs(float(d @ np.array([-u[1], u[0]]))) <= 1.6 and abs(float(d @ u)) <= 0.6:
                root[find(i)] = find(j)
    rows = {}
    for i in range(n):
        rows.setdefault(find(i), []).append(i)
    drop, add = set(), []
    for row in rows.values():
        if len(row) < 3:
            continue
        u = ax[row[0]][1]
        nrm = np.array([-u[1], u[0]])
        cs = np.array([ax[i][0] for i in row])
        t = (cs - cs[0]) @ nrm * PX
        o = np.argsort(t)
        t, row, cs = t[o], [row[k] for k in o], cs[o]
        gaps = np.diff(t)
        sp = float(np.median(gaps[gaps < 1.7])) if (gaps < 1.7).any() else 0
        if not 0.8 <= sp <= 1.6:
            continue
        length = float(np.median([bars[i]['lm'] for i in row]))
        width = float(np.median([bars[i]['short'] for i in row]))
        along = float(np.median((cs - cs[0]) @ u))
        base = cs[0] + along * u
        wear = float(np.median([bars[i]['wear'] for i in row]))
        yel = sum(bars[i]['yellow'] for i in row) * 2 > len(row)
        have = {int(round(tk / sp)): i for tk, i in zip(t, row)}
        k0, k1 = min(have), max(have)
        def bar_ok(k):
            c = base + k * sp / PX * nrm
            R = _bar_mask(c, u, length, width, L.shape)
            if R.sum() < 50 or road[R].mean() < 0.8:
                return False
            G = (_bar_mask(c + sp / 2 / PX * nrm, u, length, (sp - width) * 0.6, L.shape)
                 | _bar_mask(c - sp / 2 / PX * nrm, u, length, (sp - width) * 0.6, L.shape))
            if G.sum() < 50:
                return False
            for Ly in (L, L2):
                g = float(np.median(Ly[G]))
                if float(np.median(Ly[R])) - g > 25 and (Ly[R] > g + 20).mean() > 0.6:
                    return c
            return False
        ks = list(range(k0, k1 + 1))
        for step in (-1, 1):
            k = k0 - 1 if step < 0 else k1 + 1
            for _ in range(8):
                if k in have or bar_ok(k) is False:
                    break
                ks.append(k)
                k += step
        for k in ks:
            i = have.get(k)
            if i is not None and bars[i]['lm'] >= 0.85 * length:
                continue
            c = bar_ok(k)
            if c is False:
                continue
            R = _bar_mask(c, u, length, width, L.shape)
            # (a cut piece of it is replaced by the whole bar)
            for pc in out:
                if pc['straight'] and not pc.get('sign') and pc['lm'] < length:
                    pcc = _axis(pc)[0]
                    yi, xi = int(round(pcc[1])), int(round(pcc[0]))
                    if 0 <= yi < R.shape[0] and 0 <= xi < R.shape[1] and R[yi, xi]:
                        drop.add(id(pc))
            nid = int(lab.max()) + 1
            lab[R & (lab == 0)] = nid
            add.append(dict(i=nid, box=(0, 0, L.shape[1], L.shape[0]),
                            rect=((float(c[0]), float(c[1])), (length / PX - 1, width / PX - 1), float(np.degrees(np.arctan2(u[1], u[0])))),
                            straight=True, yellow=yel, wear=wear, nc=0.0, lm=length, short=width, fill=1.0))
    return [pc for pc in out if id(pc) not in drop] + add


# ---- the signs (arrows, cycle figurines, BUS): matched to the instruction's
# drawings and painted as drawn there, where the picture is too worn or too
# blurred to draw them itself

SIGN_GAP = 0.2     # pieces this close are one sign (metres)
WORD_GAP = 0.55    # letters this close are one word (metres)
CANDS = None      # (a list to gather every candidate in: tuning)
SIGN_F = 0.62      # how well a sign must fit what is painted (F1 of pixels)


def _bounds(sign):
    pts = np.array([p for o, hs in sign for p in o])
    return pts[:, 0].min(), pts[:, 1].min(), pts[:, 0].max(), pts[:, 1].max()


def _place(sign, c, ev, sx, sy):
    """The sign's rings in picture pixels: its box centred on c, its y
    along ev (a unit vector in the picture), scaled by sx across, sy along."""
    eu = np.array([-ev[1], ev[0]])
    bx0, by0, bx1, by1 = _bounds(sign)
    mx, my = (bx0 + bx1) / 2, (by0 + by1) / 2
    out = []
    for o, hs in sign:
        f = lambda r: np.array([c + ((x - mx) * sx * eu + (y - my) * sy * ev) / PX for x, y in r])
        out.append((f(o), [f(h) for h in hs]))
    return out


def _place_frame(rings, sign, c, ev, sx, sy):
    """Rings given in a sign's own frame, placed as _place places it."""
    eu = np.array([-ev[1], ev[0]])
    bx0, by0, bx1, by1 = _bounds(sign)
    mx, my = (bx0 + bx1) / 2, (by0 + by1) / 2
    f = lambda r: np.array([c + ((x - mx) * sx * eu + (y - my) * sy * ev) / PX for x, y in r])
    return [(f(o), [f(h) for h in hs]) for o, hs in rings]


def _raster(rings, shape):
    m = np.zeros(shape, np.uint8)
    for o, hs in rings:
        cv2.fillPoly(m, [np.round(o * 4).astype(np.int32)], 1, lineType=cv2.LINE_8, shift=2)
        for h in hs:
            cv2.fillPoly(m, [np.round(h * 4).astype(np.int32)], 0, lineType=cv2.LINE_8, shift=2)
    return m


def _fit(obs, T, k3, box=None):
    """F1 of the sign's pixels against what is painted (1 px of slack), and
    how much of the sign's box round it is painted (its arrow head's
    sides, a figurine's gaps: a bar or a blob fills them)."""
    nt, no = T.sum(), obs.sum()
    if nt == 0 or no == 0:
        return 0.0, 0.0, 0.0, 1.0
    rec = (T & cv2.dilate(obs, k3)).sum() / nt
    Td = cv2.dilate(T, k3)
    prec = (obs & Td).sum() / no
    neg = 1.0
    if box is not None:
        nb = box & ~Td
        neg = (obs & nb).sum() / max(nb.sum(), 1)
    return 2 * rec * prec / max(rec + prec, 1e-6), rec, prec, neg


def _frame(pts, ev):
    eu = np.array([-ev[1], ev[0]])
    return pts @ eu, pts @ ev


def _judge_pose(sign, arrow, lit, c, ev, sx, sy, k):
    """How well the sign at this pose stands for the light paint lit (its
    window): None if a part of it is missing or something else fills its
    box, else (fit, recall, precision, its broad parts)."""
    k3, k5, k9 = k
    bx0, by0, bx1, by1 = _bounds(sign)
    T = _raster(_place(sign, c, ev, sx, sy), lit.shape)
    nt = T.sum()
    if nt < 20:
        return None
    # (all of it in the picture: not cut by the window's edge)
    area = sum(Polygon(o, hs).area for o, hs in sign) * sx * sy / (PX * PX)
    if nt < 0.85 * area:
        return None
    B = _raster(_place([[[[bx0, by0], [bx1, by0], [bx1, by1], [bx0, by1]], []]], c, ev, sx, sy), lit.shape)
    Bd = cv2.dilate(B, k5)
    obs = lit & Bd
    no = obs.sum()
    if no == 0:
        return None
    od = cv2.dilate(obs, k3)
    Td = cv2.dilate(T, k3)
    rec = (T & od).sum() / nt
    prec = (obs & Td).sum() / no
    if rec < 0.6 or prec < 0.6:
        return None
    # what fills the sign's box besides it
    nb = Bd & ~Td
    neg = (obs & nb).sum() / max(nb.sum(), 1)
    if neg > 0.12:
        return None
    # each part of it painted: its broad parts (an arrow's head, a
    # figurine's wheels) and its thin ones (shaft, frame)
    thick = cv2.morphologyEx(T, cv2.MORPH_OPEN, k5)
    thin = T & ~cv2.dilate(thick, k3)
    rt = (thick & od).sum() / max(thick.sum(), 1)
    rn = (thin & od).sum() / max(thin.sum(), 1) if thin.sum() > 10 else 1.0
    if rt < 0.75 or rn < 0.5:
        return None
    if arrow:
        # (an arrow's head out to its wings: a dash along its shaft fills
        # only the middle of it)
        bx = [[[[-0.13, by0 - 1], [0.13, by0 - 1], [0.13, by1 + 1], [-0.13, by1 + 1]], []]]
        key = T & ~_raster(_place_frame(bx, sign, c, ev, sx, sy), lit.shape)
        if (key & od).sum() < 0.7 * max(key.sum(), 1):
            return None
    if thin.sum() > 10:
        # (and its thin parts thin: a broad dash is no shaft)
        zone = cv2.dilate(thin, k9) & ~Td
        if (obs & zone).sum() > 0.12 * max(zone.sum(), 1):
            return None
    f = 2 * rec * prec / (rec + prec) - 2 * max(0.0, neg - 0.04)
    return f, rec, prec, thick


def _ncc(Lw, T, B):
    """How much the picture's light follows the sign's drawing over its box
    (normalised cross-correlation: light on the sign, dark off it)."""
    m = cv2.dilate(B, np.ones((5, 5), np.uint8)) > 0
    a = Lw[m].astype(np.float64)
    t = cv2.GaussianBlur(T.astype(np.float32), (0, 0), 0.8)[m]
    a -= a.mean()
    t -= t.mean()
    d = np.sqrt((a * a).sum() * (t * t).sum())
    return float((a * t).sum() / d) if d > 0 else 0.0


def match_sign(grp, lit, Lw=None, Lw2=None):
    """The best sign for a group of painted pixels grp (a window; lit: the
    light paint over the whole window): its name, pose (centre, direction,
    scales), fit; or None."""
    from paint_signs import SIGNS, ARROWS, SMALL
    # (the light paint it belongs to, whole: the group may hold only the
    # part of a worn sign both years show)
    n, ll, ls, _ = cv2.connectedComponentsWithStats(lit, 8)
    ids = np.unique(ll[grp > 0])
    ok = [i for i in ids if i and max(ls[i, 2], ls[i, 3]) * PX <= 6.0]
    seed = np.isin(ll, ok) if ok else grp > 0
    seedm = (seed | (grp > 0)).astype(np.uint8)
    ys, xs = np.nonzero(seed | (grp > 0))
    pts = np.stack([xs, ys], 1).astype(np.float64)
    rect = cv2.minAreaRect(pts.astype(np.float32))
    a0 = np.deg2rad(rect[2] + (90 if rect[1][1] > rect[1][0] else 0))
    k = (np.ones((3, 3), np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)),
         cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    best = None
    for name, sign in SIGNS.items():
        bx0, by0, bx1, by1 = _bounds(sign)
        wt, ht = bx1 - bx0, by1 - by0
        arrow = name in ARROWS
        for flip in ((0, np.pi) if arrow else (0, np.pi / 2, np.pi, 1.5 * np.pi)):
            for d in (-0.05, 0.0, 0.05):
                a = a0 + flip + d
                ev = np.array([np.cos(a), np.sin(a)])
                eu = np.array([-ev[1], ev[0]])
                u, v = _frame(pts, ev)
                u0, u1, v0, v1 = u.min() - 0.5, u.max() + 0.5, v.min() - 0.5, v.max() + 0.5
                fits = []
                su, sv = (u1 - u0) * PX / wt, (v1 - v0) * PX / ht
                # (as big as what is painted)
                fits.append((su, sv, (u0 + u1) / 2, (v0 + v1) / 2))
                # (or as drawn, from its tip or from its tail: a worn part
                # the picture did not keep)
                hv, hu = ht / PX / 2, wt / PX / 2
                for cu in ((u0 + u1) / 2, u0 + hu, u1 - hu):
                    fits.append((1.0, 1.0, cu, v1 - hv))
                    fits.append((1.0, 1.0, cu, v0 + hv))
                for sx, sy, cu, cv in fits:
                    if name in SMALL:
                        sx = sy
                        if not 0.8 <= sy <= 1.6:
                            continue
                    elif arrow:
                        # (an arrow keeps its drawing's width for its length)
                        sx = sy
                        if not 0.85 <= sy <= 1.3:
                            continue
                    elif not (0.85 <= sy <= 1.3 and 0.85 <= sx / sy <= 1.2):
                        continue
                    c = cu * eu + cv * ev
                    r = _judge_pose(sign, arrow, lit, c, ev, sx, sy, k)
                    if not r:
                        continue
                    # (the sign that takes in most of the paint there: a
                    # figurine's small arrow, not the figurine with it)
                    T = _raster(_place(sign, c, ev, sx, sy), lit.shape)
                    cov = (seedm & cv2.dilate(T, k[1])).sum() / max(seedm.sum(), 1)
                    score = r[0] * (0.6 + 0.4 * cov)
                    if best is None or score > best[9]:
                        best = (r[0], r[1], r[2], name, c, ev, sx, sy, r[3], score)
    if best is None:
        return None
    # a few pixels and a degree or two more or less
    best = best[:9]
    f, rec, prec, name, c, ev, sx, sy, thick = best
    arrow = name in ARROWS
    for it in range(2):
        for dc in ((2, 0), (-2, 0), (0, 2), (0, -2), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            for da in (-0.02, 0.0, 0.02):
                a = np.arctan2(ev[1], ev[0]) + da
                e2 = np.array([np.cos(a), np.sin(a)])
                c2 = c + np.array(dc, float)
                r = _judge_pose(SIGNS[name], arrow, lit, c2, e2, sx, sy, k)
                if r and r[0] > best[0]:
                    best = (r[0], r[1], r[2], name, c2, e2, sx, sy, r[3])
        f, rec, prec, name, c, ev, sx, sy, thick = best
    if Lw is not None:
        # the paint's own light: its broad parts against the asphalt just
        # round the sign (a reflection, a smudge is dim and soft)
        k3 = k[0]
        T = _raster(_place(SIGNS[name], c, ev, sx, sy), grp.shape)
        ring = cv2.dilate(T, np.ones((9, 9), np.uint8)) & ~cv2.dilate(T, np.ones((5, 5), np.uint8)) & ~lit
        inner = cv2.erode(thick, k3)
        if ring.sum() > 20 and inner.sum() > 5:
            tc = float(np.median(Lw[inner > 0]) - np.median(Lw[ring > 0]))
            gx = cv2.Sobel(Lw, cv2.CV_32F, 1, 0, ksize=3)
            gy = cv2.Sobel(Lw, cv2.CV_32F, 0, 1, ksize=3)
            gm = np.hypot(gx, gy)
            edge = cv2.dilate(T, k3) & ~cv2.erode(T, k3)
            ec = float(np.median(gm[edge > 0]) / max(np.median(gm[ring > 0]), 4.0))
        else:
            tc, ec = 0.0, 0.0
        bx0, by0, bx1, by1 = _bounds(SIGNS[name])
        B = _raster(_place([[[[bx0, by0], [bx1, by0], [bx1, by1], [bx0, by1]], []]], c, ev, sx, sy), grp.shape)
        n1 = _ncc(Lw, T, B)
        n2 = _ncc(Lw2, T, B) if Lw2 is not None else 1.0
        return best[:8] + (tc, ec, n1, n2)
    return best[:8] + (0.0, 0.0, 0.0, 0.0)


def match_word(obs, Lw):
    """BUS read off a group of painted letters (obs, the light paint of
    the group): the word's box fitted, the gap between its letters tried,
    each letter as drawn in its third of the box. Its fit, the least
    correlation of a letter with the picture, the letters' poses; or None."""
    from paint_signs import LETTERS
    k3 = np.ones((3, 3), np.uint8)
    ys, xs = np.nonzero(obs)
    if len(xs) < 50:
        return None
    pts = np.stack([xs, ys], 1).astype(np.float64)
    rect = cv2.minAreaRect(pts.astype(np.float32))
    a0 = np.deg2rad(rect[2])
    od = cv2.dilate(obs, k3)
    best = None
    for k in range(4):
        for d in (-0.03, 0.0, 0.03):
            a = a0 + k * np.pi / 2 + d
            ev = np.array([np.cos(a), np.sin(a)])
            eu = np.array([-ev[1], ev[0]])
            u, v = _frame(pts, ev)
            u0, u1, v0, v1 = u.min() - 0.5, u.max() + 0.5, v.min() - 0.5, v.max() + 0.5
            W_, H_ = (u1 - u0) * PX, (v1 - v0) * PX
            if not (1.2 <= H_ <= 3.5 and 1.0 <= W_ <= 3.5):
                continue
            for g in (0.08, 0.15, 0.25, 0.35, 0.5):
                lw = (W_ - 2 * g) / 3
                if lw < 0.3 or H_ / lw < 1.6 or H_ / lw > 6:
                    continue
                poses, T = [], np.zeros(obs.shape, np.uint8)
                for j, L in enumerate('BUS'):
                    bx0, by0, bx1, by1 = _bounds(LETTERS[L])
                    cu = u0 + (j * (lw + g) + lw / 2) / PX
                    c = cu * eu + (v0 + v1) / 2 * ev
                    sx, sy = lw / (bx1 - bx0), H_ / (by1 - by0)
                    poses.append((L, c, ev, sx, sy))
                    T |= _raster(_place(LETTERS[L], c, ev, sx, sy), obs.shape)
                nt, no = T.sum(), obs.sum()
                rec = (T & od).sum() / max(nt, 1)
                prec = (obs & cv2.dilate(T, k3)).sum() / max(no, 1)
                f = 2 * rec * prec / max(rec + prec, 1e-6)
                if best is None or f > best[0]:
                    best = (f, poses)
    if best is None:
        return None
    ncc = []
    for L, c, ev, sx, sy in best[1]:
        bx0, by0, bx1, by1 = _bounds(LETTERS[L])
        T = _raster(_place(LETTERS[L], c, ev, sx, sy), obs.shape)
        B = _raster(_place([[[[bx0, by0], [bx1, by0], [bx1, by1], [bx0, by1]], []]], c, ev, sx, sy), obs.shape)
        ncc.append(_ncc(Lw, T, B))
    return best[0], min(ncc), float(np.mean(ncc)), best[1]


def sign_masks(L, L2, sat, hue, where):
    """What is lighter than the asphalt round it (2 m), white or yellow,
    in this year's picture and in the other year's: signs are drawn from
    these, sharper than the ridges."""
    def light(L, d):
        u = np.clip(L, 0, 255).astype(np.uint8)
        bg = cv2.medianBlur(u, 41).astype(np.float32)
        return L > bg + d
    white = (sat < 60) | ((L < 125) & (sat < 100))
    yellow = (hue >= 18) & (hue <= 32) & (sat > 80) & (L > 100)
    m1 = light(L, 14) & (white | yellow) & where
    m1 = cv2.morphologyEx(m1.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)) > 0
    m2 = cv2.dilate(light(L2, 10).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    return m1, m2


def _fine(Lw, grp):
    """The paint of a sign drawn again from the picture's light, sharper
    than the ridges (their blur fills a figurine's wheels, joins letters):
    lighter than Otsu's threshold between it and the asphalt round it."""
    near = cv2.dilate(grp, np.ones((21, 21), np.uint8)) > 0
    v = np.clip(Lw[near], 0, 255).astype(np.uint8)
    if v.size < 50:
        return grp
    t, _ = cv2.threshold(v.reshape(-1, 1), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    m = (Lw > t).astype(np.uint8)
    n, l, st, _ = cv2.connectedComponentsWithStats(m, 8)
    keep = st[:, 4] * PX * PX >= 0.02
    keep[0] = False
    return keep[l].astype(np.uint8)


def signs(mv, carish, Lsig, L2sig, strict, done):
    """The signs among the light pixels mv (sign_masks): each with its
    name, fit, outline as drawn (rings, picture pixels) and its pixels
    (px); done: where signs were found already (both passes)."""
    from paint_signs import SIGNS, LETTERS
    found = []
    need = SIGN_F + (0.1 if strict else 0)
    H, W = mv.shape

    def _add(hit, px):
        # (once: a sign both passes find, or two groups of one sign)
        m = _raster(hit['rings'], mv.shape).astype(bool)
        if (m & done).sum() > 0.2 * max(m.sum(), 1):
            return False
        done[m] = True
        hit['px'] = px
        found.append(hit)
        return True

    def window(gl, i, x, y, w, h, src):
        x0, y0 = max(0, x - 50), max(0, y - 50)
        x1, y1 = min(W, x + w + 50), min(H, y + h + 50)
        obs = src[y0:y1, x0:x1] & (gl[y0:y1, x0:x1] == i)
        return x0, y0, x1, y1, obs

    def word(obs, x0, y0, fine):
        fine = fine & (cv2.dilate(obs.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0).astype(np.uint8)
        m = match_word(fine, Lsig[y0:y0 + obs.shape[0], x0:x0 + obs.shape[1]])
        # (each letter drawn in light on the asphalt, its holes dark: a
        # zebra's bars are no letters)
        if not m or m[0] < need or m[1] < 0.45 or m[2] < 0.5:
            return None
        rings = []
        for L, c, ev, sx, sy in m[3]:
            rings += _place(LETTERS[L], c + [x0, y0], ev, sx, sy)
        return dict(name='BUS', f=m[0], tc=0.0, ec=0.0, n1=m[1], n2=0.0, rings=rings)

    k = int(round(SIGN_GAP / PX))
    g = cv2.dilate(mv, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1)))
    n, gl, gs, _ = cv2.connectedComponentsWithStats(g, 8)
    for i in range(1, n):
        x, y, w, h = gs[i, :4]
        if max(w, h) * PX < 0.75 or max(w, h) * PX > 6.5 or min(w, h) * PX < 0.25:
            continue
        x0, y0, x1, y1, obs = window(gl, i, x, y, w, h, mv > 0)
        area = obs.sum() * PX * PX
        if area < 0.05:
            continue
        ys, xs = np.nonzero(obs)
        r = cv2.minAreaRect(np.stack([xs, ys], 1).astype(np.float32))
        sw, sl = sorted(r[1])
        # (a plain line, a bar of a zebra: not a sign; but a word whose
        # letters the ridges joined fills its box too)
        wordish = sl * PX >= 1.3 and sw * PX >= 0.9
        if sw * PX < 0.2 or (area / max((sw + 1) * (sl + 1) * PX * PX, 1e-6) > 0.8 and not wordish):
            continue
        if carish[y0:y1, x0:x1][obs].mean() > 0.3:
            continue
        Lw = Lsig[y0:y1, x0:x1]
        fine = _fine(Lw, obs.astype(np.uint8))
        if fine.sum() * PX * PX < 0.1:
            continue
        # (a word whose letters the ridges joined in one piece)
        if wordish:
            wd = word(obs, x0, y0, fine)
            if wd:
                _add(wd, (slice(y0, y1), slice(x0, x1), obs))
                continue
        # a sign, then another one in what it leaves (a figurine and its
        # small arrow, two figurines side by side)
        grp, lit = obs.astype(np.uint8), fine.copy()
        for _ in range(3):
            if grp.sum() * PX * PX < 0.05:
                break
            m = match_sign(grp, lit, Lw, L2sig[y0:y1, x0:x1])
            if CANDS is not None and m:
                CANDS.append((m[3], m[0], m[1], m[2], x0 + m[4][0], y0 + m[4][1], m[8], m[9]))
            # (light where the drawing is, dark round it, in this year's
            # picture and, unless it is crisp, in the other year's too)
            if not (m and m[0] >= need and m[8] >= 15 and m[9] >= 2.0 and m[10] >= 0.7 and (m[11] >= 0.5 or m[10] >= 0.85)):
                break
            f, rec, prec, name, c, ev, sx, sy, tc, ec, n1, n2 = m
            hit = dict(name=name, f=f, tc=tc, ec=ec, n1=n1, n2=n2, rings=_place(SIGNS[name], c + [x0, y0], ev, sx, sy))
            T = cv2.dilate(_raster(_place(SIGNS[name], c, ev, sx, sy), grp.shape), np.ones((7, 7), np.uint8))
            px = (T > 0) & ((grp > 0) | (lit > 0))
            _add(hit, (slice(y0, y1), slice(x0, x1), px if px.any() else T > 0))
            grp = grp & (1 - T)
            lit = lit & (1 - T)
    # words whose letters stand apart: what is left, but the long lines
    rest = ((mv > 0) & ~done).astype(np.uint8)
    n, rl, rs, _ = cv2.connectedComponentsWithStats(rest, 8)
    short = np.maximum(rs[:, 2], rs[:, 3]) * PX <= 2.8
    short[0] = False
    rest = short[rl].astype(np.uint8)
    k = int(round(WORD_GAP / PX))
    g = cv2.dilate(rest, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1)))
    n, gl, gs, _ = cv2.connectedComponentsWithStats(g, 8)
    for i in range(1, n):
        x, y, w, h = gs[i, :4]
        if max(w, h) * PX < 1.4 or max(w, h) * PX > 6 or min(w, h) * PX < 1.0:
            continue
        x0, y0, x1, y1, obs = window(gl, i, x, y, w, h, rest > 0)
        if not obs.any() or carish[y0:y1, x0:x1][obs].mean() > 0.3:
            continue
        fine = _fine(Lsig[y0:y1, x0:x1], obs.astype(np.uint8))
        wd = word(obs, x0, y0, fine)
        if wd:
            _add(wd, (slice(y0, y1), slice(x0, x1), obs))
    return found


def sign_poly(s, ox, oz):
    """A sign's rings in the game frame (shapely)."""
    def to_game(r):
        return [(ox + (px + 0.5) * PX, oz + (py + 0.5) * PX) for px, py in r]
    ps = [Polygon(to_game(o), [to_game(h) for h in hs]) for o, hs in s['rings']]
    ps = [p if p.is_valid else p.buffer(0) for p in ps]
    return unary_union(ps)


def polys(lab, piece, ox, oz):
    """The piece's shape in the game frame (shapely), tile margin included."""
    def to_game(pts):
        return [(ox + (px + 0.5) * PX, oz + (py + 0.5) * PX) for px, py in pts]
    if piece.get('sign'):
        return sign_poly(piece, ox, oz)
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
            if pc.get('sign'):
                continue
            x, y, w, h = pc['box']
            sub = lab[y:y + h, x:x + w] == pc['i']
            dbg[y:y + h, x:x + w][sub] = (0, 255, 255) if pc['yellow'] else (255, 0, 255)
        for pc in pieces:
            if not pc.get('sign'):
                continue
            for o, hs in pc['rings']:
                for r in [o] + hs:
                    cv2.polylines(dbg, [np.round(r * 4).astype(np.int32)], True, (0, 255, 0), 2, shift=2)
            p = pc['rings'][0][0].mean(axis=0)
            cv2.putText(dbg, f"{pc['sign']} {pc['f']:.2f}", (int(p[0]) + 30, int(p[1])), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 255, 0), 2)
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
