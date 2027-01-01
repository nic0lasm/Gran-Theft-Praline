"""The photographed blocks: plain volumes, windows, cutting along a border, and the script that places them."""

import importlib.util
import os
import sys
import tempfile
import unittest

import numpy as np

CITY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
HERE = os.path.join(CITY, "photo_blocks")


def load(name):
    spec = importlib.util.spec_from_file_location("photo_blocks_" + name, os.path.join(HERE, name + ".py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


try:
    import cv2  # noqa: F401
    import shapely
    from shapely import constrained_delaunay_triangles  # noqa: F401
    sys.path.insert(0, HERE)
    solid, b, lamps = load("solid"), load("build"), load("lamps")
except ImportError as e:             # the city tools are run by hand: their libraries are not all in the CI
    solid, b, lamps, missing = None, None, None, str(e)


@unittest.skipIf(solid is None, "needs opencv, scipy and shapely 2.1")
class Volumes(unittest.TestCase):
    def test_a_volume_is_closed_and_looks_outwards(self):
        court = shapely.Polygon([(0, 0), (10, 0), (10, 8), (0, 8)], [[(4, 3), (6, 3), (6, 5), (4, 5)]])
        p, n = solid.prism(court, -1.0, 5.0)
        p, n, _ = b.facing(p, n)
        area = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) / 2
        self.assertAlmostEqual(area[n[:, 1] > 0.5].sum(), 80 - 4)
        self.assertAlmostEqual(area[n[:, 1] < 0.5].sum(), 6 * (36 + 8))
        for q, m in zip(p, n):                       # a step along the normal leaves the walls
            x, _, z = q.mean(0) + 0.01 * m
            if m[1] < 0.5:
                self.assertFalse(court.contains(shapely.Point(x, z)))

    def test_the_storeys_of_a_volume_are_hollow_under_its_roofs(self):
        plan = solid.Plan([0, 0, 30, 30])
        roof = np.full(plan.shape, 9.0, np.float32)
        roof[:, 60:] = 15.0
        inner = np.zeros(plan.shape, bool)
        inner[20:100, 20:100] = True
        tris, normals = solid.storeys(plan, inner, roof, -2.2)
        t, n = np.concatenate(tris), np.concatenate(normals)
        flat = n[:, 1] > 0.5
        area = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1) / 2
        self.assertAlmostEqual(area[flat].sum(), 20 * 20, delta=25)              # one roof over each place, no floor
        self.assertEqual(sorted({round(float(y), 1) for y in t[flat][:, :, 1].ravel()}), [6.8, 12.8])

    def test_the_ground_floor_is_what_is_under_the_level(self):
        wall = np.array([[(0, 0, 0), (0, 10, 0), (4, 10, 0)], [(0, 0, 0), (4, 10, 0), (4, 0, 0)]], float)
        p, n = solid.below(wall, np.array([(0, 0, 1.0)] * 2), 3.0)
        area = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1).sum() / 2
        self.assertAlmostEqual(area, 12.0)
        self.assertEqual(p[:, :, 1].max(), 3.0)
        self.assertEqual(len(n), len(p))

    def test_a_wall_bent_by_a_hair_is_one_front(self):
        """Its bays are drawn from the normal, 600 m from the origin of the map: a fifth of a degree moves them by 2 m."""
        turn = np.radians([90.0, 90.2, 89.9, 0.0])                     # three pieces of a front, then the side street
        at = [np.array([10.0, 530.0])]
        for t in turn:
            at.append(at[-1] + 8 * np.array([np.sin(t), -np.cos(t)]))
        walls = [solid.prism_wall(a, b, 0, 4) for a, b in zip(at, at[1:])]
        tris, n = np.concatenate([w[0] for w in walls]), np.concatenate([w[1] for w in walls])
        out = solid.one_front(tris, n)
        self.assertEqual(len(np.unique(out[:6], axis=0)), 1)
        self.assertGreater(np.abs(out[6] - out[0]).max(), 0.5)
        self.assertLess(np.degrees(np.arccos((out * n).sum(1).clip(-1, 1))).max(), 3)
        along = tris[:6].reshape(-1, 3)[:, [0, 2]] @ out[0][[0, 2]]
        self.assertEqual(len(np.unique(np.floor(along / solid.BAND))), 1)              # one building from end to end

    def test_two_walls_of_a_front_keep_their_normals_in_the_file(self):
        p = np.array([[[0, 0, 0], [0, 4, 0], [8, 4, 0]], [[8, 4, 0], [8, 0, 0], [0, 0, 0]]], float)
        n = np.repeat(np.array([[0.0, 0, 1], [0.0018, 0, 1]])[:, None], 3, 1)
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "a.glb")
            b.write_glb(path, "a", dict(Plain=dict(P=p, N=n)))
            got = next(b.read_nodes(path))["N"]
        self.assertEqual([len(np.unique(t, axis=0)) for t in got], [1, 1])

    def test_a_torn_side_takes_the_wall_of_the_map_up_to_its_eaves(self):
        wall, front = solid.prism_wall((0, 0), (0, 30), -1, 28), solid.prism_wall((0, 30), (-20, 30), -1, 28)
        tris, n = np.concatenate([wall[0], front[0]]), np.concatenate([wall[1], front[1]])
        level = np.maximum(3.6, b.by_a_line([[0, 0, 0, 30, 22.0]], tris))
        low, _ = solid.below(tris, n, level)
        side = np.abs(low[:, :, 0]).max(1) < 0.1
        self.assertAlmostEqual(low[side][:, :, 1].max(), 22.0 + b.LAP)
        self.assertAlmostEqual(low[~side][:, :, 1].max(), 3.6)

    def test_a_wall_of_the_map_that_stands_in_the_street_goes_back(self):
        front, side = solid.prism_wall((1.1, 0), (1.2, 30), -1, 28), solid.prism_wall((1.2, 30), (-20, 30), -1, 28)
        far = solid.prism_wall((9, 0), (9, 30), -1, 28)
        p = np.concatenate([w[0] for w in (front, side, far)])
        n = np.repeat(np.concatenate([w[1] for w in (front, side, far)])[:, None], 3, 1).astype(float)
        before = p.copy()
        b.set_back(p, n, [0, 0, 0], 0, 30, 0, 0, 1.7, 0.9)          # seen from above, the street is on the left of the line
        self.assertAlmostEqual(np.abs(p[:2, :, 0] + 0.9).max(), 0)
        np.testing.assert_allclose(n[:2], np.tile((1.0, 0, 0), (2, 3, 1)), atol=1e-9)
        self.assertEqual(sorted({round(float(x), 2) for x in p[2:4, :, 0].ravel()}), [-20.0, -0.9])
        np.testing.assert_array_equal(p[4:], before[4:])

    def test_two_buildings_of_a_cell_are_told_apart(self):
        house = np.array([[(0, 0, 0), (0, 5, 0), (5, 5, 0)], [(0, 0, 0), (5, 5, 0), (5, 0, 0)]], float)
        self.assertEqual(list(b.buildings(np.concatenate([house, house + 20]))), [0, 0, 1, 1])


@unittest.skipIf(solid is None, "needs opencv, scipy and shapely 2.1")
class Photographs(unittest.TestCase):
    def test_a_window_whose_other_half_is_lost_is_left_out(self):
        points = np.arange(24, dtype=float).reshape(-1, 3)
        out = b.windows(points, np.array([[0, 1, 2], [0, 2, 3], [4, 5, 6]]))
        self.assertEqual(out.shape, (1, 6, 3))
        self.assertEqual(out[0, 5].tolist(), points[3].tolist())

    def test_a_lit_window_goes_to_the_opening_of_the_photograph(self):
        # a wall of 8 m by 8 with one window, 1.2 m by 2, its bars, and the survey's rectangles beside it and far from it
        picture = np.full((800, 800, 3), (150, 180, 200), np.uint8)
        picture[300:500, 340:460] = (70, 60, 55)
        picture[300:500, 396:404] = picture[355:361, 340:460] = 220
        p = np.array([[(0, 0, 0), (8, 0, 0), (8, 8, 0)], [(0, 0, 0), (8, 8, 0), (0, 8, 0)]], float)
        uv = p[:, :, :2] / 8
        uv[:, :, 1] = 1 - uv[:, :, 1]

        def pane(x0, y0, x1, y1):
            a, e, c, d = (x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)
            return [a, e, c, a, c, d]
        found = lamps.fitted(np.array([pane(3.0, 2.2, 5.6, 5.4), pane(3.5, 3.4, 4.5, 5.2), pane(1.5, 5.5, 2.7, 7.0)], float), p, uv, picture)
        self.assertEqual(len(found), 1)                     # two on the same window are one, a bare wall has none
        np.testing.assert_allclose(found[0].min(0), (3.4, 3.0, 0), atol=0.16)
        np.testing.assert_allclose(found[0].max(0), (4.6, 5.0, 0), atol=0.16)
        self.assertAlmostEqual(found[0][0][1], found[0][1][1])                        # its first side lies along the wall
        self.assertGreater(np.cross(found[0][1] - found[0][0], found[0][2] - found[0][0])[2], 0)
        picture[300:360, 340:460] = (45, 25, 20)            # a dark awning over the first 60 cm: the light starts under it
        found = lamps.fitted(np.array([pane(3.5, 3.4, 4.5, 5.2)], float), p, uv, picture)
        self.assertAlmostEqual(found[0][:, 1].max(), 4.4, delta=0.1)
        self.assertAlmostEqual(found[0][:, 1].min(), 3.0, delta=0.16)

    def test_the_light_follows_the_wall_and_stays_behind_an_awning(self):
        def rect(x0, y0, x1, y1, z0, z1):               # z0 at the bottom, z1 at the top
            a, e, c, d = (x0, y0, z0), (x1, y0, z0), (x1, y1, z1), (x0, y1, z1)
            return [(a, e, c), (a, c, d)]
        wall = rect(0, 0, 8, 8, 0, 0)
        pane = np.array([[(3, 2, 0.3), (5, 2, 0.3), (5, 6, 0.3), (3, 2, 0.3), (5, 6, 0.3), (3, 6, 0.3)]], float)
        p, n, at, window = lamps.laid(pane, np.array(wall, float))
        self.assertLess(np.abs(p[:, :, 2]).max(), 1e-9)                              # on the wall, not in front of it
        np.testing.assert_allclose(n, np.tile((0, 0, 1), (len(n), 1)), atol=1e-9)
        area = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1).sum() / 2
        self.assertAlmostEqual(area, 8 * lamps.PANE[0] * lamps.PANE[1], places=6)    # the frame stays the photograph's
        self.assertTrue((np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])[:, 2] > 0).all())
        np.testing.assert_allclose(at[:, :, 0], (p[:, :, 1] - 2) / 4, atol=1e-9)     # up, then along
        np.testing.assert_allclose(at[:, :, 1], (p[:, :, 0] - 3) / 2, atol=1e-9)
        p, _, _, _ = lamps.laid(pane, np.array(wall + rect(2, 5, 6, 6.2, 0.8, 0.5), float))
        self.assertTrue(len(p) and np.abs(p[:, :, 2]).max() < 1e-9)                  # nothing on the cloth
        p, _, _, _ = lamps.laid(pane, np.array(wall + rect(2, 3, 6, 6.2, 0.8, 0.5), float))
        self.assertEqual(len(p), 0)                                                  # the awning hides it all

    def test_a_front_beside_a_house_of_the_map_starts_on_a_straight_line(self):
        wall = np.array([[(x, y, 0), (x + 0.4, y, 0), (x + 0.1, y + 0.4, 0)] for x in np.arange(-2, 3, 0.35) for y in range(4)], float)
        on, q = b.beside(wall, (0, 0, 10, 0))
        self.assertTrue(on.any() and not on.all())
        self.assertGreaterEqual(q[on][:, :, 0].min(), -1e-9)
        np.testing.assert_array_equal(q[~on], wall[~on])

    def test_cutting_small_keeps_the_surface_and_the_picture(self):
        p = np.array([[(0, 0, 0), (4, 0, 0), (0, 3, 0)]], float)
        t = p[:, :, :2] * 40
        q, uv, (tex,) = b.cut_small(p, t, [np.array([7])], lambda q: np.ones(len(q), bool))
        area = np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1).sum() / 2
        self.assertAlmostEqual(area, 6.0)
        np.testing.assert_allclose(uv, q[:, :, :2] * 40)
        self.assertLessEqual(np.linalg.norm(q - np.roll(q, 1, 1), axis=2).max(), 0.5)
        self.assertEqual(set(tex), {7})

    def test_a_torn_piece_in_the_air_goes_and_a_chimney_stays(self):
        def panel(x, y, z, side):
            a, e, c, d = (np.array(v, float) for v in ((x, y, z), (x + side, y, z), (x + side, y + side, z), (x, y + side, z)))
            return np.array([[a, e, c], [a, c, d]])
        p = np.concatenate([panel(0, 4, 0, 10), panel(10.3, 4, 0, 2), panel(20, 5, 0, 2), panel(4, 17, 0, 1)])
        self.assertEqual(b.attached(p).tolist(), [True] * 4 + [False] * 2 + [True] * 2)
        self.assertEqual(b.attached(p, np.inf).tolist(), [True] * 4 + [False] * 4)       # in the survey itself

    def test_a_tower_gets_its_missing_storey_back(self):
        turn = np.arange(9) * np.pi / 4
        x, z = 4 * np.cos(turn), 4 * np.sin(turn)
        wall = [((x[k], y, z[k]), (x[k + 1], y, z[k + 1]), (x[k], y + 1, z[k])) for y in (0, 1, 2, 3, 8, 9) for k in range(8)]
        block = b.Block.__new__(b.Block)
        block.p = np.array(wall, float)
        block.t, block.tex, block.ground = np.zeros((48, 3, 2)), np.zeros(48, int), np.zeros(48, bool)
        (core, high), = b.repeat_storey(block, [[0, 0, 6, 4.0, 8.0]])
        level = block.p[:, :, 1].min(1)
        self.assertEqual([int((level == y).sum()) for y in range(10)], [8] * 10)        # 4 to 8 are filled
        self.assertEqual(len(block.t), len(block.p))
        self.assertLess(np.hypot(*np.array(core.exterior.coords).T).max(), 4)           # hidden inside the tower
        self.assertGreater(high, 8)

    def test_a_drawn_side_ends_at_its_eaves(self):
        wall = np.array([[(0, 0, 0), (8, 0, 0), (8, 30, 0)], [(0, 0, 0), (8, 30, 0), (0, 30, 0)]], float)
        line = (0, 0, 8, 0)
        p, _, _ = b.cut_small(wall, np.zeros((2, 3, 2)), [np.zeros(2)], lambda q: b.torn(q, line, np.inf)
                              & (q[:, :, 1].min(1) < 22) & (q[:, :, 1].max(1) > 22), 0.3)
        left = p[~b.torn(p, line, 22)]
        self.assertGreater(left[:, :, 1].min(), 21.6)

    def test_a_window_without_its_wall_does_not_shine_in_the_air(self):
        wall = np.array([[[0, 0, 0], [9, 0, 0], [9, 9, 0]], [[0, 0, 0], [9, 9, 0], [0, 9, 0]]], float)
        pane = np.array([[2, 2, 0.1], [3, 2, 0.1], [3, 3, 0.1], [2, 2, 0.1], [3, 3, 0.1], [2, 3, 0.1]])
        self.assertEqual(b.on_a_wall(np.array([pane, pane + [0, 0, 4]]), wall).tolist(), [True, False])

    def test_the_pieces_of_an_atlas_do_not_overlap(self):
        sizes = np.random.default_rng(1).integers(5, 60, (200, 2))
        at = b.shelves(sizes, 512, 1024)
        used = np.zeros((1024, 512), int)
        for (x, y), (w, h) in zip(at, sizes):
            used[y:y + h, x:x + w] += 1
        self.assertEqual(used.max(), 1)
        self.assertEqual(used.sum(), sizes.prod(1).sum())
        self.assertIsNone(b.shelves(sizes, 128, 128))


class Script(unittest.TestCase):
    def test_it_knows_every_slot_and_every_list_of_the_package(self):
        with open(os.path.join(CITY, "unreal", "place_photo_blocks.py"), encoding="utf-8") as f:
            script = f.read()
        with open(os.path.join(HERE, "build.py"), encoding="utf-8") as f:
            build = f.read()
        for word in ('"Photo"', '"Lamp"', '"Plain"', '"stands_for"', '"at_ue_cm"', '"cleared_cells"'):
            self.assertIn(word, script)
            self.assertIn(word.strip('"'), build)


if __name__ == "__main__":
    unittest.main()
