"""The rooms behind the shop windows: which bay shows which, and the way they enter the glass."""

import importlib.util
import os
import re
import sys
import types
import unittest

CITY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, CITY)

try:
    spec = importlib.util.spec_from_file_location("shop_atlas", os.path.join(CITY, "shop_rooms", "atlas.py"))
    atlas = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(atlas)
except ImportError:             # the city tools are run by hand: their libraries are not all in the CI
    atlas = None


def bay(i, x, shop="", kind="shopfront_closed"):
    return {"building_id": "B", "side": "street", "kind": kind, "storey": "0", "bay": str(i), "shop_osm_id": shop,
            "ue_x": str(x * 100.0), "ue_y": "5000"}


@unittest.skipIf(atlas is None, "needs opencv and numpy")
class Rooms(unittest.TestCase):
    def test_every_bay_finds_its_own_room_on_the_map(self):
        rows = [bay(i, 10 + 3.3 * i, "n%d" % (i // 2) if i < 4 else "") for i in range(12)]
        trades = {"n0": "bakery", "n1": "hearing_aids;optician"}
        plan, corner, bays = atlas.city_map(rows, trades)
        for x, y, room, number in bays:
            n = int(plan[int((y - corner[1]) / atlas.STEP_M), int((x - corner[0]) / atlas.STEP_M)])
            self.assertEqual(n & 15, room)
            self.assertGreater(n >> 4, 0)
            self.assertEqual((n >> 4) % 2, (1 + number) % 2)      # neighbours are turned round
        self.assertEqual([atlas.ROOMS[b[2]] for b in bays[:4]], ["bakery", "bakery", "agency", "agency"])
        self.assertEqual(len({b[2] for b in bays[6:9]}), 1)       # three bays make one shop

    def test_every_trade_has_a_room(self):
        self.assertEqual(len(atlas.ROOMS), 16)
        for names in list(atlas.TRADES.values()) + [atlas.NO_NAME, [atlas.OFFICE]]:
            self.assertTrue(set(names) <= set(atlas.ROOMS))
        with open(os.path.join(CITY, "shop_rooms", "rooms.py"), encoding="utf-8") as f:
            made = re.search(r"^ROOMS = \[(.*?)\]", f.read(), re.S | re.M).group(1)
        self.assertEqual([m.strip() for m in made.split(",")], atlas.ROOMS)


class Node:
    count = 0

    def __init__(self, *fed, **props):
        Node.count += 1
        self.fed, self.props, self.name = list(fed), props, "%s_%d" % (type(self).__name__, Node.count)

    def get_name(self):
        return self.name

    def get_editor_property(self, k):
        return self.props[k]

    def set_editor_property(self, k, v):
        self.props[k] = v


class Glass(unittest.TestCase):
    def test_the_room_takes_the_place_of_the_shelves(self):
        unreal = types.ModuleType("unreal")
        kinds = {k: type("MaterialExpression" + k, (Node,), {}) for k in (
            "Custom", "Multiply", "TransformPosition", "Constant", "Constant3Vector", "TruncateLWC", "PixelDepth", "TextureObject")}
        for k, cls in kinds.items():
            setattr(unreal, "MaterialExpression" + k, cls)
        any_name = type("AnyName", (), {"__getattr__": lambda self, k: k})()
        for k in ("MaterialProperty", "MaterialPositionTransformSource", "MaterialSamplerType", "CustomMaterialOutputType"):
            setattr(unreal, k, any_name)
        unreal.LinearColor, unreal.CustomInput = (lambda *v: v), Node
        wires, saved = [], []
        unreal.EditorAssetLibrary = types.SimpleNamespace(save_loaded_asset=saved.append)
        unreal.AssetToolsHelpers = types.SimpleNamespace(get_asset_tools=lambda: None)
        unreal.MaterialEditingLibrary = types.SimpleNamespace(
            get_material_property_input_node=lambda m, p: m, get_inputs_for_material_expression=lambda m, e: e.fed,
            create_material_expression=lambda m, cls, x, y: cls(), recompile_material=lambda m: None,
            connect_material_expressions=lambda a, out, b, pin: wires.append((a, b, pin)) or True)
        unreal.Paths = types.SimpleNamespace(convert_relative_path_to_full=lambda p: p, project_dir=lambda: os.path.join(CITY, "..", "x"))
        with open(os.path.join(CITY, "unreal", "shop_windows.py"), encoding="utf-8") as f:
            text = f.read().rstrip()
        old, sys.modules["unreal"] = sys.modules.get("unreal"), unreal
        try:
            s = {"__file__": "shop_windows.py", "__name__": "shops"}
            exec(compile(text[:-len("main()")], "shop_windows.py", "exec"), s)  # noqa: S102
        finally:
            sys.modules.pop("unreal")
            if old is not None:
                sys.modules["unreal"] = old
        feeds = [Node(), Node(), Node(), Node()]
        shelves = kinds["Custom"](*feeds, description="ShopInterior")
        user = kinds["Multiply"](shelves, Node())
        plan = {"map_corner_cm": [4600.0, -51500.0], "map_step_cm": 100.0, "map_size": [647, 1111], "gain": 0.6}
        s["furnish"](kinds["Multiply"](user, Node()), plan, dict.fromkeys((s["ROOMS"], s["FRONTS"], s["PLAN"])))
        room, to, pin = wires[-1]
        self.assertEqual((to, pin, len(saved)), (user, "A", 1))
        code = room.props["code"]
        self.assertNotIn("%", code.replace("room % 4", ""))
        self.assertEqual(code.count("{"), code.count("}"))
        names = [i.props["input_name"] for i in room.props["inputs"]]
        self.assertEqual({p for a, b, p in wires if b is room}, set(names))
        self.assertEqual([a for a, b, p in wires if b is room][:3], feeds[:3])
        for n in names:
            self.assertRegex(code, r"\b%s\b" % n)


if __name__ == "__main__":
    unittest.main()
