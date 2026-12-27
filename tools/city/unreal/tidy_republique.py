"""Put right what shows on foot on the kit fronts of rue de la Republique (Unreal Editor, headless, like
fix_perched_props.py). What and why: tools/city/street_tidy.py.

- stone piers over the black slots of the cut corners, in the stone of the fronts (folder City/Tidy);
- downpipes brought to their real thickness;
- the wrinkled "retracted" awnings hidden, and the striped ones of the chains that have none;
- the rubble doorsteps, the doormats on edge and the orange heaps of leaves taken away.

GTP_TIDY_MAP=/Game/Maps/<copy> is required and the original map is refused: it is not in Git. A second run
changes nothing more. GTP_TIDY=0 gives everything back; GTP_TIDY_CORNERS=0, GTP_TIDY_PIPES=0, GTP_TIDY_AWNINGS=0,
GTP_TIDY_LITTER=0 give back one part. No texture and no material is added. Report: Saved/CityImport/tidy_republique_report.json.
"""

import csv
import json
import math
import os
import sys
import time

import unreal

REPO = os.path.abspath(os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), ".."))
sys.path.insert(0, os.path.join(REPO, "tools", "city"))
import map_guard  # noqa: E402
import street_tidy  # noqa: E402

GEN = os.path.join(REPO, "assets", "geo", "processed", "presqu-ile", "gen", "rue-de-la-republique")
MAP = "/Game/Maps/L_City_RueDeLaRepublique"
FOLDER, LABEL = "City/Tidy", "Tidy_CornerPiers"
CUBE = "/Engine/BasicShapes/Cube"
STONE = "LimestoneCream"
PROPS = "/Game/Environment/Props/"
PIPES, SHEETS, STRIPED = PROPS + "Facade/Downpipe_Gutter/", PROPS + "Shopfront/Awning_Retracted/", PROPS + "Shopfront/Awning_Extended/"
GONE = 0.001                # an instance too small to be drawn: its place and its number are kept
ON = os.environ.get("GTP_TIDY", "1") != "0"
CORNERS, PIPES_ON, AWNINGS, LITTER = (ON and os.environ.get("GTP_TIDY_" + k, "1") != "0"
                                      for k in ("CORNERS", "PIPES", "AWNINGS", "LITTER"))


def table(name):
    with open(os.path.join(GEN, name), encoding="utf-8") as f:
        return list(csv.DictReader(f))


def linear(colour):
    """#RRGGBB as the fronts carry it: linear red, green, blue (place_facades.py)."""
    c = [int(colour.lstrip("#")[k:k + 2], 16) / 255.0 for k in (0, 2, 4)]
    return [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]


def rescale(comp, wanted):
    """Give instances their scale: wanted(x, y, scale) -> (sx, sy, sz) or None. Number changed."""
    n = 0
    for i in range(comp.get_instance_count()):
        t = comp.get_instance_transform(i, True)
        s = wanted(t.translation.x, t.translation.y, t.scale3d)
        if s is None or max(abs(a - b) for a, b in zip(s, (t.scale3d.x, t.scale3d.y, t.scale3d.z))) < 1e-4:
            continue
        comp.update_instance_transform(
            i, unreal.Transform(t.translation, t.rotation.rotator(), unreal.Vector(*s)), True, True, True)
        n += 1
    return n


def stone_of(comps):
    """The stone the Haussmann fronts wear on this map."""
    for comp in comps:
        if "Haussmann" not in comp.static_mesh.get_name():
            continue
        for i in range(comp.get_num_materials()):
            mat = comp.get_material(i)
            if mat is not None and STONE in mat.get_name():
                return mat
    raise RuntimeError("no stone %s on the fronts" % STONE)


def build_piers(actor_sub, piers, stone):
    actor = actor_sub.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0))
    actor.set_actor_label(LABEL)
    actor.set_folder_path(FOLDER)
    sds, sdl = unreal.get_engine_subsystem(unreal.SubobjectDataSubsystem), unreal.SubobjectDataBlueprintFunctionLibrary
    root = sds.k2_gather_subobject_data_for_instance(actor)[0]
    handle, _ = sds.add_new_subobject(unreal.AddNewSubobjectParams(
        parent_handle=root, new_class=unreal.HierarchicalInstancedStaticMeshComponent))
    comp = sdl.get_object(sdl.get_data(handle))
    comp.set_static_mesh(unreal.EditorAssetLibrary.load_asset(CUBE))
    comp.set_editor_property("mobility", unreal.ComponentMobility.STATIC)
    comp.set_material(0, stone)
    comp.set_editor_property("num_custom_data_floats", 4)
    comp.set_collision_profile_name("NoCollision")
    for p in piers:
        for z, h in street_tidy.courses(p):
            i = comp.add_instance(unreal.Transform(
                unreal.Vector(p["x"], p["y"], z), unreal.Rotator(0.0, 0.0, p["yaw"]),
                unreal.Vector(p["depth"] / 100.0, p["width"] / 100.0, h / 100.0)), True)
            for k, v in enumerate(linear(p["colour"]) + [p["z"]]):
                comp.set_custom_data_value(i, k, v, False)
    return comp.get_instance_count()


def main():
    t0 = time.time()
    report = {"map": None, "on": ON, "corners": [], "blocks": 0, "stone": None, "pipes": 0, "pipe_scale": None,
              "sheets_hidden": 0, "awnings_off": 0, "litter": {}, "changed": 0, "errors": []}
    try:
        target = report["map"] = map_guard.copy_only(os.environ.get("GTP_TIDY_MAP"), MAP, "GTP_TIDY_MAP")
        modules, details = table("facade_modules.csv"), table("details_placement.csv")
        level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
        if not level_sub.load_level(target):
            raise RuntimeError("cannot open " + target)
        here = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world().get_path_name()
        if here.split(".")[0] != target:
            raise RuntimeError("the open map is %s, not %s" % (here, target))    # never write to the city map
        comps, litter = [], []
        for actor in actor_sub.get_all_level_actors():
            if str(actor.get_folder_path()) == FOLDER:
                actor_sub.destroy_actor(actor)
                continue
            mine = [c for c in actor.get_components_by_class(unreal.InstancedStaticMeshComponent) if c.static_mesh]
            comps += mine
            label = actor.get_actor_label().split("_")       # Props_<catalogue id>_<asset>, place_props.py
            if label[0] == "Props" and label[1:2] and label[1] in street_tidy.LITTER:
                litter += [(label[1], c) for c in mine]
        off = street_tidy.unwanted(details, modules) if AWNINGS else []
        bays = {(round(float(d["ue_x"])), round(float(d["ue_y"]))): float(d["scale_y"])
                for d in details if d["catalog_id"] == street_tidy.STRIPED}

        def striped(x, y, now):
            width = [v for (a, b), v in bays.items() if math.hypot(a - x, b - y) < 5.0]
            if not width:
                return None
            gone = any(math.hypot(a - x, b - y) < 5.0 for a, b in off)
            report["awnings_off"] += gone
            return (GONE, GONE, GONE) if gone else (1.0, width[0], 1.0)

        for comp in comps:
            path = comp.static_mesh.get_path_name()
            if path.startswith(PIPES):
                box = comp.static_mesh.get_bounding_box()
                f = street_tidy.pipe_scale(box.max.x - box.min.x, box.max.y - box.min.y) if PIPES_ON else 1.0
                report["pipes"] += comp.get_instance_count()
                report["pipe_scale"] = round(f, 3)
                comp.modify()
                report["changed"] += rescale(comp, lambda x, y, now, f=f: (f, f, now.z))
            elif path.startswith(SHEETS):
                comp.modify()
                comp.set_editor_property("visible", not AWNINGS)
                report["sheets_hidden"] += comp.get_instance_count() if AWNINGS else 0
            elif path.startswith(STRIPED):
                comp.modify()
                report["changed"] += rescale(comp, striped)
        for cid, comp in litter:            # too small to be drawn, or to stop a foot
            comp.modify()
            k = GONE if LITTER else 1.0
            report["changed"] += rescale(comp, lambda x, y, now, k=k: (k, k, k))
            report["litter"][cid] = report["litter"].get(cid, 0) + (comp.get_instance_count() if LITTER else 0)
        if CORNERS:
            piers = street_tidy.corners(modules)
            stone = stone_of(comps)
            report["stone"] = stone.get_name()
            report["blocks"] = build_piers(actor_sub, piers, stone)
            report["corners"] = [[p["building"], p["x"], p["y"], p["width"]] for p in piers]
        if PIPES_ON and not report["pipes"]:
            report["errors"].append("no downpipe found under " + PIPES)
        if AWNINGS and not report["sheets_hidden"]:
            report["errors"].append("no retracted awning found under " + SHEETS)
        report["saved"] = bool(level_sub.save_current_level())
    except Exception as e:  # noqa: BLE001  report, never leave the editor on a dialog
        report["errors"].append(repr(e))
    report["seconds"] = round(time.time() - t0, 1)
    out = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "CityImport")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "tidy_republique_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    unreal.log_warning("[TidyRepublique] " + json.dumps(report))


main()
