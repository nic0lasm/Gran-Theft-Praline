"""Nobody bumps into a photographed block or a big wheel: the hull of the importer, and what a saved map keeps."""

import json
import os
import sys
import tempfile
import types
import unittest
import unittest.mock

CITY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, CITY)
import walk_through  # noqa: E402

OFF, ON = "off", "on"


def vector(x=0.0, y=0.0, z=0.0):
    return types.SimpleNamespace(x=x, y=y, z=z)


class Mesh:
    def __init__(self, name, box, slots=(), convex=1):
        self.name, self.box, self.convex, self.flag, self.saved = name, box, convex, None, 0
        self.slots = [unittest.mock.Mock(get_editor_property=lambda k, s=s: s) for s in slots]
        self.body = types.SimpleNamespace(get_editor_property=lambda k: self.flag, set_editor_property=lambda k, v: setattr(self, "flag", v))

    def get_name(self):
        return self.name

    def get_bounding_box(self):
        return types.SimpleNamespace(min=vector(*self.box[:3]), max=vector(*self.box[3:]))

    def get_editor_property(self, k):
        return {"body_setup": self.body, "static_materials": self.slots, "nanite_settings": unittest.mock.Mock()}[k]

    def set_editor_property(self, k, v):
        pass

    def set_material(self, i, m):
        pass

    def get_material(self, i):
        return "stone"

    def get_path_name(self):
        return "/Game/Environment/City/PresquIle/Backdrop/" + str(getattr(self, "name", ""))

    def get_num_sections(self, lod):
        return 1


class Component:
    """As the engine does it: the profile stays; the bare switch is lost when the map is opened again."""

    def __init__(self, mesh=None):
        self.static_mesh, self.profile, self.now = mesh, "BlockAll", ON

    def set_static_mesh(self, mesh):
        self.static_mesh = mesh

    def set_collision_profile_name(self, name):
        self.profile, self.now = name, OFF if name == "NoCollision" else ON

    def set_collision_enabled(self, value):
        self.now = value

    def get_collision_enabled(self):
        return self.now

    def reopen(self):
        self.now = OFF if self.profile == "NoCollision" else ON

    def set_editor_property(self, k, v):
        pass

    def get_editor_property(self, k):
        return getattr(self, k)

    def modify(self):
        pass

    def get_material(self, i):
        return "stone"

    def set_material(self, i, m):
        pass


class Shapes:
    """The subsystem that counts and removes the simple shapes."""

    def remove_collisions(self, mesh):
        mesh.convex = 0

    def get_simple_collision_count(self, mesh):
        return 0

    def get_convex_collision_count(self, mesh):
        return mesh.convex

    def enable_section_collision(self, *a):
        pass


class Rules(unittest.TestCase):
    def test_a_wide_hull_is_named_and_a_bollard_is_not(self):
        block, post = Mesh("Block", (0, 0, 0, 4000, 7000, 3000)), Mesh("Post", (0, 0, 0, 30, 30, 90))
        walls = Mesh("Walls", (0, 0, 0, 4000, 7000, 3000))
        walls.flag = "complex"
        found = walk_through.audit([("a", Component(block), False), ("b", Component(post), False), ("c", Component(walls), False)],
                                   OFF, Shapes(), "complex")
        self.assertEqual((found["solid"], list(found["hulls"])), ([], ["Block"]))

    def test_the_bare_switch_does_not_last_and_the_profile_does(self):
        first, second = Component(Mesh("A", (0, 0, 0, 1, 1, 1))), Component(Mesh("B", (0, 0, 0, 1, 1, 1)))
        first.set_collision_enabled(OFF)
        walk_through.let_through(second)
        for c in (first, second):
            c.reopen()
        found = walk_through.audit([("first", first, True), ("second", second, True)], OFF, Shapes(), "complex")
        self.assertEqual(found["solid"], ["first"])


class PhotoBlocks(unittest.TestCase):
    def test_the_blocks_are_walked_through_and_the_volumes_are_not(self):
        with tempfile.TemporaryDirectory() as d:
            box = [0, 0, 0, 4000, 7000, 3000]
            meta = lambda n, **k: dict(name=n, triangles=1, windows=1, texture=[4, 4], bounds_ue_cm=box, **k)  # noqa: E731
            cell = dict(stands_for="SM_Backdrop_a", at_ue_cm=[0, 0, 0])
            with open(os.path.join(d, "blocks.manifest.json"), "w") as f:
                json.dump(dict(blocks=[meta("ilot-1")], volumes=meta("volumes"), cells=[meta("SM_Backdrop_a", **cell)],
                               cleared_cells=[], texture_mb=1), f)
            meshes = {"ilot_1": Mesh("ilot-1", box, ["Block_Photo", "Block_Lamp"]), "volumes": Mesh("volumes", box, ["Block_Plain"]),
                      "SM_Backdrop_a": Mesh("SM_Backdrop_a", box, ["Block_Plain"])}
            level = []

            def actor(label, folder, comp):
                a = unittest.mock.Mock(static_mesh_component=comp)
                a.kept = {"label": label, "folder": folder}
                a.get_actor_label = lambda: a.kept["label"]
                a.get_folder_path = lambda: a.kept["folder"]
                a.set_actor_label = lambda v: a.kept.update(label=v)
                a.set_folder_path = lambda v: a.kept.update(folder=v)
                level.append(a)
                return a

            actor("SM_Backdrop_a", "City/Backdrop", Component(meshes["SM_Backdrop_a"]))
            unreal = unittest.mock.MagicMock()
            unreal.StaticMesh = Mesh
            unreal.CollisionEnabled = types.SimpleNamespace(NO_COLLISION=OFF, QUERY_AND_PHYSICS=ON)
            unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE = "complex"
            unreal.Paths.convert_relative_path_to_full = lambda p: p
            unreal.Paths.project_dir.return_value = os.path.join(CITY, "..", "..", "x")
            unreal.Paths.project_saved_dir.return_value = d
            eal, asset = unreal.EditorAssetLibrary, unittest.mock.MagicMock()
            eal.list_assets.side_effect = lambda folder, recursive: [folder]
            eal.load_asset.side_effect = lambda p: meshes.get(p.rsplit("/", 1)[1], meshes["SM_Backdrop_a"] if "/Backdrop/" in p else asset)
            unreal.LevelEditorSubsystem, unreal.EditorActorSubsystem, unreal.StaticMeshEditorSubsystem, unreal.UnrealEditorSubsystem = "level", "actors", "shapes", "world"

            def opened(path):
                for a in level:
                    a.static_mesh_component.reopen()
                return True

            actors = unittest.mock.Mock(get_all_level_actors=lambda: list(level),
                                        spawn_actor_from_class=lambda *a: actor("", "", Component()))
            world = unittest.mock.Mock()
            world.get_editor_world.return_value.get_path_name.return_value = "/Game/Maps/L_Copy.L_Copy"
            unreal.get_editor_subsystem.side_effect = lambda c: {
                "level": unittest.mock.Mock(load_level=opened), "actors": actors, "shapes": Shapes(), "world": world}[c]
            with open(os.path.join(CITY, "unreal", "place_photo_blocks.py"), encoding="utf-8") as f:
                text = f.read()
            with unittest.mock.patch.dict(sys.modules, {"unreal": unreal}), unittest.mock.patch.dict(
                    os.environ, {"GTP_PHOTO_BLOCKS_DIR": d, "GTP_PHOTO_BLOCKS_MAP": "L_Copy"}):
                exec(compile(text, "place_photo_blocks.py", "exec"), {"__name__": "run", "__file__": ""})  # noqa: S102
            with open(os.path.join(d, "CityImport", "photo_blocks_report.json")) as f:
                report = json.load(f)
        self.assertEqual(report["errors"], [])
        self.assertEqual((report["errors"], report["placed"], report["solid"], report["hulls"]), ([], 2, [], {}))
        kept = {a.get_actor_label(): a.static_mesh_component.profile for a in level}
        self.assertEqual(kept, {"SM_Backdrop_a": "BlockAll", "PhotoBlock_ilot-1": "NoCollision", "PhotoBlock_volumes": "BlockAll"})
        self.assertTrue(all(m.convex == 0 for m in meshes.values()))


if __name__ == "__main__":
    unittest.main()
