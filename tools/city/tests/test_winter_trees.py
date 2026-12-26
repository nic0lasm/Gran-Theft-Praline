"""December trees: the script changes shapes and leaves, and gives both back."""

import os
import sys
import tempfile
import types
import unittest
import unittest.mock

CITY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
FIELD, FOREST = "/Game/BlackAlder/Geometry/SimpleWind/SM_BlackAlder_Field_05", "/Game/BlackAlder/Geometry/SimpleWind/SM_BlackAlder_Forest_06"


class Asset:
    def __init__(self, path, tall=0.0, switches=()):
        self.path, self.tall, self.switches, self.on = path, tall, switches, {}

    def get_path_name(self):
        return self.path + "." + self.get_name()

    def get_name(self):
        return self.path.rsplit("/", 1)[1]

    def get_static_mesh_description(self, lod):
        """A trunk 12 cm thick, and a crown that begins at the height `low`."""
        low = getattr(self, "low", 0.0)
        points = [(6.0 * (-1) ** k, 0.0, self.tall * k / 60) for k in range(60)]
        points += [(150.0, 20.0 * k, low + 8.0 * k) for k in range(40)] if low else []
        return types.SimpleNamespace(get_vertex_count=lambda: len(points), is_vertex_valid=lambda v: v < len(points),
                                     get_vertex_position=lambda v: types.SimpleNamespace(**dict(zip("xyz", points[v]))))

    def get_bounding_box(self):
        return types.SimpleNamespace(min=types.SimpleNamespace(z=0.0), max=types.SimpleNamespace(z=self.tall))


class Trees:
    """A component of instances."""

    def __init__(self, mesh, scales):
        self.static_mesh, self.props = mesh, {"component_tags": ["kept"], "override_materials": []}
        self.at = [types.SimpleNamespace(scale3d=types.SimpleNamespace(x=s, y=s, z=s)) for s in scales]

    def get_instance_count(self):
        return len(self.at)

    def get_instance_transform(self, i, world):
        return self.at[i]

    def clear_instances(self):
        self.at = []

    def set_static_mesh(self, mesh):
        self.static_mesh = mesh

    def add_instance(self, t, world):
        self.at.append(t)

    def get_editor_property(self, k):
        return self.props[k]

    def set_editor_property(self, k, v):
        self.props[k] = v


class Winter(unittest.TestCase):
    def setUp(self):
        self.assets = {FIELD: Asset(FIELD, 743.0), FOREST: Asset(FOREST, 890.0)}
        unreal = types.ModuleType("unreal")
        unreal.VertexID = lambda i: i
        unreal.Vector = lambda x, y, z: types.SimpleNamespace(x=x, y=y, z=z)
        unreal.MaterialInstanceConstant = unreal.MaterialInstanceConstantFactoryNew = lambda: None
        unreal.EditorAssetLibrary = types.SimpleNamespace(
            does_asset_exist=lambda p: p in self.assets, load_asset=lambda p: self.assets.get(p), save_loaded_asset=lambda a: True)
        unreal.AssetToolsHelpers = types.SimpleNamespace(get_asset_tools=lambda: types.SimpleNamespace(
            create_asset=lambda n, d, c, f: self.assets.setdefault(d + "/" + n, Asset(d + "/" + n))))
        unreal.MaterialEditingLibrary = types.SimpleNamespace(
            get_static_switch_parameter_names=lambda m: m.switches, set_material_instance_parent=lambda m, p: None,
            set_material_instance_static_switch_parameter_value=lambda m, k, v: m.on.update({k: v}),
            get_material_instance_static_switch_parameter_value=lambda m, k: m.on.get(k, False), update_material_instance=lambda m: None)
        unreal.Paths = types.SimpleNamespace(convert_relative_path_to_full=lambda p: p, project_dir=lambda: os.path.join(CITY, "..", "..", "x"))
        with open(os.path.join(CITY, "unreal", "winter_trees.py"), encoding="utf-8") as f:
            text = f.read().rstrip()
        self.assertTrue(text.endswith("\nmain()"))
        old, sys.modules["unreal"] = sys.modules.get("unreal"), unreal
        try:
            self.s = {"__file__": "winter_trees.py", "__name__": "winter"}
            exec(compile(text[:-len("main()")], "winter_trees.py", "exec"), self.s)  # noqa: S102
        finally:
            sys.modules.pop("unreal")
            if old is not None:
                sys.modules["unreal"] = old

    def test_a_tree_keeps_its_height_and_gets_its_first_shape_back(self):
        field, forest = self.assets[FIELD], self.assets[FOREST]
        comp = Trees(field, [1.0, 1.5])
        factor = field.tall / forest.tall
        self.s["reshape"](comp, forest, factor)
        self.assertEqual([round(t.scale3d.z * forest.tall, 3) for t in comp.at], [743.0, 1114.5])
        comp.props["component_tags"].append("%s%s|%.6f" % (self.s["TAG"], FIELD, factor))
        self.assertTrue(self.s["undo"](comp))
        self.assertIs(comp.static_mesh, field)
        self.assertEqual([round(t.scale3d.z, 4) for t in comp.at], [1.0, 1.5])
        self.assertEqual(comp.props["component_tags"], ["kept"])
        self.assertFalse(self.s["undo"](comp))

    def test_the_cut_trunks_of_the_street_become_grown_trees_and_come_back(self):
        path = "/Game/Environment/Props/Greenery/PlaneTree_Trunk/SM_PlaneTree_Trunk_A"
        leaf = Asset("/Game/BlackAlder/MI_Leaf", switches=("Winter",))
        self.assets.update({path: Asset(path, 350.0), "/Game/Maps/Copy": object()})
        for a in self.assets.values():
            if isinstance(a, Asset):
                a.get_num_triangles = lambda lod: 2301
        comp = Trees(self.assets[path], [1.0, 1.2])
        comp.modify = lambda: None
        comp.get_num_materials = lambda: 1
        comp.get_material = lambda i: leaf if "Alder" in comp.static_mesh.get_name() else Asset("/Game/X/MI_Bark")
        comp.set_material = lambda i, m: None
        actor = types.SimpleNamespace(get_components_by_class=lambda c: [comp], modify=lambda: None, get_actor_label=lambda: "Props_W14-63")
        unreal = self.s["unreal"]
        unreal.LevelEditorSubsystem, unreal.UnrealEditorSubsystem, unreal.EditorActorSubsystem = "level", "editor", "actors"
        unreal.InstancedStaticMeshComponent, unreal.log_warning = None, lambda m: None
        world = types.SimpleNamespace(get_path_name=lambda: "/Game/Maps/Copy.Copy")
        subs = {"level": types.SimpleNamespace(load_level=lambda p: True, save_current_level=lambda: True),
                "editor": types.SimpleNamespace(get_editor_world=lambda: world),
                "actors": types.SimpleNamespace(get_all_level_actors=lambda: [actor])}
        unreal.get_editor_subsystem = subs.get
        reports = []
        self.s["log"] = reports.append
        with tempfile.TemporaryDirectory() as saved, unittest.mock.patch.dict(os.environ, GTP_WINTER_TREES_MAP="/Game/Maps/Copy"):
            unreal.Paths.project_saved_dir = lambda: saved
            for _ in range(2):                               # a second run changes nothing more
                self.s["main"]()
                self.assertIn('"errors": []', reports[-1])
                self.assertIs(comp.static_mesh, self.assets[FOREST])
                self.assertEqual([round(t.scale3d.z * 890.0) for t in comp.at], [900, 1080])
            self.s["ON"] = False
            self.s["main"]()
        self.assertIs(comp.static_mesh, self.assets[path])
        self.assertEqual([round(t.scale3d.z, 4) for t in comp.at], [1.0, 1.2])

    def test_low_branches_are_raised_above_the_head_and_come_back(self):
        forest = self.assets[FOREST]
        self.assertIsNone(self.s["branches"](forest))                       # a bare pole
        forest.low = 240.0
        low = self.s["branches"](forest)
        self.assertAlmostEqual(low, 240.0)
        comp = Trees(forest, [1.0, 0.5, 1.5])
        self.assertEqual(self.s["raise_crowns"](comp, low), 2)
        self.assertEqual([round(t.scale3d.z * low) for t in comp.at], [300, 192, 360])       # 1.6 times taller at the most
        self.assertAlmostEqual(comp.at[0].scale3d.x, 1.25 ** 0.5)
        self.s["lower_crowns"](comp)
        for t, s in zip(comp.at, (1.0, 0.5, 1.5)):
            self.assertAlmostEqual(t.scale3d.x, s)
            self.assertAlmostEqual(t.scale3d.z, s)

    def test_a_raised_tree_is_found_again_by_the_next_run(self):
        forest = self.assets[FOREST]
        comp = Trees(forest, [0.8])
        self.s["raise_crowns"](comp, 240.0)
        comp.props["component_tags"].append("%s%s|0.5|up" % (self.s["TAG"], FIELD))
        self.s["undo"](comp)
        self.assertAlmostEqual(comp.at[0].scale3d.z, 1.6)
        self.assertIs(comp.static_mesh, self.assets[FIELD])

    def test_a_sapling_becomes_a_young_tree_on_one_trunk(self):
        for name in self.s["SAPLINGS"]:
            self.assertEqual(self.s["STREET"][name], FOREST)
        self.assertTrue(500 < self.s["YOUNG_CM"] < self.s["GROWN_CM"])

    def test_only_a_material_with_the_switch_has_a_winter(self):
        made = {}
        leaf = Asset("/Game/X/MI_Leaf", switches=("Seasons", "Winter"))
        winter = self.s["winter_of"](leaf, made)
        self.assertTrue(winter.on["Winter"])
        self.assertNotIn("/Game/X", winter.path)            # the pack is not written to
        self.assertIs(self.s["winter_of"](leaf, made), winter)
        self.assertIsNone(self.s["winter_of"](Asset("/Game/X/MI_Bark", switches=("Seasons",)), made))


if __name__ == "__main__":
    unittest.main()
