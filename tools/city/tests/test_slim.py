"""The boxes that take the place of a convex hull round a lamp, a parasol, a young tree and a shelter."""

import math
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import slim  # noqa: E402


def spread(corners, triangles, step):
    """Points over the triangles, never more than `step` apart; corners first: as dense as the real meshes."""
    out = [corners[i] for i in sorted({i for t in triangles for i in t})]
    for t in triangles:
        a, b, c = (corners[i] for i in t)
        longest = max(sum((p[k] - q[k]) ** 2 for k in range(3)) for p, q in ((a, b), (b, c), (c, a))) ** 0.5
        n = int(longest / step) + 1
        if n == 1:
            continue
        for i in range(n + 1):
            for j in range(n + 1 - i):
                u, v = i / n, j / n
                out.append(tuple(a[k] + u * (b[k] - a[k]) + v * (c[k] - a[k]) for k in range(3)))
    return out


def tube(r, z0, z1, n=12):
    """A pole of long triangles, corners at both ends only."""
    v, t = {}, []
    for k in range(n):
        a = 2 * math.pi * k / n
        v[2 * k], v[2 * k + 1] = (r * math.cos(a), r * math.sin(a), z0), (r * math.cos(a), r * math.sin(a), z1)
        a, b, c, d = 2 * k, 2 * k + 1, 2 * ((k + 1) % n), 2 * ((k + 1) % n) + 1
        t += [(a, b, c), (b, d, c)]
    return spread(v, t, 5.0)


def slab(*box):
    v = {i: (box[0 if i < 4 else 3], box[1 if i % 4 < 2 else 4], box[2 if i % 2 == 0 else 5]) for i in range(8)}
    return spread(v, [(0, 1, 2), (1, 3, 2), (4, 6, 5), (5, 6, 7), (0, 4, 1), (1, 4, 5), (2, 3, 6), (3, 7, 6), (0, 2, 4),
                           (2, 6, 4), (1, 5, 3), (3, 5, 7)], 5.0)


class Pieces(unittest.TestCase):
    def test_a_parasol_is_a_pole_a_foot_and_a_canopy_above_the_heads(self):
        points = tube(30, 0, 8) + tube(3, 0, 240) + tube(150, 185, 244)
        boxes = slim.boxes_of("SM_Parasol_Open_A", points)
        seen = slim.seen(boxes, slim.bounds(points))
        self.assertLessEqual(max(seen["at_the_waist_cm"]), 7)
        self.assertGreater(seen["room"], 0.9)
        self.assertTrue(all(b[2] >= 200 for b in boxes if b[3] - b[0] > 90))        # the edge that hangs lower stops nobody
        self.assertAlmostEqual(max(b[3] - b[0] for b in boxes), 300, delta=1)       # and it still falls like a parasol
        self.assertAlmostEqual(max(b[5] for b in boxes), 244, delta=1)

    def test_a_long_pole_has_no_gap(self):
        boxes = slim.boxes_of("SM_StreetLamp_OldStyle_A", tube(22, 0, 60) + tube(7, 0, 450) + slab(-80, -88, 350, 80, 88, 420))
        self.assertEqual(boxes[0][2], 0)
        self.assertTrue(all(abs(a[5] - b[2]) < 0.1 for a, b in zip(boxes, boxes[1:])))
        self.assertLessEqual(len(boxes), 6)

    def test_a_young_tree_keeps_its_guard_and_loses_its_crown(self):
        boxes = slim.boxes_of("SM_PlaneTree_YoungGuard_A", tube(35, 0, 150) + tube(6, 0, 400) + slab(-120, -140, 260, 120, 140, 390))
        self.assertAlmostEqual(boxes[0][3] - boxes[0][0], 70, delta=1)
        self.assertLessEqual(max(b[5] for b in boxes), 220)

    def test_a_shelter_can_be_entered_and_its_walls_hold(self):
        points = slab(-90, -190, 0, -86, 190, 230) + slab(-90, -190, 0, 60, -186, 230) + slab(-103, -200, 230, 103, 200, 351)
        boxes = slim.boxes_of("SM_BusShelter_Glass_A", points)
        self.assertGreater(slim.seen(boxes, slim.bounds(points))["room"], 0.5)
        inside = lambda x, y, z: any(b[0] <= x <= b[3] and b[1] <= y <= b[4] and b[2] <= z <= b[5] for b in boxes)  # noqa: E731
        self.assertFalse(inside(0, 0, 100))
        for y in range(-180, 181, 7):               # no hole a walker could pass through
            self.assertTrue(any(inside(-90 + d, y, 100) for d in range(5)), y)

    def test_what_has_no_pole_is_refused(self):
        with self.assertRaises(ValueError):
            slim.boxes_of("SM_Parasol_Open_A", slab(-10, -10, 0, 10, 10, 20))

    def test_a_mesh_drawn_in_metres_is_read_in_centimetres(self):
        got = slim.onto([(0, 0, 0), (1, 2, 3)], (0, 0, 0, 100, 200, 300))
        self.assertEqual(got, [(0, 0, 0), (100, 200, 300)])

    def test_a_coarse_mesh_is_told_from_a_dense_one(self):
        self.assertLess(slim.dense([(x, y, 0) for x in (0, 100) for y in range(0, 400, 50)]), slim.DENSE)
        self.assertGreater(slim.dense([(x, y, 0) for x in range(60) for y in range(60)]), slim.DENSE)


if __name__ == "__main__":
    unittest.main()
