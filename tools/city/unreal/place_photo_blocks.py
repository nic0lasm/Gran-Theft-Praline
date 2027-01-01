"""Set the real blocks round place Bellecour, photographed fronts and roofs, in place of the plain volumes.

Input, made by tools/city/photo_blocks/build.py and never committed (photographs):
  <GTP_PHOTO_BLOCKS_DIR>/blocks.manifest.json, <block>.glb, T_PhotoBlock_<block>.jpg, <cell>.glb, volumes.glb
  (default folder: assets/geo/processed/<zone>/gen/<focus>/photo_blocks)

Run after place_square_set.py, on the same copy of the map:
  GTP_PHOTO_BLOCKS_MAP=L_City_RueDeLaRepublique_Facades GTP_PY_SCRIPT=tools/city/unreal/place_photo_blocks.py \
  UnrealEditor GranTheftPraline.uproject -unattended -nosplash "-ExecutePythonScript=__import__('gtp_run').main()"

Steps (idempotent):
  1. import the pictures (streamed), the blocks, the backdrop cells without the buildings that are now
     photographed above their ground floor, and the plain volumes behind the photographs, into
     /Game/Environment/City/<Zone>/PhotoBlocks; check every bound
  2. two masters: M_City_PhotoBlock, and M_City_PhotoBlockLamp for the windows: nothing by day, one in
     three lit at night, each by its random number (vertex colour): warm bulbs of several tints, curtains
     more or less drawn, the bars of the window from close up (GTP_PHOTO_BLOCKS_LAMPS, their light: 0.30)
  3. open the copy; the actors SM_Backdrop_* of these cells show the new mesh (the old ones stay in the
     project, for the original map); the plain fronts of the south side (Horizon_PlaceBellecour_Front*)
     go; the blocks are placed in the outliner folder City/PhotoBlocks; save
  4. Saved/CityImport/photo_blocks_report.json

GTP_PHOTO_BLOCKS_PLACE=rue-de-brest lays another place beside the first one: its own default folder (photo_blocks_rue_de_brest),
its own assets, outliner folder and report (photo_blocks_rue_de_brest_report.json). Each place is redone or taken out
alone; two places never share a cell of the backdrop, and the script stops if they do.

GTP_PHOTO_BLOCKS_MAP is required and never the original map, which is not in Git (map_guard.py).
GTP_PHOTO_BLOCKS=0 takes the photographs out: the plain buildings are back, only without the grey volumes
that stood where place_square_set.py puts the pavilions and the kiosks. The plain fronts of the south side
come back with a fresh copy of the map. GTP_PHOTO_BLOCKS_MAX=1024 halves the pictures. GTP_PHOTO_BLOCKS_RAYS=1
puts the photographs in the ray tracing scene too: without it, reflections and bounced light see the plain
volumes a metre behind them, which costs next to nothing.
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
PLACE = "".join("_" + p for p in os.environ.get("GTP_PHOTO_BLOCKS_PLACE", "").lower().split("-") if p)    # "": the square
SRC = os.environ.get("GTP_PHOTO_BLOCKS_DIR") or \
    os.path.join(REPO, "assets", "geo", "processed", ZONE, "gen", FOCUS, "photo_blocks" + PLACE)
CAMEL = "".join(p.capitalize() for p in FOCUS.split("-"))
CITY = "/Game/Environment/City/" + "".join(p.capitalize() for p in ZONE.split("-"))
ALL = CITY + "/PhotoBlocks"
ROOT = ALL + PLACE
MAP = "/Game/Maps/L_City_" + CAMEL
FOLDER = "City/PhotoBlocks" + PLACE
BACKDROP = "City/Backdrop"
STAND_INS = "Horizon_PlaceBellecour_Front"      # place_horizon.py
ON = os.environ.get("GTP_PHOTO_BLOCKS", "1") != "0"
RAYS = os.environ.get("GTP_PHOTO_BLOCKS_RAYS", "0") == "1"
MAX_SIZE = int(os.environ.get("GTP_PHOTO_BLOCKS_MAX", "4096"))
NANITE = os.environ.get("GTP_KIT_NANITE", "1" if sys.platform == "win32" else "0") == "1"
BOUNDS_TOLERANCE_CM = 5.0
ALBEDO = 0.8                # as place_photo_fronts.py: a photograph holds the light of its day
LIT_SHARE = 0.33
WINDOW_NIGHT_SCREEN = float(os.environ.get("GTP_PHOTO_BLOCKS_LAMPS", "0.30"))
# A window lit from inside. UV.x goes up the window and UV.y across it (build.py), Number is its random number: the
# bulb, warm but not one of ten, how bright, curtains more or less drawn, a sheer in one of three; the frame of the
# window and its bars, which fade away between 40 and 80 m, thinner than a pixel.
LAMP_HLSL = r"""
float n = round(Number * 255.0);
float a = frac(n * 0.6180340), b = frac(n * 0.7548777), c = frac(n * 0.5698403), e = frac(n * 0.8191725);
float x = abs(UV.y - 0.5) * 2.0, y = saturate(UV.x);
float3 bulb = lerp(float3(1.0, 0.40, 0.11), float3(1.0, 0.60, 0.29), a);
bulb = b > 0.9 ? float3(0.55, 0.70, 1.0) * 0.55 : bulb;
float detail = saturate(2.0 - Dist / 4000.0);
float open = lerp(0.30, 1.05, c);
float drape = smoothstep(open - 0.04, open + 0.04, x);
float fold = 1.0 + 0.22 * detail * sin(UV.y * 70.0 + n);
float room = lerp(0.50, 1.15, smoothstep(0.0, 0.95, y)) * (1.0 - 0.35 * x * x);
float light = lerp(room, 0.42 * fold * (0.75 + 0.35 * y), drape);
light = e > 0.66 ? lerp(light, 0.62 * (0.8 + 0.3 * y) * fold, 0.8) : light;
float bar = max(step(abs(UV.y - 0.5), 0.035), step(abs(y - 0.70), 0.012));
bar = max(bar, max(step(0.91, x), max(step(y, 0.03), step(0.97, y))));
light *= lerp(0.80, lerp(1.0, 0.06, bar), detail);
return bulb * light * lerp(0.55, 1.35, b * 1.11 - 0.11 * step(0.9, b));
"""

eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
tools = unreal.AssetToolsHelpers.get_asset_tools()


def log(msg):
    unreal.log_warning("[PhotoBlocks] " + msg)


def import_file(path, dest):
    task = unreal.AssetImportTask()
    for k, v in dict(filename=path, destination_path=dest, automated=True, replace_existing=True, save=True).items():
        task.set_editor_property(k, v)
    tools.import_asset_tasks([task])


def fresh_asset(name, cls, factory):
    path = ROOT + "/" + name
    if eal.does_asset_exist(path):
        eal.delete_asset(path)
    return tools.create_asset(name, ROOT, cls, factory)


def import_texture(block):
    name = "T_PhotoBlock_" + block.replace("-", "_")
    import_file(os.path.join(SRC, name + ".jpg"), ROOT + "/Textures")
    tex = eal.load_asset(ROOT + "/Textures/" + name)
    if tex is None:
        raise RuntimeError("texture did not import: " + name)
    for k, v in dict(srgb=True, compression_settings=unreal.TextureCompressionSettings.TC_DEFAULT,
                     lod_group=unreal.TextureGroup.TEXTUREGROUP_WORLD, max_texture_size=MAX_SIZE, never_stream=False).items():
        tex.set_editor_property(k, v)
    eal.save_loaded_asset(tex)
    return tex


def weather_module():
    folder = os.path.join(REPO, "tools", "environment", "unreal")
    if not os.path.exists(os.path.join(folder, "gtp_weather.py")):
        return None
    if folder not in sys.path:
        sys.path.insert(0, folder)
    import gtp_weather
    return gtp_weather


class Graph:
    """A few nodes of a material, with errors that say which link failed."""

    def __init__(self, name):
        self.name, self.count = name, 0
        self.mat = fresh_asset(name, unreal.Material, unreal.MaterialFactoryNew())
        for flag in ("used_with_nanite", "used_with_instanced_static_meshes"):     # the cooked game wants them
            self.mat.set_editor_property(flag, True)

    def node(self, cls, **values):
        self.count += 1
        e = mel.create_material_expression(self.mat, cls, -1400 + 180 * (self.count % 7), 140 * (self.count // 7))
        for k, v in values.items():
            e.set_editor_property(k, v)
        return e

    def link(self, a, b, *inputs, out=""):
        # the only input of a node has no name or another one from one engine version to the next
        if not any(mel.connect_material_expressions(a, out, b, i) for i in inputs or ("", "Input", "X")):
            raise RuntimeError("%s: cannot connect %s to %s" % (self.name, a.get_name(), b.get_name()))

    def pair(self, cls, a, b, out=""):
        e = self.node(cls)
        self.link(a, e, "A", out=out)
        self.link(b, e, "B")
        return e

    def scalar(self, key, value):
        return self.node(unreal.MaterialExpressionScalarParameter, parameter_name=key, default_value=value)

    def pin(self, e, prop):
        if not mel.connect_material_property(e, "", prop):
            raise RuntimeError("%s: cannot connect %s" % (self.name, prop))

    def done(self):
        mel.recompile_material(self.mat)
        eal.save_loaded_asset(self.mat)
        return self.mat


def photo_master(texture):
    g = Graph("M_City_PhotoBlock")
    g.mat.set_editor_property("two_sided", True)       # the survey from the air has open edges
    tex = g.node(unreal.MaterialExpressionTextureSampleParameter2D, parameter_name="Atlas", texture=texture)
    g.pin(g.pair(unreal.MaterialExpressionMultiply, tex, g.scalar("Albedo", ALBEDO), out="RGB"), unreal.MaterialProperty.MP_BASE_COLOR)
    g.pin(g.scalar("Roughness", 0.86), unreal.MaterialProperty.MP_ROUGHNESS)
    g.pin(g.scalar("Specular", 0.3), unreal.MaterialProperty.MP_SPECULAR)
    weather = weather_module()
    if weather is not None:
        weather.add_weather(g.mat, ("wet", "wet_matte"))
    return g.done()


def lamp_master():
    """A quad on each window: cut out unless the hour (CityLights) is past its number and it is one of LitShare."""
    weather = weather_module()
    if weather is None:
        return None
    g = Graph("M_City_PhotoBlockLamp")
    g.mat.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
    g.mat.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    times, minus = unreal.MaterialExpressionMultiply, unreal.MaterialExpressionSubtract
    red = g.node(unreal.MaterialExpressionComponentMask, r=True, g=False, b=False, a=False)
    g.link(g.node(unreal.MaterialExpressionVertexColor), red)
    hour = g.node(unreal.MaterialExpressionCollectionParameter, collection=weather.collection(), parameter_name="CityLights")
    over = g.node(unreal.MaterialExpressionSaturate)       # the lit share grows from none to LitShare as night falls
    g.link(g.pair(times, g.pair(minus, g.pair(times, hour, g.scalar("LitShare", LIT_SHARE)), red),
                  g.node(unreal.MaterialExpressionConstant, r=1000.0)), over)
    g.pin(over, unreal.MaterialProperty.MP_OPACITY_MASK)
    pins = []
    for name in ("UV", "Number", "Dist"):
        pins.append(unreal.CustomInput())
        pins[-1].set_editor_property("input_name", name)
    window = g.node(unreal.MaterialExpressionCustom, code=LAMP_HLSL, output_type=unreal.CustomMaterialOutputType.CMOT_FLOAT3,
                    description="LitWindow", inputs=pins)
    g.link(g.node(unreal.MaterialExpressionTextureCoordinate), window, "UV")
    g.link(red, window, "Number")
    g.link(g.node(unreal.MaterialExpressionPixelDepth), window, "Dist")
    glow = g.pair(times, window, g.scalar("NightScreen", WINDOW_NIGHT_SCREEN))
    inverse = getattr(unreal, "MaterialExpressionEyeAdaptationInverse", None)
    if inverse is not None:
        glow = g.pair(times, glow, g.node(inverse))
    g.pin(glow, unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    return g.done()


def import_mesh(meta, folder, mats):
    folder = ROOT + "/" + folder + "/" + meta["name"].replace("-", "_")
    import_file(os.path.join(SRC, meta["name"] + ".glb"), folder)
    mesh = next((a for a in (eal.load_asset(p) for p in eal.list_assets(folder, recursive=True))
                 if isinstance(a, unreal.StaticMesh)), None)
    if mesh is None:
        raise RuntimeError("mesh did not import: " + meta["name"])
    box = mesh.get_bounding_box()
    got = [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z]
    if max(abs(a - b) for a, b in zip(got, meta["bounds_ue_cm"])) > BOUNDS_TOLERANCE_CM:
        raise RuntimeError("%s: bounds %s, expected %s" % (meta["name"], [round(v) for v in got], meta["bounds_ue_cm"]))
    for i, s in enumerate(mesh.get_editor_property("static_materials")):
        name = str(s.get_editor_property("material_slot_name")) + " " + str(s.get_editor_property("imported_material_slot_name"))
        role = next((r for r in mats if "Block_" + r in name), None)
        if role is None:
            raise RuntimeError("unknown material slot: " + name)
        mesh.set_material(i, mats[role])
    sub = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
    if walk_through.bare(sub, mesh):      # the importer's hull of a whole block passes over the street
        raise RuntimeError("%s keeps a simple collision" % meta["name"])
    if "Plain" in mats:                   # walls: they stop the player, the cars and the camera
        body = mesh.get_editor_property("body_setup")
        if body is not None:
            body.set_editor_property("collision_trace_flag", unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)
            mesh.set_editor_property("body_setup", body)
        for section in range(mesh.get_num_sections(0)):
            sub.enable_section_collision(mesh, True, 0, section)
    elif NANITE:
        ns = mesh.get_editor_property("nanite_settings")
        ns.set_editor_property("enabled", True)
        mesh.set_editor_property("nanite_settings", ns)
    eal.save_loaded_asset(mesh)
    return mesh


def old_cell(name, at):
    """The mesh of the generated map for a cell, and where its actor stands: the importer may have
    baked the corner of the cell into the mesh (import_city.cell_baked)."""
    folder = CITY + "/Backdrop/" + CAMEL
    mesh = next((a for a in (eal.load_asset(p) for p in eal.list_assets(folder, recursive=True))
                 if isinstance(a, unreal.StaticMesh) and a.get_name() == name), None)
    if mesh is None:
        raise RuntimeError("no mesh %s in %s" % (name, folder))
    box = mesh.get_bounding_box()
    x, y = (box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2
    baked = abs(x - at[0] - 12500) + abs(y - at[1] + 12500) < abs(x - 12500) + abs(y + 12500)
    return mesh, ([0.0, 0.0, 0.0] if baked else at)


def place(actors, label, mesh, solid, rays):
    a = actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
    a.set_actor_label(label)
    a.set_folder_path(FOLDER)
    c = a.static_mesh_component
    c.set_static_mesh(mesh)
    c.set_editor_property("mobility", unreal.ComponentMobility.STATIC)
    if solid:
        c.set_collision_profile_name("BlockAll")
    else:
        walk_through.let_through(c)
    c.set_editor_property("affect_distance_field_lighting", False)
    c.set_editor_property("visible_in_ray_tracing", rays)
    try:
        a.set_editor_property("is_spatially_loaded", False)         # seen from across the square
    except Exception:  # noqa: BLE001  plain level: no such property to set
        pass
    return a


def free_to_pass(actors):
    """(label, component, whether nobody may bump into it) of what this script placed."""
    for a in actors.get_all_level_actors():
        label = a.get_actor_label()
        if str(a.get_folder_path()) == FOLDER:
            yield label, a.static_mesh_component, label != "PhotoBlock_volumes"


def main():
    t0 = time.time()
    report = {"map": None, "source": SRC, "on": ON, "blocks": {}, "cells": {}, "removed": 0, "stand_ins": 0, "errors": []}
    try:
        target = report["map"] = map_guard.copy_only(os.environ.get("GTP_PHOTO_BLOCKS_MAP"), MAP, "GTP_PHOTO_BLOCKS_MAP")
        if not eal.does_asset_exist(target):
            raise RuntimeError("no map %s: run place_photo_fronts.py first" % target)
        with open(os.path.join(SRC, "blocks.manifest.json"), encoding="utf-8") as f:
            plan = json.load(f)
        # Everything is imported and checked before the map is opened: a failure leaves it as it was.
        old = {c["name"]: old_cell(c["name"], c["at_ue_cm"]) for c in plan["cells"]}
        stone = next(iter(old.values()))[0].get_material(0)      # the plain facade, drawn by its material
        if stone is None:
            raise RuntimeError("the backdrop has no material")
        cells = {c["stands_for"]: (import_mesh(c, "Cells", {"Plain": stone}), c["at_ue_cm"])
                 for c in (plan["cells"] if ON else plan["cleared_cells"])}
        ready = []
        if ON:
            tex = {b["name"]: import_texture(b["name"]) for b in plan["blocks"]}
            parent, lamp = photo_master(next(iter(tex.values()))), lamp_master()
            for b in plan["blocks"]:
                mic = fresh_asset("MI_PhotoBlock_" + b["name"].replace("-", "_"), unreal.MaterialInstanceConstant,
                                  unreal.MaterialInstanceConstantFactoryNew())
                mel.set_material_instance_parent(mic, parent)
                mel.set_material_instance_texture_parameter_value(mic, "Atlas", tex[b["name"]])
                mel.update_material_instance(mic)
                eal.save_loaded_asset(mic)
                ready.append((b["name"], import_mesh(b, "Blocks", {"Photo": mic, "Lamp": lamp or mic}), False, RAYS))
                report["blocks"][b["name"]] = dict(triangles=b["triangles"], windows=b["windows"], texture=b["texture"])
            ready.append(("volumes", import_mesh(plan["volumes"], "Cells", {"Plain": stone}), True, True))

        level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
        if not level_sub.load_level(target):
            raise RuntimeError("cannot open " + target)
        here = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world().get_path_name()
        if here.split(".")[0] != target:
            raise RuntimeError("the open map is %s, not %s" % (here, target))   # never write to the city map
        found = {}
        for a in actors.get_all_level_actors():
            folder, label = str(a.get_folder_path()), a.get_actor_label()
            if folder == FOLDER:
                actors.destroy_actor(a)
                report["removed"] += 1
            elif ON and label.startswith(STAND_INS):
                actors.destroy_actor(a)
                report["stand_ins"] += 1
            elif folder.startswith(BACKDROP) and label in old:
                found[label] = a
        missing = sorted(set(old) - set(found))
        if missing:
            raise RuntimeError("no actor for %s: the map is not saved" % ", ".join(missing))
        for name, a in found.items():
            shown = a.static_mesh_component.get_editor_property("static_mesh")
            shown = shown.get_path_name() if shown else ""
            if shown.startswith(ALL) and not shown.startswith(ROOT + "/"):
                raise RuntimeError("%s already belongs to another place, %s: the map is not saved" % (name, shown))
        for name, a in found.items():
            mesh, at = cells.get(name) or old[name]
            comp = a.static_mesh_component
            a.modify()
            comp.modify()
            comp.set_static_mesh(mesh)
            a.set_actor_location(unreal.Vector(*at), False, True)
            comp.set_collision_profile_name("BlockAll")
            comp.set_collision_enabled(unreal.CollisionEnabled.QUERY_AND_PHYSICS)
            report["cells"][name] = mesh.get_name()
            stone = comp.get_material(0) or stone            # what the map shows, if it is not the mesh's own
        for name, mesh, solid, rays in ready:
            a = place(actors, "PhotoBlock_" + name, mesh, solid, rays)
            if name == "volumes":
                a.static_mesh_component.set_material(0, stone)
        report["placed"] = len(ready)
        report["texture_mb"] = plan["texture_mb"] if ON else 0
        report["saved"] = bool(level_sub.save_current_level())
        if not level_sub.load_level(target):                 # what the file says, not what was just set
            raise RuntimeError("cannot open again " + target)
        report.update(walk_through.audit(free_to_pass(actors), unreal.CollisionEnabled.NO_COLLISION,
                                         unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem),
                                         unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE))
        if report["solid"] or report["hulls"]:
            raise RuntimeError("an invisible wall is left: see solid and hulls")
    except Exception as e:  # noqa: BLE001  report, never leave the editor on a dialog
        report["errors"].append(repr(e))
    report["seconds"] = round(time.time() - t0, 1)
    out = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "CityImport")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "photo_blocks%s_report.json" % PLACE), "w") as f:
        json.dump(report, f, indent=2)
    log("report: " + json.dumps(report))


main()
