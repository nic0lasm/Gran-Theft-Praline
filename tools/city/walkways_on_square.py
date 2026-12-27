"""Give place Bellecour its walkways: the city file has none on the square, so nobody walks there.

The road file knows streets, not a square of 300 m by 200 m without a road: west of x = -13000 the game
found no walkway at all, and the west half of the square stayed empty (seen on 24 December).

square_walks.json holds the lines: the crossings of the red ground from rue de la Republique and the metro
to the streets of the west and of the south, the pavements along the houses on the four sides, the
promenades by the gardens, the way round Louis XIV and round the wheel. They were drawn clear of the
trees, benches, lamps, hedges, basins, pavilions, kiosks and lanes (their places stay out of Git);
--check measures that again from the files of the PC.

  python3 tools/city/walkways_on_square.py --map L_City_RueDeLaRepublique [--dry-run]
  python3 tools/city/walkways_on_square.py --map L_City_RueDeLaRepublique --check --square <place-bellecour> --ground <sol-bellecour-2>

Run after walkways_off_walls.py. It adds rows to Content/City/Pedestrians/<Map>.walkways.csv, keeps what
it found once in <Map>.walkways.before-square.csv, always starts from it, and prints one line of counts.
--undo gives that file back: do it before running walkways_off_lanes.py or walkways_off_walls.py again.
The heights are not in the file: the game looks for the ground under each walker. Plain Python.
"""

import argparse
import csv
import json
import math
import os
import shutil

import lane_clear
import walkways_off_lanes as wol
import walkways_off_walls as walls

HERE = os.path.dirname(os.path.abspath(__file__))
JOIN_CM = 300.0             # an end of the city's walkways is looked for that near
BODY_CM = 30.0              # half a walker, beside the strip he may wander over
FADE_CM = 300.0
SPACING_CM = 250.0          # the game puts one person every so many cm (GTPCrowd.h, PlaceSpacing)
NEAR_CM, FAR_CM = 2500.0, 12000.0       # and only between these distances from the player
LOW_CM, HIGH_CM = 12.0, 230.0           # what a walker bumps into, above the ground
# half the width of what stands on the square, cm; anything else that stops somebody: OTHER_CM
SIZES = {"W1-01": 95, "W1-04": 30, "W1-07": 40, "W1-12": 70, "W1-13": 60, "W1-17": 0, "W1-18": 60, "W1-21": 230, "W1-27": 30,
         "W1-31": 130, "W1-34": 50, "W1-35": 40, "W1-36": 40, "W1-38": 60, "W1-40": 50, "W14-63": 45, "W14-64": 35}
OTHER_CM, HEDGE_CM = 50.0, 35.0


def ends(rows):
    """Where each node of the file stands."""
    out = {}
    for r in rows:
        pts = wol.points(r)
        out[r["node_a"]], out[r["node_b"]] = pts[0], pts[-1]
    return out


def split(rows, x, y, edge, node):
    """Opens the walkway that passes within JOIN_CM there (pedestrians.py --join no longer ends it at that
    place): the row is cut in two at a new node. Returns where, None when there is no such walkway."""
    best = None
    for r in rows:
        if r["kind"] in wol.WALKED:
            pts = wol.points(r)
            for i, (a, b) in enumerate(zip(pts, pts[1:])):
                d = off((x, y), a, b)
                if d <= JOIN_CM and (best is None or d < best[0]):
                    dx, dy = b[0] - a[0], b[1] - a[1]
                    t = min(1.0, max(0.0, ((x - a[0]) * dx + (y - a[1]) * dy) / ((dx * dx + dy * dy) or 1.0)))
                    best = d, r, pts, i, (round(a[0] + t * dx), round(a[1] + t * dy))
    if best is None:
        return None
    _, r, pts, i, at = best
    rows.append(dict(r, edge_id=str(edge), node_a=str(node), points_ue_cm=wol.text([at] + pts[i + 1:])))
    r["node_b"], r["points_ue_cm"] = str(node), wol.text(pts[:i + 1] + [at])
    return at


def add(rows, spec):
    """(new rows, names of the ends of the city that were not found). A walkway of rows may be cut in two."""
    known = ends(rows)
    edge = max([int(r["edge_id"]) for r in rows], default=-1) + 1
    node = max([int(k) for k in known], default=-1) + 1
    ids, at, lost = {}, {}, []
    for name, (x, y) in spec["join"].items():
        near = min(known, key=lambda k: math.dist(known[k], (x, y)), default=None)
        if near is not None and math.dist(known[near], (x, y)) <= JOIN_CM:
            ids[name], at[name] = near, known[near]
        else:
            found = split(rows, x, y, edge, node)
            if found:
                ids[name], at[name] = str(node), found
                edge, node = edge + 1, node + 1
            else:
                lost.append(name)
    for name, (x, y) in {**spec["nodes"], **{n: spec["join"][n] for n in lost}}.items():
        ids[name], at[name] = str(node), (x, y)
        node += 1
    out = []
    for w in spec["walks"]:
        a, b = w["ends"]
        pts = [at[a], *map(tuple, w["by"]), at[b]]
        out.append(dict(edge_id=str(edge), road_id="", kind=str(w["kind"]), node_a=ids[a], node_b=ids[b],
                        width_m="%.2f" % w["width_m"], points_ue_cm=wol.text(pts)))
        edge += 1
    return out, lost


def length(rows):
    """Metres on which the game puts people: pavements and pedestrian ways, no crossing."""
    return sum(math.dist(a, b) for r in rows if r["kind"] in wol.WALKED for p in [wol.points(r)] for a, b in zip(p, p[1:])) / 100.0


def room(rows, x, y):
    """How many people the game can put round a player who stands there."""
    total = 0.0
    for r in rows:
        if r["kind"] in wol.WALKED:
            line = walls.dense(wol.points(r))
            for a, b in zip(line, line[1:]):
                if NEAR_CM < math.hypot((a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - y) < FAR_CM:
                    total += math.dist(a, b)
    return int(total / SPACING_CM)


def connected(rows):
    """How many separate networks the rows make."""
    up = {}

    def root(k):
        while up.setdefault(k, k) != k:
            k = up[k]
        return k

    for r in rows:
        up[root(r["node_a"])] = root(r["node_b"])
    return len({root(k) for k in list(up)})


def off(p, a, b):
    """From a point to a segment."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    t = min(1.0, max(0.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / ((dx * dx + dy * dy) or 1.0)))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


class Things:
    """What stands on the square: round things by their place, the rest by the squares of the plan it covers."""

    def __init__(self, box):
        self.round, self.solid = [], walls.Ground((), box)

    def triangles(self, tris, low=LOW_CM, high=HIGH_CM, dx=0.0, dy=0.0, yaw=0.0):
        c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
        g = self.solid
        for t in tris:
            if max(p[2] for p in t) > low and min(p[2] for p in t) < high:
                flat = [(x * c - y * s + dx, x * s + y * c + dy) for x, y, _ in t]
                for a, b in zip(flat, flat[1:] + flat[:1]):         # a wall seen from above is a line
                    n = int(math.dist(a, b) / walls.CELL_CM) + 1
                    for k in range(n + 1):
                        i, j = (int((a[m] + (b[m] - a[m]) * k / n - o) // walls.CELL_CM) for m, o in ((0, g.x0), (1, g.y0)))
                        if 0 <= i < g.w and 0 <= j < g.h:
                            g.cells[j * g.w + i] = 1
                g.cover([((x - g.x0) / walls.CELL_CM, (y - g.y0) / walls.CELL_CM) for x, y in flat])

    def hits(self, row):
        """The first thing on the strip of a walkway, None when it is free."""
        line, half = walls.dense(wol.points(row)), 50.0 * float(row["width_m"])
        run = [0.0]
        for a, b in zip(line, line[1:]):
            run.append(run[-1] + math.dist(a, b))
        # walkers come back to the middle of the strip over the last metres of a walkway (GTPWalkLogic.h, EdgeFade)
        wide = [half * min(1.0, s / FADE_CM, (run[-1] - s) / FADE_CM) for s in run]
        for name, x, y, r in self.round:
            for a, b, h in zip(line, line[1:], map(max, wide, wide[1:])):
                if off((x, y), a, b) < h + r + BODY_CM:
                    return "%s at %d, %d" % (name, x, y)
        for i, (x, y) in enumerate(line):
            if not self.solid.free(x, y, *wol.heading(line, i), wide[i], BODY_CM):
                return "a wall at %d, %d" % (x, y)
        return None


def standing(gen, square, ground, buildings, box):
    """Everything that the files of the PC put on the square."""
    out = Things(box)
    with open(os.path.join(square, "square.manifest.json"), encoding="utf-8") as f:
        kit = json.load(f)
    gone = [(r["x"], r["y"]) for r in kit["remove"]]
    places = []
    for name in ("props", "route", "details"):
        with open(os.path.join(gen, name + "_placement.csv"), newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                x, y = float(r["ue_x"]), float(r["ue_y"])
                if r.get("collision") != "false" and not any(math.dist((x, y), g) < 50.0 for g in gone):
                    places.append((r["catalog_id"], x, y))
    places += [(i["id"], a[0], a[1]) for i in kit["instances"] for a in i["at"]]
    out.round = [(n, x, y, SIZES.get(n, OTHER_CM)) for n, x, y in places
                 if SIZES.get(n, OTHER_CM) and box[0] < x < box[2] and box[1] < y < box[3]]
    for m in kit["meshes"]:
        if m["solid"]:
            tris = list(walls.triangles(os.path.join(square, m["name"] + ".glb")))
            for x, y, _, yaw, *_ in m["at_ue_cm"]:
                out.triangles(tris, dx=x, dy=y, yaw=yaw)
    with open(os.path.join(ground, "ground.manifest.json"), encoding="utf-8") as f:
        lawn = json.load(f)
    for x, y, _, yaw, long, *_ in lawn["hedges"]:
        c, s = math.cos(math.radians(yaw)) * long / 2, math.sin(math.radians(yaw)) * long / 2
        out.round += [("hedge", x + c * k, y + s * k, HEDGE_CM) for k in (-1.0, -0.5, 0.0, 0.5, 1.0)]
    for b in lawn["basins"]:
        out.triangles(walls.triangles(os.path.join(ground, b["name"] + ".glb")), low=-1e9, high=1e9)
    for path in buildings:
        out.triangles(walls.triangles(path), low=150.0, high=1e9)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--map", required=True, help="the generated map, whose name the city data carry")
    ap.add_argument("--content", default=os.path.join(wol.REPO, "GranTheftPraline", "Content", "City"))
    ap.add_argument("--walks", default=os.path.join(HERE, "square_walks.json"))
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--undo", action="store_true")
    ap.add_argument("--check", action="store_true", help="measure the lines against what stands there; changes nothing")
    ap.add_argument("--gen", default=walls.GEN)
    ap.add_argument("--square", help="the folder that place_square_set.py imported")
    ap.add_argument("--ground", help="the folder that place_square_ground.py imported")
    ap.add_argument("--buildings", nargs="+", help="default: the meshes of the zone")
    a = ap.parse_args()
    path = os.path.join(a.content, "Pedestrians", a.map + ".walkways.csv")
    first = os.path.join(a.content, "Pedestrians", a.map + ".walkways.before-square.csv")
    source = first if os.path.isfile(first) else path
    if a.undo:
        if source == first:
            shutil.copyfile(first, path)
            os.remove(first)
        print("walkways on the square: undone")
        return 0
    with open(source, newline="", encoding="utf-8") as f:
        table = csv.DictReader(f)
        rows, names = list(table), table.fieldnames
    with open(a.walks, encoding="utf-8") as f:
        spec = json.load(f)
    networks = connected(rows)
    new, lost = add(rows, spec)
    if a.check:
        if not (a.square and a.ground):
            ap.error("--check needs --square and --ground")
        every = [p for r in new for p in wol.points(r)]
        box = [f(p[k] for p in every) + d for f, k, d in ((min, 0, -2000), (min, 1, -2000), (max, 0, 2000), (max, 1, 2000))]
        things = standing(a.gen, a.square, a.ground, a.buildings or [os.path.join(a.gen, m) for m in walls.MESHES], box)
        lanes = wol.Lanes(lane_clear.read_lanes(os.path.join(a.content, "Traffic", a.map + ".lanes.csv")))
        bad = []
        for r, w in zip(new, spec["walks"]):
            line = walls.dense(wol.points(r))
            hit = things.hits(r) or (r["kind"] in wol.WALKED and any(lanes.on(*p, *wol.heading(line, i), 0.0) for i, p in enumerate(line[2:-2], 2)) and "a lane")
            if hit:
                bad.append("%s %s: %s" % (w["name"], "-".join(w["ends"]), hit))
        print("walkways on the square, check: " + json.dumps({"walks": len(new), "things": len(things.round), "bad": bad}))
        return 1 if bad or lost else 0
    if not a.dry_run:
        if source == path:
            shutil.copyfile(path, first)
        with open(path + ".new", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, names, restval="0")
            w.writeheader()
            w.writerows(rows + new)
        os.replace(path + ".new", path)
    print("walkways on the square: " + json.dumps({
        "walks": len(new), "crossings": sum(r["kind"] == "2" for r in new), "metres": round(length(new)), "networks_before": networks,
        "networks": connected(rows + new), "not_joined": lost,
        "people_west": room(rows + new, -20000.0, 58000.0), "people_middle": room(rows + new, -9000.0, 60000.0)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
