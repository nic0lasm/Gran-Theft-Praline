"""Push a body the size of the player against every wall of the landmarks that stand for a building,
inside the Unreal Editor (headless, like backdrop_collision.py), and list where it enters the wall
that is seen or cannot come back out. Rule: tools/city/wall_walk.py.

Nothing is changed and nothing is saved, so any map may be read: GTP_WALLS_MAP, by default the map
the game loads (GameDefaultMap of Config/DefaultEngine.ini).

For every landmark of landmarks.json of kind "building", one try every 25 cm of its outline: from
2.5 m in front of the wall straight at it, at the height of a man standing there; then, from where
he is stopped, a step back. Report, Saved/CityImport/landmark_walls_report.json, per landmark:
  tries      how many pushes, blocked_before = something stands in front (a bench, a parked car)
  ground_at_foot  tries made from the foot of the building, the terrain having given no street there
  through    nothing stopped him within 2 m behind the wall
  in_wall    stopped more than 3 cm inside the wall that is seen, with the depth
  held       stopped, and what holds him keeps him from stepping back
"ok" is true when the last three are empty everywhere, and when "solid" is empty: what
place_photo_blocks.py and place_square_set.py put there to be walked through and still stops somebody.
"hulls": every mesh of the map that stops somebody with a convex hull more than 4 m wide, which may hang
over a street: to read, most are the simple shape of a tree or of a piece of a pack.
"""

import json
import os
import sys
import time

import unreal

REPO = os.path.abspath(os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()), ".."))
sys.path.insert(0, os.path.join(REPO, "tools", "city"))
import map_guard  # noqa: E402
import squares  # noqa: E402
import walk_through  # noqa: E402
import wall_walk  # noqa: E402

ZONE = os.environ.get("GTP_CITY_ZONE", "presqu-ile")
LANDMARK_FOLDER = "City/Landmarks"
FREE = ("PhotoBlock_", "Square_wheel-", "Square_Trees")      # nobody bumps into these
HALF_HEIGHT_CM = 88.0
STEP_UP_CM = 45.0           # he climbs what is lower: the body is tried above it
BACK_CM = 60.0
LOST_CM = 100.0             # a ground this far under the building is not its street

level_sub = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
actor_sub = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
world_sub = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem)
lib = unreal.SystemLibrary


def played_map():
    path = os.path.join(REPO, "GranTheftPraline", "Config", "DefaultEngine.ini")
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.startswith("GameDefaultMap="):
                return map_guard.asset_path(line.split("=", 1)[1])
    raise RuntimeError("no GameDefaultMap in " + path)


def ground(world, x, y, near_z):
    hit = lib.line_trace_single_by_profile(world, unreal.Vector(x, y, near_z + 200.0), unreal.Vector(x, y, near_z - 600.0),
                                           "Pawn", False, [], unreal.DrawDebugTrace.NONE, True)
    return None if hit is None else hit.to_tuple()[4].z


def push(world, start, end):
    """(place where the body is stopped, already in something at the start, what stops it), or None."""
    half = 0.5 * (2.0 * HALF_HEIGHT_CM - STEP_UP_CM)
    hit = lib.capsule_trace_single_by_profile(world, start, end, wall_walk.RADIUS_CM, half, "Pawn", False, [],
                                              unreal.DrawDebugTrace.NONE, True)
    if hit is None:
        return None
    t = hit.to_tuple()          # blocking, initial overlap, time, distance, location, ..., actor at 9
    return t[4], bool(t[1]), t[9].get_actor_label() if t[9] else "?"


def walk(world, ring, foot):
    out = {"tries": 0, "ground_at_foot": 0, "blocked_before": 0, "stopped_by": {}, "through": [], "in_wall": [], "held": []}
    middle = STEP_UP_CM + 0.5 * (2.0 * HALF_HEIGHT_CM - STEP_UP_CM) + 2.0
    for x, y, nx, ny in wall_walk.tries(ring):
        begin = wall_walk.start(ring, x, y, nx, ny)
        if begin is None:
            continue
        out["tries"] += 1
        floor = ground(world, x + nx * 60.0, y + ny * 60.0, foot)
        if floor is None or floor < foot - LOST_CM:
            # just after the map is opened the terrain does not answer yet, and something far below does:
            # the body would be pushed under the walls. The foot of the building is the street.
            out["ground_at_foot"] += 1
            floor = foot
        z = floor + middle
        met = push(world, unreal.Vector(begin[0], begin[1], z),
                   unreal.Vector(x - nx * wall_walk.DEEP_CM, y - ny * wall_walk.DEEP_CM, z))
        if met is None:
            out["through"].append((x, y, wall_walk.DEEP_CM))
            continue
        place, stuck, what = met
        if stuck or wall_walk.to_wall(ring, place.x, place.y) > wall_walk.RADIUS_CM + 40.0:
            out["blocked_before"] += 1
            continue
        out["stopped_by"][what] = out["stopped_by"].get(what, 0) + 1
        deep = wall_walk.depth(ring, place.x, place.y)
        if deep > wall_walk.ALLOWED_CM:
            out["in_wall"].append((x, y, deep))
        # one centimetre back, as the walk itself leaves him, then a step away from the wall
        back = push(world, unreal.Vector(place.x + nx, place.y + ny, z),
                    unreal.Vector(place.x + nx * BACK_CM, place.y + ny * BACK_CM, z))
        if back is not None and wall_walk.to_wall(ring, back[0].x, back[0].y) < wall_walk.RADIUS_CM + 10.0:
            out["held"].append((x, y, deep))
    for key in ("through", "in_wall", "held"):
        out[key] = wall_walk.groups(out[key])
    return out


def main():
    t0 = time.time()
    report = {"map": None, "ok": False, "landmarks": {}, "errors": []}
    try:
        report["map"] = map_guard.asset_path(os.environ.get("GTP_WALLS_MAP") or played_map())
        if not level_sub.load_level(report["map"]):
            raise RuntimeError("cannot open " + report["map"])
        world = world_sub.get_editor_world()
        hulls = {a.get_actor_label(): a for a in actor_sub.get_all_level_actors()
                 if str(a.get_folder_path()).startswith(LANDMARK_FOLDER)}
        with open(os.path.join(REPO, "assets", "geo", "processed", ZONE, "landmarks.json"), encoding="utf-8") as f:
            records = json.load(f)["landmarks"]
        for r in records:
            hull = hulls.get(r.get("mesh"))
            if r.get("kind") != "building" or hull is None:
                continue
            origin, extent = hull.get_actor_bounds(False)
            for ring in r["polygon_xy"]:
                key = r["mesh"] if r["mesh"] not in report["landmarks"] else "%s #%d" % (r["mesh"], len(report["landmarks"]))
                report["landmarks"][key] = walk(world, squares.to_ue(ring), origin.z - extent.z)
        if not report["landmarks"]:
            raise RuntimeError("no landmark that stands for a building in this map")
        report.update(walk_through.audit(
            ((a.get_actor_label(), c, a.get_actor_label().startswith(FREE) and a.get_actor_label() != "PhotoBlock_volumes")
             for a in actor_sub.get_all_level_actors() for c in a.get_components_by_class(unreal.StaticMeshComponent)),
            unreal.CollisionEnabled.NO_COLLISION, unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem),
            unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE))
        report["ok"] = not report["solid"] and all(
            not w[k] for w in report["landmarks"].values() for k in ("through", "in_wall", "held"))
    except Exception as e:  # noqa: BLE001  report, never leave the editor on a dialog
        report["errors"].append(repr(e))
    report["seconds"] = round(time.time() - t0, 1)
    out = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "CityImport")
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "landmark_walls_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=1)
    unreal.log_warning("[LandmarkWalls] " + json.dumps(report))


main()
