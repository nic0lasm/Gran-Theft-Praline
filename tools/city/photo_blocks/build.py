"""Whole photographed blocks round a square: fronts, cornices and roofs in place of plain volumes.

  python3 build.py place-bellecour --src <decoded blocks> --gen <gen/rue-de-la-republique> --out <folder> [--seen seen.json]

Run twice: the first run writes <out>/scene.bin, from which see.mjs finds the triangles a walker can
see; the second, with --seen, writes the package that ../unreal/place_photo_blocks.py imports.
  <block>.glb, T_PhotoBlock_<block>.jpg   what is seen of the block; slot Photo, and slot Lamp: one
                                          quad a window, its random number in the vertex colour
  <cell>.glb                              the backdrop cells of the map, without the buildings that are
                                          now photographed above their ground floor, which stays
  volumes.glb                             plain volumes 1 m behind the photographs: shade, holes of the
                                          photographs, and the ground floors where the map has no building
  blocks.manifest.json                    bounds, counts, texture memory
See README.md for the sources and their licences.
"""

import argparse
import csv
import json
import os
import struct
import sys

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
from shapely.geometry import Polygon

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lamps
import solid
from solid import Plan, below, grow, one_front, prism, shrink

HERE = os.path.dirname(os.path.abspath(__file__))
TILE = 192               # px: triangles whose centre falls in the same square of a picture move together
PAD = 4
SIZES = [(1024, 1024), (2048, 1024), (2048, 2048), (4096, 2048)]
BEHIND = 1.0             # m, the plain volumes behind the photographs
LAMP_OUT = 0.06          # m, a lit window in front of its wall
GROUND_OUT = 0.08        # m, a photographed ground floor in front of the map's
BULGE = 0.5              # m, how far a front may stand out below its third floor
LOOSE = 30.0             # m2: a smaller piece that hangs apart from the block, and low, is a tree, an awning or a tear
LOOSE_GAP = 0.6          # m, cubes: a piece is apart when one to two of them are empty round it
LOOSE_LOW = 12.0         # m: above, it is a chimney whose roof nobody sees (unless it hangs apart in the survey too)
CORE = 0.75              # share of the width of a repeated storey: the plain core that closes its tears
LAP = 0.7                # m, a wall of the map goes up behind the photographed eaves
PLAIN = "_Cleared"       # the same cell with nothing photographed, only without what stood on the square
STONE = (200, 190, 172)


def read_nodes(path):
    """The meshes of a generated file: name, material, translation, triangles, normals and colours by corner."""
    with open(path, "rb") as f:
        b = f.read()
    n = struct.unpack("<I", b[12:16])[0]
    g, blob = json.loads(b[20:20 + n]), b[28 + n:]
    kinds = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
    sizes = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4)

    def read(i):
        a = g["accessors"][i]
        v = g["bufferViews"][a["bufferView"]]
        k = sizes[a["type"]]
        out = np.frombuffer(blob, kinds[a["componentType"]], a["count"] * k, v.get("byteOffset", 0) + a.get("byteOffset", 0))
        return out.reshape(-1, k) if k > 1 else out

    for node in g["nodes"]:
        if "mesh" not in node:
            continue
        for p in g["meshes"][node["mesh"]]["primitives"]:
            i = read(p["indices"]).astype(np.int64)
            at = {k: read(v)[i] for k, v in p["attributes"].items()}
            slot = g["materials"][p["material"]].get("name", "") if "material" in p else ""
            yield dict(name=node["name"], slot=slot, at=np.array(node.get("translation", (0, 0, 0)), float),
                       P=at["POSITION"].reshape(-1, 3, 3).astype(float), N=at["NORMAL"].reshape(-1, 3, 3).astype(float),
                       C=at["COLOR_0"].reshape(-1, 3, 4) if "COLOR_0" in at else None)


def buildings(p):
    """Number of the building of each triangle of a merged cell: they follow one another, and no two
    buildings share a corner but by chance."""
    _, inverse = np.unique(p.reshape(-1, 3).round(2), axis=0, return_inverse=True)
    corner = inverse.reshape(-1, 3)
    parent = np.arange(corner.max() + 1)

    def root(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for a, b, c in corner:
        parent[root(b)] = root(a)
        parent[root(c)] = root(a)
    label = np.array([root(a) for a in corner[:, 0]])
    return np.concatenate([[0], np.cumsum(np.diff(label) != 0)])


def facing(p, n):
    """The same triangles, each turned to its normal (one normal a triangle, or one a corner)."""
    face = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    back = (face * (n if n.ndim == 2 else n.mean(1))).sum(1) < 0
    p, n = p.copy(), n.copy()
    p[back] = p[back][:, [0, 2, 1]]
    if n.ndim == 3:
        n[back] = n[back][:, [0, 2, 1]]
    return p, n, back


def flat_normals(p):
    n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


def windows(points, corners):
    """The windows (n, 6, xyz) of a mesh of quads: pairs of triangles that share two corners."""
    out, k = [], 0
    while k < len(corners):
        pair = corners[k:k + 2]
        if len(pair) == 2 and len(set(pair[0]) & set(pair[1])) == 2:
            a, b, c = pair[0]
            d = next(iter(set(pair[1]) - set(pair[0])))
            out.append(points[[a, b, c, a, c, d]])
            k += 2
        else:                                # the other half was lost in packing
            k += 1
    return np.array(out, float).reshape(-1, 6, 3)


class Block:
    """A decoded block (photo_fronts/unpack.mjs): its photographed triangles and its windows."""

    def __init__(self, name, src, far=False):
        self.name, self.pictures = name, []
        p, t, tex, ground, lamps = [], [], [], [], []
        for suffix in ("" if far else "-pres", "-rdc"):
            path = os.path.join(src, name + suffix + ".json")
            if not os.path.exists(path):
                continue
            with open(path) as f:
                d = json.load(f)
            first = len(self.pictures)
            self.pictures += [os.path.join(src, "%s%s-%d.png" % (name, suffix, k)) for k in range(len(d["texs"]))]
            for prim in d["prims"]:
                i = np.array(prim["I"]).reshape(-1, 3)
                pos = np.array(prim["P"], float).reshape(-1, 3)[i]
                if prim["tex"] < 0:          # windows: four corners each, welded when the block was packed
                    lamps.append(windows(np.array(prim["P"], float).reshape(-1, 3), i))
                    continue
                size = np.array(d["texs"][prim["tex"]], float)
                p.append(pos)
                t.append(np.array(prim["UV"], float).reshape(-1, 2)[i] * size)
                tex.append(np.full(len(pos), first + prim["tex"]))
                ground.append(np.full(len(pos), suffix == "-rdc"))
        self.p, self.t = np.concatenate(p), np.concatenate(t)
        self.tex, self.ground = np.concatenate(tex), np.concatenate(ground)
        self.lamps = np.concatenate(lamps) if lamps else np.zeros((0, 6, 3))
        self.cut = float(self.p[~self.ground][:, :, 1].min())
        out = flat_normals(self.p[self.ground])
        self.p[self.ground] += out[:, None] * GROUND_OUT

    def keep(self, good, lamps):
        self.p, self.t, self.tex, self.ground = self.p[good], self.t[good], self.tex[good], self.ground[good]
        self.lamps = self.lamps[lamps]


def sampled(p, step=0.35):
    """Points on every triangle, at least its corners and its middle, and the triangle of each."""
    n = np.ceil(np.linalg.norm(p - np.roll(p, -1, 1), axis=2).max(1) / step).astype(int)
    points, owner = [], []
    for k in np.unique(n):
        i = np.flatnonzero(n == k)
        a, b = np.divmod(np.arange((k + 1) ** 2), k + 1)
        w = np.column_stack([a, b, k - a - b])[a + b <= k] / k
        points.append(np.einsum("qc,tcd->tqd", np.vstack([w, np.full(3, 1 / 3)]), p[i]).reshape(-1, 3))
        owner.append(np.repeat(i, len(w) + 1))
    return np.concatenate(points), np.concatenate(owner)


def attached(p, low=LOOSE_LOW):
    """False for the triangles of the small pieces that hang apart from the block, lower than `low`."""
    # pieces are told apart by the small cubes they pass through: two cubes that touch are one piece
    points, owner = sampled(p)
    cube = np.floor((points - points.min(0)) / LOOSE_GAP).astype(np.int64) + 1
    size = cube.max(0) + 2
    cell, at = np.unique(np.ravel_multi_index(cube.T, size), return_inverse=True)
    links = []
    for step in np.array(np.meshgrid([-1, 0, 1], [-1, 0, 1], [-1, 0, 1])).reshape(3, -1).T:
        to = cell + np.ravel_multi_index(step + 1, size) - np.ravel_multi_index((1, 1, 1), size)
        k = np.minimum(np.searchsorted(cell, to), len(cell) - 1)
        links.append(np.column_stack([np.arange(len(cell)), k])[cell[k] == to])
    links = np.concatenate(links)
    graph = coo_matrix((np.ones(len(links), bool), (links[:, 0], links[:, 1])), shape=(len(cell), len(cell)))
    count, piece = connected_components(graph, directed=False)
    of = np.zeros(len(p), int)
    of[owner] = piece[at]                     # the points of a triangle are closer than a cube: one piece
    area = np.bincount(of, np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) / 2, count)
    foot = np.full(count, np.inf)
    np.minimum.at(foot, of, p[:, :, 1].min(1))
    return ((area >= LOOSE) | (foot >= low) | (area == area.max()))[of]


def repeat_storey(block, towers):
    """A storey of a tower that the survey left out, its top hanging in the air: [x, z, radius, y0, y1],
    filled between y0 and y1 with the storey under it, once more. Returns the plain cores (outline, top)."""
    cores = []
    for x, z, radius, y0, y1 in towers:
        middle = block.p.mean(1)
        off = np.linalg.norm(middle[:, [0, 2]] - (x, z), axis=1)
        under = (off < radius) & (middle[:, 1] < y0 + 0.3) & (middle[:, 1] > 2 * y0 - y1 - 0.3) & ~block.ground
        turn = np.arange(8) * np.pi / 4
        ring = CORE * np.median(off[under]) * np.column_stack([np.cos(turn), np.sin(turn)])
        cores.append((Polygon(ring + (x, z)), y1 + 2.5))
        block.p = np.concatenate([block.p, block.p[under] + (0, y1 - y0, 0)])
        for name in ("t", "tex", "ground"):
            v = getattr(block, name)
            setattr(block, name, np.concatenate([v, v[under]]))
    return cores


def set_back(p, n, at, x0, z0, x1, z1, out, back):
    """Walls of the map that stand in front of their street: what stands 30 cm to `out` metres in front of the line, and not
    more than 2 m past its ends, goes `back` metres behind it. The left of the line, seen on the plan, is the street."""
    size = float(np.hypot(x1 - x0, z1 - z0))
    t = np.array([x1 - x0, z1 - z0]) / size
    face = np.array([-t[1], t[0]])
    rel = p[:, :, [0, 2]] + np.asarray(at, float)[[0, 2]] - [x0, z0]
    u, d = rel @ t, rel @ face
    mine = (d > 0.3) & (d < out) & (u > -2) & (u < size + 2)
    p[:, :, [0, 2]] -= (np.where(mine, d + back, 0)[..., None] * face).astype(p.dtype)
    flat = mine.all(1) & (np.abs(n[:, :, 1]).max(1) < 0.1)
    n[flat] = [face[0], 0, face[1]]
    return int(mine.any(1).sum())


def on_a_wall(lamps, p, reach=0.6):
    """False for the windows whose photographed wall is not there: they would shine in the air."""
    if not len(lamps):
        return np.zeros(0, bool)
    return cKDTree(sampled(p)[0]).query(lamps.mean(1))[0] < reach


def along(line, xz):
    """Where points stand by a line [x0, z0, x1, z1]: the share of its length, and the metres to it."""
    a, d = np.array(line[:2], float), np.array(line[2:4], float) - line[:2]
    return (xz - a) @ d / (d @ d), np.abs((xz - a) @ (-d[1], d[0])) / np.hypot(*d)


def torn(p, line, high):
    """The triangles of a front that the map draws itself up to `high`."""
    share, off = along(line, p.mean(1)[:, [0, 2]])
    return (share > -0.01) & (share < 1) & (off < 1.5) & (p[:, :, 1].mean(1) < high)


def by_a_line(lines, tris):
    """Which triangles stand on one of the lines (within a metre), and up to which height that line goes."""
    top = np.full(len(tris), -np.inf)
    for x0, z0, x1, z1, high in lines:
        share, off = along((x0, z0, x1, z1), tris.reshape(-1, 3)[:, [0, 2]])
        on = ((share > -0.02) & (share < 1.02) & (off < 1.0)).reshape(-1, 3).all(1)
        top[on] = np.maximum(top[on], high + LAP)
    return top


def returns(block, walls):
    """The narrow walls [x0, z0, x1, z1, y0, y1] between two fronts of a block, which the survey does not
    show: in the plaster of the wall next to them, one point of its picture."""
    for x0, z0, x1, z1, y0, y1 in walls:
        near = np.linalg.norm(block.p.mean(1)[:, [0, 2]] - (x0, z0), axis=1) < 4.0
        near = np.flatnonzero(near & (np.abs(flat_normals(block.p)[:, 1]) < 0.3) & ~block.ground)
        spots, tone = block.t[near].mean(1), np.zeros((len(near), 3))
        for k in np.unique(block.tex[near]):
            picture, m = cv2.imread(block.pictures[k]), block.tex[near] == k
            at = np.clip(spots[m].astype(int), 0, np.array(picture.shape[1::-1]) - 1)
            tone[m] = cv2.blur(picture, (9, 9))[at[:, 1], at[:, 0]]
        light = tone.sum(1)                   # its plaster: lighter than the openings, and no tile red
        best = (np.abs(light - np.percentile(light, 85)) + 4 * np.ptp(tone, axis=1)).argmin()
        a, b, c, d = (x0, y0, z0), (x1, y0, z1), (x1, y1, z1), (x0, y1, z0)
        block.p = np.concatenate([block.p, np.array([(a, b, c), (a, c, d)], float)])
        block.t = np.concatenate([block.t, np.tile(spots[best], (2, 3, 1))])
        block.tex = np.concatenate([block.tex, np.full(2, block.tex[near[best]])])
        block.ground = np.concatenate([block.ground, np.zeros(2, bool)])


def beside(p, line):
    """Which triangles belong to a front [x0, z0, x1, z1] that starts against a house of the map, and the
    triangles with the corners that go past its start brought back to it: a straight border."""
    a, d = np.array(line[:2], float), np.array(line[2:4], float) - line[:2]
    size = np.hypot(*d)
    share, off = along(line, p.mean(1)[:, [0, 2]])
    on = (((p[:, :, [0, 2]] - a) @ d).max(1) > 1e-3) & (share < 1) & (off < 1.3)
    past = np.minimum((p[:, :, [0, 2]] - a) @ d / size, 0) * on[:, None]
    q = p.copy()
    q[:, :, [0, 2]] -= past[..., None] * d / size
    return on, q


def cut_small(p, t, extra, where, edge=0.5):
    """The triangles for which where(p) holds, split until no side is longer than `edge`, with their uv
    and the arrays of `extra` (one row a triangle): what is then taken away leaves a straight border."""
    done = []
    while len(p):
        side = np.linalg.norm(p - np.roll(p, -1, 1), axis=2)
        long = where(p) & (side.max(1) > edge)
        done.append((p[~long], t[~long], [e[~long] for e in extra]))
        p, t, extra, k = p[long], t[long], [np.concatenate([e[long]] * 2) for e in extra], side[long].argmax(1)
        order = (k[:, None] + np.arange(3)) % 3                       # the longest side first
        p, t = (np.take_along_axis(v, order[..., None], 1) for v in (p, t))
        p, t = (np.concatenate([np.stack([v[:, 0], (v[:, 0] + v[:, 1]) / 2, v[:, 2]], 1),
                                np.stack([(v[:, 0] + v[:, 1]) / 2, v[:, 1], v[:, 2]], 1)]) for v in (p, t))
    return (np.concatenate([d[0] for d in done]), np.concatenate([d[1] for d in done]),
            [np.concatenate([d[2][i] for d in done]) for i in range(len(extra))])


def flatten(p, plan, taken, top):
    """The lower floors drawn back to their wall: the survey from the air took the trees before them
    for balconies of two metres."""
    far, (row, column) = distance_transform_edt(~taken, return_indices=True)
    q = p.reshape(-1, 3).copy()
    out = plan.at(far.astype(np.float32) / solid.K, q[:, [0, 2]])
    move = (out > BULGE) & (out < 5) & (q[:, 1] < top)
    foot = np.column_stack([plan.at(column, q[:, [0, 2]]), plan.at(row, q[:, [0, 2]])]) / solid.K + 0.5 / solid.K + plan.low
    share = ((BULGE + 0.1 * (out - BULGE)) / np.maximum(out, 1e-6))[:, None]
    q[move] = np.where([True, False, True], (foot + (q[:, [0, 2]] - foot) * share)[:, [0, 0, 1]], q)[move]
    return q.reshape(p.shape)


def soften(p, crease=0.6):
    """A normal a corner: the mean of the faces that meet there and turn less than `crease` (cosine)."""
    face = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    unit = face / np.maximum(np.linalg.norm(face, axis=1, keepdims=True), 1e-9)
    _, inverse = np.unique((p.reshape(-1, 3) * 500).round().astype(np.int64), axis=0, return_inverse=True)
    inverse = inverse.reshape(-1)
    total = np.zeros((inverse.max() + 1, 3))
    np.add.at(total, inverse, np.repeat(face, 3, 0))
    mean = total[inverse]
    mean /= np.maximum(np.linalg.norm(mean, axis=1, keepdims=True), 1e-9)
    own = np.repeat(unit, 3, 0)
    return np.where(((mean * own).sum(1) > crease)[:, None], mean, own).reshape(-1, 3, 3)


def shelves(sizes, width, height):
    """Places (x, y) of rectangles on shelves, tallest first; None when they do not fit."""
    at, x, y, row = np.zeros((len(sizes), 2), int), 0, 0, 0
    for i in np.lexsort((-sizes[:, 0], -sizes[:, 1])):
        w, h = sizes[i]
        if x + w > width:
            x, y, row = 0, y + row, 0
        if w > width or y + h > height:
            return None
        at[i] = x, y
        x, row = x + w, max(row, h)
    return at


def atlas(block, biggest):
    """One picture with what the kept triangles show, and their new uv (0..1). (picture, uv, scale)."""
    place = np.floor(block.t.mean(1) / TILE).astype(int)
    wide = np.ptp(block.t, axis=1).max(1) > 2 * TILE            # the two halves of a whole front: the same frame
    place[wide] = -1 - (block.t[wide].min(1) // TILE).astype(int)
    _, group = np.unique(np.column_stack([block.tex, place]), axis=0, return_inverse=True)
    group = group.reshape(-1)
    count = group.max() + 1
    low, high = np.full((count, 2), 1e9), np.full((count, 2), -1e9)
    np.minimum.at(low, group, block.t.min(1))
    np.maximum.at(high, group, block.t.max(1))
    low = np.floor(low)
    for scale in np.arange(1.0, 0.2, -0.04):
        sizes = np.ceil((high - low) * scale).astype(int) + 2 * PAD + 1
        size, at = next(((s, a) for s in SIZES[:SIZES.index(tuple(biggest)) + 1]
                         if (a := shelves(sizes, *s)) is not None), (None, None))
        if size:
            break
    else:
        raise RuntimeError(block.name + ": its pictures do not fit")
    out = np.zeros((size[1], size[0], 3), np.uint8)
    pictures = {}
    which = np.zeros(count, int)
    which[group] = block.tex
    for g in range(count):
        if which[g] not in pictures:
            pictures[which[g]] = cv2.imread(block.pictures[which[g]])
        w, h = sizes[g]
        m = np.array([[1 / scale, 0, low[g, 0] - PAD / scale], [0, 1 / scale, low[g, 1] - PAD / scale]])
        out[at[g, 1]:at[g, 1] + h, at[g, 0]:at[g, 0] + w] = cv2.warpAffine(
            pictures[which[g]], m, (int(w), int(h)), flags=(cv2.INTER_AREA if scale < 0.6 else cv2.INTER_LINEAR) | cv2.WARP_INVERSE_MAP,
            borderMode=cv2.BORDER_REPLICATE)
    empty = (out == 0).all(2)
    out[empty] = np.median(out[~empty][::97], 0)           # the far mip levels mix with stone, not with black
    uv = ((block.t - low[group][:, None]) * scale + PAD + at[group][:, None]) / np.array(size, float)
    return out, uv, float(scale)


def write_glb(path, name, slots):
    """slots: {material: dict(P=, N=, T=, C=)} by corner, metres; C is 0..255 (r, g, b, a)."""
    blob, views, accs, prims, mats = b"", [], [], [], []

    def put(a, kind, target, **more):
        nonlocal blob
        blob += b"\0" * (-len(blob) % 4)
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, target=target))
        code = {np.dtype(np.uint8): 5121, np.dtype(np.uint32): 5125, np.dtype(np.float32): 5126}[a.dtype]
        accs.append(dict(bufferView=len(views) - 1, componentType=code, count=len(a), type=kind, **more))
        blob += a.tobytes()
        return len(accs) - 1

    for slot, s in slots.items():
        p, n = s["P"].reshape(-1, 3), s["N"].reshape(-1, 3)
        t = s["T"].reshape(-1, 2) if "T" in s else np.zeros((len(p), 2))     # none: as the map's own cells
        c = s["C"].reshape(-1, 4) if "C" in s else np.full((len(p), 4), 255)
        # welded: Nanite and the ray tracing copy want shared corners. Not two walls of a drawn front: their
        # material reads the place along the wall in the normal (solid.one_front)
        key = np.round(np.hstack([p * 1e3, n * (1e6 if slot == "Plain" else 100), t * 8192, c])).astype(np.int64)
        _, first, inverse = np.unique(key, axis=0, return_index=True, return_inverse=True)
        q = p[first].astype(np.float32)
        ref = dict(POSITION=put(q, "VEC3", 34962, min=q.min(0).tolist(), max=q.max(0).tolist()),
                   NORMAL=put(n[first].astype(np.float32), "VEC3", 34962))
        if "T" in s:
            ref["TEXCOORD_0"] = put(t[first].astype(np.float32), "VEC2", 34962)
        if "C" in s:
            ref["COLOR_0"] = put(c[first].astype(np.uint8), "VEC4", 34962, normalized=True)
        index = put(inverse.reshape(-1).astype(np.uint32), "SCALAR", 34963)
        mats.append(dict(name="Block_" + slot, pbrMetallicRoughness=dict(metallicFactor=0.0, roughnessFactor=0.8)))
        prims.append(dict(attributes=ref, indices=index, material=len(mats) - 1))
    blob += b"\0" * (-len(blob) % 4)
    g = dict(asset=dict(version="2.0"), scene=0, scenes=[dict(nodes=[0])], nodes=[dict(name=name, mesh=0)],
             meshes=[dict(name=name, primitives=prims)], materials=mats, accessors=accs, bufferViews=views,
             buffers=[dict(byteLength=len(blob))])
    j = json.dumps(g, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(j) + len(blob)))
        f.write(struct.pack("<I4s", len(j), b"JSON") + j + struct.pack("<I4s", len(blob), b"BIN\0") + blob)


def bounds(*parts):
    p = np.concatenate([a.reshape(-1, 3) for a in parts])[:, [0, 2, 1]] * 100
    return [round(float(v), 1) for v in [*p.min(0), *p.max(0)]]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("place")
    ap.add_argument("--src", required=True, help="blocks decoded by photo_fronts/unpack.mjs")
    ap.add_argument("--gen", required=True, help="the generated street: backdrop.glb, shell.glb, landmarks.glb")
    ap.add_argument("--out", required=True)
    ap.add_argument("--ways", nargs="*", default=[], help="files of lanes and walkways: nothing new may stand on them")
    ap.add_argument("--seen", help="what see.mjs found")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    with open(os.path.join(HERE, a.place + ".json"), encoding="utf-8") as f:
        spec = json.load(f)
    plan = Plan(spec["box"])
    ring = np.array(spec["square"], np.float32)
    blocks = [Block(n, a.src, n in spec.get("far", [])) for n in spec["blocks"]]
    cores = []
    for b in blocks:
        cores += repeat_storey(b, spec.get("storey", {}).get(b.name, []))
        good = attached(b.p, np.inf) & (b.p[:, :, 1].min(1) < spec.get("below", {}).get(b.name, np.inf))
        b.keep(good, np.ones(len(b.lamps), bool))
    tops = {b.name: plan.top(b.p[~b.ground]) for b in blocks}
    photo = np.max(list(tops.values()), 0)

    kit = [n["P"] + n["at"] for f in ("shell.glb", "landmarks.glb") for n in read_nodes(os.path.join(a.gen, f))]
    kit = plan.top(np.concatenate(kit)) > 1.0                      # drawn shop by shop: never replaced

    drawn = [line for lines in spec.get("drawn", {}).values() for line in lines]       # torn: the map's own wall
    # the map's plain buildings: replaced, or gone when they stood for what the square now has
    cells, taken, gone = {}, np.zeros(plan.shape, bool), 0
    stay = np.zeros(plan.shape, bool)
    cut_at = np.full(plan.shape, 9.0, np.float32)
    for b in blocks:
        near = grow(tops[b.name] > b.cut, 1.5)
        cut_at[near] = np.minimum(cut_at[near], b.cut)
    for node in read_nodes(os.path.join(a.gen, "backdrop.glb")):
        for line in spec.get("back", []):
            set_back(node["P"], node["N"], node["at"], *line)
        p = node["P"] + node["at"]
        label, parts, changed = buildings(node["P"]), [], False
        cleared = np.ones(len(p), bool)
        for k in range(label.max() + 1):
            m = label == k
            q = p[m]
            c = q.reshape(-1, 3)[:, [0, 2]]
            if not ((c > spec["box"][:2]) & (c < spec["box"][2:])).all():
                parts.append((node["P"][m], node["N"][m], node["C"][m]))
                continue
            foot = plan.top(q) != 0
            if cv2.pointPolygonTest(ring, tuple(map(float, c.mean(0))), False) > 0:
                changed, gone = True, gone + 1
                cleared[m] = False
                continue
            if foot.sum() == 0 or (photo[foot] > 3).mean() < 0.55 or kit[foot].mean() > 0.3:
                parts.append((node["P"][m], node["N"][m], node["C"][m]))
                stay |= foot
                continue
            changed, taken = True, taken | foot
            level = np.maximum(float(np.median(cut_at[foot])) + 0.1, by_a_line(drawn, q))
            low, n = below(node["P"][m], node["N"][m].mean(1), level)
            if len(low):
                low, n, _ = facing(low, n)
                parts.append((low, np.repeat(n[:, None], 3, 1), np.tile(node["C"][m][0, 0], (len(low), 3, 1))))
        if changed:
            cells[node["name"]] = [np.concatenate([part[i] for part in parts]) for i in range(3)] + [node["at"]]
        if not cleared.all():
            cells[node["name"] + PLAIN] = [node[k][cleared] for k in "PNC"] + [node["at"]]

    # photographs stand where the map's own shops and houses do not
    closed = kit | (stay & ~taken)
    round_kit = grow(kit, 2.0) & ~taken            # a cornice of theirs that the photograph has too
    room = (photo > 3) & ~round_kit & ~(stay & ~taken)
    shut = (grow(closed, 0.3) & ~grow(taken, 0.5)) | round_kit

    def free(tri):
        return plan.at(shut, tri.mean(1)[:, [0, 2]]) == 0

    border = grow(round_kit, 1.5) & ~shrink(round_kit, 1.5)
    for b in blocks:
        b.p, b.t, (b.tex, b.ground) = cut_small(b.p, b.t, [b.tex, b.ground],
                                                lambda p: plan.at(border, p.mean(1)[:, [0, 2]]) != 0)
        if taken[tops[b.name] > 3].mean() > 0.5:
            b.p = np.where(b.ground[:, None, None], b.p, flatten(b.p, plan, taken, b.cut + 5.5))
        for x0, z0, x1, z1, high in spec.get("drawn", {}).get(b.name, []):       # a straight border under the eaves
            b.p, b.t, (b.tex, b.ground) = cut_small(
                b.p, b.t, [b.tex, b.ground], lambda p: torn(p, (x0, z0, x1, z1), np.inf)
                & (p[:, :, 1].min(1) < high) & (p[:, :, 1].max(1) > high), 0.3)
        hung = np.ones(len(b.p), bool)                       # fronts that place_photo_fronts.py has already
        for x0, z0, x1, z1, *own in spec.get("hung", {}).get(b.name, []):
            share, off = along((x0, z0, x1, z1), b.p.mean(1)[:, [0, 2]])
            hung &= ~((share > 0) & (share < 1) & (off < 1.2) & (b.p[:, :, 1].max(1) < (own or [spec["hung_top"]])[0]))
        for x0, z0, x1, z1, high in spec.get("drawn", {}).get(b.name, []):
            hung &= ~torn(b.p, (x0, z0, x1, z1), high)
        whole = free(b.p)
        for line in spec.get("beside", {}).get(b.name, []):  # its survey was taken for the end of the map's house
            b.p, b.t, (b.tex, b.ground, hung, whole) = cut_small(
                b.p, b.t, [b.tex, b.ground, hung, whole],
                lambda p: beside(p, line)[0] & (along(line, p.mean(1)[:, [0, 2]])[0] < 0.1), 0.25)
            on, b.p = beside(b.p, line)
            share, off = along(line, b.p.mean(1)[:, [0, 2]])
            whole = (whole | on) & (on | (share < -0.3) | (share > 0) | (off > 1.3))
        b.keep(hung & whole, free(b.lamps[:, :3]) if len(b.lamps) else np.zeros(0, bool))

    # what stands behind them, and the ground floors of the blocks the map does not have
    roof = cv2.erode(photo, np.ones((2 * solid.K + 1,) * 2))
    inner = cv2.morphologyEx(room.astype(np.uint8), cv2.MORPH_CLOSE, np.ones((9, 9))).astype(bool)
    inner = shrink(inner & ~plan.walls([b.p[~b.ground] for b in blocks]), BEHIND)      # a front may stand back
    inner = grow(shrink(inner, 1.2), 1.2)                       # no slivers
    vp, vn = solid.storeys(plan, inner, roof, -2.2)
    for poly, high in cores:
        t, n = prism(poly, -2.2, high)
        vp.append(t)
        vn.append(n)
    for b in blocks:
        bare = (tops[b.name] > 3) & room & ~grow(taken, 1.0)
        for poly in plan.polygons(cv2.morphologyEx(bare.astype(np.uint8), cv2.MORPH_OPEN, np.ones((7, 7))), least=25.0):
            t, n = prism(poly, -2.2, b.cut + 0.1, cap=False)
            vp.append(t)
            vn.append(n)
    new = np.zeros(plan.shape, bool)
    for b in blocks:
        new |= (tops[b.name] > 3) & room & ~grow(taken, 1.0)
    for path in a.ways:
        with open(path, encoding="utf-8") as f:
            for r in csv.DictReader(f):
                way = np.array([[float(v) / 100 for v in q.split()[:2]] for q in r["points_ue_cm"].split(";")])
                for s, e in zip(way, way[1:]):
                    line = s + (e - s) * np.linspace(0, 1, int(np.hypot(*(e - s))) + 2)[:, None]
                    hit = plan.at(new, line)
                    if hit.any():
                        raise RuntimeError("a new block stands on %s at %s" % (os.path.basename(path), line[hit.argmax()].round(1)))
    vp, vn, _ = facing(np.concatenate(vp), np.concatenate(vn))

    if not a.seen:
        other = np.concatenate([c[0] + c[3] for n, c in cells.items() if not n.endswith(PLAIN)] + [vp])
        tris = np.concatenate([b.p for b in blocks] + [b.lamps.reshape(-1, 3, 3) for b in blocks] + [other])
        c = tris.mean(1)
        solids = [n["P"] + n["at"] for f in ("shell.glb", "landmarks.glb") for n in read_nodes(os.path.join(a.gen, f))]
        tris = np.concatenate([tris, *solids])
        open_ground = ~grow((photo > 3) | kit | stay | taken, 1.2)
        step = spec.get("step", 24)
        eyes = [(x, z) for x in np.arange(spec["walk"][0], spec["walk"][2], step) for z in np.arange(spec["walk"][1], spec["walk"][3], step)
                if plan.at(open_ground, (x, z))]
        with open(os.path.join(a.out, "scene.bin"), "wb") as f:
            f.write(tris.astype("<f4").tobytes())
        with open(os.path.join(a.out, "scene.json"), "w") as f:
            json.dump(dict(triangles=len(tris), wanted=int(sum(len(b.p) + 2 * len(b.lamps) for b in blocks)),
                           eyes=[[float(x), spec["eye"], float(z)] for x, z in eyes]), f)
        print("scene", len(tris), "triangles", len(eyes), "eyes", "cells", list(cells), "gone", gone)
        cv2.imwrite(os.path.join(a.out, "plan.png"), np.dstack([taken * 255, room * 255, stay * 120 + kit * 135]).astype(np.uint8))
        return

    seen = np.zeros(sum(len(b.p) + 2 * len(b.lamps) for b in blocks), bool)
    with open(a.seen) as f:
        seen[json.load(f)] = True
    manifest = dict(place=a.place, blocks=[], cells=[], cleared_cells=[], removed_from_backdrop=gone)
    at = 0
    lamp_at = sum(len(b.p) for b in blocks)
    rng = np.random.default_rng(7)
    for b in blocks:
        mine = seen[at:at + len(b.p)]
        at += len(b.p)
        lit = seen[lamp_at:lamp_at + 2 * len(b.lamps)].reshape(-1, 2).any(1)
        lamp_at += 2 * len(b.lamps)
        # two rings round what is seen, so that no hole opens between two places the eye was put
        _, corner = np.unique((b.p.reshape(-1, 3) * 100).round().astype(np.int64), axis=0, return_inverse=True)
        corner = corner.reshape(-1, 3)
        for _ in range(2):
            hot = np.zeros(corner.max() + 1, bool)
            hot[corner[mine]] = True
            mine = hot[corner].any(1)
        b.keep(mine | (b.name in spec.get("whole", [])), lit)
        if len(b.p) < 50:
            continue
        b.keep(attached(b.p), np.ones(len(b.lamps), bool))
        b.keep(np.ones(len(b.p), bool), on_a_wall(b.lamps, b.p))
        returns(b, spec.get("returns", {}).get(b.name, []))
        picture, uv, scale = atlas(b, spec.get("biggest", {}).get(b.name, (2048, 2048)))
        cv2.imwrite(os.path.join(a.out, "T_PhotoBlock_%s.jpg" % b.name.replace("-", "_")), picture, [cv2.IMWRITE_JPEG_QUALITY, 93])
        slots = dict(Photo=dict(P=b.p, N=soften(b.p), T=uv))
        b.lamps = lamps.fitted(b.lamps, b.p, uv, picture)
        q, n, corner, window = lamps.laid(b.lamps, b.p)         # in `corner` x goes up and y along the wall
        lit = np.unique(window)
        if len(lit):
            r = np.repeat(rng.integers(0, 256, len(b.lamps))[window], 3)
            slots["Lamp"] = dict(P=q + n[:, None] * LAMP_OUT, N=np.repeat(n[:, None], 3, 1), T=corner,
                                 C=np.column_stack([r, r, r, np.full(len(r), 255)]))
        write_glb(os.path.join(a.out, b.name + ".glb"), b.name, slots)
        manifest["blocks"].append(dict(name=b.name, triangles=len(b.p), windows=len(lit), slots=list(slots),
                                       texture=[picture.shape[1], picture.shape[0]], scale=round(scale, 2),
                                       bounds_ue_cm=bounds(*[s["P"] for s in slots.values()])))
    vn = one_front(vp, vn)
    for name, (p, n, c, where) in cells.items():
        n = np.repeat(one_front(p + where, n.mean(1))[:, None], 3, 1)
        write_glb(os.path.join(a.out, name + ".glb"), name, dict(Plain=dict(P=p, N=n, C=c)))
        manifest["cells" if not name.endswith(PLAIN) else "cleared_cells"].append(
            dict(name=name, stands_for=name.replace(PLAIN, ""), triangles=len(p), bounds_ue_cm=bounds(p),
                 at_ue_cm=[round(float(v), 1) for v in where[[0, 2, 1]] * 100]))
    colour = np.tile([*STONE, 255], (len(vp) * 3, 1))
    write_glb(os.path.join(a.out, "volumes.glb"), "volumes", dict(Plain=dict(P=vp, N=np.repeat(vn[:, None], 3, 1), C=colour)))
    manifest["volumes"] = dict(name="volumes", triangles=len(vp), bounds_ue_cm=bounds(vp))
    manifest["texture_mb"] = round(sum(w * h / 2 * 4 / 3 for w, h in (b["texture"] for b in manifest["blocks"])) / 1e6, 1)
    with open(os.path.join(a.out, "blocks.manifest.json"), "w") as f:
        json.dump(manifest, f, indent=1)
    for b in manifest["blocks"]:
        print(b["name"], b["triangles"], b["windows"], b["texture"], b["scale"])
    print("cells", [(c["name"], c["triangles"]) for c in manifest["cells"]], "volumes", len(vp), "MB", manifest["texture_mb"], "gone", gone)


if __name__ == "__main__":
    main()
