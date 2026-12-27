"""Street lamps, bus shelters, open parasols and young guarded trees that stop only what touches them
(Unreal Editor, headless, like fix_perched_props.py). Shapes: tools/city/slim.py.

  GTP_SLIM_MAP=L_City_RueDeLaRepublique_Facades GTP_PY_SCRIPT=tools/city/unreal/slim_furniture.py \
  UnrealEditor GranTheftPraline.uproject -unattended -nosplash "-ExecutePythonScript=__import__('gtp_run').main()"

Each of the four meshes has one convex hull round everything: 3 m of air under a parasol, 1.6 m round a
lamp post, a shelter nobody can enter. Run on the copy of the map after place_square_set.py. Idempotent:
  1. each mesh is duplicated once in /Game/Environment/City/<Zone>/Furniture; the original is not written to
  2. the hull of the duplicate goes, boxes along its real shape take its place (simple shapes: a lamp or a
     parasol knocked over is still a physics body)
  3. the components of the map wear the duplicate. Their tags (what tips, what breaks, the mass), their
     materials and their places stay as they are
  4. the map is saved, opened again and read: Saved/CityImport/slim_furniture_report.json

The young tree under its new name is no longer one the game covers with leaves (DefaultSwap of
DefaultGame.ini, where that pack is installed): it stays bare, as in December.

GTP_SLIM_MAP is required and never the original map (map_guard.py). GTP_SLIM=0 puts the original meshes back.
GTP_SLIM_READ=1 opens no map and writes nothing in the project: it reads the four meshes, and the report gives
the boxes it would lay.
"""

import json
import os
import sys
import time

import unreal

REPO = os.path.abspath(os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), ".."))
sys.path.insert(0, os.path.join(REPO, "tools", "city"))
import map_guard  # noqa: E402
import slim  # noqa: E402

ZONE = os.environ.get("GTP_CITY_ZONE", "presqu-ile")
FOCUS = os.environ.get("GTP_CITY_FOCUS", "rue-de-la-republique")
MAP = "/Game/Maps/L_City_" + "".join(p.capitalize() for p in FOCUS.split("-"))
ROOT = "/Game/Environment/City/" + "".join(p.capitalize() for p in ZONE.split("-")) + "/Furniture"
ON = os.environ.get("GTP_SLIM", "1") != "0"
READ = os.environ.get("GTP_SLIM_READ", "0") == "1"
OUT = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "CityImport")
PROPS = "/Game/Environment/Props/"
PIECES = [PROPS + p for p in ("Terrace/Parasol_Open/SM_Parasol_Open_A", "StreetFurniture/BusShelter_Glass/SM_BusShelter_Glass_A",
                              "Greenery/PlaneTree_YoungGuard/SM_PlaneTree_YoungGuard_A", "Lighting/StreetLamp_OldStyle/SM_StreetLamp_OldStyle_A")]
WIDE_CM = 130.0               # a pole wider than this at the waist was not read right

eal = unreal.EditorAssetLibrary
shapes = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)


def log(msg):
    unreal.log_warning("[SlimFurniture] " + msg)


def path_of(asset):
    return asset.get_path_name().split(".")[0]


def ours(original):
    """Path of the duplicate of one of the four meshes."""
    return ROOT + "/" + original.rsplit("/", 1)[1] + "_Slim"


def vertex_id(i):
    try:
        return unreal.VertexID(i)
    except Exception:  # noqa: BLE001  no positional constructor in this version (cover_pits.py)
        v = unreal.VertexID()
        v.set_editor_property("id_value", i)
        return v


def points_of(mesh):
    """Every corner of the full mesh, in the size it is shown. The triangles are not asked for: the arrays of
    ids the engine hands to Python did not read right (2026-12-23), one corner at a time does (cover_pits.py)."""
    desc = mesh.get_static_mesh_description(0)
    if desc is None:
        raise RuntimeError("no source to read in " + mesh.get_name())
    points, count, i = [], desc.get_vertex_count(), 0
    while len(points) < count and i < 4 * count + 1000:      # numbers may be missing in a mesh that was edited
        v = vertex_id(i)
        if desc.is_vertex_valid(v):
            p = desc.get_vertex_position(v)
            points.append((float(p.x), float(p.y), float(p.z)))
        i += 1
    box = mesh.get_bounding_box()
    box = (box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z)
    return slim.onto(points, box), box


def counts(mesh):
    """(boxes, spheres, capsules, convex hulls) of a mesh."""
    geom = mesh.get_editor_property("body_setup").get_editor_property("agg_geom")
    return [len(geom.get_editor_property(k)) for k in ("box_elems", "sphere_elems", "sphyl_elems", "convex_elems")]


def read(original):
    """(the boxes of a mesh, what the report says of them). Nothing is changed; the piece, a point per
    centimetre, is left in Saved/CityImport/slim_points."""
    source = eal.load_asset(original)
    points, box = points_of(source)
    with open(os.path.join(OUT, "slim_points", source.get_name() + ".csv"), "w") as f:
        f.writelines("%d;%d;%d\n" % p for p in slim.centimetres(points))
    dense = slim.dense(points)
    if dense < slim.DENSE:
        raise RuntimeError("%s: %d corners, too few to follow its shape" % (source.get_name(), len(points)))
    boxes = slim.boxes_of(source.get_name(), points)
    row = dict(slim.seen(boxes, box), corners=len(points), dense=dense, shapes_before=counts(source),
               boxes_cm=[[round(v) for v in b] for b in boxes])
    if slim.KINDS[source.get_name()]["kind"] == "tower" and max(row["at_the_waist_cm"]) > WIDE_CM:
        raise RuntimeError("%s: %s cm wide at the waist" % (source.get_name(), row["at_the_waist_cm"]))
    return boxes, row


def slimmed(original, boxes):
    """The duplicate, with its own shapes."""
    path = ours(original)
    mesh = eal.load_asset(path) if eal.does_asset_exist(path) else eal.duplicate_asset(original, path)
    if mesh is None:
        raise RuntimeError("cannot duplicate " + original)
    shapes.remove_collisions(mesh)
    elems = []
    for b in boxes:
        e = unreal.KBoxElem()
        e.set_editor_property("center", unreal.Vector(*(0.5 * (b[k] + b[k + 3]) for k in range(3))))
        for k, side in enumerate("xyz"):
            e.set_editor_property(side, b[k + 3] - b[k])
        elems.append(e)
    body = mesh.get_editor_property("body_setup")
    geom = body.get_editor_property("agg_geom")
    geom.set_editor_property("box_elems", elems)
    body.set_editor_property("agg_geom", geom)
    if counts(mesh) != [len(boxes), 0, 0, 0]:
        raise RuntimeError("%s: the engine kept %s shapes, not %d boxes" % (mesh.get_name(), counts(mesh), len(boxes)))
    if not eal.save_loaded_asset(mesh, False):
        raise RuntimeError("not saved: " + path)
    return mesh


def wear(comp, mesh):
    """Another mesh on the same instances. The materials set on the component stay."""
    if not isinstance(comp, unreal.InstancedStaticMeshComponent) or comp.get_editor_property("num_custom_data_floats"):
        comp.set_static_mesh(mesh)
        return
    spots = [comp.get_instance_transform(i, False) for i in range(comp.get_instance_count())]
    comp.clear_instances()
    comp.set_static_mesh(mesh)
    for t in spots:
        comp.add_instance(t, False)


def pieces(paths):
    """(actor, component, its path) for the components of the map that wear one of the meshes."""
    for a in actor_sub.get_all_level_actors():
        for comp in a.get_components_by_class(unreal.StaticMeshComponent):
            if comp.static_mesh is not None and path_of(comp.static_mesh) in paths:
                yield a, comp, path_of(comp.static_mesh)


def count(comp):
    return comp.get_instance_count() if isinstance(comp, unreal.InstancedStaticMeshComponent) else 1


def tally(paths):
    out = {}
    for _, comp, path in pieces(paths):
        name = path.rsplit("/", 1)[1]
        out[name] = out.get(name, 0) + count(comp)
    return out


def main():
    t0 = time.time()
    os.makedirs(os.path.join(OUT, "slim_points"), exist_ok=True)
    report = {"map": None, "on": ON, "meshes": {}, "components": 0, "instances": {}, "left": {}, "errors": []}
    try:
        boxes = {}
        for original in PIECES if ON else ():       # the four are read before anything is written
            try:
                boxes[original], report["meshes"][original.rsplit("/", 1)[1]] = read(original)
            except Exception as e:  # noqa: BLE001  the other three are still worth reading
                report["errors"].append("%s: %r" % (original.rsplit("/", 1)[1], e))
        if READ or report["errors"]:
            raise SystemExit
        target = report["map"] = map_guard.copy_only(os.environ.get("GTP_SLIM_MAP"), MAP, "GTP_SLIM_MAP")
        if not eal.does_asset_exist(target):
            raise RuntimeError("no map %s: run place_photo_fronts.py first" % target)
        level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        if not level_sub.load_level(target):
            raise RuntimeError("cannot open " + target)
        here = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world().get_path_name()
        if here.split(".")[0] != target:
            raise RuntimeError("the open map is %s, not %s" % (here, target))    # never write to the city map
        swap = {original: slimmed(original, boxes[original]) for original in PIECES} if ON else {
            ours(original): eal.load_asset(original) for original in PIECES}
        before = sum(tally(PIECES + [ours(p) for p in PIECES]).values())
        for a, comp, path in list(pieces(list(swap))):
            a.modify()
            comp.modify()
            wear(comp, swap[path])
            report["components"] += 1
        report["saved"] = bool(level_sub.save_current_level())
        if not level_sub.load_level(target):                 # what the file says, not what was just set
            raise RuntimeError("cannot open %s again" % target)
        worn, other = [ours(p) for p in PIECES], PIECES
        if not ON:
            worn, other = other, worn
        report["instances"], report["left"] = tally(worn), tally(other)
        if report["left"] or sum(report["instances"].values()) != before:
            raise RuntimeError("%d pieces before, now %s, and %s not changed" % (before, report["instances"], report["left"]))
        report["shapes"] = {p.rsplit("/", 1)[1]: counts(eal.load_asset(p)) for p in worn}
    except SystemExit:
        report["saved"] = False
    except Exception as e:  # noqa: BLE001  report, never leave the editor on a dialog
        report["errors"].append(repr(e))
    report["seconds"] = round(time.time() - t0, 1)
    with open(os.path.join(OUT, "slim_furniture_report.json"), "w") as f:
        json.dump(report, f, indent=2)
    log("report: " + json.dumps({k: v for k, v in report.items() if k != "meshes"}))


main()
