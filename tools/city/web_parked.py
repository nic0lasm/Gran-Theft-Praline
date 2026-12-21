#!/usr/bin/env python3
"""The cars parked along Lyon's kerbs, as the Métropole photographed them.

Lyon's streets are lined with parked cars; the web game had a few dozen
over the whole map. This script takes each one off the Métropole de Lyon's
orthophotographs (5 cm, Licence Ouverte 2.0, WMS of
imagerie.data.grandlyon.com, layers ortho_2023 and ortho_2022, the tiles
web_paint.py caches in assets/geo/raw/lyon/ortho2023):

  - detect: over every 100 m tile where the game has carriageway, the
    vehicles seen from above, as oriented boxes (an aerial vehicle detector,
    YOLO11 trained on DOTA: its classes « small vehicle » and « large
    vehicle »; the picture brought to 10 cm and its shadows lifted by
    CLAHE first: the streets are deep in the buildings' shade), each with
    the colour of its roof against the asphalt round it (the light of sun
    and shade taken off). Cached per tile and year in
    assets/geo/raw/lyon/parked (never committed). Needs `pip install
    ultralytics` and the detector's weights (--weights, downloaded by
    ultralytics: AGPL-3.0, an offline tool only; nothing of it ships with
    the game);
  - select: a vehicle is parked when it stands on the carriageway against a
    kerb of the road survey (kerbs.json, PCRS 2022): along it, its side
    within PARALLEL of the kerb's line (a car driving by keeps off the
    kerb); across or slanting (bays « en bataille »), its nose within
    ACROSS. One seen in 2023 is kept, one seen in 2022 too where 2023 shows
    no car in its place: the detector misses many cars in the shade, the
    pictures were taken in other lights (the winter of 2022 shows the
    streets best), and a street of parked cars is seldom as empty as one
    picture of it;
  - its kind for the game by its size (citadine, berline, utilitaire), its
    paint the nearest of the game's paints to its roof's colour.

Output web/src/world/parkedCars.json (game frame, see web_zone.py), per car
little-endian, base64: uint16 x, z (5 cm steps from the zone's corner),
uint8 heading (0-255 for 0-2pi, the way it faces: towards the kerb's own
direction for one along it, for one across from the kerb towards the road;
the game turns the cars of a one-way street to its traffic, world/oneWay.js),
uint8 kind (KINDS), uint8 paint (PAINTS), uint8 flags (bit 0: seen in
2023, bit 1: seen in 2022, bit 2: across the kerb).

  python3 tools/city/web_parked.py detect [--jobs 2] [--only x0,z0]
  python3 tools/city/web_parked.py select [--debug dir]
"""

import argparse
import base64
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import web_paint as WP  # noqa: E402
from web_zone import ZONE, dump_json  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(REPO, 'web', 'src', 'world', 'parkedCars.json')
KERBS = os.path.join(REPO, 'web', 'src', 'world', 'kerbs.json')
CACHE = os.path.join(REPO, 'assets', 'geo', 'raw', 'lyon', 'parked')
T, M, PX = WP.T, WP.M, WP.PX
GSD = 0.10          # the detector's picture (metres per pixel)
CONF = 0.2          # the detector's own threshold (the cache keeps them all)
YEARS = (2023, 2022)
STEP = 0.05
# Parked along the kerb: the car's side within this of the kerb line (m).
PARALLEL = 0.75
# Across the kerb (« en bataille »): its nose within this of the kerb (m).
ACROSS = 1.0
# (counted: a car of 2022 with no car of 2023 parked within this, m)
LANE_GAP = 12.0
KINDS = ['citadine', 'berline', 'utilitaire']
# The paints of the parked cars: the game's (web/src/entities/vehicle.js
# PAINTS) and the anthracite and mid greys, dark blues, burgundies and
# beiges that fill Lyon's streets.
PAINTS = [0xeeeeee, 0x1c1c1e, 0x3d4045, 0x6b6e73, 0x9e9e9e, 0xc0c0c0, 0x37474f, 0x1f3b66, 0x1565c0, 0xb71c1c, 0x6d1a22,
          0x2e5d3a, 0x8a7560, 0xd84315, 0xf9a825, 0x0097a7, 0x5d4037, 0x880e4f]


# ---------------------------------------------------------------- detect

def lift(im):
    """Shadows lifted (CLAHE on the lightness)."""
    lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB)
    lab[..., 0] = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(16, 16)).apply(lab[..., 0])
    return cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)


def roof_colour(im, cx, cy, L, W, a):
    """The car's roof colour (Lab, middle of its box) and the asphalt's
    round it (a ring 0.4-1.2 m out), from the 5 cm picture."""
    n = im.shape[0]
    R = int((max(L, W) / 2 + 1.4) / PX) + 2
    x0, y0 = int(cx / PX) - R, int(cy / PX) - R
    x1, y1 = x0 + 2 * R, y0 + 2 * R
    if x0 < 0 or y0 < 0 or x1 > n or y1 > n:
        return None
    sub = cv2.cvtColor(im[y0:y1, x0:x1], cv2.COLOR_BGR2LAB)
    yy, xx = np.mgrid[y0:y1, x0:x1]
    dx, dy = xx * PX - cx, yy * PX - cy
    u = dx * np.cos(a) + dy * np.sin(a)
    v = -dx * np.sin(a) + dy * np.cos(a)
    mid = (np.abs(u) < L * 0.22) & (np.abs(v) < W * 0.3)
    ring = (np.abs(u) < L / 2 + 1.2) & (np.abs(v) < W / 2 + 1.2) & ~((np.abs(u) < L / 2 + 0.4) & (np.abs(v) < W / 2 + 0.4))
    if mid.sum() < 20 or ring.sum() < 50:
        return None
    lab = np.median(sub[mid].astype(np.float32), axis=0)
    asph = np.median(sub[ring].astype(np.float32), axis=0)
    return [round(float(c), 1) for c in lab] + [round(float(c), 1) for c in asph]


_MODEL = None


def model(weights):
    global _MODEL
    if _MODEL is None:
        from ultralytics import YOLO
        _MODEL = YOLO(weights)
    return _MODEL


def detect_tile(x0, z0, year, weights):
    """The vehicles of one tile and year, game frame, centres inside the
    tile (its margin keeps the cars on its edges whole)."""
    os.makedirs(CACHE, exist_ok=True)
    f = os.path.join(CACHE, f'{x0}_{z0}_{year}.json')
    if os.path.exists(f):
        return json.load(open(f))
    im = WP.fetch(x0, z0, year)
    k = PX / GSD
    sm = cv2.resize(lift(im), None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    m = model(weights)
    r = m.predict(sm, imgsz=int(np.ceil(sm.shape[0] / 32) * 32), conf=CONF, verbose=False)[0]
    out = []
    if r.obb is not None and len(r.obb):
        xywhr = r.obb.xywhr.numpy()
        cls = r.obb.cls.numpy().astype(int)
        conf = r.obb.conf.numpy()
        for (cx, cy, w, h, a), c, p in zip(xywhr, cls, conf):
            name = m.names[int(c)]
            if name not in ('small vehicle', 'large vehicle'):
                continue
            cx, cy, w, h = cx * GSD, cy * GSD, w * GSD, h * GSD
            if w < h:
                w, h, a = h, w, a + np.pi / 2
            gx, gz = x0 - M + cx, z0 - M + cy
            if not (x0 <= gx < x0 + T and z0 <= gz < z0 + T):
                continue
            col = roof_colour(im, cx, cy, w, h, a)
            # (the picture's y runs with the game's z: a is the length's
            # direction from +x towards +z)
            out.append({'x': round(float(gx), 2), 'z': round(float(gz), 2), 'l': round(float(w), 2), 'w': round(float(h), 2),
                        'a': round(float(a % np.pi), 3), 'p': round(float(p), 3), 'big': int(name == 'large vehicle'), 'c': col})
    with open(f + '.tmp', 'w') as fh:
        json.dump(out, fh)
    os.replace(f + '.tmp', f)
    return out


def cmd_colours(a):
    """The cached detections' colours sampled again (after a change of
    roof_colour), no detector run."""
    n = 0
    for f in sorted(os.listdir(CACHE)):
        if not f.endswith('.json'):
            continue
        x0, z0, y = (int(v) for v in f[:-5].split('_'))
        lst = json.load(open(os.path.join(CACHE, f)))
        im = WP.fetch(x0, z0, y)
        for d in lst:
            d['c'] = roof_colour(im, d['x'] - x0 + M, d['z'] - z0 + M, d['l'], d['w'], d['a'])
        with open(os.path.join(CACHE, f), 'w') as fh:
            json.dump(lst, fh)
        n += len(lst)
    print(f'{n} colours')


def tiles():
    # (the ground raster alone: web_paint.init() wants the PCRS limits too)
    WP.G, WP.GX0, WP.GZ0 = WP.load_ground()
    x0s = range(ZONE[0] // T * T, ZONE[1], T)
    z0s = range(ZONE[2] // T * T, ZONE[3], T)
    return [(x, z) for z in z0s for x in x0s if WP.tile_has_road(x, z)]


def cmd_detect(a):
    import torch
    torch.set_num_threads(a.threads)
    todo = tiles()
    if a.only:
        todo = [tuple(int(v) for v in a.only.split(','))]
    jobs = [(x, z, y) for (x, z) in todo for y in YEARS]
    # (the pictures fetched a few ahead, the detector on the main thread;
    # the fetch's picture itself not kept: 14 MB each)
    def get(job):
        if not os.path.exists(os.path.join(CACHE, f'{job[0]}_{job[1]}_{job[2]}.json')):
            WP.fetch(*job)
    with ThreadPoolExecutor(a.jobs) as ex:
        ahead = 2 * a.jobs
        futs = [ex.submit(get, j) for j in jobs[:ahead]]
        n = 0
        for k, (x, z, y) in enumerate(jobs):
            futs[k].result()
            futs[k] = None
            if k + ahead < len(jobs):
                futs.append(ex.submit(get, jobs[k + ahead]))
            n += len(detect_tile(x, z, y, a.weights))
            print(f'{x},{z} {y}: {n} so far', flush=True)
    print(f'{len(jobs)} tile-years, {n} vehicles')


# ---------------------------------------------------------------- select

def load_kerbs():
    """Points every 0.5 m along the kerbs, each with the kerb's direction
    and its normal towards the carriageway (the side the ground raster
    calls road), as arrays."""
    G, gx0, gz0 = WP.load_ground()
    road = np.isin(G, WP.ROADC)

    def is_road(x, z):
        i, j = int(np.floor(x - gx0)), int(np.floor(z - gz0))
        return 0 <= j < road.shape[0] and 0 <= i < road.shape[1] and road[j, i]

    P, D, N = [], [], []
    for flat in json.load(open(KERBS, encoding='utf-8'))['lines']:
        x, z = flat[0] / 100, flat[1] / 100
        pts = [(x, z)]
        for k in range(2, len(flat) - 1, 2):
            x += flat[k] / 100
            z += flat[k + 1] / 100
            pts.append((x, z))
        for a, b in zip(pts[:-1], pts[1:]):
            a, b = np.array(a), np.array(b)
            L = float(np.hypot(*(b - a)))
            if L < 0.05:
                continue
            t = (b - a) / L
            n = np.array([-t[1], t[0]])
            m = (a + b) / 2
            # (the road's side: the raster at 1-2.5 m either way)
            r1 = sum(is_road(*(m + n * d)) for d in (1.0, 1.8, 2.6))
            r2 = sum(is_road(*(m - n * d)) for d in (1.0, 1.8, 2.6))
            if r1 == r2:
                continue
            if r2 > r1:
                n = -n
            for s_ in np.arange(0.25, L, 0.5):
                P.append(a + t * s_)
                D.append(t)
                N.append(n)
    return np.array(P), np.array(D), np.array(N), is_road


def paint_of(c):
    """The game paint nearest the roof's colour: its lightness against the
    asphalt's round it (sun and shade taken off), its hue as seen."""
    if not c:
        return 4
    L, A, B, asph, aa, ab = c if len(c) == 6 else c + [128.0, 128.0]
    # (its lightness over the asphalt's, sun or shade alike: 1 a mid grey
    # car, 2 a white one, 0.55 a black one)
    Ln = float(np.clip(105.0 * (L / max(asph, 25.0)) ** 1.6, 0, 255))
    # (its hue against the grey asphalt's: the shade's blue cast off, the
    # haze's dullness made up for)
    A, B = 128 + (A - aa) * 2.2, 128 + (B - ab) * 2.2
    best, bd = 4, 1e9
    for k, hx in enumerate(PAINTS):
        rgb = np.uint8([[[hx & 255, (hx >> 8) & 255, hx >> 16]]])
        pl, pa, pb = cv2.cvtColor(rgb, cv2.COLOR_BGR2LAB)[0, 0].astype(float)
        d = ((Ln - pl) / 1.6) ** 2 + 2 * ((A - pa) ** 2 + (B - pb) ** 2)
        if d < bd:
            best, bd = k, d
    return best


def classify(d, kd, P, D, N, is_road):
    """Parked or not: (x, z, heading, kind, across) or None."""
    L, W = d['l'], d['w']
    if not (2.6 <= L <= 7.0 and 1.3 <= W <= 2.7) or L < W * 1.3:
        return None
    # (on the carriageway's side of a kerb of the survey: the game's own
    # ground raster puts the road edge a metre or two off in places)
    c = np.array([d['x'], d['z']])
    idx = kd.query_ball_point(c, 5.0)
    if not idx:
        return None
    ax = np.array([np.cos(d['a']), np.sin(d['a'])])
    bx = np.array([-ax[1], ax[0]])
    best = None
    for k in idx:
        p, t, n = P[k], D[k], N[k]
        off = float(np.dot(c - p, n))
        if off <= 0 or abs(float(np.dot(c - p, t))) > 0.5:
            continue
        cosa = abs(float(np.dot(ax, t)))
        across = cosa < 0.57  # (more than 55 degrees off the kerb)
        if cosa > 0.9:
            gap = off - W / 2
            ok = -0.35 < gap < PARALLEL
        elif across:
            gap = off - (L / 2 * abs(float(np.dot(ax, n))) + W / 2 * abs(float(np.dot(bx, n))))
            ok = -0.5 < gap < ACROSS
        else:
            gap = off - (L / 2 * abs(float(np.dot(ax, n))) + W / 2 * abs(float(np.dot(bx, n))))
            ok = -0.4 < gap < PARALLEL
        if ok and (best is None or gap < best[0]):
            best = (gap, t, n, across)
    if best is None:
        return None
    _, t, n, across = best
    # The way it faces (game heading h: forward = (sin h, cos h), its right
    # (-cos h, sin h)): along the kerb with the kerb on its right, as the
    # traffic goes on that side; across, its nose to the kerb.
    if across:
        f = -n if np.dot(ax, -n) >= 0 else n
        f = ax if np.dot(ax, f) > 0 else -ax
    else:
        # (its kerb: the survey's, unless the carriageway ends nearer on its
        # other side, the ground raster says: a row against a wall, a
        # narrow street's other kerb the survey has not)
        def edge(u):
            for s_ in np.arange(0.5, 6.0, 0.25):
                if not is_road(*(c + u * s_)):
                    return s_
            return 6.0
        k = -n if edge(n) + 0.5 >= edge(-n) else n
        want = np.array([k[1], -k[0]])
        f = ax if np.dot(ax, want) > 0 else -ax
    h = float(np.arctan2(f[0], f[1])) % (2 * np.pi)
    # (the boxes run about 0.25 m wider than the cars: their lean, their
    # shadow)
    kind = 2 if (d['big'] and L > 4.8) or (L > 5.1 and W > 2.15) else 0 if L < 4.05 else 1
    return (float(c[0]), float(c[1]), h, kind, across)


def cmd_select(a):
    from scipy.spatial import cKDTree
    P, D, N, is_road = load_kerbs()
    kd = cKDTree(P)
    print(f'{len(P)} kerb points')
    raw = {}
    for f in sorted(os.listdir(CACHE)):
        if not f.endswith('.json'):
            continue
        x, z, y = (int(v) for v in f[:-5].split('_'))
        raw.setdefault(y, []).extend(json.load(open(os.path.join(CACHE, f))))
    cars = {}
    for y in YEARS:
        out = []
        for d in raw.get(y, []):
            if d['p'] < a.conf:
                continue
            r = classify(d, kd, P, D, N, is_road)
            if r:
                out.append(r + (d,))
        cars[y] = out
        print(f'{y}: {len(raw.get(y, []))} vehicles, {len(out)} parked')
    A = cars[2023]
    ta = cKDTree(np.array([(r[0], r[1]) for r in A])) if A else None
    keep = [(r, 1) for r in A]
    alone = 0
    for r in cars[2022]:
        c = (r[0], r[1])
        # (its place taken by a car of 2023: that one)
        if ta is not None and ta.query_ball_point(c, 2.6):
            continue
        if ta is None or not ta.query_ball_point(c, LANE_GAP):
            alone += 1
        keep.append((r, 2))
    # (the overlaps the two years leave: a car of 2022 against one of 2023
    # a little further along)
    out = []
    for r, yr in keep:
        x, z, h, kind, across, d = r
        L = 3.7 if kind == 0 else 4.6 if kind == 1 else 5.1
        fx, fz = np.sin(h), np.cos(h)
        out.append((x, z, h, kind, paint_of(d['c']), (1 if yr == 1 else 2) | (4 if across else 0), L, fx, fz))
    # (two boxes overlapping: closer along than their half lengths, less
    # than 1.7 m apart across)
    pts = np.array([(o[0], o[1]) for o in out])
    tr = cKDTree(pts)
    drop = set()
    for i, j in sorted(tr.query_pairs(5.2)):
        if i in drop or j in drop:
            continue
        oi, oj = out[i], out[j]
        dx, dz = oj[0] - oi[0], oj[1] - oi[1]
        al = abs(dx * oi[7] + dz * oi[8])
        lat = abs(dx * oi[8] - dz * oi[7])
        if al < (oi[6] + oj[6]) / 2 - 0.1 and lat < 1.7:
            # (the 2022 one goes, else the later)
            drop.add(j if (oj[5] & 2) or not (oi[5] & 2) else i)
    out = [o for k, o in enumerate(out) if k not in drop]
    print(f'kept {len(A)} of 2023, {len(keep) - len(A)} of 2022 alone ({alone} with no 2023 car near), {len(drop)} overlaps dropped: {len(out)} cars')
    x0, z0 = ZONE[0], ZONE[2]
    dt = np.dtype([('x', '<u2'), ('z', '<u2'), ('h', 'u1'), ('k', 'u1'), ('p', 'u1'), ('f', 'u1')])
    arr = np.zeros(len(out), dt)
    for i, o in enumerate(out):
        arr[i] = (round((o[0] - x0) / STEP), round((o[1] - z0) / STEP), round(o[2] / (2 * np.pi) * 256) % 256, o[3], o[4], o[5])
    res = {
        'licence': 'Licence Ouverte 2.0',
        'credit': 'Métropole de Lyon',
        'source': 'tools/city/web_parked.py, from the orthophotographs 2022 and 2023 of the Métropole de Lyon and the kerbs of its road survey',
        'x0': x0, 'z0': z0, 'step': STEP,
        'kinds': KINDS,
        'paints': PAINTS,
        'cars': base64.b64encode(arr.tobytes()).decode(),
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        dump_json(res, f, ensure_ascii=False, separators=(',', ':'))
    kinds = np.bincount(arr['k'], minlength=3)
    paints = np.bincount(arr['p'], minlength=len(PAINTS))
    print('kinds', dict(zip(KINDS, kinds.tolist())), 'paints', {f'{PAINTS[k]:06x}': int(v) for k, v in enumerate(paints) if v})
    print(f'{OUT}: {os.path.getsize(OUT) // 1024} KB')
    if a.debug:
        debug(a.debug, out, raw)


def debug(folder, out, raw):
    """Overlays: every detection (grey), the parked cars kept (green 2023,
    blue 2022), their heading (a dot at the front)."""
    os.makedirs(folder, exist_ok=True)
    tiles_ = {}
    for o in out:
        tiles_.setdefault((int(o[0] // T * T), int(o[1] // T * T)), []).append(o)
    for (x0, z0), lst in tiles_.items():
        f = os.path.join(WP.CACHE, f'{x0}_{z0}_m{M}.png')
        if not os.path.exists(f):
            continue
        im = cv2.imread(f)
        for y, col in ((2023, (160, 160, 160)), (2022, (90, 90, 90))):
            for d in json.load(open(os.path.join(CACHE, f'{x0}_{z0}_{y}.json'))):
                c = ((d['x'] - x0 + M) / PX, (d['z'] - z0 + M) / PX)
                b = cv2.boxPoints((c, (d['l'] / PX, d['w'] / PX), np.degrees(d['a'])))
                cv2.polylines(im, [b.astype(np.int32)], True, col, 2)
        for o in lst:
            L = 3.7 if o[3] == 0 else 4.6 if o[3] == 1 else 5.1
            W = 1.7 if o[3] == 0 else 1.85 if o[3] == 1 else 2.0
            c = ((o[0] - x0 + M) / PX, (o[1] - z0 + M) / PX)
            ang = np.degrees(np.arctan2(o[8], o[7]))
            b = cv2.boxPoints((c, (L / PX, W / PX), ang))
            col = (0, 255, 0) if o[5] & 1 else (255, 160, 0)
            cv2.polylines(im, [b.astype(np.int32)], True, col, 4)
            fr = (int(c[0] + o[7] * L / 2 / PX * 0.8), int(c[1] + o[8] * L / 2 / PX * 0.8))
            cv2.circle(im, fr, 10, (0, 0, 255), -1)
        cv2.imwrite(os.path.join(folder, f'{x0}_{z0}.jpg'), cv2.resize(im, (1080, 1080)), [cv2.IMWRITE_JPEG_QUALITY, 80])


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='cmd', required=True)
    d = sub.add_parser('detect')
    d.add_argument('--weights', default='yolo11l-obb.pt')
    d.add_argument('--jobs', type=int, default=3, help='pictures fetched at once')
    d.add_argument('--threads', type=int, default=4, help='the detector\'s threads')
    d.add_argument('--only', default=None, help='x0,z0 of one tile (a test)')
    s = sub.add_parser('select')
    s.add_argument('--debug', default=None, help='folder for overlay pictures')
    s.add_argument('--conf', type=float, default=0.3, help='the detector\'s confidence kept')
    sub.add_parser('colours')
    a = ap.parse_args()
    {'detect': cmd_detect, 'select': cmd_select, 'colours': cmd_colours}[a.cmd](a)


if __name__ == '__main__':
    main()
