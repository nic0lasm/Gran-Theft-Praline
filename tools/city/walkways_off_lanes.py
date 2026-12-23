"""Move the walkways that run on a driving lane beside it.

pedestrians.py puts a walkway on each side of every road, from that road alone. Where two roads run
side by side (the north of place Bellecour: a carriageway and the path along the esplanade), the
walkway of one falls on the lanes of the other, and the passers-by walk in the middle of the cars.

Rule: a walkway that runs along a lane stays GAP_CM away from its edge. A point nearer than that is
moved across the walkway, to the side that asks for the shortest move for the whole walkway, by
MAX_CM at most; beyond, the walkway is left as it is and counted. What crosses a lane is not
touched. The links between walkways (crossings, joins) follow the ends they touch, so that no way
of the network is cut.

  python3 tools/city/walkways_off_lanes.py --map L_City_RueDeLaRepublique [--within x0,y0,x1,y1] [--dry-run]

--within (Unreal cm) keeps to the walkways that lie there: the rule knows the lanes, not the walls,
and a narrow street needs a look at the plan first. Checked on the buildings of OpenStreetMap, no
walkway enters one more than before: place Bellecour and its loop, -5400,33400,31300,63000.

It rewrites Content/City/Pedestrians/<Map>.walkways.csv, keeps the first state once in
<Map>.walkways.before-lanes.csv, always starts from it, and prints one line of counts. Plain
Python: it also runs with the one of the Unreal Editor. --undo gives the first state back.
"""

import argparse
import csv
import json
import math
import os
import shutil

import lane_clear

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
GAP_CM = 125.0              # pedestrians.SIDEWALK_GAP_M: the kerb and half a walker
MAX_CM = 700.0
TRY_CM = 25.0
ALONG = 0.8                 # cosine: less than 37 degrees from the lane is along it
SLOPE = 0.5                 # a walkway leaves its line by half a metre a metre at most
CELL_CM = 1000.0
WALKED = ("0", "1")         # sidewalk, pedestrian street; the rest are links


class Lanes:
    """The lanes as short pieces, by squares of the plan."""

    def __init__(self, lanes):
        self.cells = {}
        for lane in lanes:
            half = lane["width_cm"] / 2.0
            for (ax, ay, _), (bx, by, _) in zip(lane["points"], lane["points"][1:]):
                n = max(1, int(math.hypot(bx - ax, by - ay) / CELL_CM) + 1)
                for k in range(n):
                    p = (ax + (bx - ax) * k / n, ay + (by - ay) * k / n)
                    q = (ax + (bx - ax) * (k + 1) / n, ay + (by - ay) * (k + 1) / n)
                    if p != q:
                        key = (int((p[0] + q[0]) / 2 // CELL_CM), int((p[1] + q[1]) / 2 // CELL_CM))
                        self.cells.setdefault(key, []).append((p, q, half))

    def on(self, x, y, ux, uy, gap=GAP_CM):
        """Is this place, walked along (ux, uy), on a lane that runs the same way or too near it?"""
        cx, cy = int(x // CELL_CM), int(y // CELL_CM)
        for i in range(cx - 2, cx + 3):
            for j in range(cy - 2, cy + 3):
                for (ax, ay), (bx, by), half in self.cells.get((i, j), ()):
                    dx, dy = bx - ax, by - ay
                    size = math.hypot(dx, dy)
                    if abs(dx * ux + dy * uy) < ALONG * size:
                        continue
                    t = ((x - ax) * dx + (y - ay) * dy) / (size * size)
                    if -0.05 <= t <= 1.05 and math.hypot(x - ax - t * dx, y - ay - t * dy) < half + gap - 1.0:
                        return True
        return False


def heading(pts, i):
    a, b = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]
    size = math.hypot(b[0] - a[0], b[1] - a[1]) or 1.0
    return (b[0] - a[0]) / size, (b[1] - a[1]) / size


def moved(pts, lanes):
    """The walkway beside the lanes: (points, longest move), the same points when nothing is in the
    way, None when no side is free within MAX_CM."""
    ways = [heading(pts, i) for i in range(len(pts))]
    if not any(lanes.on(x, y, *w) for (x, y), w in zip(pts, ways)):
        return pts, 0.0
    best = None
    for side in (1.0, -1.0):
        need = []
        for (x, y), (ux, uy) in zip(pts, ways):
            d = 0.0
            while d <= MAX_CM and lanes.on(x - side * uy * d, y + side * ux * d, ux, uy):
                d += TRY_CM
            need.append(d)
        if max(need) > MAX_CM:
            continue
        steps = [math.hypot(b[0] - a[0], b[1] - a[1]) * SLOPE for a, b in zip(pts, pts[1:])]
        for i, s in enumerate(steps):
            need[i + 1] = max(need[i + 1], need[i] - s)
        for i in range(len(steps) - 1, -1, -1):
            need[i] = max(need[i], need[i + 1] - steps[i])
        if best is None or max(need) < best[1]:
            best = ([(x - side * uy * d, y + side * ux * d) for (x, y), (ux, uy), d in zip(pts, ways, need)], max(need))
    return best


def points(row):
    return [tuple(float(c) for c in p.split()[:2]) for p in row["points_ue_cm"].split(";")]


def text(pts):
    return ";".join("%.0f %.0f" % p for p in pts)


def clear(rows, lanes, within=None):
    """Rows of a walkways.csv, changed in place. Returns the counts."""
    lanes = Lanes(lanes)
    out = {"walkways": 0, "moved": 0, "longest_cm": 0, "left": []}
    ends = {}
    for r in rows:
        if r["kind"] not in WALKED:
            continue
        if within and not all(within[0] <= x <= within[2] and within[1] <= y <= within[3] for x, y in points(r)):
            continue
        out["walkways"] += 1
        found = moved(points(r), lanes)
        if found is None:
            out["left"].append(int(r["edge_id"]))
        elif found[1] > 0.0:
            r["points_ue_cm"] = text(found[0])
            out["moved"] += 1
            out["longest_cm"] = max(out["longest_cm"], round(found[1]))
            ends[r["node_a"]], ends[r["node_b"]] = found[0][0], found[0][-1]
    for r in rows:
        if r["kind"] not in WALKED and (r["node_a"] in ends or r["node_b"] in ends):
            pts = points(r)
            pts[0], pts[-1] = ends.get(r["node_a"], pts[0]), ends.get(r["node_b"], pts[-1])
            r["points_ue_cm"] = text(pts)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--map", required=True, help="the generated map, whose name the city data carry")
    ap.add_argument("--content", default=os.path.join(REPO, "GranTheftPraline", "Content", "City"))
    ap.add_argument("--within", type=lambda v: [float(c) for c in v.split(",")], help="x0,y0,x1,y1 in Unreal cm")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--undo", action="store_true")
    a = ap.parse_args()
    path = os.path.join(a.content, "Pedestrians", a.map + ".walkways.csv")
    first = os.path.join(a.content, "Pedestrians", a.map + ".walkways.before-lanes.csv")
    source = first if os.path.isfile(first) else path
    if a.undo:
        if source == first:
            shutil.copyfile(first, path)
        print("walkways off the lanes: undone")
        return
    with open(source, newline="", encoding="utf-8") as f:
        table = csv.DictReader(f)
        rows, names = list(table), table.fieldnames
    counts = clear(rows, lane_clear.read_lanes(os.path.join(a.content, "Traffic", a.map + ".lanes.csv")), a.within)
    if not a.dry_run:
        if source == path:
            shutil.copyfile(path, first)
        with open(path + ".new", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, names)
            w.writeheader()
            w.writerows(rows)
        os.replace(path + ".new", path)
    print("walkways off the lanes: " + json.dumps(counts))


if __name__ == "__main__":
    main()
