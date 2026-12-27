"""Hang the photographed street fronts in front of the plain walls of the city map.

Input, made by tools/city/photo_fronts/build.py and never committed (photographs):
  <GTP_PHOTO_FRONTS_DIR>/<block>.glb, T_PhotoFronts_<block>.png, <block>.manifest.json
  (default folder: assets/geo/processed/<zone>/gen/<focus>/photo_fronts)

Run like the other city scripts, after apply_city_materials.py:
  GTP_PY_SCRIPT=tools/city/unreal/place_photo_fronts.py \
  UnrealEditor GranTheftPraline.uproject -unattended -nosplash "-ExecutePythonScript=__import__('gtp_run').main()"

Steps (idempotent; the only actors touched are those of the outliner folder City/PhotoFronts):
  1. import each colour atlas (power of two, BC1, streamed) and each mesh into
     /Game/Environment/City/<Zone>/PhotoFronts/<Block>, check the bounds against the manifest
  2. two masters, M_City_PhotoWall and M_City_PhotoGlass, and three instances per block:
     Wall, Window (one lit window in three at night, by the random number in the vertex colour)
     and Shop (lit by day and by night)
  3. Nanite on Windows with the full mesh kept as ray tracing fallback; the walls stop the player
     and the camera, the awnings and balconies (slot Awning, drawn like the wall) stop neither
  4. one static actor per block at the world origin (the vertices are in the map's frame), save
  5. Saved/CityImport/photo_fronts_report.json

GTP_PHOTO_FRONTS=0 takes the panels out of the map: nothing else has changed, so the map is then
as it was. GTP_PHOTO_FRONTS_BLOCKS=ilot-133,ilot-120 limits the run to some blocks,
GTP_PHOTO_FRONTS_MAX=2048 halves the textures (a quarter of the memory).
GTP_PHOTO_FRONTS_GLASS=0.6 gives the shop windows back the strong reflections they had (0.2 now).
GTP_PHOTO_FRONTS_NO_RAYS=rue-archers,coin-archers (or all) leaves those blocks out of the ray
tracing scene: reflections and bounced light then see the wall of the map behind them. The shop names
(enseignes-*) are always left out: their one mesh is a flat box over the whole quarter, that every
ray along the street would enter for 82 triangles. GTP_PHOTO_FRONTS_NO_SHADOW, same list: no shadow
from those blocks, the wall behind them still casts its own. To try both without making the map again,
the game has -CityNoRays=photofronts, -CityNoShadow=photofronts and -CityCull=photofronts=0,photonames=0
(UGTPCityRenderTuning).
GTP_PHOTO_FRONTS_MAP=L_City_RueDeLaRepublique_Facades is required: the result goes to that other map,
made again from the city map at each run. The city map itself is not in Git: the script refuses to run
without that name, or with the city map's own.
That other map is for trials only: the game finds its traffic lanes, walkways, parking, minimap
and night lights by the name of the map, so they need copies under the new name.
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
SRC = os.environ.get("GTP_PHOTO_FRONTS_DIR") or \
    os.path.join(REPO, "assets", "geo", "processed", ZONE, "gen", FOCUS, "photo_fronts")
CAMEL = "".join(p.capitalize() for p in FOCUS.split("-"))
ROOT = "/Game/Environment/City/" + "".join(p.capitalize() for p in ZONE.split("-")) + "/PhotoFronts"
MAP = "/Game/Maps/L_City_" + CAMEL
FOLDER = "City/PhotoFronts"
ON = os.environ.get("GTP_PHOTO_FRONTS", "1") != "0"
ONLY = {b for b in os.environ.get("GTP_PHOTO_FRONTS_BLOCKS", "").replace(",", " ").split() if b}
NO_RAYS = {b for b in os.environ.get("GTP_PHOTO_FRONTS_NO_RAYS", "").replace(",", " ").split() if b}
NO_SHADOW = {b for b in os.environ.get("GTP_PHOTO_FRONTS_NO_SHADOW", "").replace(",", " ").split() if b}
MAX_SIZE = int(os.environ.get("GTP_PHOTO_FRONTS_MAX", "4096"))
NANITE = os.environ.get("GTP_KIT_NANITE", "1" if sys.platform == "win32" else "0") == "1"
BOUNDS_TOLERANCE_CM = 5.0

# A photograph holds the light of its day: its white wall is brighter than the stone's albedo.
ALBEDO = 0.8
SHOP_DAY_GLOW = 1500.0      # nits for a white pixel, under the locked daylight exposure (EV100 14)
SHOP_NIGHT_SCREEN = 0.35    # value on screen at night, as in apply_city_materials.lit_by_hour
WINDOW_NIGHT_SCREEN = 0.30
# The photograph of a shop window already holds the street it mirrored. At 0.6 the engine laid its own over it: a pale
# veil by day, and a blurred stain where the hero stands.
GLASS_SPECULAR = float(os.environ.get("GTP_PHOTO_FRONTS_GLASS", "0.2"))
LIT_SHARE = 0.33

eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
tools = unreal.AssetToolsHelpers.get_asset_tools()


def log(msg):
    unreal.log_warning("[PhotoFronts] " + msg)


def import_file(path, dest):
    task = unreal.AssetImportTask()
    for k, v in dict(filename=path, destination_path=dest, automated=True, replace_existing=True, save=True).items():
        task.set_editor_property(k, v)
    tools.import_asset_tasks([task])


def fresh_asset(name, folder, cls, factory):
    path = folder + "/" + name
    if eal.does_asset_exist(path):
        eal.delete_asset(path)
    return tools.create_asset(name, folder, cls, factory)


def weather_module():
    folder = os.path.join(REPO, "tools", "environment", "unreal")
    if not os.path.exists(os.path.join(folder, "gtp_weather.py")):
        return None
    if folder not in sys.path:
        sys.path.insert(0, folder)
    import gtp_weather
    return gtp_weather


def master(name, glass, texture):
    """Colour from the atlas; glass adds the light of the room, by day (DayGlow) and by night
    (NightScreen, a value on screen whatever the exposure)."""
    mat = fresh_asset(name, ROOT, unreal.Material, unreal.MaterialFactoryNew())
    # the cooked game draws a material without these flags as the default grey one
    for flag in ("used_with_nanite", "used_with_instanced_static_meshes"):
        mat.set_editor_property(flag, True)
    count = [0]

    def node(cls, **props):
        count[0] += 1
        e = mel.create_material_expression(mat, cls, -1400 + 180 * (count[0] % 7), 140 * (count[0] // 7))
        for k, v in props.items():
            e.set_editor_property(k, v)
        return e

    def link(a, out, b, inp):
        if not mel.connect_material_expressions(a, out, b, inp):
            raise RuntimeError("%s: cannot connect %s to %s.%s" % (name, a.get_name(), b.get_name(), inp))

    def link_single(a, b):
        # the only input of a node has no name or another one from one engine version to the next
        if not any(mel.connect_material_expressions(a, "", b, i) for i in ("", "Input", "X")):
            raise RuntimeError("%s: cannot connect %s to %s" % (name, a.get_name(), b.get_name()))

    def mul(a, b, a_out="", b_out=""):
        e = node(unreal.MaterialExpressionMultiply)
        link(a, a_out, e, "A")
        link(b, b_out, e, "B")
        return e

    def scalar(key, value):
        return node(unreal.MaterialExpressionScalarParameter, parameter_name=key, default_value=value)

    def lerp(a, b, alpha):
        e = node(unreal.MaterialExpressionLinearInterpolate)
        link(a, "", e, "A")
        link(b, "", e, "B")
        link(alpha, "", e, "Alpha")
        return e

    def pin(e, prop):
        if not mel.connect_material_property(e, "", prop):
            raise RuntimeError("%s: cannot connect %s" % (name, prop))

    tex = node(unreal.MaterialExpressionTextureSampleParameter2D, parameter_name="Atlas", texture=texture)
    pin(mul(tex, scalar("Albedo", ALBEDO), "RGB"), unreal.MaterialProperty.MP_BASE_COLOR)
    pin(scalar("Roughness", 0.08 if glass else 0.86), unreal.MaterialProperty.MP_ROUGHNESS)
    pin(scalar("Specular", GLASS_SPECULAR if glass else 0.35), unreal.MaterialProperty.MP_SPECULAR)
    weather = weather_module()
    if glass:
        tint = node(unreal.MaterialExpressionVectorParameter, parameter_name="LampTint",
                    default_value=unreal.LinearColor(1.0, 1.0, 1.0, 1.0))
        light = mul(tex, tint, "RGB")
        # an opening is lit when its random number (vertex colour R) is under LitShare
        red = node(unreal.MaterialExpressionComponentMask, r=True, g=False, b=False, a=False)
        link_single(node(unreal.MaterialExpressionVertexColor), red)
        under = node(unreal.MaterialExpressionSubtract)
        link(scalar("LitShare", LIT_SHARE), "", under, "A")
        link(red, "", under, "B")
        lit = node(unreal.MaterialExpressionSaturate)
        link_single(mul(under, node(unreal.MaterialExpressionConstant, r=1000.0)), lit)
        day = mul(light, scalar("DayGlow", 0.0))
        glow = day
        if weather is not None:
            night = mul(mul(light, scalar("NightScreen", WINDOW_NIGHT_SCREEN)), lit)
            inverse = getattr(unreal, "MaterialExpressionEyeAdaptationInverse", None)
            if inverse is not None:
                night = mul(night, node(inverse))
            hour = node(unreal.MaterialExpressionCollectionParameter, collection=weather.collection(),
                        parameter_name="CityLights")
            glow = lerp(day, night, hour)
        pin(glow, unreal.MaterialProperty.MP_EMISSIVE_COLOR)
    if weather is not None:
        weather.add_weather(mat, ("wet",) if glass else ("wet", "wet_matte"))
    mel.recompile_material(mat)
    eal.save_loaded_asset(mat)
    return mat


def instance(parent, name, folder, texture, scalars=None, tint=None):
    mic = fresh_asset(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    mel.set_material_instance_parent(mic, parent)
    mel.set_material_instance_texture_parameter_value(mic, "Atlas", texture)
    for k, v in (scalars or {}).items():
        mel.set_material_instance_scalar_parameter_value(mic, k, v)
    if tint:
        mel.set_material_instance_vector_parameter_value(mic, "LampTint", unreal.LinearColor(*tint, 1.0))
    mel.update_material_instance(mic)
    eal.save_loaded_asset(mic)
    return mic


def in_rays(block):
    return not (block.startswith("enseignes") or block in NO_RAYS or "all" in NO_RAYS)


def in_shadow(block):
    return not (block in NO_SHADOW or "all" in NO_SHADOW)


def import_texture(block, folder):
    name = "T_PhotoFronts_" + block.replace("-", "_")
    import_file(os.path.join(SRC, name + ".png"), folder)
    tex = eal.load_asset(folder + "/" + name)
    if tex is None:
        raise RuntimeError("texture did not import: " + name)
    for k, v in dict(srgb=True, compression_settings=unreal.TextureCompressionSettings.TC_DEFAULT,
                     lod_group=unreal.TextureGroup.TEXTUREGROUP_WORLD, max_texture_size=MAX_SIZE,
                     never_stream=False).items():
        tex.set_editor_property(k, v)
    eal.save_loaded_asset(tex)
    return tex


def import_mesh(block, meta, folder):
    import_file(os.path.join(SRC, block + ".glb"), folder)
    mesh = next((a for a in (eal.load_asset(p) for p in eal.list_assets(folder, recursive=True))
                 if isinstance(a, unreal.StaticMesh)), None)
    if mesh is None:
        raise RuntimeError("mesh did not import: " + block)
    box = mesh.get_bounding_box()
    got = [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z]
    off = max(abs(a - b) for a, b in zip(got, meta["bounds_ue_cm"]))
    if off > BOUNDS_TOLERANCE_CM:
        raise RuntimeError("%s: bounds %s, expected %s" % (block, [round(v) for v in got], meta["bounds_ue_cm"]))
    return mesh


def set_up_mesh(mesh, mics):
    slots = []
    for i, s in enumerate(mesh.get_editor_property("static_materials")):
        name = str(s.get_editor_property("material_slot_name")) + " " + \
            str(s.get_editor_property("imported_material_slot_name"))
        role = next((r for r in mics if r in name), None)
        if role is None:
            raise RuntimeError("unknown material slot: " + name)
        mesh.set_material(i, mics[role])
        slots.append(role)
    sub = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
    if walk_through.bare(sub, mesh):            # the importer's hull of a front with a corner passes over the street
        raise RuntimeError("%s keeps a simple collision" % mesh.get_name())
    body = mesh.get_editor_property("body_setup")
    if body is not None:
        body.set_editor_property("collision_trace_flag", unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)
        mesh.set_editor_property("body_setup", body)
    for section in range(mesh.get_num_sections(0)):
        # an awning over the pavement would push the camera into the wall: nothing collides with it
        sub.enable_section_collision(mesh, slots[sub.get_lod_material_slot(mesh, 0, section)] != "Awning", 0, section)
    if NANITE:
        ns = mesh.get_editor_property("nanite_settings")
        ns.set_editor_property("enabled", True)
        # Ray tracing and collision use the fallback: keep every reveal in it (a few thousand triangles).
        for k, v in (("fallback_target", getattr(getattr(unreal, "NaniteFallbackTarget", None), "PERCENT_TRIANGLES", None)),
                     ("fallback_percent_triangles", 1.0)):
            if v is not None:
                try:
                    ns.set_editor_property(k, v)
                except Exception as e:  # noqa: BLE001  renamed setting: the default fallback still draws
                    log("nanite %s: %r" % (k, e))
        mesh.set_editor_property("nanite_settings", ns)
    eal.save_loaded_asset(mesh)
    return slots


def open_target(level_sub, target):
    """Open the city map, or a fresh copy of it when the result goes to another map. The copy is
    made by load + save_map: duplicate_asset on a map crashes UE 5.8 (see import_city.py)."""
    if not level_sub.load_level(MAP):
        raise RuntimeError("cannot open " + MAP)
    if eal.does_asset_exist(target) and not eal.delete_asset(target):
        raise RuntimeError("cannot replace " + target)
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    if not unreal.EditorLoadingAndSavingUtils.save_map(world, target) or not level_sub.load_level(target):
        raise RuntimeError("cannot copy the map to " + target)
    here = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world().get_path_name()
    if here.split(".")[0] != target:
        raise RuntimeError("the open map is %s, not %s" % (here, target))   # never write to the city map


def main():
    t0 = time.time()
    report = {"map": None, "from": MAP, "source": SRC, "on": ON, "blocks": {}, "removed": 0, "errors": []}
    try:
        target = report["map"] = map_guard.copy_only(os.environ.get("GTP_PHOTO_FRONTS_MAP"), MAP, "GTP_PHOTO_FRONTS_MAP")
        metas = {}
        if ON:
            for f in sorted(os.listdir(SRC)) if os.path.isdir(SRC) else []:
                if f.endswith(".manifest.json") and (not ONLY or f.split(".")[0] in ONLY):
                    with open(os.path.join(SRC, f), encoding="utf-8") as h:
                        meta = json.load(h)
                    metas[meta["block"]] = meta
            if not metas:
                raise RuntimeError("no block in " + SRC)
        # Everything is imported and checked before the map is opened: a failure leaves it as it was.
        ready, masters = [], None
        for block, meta in metas.items():
            folder = ROOT + "/" + "".join(p.capitalize() for p in block.split("-"))
            tex = import_texture(block, folder)
            mesh = import_mesh(block, meta, folder)
            if masters is None:
                masters = master("M_City_PhotoWall", False, tex), master("M_City_PhotoGlass", True, tex)
            wall, glass = masters
            tail = block.replace("-", "_")
            plain = instance(wall, "MI_PhotoWall_" + tail, folder, tex)
            mics = {
                "Wall": plain, "Awning": plain,
                "Window": instance(glass, "MI_PhotoWindow_" + tail, folder, tex, tint=(1.0, 0.72, 0.42)),
                "Shop": instance(glass, "MI_PhotoShop_" + tail, folder, tex, tint=(1.0, 0.92, 0.8),
                                 scalars=dict(LitShare=1.1, DayGlow=SHOP_DAY_GLOW, NightScreen=SHOP_NIGHT_SCREEN)),
            }
            slots = set_up_mesh(mesh, mics)
            ready.append((block, mesh))
            report["blocks"][block] = dict(slots=slots, triangles=meta["triangles"], nanite=NANITE,
                                           rays=in_rays(block), shadow=in_shadow(block),
                                           texture=[tex.blueprint_get_size_x(), tex.blueprint_get_size_y()])
        level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
        open_target(level_sub, target)
        names = {"PhotoFronts_" + b for b in metas}
        for a in actor_sub.get_all_level_actors():
            if str(a.get_folder_path()) == FOLDER and (not ON or not ONLY or a.get_actor_label() in names):
                actor_sub.destroy_actor(a)
                report["removed"] += 1
        for block, mesh in ready:
            a = actor_sub.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
            a.set_actor_label("PhotoFronts_" + block)
            a.set_folder_path(FOLDER)
            c = a.static_mesh_component
            c.set_static_mesh(mesh)
            c.set_editor_property("mobility", unreal.ComponentMobility.STATIC)
            # WorldStatic like any wall: the guard that takes the hero out of a wall looks for nothing else
            # (GTPShutIn.cpp). The cars find the road by themselves.
            c.set_collision_profile_name("BlockAll")
            c.set_editor_property("affect_distance_field_lighting", False)   # hardware ray tracing sees the mesh itself
            c.set_editor_property("visible_in_ray_tracing", in_rays(block))
            c.set_editor_property("cast_shadow", in_shadow(block))
        report["placed"] = len(ready)
        report["saved"] = bool(level_sub.save_current_level())
    except Exception as e:  # noqa: BLE001  report, never leave the editor on a dialog
        report["errors"].append(repr(e))
    report["seconds"] = round(time.time() - t0, 1)
    out = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "CityImport")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "photo_fronts_report.json"), "w") as f:
        json.dump(report, f, indent=2)
    log("report: " + json.dumps(report))


main()
