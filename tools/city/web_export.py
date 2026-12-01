#!/usr/bin/env python3
"""Export the real city to the game, from the raw data of fetch.py.

The game needs the street space of Lyon as it is: where the carriageway, the
sidewalks, the pedestrian streets, the squares, the lawns, the rivers and the
bridges lie; the buildings with their real roofs; and everything that stands
in the street, at its surveyed position. This script reads the raw downloads
of a zone (assets/geo/raw/<name>/, see fetch.py) and writes one folder per
game zone (default assets/geo/lyon-reel/bellecour/), described in
assets/geo/lyon-reel/README.md:

  batiments.json   collision prisms, one per 2018 roof facet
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
import datetime
import glob
import json
import math
import os
import sys
import xml.etree.ElementTree as ET

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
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


def game_shape(feat):
    g = feat["geometry"]
    return shape({"type": g["type"], "coordinates": to_game_coords(g["coordinates"])})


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
    for f in raw.gl("carriageways"):
        p = f["properties"]
        w = p.get("largeurchaussee") or 0
        if w <= 0:
            continue
        for ln in lines_of(game_shape(f)):
            cv.line(cd, ln, 2)
            cv.line(ad, ln, w + 3.5)
    centre = np.array(cim, bool) & street0
    allowed = np.array(aim, bool)
    regions, n = ndimage.label(street0 & ~kerb)
    road_regions = np.unique(regions[centre & (regions > 0)])
    road = np.isin(regions, road_regions[road_regions > 0]) & allowed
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


# ---- Buildings: roof facets 2018 + walls -------------------------------------

def buildings(raw):
    facets = []
    for f in raw.gl("roofs_2018"):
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
            json.dump(obj, fh, ensure_ascii=False, separators=(",", ":"))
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
    out.json("batiments.json", prisms, OPEN, "collision prisms: one per 2018 roof facet, y0 ground, y1 eaves, yMax ridge", len(prisms))
    out.json("toits.json", items, OPEN, "3D roof facets 2018 with their walls", len(items))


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
             "layers": "roofs 2018, blocks, kerbs, carriageways, street axes, trees, furniture, water, bridges, PCRS"},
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
