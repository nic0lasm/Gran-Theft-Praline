"""The lights of place Bellecour at night: bright enough in the middle, added once, given back."""

import csv
import io
import json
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
        self.assertLessEqual(len(n.hung()), 90)
        for x, y in ((8725, 52000), (10650, 47000), (11805, 44000), (14885, 36000), (4130, 52000), (4455, 42000), (7065, 47895)):
            self.assertTrue(3.0 < n.lux(rows, x, y, n.STREET_CM) < 10.0, (x, y, n.lux(rows, x, y, n.STREET_CM)))
        for name in ("zola-north", "gasparin-north", "archers-west", "barre", "herriot-north", "thomassin", "ferrandiere"):
            for (xa, ya), (xb, yb) in zip(n.STREETS[name], n.STREETS[name][1:]):
                for k in (0.3, 0.7):
                    self.assertTrue(2.0 < n.lux(rows, xa + (xb - xa) * k, ya + (yb - ya) * k, -40.0) < 10.0, name)
        for x, y in n.hung():
            self.assertFalse(n.inside(n.ring(), x, y))

    def test_the_streets_of_the_photographed_fronts_can_be_seen(self):
        rows = n.lit([], n.ring())
        for (x0, y0), (x1, y1) in (((-790, 47000), (-1250, 52500)), ((-5160, 43000), (-6500, 50700)),
                                     ((-730, 45900), (-220, 39900)), ((-5160, 43000), (-4480, 39300)),
                                     ((-4000, 38580), (3500, 39700))):
            seen = [n.lux(rows, x0 + (x1 - x0) * k / 20, y0 + (y1 - y0) * k / 20, -70.0) for k in range(21)]
            self.assertGreater(min(seen), 1.0)
            self.assertTrue(2.0 < sum(seen) / len(seen) < 6.0, sum(seen) / len(seen))

    def test_no_more_lights_there_than_in_rue_des_archers(self):
        """15 rows on 43 m of rue des Archers: 0.35 a metre."""
        for name, count, metres in (("rue-gasparin", 5, 60), ("rue-gasparin-nord", 3 + len(n.HOTEL), 67), ("rue-emile-zola", 4, 80),
                                    ("rue-archers-ouest", 2, 80), ("rue-emile-zola-nord", 1, 66),
                                    ("ilot-147", 3, 48), ("ilot-145", 2, 20)):
            self.assertLessEqual((len(n.WINDOWS[name]) + count) / metres, 0.35)
        # rue de Brest, 85 m between its two crossings: the returns of the corners, in the streets across, are not counted
        both = [w for name, own in (("rue-de-brest-ouest", 7), ("rue-de-brest-est", 6)) for w in n.WINDOWS[name] if w[0] < own]
        self.assertLessEqual((len(both) + 7) / 85, 0.35)
        self.assertEqual(len(n.windows()), sum(len(w) for w in n.WINDOWS.values()))

    def test_the_lights_stand_in_the_street_and_look_at_it(self):
        """In front of the panels, and each shop light turned away from the front that it hangs on."""
        fronts = []
        for name in n.WINDOWS:
            with open(os.path.join(n.HERE, "photo_fronts", "blocks", name + ".json"), encoding="utf-8") as f:
                block = json.load(f)
            fronts += [(front.get("wall") or block["walls"][front["front"]], front["gap"]) for front in block["fronts"]]

        def out(x, y):
            """How far a point stands from the panel of the nearest front (cm)."""
            best = 1e9
            for wall, gap in fronts:
                (xa, za), (xb, zb) = wall["from"], wall["to"]
                size, dx, dz = math.hypot(xb - xa, zb - za), x / 100 - xa, y / 100 - za
                share = (dx * (xb - xa) + dz * (zb - za)) / size ** 2
                away = (dz * (xb - xa) - dx * (zb - za)) / size
                if 0 < share < 1 and abs(away) < 4:
                    best = min(best, 100 * (away - n.FRONT_OUT_M - gap[0] - (gap[1] - gap[0]) * share))
            return best

        for x, y, _ in n.LANTERNS:
            self.assertGreater(out(x, y), 80, (x, y))
        for x, y, _ in n.HOTEL:
            self.assertAlmostEqual(out(x, y), 60, delta=3)
        for r in n.windows():
            yaw = math.radians(r["yaw"])
            self.assertAlmostEqual(out(r["x"], r["y"]), 60, delta=2)
            self.assertAlmostEqual(out(r["x"] + 100 * math.cos(yaw), r["y"] + 100 * math.sin(yaw)), 160, delta=3)


if __name__ == "__main__":
    unittest.main()
