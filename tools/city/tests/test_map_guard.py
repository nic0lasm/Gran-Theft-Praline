"""The correction scripts never write to the original city map."""

import os
import re
import sys
import unittest

CITY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, CITY)
import map_guard  # noqa: E402

ORIGINAL = "/Game/Maps/L_City_RueDeLaRepublique"


class MapGuard(unittest.TestCase):
    def refused(self, name):
        with self.assertRaises(ValueError):
            map_guard.copy_only(name, ORIGINAL, "GTP_X_MAP")

    def test_no_name_is_refused(self):
        for name in (None, "", "  "):
            self.refused(name)

    def test_the_original_is_refused_however_it_is_written(self):
        for name in ("L_City_RueDeLaRepublique", ORIGINAL, ORIGINAL + ".L_City_RueDeLaRepublique", ORIGINAL + "/",
                     " " + ORIGINAL + " ", "l_city_ruedelarepublique", "/Game/Maps/../Maps/L_City_RueDeLaRepublique"):
            self.refused(name)

    def test_the_played_map_is_refused_for_another_focus_too(self):
        with self.assertRaises(ValueError):
            map_guard.copy_only("L_City_RueDeLaRepublique", "/Game/Maps/L_City_Quais", "GTP_X_MAP")

    def test_what_is_not_a_map_of_the_project_is_refused(self):
        for name in ("/Engine/Maps/Entry", "/Game//Maps/X", "/"):
            self.refused(name)

    def test_a_copy_is_accepted(self):
        copy = ORIGINAL + "_Facades"
        for name in ("L_City_RueDeLaRepublique_Facades", copy, copy + ".L_City_RueDeLaRepublique_Facades"):
            self.assertEqual(map_guard.copy_only(name, ORIGINAL, "GTP_X_MAP"), copy)

    def test_the_scripts_ask_the_guard_before_they_open_a_map(self):
        for script in ("fix_blade_signs.py", "fix_perched_props.py", "place_photo_fronts.py", "place_square_set.py",
                       "place_photo_blocks.py", "place_square_ground.py", "winter_trees.py", "shop_windows.py", "tidy_republique.py"):
            with open(os.path.join(CITY, "unreal", script), encoding="utf-8") as f:
                body = f.read().split("def main():")[1]
            guard = body.index("map_guard.copy_only(")
            for call in re.finditer(r"load_level\(|open_target\(|import_texture\(|save_current_level\(", body):
                self.assertLess(guard, call.start(), script)

    def test_the_walls_step_takes_the_generated_map_only_when_it_is_made_again(self):
        with open(os.path.join(CITY, "unreal", "backdrop_collision.py"), encoding="utf-8") as f:
            text = f.read()
        rule, body = text.split("def target_map():")[1].split("def main():")
        self.assertIn('os.environ.get("GTP_CITY_REBUILD", "0") == "1"', rule)
        self.assertIn('map_guard.copy_only(name, MAP, "GTP_BACKDROP_MAP")', rule)
        self.assertLess(body.index("target_map()"), body.index("save_loaded_asset("))
        self.assertIn("load_level(target)", body)
        self.assertNotIn("load_level(MAP)", text)

    def test_the_ground_of_the_far_view_is_no_ground_for_the_crowd(self):
        with open(os.path.join(CITY, "unreal", "backdrop_collision.py"), encoding="utf-8") as f:
            text = f.read()
        rule = "def far_ground(" + text.split("def far_ground(")[1].split("def target_map():")[0]

        class Thing:
            profile = "BlockAll"

            def __init__(self, label):
                self.get_actor_label = lambda: label

            def get_components_by_class(self, _):
                return [self]

            def get_actor_location(self):
                return type("Vector", (), {"z": -668.8})

            def get_collision_profile_name(self):
                return self.profile

            def set_collision_profile_name(self, name):
                self.profile = name

            def modify(self):
                pass
        space = {"FAR_GROUND": "Horizon_Ground", "FAR_PROFILE": "BlockAllDynamic", "unreal": type("unreal", (), {"StaticMeshComponent": None})}
        exec(rule, space)
        town = [Thing("Horizon_PlaceBellecour_Apron"), Thing("Horizon_Ground")]
        self.assertEqual(space["far_ground"](town), {"was": "BlockAll", "z_cm": -668.8, "now": "BlockAllDynamic"})
        self.assertEqual(town[0].profile, "BlockAll")
        self.assertIsNone(space["far_ground"](town[:1]))
        self.assertLess(text.index('report["far_ground"] = '), text.index("level_sub.save_current_level()"))

    def test_the_corrections_change_nothing_unless_asked(self):
        for script, variable in (("fix_blade_signs.py", "GTP_BLADE_FIX"), ("fix_perched_props.py", "GTP_PERCHED_FIX")):
            with open(os.path.join(CITY, "unreal", script), encoding="utf-8") as f:
                self.assertIn('APPLY = os.environ.get("%s", "0") == "1"' % variable, f.read())


if __name__ == "__main__":
    unittest.main()
