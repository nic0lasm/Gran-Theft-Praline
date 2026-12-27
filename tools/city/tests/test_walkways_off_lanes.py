import math
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import walkways_off_lanes as wol  # noqa: E402


def lane(points, width=350.0):
    return {"id": 0, "name": "", "width_cm": width, "points": [(x, y, 0.0) for x, y in points], "next": []}


def row(i, kind, a, b, pts):
    return {"edge_id": str(i), "kind": str(kind), "node_a": str(a), "node_b": str(b), "points_ue_cm": wol.text(pts)}


def line(y, x0=0, x1=5000):
    return [(x, y) for x in range(x0, x1 + 1, 500)]


class OffTheLanes(unittest.TestCase):
    ROAD = [lane(line(0)), lane(line(-350))]

    def test_a_walkway_on_a_lane_goes_to_the_near_side(self):
        rows = [row(0, 0, 0, 1, line(90)), row(1, 2, 1, 2, [(5000, 90), (5000, 900)])]
        out = wol.clear(rows, self.ROAD)
        self.assertEqual((out["moved"], out["left"]), (1, []))
        ys = [y for _, y in wol.points(rows[0])]
        self.assertGreaterEqual(min(ys), 175 + 124)
        self.assertLess(max(ys), 350)
        self.assertEqual(wol.points(rows[1])[0], wol.points(rows[0])[-1])     # the link follows
        self.assertEqual(wol.points(rows[1])[1], (5000, 900))

    def test_what_is_beside_or_across_is_left(self):
        rows = [row(0, 0, 0, 1, line(400)), row(1, 1, 2, 3, [(2000, y) for y in range(-2000, 2001, 500)])]
        before = [dict(r) for r in rows]
        self.assertEqual(wol.clear(rows, self.ROAD)["moved"], 0)
        self.assertEqual(rows, before)

    def test_it_leaves_its_line_gently(self):
        rows = [row(0, 0, 0, 1, line(90, -5000, 5000))]
        wol.clear(rows, [lane(line(0))])
        pts = wol.points(rows[0])
        self.assertEqual(pts[0], (-5000, 90))
        for a, b in zip(pts, pts[1:]):
            self.assertLessEqual(abs(b[1] - a[1]), wol.SLOPE * math.hypot(b[0] - a[0], b[1] - a[1]) + 1)

    def test_only_where_it_is_asked(self):
        rows = [row(0, 0, 0, 1, line(90)), row(1, 0, 2, 3, line(90, 5000, 9000))]
        out = wol.clear(rows, [lane(line(0, 0, 9000))], (-100, -100, 5100, 5100))
        self.assertEqual((out["walkways"], out["moved"]), (1, 1))
        self.assertEqual(wol.points(rows[1])[0], (5000, 90))

    def test_no_room_is_counted_not_forced(self):
        rows = [row(7, 0, 0, 1, line(0))]
        self.assertEqual(wol.clear(rows, [lane(line(0), 1800.0)])["left"], [7])


if __name__ == "__main__":
    unittest.main()
