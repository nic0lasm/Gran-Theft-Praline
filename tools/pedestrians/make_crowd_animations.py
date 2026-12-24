"""Bake the crowd's walks, waits, starts, stops and benches onto the skeleton of its bodies (editor script, nothing is downloaded).

  UnrealEditor-Cmd GranTheftPraline.uproject -run=pythonscript \
    -script="<repo>/tools/pedestrians/make_crowd_animations.py" -unattended -nosplash -nullrhi

The clips are those of Epic's Game Animation Sample already in the project (/Game/Characters/UEFN_Mannequin/Animations);
the retargeter is the one tools/character/retarget_player_animations.py uses. Results: /Game/MetaHumans/GTP/AnimsCrowd/
CS_<clip>, not versioned (Epic content). The four clips the crowd already has are never touched: the game goes on with
them when a clip made here is missing.

What is different from retarget_player_animations.py is the travel. That script freezes the pelvis where it is on the
first frame, sway and all: the hips no longer move over the foot that carries them, and the planted foot slips by what
was taken. Here only the travel is taken off: a straight line at an even speed for a loop, the smoothed way for a start
or a stop. What was taken is written in the log, for the game to move the person by as much.

Env: GTP_CROWDANIM_CLIPS="Walk/M_Neutral_Walk_Loop_F,..." replaces the list; GTP_CROWDANIM_LOOK=1 converts nothing and
only reports on the source clips. Lines "CROWDANIM ...", one "CROWDANIM RESULT <clip>: OK ..." or "... BAD ..." each:
length, speed, how far the shoulders are turned from the way it goes, where the pelvis is from the root.
Without the editor (python3 make_crowd_animations.py) the arithmetic is checked on made-up walks.
"""
import math
import os

try:
    import unreal
except ImportError:  # the self-test runs without the editor
    unreal = None

SOURCE = "/Game/Characters/UEFN_Mannequin/Animations/"
TARGET = "/Game/MetaHumans/GTP/AnimsCrowd"
PREFIX = "CS_"
RETARGETER = "/Game/MetaHumans/GTP/RTG_UEFNped_to_Metahuman_Fixed"
SOURCE_MESH = "/Game/Characters/UEFN_Mannequin/Meshes/SKM_UEFN_Mannequin"
TARGET_MESH = "/Game/Crowd/Character/Male/NormalWeight/Meshes/m_tal_nrw_body"
# Never written over: what the crowd plays today.
KEPT = ("M_Neutral_Walk_Loop_F_L_20", "M_Neutral_Run_Loop_F_R_20", "M_Relaxed_Stand_Idle_Loop", "A_HandsUp")
CLIPS = [
    # Straight walks and a run: those in use are the versions that go 20 degrees to one side of where the body faces.
    "Walk/M_Neutral_Walk_Loop_F",
    "Walk/M_Relaxed_Walk_Loop_F",
    "Run/M_Neutral_Run_Loop_F",
    # Waiting, each his own way.
    "Idle/M_Relaxed_Stand_Idle_Break_v01",
    "Idle/M_Relaxed_Stand_Idle_Break_v02",
    "Idle/M_Relaxed_Stand_Idle_Break_v03",
    "Idle/M_Relaxed_Stand_Idle_Break_v04",
    "Idle/M_Relaxed_Stand_Idle_Break_v05",
    "Idle/M_Relaxed_Stand_Idle_Break_v06",
    "Idle/M_Relaxed_Stand_Idle_Break_v07",
    "Idle/M_Relaxed_Stand_Idle_Break_v08",
    # Setting off and stopping, from each foot.
    "Walk/M_Relaxed_Walk_Start_F_Lfoot",
    "Walk/M_Relaxed_Walk_Start_F_Rfoot",
    "Walk/M_Relaxed_Walk_Stop_F_Lfoot",
    "Walk/M_Relaxed_Walk_Stop_F_Rfoot",
    # Turning round on the spot.
    "Idle/M_Relaxed_Stand_Turn_180_L",
    "Idle/M_Relaxed_Stand_Turn_180_R",
    # On a bench.
    "Interactions/Bench/M_interaction_bench_idle_loop",
    "Interactions/Bench/M_interaction_bench_into_F_Lfoot",
    "Interactions/Bench/M_interaction_bench_out_to_stand",
]


# ---------------------------------------------------------------- rotations (x, y, z, w), as the engine composes them

def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz)


def rotate(q, v):
    x, y, z, w = q
    tx, ty, tz = 2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])
    return (v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx)


def compose(parent, child):
    """The child's (rotation, position) in the space its parent is given in."""
    at = rotate(parent[0], child[1])
    return qmul(parent[0], child[0]), tuple(parent[1][i] + at[i] for i in range(3))


# ---------------------------------------------------------------- the travel

def kind_of(clip):
    name = clip.rsplit("/", 1)[-1].lower()
    if "_loop" in name and ("walk" in name or "run" in name):
        return "loop"
    if "_start_" in name or "_stop_" in name:
        return "way"
    return "still"


def travel_of(path, kind, rate=30.0):
    """What the body has gone at each frame, (x, y) from the first one: the part of path the game does instead."""
    last = len(path) - 1
    if kind == "still" or last < 1:
        return [(0.0, 0.0)] * len(path)
    gone = [(p[0] - path[0][0], p[1] - path[0][1]) for p in path]
    if kind == "loop":
        # The last frame is the first one a step cycle later: what lies between is travel at an even speed.
        return [(gone[last][0] * i / last, gone[last][1] * i / last) for i in range(last + 1)]
    # The sway of the hips lasts a step (half a second): a mean over that long leaves the way itself.
    half = max(1, int(round(0.25 * rate)))
    out = []
    for i in range(last + 1):
        reach = min(half, i, last - i)
        part = gone[i - reach:i + reach + 1]
        out.append((sum(p[0] for p in part) / len(part), sum(p[1] for p in part) / len(part)))
    return out


def degrees_between(a, b):
    """From a to b seen from above, -180 to 180."""
    turn = math.degrees(math.atan2(b[1], b[0]) - math.atan2(a[1], a[0]))
    return (turn + 180.0) % 360.0 - 180.0


def facing(left, right):
    """The way the shoulders face, seen from above (Unreal: x forward, y right, z up)."""
    return right[1] - left[1], -(right[0] - left[0])


# ---------------------------------------------------------------- self-test (no editor)

def selftest():
    speed, cycle, rate = 135.0, 4.0, 30.0
    count = int(cycle * rate) + 1
    sway = lambda i: (2.5 * math.sin(4 * math.pi * i / 30.0), 3.0 * math.sin(2 * math.pi * i / 30.0))
    path = [(speed * i / rate + sway(i)[0], sway(i)[1], 95.0) for i in range(count)]
    gone = travel_of(path, "loop")
    off = max(math.hypot(path[i][0] - gone[i][0] - sway(i)[0], path[i][1] - gone[i][1] - sway(i)[1]) for i in range(count))
    assert off < 0.01, "the sway of the hips stays: %.3f" % off
    assert abs(math.hypot(*gone[-1]) / cycle - speed) < 0.1, "the speed is found"
    ramp = lambda t: speed * (t * t / 2.4 if t < 1.2 else t - 0.6)
    path = [(ramp(i / rate) + sway(i)[0], sway(i)[1], 95.0) for i in range(count)]
    gone = travel_of(path, "way")
    off = max(math.hypot(gone[i][0] - ramp(i / rate), gone[i][1]) for i in range(count))
    assert off < 6.0, "the way of a start is found under the sway: %.2f" % off
    assert travel_of(path, "still")[-1] == (0.0, 0.0)
    assert abs(degrees_between((1.0, 0.0), facing((0.0, -20.0), (0.0, 20.0)))) < 0.01, "shoulders square to the way"
    assert abs(degrees_between((1.0, 0.0), (1.0, 1.0)) - 45.0) < 0.01
    half = (0.0, 0.0, math.sin(math.pi / 4), math.cos(math.pi / 4))
    turned = compose((half, (10.0, 0.0, 0.0)), ((0.0, 0.0, 0.0, 1.0), (5.0, 0.0, 90.0)))[1]
    assert math.dist(turned, (10.0, 5.0, 90.0)) < 1e-6
    kinds = [kind_of(clip) for clip in CLIPS]
    assert (kinds.count("loop"), kinds.count("way")) == (3, 4) and kind_of("Interactions/Bench/M_interaction_bench_idle_loop") == "still"
    assert not any(clip.rsplit("/", 1)[-1] in KEPT for clip in CLIPS)
    print("CROWDANIM selftest ok: %d clips" % len(CLIPS))


# ---------------------------------------------------------------- the editor's side

def log(text):
    unreal.log("CROWDANIM " + text)


def set_property(anim, name, value):
    try:
        anim.set_editor_property(name, value)
    except Exception as err:
        log("%s: %s not set: %s" % (anim.get_name(), name, err))


def pose_at(anim, bone, frame):
    t = unreal.AnimationLibrary.get_bone_pose_for_frame(anim, bone, frame, False)
    return (t.rotation.x, t.rotation.y, t.rotation.z, t.rotation.w), (t.translation.x, t.translation.y, t.translation.z)


def chain_of(anim, bone):
    chain = [str(n) for n in unreal.AnimationLibrary.find_bone_path_to_root(anim, bone)]
    if chain and chain[0] != bone:
        chain.insert(0, bone)
    return chain


def in_body(anim, chain, frame):
    """A bone's (rotation, position) in the space of the body; chain: bone first, root last."""
    out = ((0.0, 0.0, 0.0, 1.0), (0.0, 0.0, 0.0))
    for bone in reversed(chain):
        out = compose(out, pose_at(anim, bone, frame))
    return out


def write_track(anim, bone, keys):
    """The model wants one key per sampled key; which count that is differs between engine versions."""
    for count in (len(keys), len(keys) - 1):
        part = keys[:count]
        try:
            answer = anim.controller.set_bone_track_keys(
                bone, [unreal.Vector(*p) for _, p in part], [unreal.Quat(*q) for q, _ in part], [unreal.Vector(1, 1, 1)] * count)
            if answer is None or bool(answer):
                return True
        except Exception as err:
            log("%s: %s with %d keys: %s" % (anim.get_name(), bone, count, err))
    return False


def look(anim, clip, change):
    """Reports on a clip, and with change takes its travel off. True when all is well."""
    kind = kind_of(clip)
    frames = int(unreal.AnimationLibrary.get_num_frames(anim))
    seconds = float(unreal.AnimationLibrary.get_sequence_length(anim))
    rate = frames / max(seconds, 0.01)
    # Read as it was made, the root's own travel included.
    set_property(anim, "force_root_lock", False)
    set_property(anim, "enable_root_motion", False)
    chain = chain_of(anim, "pelvis")
    if len(chain) < 2 or frames < 2:
        log("RESULT %s: BAD (pelvis %s, %d frames)" % (clip, chain, frames))
        return False
    root = chain[-1]
    if len(chain) > 2:
        log("RESULT %s: BAD (bones between the root and the pelvis: %s)" % (clip, chain))
        return False
    body = [in_body(anim, chain, i) for i in range(frames + 1)]
    gone = travel_of([at for _, at in body], kind, rate)
    whole = (body[-1][1][0] - body[0][1][0], body[-1][1][1] - body[0][1][1])
    left, right = chain_of(anim, "clavicle_l"), chain_of(anim, "clavicle_r")
    turned = 0.0
    if left and right and kind == "loop":
        ways = [facing(in_body(anim, left, i)[1], in_body(anim, right, i)[1]) for i in range(0, frames + 1, 4)]
        turned = degrees_between(gone[-1], (sum(w[0] / math.hypot(*w) for w in ways), sum(w[1] / math.hypot(*w) for w in ways)))
    first = body[0][1]
    facts = "%s, %.2f s, goes %.0f cm (%.0f cm/s) at %.0f degrees, shoulders %.0f degrees off that way, pelvis from the root %.0f %.0f %.0f then %.0f %.0f %.0f" % (
        kind, seconds, math.hypot(*whole), math.hypot(*whole) / max(seconds, 0.01), degrees_between((1.0, 0.0), whole) if math.hypot(*whole) > 1 else 0.0,
        turned, first[0], first[1], first[2], body[-1][1][0], body[-1][1][1], body[-1][1][2])
    if kind == "way":
        every = max(1, int(round(rate * 0.1)))
        log("WAY %s every %.3f s: %s" % (clip, every / rate, " ".join("%.0f" % math.hypot(*gone[i]) for i in range(0, frames + 1, every))))
    if not change:
        log("LOOK %s: %s" % (clip, facts))
        return True
    still = ((0.0, 0.0, 0.0, 1.0), (0.0, 0.0, 0.0))
    anim.controller.open_bracket("Travel")
    wrote = write_track(anim, "pelvis", [(q, (p[0] - gone[i][0], p[1] - gone[i][1], p[2])) for i, (q, p) in enumerate(body)])
    wrote = write_track(anim, root, [still] * (frames + 1)) and wrote
    anim.controller.close_bracket()
    # The proof, read back: at the last frame of a loop the pelvis is where it was at the first.
    back = [in_body(anim, chain, i)[1] for i in (0, frames // 2, frames)]
    want = [tuple(body[i][1][k] - (gone[i][k] if k < 2 else 0.0) for k in range(3)) for i in (0, frames // 2, frames)]
    off = max(math.dist(a, b) for a, b in zip(back, want))
    set_property(anim, "force_root_lock", True)
    ok = wrote and off < 1.0
    log("RESULT %s: %s (%s; read back %.1f cm off)" % (clip, "OK" if ok else "BAD", facts, off))
    return ok


def retarget(clips):
    registry = unreal.AssetRegistryHelpers.get_asset_registry()
    registry.wait_for_completion()
    inputs = [unreal.load_asset(path) for path in (RETARGETER, SOURCE_MESH, TARGET_MESH)]
    if not all(inputs):
        log("RESULT all: BAD (missing: %s)" % [p for p, a in zip((RETARGETER, SOURCE_MESH, TARGET_MESH), inputs) if not a])
        return []
    library = unreal.EditorAssetLibrary
    there = [clip for clip in clips if library.does_asset_exist(SOURCE + clip)]
    for clip in clips:
        if clip not in there:
            log("RESULT %s: BAD (no such clip)" % clip)
    library.make_directory(TARGET)
    if there:
        unreal.IKRetargetBatchOperation.duplicate_and_retarget(
            assets_to_retarget=[library.find_asset_data(SOURCE + clip) for clip in there], source_mesh=inputs[1], target_mesh=inputs[2],
            ik_retarget_asset=inputs[0], target_path=TARGET, search="", replace="", prefix=PREFIX, suffix="", overwrite_existing_files=True)
    return there


def main():
    clips = [c for c in (os.environ.get("GTP_CROWDANIM_CLIPS") or "").split(",") if c] or CLIPS
    if os.environ.get("GTP_CROWDANIM_LOOK") == "1":
        for clip in clips:
            anim = unreal.load_asset(SOURCE + clip)
            if anim:
                look(anim, clip, False)
        # The source clips are left as they are on disk: nothing is saved.
        return
    clips = [clip for clip in clips if clip.rsplit("/", 1)[-1] not in KEPT]
    good = 0
    done = retarget(clips)
    for clip in done:
        path = "%s/%s%s" % (TARGET, PREFIX, clip.rsplit("/", 1)[-1])
        anim = unreal.load_asset(path)
        if not anim:
            log("RESULT %s: BAD (not made: %s)" % (clip, path))
            continue
        good += 1 if look(anim, clip, True) else 0
        unreal.EditorAssetLibrary.save_asset(path, only_if_is_dirty=False)
    log("done: %d of %d good" % (good, len(clips)))


if unreal is None:
    selftest()
else:
    main()
