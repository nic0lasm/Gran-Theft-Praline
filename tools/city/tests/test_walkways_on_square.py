"""The walkways of place Bellecour: joined to the city, enough room everywhere, given back, and clear of what stands there."""

import contextlib
import csv
import io
import json
import math
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import walkways_off_lanes as wol  # noqa: E402
import walkways_on_square as w  # noqa: E402

HEAD = "edge_id,road_id,kind,node_a,node_b,width_m,points_ue_cm"


def city(spec):
    """A few walkways of the city that end where the square joins them, by one centimetre less than JOIN_CM."""
    rows = []
    for i, (x, y) in enumerate(spec["join"].values()):
        rows.append(dict(edge_id=str(i), road_id="R", kind="0", node_a=str(2 * i), node_b=str(2 * i + 1), width_m="2.00",
                         points_ue_cm="%d %d;%d %d" % (x + 20000, y - 9000, x + w.JOIN_CM - 1, y)))
    return rows


class Square(unittest.TestCase):
    def setUp(self):
        with open(os.path.join(w.HERE, "square_walks.json"), encoding="utf-8") as f:
            self.spec = json.load(f)

    def test_every_way_is_joined_to_the_city(self):
        rows = city(self.spec)
        new, lost = w.add(rows, self.spec)
        self.assertEqual(lost, [])
        self.assertEqual(w.connected(new), 1)
        self.assertEqual(w.connected(rows + new), 1)
        self.assertEqual(len({r["edge_id"] for r in rows + new}), len(rows) + len(new))
        at = {}
        for r in rows + new:                     # a walker who changes way does not jump
            pts = wol.points(r)
            for k, p in ((r["node_a"], pts[0]), (r["node_b"], pts[-1])):
                self.assertLess(math.dist(at.setdefault(k, p), p), 1.0)

    def test_there_is_room_for_a_crowd_anywhere_on_the_square(self):
        new, _ = w.add(city(self.spec), self.spec)
        for x, y in ((-24000, 65000), (-20000, 58000), (-18000, 49500), (-9000, 60000), (-13000, 66000), (0, 58000), (1000, 70000)):
            self.assertGreater(w.room(new, x, y), 200, (x, y))

    def test_a_walkway_that_goes_on_past_the_place_is_opened_there(self):
        rows = city(self.spec)[1:]
        x, y = next(iter(self.spec["join"].values()))
        rows.append(dict(edge_id="99", road_id="R", kind="0", node_a="98", node_b="99", width_m="2.00",
                         points_ue_cm="%d %d;%d %d" % (x - 7000, y + 100, x + 7000, y + 100)))
        before = w.length(rows)
        new, lost = w.add(rows, self.spec)
        self.assertEqual(lost, [])
        self.assertEqual(w.connected(rows + new), 1)
        self.assertAlmostEqual(w.length(rows), before, delta=0.1)
        self.assertEqual(len({r["edge_id"] for r in rows + new}), len(rows) + len(new))
        half = [r for r in rows if r["edge_id"] == "99"][0]
        self.assertEqual(wol.points(half)[-1], (x, y + 100))

    def test_an_end_that_is_not_there_is_named(self):
        rows = city(self.spec)[1:]
        new, lost = w.add(rows, self.spec)
        self.assertEqual(lost, [next(iter(self.spec["join"]))])
        self.assertEqual(len(new), len(self.spec["walks"]))

    def test_twice_is_once_and_undo_gives_the_file_back(self):
        with tempfile.TemporaryDirectory() as d:
            os.mkdir(os.path.join(d, "Pedestrians"))
            path = os.path.join(d, "Pedestrians", "M.walkways.csv")
            with open(path, "w", newline="", encoding="utf-8") as f:
                out = csv.DictWriter(f, HEAD.split(","))
                out.writeheader()
                out.writerows(city(self.spec))

            def read():
                with open(path, "rb") as f:
                    return f.read()
            before = read()

            def run(*more):
                old, sys.argv = sys.argv, ["x", "--map", "M", "--content", d, *more]
                try:
                    with contextlib.redirect_stdout(io.StringIO()):
                        self.assertEqual(w.main(), 0)
                finally:
                    sys.argv = old
                return read()
            once = run()
            self.assertGreater(len(once), len(before))
            self.assertEqual(run(), once)
            self.assertEqual(run("--undo"), before)

    def test_what_stands_on_a_way_is_named(self):
        way = dict(kind="1", width_m="4.00", points_ue_cm="0 0;4000 0")
        for x, y, r, free in ((2000, 0, 40, False), (2000, 260, 40, False), (2000, 300, 40, True), (30, 230, 40, True)):
            things = w.Things((-2000, -2000, 6000, 2000))
            things.round = [("tree", x, y, r)]
            self.assertEqual(things.hits(way) is None, free, (x, y))
        wall = [((1500, 100, 0), (2500, 100, 0), (2500, 100, 300)), ((1500, 100, 0), (2500, 100, 300), (1500, 100, 300))]
        for dy, low, free in ((0, 0, False), (400, 0, True), (0, 250, True)):       # there, further, over the heads
            things = w.Things((-2000, -2000, 6000, 2000))
            things.triangles([[(x, y, z + low) for x, y, z in t] for t in wall], dy=dy)
            self.assertEqual(things.hits(way) is None, free, (dy, low))


if __name__ == "__main__":
    unittest.main()
