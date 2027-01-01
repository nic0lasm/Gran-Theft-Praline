"""Panels of the photographed fronts (tools/city/photo_fronts): relief, atlas and file format."""

import csv
import json
import os
import re
import struct
import sys
import tempfile
import unittest

import numpy as np

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "photo_fronts")
sys.path.insert(0, HERE)
import panel as relief_panel  # noqa: E402

try:
    import walk
except ImportError:         # needs opencv
    walk = None
try:
    import build
except ImportError:         # needs opencv and Pillow
    build = None
try:
    import names
except ImportError:         # needs Pillow
    names = None

try:
    import ground
except ImportError:         # needs opencv
    ground = None
try:
    import calm
    import joinery
    import plaster
except ImportError:         # needs opencv
    calm = joinery = plaster = None

BLOCK = {"ground": -0.6, "seam": 0.6, "attic": {"top": 12.0}}
SPEC = {"front": 0, "L": 10.0, "top": 11.0, "base": -0.5, "windows": [[2, 6, 3, 8], [5, 6, 6, 8]],
        "shop": [[1, 0.5, 4, 2.8]], "blind": [[7, 6, 8, 8]], "bands": [[10.5, 11, 0.4], [8.5, 9, 0.15]]}
WALL = {"org": np.array([10.0, 50.0]), "t": np.array([0.0, -1.0]), "y_cut": 3.5}


def make(spec=SPEC):
    us, ys, cells = relief_panel.relief(spec, BLOCK, WALL["y_cut"], 1)
    mesh = relief_panel.Mesh()
    relief_panel.add_front(mesh, WALL, spec, us, ys, cells, lambda u, y, low: [u / 10, y / 12])
    return mesh


class PhotoFronts(unittest.TestCase):
    def test_openings_are_sunk_and_mouldings_stand_out(self):
        mesh = make()
        face = {}
        for slot, s in mesh.slots.items():
            face[slot] = {round(p[0] - 10.0, 3) for p, n in zip(s["P"], s["N"]) if n[0] > 0.9}
        self.assertEqual(face["Window"], {round(relief_panel.OUT - relief_panel.SUNK, 3)})
        self.assertEqual(face["Shop"], {round(relief_panel.OUT - relief_panel.SUNK, 3)})
        self.assertIn(round(relief_panel.OUT + 0.4, 3), face["Wall"])
        self.assertGreater(min(min(v) for v in face.values() if v), 0.0)     # nothing behind the wall of the map

    def test_faces_look_at_the_street(self):
        for s in make().slots.values():
            p, n = np.array(s["P"]), np.array(s["N"])
            for a, b, c in np.array(s["I"]).reshape(-1, 3):
                cross = np.cross(p[b] - p[a], p[c] - p[a])
                if abs(cross @ n[a]) < 1e-9:        # the underside of a sill, lit as the wall is
                    self.assertLess(cross[1], 0)
                else:
                    self.assertGreater(cross @ n[a], 0)

    def test_the_sides_go_on_with_the_picture_of_the_outer_face(self):
        s = make().slots["Wall"]
        n, uv = np.array(s["N"])[::4], np.array(s["T"]).reshape(-1, 4, 2) * [10, 12]
        side, flat = uv[abs(n[:, 2]) > 0.9], uv[abs(n[:, 1]) > 0.9]
        self.assertGreater(np.ptp(side[:, :, 0], 1).min(), 0.04)     # never one stretched column of pixels
        self.assertGreater(np.ptp(flat[:, :, 1], 1).min(), 0.04)
        self.assertLess(np.ptp(side[:, :, 0], 1).max(), 1.0)

    def test_the_front_is_covered_once(self):
        area = 0.0
        for s in make().slots.values():
            p, n = np.array(s["P"]), np.array(s["N"])
            for a, b, c in np.array(s["I"]).reshape(-1, 3):
                if n[a][0] > 0.9:
                    area += np.cross(p[b] - p[a], p[c] - p[a])[0] / 2
        self.assertAlmostEqual(area, 10.0 * (12.0 + 0.6 + relief_panel.SKIRT), places=3)

    def test_the_panel_follows_the_wall_of_the_map(self):
        mesh = make(dict(SPEC, gap=[0.1, 0.3]))
        x = [p[0] for p, n in zip(mesh.slots["Window"]["P"], mesh.slots["Window"]["N"])]
        self.assertAlmostEqual(min(x), 10.0 + relief_panel.OUT - relief_panel.SUNK + 0.1 + 0.2 * 0.2, places=3)

    def test_a_panel_can_be_moved_along_the_wall_and_closed_far_behind_it(self):
        mesh = make(dict(SPEC, shift=[-0.5, 0.2], deep=1.4))
        p = np.array([p for s in mesh.slots.values() for p in s["P"]])
        self.assertAlmostEqual(50 - p[:, 2].max(), -0.5, places=5)      # u runs towards - z here
        self.assertAlmostEqual(50 - p[:, 2].min(), 10.2, places=5)
        self.assertAlmostEqual(p[:, 0].min(), 10.0 - relief_panel.BACK - 1.4, places=5)

    @unittest.skipIf(build is None, "opencv or Pillow is not installed")
    def test_an_end_lengthened_by_much_stretches_its_pier_only(self):
        spec = dict(SPEC, windows=[], shop=[], blind=[], bands=[], corner=[None, 1.2])
        us, ys, cells = relief_panel.relief(dict(spec, windows=[[8.5, 6, 9.5, 8]]), BLOCK, WALL["y_cut"], 1)
        mesh = relief_panel.Mesh()
        relief_panel.add_front(mesh, WALL, spec, us, ys, {k: cells[0, 0] for k in cells}, lambda u, y, low: [u / 10, y / 12])
        along = {(round(50 - p[2], 3), round(t[0] * 10, 3)) for p, t in zip(mesh.slots["Wall"]["P"], mesh.slots["Wall"]["T"])}
        self.assertIn((9.5, 9.5), along)            # the picture is at its place up to the last pier
        self.assertEqual(max(u for u, _ in along), 11.2)

    def test_a_front_can_have_its_own_pavement_and_no_attic(self):
        self.assertEqual(build.own(SPEC, BLOCK), BLOCK)
        here = build.own(dict(SPEC, ground=0.1, attic=False), BLOCK)
        self.assertEqual((here["ground"], here["attic"]["top"]), (0.1, SPEC["top"]))
        self.assertEqual(BLOCK["ground"], -0.6)

    def test_only_the_dormers_rise_above_the_wall_of_the_map(self):
        top = SPEC["top"]
        low, high = ([[u, top], [u, top + h], [u + 1, top + h], [u + 1, top]] for u, h in ((1, 0.5), (3, 2.0)))
        attic = dict(top=top + 2.2, wall=top + 1, roof=[0, 0, 0], dormers=[dict(line=low), dict(line=high)])
        us, ys, _ = relief_panel.relief(SPEC, dict(BLOCK, attic=attic), 0.0, 1)
        self.assertEqual(max(ys), top + 1)
        mesh = relief_panel.Mesh()
        wall = dict(org=np.zeros(2), t=np.array([1.0, 0.0]))
        relief_panel.add_dormers(mesh, wall, SPEC, attic, lambda u, y, low: [u, y])
        s = mesh.slots["Wall"]
        P, N = np.array(s["P"]), np.array(s["N"])
        self.assertEqual((P[:, 0].min(), P[:, 0].max(), P[:, 1].max()), (3, 4, top + 2))
        face = P[N[:, 2] > 0.9]
        self.assertEqual(len(face), 9)                      # three triangles, turned to the street
        self.assertTrue((face[:, 2] > P[:, 2].min() + 2).all())
        tri = P[np.array(s["I"]).reshape(-1, 3)]
        g = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        self.assertTrue(((g * N[np.array(s["I"])[::3]]).sum(1) > 0).all())      # none is flat or turned inside out

    @unittest.skipIf(build is None, "needs opencv")
    def test_the_sky_between_the_dormers_becomes_a_roof(self):
        sky = np.full((400, 400, 3), 255, np.uint8)
        attic = dict(top=12.0, wall=11.0, roof=[90, 90, 90], dormers=[dict(line=[[1, 10], [1, 11.5], [2, 11.5], [2, 10]])])
        out = build.roof_strip(sky, 12.0, 10.0, attic, 300)
        px = build.PX
        self.assertEqual(out.shape, (int(2 * px), 300, 3))
        self.assertGreater(out[int(1.5 * px), int(1.5 * px)].min(), 250)
        self.assertLess(np.delete(out, np.s_[int(px) - 3:int(2 * px) + 4], 1).max(), 100)

    def test_the_ground_floor_reaches_the_pavement(self):
        self.assertAlmostEqual(relief_panel.to_world(-0.5, SPEC, BLOCK, 3.5), -0.6)
        self.assertAlmostEqual(relief_panel.to_world(5.0, SPEC, BLOCK, 3.5), 5.0)

    def test_street_pictures_are_stretched_evenly_from_the_pavement_to_the_top(self):
        spec = dict(SPEC, street={}, base=0.1)
        to_world = lambda y: relief_panel.to_world(y, spec, BLOCK, 3.5)
        self.assertAlmostEqual(to_world(0.1), -0.6)
        self.assertAlmostEqual(to_world(11.0), 11.0)
        self.assertAlmostEqual(to_world(relief_panel.join_of(spec, BLOCK)), relief_panel.JOIN)
        self.assertAlmostEqual(to_world(8) - to_world(7), to_world(3) - to_world(2))

    def test_each_face_stays_in_one_picture_of_the_atlas(self):
        us, ys, cells = relief_panel.relief(SPEC, BLOCK, WALL["y_cut"], 1)
        self.assertIn(relief_panel.JOIN, ys)
        seen = []
        relief_panel.add_front(relief_panel.Mesh(), WALL, SPEC, us, ys, cells,
                               lambda u, y, low: seen.append((y, low)) or [0, 0])
        for y, low in seen:
            self.assertTrue(y <= relief_panel.JOIN if low else y >= relief_panel.JOIN, (y, low))

    def test_the_end_of_a_front_can_take_a_plain_stretch(self):
        us, ys, cells = relief_panel.relief(SPEC, BLOCK, WALL["y_cut"], 1)

        def read(**more):
            seen = set()
            relief_panel.add_front(relief_panel.Mesh(), WALL, dict(SPEC, **more), us, ys, cells,
                                   lambda u, y, low: seen.add((round(u, 3), low)) or [0, 0])
            return seen
        new = read(side=[None, [4.21, 4.67]]) - read()
        self.assertEqual(new, {(4.21, True), (4.67, True)})         # the right end only, and only its ground floor

    def test_awnings_and_balconies_stand_out_with_square_corners(self):
        spec = dict(SPEC, awnings=[[[1, 4, 3.4], [1.5, 4.8, 2.9], 0.2, 0.7]], balconies=[[2, 6, 6, 7, 0.5]])
        us, ys, cells = relief_panel.relief(spec, BLOCK, WALL["y_cut"], 1)
        mesh = relief_panel.Mesh()
        fix = lambda y: relief_panel.to_world(y, spec, BLOCK, WALL["y_cut"])
        relief_panel.add_front(mesh, WALL, spec, us, ys, cells, lambda u, y, low: [u / 10, y / 12], fix)
        p = np.array(mesh.slots["Awning"]["P"])     # a slot of its own: nothing collides with it
        cloth = p[np.isclose(p[:, 0], 10 + relief_panel.OUT + 0.7)]
        self.assertAlmostEqual(cloth[:, 1].max(), fix(2.9), places=5)
        # above the pavement, under its own top edge although the picture shows it slanted
        self.assertAlmostEqual(50 - cloth[:, 2].min(), 4.0, places=5)
        self.assertAlmostEqual(50 - cloth[:, 2].max(), 1.0, places=5)
        # behind it, the wall goes on as in a mirror, not as one stretched line of pixels
        s = mesh.slots["Wall"]
        behind = np.isclose(np.array(s["P"])[:, 0], 10 + relief_panel.OUT + 0.01)
        self.assertGreater(np.ptp(np.array(s["T"])[behind][:, 1]) * 12, 0.6)
        rail = p[np.isclose(p[:, 0], 10 + relief_panel.OUT + 0.5)]
        self.assertAlmostEqual(rail[:, 1].max(), 7.0, places=5)

    def balcony(self, box, **more):
        spec = dict(SPEC, balconies=[box], **more)
        us, ys, cells = relief_panel.relief(spec, BLOCK, WALL["y_cut"], 1)
        mesh = relief_panel.Mesh()
        relief_panel.add_front(mesh, WALL, spec, us, ys, cells, lambda u, y, low: [u / 10, y / 12], lambda y: y)
        s = mesh.slots["Awning"]
        return mesh, np.array(s["P"])[s["I"]].reshape(-1, 3, 3), np.array(s["N"])[s["I"]].reshape(-1, 3, 3)

    def test_a_balcony_is_seen_from_outside_on_every_side(self):
        _, p, _ = self.balcony([2, 6, 6, 7, 0.5])       # its two ends looked inwards: from the street they were not there
        seen = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
        away = p.mean(1) - (p.min((0, 1)) + p.max((0, 1))) / 2
        self.assertEqual(len(p), 10)
        self.assertTrue(((seen * away).sum(1) > 0).all())

    def test_a_balcony_stops_square_at_a_corner_of_the_house(self):
        _, p, _ = self.balcony([0, 6, 10, 7, 0.8], ends=[1, 1])
        self.assertAlmostEqual(p[:, :, 2].min(), 40.0, places=2)
        self.assertAlmostEqual(p[:, :, 2].max(), 50.0, places=2)

    def test_a_lantern_level_with_the_wall_draws_no_line_under_a_sill(self):
        mesh, p, n = self.balcony([2, 6, 6, 7, 0.2])
        under = np.isclose(p[:, :, 1], 6).all(1)
        self.assertTrue(under.any() and np.allclose(n[under], [1, 0, 0]))
        _, p, n = self.balcony([2, 6, 6, 7, 0.8])       # a true balcony keeps its dark or lit underside
        self.assertTrue(np.allclose(n[np.isclose(p[:, :, 1], 6).all(1)], [0, -1, 0]))
        s = mesh.slots["Wall"]
        p, n = np.array(s["P"])[s["I"]].reshape(-1, 3, 3), np.array(s["N"])[s["I"]].reshape(-1, 3, 3)
        flat = np.ptp(p[:, :, 1], axis=1) < 1e-6
        down = flat & (np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])[:, 1] < 0)
        thin = down & (np.ptp(p[:, :, 0], axis=1) <= relief_panel.THIN)
        self.assertTrue(thin.any() and np.allclose(n[thin], [1, 0, 0]))
        self.assertTrue((down & ~thin).any() and np.allclose(n[down & ~thin], [0, -1, 0]))      # cornices

    def test_a_balcony_across_the_joint_keeps_to_one_picture(self):
        spec = dict(SPEC, balconies=[[2, relief_panel.JOIN - 0.1, 6, relief_panel.JOIN + 1, 0.5]])
        us, ys, cells = relief_panel.relief(spec, BLOCK, WALL["y_cut"], 1)
        mesh = relief_panel.Mesh()
        relief_panel.add_front(mesh, WALL, spec, us, ys, cells, lambda u, y, low: [u / 10, 1.0 if low else 0.0], lambda y: y)
        faces = np.array(mesh.slots["Awning"]["T"]).reshape(-1, 4, 2)
        self.assertEqual(len(faces), 5)
        self.assertTrue(np.all(np.ptp(faces[:, :, 1], axis=1) == 0))

    @unittest.skipUnless(walk, "opencv is not installed")
    def test_trees_disappear_from_several_pictures(self):
        rng = np.random.default_rng(1)
        wall = np.repeat(np.repeat(rng.integers(90, 200, (30, 40, 3)), 10, 0), 10, 1).astype(np.uint8)
        pics = []
        for k in range(5):
            p = np.roll(wall, (k - 2, 2 - k), (0, 1))       # badly laid by up to 2 pixels
            p[:, 60 * k + 40:60 * k + 60] = 10              # a trunk, somewhere else each time
            pics.append(p)
        out = walk.clear(np.stack(pics), 50, 62.5).astype(int)
        inside = np.s_[20:-20, 20:-20]
        self.assertLess(np.percentile(np.abs(out - wall)[inside], 90), 25)
        self.assertGreater(out[inside].min(), 60)

    @unittest.skipUnless(walk, "opencv is not installed")
    def test_plane_of_a_picture(self):
        fit = walk.plane_of([[0, 0, 1, 2], [10, 0, 11, 2], [10, 20, 11, 22], [0, 20, 1, 22]])
        self.assertTrue(np.allclose(fit @ [5, 5, 1] / (fit @ [5, 5, 1])[2], [6, 7, 1]))

    @unittest.skipIf(walk is None, "opencv is not installed")
    def test_a_patch_takes_the_light_of_the_picture_around_it(self):
        wall = np.full((300, 400, 3), 160, np.uint8)
        wall[200:260, 100:300] = (160, 80, 0)                       # a parasol
        other = np.tile(np.linspace(60, 100, 400)[None, :, None], (300, 1, 3)).astype(np.uint8)     # darker on the left
        out = walk.patched(wall, other, [80, 180, 320, 300], 50)
        self.assertLess(np.abs(out.astype(int) - 160).max(), 14)

    @unittest.skipIf(build is None, "opencv or Pillow is not installed")
    def test_each_bay_comes_from_the_picture_before_it(self):
        street = build.street
        shown = {"aa": (90, 60, 30), "bb": (60, 40, 20), "cc": (120, 90, 60)}       # the second one is darker
        real, street.view = street.view, lambda img, w, q, u0, u1, y0, y1, px, fit=None: np.full(
            (round((y1 - y0) * px), round((u1 - u0) * px), 3), shown[img], np.uint8)
        try:
            out, names = street.paint_strips(dict(L=9.0), lambda i: i, {k: None for k in shown},
                                             {"strips": [[3.0, "aa"], [6.0, "bb"], [9.0, "cc", 0.5]]}, px=20)
        finally:
            street.view = real
        self.assertEqual(names, [[0.0, 3.0, "aa"], [3.0, 6.0, "bb"], [6.0, 9.0, "cc"]])
        self.assertTrue(np.abs(out[5, 20].astype(int) - (90, 60, 30)).max() <= 1)
        self.assertTrue(np.abs(out[5, 90].astype(int) - (90, 60, 30)).max() <= 3)       # in the light of the first
        self.assertTrue(np.abs(out[5, 150].astype(int) - (60, 45, 30)).max() <= 1)      # in its own

    @unittest.skipIf(build is None, "opencv or Pillow is not installed")
    def test_the_foot_of_the_wall_follows_the_street_of_the_map(self):
        street, px, y1 = build.street, 20, 6.0
        height = y1 - (np.arange(140) + 0.5) / px                   # 6 m down to 1 m under the ground
        img = np.repeat(np.repeat((100 + 20 * height)[:, None, None], 80, 1), 3, 2).astype(np.uint8)
        out = street.levelled(img, px, y1, [[0, 0.0, 0.0], [4, 0.5, -0.5]]).astype(float)
        self.assertLess(np.abs(out[:, 1] - img[:, 1]).max(), 3)      # level where the picture is
        at = lambda y: out[int((y1 - y) * px), -1, 0]
        self.assertLess(abs(at(-0.5) - (100 + 20 * 0.5)), 3)        # the pavement seen at 0.5 m goes down to -0.5 m
        self.assertLess(abs(at(2.0) - (100 + 20 * 2.5)), 3)         # halfway to the storeys, halfway of the move
        self.assertLess(np.abs(out[:28, -1] - img[:28, -1]).max(), 2)       # nothing moves above

    @unittest.skipIf(build is None, "opencv or Pillow is not installed")
    def test_what_hangs_before_the_wall_is_found_on_another_picture(self):
        street, asked = build.street, []
        wall = dict(L=8.0, org=np.array([0.0, 0.0]), t=np.array([1.0, 0.0]))
        q = [2.0, 2.0, 6.0, 0, 0, 0]                     # an eye 6 m before the wall, at u = 2
        real = street.view, street.station
        street.station = lambda w, q: (q[0], q[2])
        street.view = lambda img, w, q, u0, u1, y0, y1, px: asked.append((w["org"], u0, u1, y0, y1)) or np.zeros((9, 9, 3), np.uint8)
        try:
            pic = street.seen_through(wall, q, None, None, 1.5, 0.0, 4.0, 10)
        finally:
            street.view, street.station = real
        self.assertEqual(pic.shape, (40, 80, 3))
        self.assertTrue(np.allclose(asked[0][0], [0, 1.5]))                  # on its own plane
        self.assertTrue(np.allclose(asked[0][1:], (0.5, 6.5, 0.5, 3.5)))     # a quarter of the way to the eye

    @unittest.skipIf(build is None, "opencv or Pillow is not installed")
    def test_pictures_of_the_atlas_do_not_overlap(self):
        sizes = {0: (800, 2500), 1: (780, 1400), 2: (500, 1500), 3: (480, 2400), 4: (300, 900)}
        place, height = build.shelves(sizes)
        used = np.zeros((height, build.ATLAS_W), int)
        for k, (x, y) in place.items():
            h, w = sizes[k]
            used[y - build.MARGIN:y + h + build.MARGIN, x - build.MARGIN:x + w + build.MARGIN] += 1
        self.assertEqual(used.max(), 1)
        self.assertEqual(used.sum(), sum((h + 2 * build.MARGIN) * (w + 2 * build.MARGIN) for h, w in sizes.values()))

    def test_every_name_has_its_sign_and_its_own_shopfront(self):
        folder = os.path.join(HERE, "names")
        for name in os.listdir(folder):
            with open(os.path.join(folder, name), encoding="utf-8") as f:
                zone = json.load(f)
            self.assertEqual({n for _, _, n in zone["at"]}, set(zone["signs"]))
            places = [(x, z) for x, z, _ in zone["at"]]
            self.assertEqual(len(places), len(set(places)))

    @unittest.skipUnless(names, "Pillow is not installed")
    def test_a_name_hangs_on_the_fascia_and_reads_from_the_street(self):
        row = dict(typology="haussmann", kind="shopfront_closed", building_id="b", width_m="3.3", height_m="4.2",
                   ue_x="1000", ue_y="5000", ue_z="-60", ue_yaw="0")           # looks towards + x
        p, n = names.corners(row)
        self.assertEqual(n, [1.0, 0.0, 0.0])
        self.assertTrue(all(9.95 < q[0] < 10.25 for q in p))
        self.assertAlmostEqual((p[0][1] + p[2][1]) / 2, -0.6 + 2.95)
        self.assertGreater(p[0][2], p[1][2])        # from the street, looking towards - x, + z is on the left
        self.assertAlmostEqual(p[0][2] - p[1][2], 2.62)

    def test_a_ground_floor_alone_stops_under_the_storey(self):
        spec = dict(SPEC, top=3.7, windows=[], shop=[[1, 0.5, 4, 2.8]], blind=[], bands=[[3.4, 3.7, 0.1]], base=-0.6)
        us, ys, cells = relief_panel.relief(spec, dict(BLOCK, seam=0.0, attic={"top": 3.7}), 0.0, 1)
        self.assertEqual(max(ys), 3.7)
        mesh = relief_panel.Mesh()
        relief_panel.add_front(mesh, WALL, spec, us, ys, cells, lambda u, y, low: [u / 10, y / 12])
        self.assertEqual(max(p[1] for p in mesh.slots["Wall"]["P"]), 3.7)

    @unittest.skipIf(build is None, "needs opencv")
    def test_the_ground_floor_of_a_photographed_block_is_all_street_picture(self):
        """Above JOIN too: the survey from the air is blurred there, and the name of the shop goes across."""
        g, y1 = build.street.G, build.street.Y1
        seen = np.full((int((y1 + 1.05) * g), int(4 * g), 3), 90, np.uint8)
        seen[int((y1 - 5.2) * g):int((y1 - 4.8) * g)] = 200                      # the letters
        wall = dict(WALL, y_top=12.0, street=seen, ground=None, upper=np.full((int(12 * build.PX), int(4 * build.PX), 3), 90, np.uint8))
        spec = {"front": 0, "L": 4.0, "top": 5.4, "base": -0.5, "ground": -0.5, "street": {}, "alone": True, "attic": False}
        p = build.picture({0: wall}, spec, build.own(spec, BLOCK), None, 100.0)
        self.assertEqual(p["high"].shape[:2], (int(round(0.4 * g)), int(4 * g)))
        self.assertEqual((p["px"], p["top"]), (g, 5.4))
        self.assertGreater(p["high"][int(0.25 * g):].min(), 1.5 * p["high"][:int(0.15 * g)].max())

    @unittest.skipUnless(ground, "opencv is not installed")
    def test_a_flat_view_looks_where_it_is_told(self):
        img = np.zeros((180, 360, 3), np.uint8)
        img[78:83, 268:273] = 255                    # 90 degrees to the right, 10 above the horizon
        seen = ground.look(img, 90, 10, 0, 60, 201, 101)
        y, x = np.argwhere(seen[..., 0] > 128).mean(0)
        self.assertLess(abs(x - 100) + abs(y - 50), 6)       # 3.5 px per degree, pixels half a degree off

    @unittest.skipUnless(ground, "opencv is not installed")
    def test_a_clean_piece_covers_what_stood_before_the_wall(self):
        img = np.full((250, 500, 3), 150, np.uint8)
        img[150:, 300:400] = 0
        ground.cover(img, 2.0, [2.3, 0, 3.3, 0.9], [0.5, 0, 0.8, 0.9], True)
        self.assertGreater(img[:, 295:405].min(), 140)

    @unittest.skipUnless(joinery, "opencv is not installed")
    def test_the_glass_drawn_again_stays_in_its_frame_and_is_lit_from_inside(self):
        front = dict(left=10, right=310, top=20, sill=157, foot=227, parts=(("panes", 10, 210, 2), ("door", 210, 310, 2)))
        atlas = np.full((260, 330, 3), 128, np.uint8)
        out = joinery.redraw(atlas, front)
        self.assertEqual(out.shape, atlas.shape)
        inner = np.zeros(atlas.shape[:2], bool)
        inner[20:227, 10:310] = True
        self.assertTrue((out[~inner] == 128).all())                     # the photograph around it is not touched
        self.assertTrue((out == joinery.redraw(atlas, front)).all())    # the same drawing every time
        glass, base = out[30:150, 20:200], out[165:225, 14:206].reshape(-1, 3).mean(0)
        self.assertGreater(glass[:, :, 2].mean(), glass[:, :, 0].mean())
        self.assertLess(glass.mean(), 90)
        self.assertGreater(base[2], 2 * base[1])                        # red wood

    @unittest.skipUnless(calm, "opencv is not installed")
    def test_dark_glass_loses_its_specks_and_the_rest_is_left_alone(self):
        rng = np.random.default_rng(1)
        img = np.clip(rng.normal(35, 14, (120, 160, 3)), 0, 255).astype(np.uint8)
        img[:, 70:90] = (30, 20, 150)
        out = calm.clean(img, [((10, 10, 150, 110), 0.78)])
        spread = lambda a: np.ptp(a[20:100, 20:60].astype(int), axis=2).mean()  # noqa: E731
        self.assertLess(spread(out), spread(img) / 3)
        self.assertGreater(out[20:100, 20:60].mean(), img[20:100, 20:60].mean())
        self.assertGreater(int(out[60, 80, 2]), int(out[60, 80, 0]) + 80)      # the red mullion stays red
        np.testing.assert_array_equal(out[:10], img[:10])

    @unittest.skipUnless(plaster, "opencv is not installed")
    def test_two_fronts_of_a_house_get_one_plaster(self):
        rng = np.random.default_rng(2)
        img = np.zeros((120, 200, 3), np.uint8)
        img[:] = (110, 160, 205)                                                # orange plaster, BGR
        img = np.clip(img + rng.normal(0, 5, (120, 200, 1)), 0, 255).astype(np.uint8)
        img[30:70, 40:80] = (150, 110, 80)                                      # a blue shutter
        out = plaster.match(img, [((0, 0, 160, 120), (180, 131, 137))])
        wall = plaster.cv2.cvtColor(out[80:110, 10:150], plaster.cv2.COLOR_BGR2LAB).reshape(-1, 3).mean(0)
        self.assertLess(np.abs(wall - (180, 131, 137)).max(), 3)
        self.assertLess(np.abs(out[36:64, 46:74].astype(int) - img[36:64, 46:74]).max(), 4)
        np.testing.assert_array_equal(out[:, 160:], img[:, 160:])

    def test_glb(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "a.glb")
            relief_panel.write_glb(path, "SM_Test", make())
            with open(path, "rb") as f:
                data = f.read()
        magic, _, size = struct.unpack("<4sII", data[:12])
        self.assertEqual((magic, size), (b"glTF", len(data)))
        g = json.loads(data[20:20 + struct.unpack("<I", data[12:16])[0]])
        self.assertEqual([m["name"] for m in g["materials"]], ["PhotoFront_Wall", "PhotoFront_Window", "PhotoFront_Shop"])

    def test_every_block_file_is_complete(self):
        folder = os.path.join(HERE, "blocks")
        for name in os.listdir(folder):
            with open(os.path.join(folder, name), encoding="utf-8") as f:
                b = json.load(f)
            self.assertEqual(b["block"] + ".json", name)
            for s in b.get("fronts", [dict(b, front=0, windows=[])]):       # a ground floor alone has no fronts
                for u0, y0, u1, y1 in s["windows"] + s["shop"] + s.get("blind", []):
                    self.assertTrue(u0 < u1 and y0 < y1, (name, s["front"]))

    def test_every_street_picture_has_its_author_and_licence(self):
        with open(os.path.join(HERE, "credits.csv"), encoding="utf-8") as f:
            rows = list(csv.DictReader(f))
        self.assertEqual({r["licence"] for r in rows}, {"Licence Ouverte 2.0", "CC BY-SA 4.0"})
        self.assertTrue(all(r["author"] and r["date"] for r in rows))
        folder = os.path.join(HERE, "blocks")
        for name in os.listdir(folder):
            with open(os.path.join(folder, name), encoding="utf-8") as f:
                used = set(re.findall(r'"([0-9a-f]{8})(?:-[0-9a-f-]{27})?"', f.read()))
            known = {r["picture"][:8] for r in rows if name[:-5] in r["blocks"].split()}
            self.assertEqual(used - known, set(), name)

    @unittest.skipIf(build is None, "opencv or Pillow is not installed")
    def test_a_face_on_a_poster_is_blurred_and_nothing_around_it(self):
        img = np.random.default_rng(2).integers(0, 255, (80, 60, 3)).astype(np.uint8)
        before = img.copy()
        build.veil(img[20:60, 15:45])
        inside = np.ones((80, 60), bool)
        inside[20:60, 15:45] = False
        self.assertTrue((img == before)[inside].all())
        self.assertLess(img[32:48, 24:36].std(), before[32:48, 24:36].std() / 3)


if __name__ == "__main__":
    unittest.main()
