"""Pushing a body against every wall of a building: where, and what counts as in the wall."""

import math
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import footprint_fill as ff  # noqa: E402
import wall_walk as ww  # noqa: E402

# the cinema of rue de la Republique, to the centimetre of landmarks.json, in Unreal cm
CINEMA = [(7372.0, 49283.0), (7321.0, 49203.0), (7312.0, 49129.0), (7336.0, 49061.0), (6665.0, 48915.0), (6721.0, 48068.0),
          (8613.0, 48403.0), (8826.0, 48760.0), (8717.0, 49047.0), (8547.0, 49501.0), (8196.0, 50430.0), (7085.0, 50058.0),
          (7245.0, 49625.0)]


def to_box(box, x, y):
    cx, cy, length, thick, yaw = box
    c, s = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    along, across = (x - cx) * c + (y - cy) * s, -(x - cx) * s + (y - cy) * c
    return math.hypot(max(0.0, abs(along) - 0.5 * length), max(0.0, abs(across) - 0.5 * thick))


def rest(boxes, x, y, nx, ny):
    """Where the body stops on its way to the wall, or None."""
    for d in range(int(ww.AWAY_CM), -int(ww.DEEP_CM), -1):
        px, py = x + nx * d, y + ny * d
        if min(to_box(b, px, py) for b in boxes) < ww.RADIUS_CM:
            return px, py
    return None


def deepest(ring, boxes):
    return max(ww.depth(ring, *rest(boxes, *t)) for t in ww.tries(ring, step=60.0) if ww.start(ring, *t))


class WallWalk(unittest.TestCase):
    def test_every_try_starts_outside_whichever_way_the_ring_turns(self):
        for ring in (CINEMA, CINEMA[::-1]):
            for x, y, nx, ny in ww.tries(ring):
                self.assertAlmostEqual(math.hypot(nx, ny), 1.0)
                self.assertGreater(ww.to_wall(ring, x + nx, y + ny), 0.0)
                self.assertLess(ww.to_wall(ring, x - nx, y - ny), 0.0)

    def test_the_whole_wall_is_walked(self):
        length = sum(math.dist(CINEMA[i - 1], CINEMA[i]) for i in range(len(CINEMA)))
        self.assertGreater(len(ww.tries(CINEMA)), length / ww.STEP_CM - 2 * len(CINEMA))

    def test_the_stair_alone_is_found_and_the_boxes_along_the_walls_pass(self):
        stair = [(0.5 * (a + c), 0.5 * (b + d), c - a, d - b, 0.0) for a, b, c, d in ff.strips(CINEMA)]
        self.assertGreater(deepest(CINEMA, stair), 20.0)
        self.assertLessEqual(deepest(CINEMA, stair + ff.skin(CINEMA)), ww.ALLOWED_CM)

    def test_places_side_by_side_are_one(self):
        found = [(0.0, 0.0, 5.0), (25.0, 0.0, 9.0), (900.0, 0.0, 4.0)]
        self.assertEqual([(g["count"], g["depth_cm"]) for g in ww.groups(found)], [(2, 9.0), (1, 4.0)])


if __name__ == "__main__":
    unittest.main()
