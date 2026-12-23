"""The set of place Bellecour: palette, mirrored faces, what is in the way, and the script that places it."""

import importlib.util
import os
import sys
import unittest

import numpy as np

CITY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
spec = importlib.util.spec_from_file_location("square_set_build", os.path.join(CITY, "square_set", "build.py"))
b = importlib.util.module_from_spec(spec)
sys.path.insert(0, CITY)
spec.loader.exec_module(b)

PAINT = dict(color=[0.5, 0.25, 0.1], rough=0.4, metal=0.0, opacity=1.0, side=0, map=-1, vertex=False, cut=0, emissive=[0, 0, 0])
TRIANGLE = dict(material=0, part="square", P=[0, 0, 0, 1, 0, 0, 0, 1, 0], N=[0, 0, 1] * 3, T=None, C=None)


class Palette(unittest.TestCase):
    def test_a_colour_keeps_its_value_and_its_cell(self):
        p = b.Palette()
        u, v = p.flat((0.5, 0.25, 0.1), 0.4, 1.0, 0.0)
        self.assertEqual((u, v), p.flat((0.5, 0.25, 0.1), 0.4, 1.0, 0.0))
        y, x = int(v * b.PALETTE), int(u * b.PALETTE)
        self.assertEqual(list(p.colour[y, x]), [188, 137, 89])      # linear to sRGB
        self.assertEqual(list(p.props[y, x]), [102, 255, 0])
        self.assertNotEqual((u, v), p.flat((0.5, 0.25, 0.1), 0.4, 1.0, 1.0))

    def test_shades_run_from_dark_to_light(self):
        p = b.Palette()
        grey = np.linspace(0.1, 0.8, 500)
        uv = p.shades(np.column_stack([grey] * 3), 0.5, 0.0)
        self.assertTrue((np.diff(uv[:, 0]) >= 0).all())
        row = p.colour[int(uv[0, 1] * b.PALETTE)]
        got = row[(uv[:, 0] * b.PALETTE).astype(int), 0] / 255.0
        self.assertLess(np.abs(got - b.linear_to_srgb(grey)).max(), 0.02)

    def test_a_full_palette_says_so(self):
        p = b.Palette()
        with self.assertRaises(RuntimeError):
            for k in range(5000):
                p.flat((k % 100 / 100, k // 100 / 100, 0), 0.5, 0, 0)


class Corners(unittest.TestCase):
    def test_a_mirrored_face_is_turned_to_its_normal(self):
        back = dict(TRIANGLE, P=[0, 0, 0, 0, 1, 0, 1, 0, 0])
        for mesh in (TRIANGLE, back):
            p, n, _, s = b.corners([mesh], [PAINT], b.Palette(), {}, {})
            self.assertGreater(np.cross(p[1] - p[0], p[2] - p[0]) @ n[0], 0)
            self.assertEqual(list(s), ["Palette"])

    def test_what_has_two_sides_gets_two_faces(self):
        p, n, _, _ = b.corners([TRIANGLE], [dict(PAINT, side=2)], b.Palette(), {}, {})
        self.assertEqual(len(p), 6)
        self.assertLess(np.cross(p[4] - p[3], p[5] - p[3]) @ n[0], 0)

    def test_a_sign_stays_in_its_place_of_the_atlas(self):
        mesh = dict(TRIANGLE, T=[-0.1, 0, 1.1, 0, 0, 1])
        _, _, t, s = b.corners([mesh], [dict(PAINT, map=3)], b.Palette(), {3: (100, 200, 50, 20)}, {})
        self.assertEqual(list(s), ["Signs"])
        at = t * b.SIGNS
        self.assertTrue((at >= (100, 200)).all() and (at <= (150, 220)).all())
        self.assertGreater(at[0, 1], at[2, 1])                      # v runs up in the web game, down here


class InTheWay(unittest.TestCase):
    def test_inside_the_walls_only_where_nothing_of_the_street_stands(self):
        cells = np.zeros((40, 40), bool)
        cells[5:35, [5, 34]] = cells[[5, 34], 5:35] = True          # a room of 7 m
        full = cells.copy()
        full[5:35, 5:35] = True
        room = dict(low=np.array([0.0, 0.0]), cells=cells, full=full)
        self.assertEqual(b.taken({"pavillon-est": room}, 5.0, 5.0, 0.25), "pavillon-est")
        self.assertIsNone(b.taken({"groupe-01": room}, 5.0, 5.0, 0.25))    # a fenced playground keeps its benches
        self.assertEqual(b.taken({"groupe-01": room}, 1.6, 5.0, 0.25), "groupe-01")
        self.assertIsNone(b.taken({"pavillon-est": room}, 20.0, 5.0, 0.25))


class Script(unittest.TestCase):
    def test_every_part_made_is_known_to_the_script(self):
        with open(os.path.join(CITY, "unreal", "place_square_set.py"), encoding="utf-8") as f:
            text = f.read()
        for part in ("grande-roue", "wheel-rotor", "wheel-cabin"):
            self.assertIn('"%s"' % part, text)
        with open(os.path.join(CITY, "unreal", "place_horizon.py"), encoding="utf-8") as f:
            horizon = f.read()
        self.assertIn('"Horizon_%s_Statue_%s"', horizon)            # the names of the stand-ins taken away
        self.assertIn('"Horizon_%s_Trees"', horizon)


if __name__ == "__main__":
    unittest.main()
