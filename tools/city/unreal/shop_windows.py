"""Another room behind each shop window: sixteen of them, by trade, in place of the same shelves everywhere.

Input, made by tools/city/shop_rooms (rooms.py, then atlas.py) and never committed:
  <GTP_SHOPS_DIR>/shops.manifest.json, T_ShopRooms.png, T_ShopFronts.png, T_ShopMap.png
  (default folder: assets/geo/processed/<zone>/gen/<focus>/shop_rooms)

  GTP_SHOPS_MAP=L_City_RueDeLaRepublique_Facades GTP_PY_SCRIPT=tools/city/unreal/shop_windows.py \
  UnrealEditor GranTheftPraline.uproject -unattended -nosplash "-ExecutePythonScript=__import__('gtp_run').main()"

M_City_ShopInterior, the glass of every shop bay of the kit, is shared with the original map: it is only
read. Steps (idempotent):
  1. import the three pictures into /Game/Environment/City/<Zone>/Shops
  2. duplicate the material; in the duplicate, the node that draws the shelves (found by its name,
     "ShopInterior") gives way to one that reads the room of the bay; day, night, reflections stay
  3. open the copy, give the duplicate to the facade components that wear the glass
  4. Saved/CityImport/shop_windows_report.json

GTP_SHOPS_MAP is required and never the original map (map_guard.py). GTP_SHOPS=0 gives the shelves back;
GTP_SHOPS_MAX=4096 doubles the sharpness (8 -> 32 MB of video memory), GTP_SHOPS_GAIN their light (1).
At night a shop is brighter and warmer than its street (NIGHT); GTP_SHOPS_NIGHT=0 leaves the light of the day.
"""

import json
import os
import sys
import time

import unreal

REPO = os.path.abspath(os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), ".."))
sys.path.insert(0, os.path.join(REPO, "tools", "city"))
import map_guard  # noqa: E402

ZONE = os.environ.get("GTP_CITY_ZONE", "presqu-ile")
FOCUS = os.environ.get("GTP_CITY_FOCUS", "rue-de-la-republique")
SRC = os.environ.get("GTP_SHOPS_DIR") or \
    os.path.join(REPO, "assets", "geo", "processed", ZONE, "gen", FOCUS, "shop_rooms")
MAP = "/Game/Maps/L_City_" + "".join(p.capitalize() for p in FOCUS.split("-"))
CITY = "/Game/Environment/City/" + "".join(p.capitalize() for p in ZONE.split("-"))
ROOT = CITY + "/Shops"
PLAIN = CITY + "/Materials/M_City_ShopInterior"
SLOTS = (ROOT + "/M_City_ShopRooms", ROOT + "/M_City_ShopRoomsB")     # the saved map wears one while the other is made
ON = os.environ.get("GTP_SHOPS", "1") != "0"
MAX_SIZE = int(os.environ.get("GTP_SHOPS_MAX", "2048"))
GAIN = float(os.environ.get("GTP_SHOPS_GAIN", "1"))
# what the light of the rooms is multiplied by once the lamps are lit: the pictures were made with the white light
# of a studio, and read blue and duller than the pavement in front of them
NIGHT = [1.0 + (v - 1.0) * float(os.environ.get("GTP_SHOPS_NIGHT", "1")) for v in (2.1, 1.6, 1.0)]
ROOMS, FRONTS, PLAN = "T_ShopRooms", "T_ShopFronts", "T_ShopMap"

# P, V: place and view in the frame of the bay, cm (X along the front, Z up). O: the bay's own place in the
# city. The room is 3 x 4 x 3 m (tools/city/shop_rooms/rooms.py); its picture was taken from 5 m in front.
CODE = r"""
int2 q = int2(floor((O.xy - float2(%(x).1f, %(y).1f)) / %(step).1f));
uint n = 0;
if (all(q >= 0) && all(q < int2(%(w)d, %(h)d))) n = (uint)round(Plan.Load(int3(q, 0)).r * 255.0);
float dice = frac(sin(dot(floor(O.xy / 50.0), float2(12.9898, 78.233))) * 43758.5453);
uint room = n > 0 ? (n & 15) : (uint)(dice * 15.99);
uint turn = n > 0 ? (n >> 4) : (uint)(1.0 + dice * 13.9);
float3 cell = float3(300.0, 400.0, 300.0);
float3 d = normalize(-V);
float3 u = float3(frac((P.x + 150.0) / cell.x), 0.0, saturate((P.z - 2.0) / cell.z));
float3 r = float3(d.x / cell.x, max(abs(d.y), 1e-4) / cell.y, d.z / cell.z);
if (turn & 1) { u.x = 1.0 - u.x; r.x = -r.x; }
float tx = (r.x > 0 ? 1.0 - u.x : -u.x) / (abs(r.x) > 1e-6 ? r.x : 1e-6);
float tz = (r.z > 0 ? 1.0 - u.z : -u.z) / (abs(r.z) > 1e-6 ? r.z : 1e-6);
float3 h = saturate(u + r * min(min(tx, tz), 1.0 / r.y));
float lod = clamp(log2(max(Dist, 1.0) * 0.00178 / max(abs(d.y), 0.35)) + log2(%(size).1f / 2048.0), 0.0, 5.0);
float2 tile = float2(room %% 4, room / 4), rim = 0.5 * exp2(lod) / (%(size).1f / 4.0);
float2 a = 0.5 + (h.xz - 0.5) / (1.0 + 0.8 * h.y);
a = clamp(float2(a.x, 1.0 - a.y), rim, 1.0 - rim);
float3 col = Rooms.SampleLevel(RoomsSampler, (tile + a) / 4.0, lod).rgb;
float3 f = u + r * (0.15 / r.y);                 // the display, 60 cm behind the glass
if (f.x > 0 && f.x < 1 && f.z > 0 && f.z < 1) {
    float2 b = 0.5 + (f.xz - 0.5) / 1.12;
    b = clamp(float2(b.x, 1.0 - b.y), rim, 1.0 - rim);
    float4 show = Fronts.SampleLevel(FrontsSampler, (tile + b) / 4.0, lod);
    col = lerp(col, show.rgb, show.a);
}
float t = (turn >> 1) / 7.0;                     // bulbs and walls are not the same from shop to shop
col *= lerp(float3(1.05, 0.97, 0.86), float3(0.95, 1.0, 1.06), t) * (0.85 + 0.3 * frac(t * 3.7));
col *= lerp(float3(1.0, 1.0, 1.0), float3(%(red).3f, %(green).3f, %(blue).3f), saturate(Night));
return col * Glow * %(gain).4f;
"""

eal = unreal.EditorAssetLibrary
mel = unreal.MaterialEditingLibrary
tools = unreal.AssetToolsHelpers.get_asset_tools()


def log(msg):
    unreal.log_warning("[ShopWindows] " + msg)


def import_texture(name):
    task = unreal.AssetImportTask()
    for k, v in dict(filename=os.path.join(SRC, name + ".png"), destination_path=ROOT, automated=True,
                     replace_existing=True, save=True).items():
        task.set_editor_property(k, v)
    tools.import_asset_tasks([task])
    tex = eal.load_asset(ROOT + "/" + name)
    if tex is None:
        raise RuntimeError("texture did not import: " + name)
    clamp, form = unreal.TextureAddress.TA_CLAMP, unreal.TextureCompressionSettings
    props = dict(address_x=clamp, address_y=clamp, lod_group=unreal.TextureGroup.TEXTUREGROUP_WORLD)
    if name == PLAN:                # numbers, not a picture: whole, exact, always there
        props.update(srgb=False, compression_settings=form.TC_GRAYSCALE, never_stream=True, filter=unreal.TextureFilter.TF_NEAREST,
                     mip_gen_settings=unreal.TextureMipGenSettings.TMGS_NO_MIPMAPS)
    else:
        props.update(srgb=True, compression_settings=form.TC_DEFAULT, max_texture_size=MAX_SIZE)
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


def furnish(mat, plan, tex):
    """The room of the bay wired in place of the shelves."""
    todo, nodes = [mel.get_material_property_input_node(mat, unreal.MaterialProperty.MP_EMISSIVE_COLOR)], {}
    while todo:
        e = todo.pop()
        if e is None or e.get_name() in nodes:
            continue
        nodes[e.get_name()] = (e, [i for i in mel.get_inputs_for_material_expression(mat, e)])
        todo += [i for i in nodes[e.get_name()][1] if i]
    old = [n for n, (e, _) in nodes.items() if isinstance(e, unreal.MaterialExpressionCustom)
           and e.get_editor_property("description") == "ShopInterior"]
    if len(old) != 1:
        raise RuntimeError("%d ShopInterior nodes in the glass, not 1" % len(old))
    fed = nodes[old[0]][1]                      # P, V, Glow, Seed: shop_interior_master()
    users = [(e, ins) for e, ins in nodes.values() if any(i and i.get_name() == old[0] for i in ins)]
    if len(fed) < 3 or len(users) != 1 or not isinstance(users[0][0], unreal.MaterialExpressionMultiply):
        raise RuntimeError("the glass is not wired as expected (%d inputs, %d users)" % (len(fed), len(users)))
    count = [0]

    def node(kind, **values):
        count[0] += 1
        e = mel.create_material_expression(mat, kind, -2600, 160 * count[0])
        for k, v in values.items():
            e.set_editor_property(k, v)
        return e

    def link(source, target, *pins):
        if not any(mel.connect_material_expressions(source, "", target, p) for p in pins):
            raise RuntimeError("cannot connect %s to %s.%s" % (source.get_name(), target.get_name(), pins[0]))

    space = unreal.MaterialPositionTransformSource
    spot = node(unreal.MaterialExpressionTransformPosition, transform_source_type=space.TRANSFORMPOSSOURCE_INSTANCE,
                transform_type=space.TRANSFORMPOSSOURCE_WORLD)
    link(node(unreal.MaterialExpressionConstant3Vector, constant=unreal.LinearColor(0, 0, 0, 1)), spot, "", "Input")
    cut = getattr(unreal, "MaterialExpressionTruncateLWC", None)
    if cut:
        plain = node(cut)
        link(spot, plain, "", "Input", "X")
        spot = plain
    kinds = unreal.MaterialSamplerType
    feeds = [("P", fed[0]), ("V", fed[1]), ("Glow", fed[2]), ("O", spot), ("Dist", node(unreal.MaterialExpressionPixelDepth))]
    for pin, name, kind in (("Plan", PLAN, kinds.SAMPLERTYPE_LINEAR_GRAYSCALE), ("Rooms", ROOMS, kinds.SAMPLERTYPE_COLOR),
                            ("Fronts", FRONTS, kinds.SAMPLERTYPE_COLOR)):
        feeds.append((pin, node(unreal.MaterialExpressionTextureObject, texture=tex[name], sampler_type=kind)))
    weather = weather_module()
    feeds.append(("Night", node(unreal.MaterialExpressionConstant, r=0.0) if weather is None else
                  node(unreal.MaterialExpressionCollectionParameter, collection=weather.collection(), parameter_name="CityLights")))
    pins = []
    for name, _ in feeds:
        i = unreal.CustomInput()
        i.set_editor_property("input_name", name)
        pins.append(i)
    code = CODE % dict(x=plan["map_corner_cm"][0], y=plan["map_corner_cm"][1], step=plan["map_step_cm"],
                       w=plan["map_size"][0], h=plan["map_size"][1], size=float(MAX_SIZE), gain=plan["gain"] * GAIN,
                       red=NIGHT[0], green=NIGHT[1], blue=NIGHT[2])
    room = node(unreal.MaterialExpressionCustom, code=code, output_type=unreal.CustomMaterialOutputType.CMOT_FLOAT3,
                description="ShopRooms", inputs=pins)
    for name, source in feeds:
        link(source, room, name)
    user, ins = users[0]
    link(room, user, "A" if ins[0] and ins[0].get_name() == old[0] else "B")
    mel.recompile_material(mat)
    eal.save_loaded_asset(mat)


def main():
    t0 = time.time()
    report = {"map": None, "source": SRC, "on": ON, "components": 0, "instances": 0, "worn_by": [], "errors": []}
    try:
        target = report["map"] = map_guard.copy_only(os.environ.get("GTP_SHOPS_MAP"), MAP, "GTP_SHOPS_MAP")
        if not eal.does_asset_exist(target):
            raise RuntimeError("no map %s: run place_photo_fronts.py first" % target)
        if not eal.does_asset_exist(PLAIN):
            raise RuntimeError("no material " + PLAIN)
        new = None
        if ON:              # everything is built before the map is touched: a failure leaves it as it was
            with open(os.path.join(SRC, "shops.manifest.json"), encoding="utf-8") as f:
                plan = json.load(f)
            tex = {name: import_texture(name) for name in (ROOMS, FRONTS, PLAN)}
            free = next((s for s in SLOTS if not eal.does_asset_exist(s)
                         or not eal.find_package_referencers_for_asset(s, False)), None)
            if free is None:
                raise RuntimeError("both materials of the shops are in use")
            if eal.does_asset_exist(free):
                eal.delete_asset(free)
            new = eal.duplicate_asset(PLAIN, free)
            if new is None:
                raise RuntimeError("cannot duplicate " + PLAIN)
            report["material"] = free
            furnish(new, plan, tex)
        level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
        if not level_sub.load_level(target):
            raise RuntimeError("cannot open " + target)
        here = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world().get_path_name()
        if here.split(".")[0] != target:
            raise RuntimeError("the open map is %s, not %s" % (here, target))    # never write to the city map
        for a in unreal.get_editor_subsystem(unreal.EditorActorSubsystem).get_all_level_actors():
            for comp in a.get_components_by_class(unreal.InstancedStaticMeshComponent):
                mesh = comp.static_mesh
                for i in range(comp.get_num_materials()) if mesh else ():
                    m = comp.get_material(i)
                    base = m.get_base_material().get_path_name().split(".")[0] if m else ""
                    if base == PLAIN or base in SLOTS:
                        a.modify()
                        comp.modify()
                        comp.set_material(i, new or mesh.get_material(i))
                        report["components"] += 1
                        report["instances"] += comp.get_instance_count()
                        report["worn_by"].append(a.get_actor_label())
        if not report["components"]:
            raise RuntimeError("nothing wears the shop glass: the map is not saved")
        report["saved"] = bool(level_sub.save_current_level())
    except Exception as e:  # noqa: BLE001  report, never leave the editor on a dialog
        report["errors"].append(repr(e))
    report["seconds"] = round(time.time() - t0, 1)
    out = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "CityImport")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "shop_windows_report.json"), "w") as f:
        json.dump(report, f, indent=2)
    log("report: " + json.dumps(report))


main()
