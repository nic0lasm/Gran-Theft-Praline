"""Nobody behind a photographed front: finds the corners that let the player in (plain Python).

  python3 corners.py --fronts <folder of the built blocks> [<folder> ...] [--city backdrop.glb ...] [blocks]

A panel is a sheet. Where one stops short of its neighbour, or goes on past it into the street, a player who walks
along the wall slips behind the sheet, and the guard that keeps him out of the walls pulls him back several metres
(corner of rue Gasparin and place Bellecour, 26 December 2026). This cuts the panels and the walls of the map at the
height of the legs and of the chest, finds the streets where a player can walk, floods them round each end of a panel
with a disc of 5 cm, and prints each place where the flood sees the back of a panel. Exit code 1 when there is one.

A later folder replaces the blocks of the one before, and a later file of the map the meshes of the same name: give
backdrop.glb, then the cells and volumes.glb of photo_blocks/build.py. The facades of the kit are not in these files: the
ends of a front that stands between two of them are listed too, and closed in the game. Needs numpy and opencv.
"""

import argparse
import glob
import os
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "photo_blocks"))

LEVELS = (0.1, 0.8)         # m on the map, whose pavement goes from -1.3 to 0 round the square
CELL, REACH = 0.01, 2.0     # m: a pixel, and half of the window round the end of a panel
DISC, BEHIND = 0.05, 0.08   # m: what can slip through, and where it is looked for behind the sheet
COARSE, BODY = 0.1, 0.3     # m: a pixel of the map of the streets, and the half width of a player


def cut(p, y):
    """The triangles `p` (n, 3, 3) cut at the height `y`: segments (m, 2, 2) in plan, and the triangle of each."""
    side = p[:, :, 1] > y
    rows = np.where(side.any(1) & ~side.all(1))[0]
    out = []
    for r in rows:
        ends = []
        for a, b in ((0, 1), (1, 2), (2, 0)):
            if side[r, a] != side[r, b]:
                k = (y - p[r, a, 1]) / (p[r, b, 1] - p[r, a, 1])
                ends.append(p[r, a, [0, 2]] + (p[r, b, [0, 2]] - p[r, a, [0, 2]]) * k)
        out.append(ends)
    return np.array(out, float).reshape(-1, 2, 2), rows


def ends_of(lines):
    """Where the outline of a panel stops: the points that only one of its segments has."""
    points = lines.reshape(-1, 2)
    long = np.repeat(np.linalg.norm(lines[:, 0] - lines[:, 1], axis=1) > 0.005, 2)
    keys, count = np.unique(points[long].round(2), axis=0, return_counts=True)
    single = keys[count == 1]
    return np.array([q for q in single if (np.linalg.norm(points[long] - q, axis=1) < 0.02).sum() == 1]).reshape(-1, 2)


def drawn(lines, at, size, cell):
    """Picture of `size` (across, down) with the segments round it, one pixel thick; `at` is its corner."""
    mask = np.zeros((size[1], size[0]), np.uint8)
    for a, b in np.round((lines - at) / cell).astype(int):
        cv2.line(mask, tuple(int(v) for v in a), tuple(int(v) for v in b), 255, 1)
    return mask


def walked(lines, start):
    """(corner, picture) of where somebody BODY thick can walk from `start`, on the whole map."""
    low = np.minimum(lines.min((0, 1)), start) - 2
    size = np.ceil((np.maximum(lines.max((0, 1)), start) + 2 - low) / COARSE).astype(int)
    r = int(round(BODY / COARSE))
    free = 255 - cv2.dilate(drawn(lines, low, size, COARSE), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1,) * 2))
    seed = tuple(int(v) for v in np.round((np.asarray(start) - low) / COARSE))
    if not free[seed[1], seed[0]]:
        raise SystemExit("nobody can stand at %s" % (tuple(start),))
    cv2.floodFill(free, None, seed, 100)
    return low, free == 100


def look_up(picture, q, at, cell):
    """Values of `picture` at the points `q`, 0 outside it."""
    c = np.round((q - at) / cell).astype(int)
    ok = ((c >= 0) & (c < picture.shape[::-1])).all(1)
    return np.where(ok, picture[np.clip(c[:, 1], 0, picture.shape[0] - 1), np.clip(c[:, 0], 0, picture.shape[1] - 1)], 0)


def seen_from_behind(at, panels, normals, walls, street):
    """The middles of the panel segments round `at` whose back a disc reaches from the street."""
    corner, size = at - REACH, int(2 * REACH / CELL)
    near = lambda s: np.abs(s.mean(1) - at).max(1) < REACH + np.linalg.norm(s[:, 0] - s[:, 1], axis=1) / 2
    mask = drawn(np.concatenate([panels[near(panels)], walls[near(walls)]]), corner, (size, size), CELL)
    r = int(round(DISC / CELL))
    shut = cv2.dilate(mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r - 1, 2 * r - 1)))
    count, zones = cv2.connectedComponents((shut == 0).astype(np.uint8), connectivity=4)
    grid = np.stack(np.meshgrid(*[np.arange(-REACH + 0.05, REACH, COARSE / 2)] * 2), -1).reshape(-1, 2) + at
    outside = np.zeros(count, bool)
    outside[look_up(zones, grid[look_up(street[1], grid, street[0], COARSE) > 0], corner, CELL)] = True
    outside[0] = False
    middles, looks = [np.zeros((0, 2))], [np.zeros((0, 2))]
    for (a, b), n in zip(panels, normals):
        length = np.linalg.norm(b - a)
        k = np.arange(0.05, length, 0.1)[:, None] / max(length, 1e-9)
        middles.append(a + (b - a) * k)
        looks.append(np.repeat(n[None], len(k), 0))
    middles, looks = np.concatenate(middles), np.concatenate(looks)
    close = np.linalg.norm(middles - at, axis=1) < REACH - 0.5
    return middles[close & outside[look_up(zones, middles - looks * BEHIND, corner, CELL)]]


def open_corners(blocks, walls, start):
    """[(block, x, z, length of panel seen from behind), ...] of {block: triangles}; `walls`: triangles of the map,
    `start`: a point of the street."""
    found = {}
    for y in LEVELS:
        lines, looks, owner = [], [], []
        for name, p in blocks.items():
            s, rows = cut(p, y)
            n = np.cross(p[rows, 1] - p[rows, 0], p[rows, 2] - p[rows, 0])[:, [0, 2]]
            size = np.linalg.norm(n, axis=1)
            keep = size > 1e-9
            lines.append(s[keep])
            looks.append(n[keep] / size[keep, None])
            owner += [name] * int(keep.sum())
        every, looks, owner = np.concatenate(lines), np.concatenate(looks), np.array(owner)
        city = cut(walls, y)[0]
        street = walked(np.concatenate([every, city]), start)
        for name in blocks:
            for at in ends_of(every[owner == name]):
                near = np.abs(every.mean(1) - at).max(1) < REACH + 20
                back = seen_from_behind(at, every[near], looks[near], city, street)
                if len(back):
                    key = next((k for k in found if np.hypot(k[1] - at[0], k[2] - at[1]) < 1.0), None)
                    key = key or (name, round(float(at[0]), 2), round(float(at[1]), 2))
                    found[key] = max(found.get(key, 0), 0.1 * len(back))
    return [(*k, round(v, 1)) for k, v in sorted(found.items())]


def main(argv=None):
    from build import read_nodes
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("blocks", nargs="*")
    ap.add_argument("--fronts", nargs="+", required=True)
    ap.add_argument("--city", nargs="*", default=[])
    ap.add_argument("--street", nargs=2, type=float, default=(-80.0, 600.0), help="a point of the street, x z in m")
    a = ap.parse_args(argv)
    paths = {os.path.basename(f)[:-4]: f for d in a.fronts for f in sorted(glob.glob(os.path.join(d, "*.glb")))}
    blocks = {}
    for name, path in paths.items():
        parts = [n["P"] + n["at"] for n in read_nodes(path) if "Awning" not in n.get("slot", "")]
        blocks[name] = np.concatenate(parts)
    lo = np.min([p.min((0, 1)) for p in blocks.values()], 0) - 5
    hi = np.max([p.max((0, 1)) for p in blocks.values()], 0) + 5
    city, places = {}, {}
    for path in a.city:
        nodes = {}
        for n in read_nodes(path):
            # The cells that photo_blocks/build.py writes lost their place: it is the one they have in backdrop.glb.
            p = n["P"] + (n["at"] if n["at"].any() else places.get(n["name"].replace("_Cleared", ""), n["at"]))
            places.setdefault(n["name"], n["at"])
            nodes.setdefault(n["name"], []).append(p[((p.max(1) > lo) & (p.min(1) < hi)).all(1)])
        city.update(nodes)
    walls = [np.zeros((0, 3, 3))] + [p for parts in city.values() for p in parts]
    found = [f for f in open_corners(blocks, np.concatenate(walls), a.street) if not a.blocks or f[0] in a.blocks]
    for name, x, z, size in found:
        print("%s: open at (%.0f, %.0f), %.1f m of panel seen from behind" % (name, 100 * x, 100 * z, size))
    print("%d open corners" % len(found))
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
