"""December trees: the leaves give way to bare twigs, and the bushy field alder to a tree with a clear trunk.

The city is planted with SM_BlackAlder_Field_05, the form that grows alone in a field: stems from the
ground, leaves at eye level. Lyon's squares and streets have pruned trees on one trunk, bare in
December. The pack has both: SM_BlackAlder_Forest_06 (8.9 m, clear trunk, the same textures) and, in its
leaf material, a "Winter" switch that reads a second set of pictures, twigs without leaves.

  GTP_WINTER_TREES_MAP=L_City_RueDeLaRepublique_Facades GTP_PY_SCRIPT=tools/city/unreal/winter_trees.py \
  UnrealEditor GranTheftPraline.uproject -unattended -nosplash "-ExecutePythonScript=__import__('gtp_run').main()"

Run on the copy of the map after place_square_set.py. Steps (idempotent):
  1. undo what an earlier run did (each component remembers its mesh in a tag)
  2. for each leaf material of the trees of the map, one instance with "Winter" on, in
     /Game/Environment/City/<Zone>/Trees; the pack itself is not written to
  3. the field alders become forest alders of the same height, at the same places; so do the 63 bare
     plane trunks of the street set, cut at 3.5 m without a branch, which stood for grown trees and
     that the game only covers with leaves where a pack is there: as forest alders of 9 m; so do the saplings, bushes
     with branches from the ground up, that hid the hero from the camera: as young trees of 6.5 m on one trunk
  4. their wind is stopped: seen from close up it drew stems in pieces, some standing beside the trunk
     and some hanging in the air (already so with leaves). A bare tree hardly moves, and a mesh that
     does not move is cheaper to draw
  5. a tree whose first branches hang lower than 3 m is raised until they clear it: they passed between
     the camera and the hero on place Bellecour. The trunk grows by what is missing, the crown widens
     by the square root of it only
  6. Saved/CityImport/winter_trees_report.json

GTP_WINTER_TREES_MAP is required and never the original map (map_guard.py). GTP_WINTER_TREES=0 stops
after step 1: leaves and field alders come back. GTP_WINTER_TREES_SHAPE=0 keeps the field alders, bare.
GTP_WINTER_TREES_WIND=1 lets the wind blow again. GTP_WINTER_TREES_CLEAR=300 is the height under the first
branches, in cm; 0 leaves every tree as tall as it was.
The report gives every switch of the winter instances. If the twigs come out leaf green, the material
takes its colour from the other switch of the group: GTP_WINTER_TREES_SEASONS=1 turns "Seasons" on too.
"""

import json
import os
import sys
import time

import unreal

REPO = os.path.abspath(os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), ".."))
sys.path.insert(0, os.path.join(REPO, "tools", "city"))
import map_guard  # noqa: E402
import route_trees  # noqa: E402

ZONE = os.environ.get("GTP_CITY_ZONE", "presqu-ile")
FOCUS = os.environ.get("GTP_CITY_FOCUS", "rue-de-la-republique")
MAP = "/Game/Maps/L_City_" + "".join(p.capitalize() for p in FOCUS.split("-"))
ROOT = "/Game/Environment/City/" + "".join(p.capitalize() for p in ZONE.split("-")) + "/Trees"
ON = os.environ.get("GTP_WINTER_TREES", "1") != "0"
SHAPE = os.environ.get("GTP_WINTER_TREES_SHAPE", "1") != "0"
SWITCH = "Winter"
ALSO = ("Seasons",) if os.environ.get("GTP_WINTER_TREES_SEASONS", "0") == "1" else ()
WIND = os.environ.get("GTP_WINTER_TREES_WIND", "0") == "1"
CLEAR_CM = float(os.environ.get("GTP_WINTER_TREES_CLEAR", "300"))
MOST = 1.6                          # times taller at the most: beyond, the tree was not read right
MOVES = ("Animate Foliage", "Use Additional Wind Animation", "Animate Level 1", "Animate Level 2", "Animate Level 3",
         "Animate Level 4")                     # the switches of the pack's wind
TAG = "GTPWinterTree="              # + path of the mesh the component had, "|", scale it was given, "|up" when raised
PACK = "/Game/BlackAlder/Geometry/SimpleWind/SM_BlackAlder_"
TRUNK, GROWN_CM = "SM_PlaneTree_Trunk_A", 900.0
SAPLINGS, YOUNG_CM = ("SM_BlackAlder_Sapling_06", "SM_BlackAlder_Sapling_06_M1"), 650.0
STREET = {TRUNK: PACK + "Forest_06", "SM_BlackAlder_Field_05": PACK + "Forest_06", "SM_BlackAlder_Field_05_M1": PACK + "Forest_06",
          **{name: PACK + "Forest_06" for name in SAPLINGS}}

eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
tools = unreal.AssetToolsHelpers.get_asset_tools()


def log(msg):
    unreal.log_warning("[WinterTrees] " + msg)


def height(mesh):
    box = mesh.get_bounding_box()
    return box.max.z - box.min.z


def path_of(asset):
    return asset.get_path_name().split(".")[0]


def reshape(comp, mesh, factor):
    """Another mesh on the same instances, each scaled by the factor."""
    spots = [comp.get_instance_transform(i, False) for i in range(comp.get_instance_count())]
    comp.clear_instances()
    comp.set_static_mesh(mesh)
    for t in spots:
        s = t.scale3d
        t.scale3d = unreal.Vector(s.x * factor, s.y * factor, s.z * factor)
        comp.add_instance(t, False)
    return len(spots)


def vertex_id(i):
    try:
        return unreal.VertexID(i)
    except Exception:  # noqa: BLE001  no positional constructor in this version (cover_pits.py)
        v = unreal.VertexID()
        v.set_editor_property("id_value", i)
        return v


def branches(mesh):
    """Height of the first branches of a mesh, or None. One corner at a time, as in slim_furniture.py."""
    desc = mesh.get_static_mesh_description(0)
    if desc is None:
        return None
    points, count, i = [], desc.get_vertex_count(), 0
    while len(points) < count and i < 4 * count + 1000:
        v = vertex_id(i)
        if desc.is_vertex_valid(v):
            p = desc.get_vertex_position(v)
            points.append((float(p.x), float(p.y), float(p.z)))
        i += 1
    return route_trees.first_branches(points, height(mesh))


def raise_crowns(comp, low):
    """Make each instance tall enough for its first branches to clear CLEAR_CM; how many grew. The width takes the
    square root of what the height takes, so that `lower_crowns` finds the first scale again."""
    spots = [comp.get_instance_transform(i, False) for i in range(comp.get_instance_count())]
    if any(abs(t.scale3d.x - t.scale3d.z) > 1e-3 or abs(t.scale3d.y - t.scale3d.z) > 1e-3 for t in spots):
        return 0
    grown = 0
    comp.clear_instances()
    for t in spots:
        s = t.scale3d.z
        more = min(max(1.0, CLEAR_CM / (low * s)), MOST)
        grown += more > 1.0
        t.scale3d = unreal.Vector(s * more ** 0.5, s * more ** 0.5, s * more)
        comp.add_instance(t, False)
    return grown


def lower_crowns(comp):
    spots = [comp.get_instance_transform(i, False) for i in range(comp.get_instance_count())]
    comp.clear_instances()
    for t in spots:
        s = t.scale3d.x ** 2 / t.scale3d.z
        t.scale3d = unreal.Vector(s, s, s)
        comp.add_instance(t, False)


def winter_of(leaf, made):
    """The instance of a leaf material with its winter pictures, or None when it has no such switch."""
    key = path_of(leaf)
    if key in made:
        return made[key]
    made[key] = None
    names = [str(n) for n in mel.get_static_switch_parameter_names(leaf)]
    if SWITCH not in names:
        return None
    path = ROOT + "/" + leaf.get_name() + "_Winter"
    if eal.does_asset_exist(path):
        mic = eal.load_asset(path)          # already worn by the saved map: brought up to date in place
    else:
        mic = tools.create_asset(leaf.get_name() + "_Winter", ROOT, unreal.MaterialInstanceConstant,
                                 unreal.MaterialInstanceConstantFactoryNew())
    mel.set_material_instance_parent(mic, leaf)
    for name in (SWITCH,) + tuple(n for n in ALSO if n in names):
        mel.set_material_instance_static_switch_parameter_value(mic, name, True)
    for name in MOVES:
        if name in names:
            blows = WIND
            if WIND and isinstance(leaf, unreal.MaterialInstanceConstant):
                blows = mel.get_material_instance_static_switch_parameter_value(leaf, name)
            mel.set_material_instance_static_switch_parameter_value(mic, name, blows)
    mel.update_material_instance(mic)
    if not mel.get_material_instance_static_switch_parameter_value(mic, SWITCH):
        raise RuntimeError("%s: the winter switch did not turn" % leaf.get_name())
    eal.save_loaded_asset(mic)
    made[key] = mic
    return mic


def switches(mic):
    """The name of the instance and the switches it has on."""
    return "%s: %s" % (mic.get_name(), ", ".join(sorted(
        str(n) for n in mel.get_static_switch_parameter_names(mic)
        if mel.get_material_instance_static_switch_parameter_value(mic, n))))


def offsets(comp, on):
    """Let the materials of a component move its corners, or not."""
    try:
        comp.set_editor_property("evaluate_world_position_offset", on)
    except Exception as e:  # noqa: BLE001  the switches of the materials stop the wind without it
        log("no offset setting on the component: %r" % e)
        return 0
    return 1


def undo(comp):
    """The mesh, the scales and the leaves the component had before this script."""
    tags = [str(t) for t in comp.get_editor_property("component_tags")]
    mine = [t for t in tags if t.startswith(TAG)]
    if not mine:
        return False
    old, factor, *up = mine[0][len(TAG):].split("|")
    if up:
        lower_crowns(comp)
    if path_of(comp.static_mesh) != old:
        mesh = eal.load_asset(old)
        if mesh is None:
            raise RuntimeError("the former mesh is gone: " + old)
        reshape(comp, mesh, 1.0 / float(factor))
    comp.set_editor_property("override_materials", [])
    offsets(comp, True)
    comp.set_editor_property("component_tags", [t for t in tags if not t.startswith(TAG)])
    return True


def main():
    t0 = time.time()
    report = {"map": None, "on": ON, "undone": 0, "trees": {}, "materials": {}, "components": 0, "still": 0, "errors": []}
    try:
        target = report["map"] = map_guard.copy_only(os.environ.get("GTP_WINTER_TREES_MAP"), MAP, "GTP_WINTER_TREES_MAP")
        if not eal.does_asset_exist(target):
            raise RuntimeError("no map %s: run place_photo_fronts.py first" % target)
        level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        if not level_sub.load_level(target):
            raise RuntimeError("cannot open " + target)
        here = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world().get_path_name()
        if here.split(".")[0] != target:
            raise RuntimeError("the open map is %s, not %s" % (here, target))    # never write to the city map
        made, street, low = {}, {}, {}
        for a in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors():
            for comp in a.get_components_by_class(unreal.InstancedStaticMeshComponent):
                mesh = comp.static_mesh
                if mesh is None or not (route_trees.is_leafy(path_of(mesh)) or mesh.get_name() == TRUNK) or not comp.get_instance_count():
                    continue
                a.modify()
                comp.modify()
                report["undone"] += undo(comp)
                if not ON:
                    continue
                mesh = comp.static_mesh
                old, factor, name = path_of(mesh), 1.0, mesh.get_name()
                if SHAPE and name in STREET:
                    if name not in street:
                        street[name] = eal.load_asset(STREET[name]) if eal.does_asset_exist(STREET[name]) else None
                    if street[name] is not None:
                        tall = GROWN_CM if name == TRUNK else YOUNG_CM if name in SAPLINGS else height(mesh)
                        factor = tall / height(street[name])
                        mesh = street[name]
                        reshape(comp, mesh, factor)
                grown = 0
                if CLEAR_CM and name in STREET and mesh.get_name() != TRUNK:
                    if path_of(mesh) not in low:
                        low[path_of(mesh)] = branches(mesh)
                    if low[path_of(mesh)]:
                        grown = raise_crowns(comp, low[path_of(mesh)])
                bare = 0
                for i in range(comp.get_num_materials()):
                    leaf = comp.get_material(i)
                    winter = winter_of(leaf, made) if leaf else None
                    if winter is not None:
                        comp.set_material(i, winter)
                        bare += 1
                if mesh is not comp.static_mesh and path_of(mesh) != path_of(comp.static_mesh):
                    raise RuntimeError("the mesh did not change on " + a.get_actor_label())
                if bare and not WIND:
                    report["still"] += offsets(comp, False)
                if bare or grown or factor != 1.0:
                    tags = [str(t) for t in comp.get_editor_property("component_tags")]
                    comp.set_editor_property("component_tags", tags + ["%s%s|%.6f%s" % (TAG, old, factor, "|up" if grown else "")])
                    report["components"] += 1
                row = report["trees"].setdefault(name, {"now": mesh.get_name(), "instances": 0, "bare_slots": bare,
                                                        "scale": round(factor, 3), "raised": 0,
                                                        "triangles": mesh.get_num_triangles(0)})
                row["instances"] += comp.get_instance_count()
                row["raised"] += grown
        report["first_branches_cm"] = {k.rsplit("/", 1)[1]: v and round(v) for k, v in low.items()}
        report["materials"] = {k.rsplit("/", 1)[1]: switches(v) if v else "no winter" for k, v in made.items()}
        if ON and not any(made.values()):
            raise RuntimeError("no leaf material has a %s switch: the map is not saved" % SWITCH)
        report["saved"] = bool(level_sub.save_current_level())
    except Exception as e:  # noqa: BLE001  report, never leave the editor on a dialog
        report["errors"].append(repr(e))
    report["seconds"] = round(time.time() - t0, 1)
    out = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "CityImport")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "winter_trees_report.json"), "w") as f:
        json.dump(report, f, indent=2)
    log("report: " + json.dumps(report))


main()
