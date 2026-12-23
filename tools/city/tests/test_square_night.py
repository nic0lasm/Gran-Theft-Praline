"""The lights of place Bellecour at night: bright enough in the middle, added once, given back."""

import csv
import io
import math
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import square_night as n  # noqa: E402

HEAD = "kind,x,y,z,yaw,pitch,width_cm,height_cm,lumens,kelvin,radius_cm,shadow,map\r\n"
ROWS = ("street,-5075.0,53718.0,300.0,20.5,0,0,0,3000.0,3000.0,2000.0,1,L_City_RueDeLaRepublique\r\n"
        "street,7750.0,30000.0,343.4,20.5,0,0,0,3000.0,3000.0,2000.0,1,L_City_RueDeLaRepublique\r\n"
        "shop,-5075.0,53718.0,100.0,0,0,200,200,1500.0,4000.0,1000.0,0,L_City_RueDeLaRepublique\r\n")


class Night(unittest.TestCase):
    def run_on(self, path, *more):
        old, sys.argv = sys.argv, ["square_night.py", path, *more]
        try:
            with redirect_stdout(io.StringIO()):
                self.assertEqual(n.main(), 0)
        finally:
            sys.argv = old
        with open(path, newline="", encoding="utf-8") as f:
            return f.read()

    def test_twice_is_once_and_undo_gives_the_file_back(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "NightLights.csv")
            with open(path, "w", newline="", encoding="utf-8") as f:
                f.write(HEAD + ROWS)
            once = self.run_on(path)
            self.assertEqual(self.run_on(path), once)
            rows = list(csv.DictReader(once.splitlines()))
            self.assertEqual([r["lumens"] for r in rows[:3]], ["9000.0", "3000.0", "1500.0"])     # only the lamp of the square
            self.assertEqual(self.run_on(path, "--undo"), HEAD + ROWS)

    def test_the_middle_of_the_square_can_be_seen(self):
        outline = n.ring()
        rows = n.lit([], outline)
        for x, y in ((-9000, 60000), (-12000, 57000), (-4000, 62000), (-16000, 60000), (-7000, 55500)):
            self.assertGreater(n.lux(rows, x, y), 2.0)
            self.assertLess(n.lux(rows, x, y), 8.0)

    def test_the_floodlights_light_the_rider_and_spare_the_pedestal(self):
        for x, y, z, yaw, pitch in n.floods():
            d = math.hypot(n.STATUE[0] - x, n.STATUE[1] - y)
            self.assertAlmostEqual(x + d * math.cos(math.radians(yaw)), n.STATUE[0], delta=1)
            self.assertAlmostEqual(y + d * math.sin(math.radians(yaw)), n.STATUE[1], delta=1)
        sx, sy = n.STATUE
        rider = n.beam(sx, sy, n.RIDER_CM)
        self.assertTrue(55 < rider < 90)                                      # as bright as with the floodlights of 23 December
        for z, share in ((0.0, 0.0), (200.0, 0.0), (400.0, 0.1), (690.0, 0.55)):       # the stone ends at 695
            for dx, dy in ((280, 0), (0, 280), (-280, 0), (0, -280)):
                self.assertLessEqual(n.beam(sx + dx, sy + dy, z), share * rider)
        self.assertTrue(8 <= len(n.glows(n.ring())) <= 20)

    def test_the_middle_of_the_streets_can_be_seen(self):
        rows = [r for r in n.lit([], n.ring()) if r["kind"] == "glow"]
        self.assertLessEqual(len(n.hung()), 30)
        for x, y in ((8725, 52000), (10650, 47000), (11805, 44000), (14885, 36000), (4130, 52000), (4455, 42000), (7065, 47895)):
            self.assertTrue(3.0 < n.lux(rows, x, y, n.STREET_CM) < 10.0, (x, y, n.lux(rows, x, y, n.STREET_CM)))
        for x, y in n.hung():
            self.assertFalse(n.inside(n.ring(), x, y))


if __name__ == "__main__":
    unittest.main()
