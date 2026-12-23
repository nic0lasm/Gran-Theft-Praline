"""Make the set of place Bellecour: meshes, textures and placements for place_square_set.py.

  python3 build.py <export.json> <out folder> [--terrain terrain.glb] [--placed props_placement.csv route_placement.csv ...]
                   [--circuit L_City_X.circuit.csv] [--lanes L_City_X.lanes.csv] [--floor -93]

export.json comes from export.mjs. Written: one .glb per group of objects, T_Square_*.png and
square.manifest.json. The colours that have no picture go to one small palette (a cell each, a
row of 256 texels for the shades of a bronze), so that the whole square is drawn with a handful
of materials. Frames: glTF metres, y up, x east, z south, the city's origin; Unreal X = x, Y = z.
"""

import argparse
import base64
import csv
import io
import json
import math
import os
import struct
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

FAMILY = {"W14-63": "tree", "W14-64": "tree", "W1-17": "tree", "W1-01": "bench", "W1-04": "lamp", "W1-07": "bin", "W1-08": "bin",
          "W1-12": "rack", "W1-13": "rack", "W1-21": "shelter", "W1-31": "bin", "W1-18": "fountain", "W1-27": "hydrant"}
PALETTE = 256                 # texels a side
CELL = 8                      # a flat colour
RAMP = 4                      # height of a row of shades
SIGNS = 2048
GAP_M = 5.0                   # objects closer than this go together
LONE_M = 60.0                 # and what is left alone joins its neighbour within this
FEET_SHARE = 25               # a group stands on the low quarter of the ground under it
SINK_M = 0.03                 # the ground is not flat to the centimetre
SAME_M = 1.5                  # an object of the map this close is the same one
WALLED = ("louis-xiv", "pavillon-est", "grande-roue", "groupe-02")   # nothing of the street stands inside
PLACES = {"louis-xiv": (-88.0, 575.2), "saint-exupery": (-264.0, 624.1), "pavillon-est": (-24.1, 661.9),
          "grande-roue": (20.7, 592.4)}


def linear_to_srgb(c):
    c = np.clip(np.asarray(c, float), 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


class Palette:
    """Flat colours and rows of shades: colour in one picture, roughness, metal and night glow in the other."""

    def __init__(self):
        self.colour = np.zeros((PALETTE, PALETTE, 3), np.uint8)
        self.props = np.zeros((PALETTE, PALETTE, 3), np.uint8)
        self.cells, self.next, self.row = {}, 0, PALETTE

    def _paint(self, y, x, h, w, rgb, rough, metal, glow):
        self.colour[y:y + h, x:x + w] = np.round(255 * linear_to_srgb(rgb))
        self.props[y:y + h, x:x + w] = np.round(255 * np.array([rough, metal, glow]))

    def flat(self, rgb, rough, metal, glow):
        key = tuple(np.round(rgb, 3)) + (round(rough, 2), round(metal, 2), glow)
        if key not in self.cells:
            n = PALETTE // CELL
            y, x = self.next // n * CELL, self.next % n * CELL
            self.next += 1
            if y + CELL > self.row:
                raise RuntimeError("palette full")
            self._paint(y, x, CELL, CELL, rgb, rough, metal, glow)
            self.cells[key] = ((x + CELL / 2) / PALETTE, (y + CELL / 2) / PALETTE)
        return self.cells[key]

    def shades(self, colours, rough, metal):
        """uv of many vertex colours that are shades of one matter, dark to light along a row."""
        lum = colours @ (0.2126, 0.7152, 0.0722)
        order = np.argsort(lum)
        lo, hi = lum[order[len(lum) // 200]], lum[order[-1 - len(lum) // 200]]
        t = np.clip((lum - lo) / max(hi - lo, 1e-6), 0, 1)
        self.row -= RAMP
        last = colours[order[0]]
        for k in range(PALETTE):
            near = np.abs(t - k / (PALETTE - 1)) < 0.75 / (PALETTE - 1)
            last = colours[near].mean(0) if near.any() else last
            self._paint(self.row, k, RAMP, 1, last, rough, metal, 0.0)
        return np.column_stack([(0.5 + t * (PALETTE - 1)) / PALETTE, np.full(len(t), (self.row + RAMP / 2) / PALETTE)])


def picture(url):
    return Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1])))


def pack(pictures):
    """Shelves of the signs in a square atlas: {index: (x, y, w, h)}, all made smaller until they fit."""
    for shrink in (1.0, 0.75, 0.5, 0.375, 0.25):
        spots, x, y, shelf = {}, 0, 0, 0
        for k, im in sorted(pictures.items(), key=lambda p: -p[1].height):
            w, h = max(8, int(im.width * shrink)), max(8, int(im.height * shrink))
            if x + w + 4 > SIGNS:
                x, y, shelf = 0, y + shelf, 0
            spots[k] = (x + 2, y + 2, w, h)
            x, shelf = x + w + 4, max(shelf, h + 4)
        if y + shelf <= SIGNS:
            return spots
    raise RuntimeError("signs do not fit")


def groups(centres):
    """Label of each triangle: what stands within GAP_M goes together, lone pieces join a neighbour."""
    from scipy import ndimage
    from scipy.spatial import cKDTree
    low = centres.min(0) - 10.0
    cell = np.floor((centres - low) / 1.0).astype(int)
    seen = np.zeros(cell.max(0) + 12, bool)
    seen[cell[:, 0], cell[:, 1]] = True
    r = int(round(GAP_M / 2))
    label, n = ndimage.label(ndimage.binary_dilation(seen, np.ones((2 * r + 1, 2 * r + 1), bool)))
    of = label[cell[:, 0], cell[:, 1]]
    mids = np.array([centres[of == k + 1].mean(0) for k in range(n)])
    size = np.bincount(of, minlength=n + 1)[1:]
    name = {}
    for k in range(n):
        d = {p: math.hypot(*(mids[k] - xy)) for p, xy in PLACES.items()}
        p = min(d, key=d.get)
        name[k] = p if d[p] < 20.0 else None
    big = [k for k in range(n) if name[k] is None and size[k] >= 400]
    for i, k in enumerate(sorted(big, key=lambda k: tuple(mids[k]))):
        name[k] = "groupe-%02d" % (i + 1)
    tree = cKDTree(mids[[k for k in range(n) if name[k]]])
    named = [k for k in range(n) if name[k]]
    for k in range(n):
        if name[k] is None:
            d, j = tree.query(mids[k])
            name[k] = name[named[j]] if d < LONE_M else "groupe-00"
    return np.array([name[k - 1] for k in of], object)


def write_glb(path, name, slots):
    blob, views, accs, prims, mats = b"", [], [], [], []

    def put(a, kind, target, bounds=False):
        nonlocal blob
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, target=target))
        acc = dict(bufferView=len(views) - 1, componentType=5125 if a.dtype == np.uint32 else 5126, count=len(a), type=kind)
        if bounds:
            acc.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        accs.append(acc)
        blob += a.tobytes()
        return len(accs) - 1

    for slot, (p, n, t) in slots.items():
        # welded: Nanite and the ray tracing copy want shared corners
        key = np.round(np.hstack([p * 1e4, n * 200, t * 8192])).astype(np.int64)
        _, first, inverse = np.unique(key, axis=0, return_index=True, return_inverse=True)
        ref = dict(POSITION=put(p[first].astype(np.float32), "VEC3", 34962, True), NORMAL=put(n[first].astype(np.float32), "VEC3", 34962),
                   TEXCOORD_0=put(t[first].astype(np.float32), "VEC2", 34962))
        index = put(inverse.reshape(-1).astype(np.uint32), "SCALAR", 34963)
        mats.append(dict(name="Square_" + slot, pbrMetallicRoughness=dict(metallicFactor=0.0, roughnessFactor=0.8)))
        prims.append(dict(attributes=ref, indices=index, material=len(mats) - 1))
    g = dict(asset=dict(version="2.0"), scene=0, scenes=[dict(nodes=[0])], nodes=[dict(name=name, mesh=0)],
             meshes=[dict(name=name, primitives=prims)], materials=mats, accessors=accs, bufferViews=views,
             buffers=[dict(byteLength=len(blob))])
    j = json.dumps(g, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(j) + len(blob)))
        f.write(struct.pack("<I4s", len(j), b"JSON") + j + struct.pack("<I4s", len(blob), b"BIN\0") + blob)


class Ground:
    """Height of the map's ground (terrain.glb, a grid with pits where the survey saw a stairwell): the
    median within 6 m, and `floor` past its edge, where the square is carried on flat."""

    def __init__(self, path, floor):
        self.floor, self.tree = floor, None
        if path:
            from scipy.spatial import cKDTree
            pts = np.vstack([p for p in glb_positions(path)])
            self.edge, self.step = pts[:, 2].max(), 2.0
            pts = pts[(pts[:, 2] > 440) & (np.abs(pts[:, 0] + 100) < 260)]
            self.tree, self.y = cKDTree(pts[:, [0, 2]]), pts[:, 1]

    def at(self, x, z, radius=6.0):
        if self.tree is None or z > self.edge - 0.5:
            return self.floor
        near = self.tree.query_ball_point((x, z), max(radius, 1.2 * self.step))
        return float(np.median(self.y[near])) if near else self.floor


def glb_positions(path):
    with open(path, "rb") as f:
        b = f.read()
    n = struct.unpack("<I", b[12:16])[0]
    g, d = json.loads(b[20:20 + n]), b[28 + n:]
    for node in g["nodes"]:
        for pr in g["meshes"][node["mesh"]]["primitives"] if "mesh" in node else []:
            a = g["accessors"][pr["attributes"]["POSITION"]]
            v = g["bufferViews"][a["bufferView"]]
            p = np.frombuffer(d, np.float32, a["count"] * 3, v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, 3)
            yield p + np.array(node.get("translation", [0, 0, 0]))


def corners(meshes, materials, palette, spots, repeated, atlas_size=SIGNS):
    """Every triangle corner of these meshes: positions, normals, uv and slot."""
    P, N, T, S = [], [], [], []
    for m in meshes:
        mat = materials[m["material"]]
        if mat["side"] == 1 or (mat["cut"] and mat["map"] >= 0):   # the inside of a hall behind dark glass; a net of wire
            continue
        p, n = np.array(m["P"], float).reshape(-1, 3), np.array(m["N"], float).reshape(-1, 3)
        # a face laid out on the left-hand side of a wall comes mirrored: its corners follow its normal again
        q, face = p.reshape(-1, 3, 3), n.reshape(-1, 3, 3).sum(1)
        wrong = (np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]) * face).sum(1) < 0
        order = np.arange(len(p)).reshape(-1, 3)
        order[wrong] = order[wrong][:, ::-1]
        order = order.reshape(-1)
        p, n = p[order], n[order]
        colour = np.array(mat["color"])
        glow = 1.0 if sum(mat["emissive"]) > 0 else 0.0
        uv = np.array(m["T"], float).reshape(-1, 2)[order] if m["T"] else None
        slot = "Palette"
        if mat["map"] in repeated and uv is not None:
            slot, t = repeated[mat["map"]], uv * (1, -1)
        elif mat["map"] in spots and uv is not None:
            x, y, w, h = spots[mat["map"]]
            u = np.clip(uv, 0.004, 0.996)
            slot, t = "Signs", np.column_stack([(x + u[:, 0] * w) / atlas_size, (y + (1 - u[:, 1]) * h) / atlas_size])
        elif m["C"]:
            c = np.array(m["C"], float).reshape(len(p), -1)[order, :3] * colour
            few = np.unique(np.round(c, 2), axis=0)
            if len(few) <= 40:
                t = np.array([palette.flat(v, mat["rough"], mat["metal"], glow) for v in np.round(c, 2)])
            else:
                t = palette.shades(c, mat["rough"], mat["metal"])
        else:
            if mat["opacity"] < 0.95:                              # glass: dark and glossy, nothing sorted behind it
                colour = colour * 0.35
            t = np.tile(palette.flat(colour, max(mat["rough"], 0.05), mat["metal"], glow), (len(p), 1))
        if mat["side"] == 2:
            back = np.arange(len(p)).reshape(-1, 3)[:, ::-1].reshape(-1)
            p, n, t = np.vstack([p, p[back]]), np.vstack([n, -n[back]]), np.vstack([t, t[back]])
        P.append(p); N.append(n); T.append(t); S += [slot] * (len(p) // 3)
    return np.vstack(P), np.vstack(N), np.vstack(T), np.array(S)


SOLID = 2.2                   # what is lower than this stands in the way, m
MASK = 0.25                   # size of its cells, m
ELBOW = {"W14-63": 0.6, "W14-64": 0.4, "W1-01": 0.5, "W1-12": 0.5}   # half width of what stands there already


def footprint(p):
    """Ground taken by these triangles (corners, m): {"low", "cells"}; closed walls count with their inside."""
    from scipy import ndimage
    q = p.reshape(-1, 3, 3)
    q = q[q[:, :, 1].min(1) < SOLID]
    low = q[:, :, [0, 2]].reshape(-1, 2).min(0) - 2.0
    cells = np.zeros(np.ceil((q[:, :, [0, 2]].reshape(-1, 2).max(0) + 2.0 - low) / MASK).astype(int) + 1, bool)
    for t in q[:, :, [0, 2]]:
        n = max(1, int(np.ptp(t, axis=0).max() / MASK * 1.5))
        i, j = np.meshgrid(np.arange(n + 1), np.arange(n + 1))
        i, j = i[i + j <= n] / n, j[i + j <= n] / n
        at = np.floor((t[0] + np.outer(i, t[1] - t[0]) + np.outer(j, t[2] - t[0]) - low) / MASK).astype(int)
        cells[at[:, 0], at[:, 1]] = True
    return dict(low=low, cells=cells, full=ndimage.binary_fill_holes(cells))


def taken(prints, x, z, r):
    """The group that stands within r of a point, or None."""
    n = int(math.ceil(r / MASK))
    for name, f in prints.items():
        i, j = np.floor((np.array((x, z)) - f["low"]) / MASK).astype(int)
        cells = f["full"] if name in WALLED else f["cells"]
        if -n <= i < cells.shape[0] + n and -n <= j < cells.shape[1] + n and \
                cells[max(0, i - n):i + n + 1, max(0, j - n):j + n + 1].any():
            return name
    return None


def lane_points(path):
    """[(x, z, half width)] every metre of the traffic lanes, m."""
    out = []
    with open(path, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            pts = [tuple(float(v) / 100 for v in p.split()) for p in r["points_ue_cm"].split(";")]
            half = min(float(r["width_m"]), 4.0) / 2
            for (ax, ay), (bx, by) in zip(pts, pts[1:]):
                n = max(1, int(math.hypot(bx - ax, by - ay)))
                out += [(ax + (bx - ax) * k / n, ay + (by - ay) * k / n, half) for k in range(n + 1)]
    return np.array(out)


def by_slot(p, n, t, s, keep=None):
    out = {}
    for slot in sorted(set((s if keep is None else s[keep]).tolist())):
        tri = (s == slot) if keep is None else (s == slot) & keep
        c = np.repeat(tri, 3)
        out[slot] = (p[c], n[c], t[c])
    return out


def bounds_cm(slots, at=(0.0, 0.0, 0.0)):
    p = np.vstack([v[0] for v in slots.values()]) + np.array(at)
    lo, hi = p.min(0) * 100, p.max(0) * 100
    return [round(float(v), 1) for v in (lo[0], lo[2], lo[1], hi[0], hi[2], hi[1])]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("export"), ap.add_argument("out")
    ap.add_argument("--terrain"), ap.add_argument("--circuit")
    ap.add_argument("--lanes", help="the traffic lanes the game reads (<map>.lanes.csv)")
    ap.add_argument("--placed", nargs="*", default=[], help="the *_placement.csv of what the map has already")
    ap.add_argument("--floor", type=float, default=-93.4, help="the flat ground past the map's edge, cm")
    a = ap.parse_args()
    with open(a.export, encoding="utf-8") as f:
        d = json.load(f)
    os.makedirs(a.out, exist_ok=True)
    ground, palette = Ground(a.terrain, a.floor / 100.0), Palette()

    # The pictures: those whose uv run over the edge repeat (marble, dressed stone, granite, rubber).
    spread = {}
    for m in d["meshes"]:
        k = d["materials"][m["material"]]["map"]
        if k >= 0 and m["T"]:
            uv = np.array(m["T"]).reshape(-1, 2)
            spread[k] = max(spread.get(k, 0.0), float(np.ptp(uv, axis=0).max()))
    pictures = {k: picture(u) for k, u in enumerate(d["maps"]) if u and k in spread}
    names = iter("Stone%d" % i for i in range(1, 9))
    repeated = {k: next(names) for k in sorted(spread) if spread[k] > 1.2 and pictures[k].width >= 128}
    for m in d["meshes"]:       # the granite of the benches: its two halves are read in metres
        if m["part"].endswith("-stone"):
            k = d["materials"][m["material"]]["map"]
            repeated.setdefault(k, next(names))
    spots = pack({k: im for k, im in pictures.items() if k not in repeated and spread[k] <= 1.2})
    signs = Image.new("RGB", (SIGNS, SIGNS), (128, 128, 128))
    for k, (x, y, w, h) in spots.items():
        im = pictures[k].convert("RGB").resize((w, h), Image.LANCZOS)
        signs.paste(im.resize((w + 4, h + 4)), (x - 2, y - 2))
        signs.paste(im, (x, y))
    manifest = dict(date=d["date"], textures={}, meshes=[], instances=[], wheel=None)

    def save(name, image, srgb=True):
        image.save(os.path.join(a.out, "T_Square_%s.png" % name))
        manifest["textures"][name] = dict(size=list(image.size), srgb=srgb)

    # The square itself, in groups; each stands on the ground under it.
    p, n, t, s = corners([m for m in d["meshes"] if m["part"] == "square"], d["materials"], palette, spots, repeated)
    centres = p.reshape(-1, 3, 3).mean(1)
    of = groups(centres[:, [0, 2]])
    prints = {}
    for g in sorted(set(of)):
        slots = by_slot(p, n, t, s, of == g)
        c = np.vstack([v[0] for v in slots.values()])
        prints[g] = footprint(c)
        feet = np.unique(np.round(c[c[:, 1] < c[:, 1].min() + 0.3][:, [0, 2]]), axis=0)
        y = float(np.percentile([ground.at(x, z, 2.0) for x, z in feet], FEET_SHARE)) - SINK_M   # no foot in the air
        write_glb(os.path.join(a.out, g + ".glb"), g, slots)
        manifest["meshes"].append(dict(name=g, slots=list(slots), triangles=len(c) // 3, bounds_ue_cm=bounds_cm(slots),
                                       solid=True, at_ue_cm=[[0.0, 0.0, round(y * 100, 1), 0.0]]))

    # The big wheel: a rotor and one cabin hung 28 times, so that the game may turn them.
    w = d["wheel"]
    base = next(m["at_ue_cm"][0][2] for m in manifest["meshes"] if m["name"] == "grande-roue")
    hub = [round(w["x"] * 100, 1), round(w["z"] * 100, 1), round(w["y"] * 100 + base, 1)]
    for part, places in (("wheel-rotor", [hub + [0.0]]),
                         ("wheel-cabin", [[hub[0], round(hub[1] + 100 * w["radius"] * math.cos(q), 1),
                                           round(hub[2] + 100 * w["radius"] * math.sin(q), 1), 0.0]
                                          for q in (2 * math.pi * k / w["cabins"] for k in range(w["cabins"]))])):
        slots = by_slot(*corners([m for m in d["meshes"] if m["part"] == part], d["materials"], palette, spots, repeated))
        write_glb(os.path.join(a.out, part + ".glb"), part, slots)
        manifest["meshes"].append(dict(name=part, slots=list(slots), triangles=sum(len(v[0]) for v in slots.values()) // 3,
                                       bounds_ue_cm=bounds_cm(slots), solid=False, at_ue_cm=places))
    manifest["wheel"] = dict(hub_ue_cm=hub, radius_cm=100 * w["radius"], cabins=w["cabins"])

    # Benches, blocks, lamps, trees, bins, bike racks: each on its own ground, none in the way of the drive.
    import horizon
    import route_trees
    line = []
    if a.circuit:
        with open(a.circuit, encoding="utf-8") as f:
            line = horizon.circuit_line(f.read())
    paths, there = {}, {}
    for path in a.placed:
        with open(path, encoding="utf-8") as f:
            for r in csv.DictReader(f):
                paths.setdefault(r["catalog_id"], r["asset_path"])
                there.setdefault(FAMILY.get(r["catalog_id"]), []).append((float(r["ue_x"]) / 100, float(r["ue_y"]) / 100, r["catalog_id"]))
    remove = [dict(x=round(x * 100, 1), y=round(z * 100, 1), id=cid, under=g)
              for family, l in there.items() if family for x, z, cid in l
              for g in [taken(prints, x, z, ELBOW.get(cid, 0.25))] if g]
    gone = {(r["x"], r["y"]) for r in remove}
    manifest["remove"] = remove

    lanes = lane_points(a.lanes) if a.lanes else None

    def off_road(x, z, clear=0.7):
        return lanes is None or bool((np.hypot(lanes[:, 0] - x, lanes[:, 1] - z) - lanes[:, 2]).min() > clear)

    for g, f in prints.items() if lanes is not None else []:
        at = np.argwhere(f["cells"]) * MASK + f["low"]
        near = min(float((np.hypot(at[:, 0] - x, at[:, 1] - z) - h).min()) for x, z, h in lanes)
        if near < 0.3:
            raise RuntimeError("%s stands on a traffic lane (%.1f m)" % (g, near))

    def missing(items, family):
        """What the map does not have yet, clear of the new objects."""
        old = [(x, z) for x, z, _ in there.get(family, []) if (round(x * 100, 1), round(z * 100, 1)) not in gone]
        return [o for o in items if all(math.hypot(o["x"] - x, o["z"] - z) > SAME_M for x, z in old)
                and not taken(prints, o["x"], o["z"], 0.5) and off_road(o["x"], o["z"])]

    def rows(items, clear=2.0, scale=lambda o: 1.0, turn=0.0, sink=SINK_M):
        kept = horizon.keep_clear([dict(o, y=o["z"]) for o in items], line, clear)
        out = []
        for o in kept:
            # three's rotation about y (front +z) -> Unreal yaw (front +X, Y south)
            yaw = turn - math.degrees(o.get("ry") or 0.0)
            out.append([round(o["x"] * 100, 1), round(o["z"] * 100, 1), round((ground.at(o["x"], o["z"]) - sink) * 100, 1),
                        round(yaw % 360.0, 1), round(scale(o), 3)])
        return out

    posts = [(o["x"], o["z"]) for o in d["lamps"] + d["trees"]]
    d["benches"] = [b for b in d["benches"] if all(math.hypot(b["x"] - x, b["z"] - z) > 1.3 for x, z in posts)]
    kinds = {k: [f for f in d["furniture"] if f["kind"] == k] for k in ("bin", "rack", "block")}
    for part, items in (("bench-stone", missing([b for b in d["benches"] if b.get("stone")], "bench")),
                        ("block-stone", missing(kinds["block"], "block"))):
        slots = by_slot(*corners([m for m in d["meshes"] if m["part"] == part], d["materials"], palette, spots, repeated))
        write_glb(os.path.join(a.out, part + ".glb"), part, slots)
        manifest["meshes"].append(dict(name=part, slots=list(slots), triangles=sum(len(v[0]) for v in slots.values()) // 3,
                                       bounds_ue_cm=bounds_cm(slots), solid=True, at_ue_cm=rows(items)))
    for cid, items, clear, turn in (("W1-01", missing([b for b in d["benches"] if not b.get("stone")], "bench"), 2.0, 90.0),
                                    ("W1-04", missing(d["lamps"], "lamp"), 1.5, 0.0),
                                    ("W1-07", missing(kinds["bin"], "bin"), 1.5, 90.0), ("W1-12", missing(kinds["rack"], "rack"), 2.0, 90.0)):
        manifest["instances"].append(dict(id=cid, asset_path=paths.get(cid, ""), at=rows(items, clear, turn=turn)))
    trees = [dict(o, ry=(i * 2.399963) % (2 * math.pi)) for i, o in enumerate(missing(d["trees"], "tree")) if not o.get("shrub")]
    manifest["instances"].append(dict(id="trees", asset_path=route_trees.ROUTE_TREES["mature"], height_cm=True,
                                      at=rows(trees, 5.0, scale=lambda o: 100.0 * min(18.0, max(5.0, o["height"] or 9.0)), sink=0.12)))

    save("Palette", Image.fromarray(palette.colour))
    save("PaletteProps", Image.fromarray(palette.props), False)
    save("Signs", signs)
    rough = {m["map"]: m["rough"] for m in d["materials"] if m["map"] >= 0}
    for k, name in repeated.items():
        im = pictures[k].convert("RGB")                        # sides that are powers of two: mip levels, streaming
        save(name, im.resize([2 ** int(math.log2(v)) for v in im.size], Image.LANCZOS))
        manifest["textures"][name]["rough"] = round(rough[k], 2)
    with open(os.path.join(a.out, "square.manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1)
    for m in manifest["meshes"]:
        print("%-14s %6d triangles %4d x %s z %.0f cm  %s" % (m["name"], m["triangles"], len(m["at_ue_cm"]), m["slots"], m["at_ue_cm"][0][2] if m["at_ue_cm"] else 0, m["bounds_ue_cm"]))
    for i in manifest["instances"]:
        print(i["id"], len(i["at"]), i["asset_path"])
    print("out of the way", [(r["id"], r["under"], r["x"], r["y"]) for r in remove])
    print("textures", manifest["textures"], "cells", palette.next, "rows", (PALETTE - palette.row) // RAMP)


if __name__ == "__main__":
    main()
