"""Bring down the street furniture that stands on other furniture in the existing map (Unreal
Editor, headless, like fix_blade_signs.py). Rule and cause: tools/city/perched.py.

Only the instances of the outliner folders City/Props and City/Route that are more than 60 cm above the
height of their row in gen/<focus>/props_placement.csv or route_placement.csv move, straight down: a
second run finds nothing. Of the second, only round place Bellecour (perched.within): its benches hung
2 m up, beside the trees and the lamps.
A map furnished by place_props.py after this fix has none. GTP_PERCHED_MAP=/Game/Maps/<copy> is
required, and the original map is refused: it is not in Git. Report only, unless GTP_PERCHED_FIX=1. Report: Saved/CityImport/perched_props_report.json.
"""

import csv
import json
import os
import sys
import time

import unreal

REPO = os.path.abspath(os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), ".."))
sys.path.insert(0, os.path.join(REPO, "tools", "city"))
import perched  # noqa: E402
import map_guard  # noqa: E402

ZONE = os.environ.get("GTP_CITY_ZONE", "presqu-ile")
FOCUS = os.environ.get("GTP_CITY_FOCUS", "rue-de-la-republique")
GEN = os.path.join(REPO, "assets", "geo", "processed", ZONE, "gen", FOCUS)
ORIGINAL = "/Game/Maps/L_City_" + "".join(p.capitalize() for p in FOCUS.split("-"))
APPLY = os.environ.get("GTP_PERCHED_FIX", "0") == "1"
SETS = {"City/Props": "props_placement.csv", "City/Route": "route_placement.csv"}      # place_props.py, GTP_PROPS_SET

level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)


def main():
    t0 = time.time()
    report = {"map": None, "apply": APPLY, "pieces": 0, "perched": 0, "by_asset": {}, "errors": []}
    try:
        target = report["map"] = map_guard.copy_only(os.environ.get("GTP_PERCHED_MAP"), ORIGINAL, "GTP_PERCHED_MAP")
        rows = []
        for name in SETS.values():
            with open(os.path.join(GEN, name), encoding="utf-8") as f:
                got = [(r["catalog_id"], float(r["ue_x"]), float(r["ue_y"]), float(r["ue_z"])) for r in csv.DictReader(f)]
            rows += perched.within(got) if name.startswith("route") else got
        if not level_sub.load_level(target):
            raise RuntimeError("cannot open " + target)
        comps, pieces = [], []
        for actor in actor_sub.get_all_level_actors():
            label = actor.get_actor_label().split("_")       # Props_<catalogue id>_<asset>
            if str(actor.get_folder_path()) not in SETS or len(label) < 2:
                continue
            for comp in actor.get_components_by_class(unreal.InstancedStaticMeshComponent):
                comps.append(comp)
                for i in range(comp.get_instance_count()):
                    p = comp.get_instance_transform(i, True).translation
                    pieces.append(((len(comps) - 1, i), label[1], p.x, p.y, p.z))
        report["pieces"] = len(pieces)
        if not pieces:
            raise RuntimeError("no instanced piece in " + ", ".join(SETS))
        names = {key: cid for key, cid, _, _, _ in pieces}
        down = perched.perched(pieces, rows)
        report["perched"] = len(down)
        for key, _ in down:
            report["by_asset"][names[key]] = report["by_asset"].get(names[key], 0) + 1
        if APPLY and down:
            for c in sorted({key[0] for key, _ in down}):
                comps[c].modify()
            for (c, i), z in down:
                t = comps[c].get_instance_transform(i, True)
                comps[c].update_instance_transform(
                    i, unreal.Transform(unreal.Vector(t.translation.x, t.translation.y, z), t.rotation.rotator(), t.scale3d),
                    True, True, True)
            report["saved"] = bool(level_sub.save_current_level())
    except Exception as e:  # noqa: BLE001  report, never leave the editor on a dialog
        report["errors"].append(repr(e))
    report["seconds"] = round(time.time() - t0, 1)
    out = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "CityImport")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "perched_props_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    unreal.log_warning("[PerchedProps] " + json.dumps(report))


main()
