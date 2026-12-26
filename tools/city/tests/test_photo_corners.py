"""A photographed front that lets the player walk behind it is found; one that is closed is not."""

import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "photo_fronts"))

try:
    import corners  # noqa: E402
except ImportError:
    corners = None


def sheet(*points, look=1):
    """Triangles of vertical faces through these points of the plan, from 1 m under the ground to 3 m."""
    out = []
    for (xa, za), (xb, zb) in zip(points, points[1:]):
        a, b, c, d = (xa, -1, za), (xb, -1, zb), (xb, 3, zb), (xa, 3, za)
        out += [(a, b, c), (a, c, d)] if look > 0 else [(a, c, b), (a, d, c)]
    return np.array(out, float)


HOUSE = sheet((0.3, 0.3), (12, 0.3), (12, 12), (0.3, 12), (0.3, 0.3))        # the wall of the map, 30 cm behind the panels
STREET = (-5.0, -5.0)


@unittest.skipIf(corners is None, "opencv is not installed")
class Corners(unittest.TestCase):
    def found(self, north, west):
        """Two fronts on the corner at (0, 0): one that looks to the north, one to the west."""
        blocks = {"north": sheet(*north, look=-1), "west": sheet(*west)}
        for name, axis in (("north", 2), ("west", 0)):                       # both look away from the house
            p = blocks[name]
            normal = np.cross(p[0, 1] - p[0, 0], p[0, 2] - p[0, 0])
            if normal[axis] > 0:
                blocks[name] = p[:, ::-1]
        return corners.open_corners(blocks, HOUSE, STREET)

    def test_two_fronts_that_meet_are_closed(self):
        self.assertEqual(self.found([(0, 0), (12, 0), (12, 0.3)], [(0, 0), (0, 12), (0.3, 12)]), [])

    def test_a_front_that_goes_past_its_neighbour_is_found(self):
        """The corner of rue Gasparin: 40 cm too far, and the neighbour stops 25 cm short."""
        found = self.found([(-0.4, 0), (12, 0), (12, 0.3)], [(0, 0.25), (0, 12), (0.3, 12)])
        self.assertTrue(found)
        self.assertLess(max(abs(f[1]) + abs(f[2]) for f in found), 1.0)

    def test_a_free_end_needs_a_side_that_reaches_the_wall(self):
        north = [(0, 0), (12, 0), (12, 0.3)]
        self.assertTrue(self.found(north, [(0, 0), (0, 8)]))
        self.assertEqual(self.found(north, [(0, 0), (0, 8), (0.3, 8)]), [])


if __name__ == "__main__":
    unittest.main()
