"""Bring the walkways that run through a building back on the pavement.

pedestrians.py lays the ways of a pedestrian street side by side, 6 m apart, from the width that the
road file gives; the walkers then wander over 7.3 m around each. In a street narrower than that the
outer way runs inside the houses: south of the street between rue Edouard-Herriot and rue de la
Republique, 37 m of it, and the walkers with it (seen on foot, 23 December).

Rule, on the ground covered by the buildings of the map: the strip a walkway uses stays GAP_CM away
from them. A strip that only brushes a wall gets narrower, down to NARROW_CM; a walkway whose middle
is too near is also moved across itself, to the side that asks for the shortest move, by MAX_CM at
most and never onto or across a driving lane (where hardly a pavement is left, one walker wide along its edge); beyond, it is left as it is and named. The links between
walkways (crossings, joins) follow the ends they touch, so that no way of the network is cut.

  python3 tools/city/walkways_off_walls.py --map L_City_RueDeLaRepublique [--within x0,y0,x1,y1] [--dry-run]

Run after walkways_off_lanes.py. It rewrites Content/City/Pedestrians/<Map>.walkways.csv, keeps what
it found once in <Map>.walkways.before-walls.csv, always starts from it, and prints one line of
counts. Plain Python: it also runs with the one of the Unreal Editor. --undo gives that file back:
do it before running walkways_off_lanes.py again.
--buildings names the meshes (default: backdrop.glb, shell.glb and landmarks.glb of the zone).
"""

import argparse
import array
import csv
import json
import math
import os
import shutil
import struct

import lane_clear
import walkways_off_lanes as wol

REPO = wol.REPO
GEN = os.path.join(REPO, "assets", "geo", "processed", "presqu-ile", "gen", "rue-de-la-republique")
MESHES = ("backdrop.glb", "shell.glb", "landmarks.glb")
CELL_CM = 25.0
ROOF_CM = 300.0             # what lies lower is a kerb, a basin, a step
GAP_CM = 70.0               # half a walker, and the shop fronts that stand out of the walls
MIDDLE_CM = 150.0           # half of the strip of a walkway that had to move
NARROW_CM = 50.0
THIN_CM, KERB_CM = 45.0, 25.0       # from the wall and from the edge of a lane, on a pavement too thin for the usual gaps
FILE_CM, WALKER_CM = 10.0, 35.0     # hardly a pavement: one behind the other, along the edge of the lane
MAX_CM = 700.0
TRY_CM = 25.0
EVERY_CM = 100.0


def triangles(path):
    """Triangles ((x, y, height) x 3, Unreal cm) of a generated .glb."""
    with open(path, "rb") as f:
        data = f.read()
    size = struct.unpack("<I", data[12:16])[0]
    doc, body = json.loads(data[20:20 + size]), 28 + size

    def read(i):
        a = doc["accessors"][i]
        view = doc["bufferViews"][a["bufferView"]]
        code, n = {5123: "H", 5125: "I", 5126: "f"}[a["componentType"]], {"SCALAR": 1, "VEC3": 3}[a["type"]]
        out, start = array.array(code), body + view.get("byteOffset", 0) + a.get("byteOffset", 0)
        if view.get("byteStride", 0) not in (0, n * out.itemsize):
            raise ValueError("interleaved mesh: " + path)
        out.frombytes(data[start:start + a["count"] * n * out.itemsize])
        return out

    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        ox, oh, oy = node.get("translation", (0.0, 0.0, 0.0))
        for prim in doc["meshes"][node["mesh"]]["primitives"]:
            p, index = read(prim["attributes"]["POSITION"]), read(prim["indices"])
            for k in range(0, len(index), 3):
                yield [((p[3 * i] + ox) * 100.0, (p[3 * i + 2] + oy) * 100.0, (p[3 * i + 1] + oh) * 100.0) for i in index[k:k + 3]]


class Ground:
    """The squares of the plan, CELL_CM wide, that have a building over them."""

    def __init__(self, tris, box):
        self.x0, self.y0 = box[0], box[1]
        self.w, self.h = int((box[2] - box[0]) / CELL_CM) + 1, int((box[3] - box[1]) / CELL_CM) + 1
        self.cells = bytearray(self.w * self.h)
        for t in tris:
            if max(p[2] for p in t) > ROOF_CM:
                self.cover([((p[0] - self.x0) / CELL_CM, (p[1] - self.y0) / CELL_CM) for p in t])

    def cover(self, t):
        low, high = min(p[1] for p in t), max(p[1] for p in t)
        for j in range(max(0, math.ceil(low - 0.5)), min(self.h - 1, math.floor(high - 0.5)) + 1):
            y, cut = j + 0.5, []
            for (ax, ay), (bx, by) in zip(t, t[1:] + t[:1]):
                if (ay > y) != (by > y):
                    cut.append(ax + (bx - ax) * (y - ay) / (by - ay))
            if len(cut) == 2:
                a, b = max(0, math.ceil(min(cut) - 0.5)), min(self.w - 1, math.floor(max(cut) - 0.5))
                if b >= a:
                    self.cells[j * self.w + a:j * self.w + b + 1] = b"\1" * (b - a + 1)

    def built(self, x, y):
        i, j = int((x - self.x0) // CELL_CM), int((y - self.y0) // CELL_CM)
        return 0 <= i < self.w and 0 <= j < self.h and self.cells[j * self.w + i] == 1

    def free(self, x, y, ux, uy, half, gap=GAP_CM):
        """No building across the walkway, half to each side of this place and the gap beyond."""
        n = int((half + gap) / CELL_CM)
        return not any(self.built(x - uy * k * CELL_CM, y + ux * k * CELL_CM) for k in range(-n, n + 1))


def dense(pts):
    """The same line with a point every metre, or so."""
    out = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        n = max(1, round(math.hypot(b[0] - a[0], b[1] - a[1]) / EVERY_CM))
        out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
    return out


def sparse(pts, off=12.0):
    """The line without the points that say nothing (Douglas and Peucker, 12 cm)."""
    (ax, ay), (bx, by) = pts[0], pts[-1]
    size = math.hypot(bx - ax, by - ay)
    far, at = 0.0, 0
    for i, (x, y) in enumerate(pts[1:-1], 1):
        d = abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / size if size > 1.0 else math.hypot(x - ax, y - ay)
        if d > far:
            far, at = d, i
    return sparse(pts[:at + 1], off)[:-1] + sparse(pts[at:], off) if far > off else [pts[0], pts[-1]]


def fitted(pts, half, ground, lanes):
    """(points, half of the strip, longest move) of a walkway; the same when nothing is in the way, None when no side is free."""
    line = dense(pts)
    ways = [wol.heading(line, i) for i in range(len(line))]
    spots = [(x, y, ux, uy) for (x, y), (ux, uy) in zip(line, ways)]
    slim = half
    while slim > NARROW_CM and not all(ground.free(*s, slim) for s in spots):
        slim -= CELL_CM
    slim = max(slim, min(half, NARROW_CM))
    if all(ground.free(*s, slim) for s in spots):
        return pts, slim, 0.0
    best = None
    for want, gap, kerb in ((min(half, MIDDLE_CM), GAP_CM, wol.GAP_CM), (min(half, NARROW_CM), GAP_CM, wol.GAP_CM),
                            (min(half, NARROW_CM), THIN_CM, KERB_CM), (min(half, FILE_CM), WALKER_CM, 0.0)):
        for side in (1.0, -1.0):
            need = []
            for x, y, ux, uy in spots:
                d, was = 0.0, lanes.on(x, y, ux, uy, 0.0)
                while d <= MAX_CM:
                    px, py = x - side * uy * d, y + side * ux * d
                    if d > 0.0 and not was and lanes.on(px, py, ux, uy, kerb):
                        d = MAX_CM                  # the other side of a road is another walkway's
                    elif ground.free(px, py, ux, uy, want, gap):
                        break
                    d += TRY_CM
                need.append(d)
            if max(need) > MAX_CM:
                continue
            need = [max(need[max(0, i - 3):i + 4]) for i in range(len(need))]       # no zigzag along a front
            for i in range(1, len(need)):
                need[i] = max(need[i], need[i - 1] - EVERY_CM * wol.SLOPE)
            for i in range(len(need) - 2, -1, -1):
                need[i] = max(need[i], need[i + 1] - EVERY_CM * wol.SLOPE)
            now = [(x - side * uy * d, y + side * ux * d) for (x, y, ux, uy), d in zip(spots, need)]
            if all(ground.free(*p, *w, want, gap) for p, w in zip(now, ways)) and (best is None or max(need) < best[2]):
                best = sparse(now), want, max(need)
        if best:
            return best
    return None


def clear(rows, ground, lanes, within=None):
    """Rows of a walkways.csv, changed in place. Returns the counts."""
    lanes = wol.Lanes(lanes)
    out = {"walkways": 0, "narrower": 0, "moved": 0, "longest_cm": 0, "left": []}
    ends = {}
    for r in rows:
        if r["kind"] not in wol.WALKED:
            continue
        pts = wol.points(r)
        if within and not all(within[0] <= x <= within[2] and within[1] <= y <= within[3] for x, y in pts):
            continue
        out["walkways"] += 1
        half = 50.0 * float(r["width_m"])
        found = fitted(pts, half, ground, lanes)
        if found is None:
            out["left"].append(int(r["edge_id"]))
            continue
        if found[1] < half:
            r["width_m"] = "%.2f" % (found[1] / 50.0)
            out["narrower"] += 1
        if found[2] > 0.0:
            r["points_ue_cm"] = wol.text(found[0])
            out["moved"] += 1
            out["longest_cm"] = max(out["longest_cm"], round(found[2]))
            ends[r["node_a"]], ends[r["node_b"]] = found[0][0], found[0][-1]
    for r in rows:
        if r["kind"] not in wol.WALKED and (r["node_a"] in ends or r["node_b"] in ends):
            pts = wol.points(r)
            pts[0], pts[-1] = ends.get(r["node_a"], pts[0]), ends.get(r["node_b"], pts[-1])
            r["points_ue_cm"] = wol.text(pts)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--map", required=True, help="the generated map, whose name the city data carry")
    ap.add_argument("--content", default=os.path.join(REPO, "GranTheftPraline", "Content", "City"))
    ap.add_argument("--buildings", nargs="+", default=[os.path.join(GEN, m) for m in MESHES])
    ap.add_argument("--within", type=lambda v: [float(c) for c in v.split(",")], help="x0,y0,x1,y1 in Unreal cm")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--undo", action="store_true")
    a = ap.parse_args()
    path = os.path.join(a.content, "Pedestrians", a.map + ".walkways.csv")
    first = os.path.join(a.content, "Pedestrians", a.map + ".walkways.before-walls.csv")
    source = first if os.path.isfile(first) else path
    if a.undo:
        if source == first:
            shutil.copyfile(first, path)
            os.remove(first)
        print("walkways off the walls: undone")
        return
    with open(source, newline="", encoding="utf-8") as f:
        table = csv.DictReader(f)
        rows, names = list(table), table.fieldnames
    every = [p for r in rows for p in wol.points(r)]
    box = a.within or [f(p[k] for p in every) for f, k in ((min, 0), (min, 1), (max, 0), (max, 1))]
    margin = MAX_CM + 1000.0
    ground = Ground((t for m in a.buildings for t in triangles(m)),
                    (box[0] - margin, box[1] - margin, box[2] + margin, box[3] + margin))
    lanes = lane_clear.read_lanes(os.path.join(a.content, "Traffic", a.map + ".lanes.csv"))
    counts = clear(rows, ground, lanes, a.within)
    if not a.dry_run:
        if source == path:
            shutil.copyfile(path, first)
        with open(path + ".new", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, names)
            w.writeheader()
            w.writerows(rows)
        os.replace(path + ".new", path)
    print("walkways off the walls: " + json.dumps(counts))


if __name__ == "__main__":
    main()
