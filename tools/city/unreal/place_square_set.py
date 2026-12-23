"""Set place Bellecour with its real monuments and buildings: Louis XIV on his marble pedestal, the
Saint-Exupery column, the two pavilions of 1852, the kiosks, the playground, the metro entrances
and the big wheel; the lamps, benches, bins and trees the map did not have yet.

Input, made by tools/city/square_set/build.py and never committed (positions from OpenStreetMap):
  <GTP_SQUARE_DIR>/square.manifest.json, <group>.glb, T_Square_*.png
  (default folder: assets/geo/processed/<zone>/gen/<focus>/square_set)

Run after place_photo_fronts.py, on the same copy of the map:
  GTP_SQUARE_MAP=L_City_RueDeLaRepublique_Facades GTP_PY_SCRIPT=tools/city/unreal/place_square_set.py \
  UnrealEditor GranTheftPraline.uproject -unattended -nosplash "-ExecutePythonScript=__import__('gtp_run').main()"

Steps (idempotent):
  1. import the pictures and the meshes into /Game/Environment/City/<Zone>/Square, check the bounds
  2. one master, M_City_Square (colour, and roughness, metal, night glow in a second picture), one
     instance a picture; Nanite on Windows
  3. open the copy, delete the outliner folder City/Square, the statue made of cubes and the two
     rows of trees that stood in for the square (place_horizon.py), and the few lamps and benches
     that would now stand inside a kiosk
  4. place everything, a hidden post for the trunk of each new tree, save
  5. the new lamps in Content/Environment/Data/NightLights.csv (rows of kind "square"; the file as
     it was is kept once as NightLights.before-square.csv)
  6. Saved/CityImport/square_set_report.json

GTP_SQUARE_MAP is required and never the original map, which is not in Git (map_guard.py).
GTP_SQUARE_WHEEL=0 leaves the big wheel out (it stands there from the end of November to March),
GTP_SQUARE_TREES=0 the added trees, GTP_SQUARE_RAYS=0 keeps the set out of the ray tracing scene.
"""

import csv
import json
import os
import sys
import time

import unreal

REPO = os.path.abspath(os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), ".."))
sys.path.insert(0, os.path.join(REPO, "tools", "city"))
import map_guard  # noqa: E402
import route_trees  # noqa: E402
import walk_through  # noqa: E402

ZONE = os.environ.get("GTP_CITY_ZONE", "presqu-ile")
FOCUS = os.environ.get("GTP_CITY_FOCUS", "rue-de-la-republique")
SRC = os.environ.get("GTP_SQUARE_DIR") or \
    os.path.join(REPO, "assets", "geo", "processed", ZONE, "gen", FOCUS, "square_set")
MAP = "/Game/Maps/L_City_" + "".join(p.capitalize() for p in FOCUS.split("-"))
ROOT = "/Game/Environment/City/" + "".join(p.capitalize() for p in ZONE.split("-")) + "/Square"
FOLDER = "City/Square"
STAND_INS = ("Horizon_PlaceBellecour_Statue", "Horizon_PlaceBellecour_Trees")   # place_horizon.py
OLD_FOLDERS = ("City/Props", "City/Route")
LIGHTS = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir()),
                      "Environment", "Data", "NightLights.csv")
CARVED = ("louis-xiv", "saint-exupery")       # their names are cut in the stone: no light behind them at night
LAMP = dict(id="W1-04", head_cm=410.0, lumens=3000.0, kelvin=3000.0, radius_cm=2000.0)    # build_night_lights.py
WHEEL = os.environ.get("GTP_SQUARE_WHEEL", "1") != "0"
TREES = os.environ.get("GTP_SQUARE_TREES", "1") != "0"
RAYS = os.environ.get("GTP_SQUARE_RAYS", "1") != "0"
NANITE = os.environ.get("GTP_KIT_NANITE", "1" if sys.platform == "win32" else "0") == "1"
WHEEL_PARTS = ("grande-roue", "wheel-rotor", "wheel-cabin")
NO_RAYS = WHEEL_PARTS         # thin bars over 50 m: a box every ray across the square would enter
BOUNDS_TOLERANCE_CM = 5.0
SAME_CM = 30.0
GLOW_NIGHT_SCREEN = 0.45      # value on screen of what is lit at night, as in place_photo_fronts.py
CULL_CM = {"W1-01": 9000.0, "W1-07": 6000.0, "W1-12": 6000.0, "bench-stone": 9000.0, "block-stone": 9000.0}
CUBE = "/Engine/BasicShapes/Cube.Cube"

eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
tools = unreal.AssetToolsHelpers.get_asset_tools()


def log(msg):
    unreal.log_warning("[SquareSet] " + msg)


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


def import_texture(name, meta):
    import_file(os.path.join(SRC, "T_Square_%s.png" % name), ROOT)
    tex = eal.load_asset(ROOT + "/T_Square_" + name)
    if tex is None:
        raise RuntimeError("texture did not import: " + name)
    props = dict(srgb=meta["srgb"], lod_group=unreal.TextureGroup.TEXTUREGROUP_WORLD,
                 compression_settings=unreal.TextureCompressionSettings.TC_DEFAULT)
    if name.startswith("Palette"):   # flat cells of a few texels: neither blocks nor smaller levels may mix them
        plain = unreal.TextureCompressionSettings
        props.update(compression_settings=getattr(plain, "TC_VECTOR_DISPLACEMENTMAP", None) or plain.TC_EDITOR_ICON,
                     mip_gen_settings=unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS, never_stream=True)
    for k, v in props.items():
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


def master(colour, props):
    """Colour from one picture; roughness, metal and night glow from another (R, G, B), or from
    numbers where the picture has none (UseProps 0)."""
    name = "M_City_Square"
    mat = fresh_asset(name, unreal.Material, unreal.MaterialFactoryNew())
    for flag in ("used_with_nanite", "used_with_instanced_static_meshes"):   # the cooked game wants them
        mat.set_editor_property(flag, True)
    count = [0]

    def node(cls, **values):
        count[0] += 1
        e = mel.create_material_expression(mat, cls, -1400 + 180 * (count[0] % 7), 140 * (count[0] // 7))
        for k, v in values.items():
            e.set_editor_property(k, v)
        return e

    def link(a, out, b, inp):
        if not mel.connect_material_expressions(a, out, b, inp):
            raise RuntimeError("%s: cannot connect %s to %s.%s" % (name, a.get_name(), b.get_name(), inp))

    def mul(a, b, a_out="", b_out=""):
        e = node(unreal.MaterialExpressionMultiply)
        link(a, a_out, e, "A")
        link(b, b_out, e, "B")
        return e

    def scalar(key, value):
        return node(unreal.MaterialExpressionScalarParameter, parameter_name=key, default_value=value)

    def lerp(a, b, alpha, b_out=""):
        e = node(unreal.MaterialExpressionLinearInterpolate)
        link(a, "", e, "A")
        link(b, b_out, e, "B")
        link(alpha, "", e, "Alpha")
        return e

    def pin(e, prop):
        if not mel.connect_material_property(e, "", prop):
            raise RuntimeError("%s: cannot connect %s" % (name, prop))

    tex = node(unreal.MaterialExpressionTextureSampleParameter2D, parameter_name="Colour", texture=colour,
               sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
    sheet = node(unreal.MaterialExpressionTextureSampleParameter2D, parameter_name="Props", texture=props,
                 sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
    use = scalar("UseProps", 1.0)
    pin(mul(tex, scalar("Tint", 1.0), "RGB"), unreal.MaterialProperty.MP_BASE_COLOR)
    pin(lerp(scalar("Roughness", 0.7), sheet, use, "R"), unreal.MaterialProperty.MP_ROUGHNESS)
    pin(lerp(scalar("Metallic", 0.0), sheet, use, "G"), unreal.MaterialProperty.MP_METALLIC)
    pin(scalar("Specular", 0.4), unreal.MaterialProperty.MP_SPECULAR)
    weather = weather_module()
    if weather is not None:
        glow = mul(mul(tex, scalar("NightScreen", GLOW_NIGHT_SCREEN), "RGB"), lerp(scalar("Glow", 0.0), sheet, use, "B"))
        inverse = getattr(unreal, "MaterialExpressionEyeAdaptationInverse", None)
        if inverse is not None:
            glow = mul(glow, node(inverse))
        hour = node(unreal.MaterialExpressionCollectionParameter, collection=weather.collection(), parameter_name="CityLights")
        pin(mul(glow, hour), unreal.MaterialProperty.MP_EMISSIVE_COLOR)
        weather.add_weather(mat, ("wet", "wet_matte"))
    mel.recompile_material(mat)
    eal.save_loaded_asset(mat)
    return mat


def instance(parent, slot, colour, scalars):
    mic = fresh_asset("MI_Square_" + slot, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    mel.set_material_instance_parent(mic, parent)
    mel.set_material_instance_texture_parameter_value(mic, "Colour", colour)
    for k, v in scalars.items():
        mel.set_material_instance_scalar_parameter_value(mic, k, v)
    mel.update_material_instance(mic)
    eal.save_loaded_asset(mic)
    return mic


def import_mesh(meta, mics):
    folder = ROOT + "/" + "".join(p.capitalize() for p in meta["name"].split("-"))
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
        role = next((r for r in sorted(mics, key=len, reverse=True) if "Square_" + r in name), None)
        if role is None:
            raise RuntimeError("unknown material slot: " + name)
        mesh.set_material(i, mics[role])
    if walk_through.bare(unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem), mesh):    # the importer's hull
        raise RuntimeError("%s keeps a simple collision" % meta["name"])
    body = mesh.get_editor_property("body_setup")
    if body is not None:
        body.set_editor_property("collision_trace_flag", unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)
        mesh.set_editor_property("body_setup", body)
    if NANITE:
        ns = mesh.get_editor_property("nanite_settings")
        ns.set_editor_property("enabled", True)
        # the statue's fallback, for rays and collision, a quarter of its triangles; the others whole
        share = 0.25 if meta["triangles"] > 15000 else 1.0
        for k, v in (("fallback_target", getattr(getattr(unreal, "NaniteFallbackTarget", None), "PERCENT_TRIANGLES", None)),
                     ("fallback_percent_triangles", share)):
            if v is not None:
                try:
                    ns.set_editor_property(k, v)
                except Exception as e:  # noqa: BLE001  renamed setting: the default fallback still draws
                    log("nanite %s: %r" % (k, e))
        mesh.set_editor_property("nanite_settings", ns)
    eal.save_loaded_asset(mesh)
    return mesh


def dress(comp, solid, rays):
    comp.set_editor_property("mobility", unreal.ComponentMobility.STATIC)
    if solid:
        comp.set_collision_profile_name("BlockAll")
    else:
        walk_through.let_through(comp)
    comp.set_editor_property("affect_distance_field_lighting", False)   # hardware ray tracing sees the mesh itself
    comp.set_editor_property("visible_in_ray_tracing", bool(rays and RAYS))


def always_there(actor):
    try:
        actor.set_editor_property("is_spatially_loaded", False)    # seen from across the square
    except Exception:  # noqa: BLE001  plain level: no such property to set
        pass


def single(actors, label, mesh, at, solid, rays):
    a = actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(*at[:3]), unreal.Rotator(roll=0.0, pitch=0.0, yaw=at[3]))
    a.set_actor_label(label)
    a.set_folder_path(FOLDER)
    a.static_mesh_component.set_static_mesh(mesh)
    dress(a.static_mesh_component, solid, rays)
    always_there(a)
    return a


def many(actors, label, mesh, places, solid, rays, cull=None):
    """One actor, its instances at [(x, y, z, yaw, (sx, sy, sz))]."""
    a = actors.spawn_actor_from_class(unreal.StaticMeshActor, unreal.Vector(0, 0, 0), unreal.Rotator(0, 0, 0))
    a.set_actor_label(label)
    a.set_folder_path(FOLDER)
    always_there(a)
    sds = unreal.get_engine_subsystem(unreal.SubobjectDataSubsystem)
    sdl = unreal.SubobjectDataBlueprintFunctionLibrary
    root = sds.k2_gather_subobject_data_for_instance(a)[0]
    handle, _ = sds.add_new_subobject(unreal.AddNewSubobjectParams(
        parent_handle=root, new_class=unreal.HierarchicalInstancedStaticMeshComponent))
    comp = sdl.get_object(sdl.get_data(handle))
    comp.set_static_mesh(mesh)
    dress(comp, solid, rays)
    if cull:
        comp.set_editor_property("instance_start_cull_distance", int(0.8 * cull))
        comp.set_editor_property("instance_end_cull_distance", int(cull))
    for x, y, z, yaw, k in places:
        comp.add_instance(unreal.Transform(unreal.Vector(x, y, z), unreal.Rotator(roll=0.0, pitch=0.0, yaw=yaw), unreal.Vector(*k)), True)
    return comp


def clear_the_way(actors, spots, report):
    """Take out the instances of the map's furniture that stand where a new object goes."""
    left = [(s["x"], s["y"]) for s in spots]
    for a in actors.get_all_level_actors() if left else []:
        if not str(a.get_folder_path()).startswith(OLD_FOLDERS):
            continue
        for comp in a.get_components_by_class(unreal.InstancedStaticMeshComponent):
            gone = []
            for i in range(comp.get_instance_count()):
                t = comp.get_instance_transform(i, True).translation
                if any(abs(t.x - x) < SAME_CM and abs(t.y - y) < SAME_CM for x, y in left):
                    gone.append(i)
            if gone:
                a.modify()
                comp.modify()
            for i in reversed(gone):
                comp.remove_instance(i)
            report["cleared"] += len(gone)


def write_lights(lamps, data_name, report):
    """The new lamps join the night lights the game reads; their rows are replaced at each run."""
    if not os.path.exists(LIGHTS):
        report["lights"] = "no " + os.path.basename(LIGHTS)
        return
    with open(LIGHTS, newline="", encoding="utf-8") as f:
        text = f.read()
    kept = LIGHTS.replace(".csv", ".before-square.csv")
    if not os.path.exists(kept):
        with open(kept, "w", newline="", encoding="utf-8") as f:
            f.write(text)
    rows = list(csv.DictReader(text.splitlines()))
    fields = list(rows[0].keys())
    rows = [r for r in rows if r["kind"] != "square"]
    for x, y, z, yaw, _ in lamps:
        rows.append(dict(kind="square", x=x, y=y, z=round(z + LAMP["head_cm"], 1), yaw=yaw, pitch=0, width_cm=0, height_cm=0,
                         lumens=LAMP["lumens"], kelvin=LAMP["kelvin"], radius_cm=LAMP["radius_cm"], shadow=1, map=data_name))
    with open(LIGHTS, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)
    report["lights"] = len(lamps)


def main():
    t0 = time.time()
    report = {"map": None, "source": SRC, "meshes": {}, "instances": {}, "removed": 0, "stand_ins": 0, "cleared": 0,
              "missing_assets": [], "errors": []}
    try:
        target = report["map"] = map_guard.copy_only(os.environ.get("GTP_SQUARE_MAP"), MAP, "GTP_SQUARE_MAP")
        if not eal.does_asset_exist(target):
            raise RuntimeError("no map %s: run place_photo_fronts.py first" % target)
        with open(os.path.join(SRC, "square.manifest.json"), encoding="utf-8") as f:
            plan = json.load(f)
        # Everything is imported and checked before the map is opened: a failure leaves it as it was.
        tex = {k: import_texture(k, m) for k, m in plan["textures"].items()}
        parent = master(tex["Palette"], tex["PaletteProps"])
        mics = {"Palette": instance(parent, "Palette", tex["Palette"], {}),
                "Signs": instance(parent, "Signs", tex["Signs"], dict(UseProps=0.0, Roughness=0.6, Glow=0.5))}
        cut = dict(mics, Signs=instance(parent, "Plaques", tex["Signs"], dict(UseProps=0.0, Roughness=0.6, Glow=0.0)))
        for k, m in plan["textures"].items():
            if k.startswith("Stone"):
                mics[k] = instance(parent, k, tex[k], dict(UseProps=0.0, Roughness=m["rough"]))
        wanted = [m for m in plan["meshes"] if (WHEEL or m["name"] not in WHEEL_PARTS) and m["at_ue_cm"]]
        meshes = {m["name"]: import_mesh(m, cut if m["name"] in CARVED else mics) for m in wanted}

        level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
        if not level_sub.load_level(target):
            raise RuntimeError("cannot open " + target)
        here = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world().get_path_name()
        if here.split(".")[0] != target:
            raise RuntimeError("the open map is %s, not %s" % (here, target))   # never write to the city map
        for a in actors.get_all_level_actors():
            if str(a.get_folder_path()) == FOLDER:
                actors.destroy_actor(a)
                report["removed"] += 1
            elif a.get_actor_label().startswith(STAND_INS):
                actors.destroy_actor(a)
                report["stand_ins"] += 1
        clear_the_way(actors, plan["remove"], report)
        for m in wanted:
            rays = m["name"] not in NO_RAYS
            if len(m["at_ue_cm"]) == 1:
                single(actors, "Square_" + m["name"], meshes[m["name"]], m["at_ue_cm"][0], m["solid"], rays)
            else:
                many(actors, "Square_" + m["name"], meshes[m["name"]],
                     [(p[0], p[1], p[2], p[3], (1.0, 1.0, 1.0)) for p in m["at_ue_cm"]], m["solid"], rays, CULL_CM.get(m["name"]))
            report["meshes"][m["name"]] = dict(triangles=m["triangles"], placed=len(m["at_ue_cm"]))
        for i in plan["instances"]:
            path = next((p for p in i["asset_path"].split("|") if p and eal.does_asset_exist(p)), None)
            if path is None or not i["at"] or (i["id"] == "trees" and not TREES):
                if path is None:
                    report["missing_assets"].append(i["id"])
                continue
            mesh = eal.load_asset(path)
            if i["id"] == "trees":
                b = mesh.get_bounding_box()
                tall = b.max.z - b.min.z
                spots = [(p[0], p[1], p[2], p[3], (p[4] / tall,) * 3) for p in i["at"]]
                many(actors, "Square_Trees", mesh, spots, False, False, 60000.0)
                posts = [route_trees.trunk_post(x, y, z, k[0], k[0] * tall) for x, y, z, _, k in spots]
                post = many(actors, "Square_TreeTrunks", eal.load_asset(CUBE),
                            [(x, y, z, 0.0, (side / 100.0, side / 100.0, height / 100.0)) for x, y, z, side, height in posts], True, False)
                try:
                    post.set_hidden_in_game(True)
                except Exception:  # noqa: BLE001  the property, when the call is not there
                    post.set_editor_property("hidden_in_game", True)
                post.set_editor_property("cast_shadow", False)
            else:
                many(actors, "Square_" + i["id"], mesh, [(p[0], p[1], p[2], p[3], (1.0, 1.0, 1.0)) for p in i["at"]], True, True,
                     CULL_CM.get(i["id"], 15000.0))
                if i["id"] == LAMP["id"]:
                    write_lights(i["at"], MAP.rsplit("/", 1)[1], report)
            report["instances"][i["id"]] = len(i["at"])
        report["saved"] = bool(level_sub.save_current_level())
        if not level_sub.load_level(target):                 # what the file says, not what was just set
            raise RuntimeError("cannot open again " + target)
        free = {"Square_" + m["name"] for m in wanted if not m["solid"]} | {"Square_Trees"}
        report.update(walk_through.audit(
            ((a.get_actor_label(), c, a.get_actor_label() in free) for a in actors.get_all_level_actors()
             if str(a.get_folder_path()) == FOLDER for c in a.get_components_by_class(unreal.StaticMeshComponent)),
            unreal.CollisionEnabled.NO_COLLISION, unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem),
            unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE))
        if report["solid"]:
            raise RuntimeError("an invisible wall is left: see solid")
    except Exception as e:  # noqa: BLE001  report, never leave the editor on a dialog
        report["errors"].append(repr(e))
    report["seconds"] = round(time.time() - t0, 1)
    out = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "CityImport")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "square_set_report.json"), "w") as f:
        json.dump(report, f, indent=2)
    log("report: " + json.dumps(report))


main()
