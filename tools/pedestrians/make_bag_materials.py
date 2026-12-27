"""Give City Sample's bags and phone a light material of ours and pictures of a reasonable size (editor script).

  UnrealEditor-Cmd GranTheftPraline.uproject -run=pythonscript \
    -script="<repo>/tools/pedestrians/make_bag_materials.py" -unattended -nosplash -nullrhi

Run once, after the copy of tools/pedestrians/bags_files.txt. As they come the bags wear the material of the pack's
clothes, which lays pictures of cloth of 4K and 8K over them, 350 MB for bags seen for a few seconds. Here:
  - their own pictures are cooked at 1024 (512 for the phone), as plain streamed pictures;
  - /Game/Crowd/GTP/Bags/M_GTP_Bag is made, and an instance for each kind: three colours told by the game (BagMain,
    BagOther, BagThird, GTPCarriedThings.cpp), metal, roughness and hollows read in the pack's pictures;
  - the meshes wear it.
The copies in the project are changed, not the pack. All of it stays out of Git (Epic content). A second run does the
same again. A bag that has not been through this is not worn: a paper bag instead. Lines "BAGS ...", at the end
"BAGS RESULT OK" or "BAGS RESULT BAD: why". With -nullrhi nothing is compiled for the card: look for M_GTP_Bag among the
errors of the next cooking. Without the editor (python3 make_bag_materials.py) what it asks for is checked against the
list of files, the names in the game, and the video memory it takes.
"""
import os
import re

try:
    import unreal
except ImportError:  # the self-test runs without the editor
    unreal = None

THINGS = "/Game/Crowd/Character/Accessories"
FOLDER = "/Game/Crowd/GTP/Bags"
MASTER = "M_GTP_Bag"
FLAT = "/Engine/EngineMaterials/FlatNormal"
COLOURS = ("BagMain", "BagOther", "BagThird")
# Kind: the size its pictures are cooked at, then the pictures. Packed: R metal, G roughness, B hollows. Parts: R the second part,
# G the straps, B its own light and dark, grey where it says nothing. Relief: normals. Where the pack has none: PLAIN.
PLAIN = {"Parts": "backpackB/T_BackpackB_PackedB", "Relief": FLAT}
KINDS = {
    "Backpack": (1024, {"Packed": "backpackB/T_BackpackB_PackedA", "Parts": "backpackB/T_BackpackB_PackedB", "Relief": "backpackB/T_BackpackB_N"},
                 {"Rough": 1.2, "UseParts": 1.0}),
    "Purse": (1024, {"Packed": "purseA/T_PurseA_PackedA", "Parts": "purseA/T_PurseA_PackedB", "Relief": "purseA/T_PurseA_N"},
              {"Rough": 1.3, "UseParts": 1.0}),
    "Tote": (1024, {"Packed": "purseC/T_purseC_lod0_mesh_PackedA", "Relief": "purseC/T_purseC_lod0_mesh_N"}, {"Rough": 1.5, "UseParts": 0.0}),
    "Briefcase": (1024, {"Packed": "briefcaseA/T_BriefcaseA_packedA", "Parts": "briefcaseA/T_BriefcaseA_packedB"}, {"Rough": 1.3, "UseParts": 1.0}),
    "Phone": (512, {"Packed": "phone/T_Phone_PackedA", "Relief": "phone/T_Phone_N"}, {"Rough": 1.0, "UseParts": 0.0}),
    "Screen": (512, {"Packed": "phone/T_phoneScreen_PackedA"}, {"Rough": 1.0, "UseParts": 0.0}),
}
# Mesh: the kind it wears; the phone has a slot for its screen too, known by its name.
MESHES = {"purseA": "Purse", "purseC": "Tote", "briefcaseA": "Briefcase", "phoneA": "Phone"}
MESHES.update({body + "_backpackB": "Backpack" for body in ("m_nrw", "m_ovw", "m_uvw", "f_nrw", "f_ovw", "f_unw")})


def pictures():
    """Every picture of the pack that is used, with the size it is cooked at."""
    return {path: size for size, asked, _ in KINDS.values() for path in asked.values()}


def kind_of(mesh, slot):
    return "Screen" if MESHES[mesh] == "Phone" and "screen" in slot.lower() else MESHES[mesh]


def selftest():
    here = os.path.dirname(os.path.abspath(__file__))
    with open(os.path.join(here, "bags_files.txt"), encoding="utf-8") as text:
        listed = {line.strip() for line in text if line.strip() and not line.startswith("#")}
    folder = THINGS[len("/Game/"):]
    wanted = {"%s/Textures/%s.uasset" % (folder, path) for path in pictures()} | {"%s/%s.uasset" % (folder, mesh) for mesh in MESHES}
    assert listed == wanted, "bags_files.txt and what is dressed here: %s" % sorted(listed ^ wanted)
    source = os.path.join(here, "..", "..", "GranTheftPraline", "Source", "GranTheftPraline")
    with open(os.path.join(source, "Private", "GTPCarriedThings.cpp"), encoding="utf-8") as text:
        game = text.read()
    assert set(re.findall(r'TEXT\("(Bag(?:Main|Other|Third))"\)', game)) == set(COLOURS), "the colours the game tells"
    with open(os.path.join(source, "Public", "GTPCarry.h"), encoding="utf-8") as text:
        held = set(re.findall(r'^\t\{"(\w+)", ', text.read(), re.M))
    assert held == {mesh for mesh, kind in MESHES.items() if kind in ("Purse", "Tote", "Briefcase")}, "what is held in the hand"
    assert (kind_of("phoneA", "M_PhoneA_Screen"), kind_of("phoneA", "M_PhoneA"), kind_of("purseC", "x")) == ("Screen", "Phone", "Tote")
    # BC5 and BC7: a byte for each point, a third more for the smaller sizes.
    memory = sum(size * size * 4 / 3 for size in pictures().values()) / 1e6
    assert memory < 25, memory
    print("BAGS selftest ok: %d pictures, %.1f MB of video memory at most" % (len(pictures()), memory))


# ---------------------------------------------------------------- the editor's side

class Bad(Exception):
    pass


def log(text):
    unreal.log("BAGS " + text)


def save(asset):
    if not unreal.EditorAssetLibrary.save_loaded_asset(asset, False):
        raise Bad("cannot save %s" % asset.get_name())


def picture(path):
    found = unreal.load_asset(path if path.startswith("/") else "%s/Textures/%s" % (THINGS, path))
    if not found:
        raise Bad("no picture %s" % path)
    return found


def shrink(path, size):
    """The size it is cooked at, and nothing of the virtual pictures: the material reads it as a plain one."""
    normals = path.endswith("_N")
    group, squeeze = unreal.TextureGroup, unreal.TextureCompressionSettings
    asked = {
        "max_texture_size": size,
        "virtual_texture_streaming": False,
        "never_stream": False,
        "srgb": False,
        "lod_group": group.TEXTUREGROUP_CHARACTER_NORMAL_MAP if normals else group.TEXTUREGROUP_CHARACTER,
        "compression_settings": squeeze.TC_NORMALMAP if normals else squeeze.TC_BC7,
    }
    made = picture(path)
    for name, value in asked.items():
        made.set_editor_property(name, value)
        if made.get_editor_property(name) != value:
            raise Bad("%s keeps its %s" % (made.get_name(), name))
    save(made)
    log("%s: %d at most" % (made.get_name(), size))


def fresh(name, kind, factory):
    path = FOLDER + "/" + name
    assets = unreal.EditorAssetLibrary
    made = unreal.load_asset(path) if assets.does_asset_exist(path) else unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, FOLDER, kind, factory)
    if not made:
        raise Bad("cannot make %s" % path)
    return made


def master():
    lib, surface = unreal.MaterialEditingLibrary, unreal.MaterialProperty
    material = fresh(MASTER, unreal.Material, unreal.MaterialFactoryNew())
    lib.delete_all_material_expressions(material)
    made = []

    def node(kind, **values):
        one = lib.create_material_expression(material, kind, -1500 + 220 * (len(made) % 6), 200 * (len(made) // 6))
        for name, value in values.items():
            one.set_editor_property(name, value)
        made.append(one)
        return one

    def join(a, out, b, into):
        if not lib.connect_material_expressions(a, out, b, into):
            raise Bad("cannot join %s.%s to %s.%s" % (a.get_name(), out, b.get_name(), into))

    def end(a, out, where):
        if not lib.connect_material_property(a, out, where):
            raise Bad("cannot join %s to %s" % (a.get_name(), where))

    def times(a, a_out, b, b_out):
        one = node(unreal.MaterialExpressionMultiply)
        join(a, a_out, one, "A")
        join(b, b_out, one, "B")
        return one

    def mix(a, a_out, b, b_out, by, by_out):
        one = node(unreal.MaterialExpressionLinearInterpolate)
        join(a, a_out, one, "A")
        join(b, b_out, one, "B")
        join(by, by_out, one, "Alpha")
        return one

    def number(name, value):
        return node(unreal.MaterialExpressionScalarParameter, parameter_name=name, default_value=value)

    def fixed(value):
        return node(unreal.MaterialExpressionConstant, r=value)

    def colour(name, r, g, b):
        return node(unreal.MaterialExpressionVectorParameter, parameter_name=name, default_value=unreal.LinearColor(r, g, b, 1.0))

    def read(name, path, kind):
        return node(unreal.MaterialExpressionTextureSampleParameter2D, parameter_name=name, texture=picture(path), sampler_type=kind)

    kinds, first = unreal.MaterialSamplerType, KINDS["Backpack"][1]
    packed = read("Packed", first["Packed"], kinds.SAMPLERTYPE_LINEAR_COLOR)
    parts = read("Parts", first["Parts"], kinds.SAMPLERTYPE_LINEAR_COLOR)
    relief = read("Relief", first["Relief"], kinds.SAMPLERTYPE_NORMAL)
    use = number("UseParts", 1.0)
    # The colour of each part, then what the picture says of light and dark around its middle grey, then the hollows.
    cloth = mix(colour("BagMain", 0.03, 0.03, 0.032), "", colour("BagOther", 0.03, 0.03, 0.032), "", times(parts, "R", use, ""), "")
    cloth = mix(cloth, "", colour("BagThird", 0.02, 0.02, 0.02), "", times(parts, "G", use, ""), "")
    shade = mix(fixed(1.0), "", times(parts, "B", fixed(2.0), ""), "", use, "")
    cloth = times(cloth, "", shade, "")
    cloth = times(cloth, "", mix(fixed(0.45), "", fixed(1.0), "", packed, "B"), "")
    end(mix(cloth, "", colour("Metal", 0.55, 0.5, 0.42), "", packed, "R"), "", surface.MP_BASE_COLOR)
    end(packed, "R", surface.MP_METALLIC)
    rough = node(unreal.MaterialExpressionClamp, min_default=0.12, max_default=1.0)
    join(times(packed, "G", number("Rough", 1.2), ""), "", rough, "")
    end(rough, "", surface.MP_ROUGHNESS)
    end(packed, "B", surface.MP_AMBIENT_OCCLUSION)
    end(relief, "RGB", surface.MP_NORMAL)
    lib.recompile_material(material)
    save(material)
    log("%s made, %d nodes" % (MASTER, len(made)))
    return material


def instance(kind, parent):
    lib = unreal.MaterialEditingLibrary
    _, asked, numbers = KINDS[kind]
    made = fresh("MI_GTP_Bag_" + kind, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    lib.set_material_instance_parent(made, parent)
    for name in ("Packed", "Parts", "Relief"):
        lib.set_material_instance_texture_parameter_value(made, name, picture(asked.get(name) or PLAIN[name]))
    for name, value in numbers.items():
        lib.set_material_instance_scalar_parameter_value(made, name, value)
        if abs(lib.get_material_instance_scalar_parameter_value(made, name) - value) > 1e-4:
            raise Bad("%s does not take %s" % (made.get_name(), name))
    lib.update_material_instance(made)
    save(made)
    return made


def make():
    unreal.AssetRegistryHelpers.get_asset_registry().wait_for_completion()
    for path, size in pictures().items():
        shrink(path, size)
    parent = master()
    worn = {kind: instance(kind, parent) for kind in KINDS}
    for name in MESHES:
        mesh = unreal.load_asset("%s/%s" % (THINGS, name))
        if not mesh:
            raise Bad("no mesh %s" % name)
        kinds = []
        for number, slot in enumerate(mesh.get_editor_property("static_materials")):
            said = "%s %s" % (slot.get_editor_property("material_slot_name"), slot.get_editor_property("imported_material_slot_name"))
            kinds.append(kind_of(name, said))
            mesh.set_material(number, worn[kinds[-1]])
        if MESHES[name] == "Phone" and "Screen" not in kinds:
            raise Bad("no slot of the phone is its screen")
        if [slot.get_editor_property("material_interface") for slot in mesh.get_editor_property("static_materials")] != [worn[kind] for kind in kinds]:
            raise Bad("%s keeps its materials" % name)
        save(mesh)
        log("%s wears %s" % (name, ", ".join(kinds)))


def main():
    try:
        make()
    except Bad as why:
        unreal.log_error("BAGS RESULT BAD: %s" % why)
        return
    except Exception as why:  # noqa: BLE001  whatever the engine refuses is said in the same line
        unreal.log_error("BAGS RESULT BAD: %s: %s" % (type(why).__name__, why))
        raise
    log("RESULT OK: %d meshes, %s" % (len(MESHES), FOLDER))


if unreal:
    main()
else:
    selftest()
