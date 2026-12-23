import math
import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
import blade_signs as bs  # noqa: E402


def instances(yaws=range(0, 360, 15), turn=0.0):
    out = []
    for n, facade in enumerate(yaws):
        for k, (x, y, yaw) in enumerate(bs.panels(-5000.0 + 700 * n, 48000.0, facade, 135.0, 70.0)):
            out.append(((n, k), x, y, 420.0, yaw + turn))
    return out


class BladeSignTests(unittest.TestCase):
    def test_panels_look_away_from_each_other(self):
        for facade in range(0, 360, 15):
            (ax, ay, ayaw), (bx, by, _) = bs.panels(1000.0, 2000.0, facade, 135.0, 70.0)
            a = math.radians(ayaw)
            self.assertAlmostEqual((ax - bx) * math.cos(a) + (ay - by) * math.sin(a), 2 * bs.HALF_GAP_CM)
        self.assertEqual(bs.facing_inward(instances()), [])

    def test_old_placement_is_found_and_the_fix_holds(self):
        old = instances(turn=180.0)
        found = bs.facing_inward(old)
        self.assertEqual(len(found), len(old))
        fixed = [(k, x, y, z, yaw + 180.0 if k in found else yaw) for k, x, y, z, yaw in old]
        self.assertEqual(bs.facing_inward(fixed), [])

    def test_fascia_panels_are_left(self):
        row = [(n, 330.0 * n, 0.0, 300.0, 90.0) for n in range(5)]
        self.assertEqual(bs.facing_inward(row), [])


if __name__ == "__main__":
    unittest.main()
