"""Turn round the projecting shop signs of the existing map that read as in a mirror (Unreal
Editor, headless, like fix_facade_flips.py). Rule and cause: tools/city/blade_signs.py.

Only the instances of the outliner folder City/Signs whose panel looks at its twin are turned, by
180 degrees on their own pivot: a second run finds nothing. A map built by place_facades.py after
this fix has none. GTP_BLADE_MAP=/Game/Maps/<copy> is required, and the original map is refused: it is
not in Git. Report only, unless GTP_BLADE_FIX=1.
Report: Saved/CityImport/blade_signs_report.json.
"""

import json
import os
import sys
import time

import unreal

REPO = os.path.abspath(os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), ".."))
sys.path.insert(0, os.path.join(REPO, "tools", "city"))
import blade_signs  # noqa: E402
import map_guard  # noqa: E402

FOCUS = os.environ.get("GTP_CITY_FOCUS", "rue-de-la-republique")
ORIGINAL = "/Game/Maps/L_City_" + "".join(p.capitalize() for p in FOCUS.split("-"))
APPLY = os.environ.get("GTP_BLADE_FIX", "0") == "1"
FOLDER = "City/Signs"

level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)


def outward_offset(mesh):
    """Yaw from the panel's local X to its outer face: the panel stands in front of its pivot."""
    box = mesh.get_bounding_box()
    return 90.0 if box.max.y > -box.min.y else -90.0


def main():
    t0 = time.time()
    report = {"map": None, "apply": APPLY, "panels": 0, "inward": 0, "errors": []}
    try:
        target = report["map"] = map_guard.copy_only(os.environ.get("GTP_BLADE_MAP"), ORIGINAL, "GTP_BLADE_MAP")
        if not level_sub.load_level(target):
            raise RuntimeError("cannot open " + target)
        comps, panels = [], []
        for actor in actor_sub.get_all_level_actors():
            if not str(actor.get_folder_path()).startswith(FOLDER):
                continue
            for comp in actor.get_components_by_class(unreal.InstancedStaticMeshComponent):
                mesh = comp.get_editor_property("static_mesh")
                if mesh is None:
                    continue
                side = outward_offset(mesh)
                comps.append(comp)
                for i in range(comp.get_instance_count()):
                    t = comp.get_instance_transform(i, True)
                    p = t.translation
                    panels.append(((len(comps) - 1, i), p.x, p.y, p.z, t.rotation.rotator().yaw + side))
        report["panels"] = len(panels)
        if not panels:
            raise RuntimeError("no instanced sign in folder " + FOLDER)
        inward = blade_signs.facing_inward(panels)
        report["inward"] = len(inward)
        if APPLY and inward:
            for c in sorted({c for c, _ in inward}):
                comps[c].modify()
            for c, i in inward:
                t = comps[c].get_instance_transform(i, True)
                r = t.rotation.rotator()
                comps[c].update_instance_transform(
                    i, unreal.Transform(t.translation, unreal.Rotator(r.roll, r.pitch, r.yaw + 180.0), t.scale3d),
                    True, True, True)
            report["saved"] = bool(level_sub.save_current_level())
    except Exception as e:  # noqa: BLE001  report, never leave the editor on a dialog
        report["errors"].append(repr(e))
    report["seconds"] = round(time.time() - t0, 1)
    out = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "CityImport")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "blade_signs_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    unreal.log_warning("[BladeSigns] " + json.dumps(report))


main()
