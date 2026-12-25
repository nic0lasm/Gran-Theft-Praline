"""Take out the walkways that still run through a building, and what then leads nowhere.

walkways_off_walls.py moves a walkway by 7 m at most and names those it leaves: under a whole block, in a
passage that the plain volumes of the map close. People walked through the houses there. This is the last
pass, after walkways_on_square.py:

- a walkway inside a building for more than IN_CM goes;
- so does a link (crossing, join) that cuts through the corner of one, where its two ends stay joined
  another way;
- then the links whose walkways are gone, and the stubs under STUB_CM that this left ending on nothing, one
  after the other. A longer walkway stays: people turn round at its end, as where the map stops;
- and a piece under ISLAND_CM that nothing joins any more.

  python3 tools/city/walkways_trim.py --map L_City_RueDeLaRepublique [--dry-run]

It rewrites Content/City/Pedestrians/<Map>.walkways.csv, keeps what it found once in
<Map>.walkways.before-trim.csv, always starts from it, and prints one line of counts. --undo gives that
file back: do it before running one of the others again. Plain Python.
"""

import argparse
import csv
import json
import os
import shutil

import walkways_off_lanes as wol
import walkways_off_walls as walls

IN_CM = 200.0
WALKER_CM = 25.0
STUB_CM = 1500.0
ISLAND_CM = 10000.0


def inside(row, ground):
    """Centimetres of a row that run through a building."""
    line = walls.dense(wol.points(row))
    return sum(not ground.free(*p, *wol.heading(line, i), WALKER_CM, 0.0) for i, p in enumerate(line)) * walls.EVERY_CM


def long(row):
    """Centimetres from one end to the other."""
    return (len(walls.dense(wol.points(row))) - 1) * walls.EVERY_CM


def by_node(rows):
    out = {}
    for r in rows:
        for k in {r["node_a"], r["node_b"]}:
            out.setdefault(k, []).append(r)
    return out


def other(row, node):
    return row["node_b"] if row["node_a"] == node else row["node_a"]


def joined(nodes, a, b, without=()):
    """Is there a way from a to b that does not take these rows?"""
    seen, todo = {a}, [a]
    while todo:
        k = todo.pop()
        if k == b:
            return True
        for r in nodes.get(k, ()):
            n = other(r, k)
            if n not in seen and not any(r is w for w in without):
                seen.add(n)
                todo.append(n)
    return False


def networks(rows):
    """(centimetres of walkway, rows) of each separate network, the longest first."""
    nodes, seen, out = by_node(rows), set(), []
    for k in nodes:
        if k in seen:
            continue
        seen.add(k)
        todo, here = [k], []
        while todo:
            n = todo.pop()
            here += [r for r in nodes[n] if r["node_a"] == n]
            for r in nodes[n]:
                if other(r, n) not in seen:
                    seen.add(other(r, n))
                    todo.append(other(r, n))
        out.append((sum(long(r) for r in here if r["kind"] in wol.WALKED), here))
    return sorted(out, key=lambda x: -x[0])


def trim(rows, ground):
    """(the rows that stay, counts)."""
    first = {k: len({other(r, k) for r in rs}) for k, rs in by_node(rows).items()}
    out = {"walkways": sum(r["kind"] in wol.WALKED for r in rows), "in_a_building": 0, "links_in_a_building": 0, "led_nowhere": 0, "alone": 0}
    keep = []
    for r in rows:
        if r["kind"] in wol.WALKED and inside(r, ground) > IN_CM:
            out["in_a_building"] += 1
        else:
            keep.append(r)
    nodes = by_node(keep)

    def drop(row):
        for k in {row["node_a"], row["node_b"]}:
            nodes[k] = [r for r in nodes[k] if r is not row]

    # The worst first: of two ways round a corner the better one stays.
    links = [(inside(r, ground), i, r) for i, r in enumerate(keep) if r["kind"] not in wol.WALKED]
    for _, _, r in sorted((x for x in links if x[0] > 0.0), key=lambda x: (-x[0], x[1])):
        if joined(nodes, r["node_a"], r["node_b"], (r,)):
            drop(r)
            out["links_in_a_building"] += 1
    todo = list(nodes)
    while todo:
        k = todo.pop()
        here = nodes.get(k, [])
        if not here:
            continue
        around = {other(r, k) for r in here}
        ends = len(around) == 1 and first[k] > 1 and all(r["kind"] not in wol.WALKED or long(r) < STUB_CM for r in here)
        # A corner without a pavement: nobody has to pass by it when its neighbours are joined without it.
        empty = all(r["kind"] not in wol.WALKED for r in here)
        some = next(iter(around))
        if ends or (empty and all(joined(nodes, some, n, here) for n in around if n != some)):
            for r in here:
                drop(r)
                out["led_nowhere"] += 1
            todo += around
    stay = {id(r) for rs in nodes.values() for r in rs}
    for cm, piece in networks([r for r in rows if id(r) in stay])[1:]:
        if cm < ISLAND_CM:
            stay -= {id(r) for r in piece}
            out["alone"] += len(piece)
    left = [r for r in rows if id(r) in stay]
    out["stay"] = len(left)
    out["still_in_a_building"] = sum(inside(r, ground) > IN_CM for r in left)
    return left, out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--map", required=True, help="the generated map, whose name the city data carry")
    ap.add_argument("--content", default=os.path.join(wol.REPO, "GranTheftPraline", "Content", "City"))
    ap.add_argument("--buildings", nargs="+", default=[os.path.join(walls.GEN, m) for m in walls.MESHES])
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--undo", action="store_true")
    a = ap.parse_args()
    path = os.path.join(a.content, "Pedestrians", a.map + ".walkways.csv")
    first = os.path.join(a.content, "Pedestrians", a.map + ".walkways.before-trim.csv")
    source = first if os.path.isfile(first) else path
    if a.undo:
        if source == first:
            shutil.copyfile(first, path)
            os.remove(first)
        print("walkways trimmed: undone")
        return
    with open(source, newline="", encoding="utf-8") as f:
        table = csv.DictReader(f)
        rows, names = list(table), table.fieldnames
    every = [p for r in rows for p in wol.points(r)]
    box = [f(p[k] for p in every) + d for f, k, d in ((min, 0, -500), (min, 1, -500), (max, 0, 500), (max, 1, 500))]
    ground = walls.Ground((t for m in a.buildings for t in walls.triangles(m)), box)
    left, counts = trim(rows, ground)
    counts["networks_m"] = [round(cm / 100.0) for cm, _ in networks(left)]
    if not a.dry_run:
        if source == path:
            shutil.copyfile(path, first)
        with open(path + ".new", "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, names)
            w.writeheader()
            w.writerows(left)
        os.replace(path + ".new", path)
    print("walkways trimmed: " + json.dumps(counts))


if __name__ == "__main__":
    main()
