"""Nothing that stops a car may hang over a traffic lane, nor offer it a stair.

  python3 over_lanes.py <map>.lanes.csv [--known "COUR DES ARCHERS"] <package>/*.glb ...

A car that slides finds the road by looking down from 3 m above itself (UGTPAIDriverComponent::
FindGround): whatever is solid and flat above it lifts it there, then the next thing, up to the roof.
Two rules, on the triangles of the meshes that carry collision:
  over      none above a lane, over its whole width, less than CLEAR_M above the road;
  stairs    within REACH_M of a lane, no place with three flat steps or more less than STEP_M apart.
A photographed front has window sills and cornices, so it does have stairs: place_photo_fronts.py puts
it out of reach of that search (object type WorldDynamic); its meshes are not to be given here.
Exit code 1 when a rule is broken elsewhere than on the lanes named by --known.
"""

import argparse
import csv
import json
import os
import sys

import numpy as np

CLEAR_M = 6.0
REACH_M = 6.0
STEP_M = 3.6            # 3 m, and the ride height of a car
CELL = 0.25
ROAD_M = -1.2           # the streets round the square, where a lane gives no height


def read_lanes(path):
    with open(path, encoding="utf-8") as f:
        return [(r["lane_id"], r["name"], float(r["width_m"]),
                 np.array([[float(v) / 100 for v in p.split()[:2]] for p in r["points_ue_cm"].split(";")]))
                for r in csv.DictReader(f)]


def samples(way):
    """Points along a lane, a cell apart, and the direction to its right at each."""
    p, side = [], []
    for a, b in zip(way, way[1:]):
        long = float(np.hypot(*(b - a)))
        if long < 1e-6:
            continue
        t = np.arange(0, long, CELL)[:, None] / long
        p.append(a + (b - a) * t)
        side.append(np.tile([(a[1] - b[1]) / long, (b[0] - a[0]) / long], (len(t), 1)))
    return (np.concatenate(p), np.concatenate(side)) if p else (np.zeros((0, 2)), np.zeros((0, 2)))


class Solid:
    """Heights of the triangles over a point; walls, which have no thickness seen from above, count when
    the point is within half a cell of them."""

    def __init__(self, tris, pitch=4.0):
        self.t, self.pitch, self.cells = np.asarray(tris, float), pitch, {}
        low = np.floor((self.t[:, :, [0, 2]].min(1) - CELL) / pitch).astype(int)
        high = np.floor((self.t[:, :, [0, 2]].max(1) + CELL) / pitch).astype(int)
        for k, (a, b) in enumerate(zip(low, high)):
            for i in range(a[0], b[0] + 1):
                for j in range(a[1], b[1] + 1):
                    self.cells.setdefault((i, j), []).append(k)

    def near(self, q):
        return self.t[self.cells.get(tuple(np.floor(np.asarray(q) / self.pitch).astype(int)), [])]

    def flat(self, q):
        """Heights, from low to high, where a line straight down through q meets a triangle."""
        t = self.near(q)
        a, u, v = t[:, 0], t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
        d = u[:, 0] * v[:, 2] - u[:, 2] * v[:, 0]
        ok = np.abs(d) > 1e-9
        a, u, v, d = a[ok], u[ok], v[ok], d[ok]
        x, z = q[0] - a[:, 0], q[1] - a[:, 2]
        s, w = (x * v[:, 2] - z * v[:, 0]) / d, (u[:, 0] * z - u[:, 2] * x) / d
        hit = (s >= 0) & (w >= 0) & (s + w <= 1)
        return np.sort((a[:, 1] + s * u[:, 1] + w * v[:, 1])[hit])

    def wall(self, q):
        """The lowest height of an upright triangle that passes within half a cell of q, or None."""
        t, best = self.near(q), None
        n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        for tri in t[np.abs(n[:, 1]) < 0.2 * np.linalg.norm(n, axis=1)]:
            g = tri[:, [0, 2]]
            a, b = max(((g[i], g[j]) for i, j in ((0, 1), (1, 2), (2, 0))), key=lambda e: np.hypot(*(e[1] - e[0])))
            along = np.clip(np.dot(q - a, b - a) / max(np.dot(b - a, b - a), 1e-12), 0, 1)
            if np.hypot(*(a + (b - a) * along - q)) <= CELL / 2:
                best = min(best if best is not None else 1e9, tri[:, 1].min())
        return best


def steps(heights, road):
    """How many flat things a car at the road would be lifted onto, one after the other."""
    at, count = road, 0
    while True:
        up = heights[(heights > at + 0.3) & (heights <= at + STEP_M)]
        if not len(up):
            return count
        at, count = up.max(), count + 1


def check(tris, lanes, road=ROAD_M):
    """[(rule, lane id, name, x, z, height or number of steps)], the first place of each lane and rule."""
    out, solid = [], Solid(tris)
    for lane, name, width, way in lanes:
        p, side = samples(way)
        found = {}
        for q, s in zip(p, side):
            for off in np.arange(-REACH_M, REACH_M + 1e-6, CELL):
                at = q + s * off
                if not len(solid.near(at)):
                    continue
                flat = solid.flat(at)
                if abs(off) <= width / 2 and "over" not in found:
                    low = [h for h in (*flat, solid.wall(at)) if h is not None and h < road + CLEAR_M]
                    if low:
                        found["over"] = (*at, min(low))
                if "stairs" not in found and len(flat) > 2:
                    n = steps(flat, road)
                    if n >= 3:
                        found["stairs"] = (*at, n)
            if len(found) == 2:
                break
        out += [(rule, lane, name, *(round(float(v), 1) for v in w)) for rule, w in found.items()]
    return out


def read(path):
    """Triangles of a generated file, metres; the cells of the backdrop stand where their manifest says."""
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "photo_blocks"))
    from build import read_nodes
    at, manifest = np.zeros(3), os.path.join(os.path.dirname(path), "blocks.manifest.json")
    name = os.path.splitext(os.path.basename(path))[0]
    if os.path.exists(manifest):
        with open(manifest, encoding="utf-8") as f:
            m = json.load(f)
        at = next((np.array(c["at_ue_cm"])[[0, 2, 1]] / 100 for c in m["cells"] + m["cleared_cells"] if c["name"] == name), at)
    return np.concatenate([n["P"] + n["at"] + at for n in read_nodes(path)])


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("lanes")
    ap.add_argument("meshes", nargs="+")
    ap.add_argument("--known", nargs="*", default=[], help="streets whose own old buildings already hang over them")
    a = ap.parse_args()
    lanes, bad = read_lanes(a.lanes), 0
    for path in a.meshes:
        for rule, lane, name, x, z, what in check(read(path), lanes):
            known = name in a.known
            bad += not known
            print("%s %s: %s over lane %s, %s, at (%.0f, %.0f), %s" % (
                "known" if known else "BAD", os.path.basename(path), rule, lane, name, x * 100, z * 100, what))
    print("%d meshes, %d lanes, %d bad" % (len(a.meshes), len(lanes), bad))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
