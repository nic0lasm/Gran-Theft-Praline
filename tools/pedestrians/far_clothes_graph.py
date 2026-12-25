"""Write out how the far people's material makes the colour of their clothes (editor script, changes nothing).

  UnrealEditor-Cmd GranTheftPraline.uproject -run=pythonscript \
    -script="<repo>/tools/pedestrians/far_clothes_graph.py" -unattended -nosplash -nullrhi

The game can tell this material a hue and how dark or light the clothes are (log line "crowd: clothes"), not how strong
the colour is: that is worked out inside, 0.4 of the person's number at most (GTPPersonColours.h). To give a few people a
red or a blue one notices, a copy of the material needs that share as a parameter. This says where it is: one line
"FARCLOTHES ..." for each node that leads to the base colour, with its number, its inputs and its constants.
"""
import unreal

MESHES = ["/Game/Crowd/VAT/Meshes/SM_m_tal_nrw_combined"]
VALUES = ("parameter_name", "default_value", "r", "constant", "const_a", "const_b", "const_alpha", "desc", "code",
          "material_function", "texture", "input_name")


def said(node):
    """The constants and names of a node, those it has."""
    out = []
    for name in VALUES:
        try:
            value = node.get_editor_property(name)
        except Exception:  # not a property of this kind of node
            continue
        if value not in (None, "", "None"):
            text = value.get_path_name() if isinstance(value, unreal.Object) else str(value)
            out.append("%s=%s" % (name, text.replace("\n", " | ")))
    return ", ".join(out)


def walk(material):
    lib = unreal.MaterialEditingLibrary
    first = lib.get_material_property_input_node(material, unreal.MaterialProperty.MP_BASE_COLOR)
    if not first:
        unreal.log_warning("FARCLOTHES %s: nothing leads to the base colour (material attributes?)" % material.get_name())
        first = lib.get_material_property_input_node(material, unreal.MaterialProperty.MP_MATERIAL_ATTRIBUTES)
    numbers, waiting = {}, [first] if first else []
    while waiting:
        node = waiting.pop(0)
        if node in numbers:
            continue
        numbers[node] = len(numbers)
        waiting += [other for other in lib.get_inputs_for_material_expression(material, node) if other]
    for node, number in numbers.items():
        inputs = [str(numbers[other]) if other else "-" for other in lib.get_inputs_for_material_expression(material, node)]
        kind = node.get_class().get_name().replace("MaterialExpression", "")
        unreal.log("FARCLOTHES %s #%d %s <- [%s] %s" % (material.get_name(), number, kind, " ".join(inputs), said(node)))
    unreal.log("FARCLOTHES %s: %d nodes" % (material.get_name(), len(numbers)))


def main():
    for path in MESHES:
        mesh = unreal.load_asset(path)
        if not mesh:
            unreal.log_error("FARCLOTHES no mesh %s" % path)
            continue
        done = set()
        for slot in mesh.get_editor_property("static_materials"):
            surface = slot.get_editor_property("material_interface")
            material = surface.get_base_material() if surface else None
            if material and material.get_path_name() not in done:
                done.add(material.get_path_name())
                unreal.log("FARCLOTHES %s wears %s, made from %s" % (mesh.get_name(), surface.get_path_name(), material.get_path_name()))
                walk(material)


main()
