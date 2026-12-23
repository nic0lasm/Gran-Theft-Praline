"""Bake walk / idle / run animations onto the MetaHuman skeleton (offline retarget, no runtime IK needed).

  UnrealEditor-Cmd GranTheftPraline.uproject -run=pythonscript \
    -script="<repo>/tools/character/retarget_player_animations.py" -unattended -nosplash -nullrhi

Uses the retargeter made by create_pedestrian_retargeter.py and fixed by fix_player_retargeter.py (run them
first; clips baked with the unfixed one have the body's pelvis on the ground). The duplicated animations land
in /Game/MetaHumans/GTP/Anims with the prefix "MH_" (the game finds them by that name). Everything stays under /Game (not versioned).
Env: GTP_RTG_ANIMS = comma separated list of source animation paths (default: the pedestrians' walk/idle/run; their
hands-up loop is made afterwards, on each skeleton, by tools/pedestrians/make_handsup_animation.py).
For the crowd: the bodies of the City Sample pack have their own skeleton asset (same name as the MetaHuman one, another
asset). GTP_RTG_TARGET_MESH=/Game/Crowd/Character/Male/NormalWeight/Meshes/m_tal_nrw_body with GTP_RTG_PREFIX=CS_ and
GTP_RTG_FOLDER=/Game/MetaHumans/GTP/AnimsCrowd bakes the same loops on that skeleton; the crowd takes CS_<loop> when it
is there (CrowdSkeletonAnimationFolder). The MH_ clips are left alone by such a run.

The walk and the run travel (10 and 15 m a loop, on the root), the retarget leaves the body's root where it is: the
travel went to the pelvis, and to the goals of the feet, each scaled by its own proportion of the two bodies. They part
on the way and the full-body IK tips the pelvis to reach: 4 degrees back on one body, 4 to 6 forward on the other, none
on the idle, which does not travel. So the clips are first copied with their root held still (RetargetSources, deleted
at the end), and the copies retargeted.

Lines "ANIMS POSTURE": how far the back, the chest and the neck lean forward, and how far the head is ahead of the
pelvis, over the whole loop, for each clip and for its copy, each counted from its own skeleton standing in its
reference pose: the joints of the two spines are not at the same places, straight up the chest line of one is 4.5
degrees behind the other's. The copy must lean like the original within 8 degrees, its head within 4 cm
(2026-12-23: a badly set retarget pose had tipped every chest 15 degrees forward).
"""
import math
import os

import unreal

RTG = "/Game/MetaHumans/GTP/RTG_UEFNped_to_Metahuman_Fixed"
DEFAULTS = [
    "/Game/Characters/UEFN_Mannequin/Animations/Walk/M_Neutral_Walk_Loop_F_L_20",
    "/Game/Characters/UEFN_Mannequin/Animations/Idle/M_Relaxed_Stand_Idle_Loop",
    "/Game/Characters/UEFN_Mannequin/Animations/Run/M_Neutral_Run_Loop_F_R_20",
]
# The hands-up loop is not retargeted any more: tools/pedestrians/make_handsup_animation.py makes it on each skeleton,
# from the idle baked here (MH_A_HandsUp, CS_A_HandsUp). Run it after this script.
paths = [p for p in os.environ.get("GTP_RTG_ANIMS", "").split(",") if p] or DEFAULTS

registry = unreal.AssetRegistryHelpers.get_asset_registry()
registry.wait_for_completion()
rtg = unreal.load_asset(RTG)
source_mesh = None
target_mesh = None
for d in registry.get_assets_by_path("/Game/MetaHumans", recursive=True):
    if str(d.asset_class_path.asset_name) == "SkeletalMesh" and str(d.asset_name).lower().endswith("_body") or str(d.asset_name).lower() == "m_med_nrw_body":
        target_mesh = target_mesh or d.get_asset()
source_mesh = unreal.load_asset("/Game/Characters/UEFN_Mannequin/Meshes/SKM_UEFN_Mannequin")
if os.environ.get("GTP_RTG_TARGET_MESH"):
    target_mesh = unreal.load_asset(os.environ["GTP_RTG_TARGET_MESH"])
PREFIX = os.environ.get("GTP_RTG_PREFIX", "MH_")
unreal.log("ANIMS rtg %s source mesh %s target mesh %s (skeleton %s) prefix %s" % (
    rtg, source_mesh, target_mesh, target_mesh.get_editor_property("skeleton").get_path_name() if target_mesh else None, PREFIX))
if not (rtg and source_mesh and target_mesh):
    raise SystemExit("ANIMS missing inputs")

SOURCES = "/Game/MetaHumans/GTP/RetargetSources"
TRAVEL_CM = 50.0


def travel(asset, bone):
    """The poses of a bone frame by frame, and how far it goes along the ground from the first."""
    frames = int(unreal.AnimationLibrary.get_num_frames(asset))
    poses = [unreal.AnimationLibrary.get_bone_pose_for_frame(asset, bone, i, False) for i in range(frames)]
    first = poses[0].translation
    return poses, max(abs(t.translation.x - first.x) + abs(t.translation.y - first.y) for t in poses)


def hold_still(asset, bone, poses):
    """The bone keeps its height and its turns, not its way along the ground."""
    first = poses[0].translation
    ctrl = asset.controller
    ctrl.open_bracket("HoldStill")
    ctrl.set_bone_track_keys(bone, [unreal.Vector(first.x, first.y, t.translation.z) for t in poses],
                             [t.rotation for t in poses], [t.scale3d for t in poses])
    ctrl.close_bracket()


def in_place(path):
    """The clip itself, or, when its root travels, a copy of the same name that stays where it is."""
    asset = unreal.load_asset(path)
    unreal.log("ANIMS source %s -> %s" % (path, asset))
    if not asset:
        return None
    _, far = travel(asset, "root")
    if far < TRAVEL_CM:
        unreal.log("ANIMS %s stays in place (root %.1f cm)" % (asset.get_name(), far))
        return path
    copy = "%s/%s" % (SOURCES, asset.get_name())
    if unreal.EditorAssetLibrary.does_asset_exist(copy):
        unreal.EditorAssetLibrary.delete_asset(copy)
    still = unreal.EditorAssetLibrary.duplicate_asset(path, copy)
    if not still:
        raise SystemExit("ANIMS %s not copied to %s" % (path, copy))
    hold_still(still, "root", travel(still, "root")[0])
    left = travel(still, "root")[1]
    unreal.log("ANIMS %s root travel %.1f cm, %.1f in the copy to retarget" % (asset.get_name(), far, left))
    if left > 1.0:
        raise SystemExit("ANIMS the root of %s still travels" % copy)
    return copy


assets = [unreal.EditorAssetLibrary.find_asset_data(p) for p in (in_place(p) for p in paths) if p]
op = unreal.IKRetargetBatchOperation
unreal.log("ANIMS signature: %s" % op.duplicate_and_retarget.__doc__)
folder = os.environ.get("GTP_RTG_FOLDER", "/Game/MetaHumans/GTP/Anims")
unreal.EditorAssetLibrary.make_directory(folder)
batch = None
attempts = (
    dict(assets_to_retarget=assets, source_mesh=source_mesh, target_mesh=target_mesh, ik_retarget_asset=rtg,
         target_path=folder, search="", replace="", prefix=PREFIX, suffix="", overwrite_existing_files=True),
    dict(assets_to_retarget=assets, source_mesh=source_mesh, target_mesh=target_mesh, ik_retarget_asset=rtg,
         target_path=folder, prefix=PREFIX),
)
for kwargs in attempts:
    try:
        batch = op.duplicate_and_retarget(**kwargs)
        unreal.log("ANIMS call worked with %s" % sorted(kwargs))
        break
    except Exception as err:
        unreal.log("ANIMS call failed (%s): %s" % (sorted(kwargs), err))
if batch is None:
    raise SystemExit("ANIMS no call variant worked")
for a in batch:
    unreal.log("ANIMS made %s" % a)
    # The pawn moves the body: the animations must not carry their own displacement (root motion).
    asset = a.get_asset() if hasattr(a, "get_asset") else a
    for prop, value in (("force_root_lock", True), ("enable_root_motion", False)):
        try:
            asset.set_editor_property(prop, value)
            unreal.log("ANIMS %s %s = %s" % (asset.get_name(), prop, value))
        except Exception as err:
            unreal.log("ANIMS %s could not set %s: %s" % (asset.get_name(), prop, err))
    try:
        unreal.EditorAssetLibrary.save_loaded_asset(a.get_asset() if hasattr(a, "get_asset") else a)
    except Exception as err:
        unreal.log("ANIMS save failed: %s" % err)
SPINE = ("pelvis", "spine_01", "spine_02", "spine_03", "spine_04", "spine_05", "neck_01", "neck_02", "head")


def leans(places):
    """(back, chest, neck lean forward in degrees, head ahead of the pelvis in cm). Both skeletons face +Y."""
    def lean(low, high):
        return math.degrees(math.atan2(places[high].y - places[low].y, places[high].z - places[low].z))

    return (lean("pelvis", "neck_01"), lean("spine_04", "neck_01"), lean("neck_01", "head"),
            places["head"].y - places["pelvis"].y)


def at_rest(mesh):
    """The same four in the reference pose of the mesh's skeleton."""
    pose = unreal.AnimPoseExtensions.get_reference_pose(mesh.get_editor_property("skeleton"))
    return leans({bone: unreal.AnimPoseExtensions.get_bone_pose(pose, bone, unreal.AnimPoseSpaces.WORLD).translation
                  for bone in SPINE})


def posture(asset):
    """The four of leans(), means over the loop. What is above the pelvis (root, attach) does not turn."""
    frames = int(unreal.AnimationLibrary.get_num_frames(asset))
    picked = range(0, max(frames, 1), max(1, frames // 12))
    sums = [0.0] * 4
    for frame in picked:
        world, places = None, {}
        for bone in SPINE:
            local = unreal.AnimationLibrary.get_bone_pose_for_frame(asset, bone, frame, False)
            world = local if world is None else unreal.MathLibrary.compose_transforms(local, world)
            places[bone] = world.translation
        for index, value in enumerate(leans(places)):
            sums[index] += value / len(picked)
    return sums


def report_posture(source_path, copy_path):
    try:
        first = [a - b for a, b in zip(posture(unreal.load_asset(source_path)), at_rest(source_mesh))]
        second = [a - b for a, b in zip(posture(unreal.load_asset(copy_path)), at_rest(target_mesh))]
        gaps = [b - a for a, b in zip(first, second)]
        good = abs(gaps[1]) <= 8.0 and abs(gaps[2]) <= 8.0 and abs(gaps[3]) <= 4.0
        unreal.log("ANIMS POSTURE %s: from standing straight, back %.1f, chest %.1f, neck %.1f degrees forward, head %.1f "
                   "cm ahead; copy %s: %.1f, %.1f, %.1f, %.1f cm; gaps %+.1f, %+.1f, %+.1f, %+.1f cm: %s" % (
                       (source_path.rsplit("/", 1)[-1],) + tuple(first) + (copy_path.rsplit("/", 1)[-1],) + tuple(second)
                       + tuple(gaps) + ("as asked" if good else "NOT AS ASKED",)))
    except Exception as err:
        unreal.log("ANIMS POSTURE %s failed: %s" % (source_path, err))


def pin_pelvis(asset, bone="pelvis"):
    """A clip baked before its source was held still has the travel on its pelvis: freeze its place on the ground."""
    try:
        poses, drift = travel(asset, bone)
        if drift < TRAVEL_CM:
            unreal.log("ANIMS %s pelvis moves %.1f cm over the loop: the sway of the hips, kept" % (asset.get_name(), drift))
            return
        hold_still(asset, bone, poses)
        unreal.log("ANIMS %s pelvis went %.1f cm in %d frames, pinned" % (asset.get_name(), drift, len(poses)))
    except Exception as err:
        unreal.log("ANIMS %s pelvis pin failed: %s; library methods: %s" % (
            asset.get_name(), err, ", ".join(sorted(m for m in dir(unreal.AnimationLibrary) if "bone" in m or "pose" in m))))


# Animations made by an earlier run (same names or renamed copies): lock their root too.
for d in registry.get_assets_by_path(folder, recursive=False):
    existing = d.get_asset()
    if isinstance(existing, unreal.AnimSequence) and str(d.asset_name).startswith(PREFIX):
        for prop, value in (("force_root_lock", True), ("enable_root_motion", False)):
            try:
                existing.set_editor_property(prop, value)
            except Exception as err:
                unreal.log("ANIMS %s could not set %s: %s" % (d.asset_name, prop, err))
        if "Walk" in str(d.asset_name) or "Run" in str(d.asset_name):
            pin_pelvis(existing, os.environ.get("GTP_PELVIS", "pelvis"))
        unreal.EditorAssetLibrary.save_loaded_asset(existing)
        unreal.log("ANIMS root locked %s" % d.asset_name)
for p in paths:
    report_posture(p, folder + "/" + PREFIX + p.rsplit("/", 1)[-1])
for p in paths:
    copy = "%s/%s" % (SOURCES, p.rsplit("/", 1)[-1])
    if unreal.EditorAssetLibrary.does_asset_exist(copy):
        unreal.log("ANIMS %s deleted: %s" % (copy, unreal.EditorAssetLibrary.delete_asset(copy)))
unreal.log("ANIMS done %d" % len(batch))
