"""The ground of the square: filling, hedges, grain, and the place it takes in the city material."""

import importlib.util
import json
import os
import re
import sys
import tempfile
import types
import unittest

CITY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")


def load(name, *path):
    spec = importlib.util.spec_from_file_location(name, os.path.join(CITY, *path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


try:
    import numpy as np
    b = load("square_ground_build", "square_ground", "build.py")
except ImportError:             # the city tools are run by hand: their libraries are not all in the CI
    b = None


@unittest.skipIf(b is None, "needs opencv and numpy")
class Ground(unittest.TestCase):
    def test_a_hole_is_filled_along_the_rows_and_nothing_else_moves(self):
        h, w, along = 120, 200, 0.379
        ys, xs = np.mgrid[:h, :w]
        img = np.where(((ys - along * xs) % 20 < 10)[..., None], 200, 80).astype(np.uint8).repeat(3, 2)
        hole = np.zeros((h, w), bool)
        hole[50:80, 90:120] = True
        broken = img.copy()
        broken[hole] = 0
        done = b.fill_rows(broken, hole, along)
        self.assertLess(np.abs(done[55:75, 95:115].astype(int) - img[55:75, 95:115]).mean(), 20)
        self.assertTrue((done[:40] == img[:40]).all())

    def test_a_hedge_leaves_a_way_through_where_people_walk(self):
        path = np.array([(5.0, z / 2) for z in range(-20, 21)])
        pieces, left_out = b.hedge_pieces([[0, 0, 20, 0, 3]], path, None, lambda x, z: -1.0)
        self.assertEqual(len(pieces) + left_out, 10)
        self.assertGreater(left_out, 0)
        for x, _, z, _, length, _ in pieces:
            self.assertGreater(abs(x / 100 - 5.0) - length / 200, 0.8)
            self.assertEqual(z, -100.0)

    def test_the_grain_changes_nothing_on_average_and_repeats_without_a_seam(self):
        tile, normal = b.detail(size=256)
        for c in range(3):
            self.assertAlmostEqual(tile[..., c].mean() / 255, 0.5, delta=0.02)
        n = normal.astype(int)
        inside = np.abs(n[:, 1:] - n[:, :-1]).mean()
        self.assertLess(np.abs(n[:, 0] - n[:, -1]).mean(), 1.5 * inside)
        self.assertLess(np.abs(n[0] - n[-1]).mean(), 1.5 * inside)


class Node:
    count = 0

    def __init__(self, *inputs, description=""):
        Node.count += 1
        self.name, self.fed, self.description = "%s_%d" % (type(self).__name__, Node.count), list(inputs), description

    def get_name(self):
        return self.name

    def get_editor_property(self, key):
        return getattr(self, key)


KINDS = ("LinearInterpolate", "Custom", "Constant", "Constant3Vector", "Multiply", "Add")
L, C, K, V, M, A = (type("MaterialExpression" + k, (Node,), {}) for k in KINDS)


class Material(unittest.TestCase):
    """The order of apply_city_materials.ground_material(): far view, square, border, river, weather."""

    def script(self):
        unreal = types.ModuleType("unreal")
        for k, cls in zip(KINDS, (L, C, K, V, M, A)):
            setattr(unreal, "MaterialExpression" + k, cls)
        prop = types.SimpleNamespace(MP_BASE_COLOR=0, MP_ROUGHNESS=1, MP_NORMAL=2)
        unreal.MaterialProperty = prop
        unreal.EditorAssetLibrary = None
        unreal.AssetToolsHelpers = types.SimpleNamespace(get_asset_tools=lambda: None)
        unreal.MaterialEditingLibrary = types.SimpleNamespace(
            get_material_property_input_node=lambda m, p: m[p], get_inputs_for_material_expression=lambda m, e: e.fed)
        unreal.Paths = types.SimpleNamespace(convert_relative_path_to_full=lambda p: p, project_dir=lambda: os.path.join(CITY, "..", "x"))
        with open(os.path.join(CITY, "unreal", "place_square_ground.py"), encoding="utf-8") as f:
            text = f.read()
        self.assertTrue(text.rstrip().endswith("\nmain()"))
        old, sys.modules["unreal"] = sys.modules.get("unreal"), unreal
        try:
            space = {"__file__": "place_square_ground.py", "__name__": "place"}
            exec(compile(text.rstrip()[:-len("main()")], "place_square_ground.py", "exec"), space)  # noqa: S102
        finally:
            sys.modules.pop("unreal")
            if old is not None:
                sys.modules["unreal"] = old
        return space

    def material(self, grains=1):
        inside, border, keep, water = M(K(), K()), M(K(), K()), K(), K()
        slabs = L(V(), M(V(), K()), K())
        far = L(V(), slabs, keep)
        tone = L(V(), V(), A(C(description="SandGrain"), K()) if grains else K())
        sand = L(far, tone, inside)
        colour = M(L(L(sand, V(), border), V(), water), K())
        rough = L(L(K(), K(), keep), K(), inside)
        normal = L(L(V(), V(), K()), V(), inside)
        return (colour, L(L(rough, K(), water), K(), K()), L(normal, V(), water)), sand, rough, normal

    def test_the_sand_is_found_in_the_colour_the_roughness_and_the_normal(self):
        s = self.script()
        mat, sand, rough, normal = self.material()
        self.assertEqual(s["find_sand"](s["Walk"](mat)), (sand.name, rough.name, normal.name))

    def test_the_photograph_is_wired_from_end_to_end(self):
        s = self.script()
        mat, sand, rough, normal = self.material()
        made, wires = [], []

        def create(_, cls, x, y):
            made.append(cls)
            e = Node()
            e.set_editor_property = lambda k, v: setattr(e, k, v)
            return e
        unreal, any_name = s["unreal"], type("AnyName", (), {"__getattr__": lambda self, k: k})()
        lib = unreal.MaterialEditingLibrary
        lib.create_material_expression = create
        lib.connect_material_expressions = lambda a, out, b, pin: wires.append((a, b, pin)) or True
        lib.recompile_material = lambda m: None
        unreal.EditorAssetLibrary = s["eal"] = types.SimpleNamespace(save_loaded_asset=lambda m: True)
        for k in ("ComponentMask", "TextureSample", "WorldPosition", "TruncateLWC", "Subtract", "Constant2Vector"):
            setattr(unreal, "MaterialExpression" + k, k)
        unreal.CustomMaterialOutputType = unreal.MaterialSamplerType = unreal.SamplerSourceMode = any_name
        unreal.LinearColor = lambda *v: v
        unreal.CustomInput = lambda: types.SimpleNamespace(set_editor_property=lambda k, v: None)
        plan = {"box_ue_cm": [-25800.0, 47000.0, 5800.0, 72200.0], "tile_cm": 160.0}
        tex = {s[k]: k for k in ("GROUND", "KIND", "DETAIL", "NORMAL")}
        self.assertEqual(s["lay"](mat, plan, tex), ["colour", "roughness", "normal"])
        self.assertEqual(made.count("TextureSample"), 5)
        self.assertEqual({b for a, b, pin in wires if pin == "B"} & {sand, rough, normal}, {sand, rough, normal})

    PLAN = {"from_ue_cm": [100.0, 200.0], "along": [0.0, 1.0], "size": [400, 200], "px_per_m": 10.0, "pieces": [
        {"u_cm": [500.0, 1500.0], "v_cm": [-200.0, 300.0], "turned": False, "at_px": [8, 8], "soft_cm": [0, 0, 0]},
        {"u_cm": [100.0, 500.0], "v_cm": [-400.0, 400.0], "turned": True, "at_px": [8, 100], "soft_cm": [20, 0, 50]}]}

    def test_each_place_of_a_street_reads_its_own_stones(self):
        code = self.script()["street_code"](self.PLAN)

        def read(x, y):         # the few lines of the node, as Python
            names = {"P": (x, y), "d": (x - 100.0, y - 200.0), "saturate": lambda k: min(1.0, max(0.0, k)), "min": min}
            names["u"], names["v"] = names["d"][1], -names["d"][0]
            best = (0.0, 0.0, 0.0)
            for line in code.split("\n")[3:-1]:
                if line.startswith("s ="):
                    names["s"] = eval(line[4:-1], names)  # noqa: S307
                elif line.startswith("q ="):
                    names["q"] = eval(line[4:-1].replace("float2", ""), names)  # noqa: S307
                elif names["s"] > best[2]:
                    at = [int(k) for k in re.search(r"\+ float2\((\d+), (\d+)\)", line).groups()]
                    best = (names["q"][0] * 0.1 + at[0], names["q"][1] * 0.1 + at[1], names["s"])
            return best
        self.assertEqual(read(100.0, 1200.0), (8 + 50.0, 8 + 20.0, 1.0))      # u = 1000, v = 0
        self.assertEqual(read(200.0, 500.0), (8 + 30.0, 100 + 20.0, 1.0))     # u = 300, v = -100, turned
        self.assertEqual(read(100.0, 700.0)[2], 1.0)                          # no gap where the two pieces meet
        self.assertEqual(read(100.0, 310.0)[2], 0.5)                          # gives way at its first end
        self.assertEqual(read(100.0, 1800.0)[2], 0.0)

    def test_the_stones_of_a_street_go_under_the_sand(self):
        s = self.script()
        mat, sand, rough, normal = self.material()
        made, wires = [], []

        def create(_, cls, x, y):
            made.append(cls)
            e = Node()
            e.set_editor_property = lambda k, v: setattr(e, k, v)
            return e
        unreal, any_name = s["unreal"], type("AnyName", (), {"__getattr__": lambda self, k: k})()
        lib = unreal.MaterialEditingLibrary
        lib.create_material_expression = create
        lib.connect_material_expressions = lambda a, out, b, pin: wires.append((a, b, pin)) or True
        for k in ("ComponentMask", "WorldPosition", "TruncateLWC", "Constant2Vector"):
            setattr(unreal, "MaterialExpression" + k, k)
        unreal.MaterialExpressionTextureSample = type("Sample", (Node,), {})
        for k in ("CustomMaterialOutputType", "MaterialSamplerType", "SamplerSourceMode", "TextureMipValueMode"):
            setattr(unreal, k, any_name)
        unreal.CustomInput = lambda: types.SimpleNamespace(set_editor_property=lambda k, v: None)
        blends = s["find_sand"](s["Walk"](mat))
        self.assertEqual(s["pave"](mat, self.PLAN, {s["STREET"]: "T"}, blends), ["colour", "roughness", "normal"])
        self.assertEqual(made.count(unreal.MaterialExpressionTextureSample), 3)
        for blend in (sand, rough, normal):
            new = [a for a, b, pin in wires if b == blend and pin == "A"]
            self.assertEqual(len(new), 1)
            self.assertIn((blend.fed[0], new[0], "A"), wires)       # what was under the sand is now under the stones
            self.assertFalse([1 for a, b, pin in wires if b == blend and pin != "A"])

    def test_every_street_that_has_its_picture_is_laid(self):
        s = self.script()
        with tempfile.TemporaryDirectory() as d:
            for folder, street, picture in (("a", "rue-emile-zola", 1), ("b", "rue-de-brest", 1), ("c", "rue-nue", 0)):
                os.makedirs(os.path.join(d, folder))
                with open(os.path.join(d, folder, "streets.json"), "w", encoding="utf-8") as f:
                    json.dump(dict(self.PLAN, street=street), f)
                if picture:
                    open(os.path.join(d, folder, "T_StreetGround.png"), "w").close()
            s["read_streets"].__globals__["STREETS_DIRS"] = [os.path.join(d, k) for k in ("a", "b", "c", "none")]
            found = s["read_streets"]()
            self.assertEqual([(k, plan["street"]) for k, (plan, _) in found.items()],
                             [("T_StreetGround", "rue-emile-zola"), ("T_StreetGround_RueDeBrest", "rue-de-brest")])
            s["read_streets"].__globals__["STREETS"] = False
            self.assertEqual(s["read_streets"](), {})

    def test_a_ground_without_that_sand_is_refused(self):
        s = self.script()
        with self.assertRaises(RuntimeError):
            s["find_sand"](s["Walk"](self.material(grains=0)[0]))


@unittest.skipIf(b is None, "needs opencv and numpy")
class Rims(unittest.TestCase):
    def test_the_rim_is_closed_and_faces_out(self):
        for square in ([(0, 0), (10, 0), (10, 6), (0, 6)], [(0, 6), (10, 6), (10, 0), (0, 0)]):
            p, n, t = b.basin_rim(square, 0.45, 0.32, 0.1)
            face = np.cross(p[1::3] - p[::3], p[2::3] - p[::3])
            self.assertTrue(((face * n[::3]).sum(1) > 0).all())
            self.assertAlmostEqual(p[:, 1].max(), 0.32)
            self.assertAlmostEqual(p[:, 1].min(), -0.1)
            self.assertAlmostEqual(p[:, 0].min(), 0.0)              # nothing outside the outline
            outer = (np.abs(p[:, 0]) < 1e-9) & (n[:, 0] ** 2 > 0.9)
            self.assertTrue(outer.any() and (n[outer, 0] < 0).all())

    def test_both_basins_are_on_the_ground_that_is_drawn(self):
        with open(os.path.join(os.path.dirname(b.__file__), "place-bellecour.json"), encoding="utf-8") as f:
            plan = json.load(f)
        x0, z0, x1, z1 = plan["box_m"]
        for ox, oz in plan["basins"]["at"]:
            for x, z in plan["basins"]["outline"]:
                self.assertTrue(0 < x + ox < x1 - x0 and 0 < z + oz < z1 - z0)


if __name__ == "__main__":
    unittest.main()
