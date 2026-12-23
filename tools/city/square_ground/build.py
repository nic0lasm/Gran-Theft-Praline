"""The real ground of a square, from the aerial photographs of several years.

  python3 build.py place-bellecour.json <folder> [--terrain terrain.glb] [--walkways X.walkways.csv]
                   [--lanes X.lanes.csv] [--cache <folder>]

A single photograph from the air shows a crowd, cars, tents, crowns of trees and their shadows. The
Metropole de Lyon publishes several years at 5 cm a pixel (Licence Ouverte 2.0): laid on each other
and brought to the same tones, the ground is what is lit and red in most of them. The rest (what
stands there: pavilions, stairs, statue) is filled along the rows of the square, and the set of
tools/city/square_set stands on it.

Writes, in <folder>, what tools/city/unreal/place_square_ground.py reads:
  T_SquareGround.png          the ground, 4096 x 4096, sRGB
  T_SquareGroundKind.png      R loose gravel, G stone, B planted, 1024 x 1024
  T_SquareGroundDetail.png    a tile of 1.6 m: R grains, G stone, B soil (0.5 = no change)
  T_SquareGroundNormal.png    the same tile: x and y of the normal of the grains, in the world's axes
  ground.manifest.json        box, checks, and the hedges as rows of short pieces
Nothing here goes into Git.
"""

import argparse
import csv
import importlib.util
import json
import math
import os
import sys
import urllib.request

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, ".."))

E0, N0 = 842498.0, 6519809.0          # the map's origin in Lambert 93: x = E - E0, z = N0 - N
WMS = ("https://imagerie.data.grandlyon.com/geoserver/grandlyon/ows?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap"
       "&LAYERS=%s&STYLES=&CRS=EPSG:2154&BBOX=%f,%f,%f,%f&WIDTH=%d&HEIGHT=%d&FORMAT=image/png")
PX = 0.0625                           # m a pixel while the years are compared
OUT, KIND, TILE = 4096, 1024, 1024
TILE_M = 1.6
SHIFT_MAX = 25                        # pixels between two years: more is a failed comparison
# Photographs from the air are lighter and duller than the ground seen from it: the asphalt of the
# streets around must come out at the 0.10 the city's own asphalt has (gtp_surfaces.py).
ALBEDO, SATURATION = 0.52, 1.32
TINT = (0.97, 0.95, 1.05)             # blue, green, red: the haze of the air has browned the red ground
HEDGE_PIECE_M = 2.0
HEDGE_CLEAR_M = 0.9                   # between a hedge and the line people walk on


def fetch(layer, box, cache):
    """One year over the box, in six requests."""
    x0, z0, x1, z1 = box
    path = os.path.join(cache, "%s_%d_%d.png" % (layer, x0, z0))
    if os.path.exists(path):
        return cv2.imread(path)
    xs, zs = np.linspace(x0, x1, 4), np.linspace(z0, z1, 3)
    rows = []
    for za, zb in zip(zs, zs[1:]):
        row = []
        for xa, xb in zip(xs, xs[1:]):
            url = WMS % (layer, E0 + xa, N0 - zb, E0 + xb, N0 - za, round((xb - xa) / PX), round((zb - za) / PX))
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=100) as r:
                img = cv2.imdecode(np.frombuffer(r.read(), np.uint8), cv2.IMREAD_COLOR)
            if img is None:
                raise RuntimeError("no picture for " + layer)
            row.append(img)
        rows.append(np.hstack(row))
    img = np.vstack(rows)
    cv2.imwrite(path, img)
    return img


def edges(img):
    g = cv2.GaussianBlur(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), (0, 0), 2).astype(np.float32)
    return np.clip(cv2.magnitude(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1)), 0, 60)


def shift_to(ref, img, size=1024, step=700):
    """(dx, dy) between two years: the median over the windows that agree best."""
    e, win, found = edges(img), cv2.createHanningWindow((size, size), cv2.CV_32F), []
    for y in range(0, ref.shape[0] - size, step):
        for x in range(0, ref.shape[1] - size, step):
            (dx, dy), r = cv2.phaseCorrelate(ref[y:y + size, x:x + size].copy(), e[y:y + size, x:x + size].copy(), win)
            found.append((dx, dy, r))
    found = np.array(found)
    s = np.median(found[found[:, 2] > np.median(found[:, 2])][:, :2], 0)
    if np.abs(s).max() > SHIFT_MAX:
        raise RuntimeError("two years do not lie on each other: %s" % s)
    return s


def same_tones(years):
    """Each year brought to the common tones of the red ground lit in all of them."""
    small = [cv2.GaussianBlur(y, (0, 0), 6)[::8, ::8] for y in years]
    lab = [cv2.cvtColor(s, cv2.COLOR_BGR2LAB) for s in small]
    lit = (np.min([v[..., 0] for v in lab], 0) > 95) & (np.min([v[..., 1] for v in lab], 0) > 130)
    if lit.mean() < 0.05:
        raise RuntimeError("the years have too little lit ground in common")
    out = []
    for y, s in zip(years, small):
        done = np.empty_like(y)
        for c in range(3):
            mine = np.percentile(s[..., c][lit], [10, 50, 90])
            ours = np.percentile(np.mean([o[..., c][lit] for o in small], 0), [10, 50, 90])
            gain = np.clip((ours[2] - ours[0]) / max(mine[2] - mine[0], 1.0), 0.6, 1.5)
            table = np.clip(np.arange(256) * gain + ours[1] - gain * mine[1], 0, 255).astype(np.uint8)
            done[..., c] = table[y[..., c]]
        out.append(done)
    return np.stack(out)


def polygons(shape, polys, scale, grow=0.0):
    m = np.zeros(shape, np.uint8)
    for p in polys:
        cv2.fillPoly(m, [np.int32(np.round(np.array(p) * scale))], 255)
    if grow:
        k = 2 * int(round(grow * scale)) + 1
        m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    return m > 0


def hedge_box(h):
    x, z, xx, zz, w = h
    d = np.array([xx - x, zz - z]) / math.hypot(xx - x, zz - z)
    n = np.array([-d[1], d[0]]) * w / 2
    a, b = np.array([x, z]), np.array([xx, zz])
    return [a + n, b + n, b - n, a - n]


def fill_rows(img, hole, along):
    """What is hidden, copied from both sides along the rows of the square (stone lines go on
    through): the nearest lit pixels mirrored, the two sides blended by their distance."""
    h, w = hole.shape
    # shear, so that a row of the square is a line of the picture
    pad = int(abs(along) * w) + 1
    m = np.float32([[1, 0, 0], [-along, 1, pad if along > 0 else 0]])
    size = (w, h + pad)
    a = cv2.warpAffine(img, m, size, flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    b = cv2.warpAffine(hole.astype(np.uint8), m, size, flags=cv2.INTER_NEAREST, borderValue=1) > 0
    idx = np.arange(w)
    left = np.maximum.accumulate(np.where(b, -1, idx), 1)
    right = np.minimum.accumulate(np.where(b, w, idx)[:, ::-1], 1)[:, ::-1]
    rows = np.arange(h + pad)[:, None]

    def side(edge, sign):
        ok = (edge >= 0) & (edge < w)
        e = np.clip(edge, 0, w - 1)
        far = np.clip(e - sign * np.abs(idx - e), 0, w - 1)
        far = np.where(b[rows, far], e, far)
        return a[rows, far].astype(np.float32), ok, np.abs(idx - e).astype(np.float32) + 1.0

    la, lok, ld = side(left, 1)
    ra, rok, rd = side(right, -1)
    wl = np.where(lok, 1.0, 0.0) / ld ** 2
    wr = np.where(rok, 1.0, 0.0) / rd ** 2
    s = np.maximum(wl + wr, 1e-12)[..., None]
    fill = (la * wl[..., None] + ra * wr[..., None]) / s
    a = np.where(b[..., None], fill, a).astype(np.uint8)
    back = cv2.warpAffine(a, m, (w, h), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
    soft = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 1.5)[..., None]
    return (img * (1 - soft) + back * soft).astype(np.uint8)


def standing(img, keep):
    """Small dark or green things left on the ground: crowns, benches, bins and their shadows."""
    s = cv2.resize(img, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    lab = cv2.cvtColor(s, cv2.COLOR_BGR2LAB)
    ground = cv2.medianBlur(lab[..., 0], 61).astype(np.int16)
    lum, red = lab[..., 0].astype(np.int16), lab[..., 1].astype(np.int16)
    m = ((lum < ground - 24) | ((red < 131) & (lum < ground - 12)) | (red < 124)).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    return (cv2.resize(m, img.shape[1::-1], interpolation=cv2.INTER_NEAREST) > 0) & ~keep


def lift_stains(img, keep):
    """What is left of a crown is a dark blot on the ground: brought two thirds of the way to the
    tone around it (15 m). Lines, slots and grates are thinner than the blur and stay."""
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    around = cv2.resize(lab, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    around = cv2.resize(cv2.merge([cv2.medianBlur(c, 61) for c in cv2.split(around)]), img.shape[1::-1]).astype(np.float32)
    blot = cv2.GaussianBlur(lab, (0, 0), 5).astype(np.float32) - around
    much = np.clip((-blot[..., :1] - 4.0) / 8.0, 0, 1) * 0.66
    much[keep] = 0
    much = cv2.GaussianBlur(much, (0, 0), 2)[..., None]
    return cv2.cvtColor(np.clip(lab - blot * much, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)


def plain_basins(img, basins):
    """The basins are empty in every picture, and their rim, 30 cm high, is there with its shadow. The rim is
    a mesh (basin_rim): on the ground, both sides of it take the tone they have a little further."""
    if not basins:
        return img
    s = 4
    small = cv2.resize(img, None, fx=1 / s, fy=1 / s, interpolation=cv2.INTER_AREA).astype(np.float32)
    outlines = [[(x + ox, z + oz) for x, z in basins["outline"]] for ox, oz in basins["at"]]
    inside = polygons(small.shape[:2], outlines, 1 / (PX * s))
    from_edge = np.where(inside, 1, -1) * PX * s * (
        cv2.distanceTransform(inside.astype(np.uint8), cv2.DIST_L2, 5) + cv2.distanceTransform((~inside).astype(np.uint8), cv2.DIST_L2, 5))
    out = img.astype(np.float32)
    for source, much in (((from_edge > 1.5), np.clip((1.7 - from_edge) / 0.5, 0.55, 1) * inside),
                         ((from_edge < -1.0) & (from_edge > -6), np.clip((from_edge + 1.5) / 0.5, 0, 1) * ~inside)):
        w = source.astype(np.float32)
        tone = cv2.GaussianBlur(small * w[..., None], (0, 0), 6) / (cv2.GaussianBlur(w, (0, 0), 6)[..., None] + 1e-4)
        size = img.shape[1::-1]
        tone = cv2.resize(tone, size)
        much = cv2.resize(much.astype(np.float32), size)[..., None]
        out = out * (1 - much) + tone * much
    return np.clip(out, 0, 255).astype(np.uint8)


def basin_rim(outline, width, height, foot, uv_m=4.0):
    """The stone rim of a basin, corners (position, normal, uv) in glTF metres: up is y, 0 the ground.
    outline [(x, z)] is its outer edge; foot: how deep it goes under the ground."""
    pts = np.array(outline, float)
    x, z = pts.T
    if (x * np.roll(z, -1) - np.roll(x, -1) * z).sum() < 0:
        pts = pts[::-1]
    ahead = np.roll(pts, -1, 0) - pts
    size = np.hypot(*ahead.T)
    ahead /= size[:, None]
    left = np.stack([-ahead[:, 1], ahead[:, 0]], 1)              # towards the water
    both = left + np.roll(left, 1, 0)
    mitre = both / np.maximum((both * left).sum(1), 0.5)[:, None]
    turn = (ahead * np.roll(ahead, 1, 0)).sum(1) < 0.8           # a corner, not a curve
    mean = both / np.hypot(*both.T)[:, None]
    along = np.concatenate([[0], np.cumsum(size)])
    bevel = 0.02
    profile = [(0, -foot), (0, height - bevel), (bevel, height), (width - bevel, height), (width, height - bevel), (width, -foot)]
    run = np.concatenate([[0], np.cumsum([math.dist(a, b) for a, b in zip(profile, profile[1:])])])
    p, n, t = [], [], []
    for i in range(len(pts)):
        j = (i + 1) % len(pts)
        sides = [left[i] if turn[i] else mean[i], left[i] if turn[j] else mean[j]]
        for k, ((d0, h0), (d1, h1)) in enumerate(zip(profile, profile[1:])):
            long = math.hypot(d1 - d0, h1 - h0)
            out, up = (h1 - h0) / long, (d1 - d0) / long         # of this face: away from the water, up
            quad = []
            for at, side, s in ((i, sides[0], along[i]), (j, sides[1], along[i + 1])):
                for d, h, v in ((d0, h0, run[k]), (d1, h1, run[k + 1])):
                    q = pts[at] + mitre[at] * d
                    quad.append(((q[0], h, q[1]), (-side[0] * out, up, -side[1] * out), (s / uv_m, 0.02 + v * 0.4 / run[-1])))
            for c in (0, 1, 2, 2, 1, 3):
                p.append(quad[c][0])
                n.append(quad[c][1])
                t.append(quad[c][2])
    p, n, t = (np.array(a, float) for a in (p, n, t))
    face = np.cross(p[1::3] - p[::3], p[2::3] - p[::3])
    if (face * n[::3]).sum() < 0:
        p, n, t = (a.reshape(-1, 3, a.shape[1])[:, [0, 2, 1]].reshape(-1, a.shape[1]) for a in (p, n, t))
    return p, n, t


def albedo(img):
    lin = np.power(img.astype(np.float32) / 255.0, 2.2)
    lum = lin @ np.float32([0.0722, 0.7152, 0.2126])
    lin = np.clip(lum[..., None] + (lin - lum[..., None]) * SATURATION, 0.0, 1.0) * ALBEDO * np.float32(TINT)
    return np.clip(np.power(lin, 1 / 2.2) * 255.0 + 0.5, 0, 255).astype(np.uint8)


def kinds(img, planted):
    """R loose gravel, G stone, B planted, from the tones of the clean ground."""
    lab = cv2.cvtColor(cv2.GaussianBlur(img, (0, 0), 1.5), cv2.COLOR_BGR2LAB).astype(np.float32)
    warm = (lab[..., 1] - 128) + 0.7 * (lab[..., 2] - 128)
    stone = np.clip((9.0 - warm) / 4.0, 0, 1) * np.clip((lab[..., 0] - 120) / 15.0, 0, 1)
    loose = np.clip((warm - 11.5) / 3.5, 0, 1)
    p = cv2.GaussianBlur(planted.astype(np.float32), (0, 0), 2)
    return np.dstack([p, stone * (1 - p), loose * (1 - p)])       # BGR: planted, stone, loose


def noise(rng, size, low, high):
    """Noise that tiles, of the wavelengths between low and high (pixels), mean 0, deviation 1."""
    f = np.fft.rfft2(rng.standard_normal((size, size)))
    fy, fx = np.fft.fftfreq(size)[:, None], np.fft.rfftfreq(size)[None]
    r = np.hypot(fx, fy)
    f *= (r > 1 / high) & (r < 1 / low)
    out = np.fft.irfft2(f, (size, size)).astype(np.float32)
    return out / out.std()


def grains(rng, size, count, low, high):
    """(height, tone) of stones of low to high pixels of radius laid on each other, tiling."""
    height, tone = np.zeros((size, size), np.float32), np.zeros((size, size), np.float32)
    radius = low * (high / low) ** (rng.random(count) ** 2.2)
    for r, x, y, turn, flat, t in zip(radius, rng.random(count) * size, rng.random(count) * size, rng.random(count) * math.pi,
                                      0.65 + 0.35 * rng.random(count), rng.standard_normal(count)):
        n = int(r) + 2
        ys, xs = np.mgrid[-n:n + 1, -n:n + 1].astype(np.float32)
        fx, fy = x % 1.0, y % 1.0
        u = (xs - fx) * math.cos(turn) + (ys - fy) * math.sin(turn)
        v = ((ys - fy) * math.cos(turn) - (xs - fx) * math.sin(turn)) / flat
        dome = np.sqrt(np.maximum(1.0 - (u * u + v * v) / (r * r), 0.0)) * r * 0.8
        iy, ix = np.ix_((np.arange(-n, n + 1) + int(y)) % size, (np.arange(-n, n + 1) + int(x)) % size)
        higher = dome > height[iy, ix]
        height[iy, ix] = np.where(higher, dome, height[iy, ix])
        tone[iy, ix] = np.where(higher, t, tone[iy, ix])
    return height, tone


def detail(seed=7, size=TILE):
    """(detail BGR, normal BGR) of a tile of TILE_M."""
    rng = np.random.default_rng(seed)
    h, t = grains(rng, size, 34000, 1.3, 7.0)
    hollow = np.clip(cv2.GaussianBlur(h, (0, 0), 3, borderType=cv2.BORDER_REFLECT) - h, 0, None)
    gravel = 0.5 + 0.10 * t + 0.02 * noise(rng, size, 40, 400) - 0.10 * hollow
    stone = 0.5 + 0.05 * noise(rng, size, 2, 6) + 0.02 * noise(rng, size, 60, 500)
    soil = 0.5 + 0.12 * noise(rng, size, 3, 14) + 0.04 * noise(rng, size, 30, 200)
    tiles = []
    for v in (soil, stone, gravel):
        v = v - v.mean() + 0.5
        tiles.append(np.clip(v * 255, 0, 255).astype(np.uint8))
    h = cv2.GaussianBlur(np.pad(h, 8, mode="wrap"), (0, 0), 0.8)
    gx = (h[8:-8, 9:-7] - h[8:-8, 7:-9]) / 2
    gy = (h[9:-7, 8:-8] - h[7:-9, 8:-8]) / 2
    z = 1.0 / np.sqrt(1.0 + gx * gx + gy * gy)
    normal = np.dstack([z, -gy * z, -gx * z]) * 0.5 + 0.5
    return np.dstack(tiles), np.clip(normal * 255 + 0.5, 0, 255).astype(np.uint8)


def path_points(path, scale=100.0):
    """Every half metre of the lines of a walkways or lanes file: (x, z)."""
    out = []
    with open(path, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            pts = [tuple(float(v) / scale for v in p.split()[:2]) for p in r["points_ue_cm"].split(";") if p.strip()]
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                n = max(1, int(2 * math.hypot(bx - ax, by - ay)))
                out += [(ax + (bx - ax) * k / n, ay + (by - ay) * k / n) for k in range(n + 1)]
    return np.array(out).reshape(-1, 2)


def hedge_pieces(hedges, walked, driven, ground):
    """[x, y, z, yaw, length, width] in Unreal cm; a piece across a walked line is left out: a way through."""
    out, left_out = [], 0
    for x, z, xx, zz, w in hedges:
        length = math.hypot(xx - x, zz - z)
        n = max(1, round(length / HEDGE_PIECE_M))
        d = ((xx - x) / length, (zz - z) / length)
        for k in range(n):
            c = (x + d[0] * length * (k + 0.5) / n, z + d[1] * length * (k + 0.5) / n)
            blocked = False
            for pts, clear in ((walked, HEDGE_CLEAR_M), (driven, 2.5)):
                if pts is None or not len(pts):
                    continue
                r = pts - c
                u, v = np.abs(r @ np.array(d)), np.abs(r @ np.array([-d[1], d[0]]))
                blocked |= bool(((u < length / n / 2 + clear) & (v < w / 2 + clear)).any())
            if blocked:
                left_out += 1
                continue
            out.append([round(c[0] * 100, 1), round(c[1] * 100, 1), round(ground(*c) * 100, 1),
                        round(math.degrees(math.atan2(d[1], d[0])), 2), round(length / n * 100, 1), round(w * 100, 1)])
    return out, left_out


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("plan")
    ap.add_argument("out")
    ap.add_argument("--terrain")
    ap.add_argument("--floor", type=float, default=-93.0, help="ground past the edge of the terrain, cm")
    ap.add_argument("--walkways")
    ap.add_argument("--lanes")
    ap.add_argument("--cache", help="where the photographs are kept between two runs (default: <out>/../ortho)")
    a = ap.parse_args()
    with open(a.plan, encoding="utf-8") as f:
        plan = json.load(f)
    cache = a.cache or os.path.join(os.path.abspath(a.out), "..", "ortho")
    os.makedirs(cache, exist_ok=True)
    os.makedirs(a.out, exist_ok=True)
    box = plan["box_m"]

    years = {k: fetch(k, box, cache) for k in plan["layers"]}
    ref, shifts, laid = edges(years[plan["steady"]]), {}, []
    for k, img in years.items():
        s = np.zeros(2) if k == plan["steady"] else shift_to(ref, img)
        shifts[k] = [round(float(v) * PX, 3) for v in s]
        laid.append(cv2.warpAffine(img, np.float32([[1, 0, -s[0]], [0, 1, -s[1]]]), img.shape[1::-1], borderMode=cv2.BORDER_REPLICATE))
    stack = same_tones(laid)
    del years, laid
    order = np.argsort(np.stack([cv2.GaussianBlur(cv2.cvtColor(y, cv2.COLOR_BGR2GRAY), (0, 0), 1.2) for y in stack]), 0)

    def rank(k):
        return np.take_along_axis(stack, order[k][None, ..., None], 0)[0]

    n = len(stack)
    clean = cv2.addWeighted(rank(n // 2), 0.4, rank(n // 2 + 1), 0.6, 0)       # lit in two years at least
    shape = clean.shape[:2]
    planted = polygons(shape, [hedge_box(h) for h in plan["hedges"]], 1 / PX)
    # under a crown the lightest year may still show the ground; what is left is filled along the rows
    left = standing(clean, planted)
    lightest = rank(n - 1)
    fits = left & (cv2.cvtColor(cv2.GaussianBlur(lightest, (0, 0), 2), cv2.COLOR_BGR2LAB)[..., 1] > 131)
    clean[fits] = lightest[fits]
    cover = polygons(shape, plan["cover"].values(), 1 / PX)
    hole = standing(clean, planted) | cover
    near_hedge = polygons(shape, [hedge_box(h) for h in plan["hedges"]], 1 / PX, 0.4)
    clean = lift_stains(fill_rows(clean, hole | near_hedge, plan["along"]), planted)
    clean = plain_basins(clean, plan.get("basins"))
    soil = np.uint8([44, 62, 78]) * np.ones_like(clean)              # BGR: dark earth under the hedges
    p = cv2.GaussianBlur(planted.astype(np.float32), (0, 0), 3)[..., None]
    clean = (clean * (1 - p) + soil * p).astype(np.uint8)
    kind = kinds(clean, planted)
    final = albedo(clean)
    cv2.imwrite(os.path.join(a.out, "T_SquareGround.png"), cv2.resize(final, (OUT, OUT), interpolation=cv2.INTER_AREA))
    cv2.imwrite(os.path.join(a.out, "T_SquareGroundKind.png"),
                (cv2.resize(kind, (KIND, KIND), interpolation=cv2.INTER_AREA) * 255 + 0.5).astype(np.uint8))
    tile, normal = detail()
    cv2.imwrite(os.path.join(a.out, "T_SquareGroundDetail.png"), tile)
    cv2.imwrite(os.path.join(a.out, "T_SquareGroundNormal.png"), normal)

    spec = importlib.util.spec_from_file_location("square_set_build", os.path.join(HERE, "..", "square_set", "build.py"))
    square_set = importlib.util.module_from_spec(spec)      # for the height of the ground
    spec.loader.exec_module(square_set)
    ground = square_set.Ground(a.terrain, a.floor / 100.0)
    hedges = [[h[0] + box[0], h[1] + box[1], h[2] + box[0], h[3] + box[1], h[4]] for h in plan["hedges"]]
    pieces, out_ = hedge_pieces(hedges, path_points(a.walkways) if a.walkways else None,
                                path_points(a.lanes) if a.lanes else None, ground.at)
    rims = []
    basins = plan.get("basins")
    for i, (ox, oz) in enumerate(basins["at"] if basins else []):
        outline = [(x + ox + box[0], z + oz + box[1]) for x, z in basins["outline"]]
        heights = [ground.at(x, z, 3.0) for x, z in outline]
        level = float(np.percentile(heights, 70))              # the survey is lumpy, the rim is not
        width, height = basins["rim_m"]
        p, n, t = basin_rim(outline, width, height, level - min(heights) + 0.1)
        p[:, 1] += level
        name = "basin-%d" % (i + 1)
        square_set.write_glb(os.path.join(a.out, name + ".glb"), name, {"Stone4": (p, n, t)})
        low, high = p.min(0) * 100, p.max(0) * 100
        rims.append({"name": name, "triangles": len(p) // 3,
                     "bounds_ue_cm": [round(float(v), 1) for v in (low[0], low[2], low[1], high[0], high[2], high[1])]})
    manifest = {"square": plan["square"], "box_ue_cm": [round(v * 100, 1) for v in box], "tile_cm": TILE_M * 100,
                "shifts_m": shifts, "filled_share": round(float(hole.mean()), 4),
                "mean_linear": [round(float(v), 4) for v in np.power(final[::8, ::8].astype(np.float32) / 255, 2.2).mean((0, 1))[::-1]],
                "hedge_height_cm": plan["hedge_height_m"] * 100, "hedges": pieces, "hedges_left_out": out_, "basins": rims,
                "source": "Orthophotographies de la Metropole de Lyon, Licence Ouverte 2.0"}
    with open(os.path.join(a.out, "ground.manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1)
    print(json.dumps({k: v for k, v in manifest.items() if k != "hedges"}), len(pieces), "pieces of hedge")


if __name__ == "__main__":
    main()
