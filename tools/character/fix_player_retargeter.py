"""Fixes the player's runtime retarget on a copy: RTG_UEFNped_to_Metahuman -> RTG_UEFNped_to_Metahuman_Fixed.

The visual body's pelvis was left at the component's origin (portrait bench "rig: ..." lines, 2026-11-14), pulling
every vertex weighted to it towards the feet (a shirt's or hoodie's hem hanging like a tunic or a cape, a point
between the legs), with Kellan as with Nicolito. The retargeter's text export shows why: its Root Motion op has
TargetRoot = pelvis (SourceRoot = root, CopyFromSourceRoot): it puts the target's pelvis where the source's root is,
on the ground. And its op stack is there three times (Pelvis Motion, FK Chains, Run IK Rig, Root Motion, then the
same suffixed _0 and _1: create_pedestrian_retargeter.py added the default ops at each run), so the body was
retargeted three times per frame.

On the copy (the original, used by the game, is not touched): the duplicated ops are removed (a name ending in _<n>
whose base name is also in the stack) and the Root Motion op is disabled. The visual is attached to the pawn's mesh,
which the movement component moves: the body needs no root motion of its own, its root stays at the component's
origin like the source's. Then the copy is exported as text to Saved/GTPCombat/rig/ to check it.

The poses the two skeletons are compared in are put back too (2026-12-23): everybody walked bent, chest and neck
forward. create_pedestrian_retargeter.py aligned every bone of both skeletons on the other, spine and neck included,
one after the other: the export gives a chest tipped 15 degrees forward and a head 7 degrees down when the mannequin
stands straight, and forearms turned by 26 degrees. The spines of two people standing straight need no alignment, only
the arms do (held lower on one than on the other). So both poses go back to the skeletons' own, then the arms and
fingers take the angles of the retargeter that ships with the sample, read from the project's copy of it at that
moment. The angles left are printed and read back; a spine, neck, head or leg still turned = not saved.
The loops baked with it (retarget_player_animations.py, then make_handsup_animation.py, which starts from the idle)
keep the old posture until they are baked again.

    UnrealEditor-Cmd GranTheftPraline.uproject -run=pythonscript -script=tools/character/fix_player_retargeter.py -unattended -nosplash

Try it: -PlayerVisualRetargeter=/Game/MetaHumans/GTP/RTG_UEFNped_to_Metahuman_Fixed.RTG_UEFNped_to_Metahuman_Fixed
(with -NicolitoPortrait, the "rig:" lines should no longer list the pelvis); PlayerVisualRetargeter in
DefaultGame.ini once proven. Report: Saved/GTPCombat/fix-player-retargeter.txt (log lines prefixed "RTGFIX").
"""
import math
import os
import re

import unreal

ORIGINAL = "/Game/MetaHumans/GTP/RTG_UEFNped_to_Metahuman"
FIXED = ORIGINAL + "_Fixed"
ROOT_MOTION = "Root Motion"
STOCK = "/Game/MetaHumans/Common/Common/Rigs/RTG_UEFN_to_Metahuman_nrw"
SOURCE_SIDE = unreal.RetargetSourceOrTarget.SOURCE
TARGET_SIDE = unreal.RetargetSourceOrTarget.TARGET
FINGERS = ("thumb", "index", "middle", "ring", "pinky")
ARMS = ["%s_%s" % (bone, side) for side in "lr" for bone in
        ["clavicle", "upperarm", "lowerarm", "hand"] + ["%s_metacarpal" % finger for finger in FINGERS[1:]]
        + ["%s_0%d%s" % (finger, joint, half) for finger in FINGERS for joint in (1, 2, 3) for half in ("", "_half")]]
STRAIGHT = ["pelvis", "spine_01", "spine_02", "spine_03", "spine_04", "spine_05", "neck_01", "neck_02", "head"] + [
    "%s_%s" % (bone, side) for side in "lr" for bone in ("thigh", "calf", "foot", "ball")]

eal = unreal.EditorAssetLibrary
lines = []
folder = os.path.join(unreal.Paths.project_saved_dir(), "GTPCombat")


def say(text):
    lines.append(text)
    unreal.log("RTGFIX " + text)


def stack(controller):
    """(index, name, enabled) of every op."""
    found = []
    for index in range(controller.get_num_retarget_ops()):
        found.append((index, str(controller.get_op_name(index)), controller.get_retarget_op_enabled(index)))
    return found


def show(label, controller):
    say("%s: %s" % (label, "; ".join("%d %s%s" % (index, name, "" if enabled else " (disabled)") for index, name, enabled in stack(controller))))


def turned(controller, bone, side):
    """Degrees the retarget pose turns a bone from the skeleton's own pose."""
    quat = controller.get_rotation_offset_for_retarget_pose_bone(unreal.Name(bone), side)
    length = math.sqrt(quat.x ** 2 + quat.y ** 2 + quat.z ** 2 + quat.w ** 2)
    return math.degrees(2.0 * math.acos(min(1.0, abs(quat.w) / length))) if length > 0.0 else 0.0


def show_poses(label, controller):
    for name, side in (("mannequin", SOURCE_SIDE), ("body", TARGET_SIDE)):
        angles = [(bone, turned(controller, bone, side)) for bone in STRAIGHT + ARMS]
        say("%s, %s, bones turned: %s" % (label, name, ", ".join(
            "%s %.1f" % (bone, angle) for bone, angle in angles if angle > 0.1) or "none"))


def straighten(controller):
    """Both poses back to the skeletons' own, the arms as the sample's retargeter has them. False = do not save."""
    stock = eal.load_asset(STOCK) if eal.does_asset_exist(STOCK) else None
    if not stock:
        say("NOT SAVED: %s missing, no angles for the arms" % STOCK)
        return False
    show_poses("before", controller)
    model = unreal.IKRetargeterController.get_controller(stock)
    # The arms' angles count from the mannequin's own pose: they are worth nothing if the sample's turns it.
    moved = [bone for bone in STRAIGHT + ARMS if turned(model, bone, SOURCE_SIDE) > 0.1]
    if moved:
        say("NOT SAVED: the sample's retargeter turns the mannequin too (%s)" % ", ".join(moved))
        return False
    for side in (SOURCE_SIDE, TARGET_SIDE):
        controller.reset_retarget_pose(controller.get_current_retarget_pose_name(side), [], side)
    taken = 0
    for bone in ARMS:
        if turned(model, bone, TARGET_SIDE) > 0.01:
            controller.set_rotation_offset_for_retarget_pose_bone(
                unreal.Name(bone), model.get_rotation_offset_for_retarget_pose_bone(unreal.Name(bone), TARGET_SIDE), TARGET_SIDE)
            taken += 1
    show_poses("after", controller)
    bent = [bone for side in (SOURCE_SIDE, TARGET_SIDE) for bone in STRAIGHT if turned(controller, bone, side) > 0.1]
    bent += [bone for bone in ARMS if turned(controller, bone, SOURCE_SIDE) > 0.1
             or abs(turned(controller, bone, TARGET_SIDE) - turned(model, bone, TARGET_SIDE)) > 0.1]
    say("%d arm bones taken from the sample's retargeter, %d bones not as asked%s" % (
        taken, len(bent), ": " + ", ".join(bent) if bent else ""))
    if not taken or bent:
        say("NOT SAVED: the poses are not as asked")
        return False
    return True


def export_text(asset):
    target = os.path.join(folder, "rig")
    os.makedirs(target, exist_ok=True)
    task = unreal.AssetExportTask()
    task.object = asset
    task.filename = os.path.join(target, asset.get_name() + ".t3d")
    task.automated = True
    task.prompt = False
    task.replace_identical = True
    ok = unreal.Exporter.run_asset_export_task(task)
    return "exported to Saved/GTPCombat/rig/%s.t3d: %s" % (asset.get_name(), ok and os.path.exists(task.filename))


def main():
    if not eal.does_asset_exist(ORIGINAL):
        say("BLOCKED: %s missing" % ORIGINAL)
        return
    if eal.does_asset_exist(FIXED):
        say("%s exists: the same fix is applied again" % FIXED)
    elif not eal.duplicate_asset(ORIGINAL, FIXED):
        say("BLOCKED: %s not copied to %s" % (ORIGINAL, FIXED))
        return
    else:
        say("%s copied from %s" % (FIXED, ORIGINAL))
    asset = eal.load_asset(FIXED)
    controller = unreal.IKRetargeterController.get_controller(asset)
    show("ops before", controller)
    names = [name for _, name, _ in stack(controller)]
    duplicates = [index for index, name, _ in stack(controller)
                  if re.fullmatch(r"(.+)_\d+", name) and re.fullmatch(r"(.+)_\d+", name).group(1) in names]
    for index in sorted(duplicates, reverse=True):
        name = str(controller.get_op_name(index))
        say("op %d %s removed (a copy): %s" % (index, name, controller.remove_retarget_op(index)))
    for index, name, enabled in stack(controller):
        if name == ROOT_MOTION and enabled:
            controller.set_retarget_op_enabled(index, False)
            say("op %d %s disabled: %s" % (index, name, not controller.get_retarget_op_enabled(index)))
    show("ops after", controller)
    left = [name for _, name, _ in stack(controller)]
    if len(left) != len(set(left)) or any(re.fullmatch(r"(.+)_\d+", name) for name in left):
        say("NOT SAVED: the stack still has copies")
        return
    if not straighten(controller):
        return
    say("saved %s: %s" % (FIXED, eal.save_loaded_asset(asset, False)))
    say(export_text(asset))
    say("try: -PlayerVisualRetargeter=%s.%s" % (FIXED, FIXED.rsplit("/", 1)[-1]))


def run():
    try:
        main()
    except Exception as error:  # noqa: BLE001 (reported, the report is still written)
        say("BLOCKED: %r" % (error,))
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, "fix-player-retargeter.txt"), "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")
    say("report written to Saved/GTPCombat/fix-player-retargeter.txt")


run()
