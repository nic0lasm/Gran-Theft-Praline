"""Nothing solid above a traffic lane, no stair a car could be lifted up (over_lanes.py)."""

import os
import sys
import unittest

try:
    import numpy as np
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    import over_lanes as o
except ImportError:                  # the CI has no numpy: the tool is run by hand, on the packages
    np = o = None


def slab(x0, z0, x1, z1, y):
    return [[(x0, y, z0), (x1, y, z0), (x1, y, z1)], [(x0, y, z0), (x1, y, z1), (x0, y, z1)]]


def wall(x0, x1, z, y0, y1):
    return [[(x0, y0, z), (x0, y1, z), (x1, y1, z)], [(x0, y0, z), (x1, y1, z), (x1, y0, z)]]


@unittest.skipIf(o is None, "needs numpy")
class OverLanes(unittest.TestCase):
    def setUp(self):
        self.lanes = [("7", "RUE", 3.0, np.array([(0.0, 0.0), (20.0, 0.0), (40.0, 0.0)]))]

    def rules(self, tris):
        return [r[0] for r in o.check(np.array(tris, float), self.lanes)]

    def test_a_front_beside_the_lane_is_fine(self):
        self.assertEqual(self.rules(wall(0, 40, 2.5, -1.2, 20) + slab(0, 2.5, 40, 12, 20)), [])

    def test_a_balcony_over_the_lane_is_refused_below_six_metres_only(self):
        self.assertEqual(self.rules(slab(10, 1.0, 14, 3.0, 3.0)), ["over"])
        self.assertEqual(self.rules(slab(10, 1.0, 14, 3.0, 5.5)), [])

    def test_a_wall_across_the_lane_is_seen_although_it_has_no_thickness(self):
        self.assertEqual(self.rules(wall(10, 14, 0.9, -1.2, 3.0)), ["over"])

    def test_floors_every_three_metres_are_a_stair_and_a_roof_alone_is_not(self):
        floors = [t for k in range(6) for t in slab(0, 3, 40, 12, -2.2 + 3 * k)]
        self.assertEqual(self.rules(floors), ["stairs"])
        self.assertEqual(self.rules(slab(0, 3, 40, 12, 12.8)), [])

    def test_what_stands_far_from_every_lane_does_not_count(self):
        self.assertEqual(self.rules([t for k in range(6) for t in slab(0, 20, 40, 30, 3 * k)]), [])


if __name__ == "__main__":
    unittest.main()
