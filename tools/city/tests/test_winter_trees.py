"""December trees: the script changes shapes and leaves, and gives both back."""

import os
import sys
import types
import unittest

CITY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
FIELD, FOREST = "/Game/BlackAlder/Geometry/SimpleWind/SM_BlackAlder_Field_05", "/Game/BlackAlder/Geometry/SimpleWind/SM_BlackAlder_Forest_06"


class Asset:
    def __init__(self, path, tall=0.0, switches=()):
        self.path, self.tall, self.switches, self.on = path, tall, switches, {}

    def get_path_name(self):
        return self.path + "." + self.get_name()

    def get_name(self):
        return self.path.rsplit("/", 1)[1]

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
        unreal.Paths = types.SimpleNamespace(convert_relative_path_to_full=lambda p: p, project_dir=lambda: os.path.join(CITY, "..", "x"))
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
