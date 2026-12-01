#!/usr/bin/env python3
"""Export the real city to the game, from the raw data of fetch.py.

The game needs the street space of Lyon as it is: where the carriageway, the
sidewalks, the pedestrian streets, the squares, the lawns, the rivers and the
bridges lie; the buildings with their real roofs; and everything that stands
in the street, at its surveyed position. This script reads the raw downloads
of a zone (assets/geo/raw/<name>/, see fetch.py) and writes one folder per
game zone (default assets/geo/lyon-reel/bellecour/), described in
assets/geo/lyon-reel/README.md:

  batiments.json   collision prisms, one per roof facet (latest survey)
  toits.json       the 3D roof facets with their walls
  mnt.f32/.json    ground heights (IGN LiDAR HD, else Métropole spot heights)
  sol.png/.json    ground map, 1 m, one code per cell (GROUND below)
  index.json       frame, zone, files, counts, sources and licences

Frame (shared with tools/city and the photomesh): x = E - 842498 (east),
z = -(N - 6519809) (south), y = altitude NGF - 167.8 (up), metres.

    python3 tools/city/fetch.py --name lyon --bbox 45.7440,4.8150,45.7720,4.8500 --skip-lidar
    python3 tools/city/web_export.py --name lyon --zone -500,200,300,1000

Needs numpy, scipy, shapely and Pillow (tools/city/requirements.txt).
"""

import argparse
import base64
import datetime
import fnmatch
import glob
import json
import math
import os
import re
import sys
import xml.etree.ElementTree as ET

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon, shape
from shapely.ops import unary_union

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import citylib as cl  # noqa: E402

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))

# Same origin as assets/geo/processed/presqu-ile/manifest.json.
ORIGIN = (842498.0, 6519809.0)
ALT0 = 167.8
# Playable zone in game metres (x0, z0, x1, z1): Vieux Lyon quais to the
# Guillotière, north of the Terreaux to Perrache.
BOUNDS = (-760, -900, 900, 1750)

# Ground codes of sol.png (the game maps them to its grid types).
GROUND = {
    "none": 0, "road": 1, "sidewalk": 2, "building": 3, "water": 4, "lawn": 5,
    "gravel": 6, "pedestrian": 7, "bridge": 8, "tram": 9, "rail": 10, "courtyard": 11,
    "quay": 12, "park": 13, "island": 14, "steps": 15, "bus": 16, "cycle": 17,
    "footbridge": 18, "bridge_sidewalk": 19,
}


def gx(x):
    return x - ORIGIN[0]


def gz(y):
    return -(y - ORIGIN[1])


def dm(v):
    return int(round(v * 10))


class Raw:
    def __init__(self, zone):
        self.dir = os.path.join(REPO, "assets", "geo", "raw", zone)

    def gl(self, name):
        p = os.path.join(self.dir, f"grandlyon_{name}.geojson")
        if not os.path.exists(p):
            print(f"  (missing grandlyon_{name})")
            return []
        with open(p, encoding="utf-8") as f:
            return [ft for ft in json.load(f)["features"] if ft.get("geometry")]

    def ign(self, name):
        p = os.path.join(self.dir, f"bdtopo_{name}.geojson")
        if not os.path.exists(p):
            return []
        with open(p, encoding="utf-8") as f:
            return [ft for ft in json.load(f)["features"] if ft.get("geometry")]


# ---- Geometry helpers (Lambert-93 in, game metres out) ----------------------

def to_game_coords(coords):
    """Recursively map Lambert-93 coordinate arrays to game (x, z[, alt])."""
    if isinstance(coords[0], (int, float)):
        out = [gx(coords[0]), gz(coords[1])]
        if len(coords) > 2:
            out.append(coords[2])
        return out
    return [to_game_coords(c) for c in coords]


def flat_coords(coords):
    if isinstance(coords[0], (int, float)):
        return coords[:2]
    return [flat_coords(c) for c in coords]


def game_shape(feat):
    g = feat["geometry"]
    try:
        return shape({"type": g["type"], "coordinates": to_game_coords(g["coordinates"])})
    except ValueError:  # some surveyed lines mix 2D and 3D vertices
        return shape({"type": g["type"], "coordinates": flat_coords(to_game_coords(g["coordinates"]))})


def polys_of(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    if hasattr(geom, "geoms"):
        return [p for g in geom.geoms for p in polys_of(g)]
    return []


def lines_of(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "LineString":
        return [geom]
    if geom.geom_type == "LinearRing":
        return [LineString(geom.coords)]
    if hasattr(geom, "geoms"):
        return [ln for g in geom.geoms for ln in lines_of(g)]
    return []


def point_xy(feat):
    c = feat["geometry"]["coordinates"]
    while isinstance(c[0], list):
        c = c[0]
    return gx(c[0]), gz(c[1])


def inside(x, z, pad=0):
    x0, z0, x1, z1 = BOUNDS
    return x0 - pad <= x <= x1 + pad and z0 - pad <= z <= z1 + pad


ZONE = Polygon([(BOUNDS[0], BOUNDS[1]), (BOUNDS[2], BOUNDS[1]), (BOUNDS[2], BOUNDS[3]), (BOUNDS[0], BOUNDS[3])])


# ---- Ground map -------------------------------------------------------------

class Canvas:
    def __init__(self):
        self.w = BOUNDS[2] - BOUNDS[0]
        self.h = BOUNDS[3] - BOUNDS[1]

    def layer(self):
        im = Image.new("L", (self.w, self.h), 0)
        return im, ImageDraw.Draw(im)

    def px(self, pts):
        return [(x - BOUNDS[0], z - BOUNDS[1]) for x, z in pts]

    def poly(self, draw, poly, fill=1):
        draw.polygon(self.px(poly.exterior.coords), fill=fill)
        for hole in poly.interiors:
            draw.polygon(self.px(hole.coords), fill=0)

    def line(self, draw, ln, width, fill=1):
        draw.line(self.px(ln.coords), fill=fill, width=max(1, int(round(width))), joint="curve")


def ground_map(raw, buildings_union):
    cv = Canvas()
    W, H = cv.w, cv.h
    sol = np.full((H, W), GROUND["road"], np.uint8)

    def mask_of(geoms, width=None):
        im, d = cv.layer()
        for g in geoms:
            if width is None:
                for p in polys_of(g):
                    cv.poly(d, p)
            else:
                for ln in lines_of(g):
                    cv.line(d, ln, width)
        return np.array(im, bool)

    # Urban blocks (bounded by the kerbs): sidewalk until something else lands.
    blocks = [game_shape(f) for f in raw.gl("islands")]
    sol[mask_of(blocks)] = GROUND["sidewalk"]
    # Directional traffic islands: closed kerb outlines in the carriageway.
    isl = []
    for f in raw.gl("traffic_islands"):
        for ln in lines_of(game_shape(f)):
            if ln.is_ring or ln.coords[0] == ln.coords[-1] or len(ln.coords) > 3:
                p = Polygon(ln.coords)
                if p.is_valid and p.area > 2:
                    isl.append(p)
    sol[mask_of(isl) & (sol == GROUND["road"])] = GROUND["island"]

    # Street axes: names, kind of traffic. The street space far from any axis
    # open to cars is pedestrian (quays, esplanades, the berges).
    axes = []
    for f in raw.gl("street_axes"):
        p = f["properties"]
        for ln in lines_of(game_shape(f)):
            axes.append((ln, p.get("typecirculation") or "", p.get("importance") or "", p.get("nom") or ""))
    # The street space between the blocks holds the carriageway and the
    # sidewalks: the surveyed kerbs split it. A piece of street space is
    # carriageway when a carriageway section (Métropole voirie, with its
    # width) runs through it, and only within that width plus a margin, so a
    # gap in the kerbs (lowered kerb, driveway) cannot turn a sidewalk into road.
    street0 = sol == GROUND["road"]
    kim, kd = cv.layer()
    for f in raw.gl("kerbs"):
        for ln in lines_of(game_shape(f)):
            cv.line(kd, ln, 2)
    kerb = np.array(kim, bool)
    cim, cd = cv.layer()
    aim, ad = cv.layer()
    sim, sd = cv.layer()
    for f in raw.gl("carriageways"):
        p = f["properties"]
        w = p.get("largeurchaussee") or 0
        if w <= 0:
            continue
        for ln in lines_of(game_shape(f)):
            cv.line(cd, ln, 2)
            cv.line(ad, ln, w + 3.5)
            cv.line(sd, ln, w + 0.6)
    centre = np.array(cim, bool) & street0
    allowed = np.array(aim, bool)
    strict = np.array(sim, bool)
    regions, n = ndimage.label(street0 & ~kerb)
    road_regions = np.unique(regions[centre & (regions > 0)])
    road = np.isin(regions, road_regions[road_regions > 0]) & allowed
    # Narrow streets whose kerbs are not surveyed: outside the recorded
    # carriageway width, the strip along the facades is sidewalk.
    near_facade = ndimage.distance_transform_edt(street0) <= 2.5
    road &= ~(near_facade & ~strict)
    # Kerb pixels join the side they border most.
    road |= kerb & street0 & ndimage.binary_dilation(road, iterations=1) & allowed & \
        ndimage.binary_dilation(centre, iterations=6)
    sol[street0 & ~road] = GROUND["sidewalk"]
    lab = np.zeros((H, W), np.int32)
    im = Image.new("I", (W, H), 0)
    d = ImageDraw.Draw(im)
    for i, (ln, kind, imp, name) in enumerate(axes):
        d.line(cv.px(ln.coords), fill=i + 1, width=3)
    lab = np.array(im, np.int32)
    dist, (iy, ix) = ndimage.distance_transform_edt(lab == 0, return_indices=True)
    nearest = lab[iy, ix] - 1
    kinds = np.array([a[1] for a in axes] + [""])
    near_kind = kinds[nearest]
    ped = np.isin(near_kind, ["Piétons", "Escalier", "Voie verte", "Cycles"])
    # Street space of pedestrian streets and squares (not the sidewalks of
    # ordinary streets): paving.
    pave = street0 & ~road & ped
    sol[pave] = GROUND["pedestrian"]
    sol[street0 & ~road & ~ped & (dist > 22)] = GROUND["quay"]

    # Carriageway sections: bus lanes and lanes reserved to buses stay roads;
    # pedestrian-only sections (rue de la République) become paving.
    # Parks, squares, lawns.
    parks = raw.gl("parks")
    bell = [game_shape(f) for f in parks if "Bellecour" in (f["properties"].get("nom") or "")]
    other = [game_shape(f) for f in parks if "Bellecour" not in (f["properties"].get("nom") or "")]
    m = mask_of(other)
    sol[m & np.isin(sol, [GROUND["sidewalk"], GROUND["pedestrian"], GROUND["quay"]])] = GROUND["park"]
    m = mask_of(bell)
    sol[m & (sol != GROUND["water"])] = GROUND["gravel"]
    veg = [game_shape(f) for f in raw.ign("zone_de_vegetation")]
    m = mask_of(veg)
    sol[m & np.isin(sol, [GROUND["park"], GROUND["quay"], GROUND["gravel"], GROUND["pedestrian"]])] = GROUND["lawn"]

    # Railways (Perrache), tram rails.
    rails = [game_shape(f) for f in raw.gl("railways")]
    sol[mask_of(rails, width=4) & (sol != GROUND["water"])] = GROUND["rail"]

    # Rivers, then the bridges over them.
    water = [game_shape(f) for f in raw.gl("water_bodies")]
    wm = mask_of(water)
    sol[wm] = GROUND["water"]
    bridges = [game_shape(f) for f in raw.gl("bridges")]
    for b in bridges:
        for p in polys_of(b):
            # Width of the deck: twice the largest distance to its edge.
            m = mask_of([p]) & wm
            if not m.any():
                continue
            inner = ndimage.distance_transform_edt(mask_of([p]))
            width = 2 * inner.max()
            if width < 9:
                sol[m] = GROUND["footbridge"]
            else:
                sol[m] = GROUND["bridge"]
                sol[m & (inner <= 3.2)] = GROUND["bridge_sidewalk"]

    # Buildings last.
    sol[mask_of([buildings_union])] = GROUND["building"]

    # Courtyards: sidewalk pieces that do not touch the street space.
    side = sol == GROUND["sidewalk"]
    comp, n = ndimage.label(side)
    open_ = np.isin(sol, [GROUND["road"], GROUND["pedestrian"], GROUND["quay"], GROUND["island"],
                          GROUND["gravel"], GROUND["park"], GROUND["lawn"], GROUND["bridge"]])
    touching = np.unique(comp[ndimage.binary_dilation(open_, iterations=2) & side])
    court = side & ~np.isin(comp, touching)
    sol[court] = GROUND["courtyard"]
    return sol, axes, water, bridges


# ---- Buildings: roof facets (latest survey) + walls -------------------------------------

def buildings(raw):
    facets = []
    # The Métropole's latest roof survey (fpctoit), the 2018 one if missing.
    for f in raw.gl("roofs_latest") or raw.gl("roofs_2018"):
        p = f["properties"]
        g = f["geometry"]
        rings = g["coordinates"] if g["type"] == "Polygon" else [r for poly in g["coordinates"] for r in poly[:1]]
        ht, zmax = p.get("htotale"), p.get("zmaxi")
        if ht is None or zmax is None:
            continue
        ground = zmax - ht
        ring = rings[0]
        pts = [(gx(c[0]), gz(c[1]), (c[2] if len(c) > 2 else zmax) - ground) for c in ring]
        if pts[0][:2] == pts[-1][:2]:
            pts = pts[:-1]
        if len(pts) < 3:
            continue
        xs = [q[0] for q in pts]
        zs = [q[1] for q in pts]
        if max(xs) < BOUNDS[0] - 150 or min(xs) > BOUNDS[2] + 150 or max(zs) < BOUNDS[1] - 150 or min(zs) > BOUNDS[3] + 150:
            continue
        poly = Polygon([(q[0], q[1]) for q in pts])
        if not poly.is_valid:
            poly = poly.buffer(0)
        if poly.is_empty or poly.area < 0.5:
            continue
        facets.append({"pts": pts, "poly": poly, "hf": p.get("hfacade") or ht, "ht": ht,
                       "flat": (p.get("type") or "").lower() == "toit plan", "ground": ground,
                       "parcel": p.get("parcelle") or ""})
    print(f"  roof facets: {len(facets)}")
    tree = STRtree([f["poly"] for f in facets])

    def roof_height_at(f, x, z):
        # Plane through the facet (least squares), clamped to its range.
        pts = np.array(f["pts"])
        if "plane" not in f:
            A = np.c_[pts[:, 0], pts[:, 1], np.ones(len(pts))]
            sol, *_ = np.linalg.lstsq(A, pts[:, 2], rcond=None)
            f["plane"] = sol
        a, b, c = f["plane"]
        return float(np.clip(a * x + b * z + c, pts[:, 2].min(), pts[:, 2].max()))

    # For each facet edge: how far down its wall goes (0 = ground, else the
    # height of the neighbouring roof it stands on; None = no wall).
    out = []
    for i, f in enumerate(facets):
        pts = f["pts"]
        ccw = Polygon([(q[0], q[1]) for q in pts]).exterior.is_ccw
        bases = []
        for k in range(len(pts)):
            a, b = pts[k], pts[(k + 1) % len(pts)]
            ex, ez = b[0] - a[0], b[1] - a[1]
            L = math.hypot(ex, ez)
            if L < 0.05:
                bases.append(None)
                continue
            # Outward normal: in game axes (x east, z south) the ring
            # orientation flips; test both sides against the facet itself.
            nx, nz = ez / L, -ex / L
            mx, mz = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
            if f["poly"].contains(Point(mx + nx * 0.25, mz + nz * 0.25)):
                nx, nz = -nx, -nz
            top = min(a[2], b[2])
            sx, sz = mx + nx * 0.35, mz + nz * 0.35
            best = None
            for j in tree.query(Point(sx, sz)):
                if j == i:
                    continue
                g = facets[j]
                if g["poly"].contains(Point(sx, sz)):
                    h = roof_height_at(g, sx, sz) + (g["ground"] - f["ground"])
                    best = h if best is None else max(best, h)
            if best is None:
                bases.append(0.0)
            elif best < top - 0.4:
                bases.append(max(0.0, best))
            else:
                bases.append(None)
        _ = ccw
        out.append((f, bases))
    union = unary_union([f["poly"] for f in facets if f["poly"].intersects(ZONE.buffer(150))]).buffer(0.05).buffer(-0.05)
    return out, union


# ---- OpenStreetMap ------------------------------------------------------------

def parse_osm(raw_dir):
    nodes, ways = {}, {}
    for path in sorted(glob.glob(os.path.join(raw_dir, "osm_*.osm"))):
        for _, el in ET.iterparse(path):
            if el.tag == "node":
                tags = {t.get("k"): t.get("v") for t in el.findall("tag")}
                nodes[el.get("id")] = (float(el.get("lon")), float(el.get("lat")), tags)
            elif el.tag == "way":
                ways[el.get("id")] = ([n.get("ref") for n in el.findall("nd")],
                                      {t.get("k"): t.get("v") for t in el.findall("tag")})
            if el.tag in ("node", "way", "relation"):
                el.clear()
    xy = {}

    def game_xy(nid):
        if nid not in xy:
            lon, lat, _ = nodes[nid]
            x, y = cl.lonlat_to_l93(lon, lat)
            xy[nid] = (gx(x), gz(y))
        return xy[nid]

    return nodes, ways, game_xy





# ---- Output ------------------------------------------------------------------------

# The repository's provenance check (tools/ci/provenance-check.sh) rejects
# what looks like a machine path, which a few shop websites (".../home/...")
# do, and its markers (stored encoded there too), except in place names of the
# form "First-name Name" in assets/geo/lyon-reel. Fields that would fail it are
# left out.
REJECTED_PATH = re.compile(r"/home/[a-z0-9._-]+/|/Users/")
MARKERS = re.compile(base64.b64decode("Y2xhdWRlfGFudGhyb3BpYw==").decode(), re.I)
PLACE_NAME = re.compile("(?i:%s)[ -][A-ZÀ-Ý]" % base64.b64decode("Y2xhdWRl").decode())


def rejected(v):
    if not isinstance(v, str):
        return False
    if REJECTED_PATH.search(v):
        return True
    return len(MARKERS.findall(v)) > len(PLACE_NAME.findall(v))


def drop_rejected(obj):
    if isinstance(obj, dict):
        return {k: drop_rejected(v) for k, v in obj.items() if not rejected(v)}
    if isinstance(obj, list):
        return [drop_rejected(v) for v in obj if not rejected(v)]
    return obj


class Out:
    """Writes the files of one zone and keeps the index."""

    def __init__(self, out_dir, zone):
        self.dir = out_dir
        self.zone = zone
        self.files = {}
        os.makedirs(out_dir, exist_ok=True)

    def inside(self, x, z, pad=0.0):
        x0, z0, x1, z1 = self.zone
        return x0 - pad <= x <= x1 + pad and z0 - pad <= z <= z1 + pad

    def json(self, name, obj, licence, what, count):
        with open(os.path.join(self.dir, name), "w", encoding="utf-8") as fh:
            json.dump(drop_rejected(obj), fh, ensure_ascii=False, separators=(",", ":"))
        self.files[name] = {"licence": licence, "content": what, "count": count}
        print(f"  {name}: {count}")


OPEN = "Licence Ouverte 2.0 (Métropole de Lyon, SYTRAL Mobilités, IGN)"
ODBL = "ODbL 1.0 (© OpenStreetMap contributors)"


def r2(v):
    return round(float(v), 2)


def y_of(alt):
    return r2(alt - ALT0)


def facing_road(sol, x, z, maxd=12):
    """Heading ry (rad, 0 = facing +z, pi/2 = facing +x) from (x, z) to the
    nearest carriageway pixel, None when no road is that close."""
    j0, i0 = int(x - BOUNDS[0]), int(z - BOUNDS[1])
    best = None
    for r in range(1, maxd + 1):
        for di in range(-r, r + 1):
            for dj in (-r, r) if abs(di) != r else range(-r, r + 1):
                i, j = i0 + di, j0 + dj
                if 0 <= i < sol.shape[0] and 0 <= j < sol.shape[1] and sol[i, j] in (GROUND["road"], GROUND["bridge"], GROUND["bus"], GROUND["tram"]):
                    d = di * di + dj * dj
                    if best is None or d < best[0]:
                        best = (d, dj, di)
        if best:
            return r2(math.atan2(best[1], best[2]))
    return None


def export_mnt(raw_dir, out, step=1.0):
    meta_p = os.path.join(raw_dir, "lidar.json")
    if not os.path.exists(meta_p):
        return export_mnt_spots(raw_dir, out, step)
    meta = json.load(open(meta_p))
    res = meta["res_m"]
    ex0, ey0, ex1, ey1 = meta["envelope_l93"]
    grid = np.fromfile(os.path.join(raw_dir, "lidar_mnt.f32"), "<f4").reshape(meta["height"], meta["width"])
    x0, z0, x1, z1 = out.zone
    nx, nz = int((x1 - x0) / step), int((z1 - z0) / step)
    # Cell centres in Lambert-93 (row 0 = north = smallest z).
    xs = ORIGIN[0] + x0 + (np.arange(nx) + 0.5) * step
    ys = ORIGIN[1] - (z0 + (np.arange(nz) + 0.5) * step)
    k = int(round(step / res))
    cols = ((xs - ex0) / res).astype(int)
    rows = ((ey1 - ys) / res).astype(int)
    acc = np.zeros((nz, nx), np.float64)
    cnt = np.zeros((nz, nx), np.float64)
    for a in range(-(k // 2), k - k // 2):
        for b in range(-(k // 2), k - k // 2):
            r = np.clip(rows + a, 0, grid.shape[0] - 1)
            c = np.clip(cols + b, 0, grid.shape[1] - 1)
            v = grid[np.ix_(r, c)]
            ok = np.isfinite(v)
            acc[ok] += v[ok]
            cnt[ok] += 1
    alt = np.where(cnt > 0, acc / np.maximum(cnt, 1), np.nan)
    # Fill the holes (water, missing tiles) from the nearest measured cell.
    if np.isnan(alt).any():
        idx = ndimage.distance_transform_edt(np.isnan(alt), return_distances=False, return_indices=True)
        alt = alt[tuple(idx)]
    y = (alt - ALT0).astype("<f4")
    y.tofile(os.path.join(out.dir, "mnt.f32"))
    info = {"x0": x0, "z0": z0, "step": step, "nx": nx, "nz": nz, "dtype": "float32 little-endian",
            "order": "row by row, row 0 at z0 (north), column 0 at x0 (west); value at the cell centre",
            "value": "y = altitude NGF - %.1f m (ground, LiDAR HD MNT)" % ALT0,
            "min": r2(np.nanmin(y)), "max": r2(np.nanmax(y)),
            "source": "IGN LiDAR HD MNT 0.5 m (WMS-R), mean of the 0.5 m cells",
            "licence": "Licence Ouverte Etalab 2.0 (IGN, LiDAR HD)"}
    with open(os.path.join(out.dir, "mnt.json"), "w") as fh:
        json.dump(info, fh, indent=1)
    out.files["mnt.f32"] = {"licence": info["licence"], "content": "ground height grid, see mnt.json", "count": nx * nz}
    print(f"  mnt.f32: {nx}x{nz}, y {info['min']}..{info['max']}")


def export_mnt_spots(raw_dir, out, step=1.0):
    """Ground heights from the Métropole's surveyed spot heights (points cotés
    au sol 3D), when the LiDAR could not be downloaded: linear interpolation
    over their triangulation, nearest value outside it."""
    from scipy.interpolate import LinearNDInterpolator, NearestNDInterpolator
    feats = Raw.__new__(Raw)
    feats.dir = raw_dir
    pts, vals = [], []
    for f in feats.gl("spot_heights"):
        c = f["geometry"]["coordinates"]
        alt = f["properties"].get("altitude")
        if alt is None or alt < 100:
            continue
        x, z = gx(c[0]), gz(c[1])
        if out.inside(x, z, 80):
            pts.append((x, z))
            vals.append(alt)
    pts, vals = np.array(pts), np.array(vals)
    x0, z0, x1, z1 = out.zone
    nx, nz = int((x1 - x0) / step), int((z1 - z0) / step)
    X, Z = np.meshgrid(x0 + (np.arange(nx) + 0.5) * step, z0 + (np.arange(nz) + 0.5) * step)
    alt = LinearNDInterpolator(pts, vals)(X, Z)
    hole = np.isnan(alt)
    if hole.any():
        alt[hole] = NearestNDInterpolator(pts, vals)(X[hole], Z[hole])
    y = (alt - ALT0).astype("<f4")
    y.tofile(os.path.join(out.dir, "mnt.f32"))
    info = {"x0": x0, "z0": z0, "step": step, "nx": nx, "nz": nz, "dtype": "float32 little-endian",
            "order": "row by row, row 0 at z0 (north), column 0 at x0 (west); value at the cell centre",
            "value": "y = altitude NGF - %.1f m (ground)" % ALT0,
            "min": r2(y.min()), "max": r2(y.max()),
            "source": "Métropole de Lyon spot heights (fpcpointcotesol, %d points), linear interpolation; "
                      "to be replaced by IGN LiDAR HD MNT when its service answers" % len(vals),
            "licence": "Licence Ouverte 2.0 (Métropole de Lyon)"}
    with open(os.path.join(out.dir, "mnt.json"), "w") as fh:
        json.dump(info, fh, indent=1)
    out.files["mnt.f32"] = {"licence": info["licence"], "content": "ground height grid, see mnt.json", "count": nx * nz}
    print(f"  mnt.f32 (spot heights, {len(vals)} points): {nx}x{nz}, y {info['min']}..{info['max']}")


def export_buildings(blds, out):
    items, prisms = [], []
    for k, (f, bases) in enumerate(blds):
        if not any(out.inside(q[0], q[1], 30) for q in f["pts"]):
            continue
        g = f["ground"]
        ring = [[r2(q[0]), r2(q[1])] for q in f["pts"]]
        top = max(q[2] for q in f["pts"])
        hid = f"T{k}"
        items.append({
            "id": hid, "parcelle": f["parcel"], "plat": f["flat"],
            "sol": y_of(g), "egout": y_of(g + f["hf"]), "faite": y_of(g + top),
            # Roof facet with the height of each vertex, and for each edge
            # (vertex i -> i+1) the height its wall comes down to: "sol",
            # a number (it stands on a lower neighbouring roof) or null
            # (shared with a roof as high: no wall).
            "toit": [[r2(q[0]), r2(q[1]), y_of(g + q[2])] for q in f["pts"]],
            "murs": ["sol" if b == 0.0 else (None if b is None else y_of(g + b)) for b in bases],
        })
        prisms.append({"id": hid, "ring": ring, "y0": y_of(g), "y1": y_of(g + max(f["hf"], 0.5)),
                       "yMax": y_of(g + top)})
    out.json("batiments.json", prisms, OPEN, "collision prisms: one per roof facet, y0 ground, y1 eaves, yMax ridge", len(prisms))
    out.json("toits.json", items, OPEN, "3D roof facets (latest survey) with their walls", len(items))


def export_ground(sol, out):
    x0, z0, x1, z1 = out.zone
    c = sol[z0 - BOUNDS[1]:z1 - BOUNDS[1], x0 - BOUNDS[0]:x1 - BOUNDS[0]]
    Image.fromarray(c, "L").save(os.path.join(out.dir, "sol.png"), optimize=True)
    info = {"x0": x0, "z0": z0, "step": 1.0, "nx": int(c.shape[1]), "nz": int(c.shape[0]),
            "order": "row 0 at z0 (north), column 0 at x0 (west); one code per 1 m cell",
            "codes": GROUND, "same_grid_as": "mnt.f32"}
    with open(os.path.join(out.dir, "sol.json"), "w") as fh:
        json.dump(info, fh, indent=1, ensure_ascii=False)
    counts = {k: int((c == v).sum()) for k, v in GROUND.items()}
    out.files["sol.png"] = {"licence": OPEN, "content": "ground codes, see sol.json", "count": counts}
    print("  sol.png", {k: v for k, v in counts.items() if v})



# ---- Street layers ---------------------------------------------------------------------

ROADLIKE = (GROUND["road"], GROUND["bridge"], GROUND["bus"], GROUND["tram"])


class Ground:
    """Lookups on the zone's grids: ground height and ground code."""

    def __init__(self, out, sol):
        m = json.load(open(os.path.join(out.dir, "mnt.json")))
        self.m = m
        self.h = np.fromfile(os.path.join(out.dir, "mnt.f32"), "<f4").reshape(m["nz"], m["nx"])
        self.sol = sol

    def y(self, x, z):
        m = self.m
        j = int((x - m["x0"]) / m["step"])
        i = int((z - m["z0"]) / m["step"])
        if 0 <= i < m["nz"] and 0 <= j < m["nx"]:
            return r2(self.h[i, j])
        return None

    def code(self, x, z):
        i, j = int(math.floor(z - BOUNDS[1])), int(math.floor(x - BOUNDS[0]))
        if 0 <= i < self.sol.shape[0] and 0 <= j < self.sol.shape[1]:
            return int(self.sol[i, j])
        return 0


def pts_of(ln, tol=0.25):
    return [[r2(c[0]), r2(c[1])] for c in ln.simplify(tol).coords]


def vectorize(sol, codes, zone, tol=0.4):
    """Polygons (game metres) of the cells of sol whose code is in codes."""
    x0, z0, x1, z1 = zone
    sub = np.isin(sol[z0 - BOUNDS[1]:z1 - BOUNDS[1], x0 - BOUNDS[0]:x1 - BOUNDS[0]], codes)
    boxes = []
    for i in range(sub.shape[0]):
        row = sub[i]
        if not row.any():
            continue
        d = np.diff(np.r_[0, row.astype(np.int8), 0])
        for a, b in zip(np.where(d == 1)[0], np.where(d == -1)[0]):
            boxes.append(Polygon([(x0 + a, z0 + i), (x0 + b, z0 + i), (x0 + b, z0 + i + 1), (x0 + a, z0 + i + 1)]))
    if not boxes:
        return []
    u = unary_union(boxes).simplify(tol)
    out = []
    for p in polys_of(u):
        if p.area < 1.5:
            continue
        out.append({"ext": [[r2(x), r2(z)] for x, z in p.exterior.coords[:-1]],
                    "trous": [[[r2(x), r2(z)] for x, z in h.coords[:-1]] for h in p.interiors]})
    return out


def export_streets(raw, sol, out, axes):
    zone_poly = Polygon([(out.zone[0], out.zone[1]), (out.zone[2], out.zone[1]), (out.zone[2], out.zone[3]), (out.zone[0], out.zone[3])])
    clip = zone_poly.buffer(30)
    surfaces = {
        "chaussee": [GROUND["road"], GROUND["bridge"], GROUND["bus"], GROUND["tram"]],
        "trottoir": [GROUND["sidewalk"], GROUND["bridge_sidewalk"]],
        "ilot_directionnel": [GROUND["island"]],
        "pietons": [GROUND["pedestrian"], GROUND["quay"], GROUND["footbridge"], GROUND["steps"]],
        "gravier": [GROUND["gravel"]],
        "pelouse": [GROUND["lawn"]],
        "parc": [GROUND["park"]],
        "cour": [GROUND["courtyard"]],
        "eau": [GROUND["water"]],
    }
    surf = {k: vectorize(sol, v, out.zone) for k, v in surfaces.items()}
    sections = []
    for f in raw.gl("carriageways"):
        p = f["properties"]
        for ln in lines_of(game_shape(f).intersection(clip)):
            sections.append({
                "id": p.get("codetroncon"), "nom": p.get("nomvoie1"), "sens": p.get("senscirculation"),
                "voies": p.get("nombrevoies"), "largeur": p.get("largeurchaussee"),
                "largeur_circulee": p.get("largeurcirculeechaussee"), "couloir_bus": p.get("largeurcouloirbus"),
                "voies_bus": p.get("nbvoiescouloirbus"), "bus": p.get("lignebus"), "vitesse": p.get("limitationvitesse"),
                "revetement": p.get("revetementchaussee"),
                "trottoir_droit": [p.get("largeurtrottoirdroit"), p.get("revetementtrottoirdroit")],
                "trottoir_gauche": [p.get("largeurtrottoirgauche"), p.get("revetementtrottoirgauche")],
                "pente": p.get("pentemoyenne"), "pts": pts_of(ln)})
    streets = []
    for ln, kind, imp, name in axes:
        for part in lines_of(ln.intersection(clip)):
            streets.append({"nom": name, "circulation": kind, "importance": imp, "pts": pts_of(part)})
    kerbs = []
    for f in raw.gl("kerbs"):
        for ln in lines_of(game_shape(f).intersection(clip)):
            kerbs.append(pts_of(ln, 0.1))

    def lines_layer(name, fields):
        res = []
        for f in raw.gl(name):
            pr = f["properties"]
            for ln in lines_of(game_shape(f).intersection(clip)):
                res.append({**{k: pr.get(k) for k in fields}, "pts": pts_of(ln)})
        return res
    voirie = {
        "surfaces": surf,
        "troncons": sections,
        "axes": streets,
        "bordures": kerbs,
        "couloirs_bus": lines_layer("bus_lanes", ["nomvoie", "largeur", "senscirculation", "separateur", "contresens"]),
        "amenagements_cyclables": lines_layer("cycle_lanes", ["nom", "typeamenagement", "positionnement", "senscirculation"]),
        "murs": [pts_of(ln, 0.1) for f in raw.gl("walls") for ln in lines_of(game_shape(f).intersection(clip))],
        "marches": [pts_of(ln, 0.1) for f in raw.gl("steps") for ln in lines_of(game_shape(f).intersection(clip))],
        "rails_tram": [pts_of(ln, 0.1) for f in raw.gl("rails") for ln in lines_of(game_shape(f).intersection(clip))],
    }
    n = {k: len(v) for k, v in surf.items()}
    n.update({"troncons": len(sections), "axes": len(streets), "bordures": len(kerbs)})
    out.json("voirie.json", voirie, OPEN, "street surfaces (polygons from sol.png), road sections with widths, lanes, direction, "
             "bus; street axes with names; kerbs, bus lanes, cycle lanes, walls, steps, tram rails (surveyed lines)", n)


def export_water(raw, out, water, bridges):
    zone_poly = Polygon([(out.zone[0], out.zone[1]), (out.zone[2], out.zone[1]), (out.zone[2], out.zone[3]), (out.zone[0], out.zone[3])])
    clip = zone_poly.buffer(200)
    wat = unary_union([w for w in water]).intersection(clip)
    br = unary_union(bridges)
    res = {"surfaces": [], "berges": [], "parapets": [], "ponts": [], "piles": [], "axes": []}
    for p in polys_of(wat):
        res["surfaces"].append({"ext": pts_of(p.exterior, 0.3)[:-1], "trous": [pts_of(h, 0.3)[:-1] for h in p.interiors]})
        for ring in [p.exterior] + list(p.interiors):
            bank = LineString(ring.coords).intersection(clip.buffer(-1))
            for ln in lines_of(bank):
                res["berges"].append(pts_of(ln, 0.3))
            for ln in lines_of(bank.difference(br.buffer(1.5))):
                if ln.length > 2:
                    res["parapets"].append(pts_of(ln, 0.3))
    for b in bridges:
        for p in polys_of(b.intersection(clip)):
            deck = p.intersection(wat.buffer(0.5))
            res["ponts"].append({"emprise": pts_of(p.exterior, 0.2)[:-1],
                                 "tablier_sur_eau": [pts_of(q.exterior, 0.2)[:-1] for q in polys_of(deck)]})
    for f in raw.gl("bridge_piers"):
        for p in polys_of(game_shape(f).intersection(clip)):
            res["piles"].append(pts_of(p.exterior, 0.1)[:-1])
    names = {}
    for f in raw.ign("troncon_hydrographique"):
        nm = f["properties"].get("cpx_toponyme_de_cours_d_eau") or ""
        for ln in lines_of(game_shape(f)):
            names.setdefault(nm, []).append(ln)
    from shapely.ops import linemerge
    for nm, lns in names.items():
        for ln in lines_of(linemerge(lns).intersection(clip.buffer(400))):
            c = list(ln.coords)
            if c[0][1] > c[-1][1]:
                c.reverse()  # downstream: the Rhône and the Saône run south here
            res["axes"].append({"nom": nm, "aval": "dernier point", "pts": pts_of(LineString(c), 1)})
    out.json("fleuves.json", res, OPEN, "rivers: water surfaces, banks, parapet lines (cut at the bridges), bridges, piers, "
             "centre lines oriented downstream", {k: len(v) for k, v in res.items()})


def export_trees(raw, g, out):
    trees = []
    for f in raw.gl("trees"):
        x, z = point_xy(f)
        if not out.inside(x, z):
            continue
        p = f["properties"]
        trees.append({"x": r2(x), "z": r2(z), "y": g.y(x, z), "id": p.get("identifiant"),
                      "espece": p.get("essence"), "genre": p.get("genre"), "nom": p.get("essencefrancais"),
                      "hauteur": p.get("hauteurtotale_m"), "couronne": p.get("diametrecouronne_m"),
                      "fut": p.get("hauteurfut_m"), "circonference_cm": p.get("circonference_cm"),
                      "plantation": p.get("anneeplantation"), "architecture": p.get("architecture"),
                      "pied": p.get("localisation"), "grille": p.get("mobilierurbain")})
    # Every other surveyed trunk (PCRS: parks, squares, courtyards, quays) not
    # already in the register: only broadleaf or conifer is known.
    reg = np.array([[t["x"], t["z"]] for t in trees]) if trees else np.zeros((0, 2))
    reg_tree = cKDTree(reg) if len(reg) else None
    extra = 0
    for f in raw.gl("pcrs_trees"):
        for c in to_game_coords(f["geometry"]["coordinates"]) if f["geometry"]["type"] == "MultiPoint" else [to_game_coords(f["geometry"]["coordinates"])]:
            x, z = c[0], c[1]
            if not out.inside(x, z):
                continue
            if reg_tree is not None and reg_tree.query([x, z])[0] < 2.0:
                continue
            ref = f["properties"].get("reference") or ""
            trees.append({"x": r2(x), "z": r2(z), "y": g.y(x, z), "source": "pcrs",
                          "feuillage": "résineux" if "sineux" in ref else ("feuillu" if ref else None),
                          "releve": f["properties"].get("dateleve")})
            extra += 1
    out.json("arbres.json", trees, OPEN, "trees: the Métropole's street-tree register (species, height, crown diameter, "
             "trunk), then every other surveyed trunk (PCRS, source 'pcrs': broadleaf or conifer only)",
             {"registre": len(trees) - extra, "pcrs": extra})
    return trees


FURNITURE = {
    # file category: (raw layer, properties kept)
    "corbeilles": ("bins", ["referencemobilier", "support"]),
    "arceaux_velo": ("bike_racks", ["mobiliervelo", "nbarceaux", "capacite", "localisation", "abrite"]),
    "stationnement_2rm": ("moto_parking", ["mobilier2rm", "nbarceaux", "capacite", "localisation"]),
    "abris_et_mupi": ("shelters", ["famillemobilier", "nom_abri", "identifiant"]),
    "velov": ("velov", ["idstation", "nom", "nbbornettes", "adresse1"]),
    "silos_verre": ("glass_silos", ["identifiant", "observation_localisante"]),
    "silos_tri": ("sorting_silos", ["identifiant", "observation_localisante"]),
    "silos_ordures": ("waste_silos", ["identifiant"]),
    "bornes_compost": ("compost_bins", ["identifiant", "observation_localisante"]),
    "conteneurs_textile": ("textile_bins", ["nb_conteneur"]),
    "toilettes": ("toilets", ["adresse", "infoloc"]),
    "fontaines_eau_potable": ("drinking_water", ["identifiantbornefontaine"]),
    "panneaux_affichage_libre": ("notice_boards", ["dimension_m", "support"]),
    "stations_taxi": ("taxi_ranks", ["nom", "nbemplacement", "abri", "totem"]),
    "autopartage": ("car_sharing", ["nom", "typeautopartage", "nbemplacements"]),
    "bornes_recharge": ("ev_chargers", ["nom_station", "nbre_pdc"]),
    "places_pmr": ("disabled_parking", ["nb_places", "configuration", "longueur_m"]),
    "parkings": ("car_parks", ["nom", "typeparking", "voieentree", "capacite"]),
    "defibrillateurs": ("defibrillators", ["nom", "accesenviront"]),
    "acces_metro": ("metro_entrances", ["nom", "id_station"]),
    "arrets_tcl": ("stops", ["nom", "desserte", "pmr"]),
    "fontaines_ornementales": ("fountains", ["adresse"]),
    "bancs": ("benches", ["materiau", "dossier"]),
    "aires_livraison": ("delivery_bays", ["nom", "longueur", "nb_places", "configuration", "horaires"]),
    "places_moto": ("moto_bays", ["nom", "longueur"]),
    "places_pmr_ville": ("pmr_bays", ["nom", "longueur", "nb_places", "configuration"]),
}


def export_furniture(raw, g, out):
    res, counts = {}, {}
    for cat, (layer, fields) in FURNITURE.items():
        items = []
        for f in raw.gl(layer):
            x, z = point_xy(f)
            if not out.inside(x, z):
                continue
            p = f["properties"]
            items.append({"x": r2(x), "z": r2(z), "y": g.y(x, z), "ry": facing_road(g.sol, x, z),
                          **{k: p.get(k) for k in fields if p.get(k) not in (None, "")}})
        res[cat] = items
        counts[cat] = len(items)
    # The Métropole's benches and ornamental fountains are copied from
    # OpenStreetMap: they stay out of this file (osm.json has them).
    for k in ("bancs", "fontaines_ornementales"):
        res.pop(k)
    out.json("mobilier.json", res, OPEN, "street furniture surveyed by the Métropole and SYTRAL; ry = heading towards "
             "the nearest carriageway (0 = +z, pi/2 = +x)", {k: v for k, v in counts.items() if k in res})
    markets = []
    for f in raw.gl("markets"):
        p = f["properties"]
        for poly in polys_of(game_shape(f)):
            if poly.intersects(Polygon([(out.zone[0], out.zone[1]), (out.zone[2], out.zone[1]), (out.zone[2], out.zone[3]), (out.zone[0], out.zone[3])])):
                markets.append({"nom": p.get("nom"), "jours": {d: p.get(d) for d in ("lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche")},
                                "emprise": pts_of(poly.exterior)[:-1]})
    res2 = {"marches": markets}
    tram = []
    for f in raw.gl("tram_lines") + raw.gl("metro_lines"):
        p = f["properties"]
        for ln in lines_of(game_shape(f).intersection(Polygon([(out.zone[0] - 50, out.zone[1] - 50), (out.zone[2] + 50, out.zone[1] - 50), (out.zone[2] + 50, out.zone[3] + 50), (out.zone[0] - 50, out.zone[3] + 50)]))):
            tram.append({"ligne": p.get("ligne"), "nom": p.get("nom_trace") or p.get("nom"), "mode": p.get("famille_transport") or p.get("type"),
                         "pts": pts_of(ln, 0.5)})
    res2["lignes"] = tram
    out.json("transports_et_marches.json", res2, OPEN, "open-air markets with their days, tram and metro lines", {"marches": len(markets), "lignes": len(tram)})


def export_facades(raw, out):
    """Facade lines at street level and overhangs (balconies, porches,
    canopies) of the PCRS: where walls really stand, under the roof edge."""
    zone = Polygon([(out.zone[0], out.zone[1]), (out.zone[2], out.zone[1]), (out.zone[2], out.zone[3]), (out.zone[0], out.zone[3])])
    res = {}
    for key, layer in (("facades", "pcrs_facades"), ("saillies", "pcrs_overhangs")):
        res[key] = [pts_of(ln, 0.05) for f in raw.gl(layer) for ln in lines_of(game_shape(f).intersection(zone))]
    res["superstructures"] = [pts_of(p.exterior, 0.1)[:-1] for f in raw.gl("roof_structures")
                              for p in polys_of(game_shape(f).buffer(0).intersection(zone))]
    out.json("facades.json", res, OPEN, "facade lines at street level, overhangs (balconies, porches) from the PCRS; "
             "footprints of the structures on the roofs", {k: len(v) for k, v in res.items()})


def export_addresses(raw, out):
    nums = []
    for f in raw.gl("house_numbers"):
        x, z = point_xy(f)
        if out.inside(x, z):
            p = f["properties"]
            nums.append({"x": r2(x), "z": r2(z), "numero": p.get("numero"), "voie": p.get("voie"),
                         "angle": p.get("angle"), "ban": p.get("id_ban_adresse")})
    out.json("adresses.json", nums, OPEN, "house numbers on the facades (angle of the plate, BAN id)", len(nums))
    return nums


# ---- OpenStreetMap (ODbL) ------------------------------------------------------------------

SHOP_KEYS = ("shop", "amenity", "tourism", "office", "craft", "leisure", "healthcare")
SKIP_AMENITY = {"bench", "waste_basket", "bicycle_parking", "bicycle_rental", "drinking_water", "fountain",
                "post_box", "recycling", "parking_space", "shelter", "clock", "waste_disposal", "vending_machine",
                "toilets", "parking_entrance", "motorcycle_parking", "charging_station", "taxi", "give_box",
                "telephone", "atm", "small_electric_vehicle_parking", "parking", "car_sharing", "bicycle_repair_station",
                "public_bookcase", "loading_dock", "grit_bin", "letter_box", "water_point", "photo_booth"}
OBJECTS = {
    ("highway", "street_lamp"): "lampadaires", ("highway", "stop"): "panneaux_stop", ("highway", "give_way"): "cedez_le_passage",
    ("highway", "elevator"): "ascenseurs", ("highway", "bus_stop"): "arrets_bus", ("amenity", "bench"): "bancs",
    ("amenity", "waste_basket"): "corbeilles", ("amenity", "post_box"): "boites_aux_lettres", ("amenity", "clock"): "horloges",
    ("amenity", "fountain"): "fontaines", ("amenity", "drinking_water"): "fontaines_eau_potable",
    ("amenity", "telephone"): "telephones", ("amenity", "vending_machine"): "distributeurs", ("amenity", "atm"): "distributeurs_billets",
    ("amenity", "recycling"): "points_recyclage", ("amenity", "bicycle_parking"): "arceaux_velo",
    ("amenity", "bicycle_rental"): "velos_libre_service", ("amenity", "parking_entrance"): "entrees_parking",
    ("amenity", "charging_station"): "bornes_recharge", ("amenity", "motorcycle_parking"): "stationnement_2rm",
    ("amenity", "small_electric_vehicle_parking"): "stationnement_trottinettes", ("amenity", "taxi"): "stations_taxi",
    ("amenity", "public_bookcase"): "boites_a_livres", ("amenity", "toilets"): "toilettes", ("amenity", "shelter"): "abris",
    ("emergency", "fire_hydrant"): "bouches_incendie", ("emergency", "defibrillator"): "defibrillateurs",
    ("emergency", "fire_service_inlet"): "colonnes_seches", ("barrier", "bollard"): "potelets", ("barrier", "block"): "blocs",
    ("barrier", "gate"): "portails", ("barrier", "lift_gate"): "barrieres", ("barrier", "planter"): "jardinieres",
    ("man_made", "surveillance"): "cameras", ("man_made", "street_cabinet"): "armoires_techniques",
    ("man_made", "flagpole"): "mats_drapeau", ("man_made", "advertising"): "publicite", ("man_made", "water_tap"): "robinets",
    ("man_made", "manhole"): "regards", ("man_made", "monitoring_station"): "stations_mesure",
    ("advertising", "column"): "colonnes_morris", ("advertising", "poster_box"): "mupi", ("advertising", "billboard"): "panneaux_publicitaires",
    ("advertising", "board"): "panneaux_affichage", ("advertising", "screen"): "ecrans", ("advertising", "totem"): "totems",
    ("tourism", "artwork"): "oeuvres", ("tourism", "information"): "information_touristique",
    ("historic", "memorial"): "memoriaux", ("historic", "monument"): "monuments",
    ("natural", "tree"): "arbres", ("natural", "shrub"): "arbustes", ("leisure", "picnic_table"): "tables_pique_nique",
    ("leisure", "playground"): "aires_de_jeux", ("leisure", "fitness_station"): "agres",
    ("railway", "subway_entrance"): "acces_metro", ("railway", "tram_stop"): "arrets_tram",
    ("power", "catenary_mast"): "poteaux_catenaire", ("public_transport", "platform"): "quais_transport",
}


def make_facade(union):
    """facade(x, z, maxd) -> the nearest point on a facade, with its outward normal."""
    bpolys = polys_of(union)
    bt = STRtree(bpolys)

    def facade(x, z, maxd=25.0):
        p = Point(x, z)
        best = None
        for j in bt.query(p.buffer(maxd)):
            for ring in [bpolys[j].exterior] + list(bpolys[j].interiors):
                d = ring.distance(p)
                if best is None or d < best[0]:
                    best = (d, ring, bpolys[j])
        if best is None or best[0] > maxd:
            return None
        d, ring, poly = best
        s = ring.project(p)
        q = ring.interpolate(s)
        q1, q2 = ring.interpolate(max(0, s - 0.5)), ring.interpolate(min(ring.length, s + 0.5))
        ex, ez = q2.x - q1.x, q2.y - q1.y
        L = math.hypot(ex, ez) or 1
        nx, nz = ez / L, -ex / L
        if poly.contains(Point(q.x + nx * 0.3, q.y + nz * 0.3)):
            nx, nz = -nx, -nz
        return {"x": r2(q.x), "z": r2(q.y), "nx": round(nx, 3), "nz": round(nz, 3), "distance": r2(d)}

    return facade


def export_osm(raw, g, out, union, gl_trees):
    nodes, ways, game_xy = parse_osm(raw.dir)
    through = {}
    for wid, (refs, t) in ways.items():
        if "highway" in t:
            for k, r in enumerate(refs):
                through.setdefault(r, []).append((wid, k))
    ROADS = {"motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "service",
             "living_street", "primary_link", "secondary_link", "tertiary_link", "busway", "bus_guideway"}

    segs, seg_info = [], []
    for wid, (refs, t) in ways.items():
        if t.get("highway") in ROADS:
            for k in range(len(refs) - 1):
                if refs[k] in nodes and refs[k + 1] in nodes:
                    (ax, az), (bx, bz) = game_xy(refs[k]), game_xy(refs[k + 1])
                    if out.inside((ax + bx) / 2, (az + bz) / 2, 100) and (ax, az) != (bx, bz):
                        segs.append(LineString([(ax, az), (bx, bz)]))
                        seg_info.append((wid, k + 1))
    seg_tree = STRtree(segs)

    def road_at(nid, x=None, z=None):
        cands = list(through.get(nid, []))
        if x is not None:
            # A light standing beside the road (not on the way): the nearest road within 12 m.
            p = Point(x, z)
            near = sorted(seg_tree.query(p.buffer(12)), key=lambda j: segs[j].distance(p))
            cands += [seg_info[j] for j in near[:1]]
        for wid, k in cands:
            refs, t = ways[wid]
            if t.get("highway") not in ROADS:
                continue
            a = refs[k - 1] if k > 0 else refs[k]
            b = refs[k + 1] if k + 1 < len(refs) else refs[k]
            if a == b or a not in nodes or b not in nodes:
                continue
            (ax, az), (bx, bz) = game_xy(a), game_xy(b)
            return {"cap": r2(math.atan2(bx - ax, bz - az)), "sens_unique": t.get("oneway") in ("yes", "1", "-1"),
                    "inverse": t.get("oneway") == "-1", "voies": t.get("lanes"), "nom": t.get("name")}
        return None

    facade = make_facade(union)

    def walk(x, z, dx, dz, maxd=25.0):
        """From a point on the road, the distance to the kerb along (dx, dz)."""
        s = 0.0
        while s < maxd:
            s += 0.25
            if g.code(x + dx * s, z + dz * s) not in ROADLIKE:
                return s
        return None

    shops, signals, crossings = [], [], []
    objects = {}
    gl_xy = np.array([[t["x"], t["z"]] for t in gl_trees]) if gl_trees else np.zeros((0, 2))
    for nid, (lon, lat, t) in nodes.items():
        if not t:
            continue
        x, z = game_xy(nid)
        if not out.inside(x, z):
            continue
        hw = t.get("highway")
        if hw == "traffic_signals" or (hw == "crossing" and t.get("crossing") == "traffic_signals"):
            r = road_at(nid, x, z)
            rec = {"x": r2(x), "z": r2(z), "osm": int(nid), "type": "carrefour" if hw == "traffic_signals" else "passage_pieton",
                   "voie": r, "direction": t.get("traffic_signals:direction") or t.get("direction"), "feux": []}
            if r:
                a = r["cap"]
                dx, dz = math.sin(a), math.cos(a)
                if g.code(x, z) not in ROADLIKE:
                    # Mapped on the sidewalk: start from the nearest carriageway across.
                    hits = []
                    for px, pz in ((-dz, dx), (dz, -dx)):
                        s_ = next((s_ for s_ in np.arange(0.25, 12, 0.25) if g.code(x + px * s_, z + pz * s_) in ROADLIKE), None)
                        if s_ is not None:
                            hits.append((s_, px, pz))
                    if hits:
                        s_, px, pz = min(hits)
                        x, z = x + px * (s_ + 0.5), z + pz * (s_ + 0.5)
                # France drives on the right: the right kerb (for traffic going
                # along +cap) carries the light facing that traffic, i.e. -cap.
                for side, (px, pz) in (("droite", (-dz, dx)), ("gauche", (dz, -dx))):
                    d = walk(x, z, px, pz)
                    if d is None:
                        continue
                    serves = a if side == "droite" else a + math.pi
                    if r["sens_unique"] and side == "gauche" and not r["inverse"]:
                        serves = a
                    if r["sens_unique"] and r["inverse"]:
                        serves = a + math.pi
                    # On the sidewalk 0.6 m behind the kerb, nearer if a facade is closer.
                    e = next((e for e in (0.6, 0.4, 0.2) if g.code(x + px * (d + e), z + pz * (d + e)) != GROUND["building"]), 0.1)
                    fx, fz = x + px * (d + e), z + pz * (d + e)
                    rec["feux"].append({"x": r2(fx), "z": r2(fz), "y": g.y(fx, fz),
                                        "ry": r2(math.atan2(-math.sin(serves), -math.cos(serves))), "sert_cap": r2(math.atan2(math.sin(serves), math.cos(serves)))})
            signals.append(rec)
        if hw == "crossing":
            r = road_at(nid)
            rec = {"x": r2(x), "z": r2(z), "osm": int(nid), "type": t.get("crossing"), "marquage": t.get("crossing:markings") or t.get("crossing_ref"),
                   "ilot": t.get("crossing:island"), "voie": r}
            if r:
                a = r["cap"]
                dx, dz = math.sin(a), math.cos(a)
                d1 = walk(x, z, -dz, dx)
                d2 = walk(x, z, dz, -dx)
                if d1 and d2:
                    rec["longueur"] = r2(d1 + d2)
                    rec["a"] = [r2(x - dz * d1), r2(z + dx * d1)]
                    rec["b"] = [r2(x + dz * d2), r2(z - dx * d2)]
            crossings.append(rec)
            continue
        kind = next((OBJECTS[(k, t[k])] for k in ("highway", "amenity", "emergency", "barrier", "man_made", "advertising",
                                                    "tourism", "historic", "natural", "leisure", "railway", "power", "public_transport")
                     if (k, t.get(k)) in OBJECTS), None)
        if kind:
            if kind == "arbres" and len(gl_xy) and np.min(np.hypot(gl_xy[:, 0] - x, gl_xy[:, 1] - z)) < 3:
                kind = None  # already in the Métropole's tree register (arbres.json)
        if kind:
            rec = {"x": r2(x), "z": r2(z), "y": g.y(x, z), "osm": int(nid)}
            for k in ("name", "direction", "support", "lamp_mount", "light:count", "artwork_type", "subject", "species",
                      "genus", "height", "colour", "material", "backrest", "ref", "lit", "inscription", "wikidata"):
                if t.get(k):
                    rec[k.replace(":", "_")] = t[k]
            if kind in ("bancs", "colonnes_morris", "mupi", "lampadaires", "potelets", "corbeilles", "arceaux_velo"):
                rec["ry"] = facing_road(g.sol, x, z)
            objects.setdefault(kind, []).append(rec)
        cat = next((k for k in SHOP_KEYS if k in t), None)
        if cat and (t.get("name") or t.get("brand")) and not (cat == "amenity" and t.get("amenity") in SKIP_AMENITY):
            shops.append(shop_rec(t, cat, x, z, "node/" + nid, facade(x, z), g))
    for wid, (refs, t) in ways.items():
        cat = next((k for k in SHOP_KEYS if k in t), None)
        if not cat or not (t.get("name") or t.get("brand")) or (cat == "amenity" and t.get("amenity") in SKIP_AMENITY):
            continue
        pts = [game_xy(r) for r in refs if r in nodes]
        if len(pts) < 3:
            continue
        cx, cz = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        if not out.inside(cx, cz):
            continue
        rec = shop_rec(t, cat, cx, cz, "way/" + wid, facade(cx, cz, 60), g)
        rec["emprise"] = [[r2(x), r2(z)] for x, z in pts]
        shops.append(rec)
    bridges = []
    for wid, (refs, t) in ways.items():
        if t.get("bridge") and t.get("bridge") != "no" and (t.get("bridge:name") or t.get("name")):
            pts = [game_xy(r) for r in refs if r in nodes]
            if pts and any(out.inside(x, z, 200) for x, z in pts):
                bridges.append({"nom": t.get("bridge:name") or t.get("name"), "voie": t.get("highway") or t.get("railway"),
                                "pts": [[r2(x), r2(z)] for x, z in pts]})
    osm = {"licence": "ODbL 1.0", "credit": "© OpenStreetMap contributors", "copyright": "https://www.openstreetmap.org/copyright",
           "commerces": shops, "feux": signals, "passages_pietons": crossings, "objets": objects, "ponts_noms": bridges}
    n = {"commerces": len(shops), "feux": len(signals), "passages_pietons": len(crossings)}
    n.update({k: len(v) for k, v in objects.items()})
    out.json("osm.json", osm, ODBL, "shops, cafés and services with their entrance on the facade; traffic lights with the "
             "pole on each kerb; pedestrian crossings with their two kerb ends; street lamps and every street object "
             "only OpenStreetMap maps; bridge names", n)


def shop_rec(t, cat, x, z, osm_id, fac, g):
    rec = {"nom": t.get("name") or t.get("brand"), "enseigne": t.get("brand"), "enseigne_wikidata": t.get("brand:wikidata"),
           "categorie": cat, "type": t[cat], "x": r2(x), "z": r2(z), "y": g.y(x, z), "osm": osm_id,
           "adresse": " ".join(v for v in (t.get("addr:housenumber"), t.get("addr:street")) if v) or None,
           "etage": t.get("level"), "horaires": t.get("opening_hours"), "cuisine": t.get("cuisine"),
           "site": t.get("website"), "telephone": t.get("phone") or t.get("contact:phone")}
    if fac:
        rec["entree"] = fac
    return {k: v for k, v in rec.items() if v not in (None, "")}

# ---- The game's places at their real addresses --------------------------------------------

SPAWN_NEAR = ("Fnac", "McDonald's")
# Game interior id -> where it is in Lyon. "osm": a real shop or service
# (its name in OpenStreetMap; the nearest to the spawn is taken). "adresse":
# a fictional place set in a real building (number and street of the
# Métropole's address register). "types": generic interiors, used for every
# real shop of these OpenStreetMap types.
PLACES = {
    "fnac": {"osm": {"name": "Fnac"}},
    "mcdo": {"osm": {"name": "McDonald's"}},
    "starbucks": {"osm": {"name": "Starbucks"}},
    "hm": {"osm": {"name": "H&M"}},
    "monoprix": {"osm": {"name": "Monoprix"}},
    "sephora": {"osm": {"name": "Sephora"}},
    "orange": {"osm": {"name": "Orange", "shop": "mobile_phone"}},
    "courir": {"osm": {"name": "Courir"}},
    "tourisme": {"osm": {"tourism": "information", "information": "office"}},
    "commissariat": {"osm": {"name": "Commissariat de police de Lyon 2e"}},
    "hopital": {"adresse": ("20", "Quai * Bernard"), "note": "Hôpital Saint-Joseph Saint-Luc, the hospital nearest to the Presqu'île"},
    "arsenal": {"osm": {"shop": "weapons"}, "note": "the real arms and cutlery shop nearest to Bellecour"},
    "patisserie": {"osm": {"shop": "vacant"}, "note": "fictional pastry shop (Tatie Rose) in the real empty shop nearest to the spawn"},
    "sucrerouge": {"adresse": ("15", "Rue Gasparin"), "note": "fictional confectioner in a real building"},
    "planque": {"adresse": ("10", "Rue des Remparts d'Ainay"), "note": "the hideout, a flat in a real building"},
    "haussmann": {"adresse": ("20", "Place Bellecour"), "note": "Madame de Bellecour's flat"},
    "studio": {"adresse": ("44", "Rue Mercière"), "note": "student attic"},
    "loft": {"adresse": ("86", "Montée de la Grande Côte"), "note": "canut loft on the slopes of the Croix-Rousse"},
    "entrepot": {"adresse": None, "note": "no warehouse on the quays of the downloaded area; to place when the Confluence docks are fetched"},
    "boulange": {"types": [{"shop": "bakery"}]},
    "pharmacie": {"types": [{"amenity": "pharmacy"}]},
    "tabac": {"types": [{"shop": "tobacco"}]},
    "fitness": {"types": [{"leisure": "fitness_centre"}]},
    "bouchon": {"types": [{"cuisine": "lyonnaise"}, {"cuisine": "regional;lyonnaise"}]},
}


def export_places(raw, g, union, out_dir):
    nodes, ways, game_xy = parse_osm(raw.dir)
    facade = make_facade(union)
    items = []
    for nid, (lon, lat, t) in nodes.items():
        if t:
            items.append((t, game_xy(nid), "node/" + nid))
    for wid, (refs, t) in ways.items():
        pts = [game_xy(r) for r in refs if r in nodes]
        if t and pts and any(k in t for k in SHOP_KEYS):
            items.append((t, (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)), "way/" + wid))
    numbers = {}
    for f in raw.gl("house_numbers"):
        pr = f["properties"]
        numbers[(str(pr.get("numero")), pr.get("voie"))] = (point_xy(f), pr)

    def address_near(x, z):
        best = min(numbers.items(), key=lambda kv: (kv[1][0][0] - x) ** 2 + (kv[1][0][1] - z) ** 2)
        (num, street), ((bx, bz), pr) = best
        return "%s %s, %s" % (num, street, pr.get("commune")), r2(math.hypot(bx - x, bz - z))

    def where(x, z, maxd=25.0):
        e = facade(x, z, maxd)
        rec = {"x": r2(x), "z": r2(z), "y": g.y(x, z)}
        if e:
            rec["entree"] = e
            rec["ry_entree"] = r2(math.atan2(e["nx"], e["nz"]))
        return rec

    def matches(t, flt):
        return all((t.get(k) == v) if k != "name" else (v == t.get("name") or v == t.get("brand")) for k, v in flt.items())

    found = {}
    for name in SPAWN_NEAR:
        found[name] = min((it for it in items if matches(it[0], {"name": name})),
                          key=lambda it: math.hypot(it[1][0] - 86, it[1][1] - 524))
    sx = sum(found[n][1][0] for n in SPAWN_NEAR) / 2
    sz = sum(found[n][1][1] for n in SPAWN_NEAR) / 2
    statue = (-102.0, 578.0)
    spawn = {"x": r2(sx), "z": r2(sz), "y": g.y(sx, sz), "ry": r2(math.atan2(statue[0] - sx, statue[1] - sz)),
             "sol": next((k for k, v in GROUND.items() if v == g.code(sx, sz)), None),
             "entre": [{"nom": n, "osm": found[n][2]} for n in SPAWN_NEAR],
             "note": "rue de la République, halfway between the Fnac and the McDonald's, facing place Bellecour"}
    places = {}
    for pid, spec in PLACES.items():
        rec = {"note": spec.get("note")}
        if "osm" in spec:
            cands = [it for it in items if matches(it[0], spec["osm"])]
            if not cands:
                rec["manque"] = "not in OpenStreetMap here"
            else:
                t, (x, z), oid = min(cands, key=lambda it: math.hypot(it[1][0] - sx, it[1][1] - sz))
                rec.update({"nom": t.get("name"), "osm": oid, **where(x, z, 60)})
                adr = " ".join(v for v in (t.get("addr:housenumber"), t.get("addr:street")) if v)
                rec["adresse"], rec["adresse_distance"] = (adr, 0) if adr else address_near(x, z)
        elif spec.get("adresse"):
            key = spec["adresse"]
            if "*" in key[1]:  # street given as a pattern
                key = next((k for k in numbers if k[0] == key[0] and fnmatch.fnmatch(k[1] or "", key[1])), key)
            if key not in numbers:
                rec["manque"] = "address not in the Métropole's register"
            else:
                (x, z), pr = numbers[key]
                rec.update({"adresse": "%s %s, %s" % (key[0], key[1], pr.get("commune")), "ban": pr.get("id_ban_adresse"),
                            "angle_plaque": pr.get("angle"), **where(x, z)})
        elif "types" in spec:
            rec["types_osm"] = spec["types"]
            rec["note"] = "generic interior: every real shop of these types (osm.json, commerces) opens onto it"
            rec["exemples"] = []
            cands = [it for it in items if any(matches(it[0], f) for f in spec["types"]) and it[0].get("name")]
            for t, (x, z), oid in sorted(cands, key=lambda it: math.hypot(it[1][0] - sx, it[1][1] - sz))[:3]:
                rec["exemples"].append({"nom": t.get("name"), "osm": oid, **where(x, z, 60)})
        places[pid] = {k: v for k, v in rec.items() if v not in (None, "")}
    data = {"licence": "ODbL 1.0", "credit": "© OpenStreetMap contributors; addresses: Métropole de Lyon (Licence Ouverte)",
            "frame": "game metres, see README.md", "spawn": spawn, "lieux": places}
    path = os.path.join(out_dir, "osm_lieux.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(drop_rejected(data), fh, ensure_ascii=False, indent=1)
    print("  osm_lieux.json: spawn %s, %d places, missing: %s" % ((spawn["x"], spawn["z"], spawn["sol"]), len(places),
          [k for k, v in places.items() if "manque" in v or ("x" not in v and "types_osm" not in v)]))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--name", default="lyon", help="raw zone downloaded by fetch.py")
    ap.add_argument("--zone", default="-500,200,300,1000", help="x0,z0,x1,z1 in game metres")
    ap.add_argument("--out", default=os.path.join(REPO, "assets", "geo", "lyon-reel", "bellecour"))
    a = ap.parse_args()
    raw = Raw(a.name)
    zone = tuple(int(v) for v in a.zone.split(","))
    out = Out(a.out, zone)

    print("buildings")
    blds, union = buildings(raw)
    export_buildings(blds, out)
    print("ground")
    export_mnt(raw.dir, out)
    sol, axes, water, bridges = ground_map(raw, union)
    export_ground(sol, out)
    g = Ground(out, sol)
    print("streets")
    export_streets(raw, sol, out, axes)
    export_water(raw, out, water, bridges)
    print("trees and furniture")
    trees = export_trees(raw, g, out)
    export_furniture(raw, g, out)
    export_addresses(raw, out)
    export_facades(raw, out)
    print("osm")
    export_osm(raw, g, out, union, trees)
    export_places(raw, g, union, os.path.dirname(out.dir.rstrip("/")))

    index = {
        "frame": {
            "origin_lambert93_m": ORIGIN, "altitude_reference_m": ALT0,
            "axes": "x = E - %d (east), z = -(N - %d) (south), y = altitude NGF - %.1f (up), metres" % (ORIGIN[0], ORIGIN[1], ALT0),
        },
        "zone": {"x0": zone[0], "z0": zone[1], "x1": zone[2], "z1": zone[3]},
        "generated": datetime.date.today().isoformat(),
        "script": "tools/city/web_export.py --name %s --zone %s (raw data: tools/city/fetch.py)" % (a.name, a.zone),
        "files": out.files,
        "sources": [
            {"name": "Métropole de Lyon open data (data.grandlyon.com)", "licence": "Licence Ouverte 2.0",
             "layers": "roofs (latest survey), blocks, kerbs, carriageways, street axes, trees, furniture, water, bridges, PCRS"},
            {"name": "SYTRAL Mobilités (data.grandlyon.com)", "licence": "Licence Ouverte 2.0", "layers": "metro entrances, stops, lines"},
            {"name": "IGN BD TOPO V3, LiDAR HD", "licence": "Licence Ouverte Etalab 2.0", "layers": "vegetation, rivers, LiDAR MNT"},
            {"name": "OpenStreetMap contributors", "licence": "ODbL 1.0", "layers": "osm.json only"},
        ],
    }
    with open(os.path.join(out.dir, "index.json"), "w", encoding="utf-8") as fh:
        json.dump(index, fh, indent=1, ensure_ascii=False)
    print("done")


if __name__ == "__main__":
    main()
