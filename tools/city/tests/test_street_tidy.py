"""Corners, downpipes and awnings of rue de la Republique: the rules, then the script on a fake editor."""

import csv
import io
import json
import math
import os
import sys
import tempfile
import types
import unittest

CITY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, CITY)
import street_tidy  # noqa: E402

COLUMNS = "building_id,typology,side,street,kind,storey,bay,ue_x,ue_y,ue_z,ue_yaw,width_m,height_m,colour,sign_name"


def row(kind, x, y, yaw, w, name="", h=25.0, storey=0):
    return "B1,haussmann,street,S,%s,%d,0,%s,%s,-70,%s,%s,%s,#DDD3BE,%s" % (kind, storey, x, y, yaw, w, h, name)


def table(*rows):
    return "\n".join((COLUMNS,) + rows) + "\n"


# a cut corner of 1 m between a front looking east and one looking south, and a shop beside it
MODULES = table(row("blank", 7000, 52000, 45, 0.6), row("blank", 7000 - 100 * 0.5 * math.sqrt(0.5), 52000 + 100 * 0.5 * math.sqrt(0.5), 45, 0.4),
                row("shop", 7100, 51000, 0, 3.0, "McDonald's", 4.2), row("shop", 7100, 50000, 0, 3.0, "Amorino", 4.2),
                row("blank", 7000, 45000, 0, 3.0), row("blank", 7000, 90000, 0, 0.6))
DETAILS = "catalog_id,ue_x,ue_y,scale_y\nW1-46,7105,51000,0.77\nW1-46,7105,50000,0.8\nW14-42,7100,51100,1.0\nW1-45,7100,49000,0.8\n"


def read(text):
    return list(csv.DictReader(io.StringIO(text)))


class Rules(unittest.TestCase):
    def test_one_pier_covers_the_cut_corner(self):
        piers = street_tidy.corners(read(MODULES))
        self.assertEqual(len(piers), 1)             # not the wide wall, not the one far away
        p = piers[0]
        self.assertAlmostEqual(p["yaw"], 45.0, places=1)
        self.assertAlmostEqual(p["width"], 100.0 + 2 * street_tidy.OVERLAP_CM, delta=0.5)
        ahead = (p["x"] + p["y"]) * math.sqrt(0.5) + p["depth"] / 2
        self.assertAlmostEqual(ahead, 59000 * math.sqrt(0.5) + street_tidy.PROUD_CM, delta=0.5)

    def test_the_courses_fill_the_height(self):
        c = street_tidy.courses({"z": -70.0, "height": 2510.0})
        self.assertAlmostEqual(c[0][0] - c[0][1] / 2, -70.0)
        self.assertAlmostEqual(c[-1][0] + c[-1][1] / 2, 2440.0)

    def test_only_the_awnings_of_the_named_chains(self):
        self.assertEqual(street_tidy.unwanted(read(DETAILS), read(MODULES)), [(7105.0, 51000.0)])

    def test_a_pipe_is_never_made_thicker(self):
        self.assertAlmostEqual(street_tidy.pipe_scale(35.0, 50.0), 0.4)
        self.assertEqual(street_tidy.pipe_scale(10.0, 10.0), 1.0)


def vec(x=0.0, y=0.0, z=0.0):
    return types.SimpleNamespace(x=x, y=y, z=z)


class Comp:
    def __init__(self, path="", places=(), mats=()):
        self.path, self.mats, self.props, self.data = path, list(mats), {"visible": True}, {}
        self.at = [types.SimpleNamespace(translation=vec(x, y, 0), rotation=types.SimpleNamespace(rotator=lambda: None), scale3d=vec(1, s, 1))
                   for x, y, s in places]
        self.static_mesh = types.SimpleNamespace(
            get_name=lambda: path.rsplit("/", 1)[-1], get_path_name=lambda: path,
            get_bounding_box=lambda: types.SimpleNamespace(min=vec(-17.5, -25, 0), max=vec(17.5, 25, 600)))

    def __getattr__(self, name):                    # set_* and modify: nothing to do
        if name.startswith("set_") or name == "modify":
            return lambda *a: None
        raise AttributeError(name)

    def set_editor_property(self, k, v):
        self.props[k] = v

    def set_custom_data_value(self, i, k, v, dirty):
        self.data[i, k] = v

    def get_num_materials(self):
        return len(self.mats)

    def get_material(self, i):
        return self.mats[i]

    def get_instance_count(self):
        return len(self.at)

    def get_instance_transform(self, i, world):
        return self.at[i]

    def update_instance_transform(self, i, t, *flags):
        self.at[i] = t

    def add_instance(self, t, world):
        self.at.append(t)
        return len(self.at) - 1


class Actor:
    def __init__(self, folder, comps, label="Kit"):
        self.folder, self.comps, self.label = folder, comps, label

    def get_folder_path(self):
        return self.folder

    def set_folder_path(self, f):
        self.folder = f

    def set_actor_label(self, label):
        self.label = label

    def get_actor_label(self):
        return self.label

    def get_components_by_class(self, c):
        return self.comps


class Script(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        gen = os.path.join(self.tmp.name, "assets", "geo", "processed", "presqu-ile", "gen", "rue-de-la-republique")
        os.makedirs(gen)
        for name, text in (("facade_modules.csv", MODULES), ("details_placement.csv", DETAILS)):
            with open(os.path.join(gen, name), "w", encoding="utf-8") as f:
                f.write(text)
        P = "/Game/Environment/Props/"
        stone = types.SimpleNamespace(get_name=lambda: "MI_Facade_LimestoneCream_C")
        self.wall = Comp("/Game/Environment/Facades/LyonKit/SM_Facade_Haussmann_Window", [(0, 0, 1)], [stone])
        self.pipe = Comp(P + "Facade/Downpipe_Gutter/SM_Downpipe_Gutter_A", [(7100, 51100, 1.0)])
        self.sheet = Comp(P + "Shopfront/Awning_Retracted/SM_Awning_Retracted_A", [(7100, 49000, 0.8)])
        self.awning = Comp(P + "Shopfront/Awning_Extended/SM_Awning_Extended_A", [(7105, 51000, 0.77), (7105, 50000, 0.8)])
        self.step = Comp(P + "X/SM_Step_A", [(7100, 49000, 1.0), (7100, 48000, 1.0)])
        self.bench = Comp(P + "X/SM_Bench_A", [(7100, 49000, 1.0)])
        self.actors = [Actor("City/Facades", [self.wall]), Actor("City/Details", [self.pipe, self.sheet, self.awning]),
                       Actor("City/Props", [self.step], "Props_W14-39_SM_Step_A"), Actor("City/Props", [self.bench], "Props_W1-01_Bench")]

    def tearDown(self):
        self.tmp.cleanup()

    def run_script(self, **env):
        actors, tmp = self.actors, self.tmp.name

        def spawn(c, at):
            actors.append(Actor("", [Comp()]))
            return actors[-1]
        subs = {"L": types.SimpleNamespace(load_level=lambda m: True, save_current_level=lambda: True),
                "A": types.SimpleNamespace(get_all_level_actors=lambda: list(actors), destroy_actor=actors.remove, spawn_actor_from_class=spawn),
                "U": types.SimpleNamespace(get_editor_world=lambda: types.SimpleNamespace(get_path_name=lambda: "/Game/Maps/Copy.Copy"))}
        u = types.ModuleType("unreal")
        u.LevelEditorSubsystem, u.EditorActorSubsystem, u.UnrealEditorSubsystem, u.SubobjectDataSubsystem = "L", "A", "U", "S"
        u.get_editor_subsystem = subs.get
        u.get_engine_subsystem = lambda s: types.SimpleNamespace(
            k2_gather_subobject_data_for_instance=lambda a: [a], add_new_subobject=lambda p: (p, None))
        u.AddNewSubobjectParams = lambda parent_handle, new_class: parent_handle
        u.SubobjectDataBlueprintFunctionLibrary = types.SimpleNamespace(get_data=lambda h: h, get_object=lambda a: a.comps[0])
        u.InstancedStaticMeshComponent = u.HierarchicalInstancedStaticMeshComponent = u.StaticMeshActor = None
        u.ComponentMobility = types.SimpleNamespace(STATIC=0)
        u.EditorAssetLibrary = types.SimpleNamespace(load_asset=lambda p: p)
        u.Vector, u.Rotator = vec, lambda *a: types.SimpleNamespace(rotator=lambda: a)
        u.Transform = lambda t, r, s: types.SimpleNamespace(translation=t, rotation=types.SimpleNamespace(rotator=lambda: r), scale3d=s)
        u.Paths = types.SimpleNamespace(convert_relative_path_to_full=lambda p: p, project_dir=lambda: os.path.join(tmp, "Game"),
                                        project_saved_dir=lambda: os.path.join(tmp, "Saved"))
        u.log_warning = lambda m: None
        old, sys.modules["unreal"] = sys.modules.get("unreal"), u
        before = dict(os.environ)
        os.environ.update({"GTP_TIDY_MAP": "Copy"}, **env)
        try:
            with open(os.path.join(CITY, "unreal", "tidy_republique.py"), encoding="utf-8") as f:
                exec(compile(f.read(), "tidy_republique.py", "exec"), {"__file__": "x", "__name__": "tidy"})
        finally:
            os.environ.clear()
            os.environ.update(before)
            if old is None:
                del sys.modules["unreal"]
            else:
                sys.modules["unreal"] = old
        with open(os.path.join(tmp, "Saved", "CityImport", "tidy_republique_report.json"), encoding="utf-8") as f:
            return json.load(f)

    def test_done_twice_then_given_back(self):
        r = self.run_script()
        self.assertEqual((r["errors"], len(r["corners"]), r["blocks"], r["pipes"], r["sheets_hidden"], r["awnings_off"], r["changed"]),
                         ([], 1, 25, 1, 1, 1, 4))
        self.assertEqual(r["litter"], {"W14-39": 2})
        self.assertEqual((self.step.at[1].scale3d.z, self.bench.at[0].scale3d.z), (0.001, 1))
        self.assertAlmostEqual(self.pipe.at[0].scale3d.x, 0.4)
        self.assertFalse(self.sheet.props["visible"])
        self.assertLess(self.awning.at[0].scale3d.y, 0.01)
        self.assertEqual(self.awning.at[1].scale3d.y, 0.8)
        self.assertEqual(len(self.actors), 5)
        self.assertEqual(self.actors[4].comps[0].data[0, 3], -70.0)
        r = self.run_script()
        self.assertEqual((r["errors"], r["changed"], len(self.actors)), ([], 0, 5))
        r = self.run_script(GTP_TIDY="0")
        self.assertEqual((r["errors"], len(self.actors), r["blocks"]), ([], 4, 0))
        self.assertEqual(self.step.at[1].scale3d.z, 1.0)
        self.assertEqual((self.pipe.at[0].scale3d.x, self.awning.at[0].scale3d.y, self.sheet.props["visible"]), (1.0, 0.77, True))


if __name__ == "__main__":
    unittest.main()
