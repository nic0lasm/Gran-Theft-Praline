"""Make our copy of the far people's material, told the colours of each person's clothes (editor script).

  UnrealEditor-Cmd GranTheftPraline.uproject -run=pythonscript \
    -script="<repo>/tools/pedestrians/make_far_clothes.py" -unattended -nosplash -nullrhi

City Sample's material works the clothes out of one random number, washed out (far_clothes_graph.py shows how). The copy
reads two colours of the instance instead, right after the five numbers that say what he does: the coat and the trousers
(GTPWinterClothes.h). Hair, skin, shoes and the moving body stay as they are. Results, not versioned (Epic content):
  /Game/MetaHumans/GTP/FarClothes/M_GTP_far_people, MI_GTP_far_man, MI_GTP_far_woman
The assets of City Sample are only read. A second run makes the copies again. Without them the game dresses people as
before. Lines "FARCLOTHES ...", at the end "FARCLOTHES RESULT OK" or "FARCLOTHES RESULT BAD: why".
With -nullrhi nothing is compiled for the card: look for M_GTP_far_people among the errors of the next cooking.
Without the editor (python3 make_far_clothes.py) the search in the graph is checked, and the places of the colours.
"""
import os
import re
import struct

try:
    import unreal
except ImportError:  # the self-test runs without the editor
    unreal = None

FOLDER = "/Game/MetaHumans/GTP/FarClothes"
MATERIAL = FOLDER + "/M_GTP_far_people"
PEOPLE = [
    ("/Game/Crowd/VAT/Meshes/SM_m_tal_nrw_combined", FOLDER + "/MI_GTP_far_man"),
    ("/Game/Crowd/VAT/Meshes/SM_f_tal_nrw_combined", FOLDER + "/MI_GTP_far_woman"),
]
# The mix of the graph that takes the colour in its input B, by the words City Sample wrote beside it; where the colour
# is among the instance's numbers.
COLOURS = [("TopsColor", 5), ("BottomsColor", 8)]


def mix_of(described, words):
    """The number of the one node described so; None when there is none, or several."""
    found = [number for number, text in described.items() if words.lower() in (text or "").lower().replace(" ", "")]
    return found[0] if len(found) == 1 else None


def lost(before, after, swapped):
    """What the original leans on and its copy does not, but for what was swapped on purpose."""
    return sorted(set(before) - set(after) - set(swapped))


def names(data, package):
    """
    Is this package among the names written in the file of an asset? Each is written after its length, with a zero at
    its end; the engine writes the number at the end of a name (_2) apart. Capitals do not count, as for the engine.
    """
    for said in {package, re.sub(r"_(0|[1-9][0-9]*)$", "", package)}:
        if (struct.pack("<i", len(said) + 1) + said.encode("ascii", "replace") + b"\0").lower() in data.lower():
            return True
    return False


def selftest():
    described = {5: "B - ShoesColor", 11: "B - BottomsColor", 15: "B - TopsColor", 20: "A-HairColor", 21: None}
    assert (mix_of(described, "TopsColor"), mix_of(described, "BottomsColor")) == (15, 11)
    assert mix_of(described, "HatsColor") is None and mix_of({1: "TopsColor", 2: "B - TopsColor"}, "TopsColor") is None
    assert lost(["/a", "/b", "/m"], ["/a", "/copy"], ["/m"]) == ["/b"]
    written = b"".join(struct.pack("<i", len(one) + 1) + one + b"\0" + b"hash" for one in (b"/Game/A/TX_Bone", b"/Game/B/Far"))
    assert names(written, "/Game/A/TX_Bone") and names(written, "/game/b/far") and names(written, "/Game/A/TX_Bone_2")
    assert not names(written, "/Game/A/TX") and not names(written, "/Game/A/TX_Bone_02") and not names(b"", "/Game/B/Far")
    header = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "GranTheftPraline", "Source", "GranTheftPraline",
                          "Public", "GTPWinterClothes.h")
    with open(header, encoding="utf-8") as text:
        said = dict(re.findall(r"constexpr int (\w+) = (\d+);", text.read()))
    assert [at for _, at in COLOURS] == [int(said["TopAt"]), int(said["BottomAt"])], "the game writes the colours where the material reads them"
    print("FARCLOTHES selftest ok")


# ---------------------------------------------------------------- the editor's side

class Bad(Exception):
    pass


def log(text):
    unreal.log("FARCLOTHES " + text)


def nodes_of(material):
    lib = unreal.MaterialEditingLibrary
    first = lib.get_material_property_input_node(material, unreal.MaterialProperty.MP_MATERIAL_ATTRIBUTES)
    found, waiting = [], [first] if first else []
    while waiting:
        node = waiting.pop(0)
        if node in found:
            continue
        found.append(node)
        waiting += [other for other in lib.get_inputs_for_material_expression(material, node) if other]
    return found


def join(a, out_names, b, in_names):
    for out_name in out_names:
        for in_name in in_names:
            if unreal.MaterialEditingLibrary.connect_material_expressions(a, out_name, b, in_name):
                return
    raise Bad("cannot join %s to %s" % (a.get_name(), b.get_name()))


def copy_of(source, target):
    assets = unreal.EditorAssetLibrary
    made = assets.duplicate_asset(source, target)
    if not made:
        raise Bad("cannot copy %s" % source)
    return made


def recolour(material):
    lib = unreal.MaterialEditingLibrary
    nodes = nodes_of(material)
    described = {i: str(node.get_editor_property("desc")) for i, node in enumerate(nodes)
                 if isinstance(node, unreal.MaterialExpressionLinearInterpolate)}
    for words, at in COLOURS:
        number = mix_of(described, words)
        if number is None:
            raise Bad("not one mix described %s among %d nodes" % (words, len(nodes)))
        mix = nodes[number]
        x, y = mix.get_editor_property("material_expression_editor_x"), mix.get_editor_property("material_expression_editor_y")
        told = lib.create_material_expression(material, unreal.MaterialExpressionPerInstanceCustomData3Vector, x - 700, y - 250)
        told.set_editor_property("data_index", at)
        told.set_editor_property("const_default_value", unreal.LinearColor(0.03, 0.03, 0.035, 1.0))
        # The numbers of an instance are read for each vertex only: carried from there to the pixels.
        carried = lib.create_material_expression(material, unreal.MaterialExpressionVertexInterpolator, x - 400, y - 250)
        join(told, ("",), carried, ("VS", "", "Input"))
        join(carried, ("PS", ""), mix, ("B",))
        if carried not in list(lib.get_inputs_for_material_expression(material, mix)):
            raise Bad("the colour told does not reach %s" % words)
        log("%s now takes the colour told at %d" % (words, at))
    left = len(nodes_of(material))
    log("%d nodes lead to the surface, %d before" % (left, len(nodes)))
    lib.recompile_material(material)


def leans_on(path):
    registry = unreal.AssetRegistryHelpers.get_asset_registry()
    return [str(name) for name in registry.get_dependencies(path, unreal.AssetRegistryDependencyOptions()) or []]


def written_in(path):
    """The file of an asset of the project, as it was just saved."""
    file = unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_content_dir() + path[len("/Game/"):] + ".uasset")
    if not os.path.isfile(file):
        raise Bad("no file %s" % file)
    with open(file, "rb") as content:
        return content.read()


def make():
    assets, lib = unreal.EditorAssetLibrary, unreal.MaterialEditingLibrary
    unreal.AssetRegistryHelpers.get_asset_registry().wait_for_completion()
    surfaces = []
    for mesh_path, target in PEOPLE:
        mesh = unreal.load_asset(mesh_path)
        if not mesh:
            raise Bad("no mesh %s" % mesh_path)
        worn = {slot.get_editor_property("material_interface") for slot in mesh.get_editor_property("static_materials")}
        if len(worn) != 1 or not isinstance(list(worn)[0], unreal.MaterialInstanceConstant):
            raise Bad("%s wears %d materials, one instance expected" % (mesh.get_name(), len(worn)))
        surfaces.append((list(worn)[0], target))
    base = surfaces[0][0].get_base_material()
    for surface, _ in surfaces:
        if surface.get_base_material() != base or surface.get_editor_property("parent") != base:
            raise Bad("%s is not made straight from %s" % (surface.get_name(), base.get_name()))
    for path in [target for _, target in surfaces] + [MATERIAL]:
        if assets.does_asset_exist(path) and not assets.delete_asset(path):
            raise Bad("cannot make %s again, it is in use" % path)
    base_path = base.get_path_name().split(".")[0]
    material = copy_of(base_path, MATERIAL)
    recolour(material)
    if not assets.save_loaded_asset(material, False):
        raise Bad("cannot save %s" % MATERIAL)
    for surface, target in surfaces:
        source = surface.get_path_name().split(".")[0]
        made = copy_of(source, target)
        lib.set_material_instance_parent(made, material)
        lib.update_material_instance(made)
        if made.get_editor_property("parent") != material:
            raise Bad("%s keeps its old parent" % target)
        for name in lib.get_scalar_parameter_names(base):
            was, now = (lib.get_material_instance_scalar_parameter_value(one, name) for one in (surface, made))
            if abs(was - now) > 1e-6:
                raise Bad("%s: %s is %g instead of %g" % (target, name, now, was))
        for name in lib.get_static_switch_parameter_names(base):
            was, now = (lib.get_material_instance_static_switch_parameter_value(one, name) for one in (surface, made))
            log("%s: %s %s" % (made.get_name(), name, now))
            if was != now:
                raise Bad("%s: %s is %s instead of %s" % (target, name, now, was))
        if not assets.save_loaded_asset(made, False):
            raise Bad("cannot save %s" % target)
        # The layer that moves the body, and its textures: without them he would stand with his arms out. What the copy
        # leans on is read in its file: asked in the same run, the editor's registry may not know the new file yet.
        before, content = leans_on(source), written_in(target)
        if not before:
            raise Bad("the registry says nothing of %s" % source)
        after = [one for one in before + [MATERIAL] if names(content, one)]
        log("%s leans on %s" % (made.get_name(), ", ".join(after)))
        gone = lost(before + [MATERIAL], after, [base_path])
        if gone:
            raise Bad("%s lost %s" % (target, ", ".join(gone)))


def main():
    try:
        make()
    except Bad as why:
        unreal.log_error("FARCLOTHES RESULT BAD: %s" % why)
        return
    except Exception as why:  # noqa: BLE001  whatever the engine refuses is said in the same line
        unreal.log_error("FARCLOTHES RESULT BAD: %s: %s" % (type(why).__name__, why))
        raise
    log("RESULT OK: %s" % FOLDER)


if unreal:
    main()
else:
    selftest()
