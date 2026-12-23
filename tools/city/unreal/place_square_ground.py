"""Lay the real ground of place Bellecour, taken from the air, over the plain red of the city material,
and stand its hedges.

Input, made by tools/city/square_ground/build.py and never committed:
  <GTP_SQUARE_GROUND_DIR>/ground.manifest.json, T_SquareGround*.png, basin-*.glb
  (default folder: assets/geo/processed/<zone>/gen/<focus>/square_ground)

Run on the copy of the map, after place_square_set.py:
  GTP_SQUARE_GROUND_MAP=L_City_RueDeLaRepublique_Facades GTP_PY_SCRIPT=tools/city/unreal/place_square_ground.py \
  UnrealEditor GranTheftPraline.uproject -unattended -nosplash "-ExecutePythonScript=__import__('gtp_run').main()"

M_City_Ground is shared with the original map: it is only read. Steps (idempotent):
  1. import the four pictures into /Game/Environment/City/<Zone>/Square/Ground
  2. duplicate M_City_Ground as M_City_Ground_Square; in the duplicate, the red sand (found by its
     SandGrain node) gives way to the photograph, with a grain up close; the outline of the square, its
     stone border, the carriageways, the wet and the puddles stay as they were. The noise of the old
     sand is no longer computed.
  3. open the copy, give the duplicate to what wears M_City_Ground in the box of the square
  4. the hedges: pieces of the boxwood hedge the project already has, in the outliner folder City/SquareGround
  5. the stone rims of the two basins, in a stone place_square_set.py has made
  6. Saved/CityImport/square_ground_report.json

GTP_SQUARE_GROUND_MAP is required and never the original map (map_guard.py). GTP_SQUARE_GROUND=0 gives
M_City_Ground back and takes the hedges away; GTP_SQUARE_GROUND_HEDGES=0 only leaves the hedges out;
GTP_SQUARE_GROUND_BASINS=0 the rims;
GTP_SQUARE_GROUND_MAX=2048 halves the photograph (about 14 -> 6 MB of video memory in all).
"""

import json
import os
import sys
import time

import unreal

REPO = os.path.abspath(os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), ".."))
sys.path.insert(0, os.path.join(REPO, "tools", "city"))
import map_guard  # noqa: E402
import walk_through  # noqa: E402

ZONE = os.environ.get("GTP_CITY_ZONE", "presqu-ile")
FOCUS = os.environ.get("GTP_CITY_FOCUS", "rue-de-la-republique")
SRC = os.environ.get("GTP_SQUARE_GROUND_DIR") or \
    os.path.join(REPO, "assets", "geo", "processed", ZONE, "gen", FOCUS, "square_ground")
MAP = "/Game/Maps/L_City_" + "".join(p.capitalize() for p in FOCUS.split("-"))
CITY = "/Game/Environment/City/" + "".join(p.capitalize() for p in ZONE.split("-"))
ROOT = CITY + "/Square/Ground"
PLAIN = CITY + "/Materials/M_City_Ground"
# The game tells the ground by "City_Ground" in the name (footsteps). Two names in turn: the saved map
# wears one of them until the next has been built.
SLOTS = (ROOT + "/M_City_Ground_Square", ROOT + "/M_City_Ground_SquareB")
HEDGE = "/Game/Environment/Props/Greenery/Hedge_Boxwood"
FOLDER = "City/SquareGround"
ON = os.environ.get("GTP_SQUARE_GROUND", "1") != "0"
BASINS = ON and os.environ.get("GTP_SQUARE_GROUND_BASINS", "1") != "0"
STONE = CITY + "/Square/MI_Square_Stone4"
HEDGES = ON and os.environ.get("GTP_SQUARE_GROUND_HEDGES", "1") != "0"
MAX_SIZE = int(os.environ.get("GTP_SQUARE_GROUND_MAX", "4096"))
HEDGE_CULL_CM = 25000.0
FAR_TILE = 6.7                      # a second, wider reading of the tile, turned (its soil: no stone the size of a plate)
NEAR_GRAIN, FAR_GRAIN = 1.3, 0.45   # how much the grain moves the colour (the tile is 0.5 +- 0.1)
BUMP = (0.30, 0.55)                 # strength of the grains' relief: packed ground, plus loose gravel
ROUGH, ROUGH_STONE = 0.95, 0.82

eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
tools = unreal.AssetToolsHelpers.get_asset_tools()
PROP = unreal.MaterialProperty


def log(msg):
    unreal.log_warning("[SquareGround] " + msg)


def import_texture(name, srgb, clamp):
    task = unreal.AssetImportTask()
    for k, v in dict(filename=os.path.join(SRC, name + ".png"), destination_path=ROOT, automated=True,
                     replace_existing=True, save=True).items():
        task.set_editor_property(k, v)
    tools.import_asset_tasks([task])
    tex = eal.load_asset(ROOT + "/" + name)
    if tex is None:
        raise RuntimeError("texture did not import: " + name)
    edge = unreal.TextureAddress.TA_CLAMP if clamp else unreal.TextureAddress.TA_WRAP
    for k, v in dict(srgb=srgb, lod_group=unreal.TextureGroup.TEXTUREGROUP_WORLD, address_x=edge, address_y=edge,
                     compression_settings=unreal.TextureCompressionSettings.TC_DEFAULT if srgb
                     else unreal.TextureCompressionSettings.TC_MASKS,
                     max_texture_size=MAX_SIZE, never_stream=False).items():
        tex.set_editor_property(k, v)
    eal.save_loaded_asset(tex)
    return tex


class Walk:
    """What feeds each pin of a material: the nodes, their inputs, and who uses them."""

    def __init__(self, mat):
        self.inputs, self.nodes = {}, {}
        todo = [mel.get_material_property_input_node(mat, p)
                for p in (PROP.MP_BASE_COLOR, PROP.MP_ROUGHNESS, PROP.MP_NORMAL)]
        while todo:
            e = todo.pop()
            if e is None or e.get_name() in self.nodes:
                continue
            self.nodes[e.get_name()] = e
            fed = [i.get_name() if i else None for i in mel.get_inputs_for_material_expression(mat, e)]
            self.inputs[e.get_name()] = fed
            todo += [i for i in mel.get_inputs_for_material_expression(mat, e) if i]

    def of(self, cls):
        return [n for n, e in self.nodes.items() if isinstance(e, cls)]

    def under(self, name, target, seen=None):
        """Whether target feeds name, from near or far."""
        seen = set() if seen is None else seen
        if name is None or name in seen:
            return False
        seen.add(name)
        return name == target or any(self.under(i, target, seen) for i in self.inputs[name])


def find_sand(walk):
    """The three blends that lay the sand of apply_city_materials.square_ground(): (colour, roughness
    or None, normal or None), names of nodes. The colour: two tones chosen by the grain, laid by "inside"."""
    lerp = unreal.MaterialExpressionLinearInterpolate
    grain = [n for n in walk.of(unreal.MaterialExpressionCustom)
             if walk.nodes[n].get_editor_property("description") == "SandGrain"]
    if len(grain) != 1:
        raise RuntimeError("M_City_Ground has %d SandGrain nodes, not 1: the ground stays as it is" % len(grain))
    blends = [n for n in walk.of(lerp) if len(walk.inputs[n]) >= 3]
    sand = [n for n in blends if walk.under(walk.inputs[n][1], grain[0]) and not walk.under(walk.inputs[n][0], grain[0])
            and not walk.under(walk.inputs[n][2], grain[0])]
    sand = [n for n in sand if not any(m != n and walk.under(n, m) for m in sand)]     # the first of them
    if len(sand) != 1:
        raise RuntimeError("%d blends lay the sand, not 1: the ground stays as it is" % len(sand))
    inside = walk.inputs[sand[0]][2]          # the outline of the square, less its carriageways
    others = [n for n in blends if n != sand[0] and walk.inputs[n][2] == inside]
    rough = [n for n in others if isinstance(walk.nodes.get(walk.inputs[n][1]), unreal.MaterialExpressionConstant)]
    normal = [n for n in others if isinstance(walk.nodes.get(walk.inputs[n][1]), unreal.MaterialExpressionConstant3Vector)]
    return sand[0], (rough or [None])[0], (normal or [None])[0]


def lay(mat, plan, tex):
    """The photograph, its kinds and its grain wired in place of the sand."""
    walk = Walk(mat)
    sand, rough, normal = find_sand(walk)
    count = [0]

    def node(cls, **values):
        count[0] += 1
        e = mel.create_material_expression(mat, cls, -5200 + 180 * (count[0] % 8), 140 * (count[0] // 8))
        for k, v in values.items():
            e.set_editor_property(k, v)
        return e

    def link(a, b, *inputs, out=""):
        if not any(mel.connect_material_expressions(a, out, b, i) for i in inputs or ("", "Input", "X")):
            raise RuntimeError("cannot connect %s to %s" % (a.get_name(), b.get_name()))

    def pair(cls, a, b, out_a="", out_b=""):
        e = node(cls)
        link(a, e, "A", out=out_a)
        link(b, e, "B", out=out_b)
        return e

    def num(*v):
        if len(v) == 1:
            return node(unreal.MaterialExpressionConstant, r=float(v[0]))
        if len(v) == 2:
            return node(unreal.MaterialExpressionConstant2Vector, r=float(v[0]), g=float(v[1]))
        return node(unreal.MaterialExpressionConstant3Vector, constant=unreal.LinearColor(*v, 1.0))

    def one(cls, fed, out="", **values):          # not "a": the mask has a pin of that name
        e = node(cls, **values)
        link(fed, e, out=out)
        return e

    def part(a, r=False, g=False, b=False):
        return one(unreal.MaterialExpressionComponentMask, a, r=r, g=g, b=b, a=False)

    def custom(code, kind, label, **feeds):
        ins = []
        for k in feeds:
            i = unreal.CustomInput()
            i.set_editor_property("input_name", k)
            ins.append(i)
        e = node(unreal.MaterialExpressionCustom, code=code, output_type=kind, description=label, inputs=ins)
        for k, a in feeds.items():
            link(a, e, k)
        return e

    def sample(name, uv, colour=False):
        e = node(unreal.MaterialExpressionTextureSample, texture=tex[name],
                 sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR if colour else unreal.MaterialSamplerType.SAMPLERTYPE_MASKS)
        # shared samplers: the ground already reads some twenty textures
        shared = unreal.SamplerSourceMode
        e.set_editor_property("sampler_source", shared.SSM_CLAMP_WORLD_GROUP_SETTINGS if name in (GROUND, KIND)
                              else shared.SSM_WRAP_WORLD_GROUP_SETTINGS)
        link(uv, e, "UVs", "Coordinates")
        return part(e, r=True, g=True, b=True)

    times, plus, minus = (unreal.MaterialExpressionMultiply, unreal.MaterialExpressionAdd, unreal.MaterialExpressionSubtract)
    wp = node(unreal.MaterialExpressionWorldPosition)
    flat = getattr(unreal, "MaterialExpressionTruncateLWC", None)
    xy = part(one(flat, wp) if flat else wp, r=True, g=True)
    x0, y0, x1, y1 = plan["box_ue_cm"]
    uv = pair(times, pair(minus, xy, num(x0, y0)), num(1.0 / (x1 - x0), 1.0 / (y1 - y0)))
    photo, kind = sample(GROUND, uv, True), sample(KIND, uv)
    near = pair(times, xy, num(1.0 / plan["tile_cm"]))
    wide = custom("return float2(P.x * 0.8 - P.y * 0.6, P.x * 0.6 + P.y * 0.8) / %.2f;" % FAR_TILE,
                  unreal.CustomMaterialOutputType.CMOT_FLOAT2, "GrainTurned", P=near)
    three, single = unreal.CustomMaterialOutputType.CMOT_FLOAT3, unreal.CustomMaterialOutputType.CMOT_FLOAT1
    # K: loose gravel, stone, planted; what is none of them is packed ground, with half the grain
    colour = custom("float3 w = float3(1.0 - K.g - K.b, K.g, K.b);\n"
                    "float gain = 0.55 + 0.45 * K.r;\n"
                    "float a = (dot(w, A) - 0.5) * lerp(gain, 1.0, saturate(K.g + K.b));\n"
                    "float b = B.b - 0.5;\n"
                    "return C * max(0.2, 1.0 + %.2f * 2.0 * a + %.2f * 2.0 * b);" % (NEAR_GRAIN, FAR_GRAIN),
                    three, "SquarePhoto", C=photo, K=kind, A=sample(DETAIL, near), B=sample(DETAIL, wide))
    link(colour, walk.nodes[sand], "B")
    laid = ["colour"]
    if rough:
        link(custom("return lerp(%.2f, %.2f, K.g);" % (ROUGH, ROUGH_STONE), single, "SquareRough", K=kind), walk.nodes[rough], "B")
        laid.append("roughness")
    if normal:
        link(custom("float2 n = (N.xy * 2.0 - 1.0) * (%.2f + %.2f * K.r) * (1.0 - 0.7 * K.g);\n"
                    "return normalize(float3(n, 1.0));" % BUMP, three, "SquareRelief", N=sample(NORMAL, near), K=kind),
             walk.nodes[normal], "B")
        laid.append("normal")
    mel.recompile_material(mat)
    eal.save_loaded_asset(mat)
    return laid


GROUND, KIND, DETAIL, NORMAL = "T_SquareGround", "T_SquareGroundKind", "T_SquareGroundDetail", "T_SquareGroundNormal"


def hedge_mesh():
    return next((m for m in (eal.load_asset(p) for p in sorted(eal.list_assets(HEDGE, recursive=True)))
                 if isinstance(m, unreal.StaticMesh)), None)


def plant(actors, plan, report):
    """One component of instances: each piece takes the length and the width of the bed it stands in."""
    mesh = hedge_mesh()
    if mesh is None:
        report["hedges_skipped"] = "no hedge in " + HEDGE
        return
    box = mesh.get_bounding_box()
    size = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z]
    middle = [(box.max.x + box.min.x) / 2, (box.max.y + box.min.y) / 2]
    along_y = size[1] > size[0]
    a = actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
    a.set_actor_label("SquareGround_Hedges")
    a.set_folder_path(FOLDER)
    sds, sdl = unreal.get_engine_subsystem(unreal.SubobjectDataSubsystem), unreal.SubobjectDataBlueprintFunctionLibrary
    root = sds.k2_gather_subobject_data_for_instance(a)[0]
    handle, _ = sds.add_new_subobject(unreal.AddNewSubobjectParams(
        parent_handle=root, new_class=unreal.HierarchicalInstancedStaticMeshComponent))
    comp = sdl.get_object(sdl.get_data(handle))
    comp.set_static_mesh(mesh)
    comp.set_editor_property("mobility", unreal.ComponentMobility.STATIC)
    comp.set_collision_profile_name("BlockAll")
    comp.set_editor_property("affect_distance_field_lighting", False)
    comp.set_editor_property("visible_in_ray_tracing", False)
    comp.set_editor_property("instance_start_cull_distance", int(0.8 * HEDGE_CULL_CM))
    comp.set_editor_property("instance_end_cull_distance", int(HEDGE_CULL_CM))
    done = 0
    for x, y, z, yaw, length, width in plan["hedges"]:
        # a bed is wider than the mesh: rows side by side rather than one stretched piece
        across = size[0] if along_y else size[1]
        tall = plan["hedge_height_cm"] / size[2]
        rows = max(1, round(width / max(across * tall * 1.3, 40.0)))
        for r in range(rows):
            off = width * ((r + 0.5) / rows - 0.5)
            turn = unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw)
            right = unreal.MathLibrary.get_right_vector(turn)
            k = [length / size[1 if along_y else 0], width / rows / across]
            scale = [k[1], k[0], tall] if along_y else [k[0], k[1], tall]
            t = unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw - 90.0 if along_y else yaw)
            shift = unreal.MathLibrary.greater_greater_vector_rotator(
                unreal.Vector(middle[0] * scale[0], middle[1] * scale[1], 0.0), t)
            comp.add_instance(unreal.Transform(
                unreal.Vector(x + right.x * off - shift.x, y + right.y * off - shift.y, z - box.min.z * tall - 3.0),
                t, unreal.Vector(*scale)), True)
            done += 1
    report["hedges"] = {"pieces": len(plan["hedges"]), "instances": done, "mesh": mesh.get_name(), "size_cm": [round(v) for v in size]}


def import_rim(meta, stone):
    folder = ROOT + "/" + "".join(p.capitalize() for p in meta["name"].split("-"))
    task = unreal.AssetImportTask()
    for k, v in dict(filename=os.path.join(SRC, meta["name"] + ".glb"), destination_path=folder, automated=True,
                     replace_existing=True, save=True).items():
        task.set_editor_property(k, v)
    tools.import_asset_tasks([task])
    mesh = next((m for m in (eal.load_asset(p) for p in eal.list_assets(folder, recursive=True))
                 if isinstance(m, unreal.StaticMesh)), None)
    if mesh is None:
        raise RuntimeError("mesh did not import: " + meta["name"])
    box = mesh.get_bounding_box()
    got = [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z]
    if max(abs(a - b) for a, b in zip(got, meta["bounds_ue_cm"])) > 5.0:
        raise RuntimeError("%s: bounds %s, expected %s" % (meta["name"], [round(v) for v in got], meta["bounds_ue_cm"]))
    for i in range(len(mesh.get_editor_property("static_materials"))):
        mesh.set_material(i, stone)
    if walk_through.bare(unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem), mesh):    # the importer's hull
        raise RuntimeError("%s keeps a simple collision" % meta["name"])
    body = mesh.get_editor_property("body_setup")
    if body is not None:
        body.set_editor_property("collision_trace_flag", unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)
        mesh.set_editor_property("body_setup", body)
    eal.save_loaded_asset(mesh)
    return mesh


def stand_rim(actors, name, mesh):
    """The mesh is drawn at its place in the city: the actor stands at the origin."""
    a = actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
    a.set_actor_label("SquareGround_" + name)
    a.set_folder_path(FOLDER)
    comp = a.static_mesh_component
    comp.set_static_mesh(mesh)
    comp.set_editor_property("mobility", unreal.ComponentMobility.STATIC)
    comp.set_collision_profile_name("BlockAll")
    comp.set_editor_property("affect_distance_field_lighting", False)
    comp.set_editor_property("visible_in_ray_tracing", False)


def wears(comp, box):
    """Whether the component stands in the box of the square, seen from above."""
    centre, extent, _ = unreal.SystemLibrary.get_component_bounds(comp)
    return centre.x + extent.x > box[0] and centre.x - extent.x < box[2] \
        and centre.y + extent.y > box[1] and centre.y - extent.y < box[3]


def main():
    t0 = time.time()
    report = {"map": None, "source": SRC, "on": ON, "laid": [], "surfaces": 0, "removed": 0, "errors": []}
    try:
        target = report["map"] = map_guard.copy_only(os.environ.get("GTP_SQUARE_GROUND_MAP"), MAP, "GTP_SQUARE_GROUND_MAP")
        if not eal.does_asset_exist(target):
            raise RuntimeError("no map %s: run place_photo_fronts.py first" % target)
        plain = eal.load_asset(PLAIN)
        if plain is None:
            raise RuntimeError("no material " + PLAIN)
        with open(os.path.join(SRC, "ground.manifest.json"), encoding="utf-8") as f:
            plan = json.load(f)
        level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
        new = None
        if ON:              # everything is built before the map is touched: a failure leaves it as it was
            tex = {GROUND: import_texture(GROUND, True, True), KIND: import_texture(KIND, False, True),
                   DETAIL: import_texture(DETAIL, False, False), NORMAL: import_texture(NORMAL, False, False)}
            free = next((s for s in SLOTS if not eal.does_asset_exist(s)
                         or not eal.find_package_referencers_for_asset(s, False)), None)
            if free is None:
                raise RuntimeError("both materials of the square are in use")
            if eal.does_asset_exist(free):
                eal.delete_asset(free)
            new = eal.duplicate_asset(PLAIN, free)
            if new is None:
                raise RuntimeError("cannot duplicate " + PLAIN)
            report["material"] = free
            report["laid"] = lay(new, plan, tex)
            report["textures_mb"] = round(sum(t.blueprint_get_size_x() * t.blueprint_get_size_y() for t in tex.values())
                                          * (4 / 3) * 0.5 / 1048576, 1)
        rims = {}
        if BASINS and plan.get("basins"):
            stone = eal.load_asset(STONE) if eal.does_asset_exist(STONE) else None
            if stone is None:
                report["basins_skipped"] = "no stone %s: run place_square_set.py first" % STONE
            else:
                rims = {m["name"]: import_rim(m, stone) for m in plan["basins"]}
        if not level_sub.load_level(target):
            raise RuntimeError("cannot open " + target)
        here = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world().get_path_name()
        if here.split(".")[0] != target:
            raise RuntimeError("the open map is %s, not %s" % (here, target))    # never write to the city map
        worn = []
        for a in actors.get_all_level_actors():
            if str(a.get_folder_path()) == FOLDER:
                actors.destroy_actor(a)
                report["removed"] += 1
                continue
            for comp in a.get_components_by_class(unreal.StaticMeshComponent):
                for i in range(comp.get_num_materials()):
                    m = comp.get_material(i)
                    base = m.get_path_name().split(".")[0] if m else ""
                    if base in SLOTS or (base == PLAIN and wears(comp, plan["box_ue_cm"])):
                        worn.append((a, comp, i))
        if not worn:
            raise RuntimeError("nothing wears M_City_Ground in the square: the map is not saved")
        for a, comp, i in worn:
            a.modify()
            comp.modify()
            comp.set_material(i, new or plain)
        report["surfaces"] = len(worn)
        report["worn_by"] = sorted({a.get_actor_label() for a, _, _ in worn})[:40]
        if HEDGES:
            plant(actors, plan, report)
        for name, mesh in rims.items():
            stand_rim(actors, name, mesh)
        report["basins"] = len(rims)
        report["saved"] = bool(level_sub.save_current_level())
    except Exception as e:  # noqa: BLE001  report, never leave the editor on a dialog
        report["errors"].append(repr(e))
    report["seconds"] = round(time.time() - t0, 1)
    out = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "CityImport")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "square_ground_report.json"), "w") as f:
        json.dump(report, f, indent=2)
    log("report: " + json.dumps(report))


main()
