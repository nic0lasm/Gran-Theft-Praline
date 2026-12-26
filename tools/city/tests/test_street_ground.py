"""The ground of the streets: covers, pieces on one picture, plan of rue Émile-Zola."""

import csv
import importlib.util
import json
import os
import unittest

CITY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
HERE = os.path.join(CITY, "street_ground")

try:
    import numpy as np
    spec = importlib.util.spec_from_file_location("street_ground_build", os.path.join(HERE, "build.py"))
    b = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(b)
except ImportError:             # the city tools are run by hand: their libraries are not all in the CI
    b = None

with open(os.path.join(HERE, "rue-emile-zola.json"), encoding="utf-8") as f:
    PLAN = json.load(f)


class Plan(unittest.TestCase):
    def test_every_picture_has_its_author_and_licence(self):
        with open(os.path.join(CITY, "photo_fronts", "credits.csv"), encoding="utf-8") as f:
            known = {r["picture"]: r["author"] for r in csv.DictReader(f) if "ground-rue-emile-zola" in r["blocks"].split()}
        self.assertEqual(set(PLAN["cameras"]), set(known))
        self.assertTrue(all(any(a in c for c in PLAN["credits"]) for a in known.values()))

    def test_the_pieces_follow_each_other(self):
        ends = sorted(c[:2] for p in PLAN["pieces"] for c in p["cuts"])
        for (_, a), (c, _) in zip(ends, ends[1:]):
            self.assertAlmostEqual(a, c)


@unittest.skipIf(b is None, "needs opencv and numpy")
class Laying(unittest.TestCase):
    def test_a_cover_fills_its_box_and_blends_outside_it(self):
        out = np.zeros((60, 100, 3), np.float32)
        src = np.ones((60, 100, 3), np.float32)
        b.cover(out, src, (10, 20, 30, 40, 50, 0), 5)
        self.assertTrue((out[20:40, 10:30] == 1).all())
        self.assertTrue(((out[17, 12:28] > 0) & (out[17, 12:28] < 1)).all())
        self.assertEqual(out[:14].sum() + out[:, 36:].sum(), 0)
        with self.assertRaises(ValueError):
            b.cover(out, src, (10, 20, 30, 40, 500, 0), 5)

    def test_two_pieces_never_share_a_place_of_the_picture(self):
        st = b.Street(dict(PLAN, atlas=[200, 100]), None)
        piece = dict(u=[0, 1], v=[0, 1], soft=[0, 0, 0], at=[10, 10])
        img = np.full((40, 60, 3), 0.5, np.float32)
        atlas, where = b.sheet(st, [(piece, img), (dict(piece, at=[100, 10], turned=True), img)])
        self.assertEqual([w["size_px"] for w in where], [[60, 40], [40, 60]])
        self.assertTrue((atlas[4:10, 4:10] == 0.5).all())         # a rim of its own colours
        with self.assertRaises(ValueError):
            b.sheet(st, [(piece, img), (dict(piece, at=[60, 20]), img)])
        with self.assertRaises(ValueError):
            b.sheet(st, [(dict(piece, at=[170, 10]), img)])


if __name__ == "__main__":
    unittest.main()
