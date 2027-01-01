"""Open a street to the cars and to the passers-by: lanes and pavements added to the files of the city.

traffic.py and pedestrians.py only know the streets near the generated buildings. A street that gets its real
fronts later (tools/city/photo_fronts) has neither: nobody drives nor walks there. street_ways/<name>.json
names the roads to open (ends of the ids of the BD TOPO road file), in their real direction, and what
each of them gets.

  python3 tools/city/street_ways.py make rue-de-brest --roads roads.geojson --gen <gen folder> \\
      --fronts <folder of the built fronts> --content <Content/City> --map <Map> --out ways.json
  python3 tools/city/street_ways.py apply ways.json --map <Map> [--content <Content/City>] [--dry-run | --undo]

make measures the walls on both sides of every road (volumes of the map and photographed fronts) and lays
- one lane per road, moved aside by "aside" where bicycle stands or a kiosk are in the way, and its links:
  a lane goes on into every lane that leaves the end of its road, those of the city included;
- a pavement along each wall, as near as the things that stand there allow, the walk round each corner,
  and a crossing at each end of a road; "middle": a single walk in a street without a pavement;
- the "place" to park in front of a door, free of everything;
- the cars "parked" along a kerb: one every so many metres of a line, some places left empty.
It stops if a lane ends nowhere, if a lane or a walk touches a wall or a thing.
apply adds the rows to Traffic/<Map>.lanes.csv, Pedestrians/<Map>.walkways.csv and Traffic/<Map>.parking.csv, after all the other
tools (walkways_trim.py is the last). It keeps what it found once in <file>.before-<name>.csv, always
starts from it, and prints one line of counts. --undo gives the files back.
ways.json is made from IGN data: it travels with the textures, never in Git. apply is plain Python.
"""

import argparse
import csv
import json
import math
import os
import shutil

import walkways_off_lanes as wol

HERE = os.path.dirname(os.path.abspath(__file__))
STEP = 3.0                  # m between two points of a line
REACH = 12.0                # a wall is looked for that far
WALL_GAP = (1.2, 1.0, 1.45, 0.85, 1.7, 1.95, 2.3, 2.7)        # middle of the walk to the wall: the first that is free
WALK_WIDTH = 1.0            # the walkers wander over it
BODY = 0.3                  # half a walker
CAR = 1.0                   # half a car, mirrors included
KERB = 0.5                  # lane edge to the middle of a walk, at least
LONG = 13.0                 # no walk across a whole junction
JOIN = 7.0                  # an end of the city's walkways is looked for that near
SIZES = {"W1-01": 0.95, "W1-04": 0.3, "W1-07": 0.4, "W1-08": 0.4, "W1-12": 0.55, "W1-13": 0.6, "W1-17": 0.0, "W1-18": 0.6,
         "W1-21": 2.3, "W1-27": 0.3, "W1-31": 1.1, "W14-63": 0.45, "W14-64": 0.35}


def sub(a, b):
    return a[0] - b[0], a[1] - b[1]


def unit(a, b):
    d = math.dist(a, b) or 1.0
    return (b[0] - a[0]) / d, (b[1] - a[1]) / d


def off(p, a, b):
    """From a point to a segment."""
    dx, dy = sub(b, a)
    t = min(1.0, max(0.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / ((dx * dx + dy * dy) or 1.0)))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def ray(walls, p, d):
    """Distance to the first wall from p along d, REACH when there is none."""
    best = REACH
    for ax, ay, bx, by in walls:
        ex, ey = bx - ax, by - ay
        den = d[0] * ey - d[1] * ex
        if abs(den) > 1e-9:
            t = ((ax - p[0]) * ey - (ay - p[1]) * ex) / den
            s = ((ax - p[0]) * d[1] - (ay - p[1]) * d[0]) / den
            if 0.0 < t < best and -1e-6 <= s <= 1 + 1e-6:
                best = t
    return best


def dense(pts, step=STEP):
    out = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        n = max(1, round(math.dist(a, b) / step))
        out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
    return out


def cut(pts, a, b):
    """The line between a and b metres from its start."""
    out, run = [], 0.0
    for p, q in zip(pts, pts[1:]):
        d = math.dist(p, q)
        for m in (a, b):
            if run < m < run + d:
                out.append((m, (p[0] + (q[0] - p[0]) * (m - run) / d, p[1] + (q[1] - p[1]) * (m - run) / d)))
        out.append((run, p))
        run += d
    out.append((run, pts[-1]))
    return [p for m, p in sorted(out) if a <= m <= b]


def fewer(pts, tol=0.05):
    """The same line with the points it needs."""
    if len(pts) < 3:
        return pts
    i = max(range(1, len(pts) - 1), key=lambda k: off(pts[k], pts[0], pts[-1]))
    if off(pts[i], pts[0], pts[-1]) < tol:
        return [pts[0], pts[-1]]
    return fewer(pts[:i + 1], tol)[:-1] + fewer(pts[i:], tol)


def crosses(a, b, c, d):
    side = lambda p, q, r: (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    return side(a, b, c) * side(a, b, d) < 0 and side(c, d, a) * side(c, d, b) < 0


def touches(pts, half, walls, things):
    """What a strip of that half width runs into: its name and the place, None when it is free."""
    for a, b in zip(pts, pts[1:]):
        for w in walls:
            c, d = (w[0], w[1]), (w[2], w[3])
            if min(off(a, c, d), off(b, c, d), off(c, a, b), off(d, a, b)) < half or crosses(a, b, c, d):
                return "a wall at %.1f, %.1f" % a
        for name, x, y, r in things:
            if off((x, y), a, b) < half + r:
                return "%s at %.1f, %.1f" % (name, x, y)
    return None


def sides(line, walls, things, half):
    """The two pavements of a road, [left, right] seen along the line: points where there is a wall, at the place
    nearest to WALL_GAP[0] where nothing stands."""
    out, near = [], 3
    for s in (-1.0, 1.0):
        pts, ways = [], []
        for i, p in enumerate(line):
            t = unit(line[max(0, i - 1)], line[min(len(line) - 1, i + 1)])
            n = (-t[1] * s, t[0] * s)
            ways.append((n, ray(walls, p, n)))
        need = []
        for i, (p, (n, wall)) in enumerate(zip(line, ways)):
            if wall >= REACH - 0.01:
                need.append(None)
                continue
            wall = min(w for _, w in ways[max(0, i - near):i + near + 1])         # a shop front is not flat
            for gap in WALL_GAP:
                d = wall - gap
                q = (p[0] + n[0] * d, p[1] + n[1] * d)
                if d >= half + KERB and not any(math.dist(q, (x, y)) < WALK_WIDTH / 2 + r + 0.1 for _, x, y, r in things):
                    break
            else:
                gap = WALL_GAP[0]
            need.append((wall, gap))
        for i, (p, (n, _)) in enumerate(zip(line, ways)):
            if need[i] is None:
                continue
            some = [v for v in need[max(0, i - near):i + near + 1] if v]
            wall = min(sum(v[0] for v in some) / len(some), need[i][0] + 0.1)
            odd = [v[1] for v in need[max(0, i - 5):i + 6] if v and v[1] != WALL_GAP[0]]        # round a thing: in time
            d = max(half + KERB, wall - max(odd, key=WALL_GAP.index, default=WALL_GAP[0]))
            pts.append((p[0] + n[0] * d, p[1] + n[1] * d))
        while len(pts) > 1 and touches(pts[:2], WALK_WIDTH / 2, walls, things):        # the cut corner of a house
            pts = pts[1:]
        while len(pts) > 1 and touches(pts[-2:], WALK_WIDTH / 2, walls, things):
            pts = pts[:-1]
        out.append(pts)
    return out


def build(spec, roads, walls, things, lanes, walks):
    """The rows to add, in metres. lanes and walks are the rows of the city."""
    def road(end):
        found = [r for r in roads if r["id"].endswith(end)]
        if len(found) != 1:
            raise SystemExit("%d roads end with %s" % (len(found), end))
        s = spec["roads"][end]
        return cut(found[0]["pts"][::-1] if s.get("back") else found[0]["pts"], *s.get("only", (0.0, 1e9)))

    node = lambda p: (round(p[0], 1), round(p[1], 1))
    lines = {k: road(k) for k in spec["roads"]}
    out = dict(lanes=[], links=[], walks=[], nodes={}, problems=[])
    here = {r["lane_id"]: [(x / 100, y / 100) for x, y in wol.points(r)] for r in lanes}
    junction = max([int(r[k]) for r in lanes for k in ("from_junction", "to_junction")], default=-1) + 1
    meets = {}
    for k, pts in lines.items():
        if spec["roads"][k].get("lane", True):
            meets.setdefault(node(pts[0]), []).append(k)
            meets.setdefault(node(pts[-1]), []).append(k)
    number = {}
    for p, ks in sorted(meets.items()):
        if len(ks) > 2:
            number[p] = junction + len(number)
    ids = {k: "+%d" % i for i, k in enumerate(k for k in lines if spec["roads"][k].get("lane", True))}
    drawn = {}
    for k in ids:
        aside, pts = spec["roads"][k].get("aside", 0.0), dense(lines[k])
        line = []
        for i, p in enumerate(pts):
            t = unit(pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)])
            f = min(1.0, math.dist(p, pts[0]) / 9.0, math.dist(p, pts[-1]) / 9.0)       # back in line at both ends
            line.append((p[0] - t[1] * aside * f, p[1] + t[0] * aside * f))
        drawn[k] = line
    for k, line in drawn.items():
        start, end = node(lines[k][0]), node(lines[k][-1])
        ahead = unit(line[-2], line[-1])
        nexts = [ids[j] for j in ids if j != k and node(lines[j][0]) == end]
        for i, pts in here.items():
            way = unit(pts[0], pts[1])
            if math.dist(pts[0], line[-1]) < 2.6 and way[0] * ahead[0] + way[1] * ahead[1] > -0.7:
                nexts.append(i)
        if not nexts:
            out["problems"].append("lane %s ends nowhere" % k)
        s = spec["roads"][k]
        out["lanes"].append(dict(id=ids[k], name=s["name"], speed=spec["speed"], width=spec["width"], points=line, next=nexts,
                                 junctions=[number.get(start, -1), number.get(end, -1)]))
        for i, pts in here.items():         # lanes of the city that now go on
            way, first = unit(pts[-2], pts[-1]), unit(line[0], line[1])
            if math.dist(pts[-1], line[0]) < 2.6 and way[0] * first[0] + way[1] * first[1] > -0.7:
                out["links"].append([i, ids[k], number.get(start, -1)])
        hit = touches(line, CAR, walls, things)
        if hit:
            out["problems"].append("lane %s: %s" % (k, hit))
    half, place, parked = spec["width"] / 2, spec.get("place"), []
    if place:
        parked = [("place", *p, place["width"] / 2) for p in dense([tuple(p) for p in place["ends"]], 0.5)]
    ends, count = [], 0

    def add(kind, a, b, pts, width=WALK_WIDTH):
        out["walks"].append(dict(kind=kind, a=a, b=b, width=width, points=fewer(pts)))

    def name(p):
        nonlocal count
        count += 1
        out["nodes"]["n%d" % count] = p
        return "n%d" % count

    for k, pts in lines.items():
        s = spec["roads"][k]
        line = drawn.get(k) or dense(pts)
        if s.get("middle"):
            mid = []
            for i, p in enumerate(line):
                t = unit(line[max(0, i - 1)], line[min(len(line) - 1, i + 1)])
                a, b = (ray(walls, p, (-t[1] * g, t[0] * g)) for g in (1.0, -1.0))
                if max(a, b) < REACH - 0.01:
                    mid.append((p[0] - t[1] * (a - b) / 2, p[1] + t[0] * (a - b) / 2))
            made = [mid]
        else:
            made = sides(dense(line, 1.0), walls, things + parked, half if k in drawn else 0.0)
        for side, run in enumerate(made):
            if len(run) < 2:
                continue
            hit = touches(run, WALK_WIDTH / 2, walls, things)
            if hit:
                out["problems"].append("walk %s %d: %s" % (k, side, hit))
            a, b = name(run[0]), name(run[-1])
            add(1 if s.get("middle") else 0, a, b, run)
            ends += [(node(pts[0]), k, a), (node(pts[-1]), k, b)]
    for p in sorted({e[0] for e in ends}):          # round every junction
        ring = sorted((math.atan2(out["nodes"][n][1] - p[1], out["nodes"][n][0] - p[0]), k, n) for q, k, n in ends if q == p)
        for (_, k, a), (_, j, b) in zip(ring, ring[1:] + ring[:1]):
            if a != b and not any({w["a"], w["b"]} == {a, b} for w in out["walks"]):
                pa, pb = out["nodes"][a], out["nodes"][b]
                if k != j and math.dist(pa, pb) > LONG:
                    continue
                add(3 if k == j or touches([pa, pb], 0.1, walls, ()) is None and
                    any(crosses(pa, pb, c, d) for q in drawn.values() for c, d in zip(q, q[1:])) else 0, a, b, [pa, pb], 1.6)
    city = {}
    for r in walks:
        pts = [(x / 100, y / 100) for x, y in wol.points(r)]
        city[r["node_a"]], city[r["node_b"]] = pts[0], pts[-1]
    for n, p in list(out["nodes"].items()):         # joined to the walkways of the city
        near = min(city, key=lambda c: math.dist(city[c], p))
        if math.dist(city[near], p) < JOIN:
            add(3, n, near, [p, city[near]], 1.6)
    if place:
        (ax, ay), (bx, by) = place["ends"]
        t = unit((ax, ay), (bx, by))
        m = place["width"] / 2
        hit = touches([(ax + t[0] * m, ay + t[1] * m), (bx - t[0] * m, by - t[1] * m)], m, walls, things)
        if hit:
            out["problems"].append("place: " + hit)
        for k, line in drawn.items():
            d = min(off(p, (ax, ay), (bx, by)) for p in line)
            if d < m + CAR:
                out["problems"].append("place: %.1f m from the lane %s" % (d, k))
    out["parked"] = []
    for row in spec.get("parked", []):
        a, b = (tuple(p) for p in row["line"])
        t, n = unit(a, b), int(math.dist(a, b) // row["every"]) + 1
        for i in range(n):
            if i in row["empty"]:
                continue
            p = a[0] + t[0] * i * row["every"], a[1] + t[1] * i * row["every"]
            box = [(p[0] - t[0] * 1.3, p[1] - t[1] * 1.3), (p[0] + t[0] * 1.3, p[1] + t[1] * 1.3)]
            hit = touches(box, 0.9, walls, things)
            d = min(off(q, *box) for line in drawn.values() for q in line)
            if hit or d < 0.9 + CAR:
                out["problems"].append("parked car %d: %s, %.1f m from a lane" % (i, hit, d))
            out["parked"].append([round(p[0], 2), round(p[1], 2), round(math.degrees(math.atan2(t[1], t[0])), 1)])
    return out


def add_rows(ways, lanes, walks):
    """The rows of both files with those of ways.json after them."""
    first = max([int(r["lane_id"]) for r in lanes], default=-1) + 1
    lane = lambda i: str(first + int(i[1:])) if i.startswith("+") else i
    by = {r["lane_id"]: r for r in lanes}
    cm = lambda pts: wol.text([(x * 100, y * 100) for x, y in pts])
    for i, new, junction in ways["links"]:
        r = by[i]
        if lane(new) not in r["next"].split():
            r["next"] = " ".join(r["next"].split() + [lane(new)])
        if int(r["to_junction"]) < 0:
            r["to_junction"] = str(junction)
    lanes = lanes + [dict(lane_id=lane(w["id"]), road_id=w.get("road", ""), name=w["name"], speed_kmh=str(w["speed"]),
                          width_m=str(w["width"]), points_ue_cm=cm(w["points"]), next=" ".join(map(lane, w["next"])),
                          from_junction=str(w["junctions"][0]), to_junction=str(w["junctions"][1])) for w in ways["lanes"]]
    edge = max([int(r["edge_id"]) for r in walks], default=-1) + 1
    node = max([int(r[k]) for r in walks for k in ("node_a", "node_b")], default=-1) + 1
    nodes = {n: str(node + i) for i, n in enumerate(ways["nodes"])}
    walks = walks + [dict(edge_id=str(edge + i), road_id="", kind=str(w["kind"]), node_a=nodes.get(w["a"], w["a"]),
                          node_b=nodes.get(w["b"], w["b"]), width_m="%.2f" % w["width"], points_ue_cm=cm(w["points"]))
                     for i, w in enumerate(ways["walks"])]
    return lanes, walks


def read(path):
    with open(path, newline="", encoding="utf-8") as f:
        rows = csv.DictReader(f)
        return list(rows), rows.fieldnames


def files(content, name, map_name):
    for folder, kind in (("Traffic", "lanes"), ("Pedestrians", "walkways"), ("Traffic", "parking")):
        path = os.path.join(content, folder, "%s.%s.csv" % (map_name, kind))
        yield path, path[:-4] + ".before-%s.csv" % name


def measured(roads, gen, fronts, blocks=None):
    """Roads, walls and things of the plan, in metres, x east and y south as in Unreal. blocks: a folder of
    photo_blocks/build.py, whose cells take the place of the same ones of backdrop.glb."""
    import glob

    import numpy as np
    import trimesh
    with open(roads, encoding="utf-8") as f:
        found = json.load(f)["features"]
    x0, y0 = 842498.0, 6519809.0
    out = [dict(id=f["properties"]["cleabs"], pts=[(c[0] - x0, y0 - c[1]) for c in f["geometry"]["coordinates"]])
           if f["geometry"]["coordinates"][0][0] > 1e5 else
           dict(id=f["properties"]["cleabs"], pts=[(c[0], -c[1]) for c in f["geometry"]["coordinates"]]) for f in found]
    walls, cells = [], {}
    if blocks:
        with open(os.path.join(blocks, "blocks.manifest.json"), encoding="utf-8") as f:
            cells = {c["stands_for"]: (os.path.join(blocks, c["name"] + ".glb"), c["at_ue_cm"]) for c in json.load(f)["cells"]}
    for path in [os.path.join(gen, n + ".glb") for n in ("backdrop", "shell", "landmarks")] + sorted(glob.glob(os.path.join(fronts, "*.glb"))):
        scene = trimesh.load(path)
        pieces = [g for g in scene.dump() if g.metadata.get("name") not in cells and g.metadata.get("node") not in cells]
        if os.path.basename(path) == "backdrop.glb" and cells:
            for file, at in cells.values():
                for g in trimesh.load(file).dump():
                    pieces.append(g.apply_translation([at[0] / 100, at[2] / 100, at[1] / 100]))
        for g in pieces:
            t = g.triangles
            k = (t[:, :, 1].min(1) < 2.2) & (t[:, :, 1].max(1) > 0.9) & (np.abs(g.face_normals[:, 1]) < 0.3)
            for q in t[k][:, :, [0, 2]]:
                i, j = max(((0, 1), (1, 2), (0, 2)), key=lambda e: np.hypot(*(q[e[0]] - q[e[1]])))
                walls.append((*q[i], *q[j]))
    walls = sorted({tuple(round(float(v), 2) for v in w) for w in walls})
    things = []
    for n in ("props", "route", "details"):
        for r in read(os.path.join(gen, n + "_placement.csv"))[0]:
            size = SIZES.get(r["catalog_id"], 0.5)
            if size and r.get("collision") != "false":
                things.append((r["catalog_id"], float(r["ue_x"]) / 100, float(r["ue_y"]) / 100, size))
    return out, walls, things


def near(lines, walls, things, reach=REACH + 3):
    """What stands by the roads only."""
    pts = [p for l in lines for p in dense(l, 5.0)]
    box = min(p[0] for p in pts) - reach, min(p[1] for p in pts) - reach, max(p[0] for p in pts) + reach, max(p[1] for p in pts) + reach
    inside = lambda x, y: box[0] < x < box[2] and box[1] < y < box[3]
    close = lambda w: any(off(p, w[:2], w[2:]) < reach for p in pts)
    walls = [w for w in walls if (inside(*w[:2]) or inside(*w[2:])) and close(w)]
    return walls, [t for t in things if inside(t[1], t[2])]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("do", choices=("make", "apply"))
    ap.add_argument("what", help="make: a name of street_ways/; apply: a ways.json")
    ap.add_argument("--map", required=True, help="the generated map, whose name the city data carry")
    ap.add_argument("--content", default=os.path.join(wol.REPO, "GranTheftPraline", "Content", "City"))
    ap.add_argument("--roads")
    ap.add_argument("--gen")
    ap.add_argument("--blocks", help="make: the photographed blocks of the street, when they move a wall")
    ap.add_argument("--fronts")
    ap.add_argument("--out")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--undo", action="store_true")
    args = ap.parse_args()
    if args.do == "make":
        with open(os.path.join(HERE, "street_ways", args.what + ".json"), encoding="utf-8") as f:
            spec = json.load(f)
        roads, walls, things = measured(args.roads, args.gen, args.fronts, args.blocks)
        lines = [r["pts"] for r in roads if any(r["id"].endswith(k) for k in spec["roads"])]
        walls, things = near(lines, walls, things)
        rows = [read(p)[0] for p, _ in files(args.content, args.what, args.map)][:2]
        ways = build(spec, roads, walls, things, *rows)
        for p in ways.pop("problems"):
            print("PROBLEM", p)
        ways["name"], ways["place"] = args.what, spec.get("place")
        for w in ways["lanes"] + ways["walks"]:
            w["points"] = [[round(x, 2), round(y, 2)] for x, y in w["points"]]
        ways["nodes"] = {n: [round(v, 2) for v in p] for n, p in ways["nodes"].items()}
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(ways, f)
        print("%d lanes, %d links, %d walks, %d parked cars" % tuple(len(ways[k]) for k in ("lanes", "links", "walks", "parked")))
        return
    with open(args.what, encoding="utf-8") as f:
        ways = json.load(f)
    pairs = list(files(args.content, ways["name"], args.map))
    if args.undo:
        for path, kept in pairs:
            if os.path.exists(kept):
                shutil.move(kept, path)
        print("street_ways: %s given back" % ways["name"])
        return
    (lanes, lane_head), (walks, walk_head), (cars, car_head) = (read(kept if os.path.exists(kept) else path) for path, kept in pairs)
    counts = len(lanes), len(walks)
    cars = cars + [dict(x_cm="%.0f" % (100 * x), y_cm="%.0f" % (100 * y), yaw_deg=str(yaw), road_id="") for x, y, yaw in ways["parked"]]
    lanes, walks = add_rows(ways, lanes, walks)
    if not args.dry_run:
        for (path, kept), rows, head in zip(pairs, (lanes, walks, cars), (lane_head, walk_head, car_head)):
            if not os.path.exists(kept):
                shutil.copyfile(path, kept)
            with open(path, "w", newline="", encoding="utf-8") as f:
                out = csv.DictWriter(f, head, lineterminator="\n")
                out.writeheader()
                out.writerows(rows)
    print("street_ways: %d lanes, %d walks and %d parked cars added%s" % (
        len(lanes) - counts[0], len(walks) - counts[1], len(ways["parked"]), " (dry run)" if args.dry_run else ""))


if __name__ == "__main__":
    main()
