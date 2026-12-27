"""What nobody must bump into, shared by the scripts that place the real square (inside the Unreal Editor).

The importer gives every mesh a convex hull. Round a whole block of buildings or a big wheel, that hull
passes over the street: an invisible wall for the walker and the camera, and for a car looking for the
road under it, a roof to climb. And a component told only set_collision_enabled(NO_COLLISION) goes on
taking the collision of its mesh: once the map is saved and opened again, the hull is back. So:
  bare(mesh)      no simple shape is left on the mesh; its triangles still stop whoever walks when the
                  mesh is told so (complex as simple)
  let_through(c)  the profile "NoCollision", which the component keeps
  audit(...)      what the saved map says, once opened again
"""

WIDE_CM = 400.0           # a hull this large both ways can hang over a street


def bare(sub, mesh):
    """Take the hulls off a mesh of ours. Returns how many are left: 0."""
    sub.remove_collisions(mesh)
    return sub.get_simple_collision_count(mesh) + sub.get_convex_collision_count(mesh)


def let_through(comp):
    comp.set_collision_profile_name("NoCollision")


def stops(comp, off):
    return comp.get_collision_enabled() != off


def audit(components, off, sub, complex_as_simple):
    """{"solid": those named to be walked through and that still stop somebody, "hulls": the meshes that
    stop somebody with a convex hull wide enough to hang over a street}, from (label, component, free)."""
    solid, hulls = [], {}
    for label, comp, free in components:
        mesh = comp.static_mesh
        if mesh is None or not stops(comp, off):
            continue
        if free:
            solid.append(label)
        name = mesh.get_name()
        if name in hulls:
            if hulls[name] is not None and label not in hulls[name]["worn_by"] and len(hulls[name]["worn_by"]) < 5:
                hulls[name]["worn_by"].append(label)
            continue
        hulls[name] = None
        body, box = mesh.get_editor_property("body_setup"), mesh.get_bounding_box()
        wide = min(box.max.x - box.min.x, box.max.y - box.min.y)
        if body is None or wide < WIDE_CM or body.get_editor_property("collision_trace_flag") == complex_as_simple:
            continue
        shapes = sub.get_convex_collision_count(mesh)
        if shapes:
            hulls[name] = {"shapes": shapes, "size_cm": [round(box.max.x - box.min.x), round(box.max.y - box.min.y),
                                                         round(box.max.z - box.min.z)], "worn_by": [label]}
    return {"solid": sorted(set(solid)), "hulls": {k: v for k, v in sorted(hulls.items()) if v}}
