"""Do City Sample's thin and strong bodies, its own walks and its faces fit our crowd? (read only, nothing is saved)

  UnrealEditor-Cmd <project>.uproject -run=pythonscript -script="<repo>/tools/pedestrians/probe_bodies.py" -unattended -nosplash -nullrhi

Runs in any project that holds City Sample's crowd, under /Game/Crowd or /Game/CitySampleCrowd (GTP_PROBE_ROOT names
another place). Lines "BODIES ...", also in Saved/bodies_probe.txt (GTP_PROBE_OUT). To be read before thin and strong
people are put in the street (docs/gameplay/pedestrians-mass.md):

1. BODY: each body, its skeleton, its levels and vertices, its size.
2. WALK: each walk on each body. Speed, where its travel is written (the root or the pelvis), how far the foot that carries
   slips in a step, how high the lowest foot is, how far apart the feet are. A walk made for one build and played on another
   is there too: it says whether a walk of its own is needed.
3. FACE: each facial clip. The bones it moves, how far, and the curves it plays; how often the eyelids close.
Without the editor (python3 probe_bodies.py) the arithmetic is checked on a made-up walk.
"""
import math
import os

try:
    import unreal
except ImportError:  # the self-test runs without the editor
    unreal = None

BUILDS = (("nrw", "NormalWeight", "N"), ("ovw", "OverWeight", "O"), ("unw", "UnderWeight", "U"))
SEXES = (("m", "Male", ("N_Walk_F", "N_Walk_F_VarB", "N_Walk_F_VarE", "N_Walk_F_VarF", "N_WalkQuickly_F")),
         ("f", "Female", ("N_Walk_F", "N_Walk_F_VarA", "N_Walk_F_VarB", "N_Walk_F_Quickly")))
OURS = ("/Game/MetaHumans/GTP/AnimsCrowd/CS_M_Neutral_Walk_Loop_F", "/Game/MetaHumans/GTP/AnimsCrowd/CS_M_Relaxed_Walk_Loop_F")
FACES = ("Crowd_Neutral", "Crowd_Happy", "Crowd_Concerned", "Crowd_Stare", "Crowd_Angry", "Crowd_Reaction_002")
FEET = ("ball_l", "ball_r")
LENGTHS = (("thigh_l", "calf_l"), ("calf_l", "foot_l"), ("upperarm_l", "lowerarm_l"), ("upperarm_l", "upperarm_r"), ("thigh_l", "thigh_r"), ("pelvis", "neck_01"), ("neck_01", "head"))
RATE = 30.0
# A foot is taken to carry when it is this close to the lowest it gets (cm).
CARRIES = 1.5


# ---------------------------------------------------------------- arithmetic (no editor)

def walk_facts(root, pelvis, feet, seconds):
    """What a walk does, from the way of the root, of the pelvis and of the two feet (x, y, z), a key per frame."""
    last = len(pelvis) - 1
    way = [pelvis[last][k] - pelvis[0][k] for k in (0, 1)]
    gone = math.hypot(*way)
    along = (way[0] / gone, way[1] / gone) if gone > 1.0 else (1.0, 0.0)
    slips, lows, low_all = [], [], min(p[2] for foot in feet for p in foot)
    for foot in feet:
        low = min(p[2] for p in foot)
        lows.append(low)
        start = None
        for i in range(last + 2):
            carries = i <= last and foot[i][2] < low + CARRIES
            if carries and start is None:
                start = i
            elif not carries and start is not None:
                # Cut by an end of the clip, or a touch of a few frames: not a step.
                if start > 0 and i <= last and i - start >= 5:
                    slips.append(math.dist(foot[start][:2], foot[i - 1][:2]))
                start = None
    apart = [abs((a[0] - b[0]) * -along[1] + (a[1] - b[1]) * along[0]) for a, b in zip(*feet)]
    return {"speed": gone / max(seconds, 0.01), "root": math.dist(root[0][:2], root[last][:2]), "way": gone,
            "slip": sum(slips) / len(slips) if slips else -1.0, "steps": len(slips), "low": low_all,
            "uneven": abs(lows[0] - lows[1]), "apart": sum(apart) / len(apart), "bob": max(p[2] for p in pelvis) - min(p[2] for p in pelvis)}


def shut_times(open_by, rate, share=0.5):
    """How many times something that rests at one end goes past half of its way to the other, and for how long."""
    lowest, highest = min(open_by), max(open_by)
    if highest - lowest < 1e-6:
        return 0, 0.0
    middle = sorted(open_by)[len(open_by) // 2]
    far = highest if highest - middle > middle - lowest else lowest
    past = [abs(v - middle) > share * abs(far - middle) and (v - middle) * (far - middle) > 0 for v in open_by]
    times = sum(1 for i, p in enumerate(past) if p and (i == 0 or not past[i - 1]))
    return times, sum(past) / rate / max(times, 1)


def turned_by(a, b):
    """Degrees between two rotations (x, y, z, w)."""
    return 2.0 * math.degrees(math.acos(min(1.0, abs(sum(p * q for p, q in zip(a, b))))))


def selftest():
    # Four seconds at 130 cm/s, a step each half second, the foot that carries slipping 2 cm forward.
    speed, count = 130.0, 121
    feet = [[], []]
    for i in range(count):
        t = i / RATE
        for side in (0, 1):
            phase = t + 0.5 * side
            cycle, part = math.floor(phase), phase - math.floor(phase)
            planted = speed * (cycle - 0.5 * side)
            if part < 0.6:
                feet[side].append((planted + 2.0 * part / 0.6, 9.0 * (1 - 2 * side), 2.0))
            else:
                k = (part - 0.6) / 0.4
                feet[side].append((planted + 2.0 + (speed - 2.0) * k, 9.0 * (1 - 2 * side), 2.0 + 12.0 * math.sin(math.pi * k)))
    pelvis = [(speed * i / RATE, 2.0 * math.sin(i), 92.0) for i in range(count)]
    pelvis[-1] = (pelvis[-1][0], 0.0, 92.0)
    facts = walk_facts([(0.0, 0.0, 0.0)] * count, pelvis, feet, (count - 1) / RATE)
    assert abs(facts["speed"] - speed) < 0.5, facts
    assert abs(facts["slip"] - 2.0) < 0.3 and facts["steps"] >= 5, facts
    assert abs(facts["apart"] - 18.0) < 0.1 and abs(facts["low"] - 2.0) < 1e-6 and facts["root"] == 0.0, facts
    lids = [0.0] * 300
    for start in (40, 130, 250):
        for i in range(5):
            lids[start + i] = 20.0
    times, lasts = shut_times(lids, RATE)
    assert times == 3 and abs(lasts - 5 / RATE) < 1e-6, (times, lasts)
    assert shut_times([1.0] * 10, RATE) == (0, 0.0)
    assert abs(turned_by((0, 0, 0, 1), (0, 0, math.sin(math.radians(10)), math.cos(math.radians(10)))) - 20.0) < 1e-6
    print("BODIES selftest ok")


# ---------------------------------------------------------------- the editor's side

lines = []


def say(text):
    lines.append(text)
    unreal.log("BODIES " + text)


def attempt(what, call, default=None):
    try:
        return call()
    except Exception as error:
        say("  %s: not read (%s)" % (what, str(error).strip().split("\n")[0][:160]))
        return default


def load(path):
    return unreal.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None


def poses(anim, mesh, times):
    options = unreal.AnimPoseEvaluationOptions()
    # As the game plays it: compressed data cannot be asked for without a cook, the raw keys are the same to a tenth of a mm.
    wanted = [("evaluation_type", unreal.AnimDataEvalType.RAW), ("extract_root_motion", False), ("should_retarget", True)]
    if mesh:
        wanted.append(("optional_skeletal_mesh", mesh))
    for name, value in wanted:
        options.set_editor_property(name, value)
    out = []
    for time in times:
        pose = unreal.AnimPoseExtensions.get_anim_pose_at_time(anim, time, options)
        out.append(pose[0] if isinstance(pose, tuple) else pose)
    return out


def place(pose, bone, space=None):
    t = unreal.AnimPoseExtensions.get_bone_pose(pose, bone, space or unreal.AnimPoseSpaces.WORLD)
    return (t.rotation.x, t.rotation.y, t.rotation.z, t.rotation.w), (t.translation.x, t.translation.y, t.translation.z)


def frames_of(anim, most=100000):
    seconds = float(unreal.AnimationLibrary.get_sequence_length(anim))
    count = min(most, max(2, int(round(seconds * RATE))))
    return seconds, [seconds * i / count for i in range(count + 1)]


def body_report(root):
    bodies = {}
    for sex, folder, _ in SEXES:
        for build, weight, _ in BUILDS:
            path = "%s/Character/%s/%s/Meshes/%s_tal_%s_body" % (root, folder, weight, sex, build)
            mesh = load(path)
            if not mesh:
                say("BODY %s_%s: MISSING (%s)" % (sex, build, path))
                continue
            bodies[sex, build] = mesh
            skeleton = attempt("skeleton", lambda: mesh.get_editor_property("skeleton").get_path_name(), "?")
            tool = unreal.get_editor_subsystem(unreal.SkeletalMeshEditorSubsystem)
            levels = attempt("levels", lambda: tool.get_lod_count(mesh), 0)
            verts = [attempt("vertices", lambda: tool.get_num_verts(mesh, level), 0) for level in range(levels)]
            box = attempt("size", lambda: mesh.get_bounds().box_extent)
            slots = attempt("materials", lambda: [str(m.get_editor_property("material_slot_name")) for m in mesh.get_editor_property("materials")], [])
            say("BODY %s_%s: skeleton %s, vertices by level %s, half size %s, materials %s" % (
                sex, build, skeleton, verts, "%.0f %.0f %.0f" % (box.x, box.y, box.z) if box else "?", " ".join(slots)))
    return bodies


def walk_report(root, bodies):
    for sex, _, names in SEXES:
        clips = [(build, tag, name) for build, _, tag in BUILDS for name in names]
        for build, tag, name in clips:
            clip = "%sT%s_%s" % (sex.upper(), tag, name)
            found = None
            for folder in ("%sT%s_Set/" % (sex.upper(), tag), ""):
                found = found or load("%s/Character/Anims/Loco/%s%s" % (root, folder, clip))
            if not found:
                say("WALK %s: MISSING" % clip)
                continue
            # On the body it was made for, and the walks of the normal build on the two others.
            for on in ([build] if tag != "N" else [b for b, _, _ in BUILDS]):
                walk_on(clip, found, "%s_%s" % (sex, on), bodies.get((sex, on)), "own" if on == build else "borrowed")
        for path in OURS:
            anim = load(path)
            for on, _, _ in BUILDS if anim else ():
                walk_on(path.rsplit("/", 1)[-1], anim, "%s_%s" % (sex, on), bodies.get((sex, on)), "ours")


def walk_on(clip, anim, name, mesh, whose):
    if not mesh:
        return

    def read():
        seconds, times = frames_of(anim)
        all_poses = poses(anim, mesh, times)
        ways = {bone: [place(p, bone)[1] for p in all_poses] for bone in ("root", "pelvis") + FEET}
        facts = walk_facts(ways["root"], ways["pelvis"], [ways[b] for b in FEET], seconds)
        lengths = " ".join("%s-%s %.1f" % (a, b, math.dist(place(all_poses[0], a)[1], place(all_poses[0], b)[1])) for a, b in LENGTHS)
        say("WALK %s on %s (%s): %.2f s, %.0f cm/s, travel %.0f cm of which the root %.0f, carrying foot slips %.1f cm (%d steps), lowest ball %.1f cm (left and right differ by %.1f), feet %.1f cm apart, hips rise %.1f; %s" % (
            clip, name, whose, seconds, facts["speed"], facts["way"], facts["root"], facts["slip"], facts["steps"], facts["low"],
            facts["uneven"], facts["apart"], facts["bob"], lengths))
        say("  %s: root motion %s, root lock %s, additive %s" % tuple([clip] + [attempt(p, lambda: anim.get_editor_property(p), "?") for p in ("enable_root_motion", "force_root_lock", "additive_anim_type")]))
    attempt("WALK %s on %s" % (clip, name), read)


def face_report(root):
    for sex, folder, _ in SEXES:
        path = "%s/Character/%s/%s_001/Face/%s_001_nrw_FaceMesh" % (root, folder, sex, sex)
        mesh = load(path)
        if not mesh:
            say("FACE %s: MISSING (%s)" % (sex, path))
            continue

        def levels():
            for level, info in enumerate(mesh.get_editor_property("lod_info")):
                gone = [str(b.get_editor_property("bone_name")) for b in info.get_editor_property("bones_to_remove")]
                say("FACE %s level %d: %d bones taken away, of which eyelids, jaw, eyes: %s" % (
                    sex, level, len(gone), " ".join(b for b in gone if any(k in b.lower() for k in ("eyelid", "jaw", "eye_")))[:400] or "none"))
        attempt("FACE %s levels" % sex, levels)
        attempt("FACE %s morph targets" % sex, lambda: say("FACE %s: %d morph targets" % (sex, len(mesh.get_all_morph_target_names()))))
        attempt("FACE %s settings" % sex, lambda: say("FACE %s: post process %s, user data %s" % (
            sex, mesh.get_editor_property("post_process_anim_blueprint"), [type(d).__name__ for d in mesh.get_editor_property("asset_user_data")])))
        for clip in FACES:
            anim = load("%s/Character/Anims/Facial/%s" % (root, clip))
            if not anim:
                say("FACE clip %s: MISSING" % clip)
                continue
            attempt("FACE clip %s" % clip, lambda: face_clip(sex, clip, anim, mesh))


def face_clip(sex, clip, anim, mesh):
    seconds, times = frames_of(anim, 600)
    all_poses = poses(anim, mesh, times)
    library = unreal.AnimPoseExtensions
    bones = [str(b) for b in library.get_bone_names(all_poses[0])]
    moved, tracks = [], {}
    for bone in bones:
        # In the space of the parent: what this bone does by itself.
        track = [place(p, bone, unreal.AnimPoseSpaces.LOCAL) for p in all_poses]
        turn = max(turned_by(track[0][0], q) for q, _ in track)
        shift = max(math.dist(track[0][1], at) for _, at in track)
        if turn > 0.5 or shift > 0.03:
            moved.append((turn + 20.0 * shift, bone, turn, shift))
            tracks[bone] = track
    moved.sort(reverse=True)
    say("FACE clip %s on %s: %.2f s, %d bones of %d move, %d of them named FACIAL; most: %s" % (
        clip, sex, seconds, len(moved), len(bones), sum(1 for m in moved if m[1].startswith("FACIAL")),
        ", ".join("%s %.1f deg %.2f cm" % m[1:] for m in moved[:14])))
    for _, bone, turn, shift in moved:
        if "eyelidupper" in bone.lower() and bone.lower().endswith("a"):
            times_shut, lasts = shut_times([turned_by(tracks[bone][0][0], q) + 20.0 * math.dist(tracks[bone][0][1], at) for q, at in tracks[bone]], (len(times) - 1) / seconds)
            say("  %s: goes %.1f deg %.2f cm, shut %d times in %.1f s, %.2f s each" % (bone, turn, shift, times_shut, seconds, lasts))

    def curves():
        names = [str(n) for n in library.get_curve_names(all_poses[0])]
        living = []
        for name in names:
            values = [library.get_curve_weight(p, name) for p in all_poses[::4]]
            if max(values) - min(values) > 0.02:
                living.append("%s %.2f..%.2f" % (name, min(values), max(values)))
        say("  curves: %d, of which %d change: %s" % (len(names), len(living), ", ".join(living[:30])))
    attempt("curves of %s" % clip, curves)


def main():
    registry = unreal.AssetRegistryHelpers.get_asset_registry()
    registry.wait_for_completion()
    wanted = os.environ.get("GTP_PROBE_ROOT")
    # A project may hold both: the one with the strong bodies is the whole pack.
    roots = [wanted] if wanted else sorted(("/Game/Crowd", "/Game/CitySampleCrowd"),
        key=lambda r: not unreal.EditorAssetLibrary.does_asset_exist(r + "/Character/Male/OverWeight/Meshes/m_tal_ovw_body"))
    say("root %s, engine %s" % (roots[0], unreal.SystemLibrary.get_engine_version()))
    bodies = body_report(roots[0])
    walk_report(roots[0], bodies)
    face_report(roots[0])
    out = os.environ.get("GTP_PROBE_OUT") or os.path.join(unreal.Paths.project_saved_dir(), "bodies_probe.txt")
    with open(out, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines) + "\n")
    unreal.log("BODIES written %s" % out)


if unreal is None:
    selftest()
else:
    main()
