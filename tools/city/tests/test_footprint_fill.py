import math
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import footprint_fill as ff  # noqa: E402
import squares  # noqa: E402

# The cinema at the south end of rue de la Republique, as landmarks.json holds it (local metres).
CINEMA_M = [(73.7, -492.8), (72.5, -496.2), (70.9, -500.6), (82.0, -504.3), (85.5, -495.0), (87.2, -490.5),
            (88.3, -487.6), (86.1, -484.0), (67.2, -480.7), (66.7, -489.2), (73.4, -490.6), (73.1, -491.3),
            (73.2, -492.0), (73.7, -492.8)]


class FootprintFill(unittest.TestCase):
    def setUp(self):
        self.ring = squares.to_ue(CINEMA_M)
        self.boxes = ff.strips(self.ring)

    def test_no_box_passes_a_wall(self):
        self.assertGreater(len(self.boxes), 30)
        for x0, y0, x1, y1 in self.boxes:
            self.assertGreaterEqual(min(x1 - x0, y1 - y0), ff.MIN_SIDE_CM)
            for fx in (0.0, 0.25, 0.5, 0.75, 1.0):
                for fy in (0.0, 0.5, 1.0):
                    x = x0 + (x1 - x0) * (0.001 + 0.998 * fx)
                    self.assertTrue(ff.inside(self.ring, x, y0 + (y1 - y0) * fy), (x0, y0, x1, y1))

    def test_the_outline_is_filled(self):
        self.assertGreater(ff.area(self.boxes), 0.85 * squares.area(self.ring))
        self.assertLess(ff.area(self.boxes), squares.area(self.ring))

    def test_where_the_player_stood_at_gate_101_is_filled(self):
        # the player at (7103, 48240) and the camera at (6908, 48373), both inside the hull
        for x, y in ((7103.0, 48240.0), (6908.0, 48373.0)):
            self.assertTrue(ff.inside(self.ring, x, y))
            self.assertTrue(any(x0 <= x <= x1 and y0 - 100.0 <= y <= y1 for x0, y0, x1, y1 in self.boxes), (x, y))
        # and the pavement he came along is not
        self.assertFalse(any(x0 <= 7044.0 <= x1 and y0 <= 47814.0 <= y1 for x0, y0, x1, y1 in self.boxes))

    def test_a_square_gives_one_box_a_strip(self):
        boxes = ff.strips([(0.0, 0.0), (400.0, 0.0), (400.0, 300.0), (0.0, 300.0)], step=100.0, inset=10.0)
        self.assertEqual(boxes, [(0.0, 10.0, 100.0, 290.0), (100.0, 10.0, 200.0, 290.0),
                                 (200.0, 10.0, 300.0, 290.0), (300.0, 10.0, 400.0, 290.0)])

    def test_a_courtyard_shape_is_left_open(self):
        # a U: the strips of its hollow are two boxes, the hollow between them stays free
        u = [(0.0, 0.0), (600.0, 0.0), (600.0, 600.0), (400.0, 600.0), (400.0, 200.0), (200.0, 200.0),
             (200.0, 600.0), (0.0, 600.0)]
        boxes = ff.strips(u, step=100.0, inset=10.0)
        self.assertFalse(any(x0 < 250.0 < x1 and y0 < 400.0 < y1 for x0, y0, x1, y1 in boxes))
        self.assertTrue(any(x0 < 250.0 < x1 and y0 < 100.0 < y1 for x0, y0, x1, y1 in boxes))

    def test_nothing_from_a_line(self):
        self.assertEqual(ff.strips([(0.0, 0.0), (100.0, 0.0)]), [])
        self.assertEqual(ff.skin([(0.0, 0.0), (100.0, 0.0)]), [])

    @staticmethod
    def gap(box, x, y):
        """Distance from the point to the slanted box, 0 inside."""
        cx, cy, length, thick, yaw = box
        c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
        along, across = (x - cx) * c + (y - cy) * s, -(x - cx) * s + (y - cy) * c
        return math.hypot(max(0.0, abs(along) - 0.5 * length), max(0.0, abs(across) - 0.5 * thick))

    def test_nobody_gets_behind_the_slanted_front(self):
        # Where the player was stopped on 2026-12-23, by his middle, 30 cm from every side of him. The first
        # two are past the wall that is seen; from the third he walked away.
        skin = ff.skin(self.ring)
        for x, y, past in ((8345.1, 50004.0, True), (8295.1, 50150.0, True), (8445.1, 49835.1, False)):
            self.assertEqual(ff.inside(self.ring, x, y), past)
            stair = min(math.hypot(max(x0 - x, 0.0, x - x1), max(y0 - y, 0.0, y - y1)) for x0, y0, x1, y1 in self.boxes)
            self.assertAlmostEqual(stair, 30.0, delta=6.0)        # the stair stopped him (this outline is to 10 cm)
            self.assertLess(min(self.gap(b, x, y) for b in skin), 25.0)     # now he is stopped before
        # all along that front, at his 30 cm he stands outside
        (ax, ay), (bx, by) = self.ring[3], self.ring[4]
        length = math.hypot(bx - ax, by - ay)
        nx, ny = -(by - ay) / length, (bx - ax) / length
        if ff.inside(self.ring, 0.5 * (ax + bx) + nx, 0.5 * (ay + by) + ny):
            nx, ny = -nx, -ny
        for k in range(101):
            x, y = ax + (bx - ax) * k / 100.0, ay + (by - ay) * k / 100.0
            self.assertLess(min(self.gap(b, x + 30.0 * nx, y + 30.0 * ny) for b in skin), 30.0)
            self.assertGreater(min(self.gap(b, x + 32.0 * nx, y + 32.0 * ny) for b in skin), 30.0)

    def test_the_skin_follows_the_walls_and_never_comes_out(self):
        sharp = [(0.0, 0.0), (400.0, 0.0), (0.0, 400.0)]
        for ring in (self.ring, self.ring[::-1], sharp, sharp[::-1]):
            skin = ff.skin(ring)
            for i, (ax, ay) in enumerate(ring):
                bx, by = ring[(i + 1) % len(ring)]
                for k in range(11):      # every edge is covered, but for a point too narrow for anybody
                    x, y = ax + (bx - ax) * k / 10.0, ay + (by - ay) * k / 10.0
                    self.assertLess(min(self.gap(b, x, y) for b in skin), 25.0)
            for cx, cy, length, thick, yaw in skin:
                c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
                for along in (-0.5, 0.0, 0.5):
                    for across in (-0.5, 0.5):
                        x, y = cx + c * along * length - s * across * thick, cy + s * along * length + c * across * thick
                        out = 0.0 if ff.inside(ring, x, y) else min(
                            self.gap((0.5 * (p[0] + q[0]), 0.5 * (p[1] + q[1]), math.dist(p, q), 0.0,
                                      math.degrees(math.atan2(q[1] - p[1], q[0] - p[0]))), x, y)
                            for p, q in zip(ring, ring[1:] + ring[:1]))
                        self.assertLess(out, 2.5, (cx, cy, yaw))


if __name__ == "__main__":
    unittest.main()
