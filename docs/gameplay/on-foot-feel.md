# On-foot feel: camera, prompts, HUD, ambience

*French version: [on-foot-feel.fr.md](on-foot-feel.fr.md).*
*Version 0.2. Last updated: 2026-11-09. Status: compiled (editor and game, no warning in our code) and playtested on the M1 Pro, 16/16 checks passed.*

## 1. Goal

On foot, the game should read like the open-world references of the genre
(third person action games set in a modern or western open world): a camera
that follows with weight but never fights the player, a simple contextual
prompt when something can be used, an almost empty screen, and a street that
sounds alive. Locomotion itself (walk, run, sprint, starts, stops, pivots,
jumps, crouch, vaults) stays with the Game Animation Sample motion matching
([player-character.md](player-character.md)), which already gives credible
transitions and stops; this work wraps it.

Everything below is our own C++ code and config (MIT), no editor asset to
author; every value is in `Config/DefaultGame.ini` and can be tuned without
rebuilding.

## 2. Third person camera (`UGTPFollowCameraComponent`)

Owned by the player controller; it drives a camera actor that becomes the
view target. The sample's own camera assets are left untouched:
`bEnabled=False` gives the view back to them.

| Behaviour | Value (default) | Why |
| ---- | ---- | ---- |
| Pivot | 62 cm above the capsule centre (shoulders) | Frames the whole body and the street ahead |
| Distance | 290 cm walking, +45 cm at full sprint, -45 cm crouched | Speed reads on screen; crouching brings the camera in |
| Shoulder | 38 cm right, 8 cm up | Character slightly left of centre, the street stays visible |
| Look up | Arm down to 55 % at +60° pitch | The camera does not dig into the ground |
| Position lag | 11/s horizontal, 6/s vertical, 3.5/s airborne, max 55 / 70 cm | Weight on starts, stops, jumps and steps without floating |
| Rotation lag | none | Mouse and stick feel direct |
| Collision | 14 cm sphere sweep from the shoulders on the Camera channel; pulls in at once, lets out at 4/s | Never behind a wall in the narrow Presqu'île streets, no popping |
| Too close | Under 45 cm the body is hidden for the player only (shadow kept) | Pressed against a wall the view does not show the inside of the head |
| Field of view | 78° walking, 86° at full sprint (blend 480 → 650 cm/s), 3/s | Speed sensation |
| Auto recenter | After 1.8 s without look input, while moving above 120 cm/s and less than 100° away: drifts behind the direction of travel, at most 70°/s | Running sideways curves gently; walking towards the camera keeps the face in view |
| Manual recenter | Middle mouse: behind the character at -10° pitch in 0.25 s | Quick reorientation |

First person (V) is unchanged (head camera, 90°); switching cuts
(a blend flew through his neck: one picture from inside his body). Leaving a car blends from the chase camera
to the follow camera in 0.5 s.

## 3. Contextual interaction (E)

- `UGTPInteractableComponent`: add it to any actor (door, counter,
  machine), place it where the hand goes, set `Prompt` (the verb, for
  example "Entrer") and react to `OnInteracted`. `Message` shows a subtitle
  on use, as placeholder feedback until the real action exists (shop
  interiors).
- `UGTPInteractionComponent` on the controller: ten times a second, picks the
  interactable within its radius (180 cm), in front of the view (cosine >
  0.35) and with nothing solid in between, closest and most centred first.
- Keys: E (D-pad right on the gamepad), in the always-active interaction
  context built in code (`UGTPVehicleInput`). Vehicles keep F (Y).
- Prompts: "E  <verb>" for the focused interactable and "F  Monter" when a
  car can be entered.

## 4. HUD (`AGTPHUD`)

Drawn on the canvas, no widget asset, hidden while a menu is open:
- a 2.5 px centre dot with a dark ring, 45 % opaque in third person, 80 % in
  first person;
- prompts at the bottom right, one line each: the key in a light box, then
  the verb, on a translucent dark panel, fading and sliding in (0.12 s);
- a subtitle line at the bottom centre for short messages.
Sizes are given for 1080 lines and scaled with the window.

## 5. Street ambience

`tools/audio/make_street_ambience.py` synthesises a 120 s seamless stereo
loop (48 kHz): distant traffic rumble that breathes slowly, cars, scooters
and the odd bus passing with Doppler shift and stereo travel, a faint
pedestrian murmur and a few sparrows. No recording is used, so no licence
question and no cost. `tools/audio/import_ambience.py` imports it as
`/Game/Sound/Ambience/SW_Amb_Street_Day` (looping, regenerated, not
versioned); the controller plays it in 2D at volume 0.5 with a 3 s fade-in.
Footsteps, jumps and landings come from the sample's foley.

Next steps: positional sources (cafés, a tram on the quays, fountains),
night variant, recorded CC0 layers if the synthetic bed sounds thin.

## 6. Checks (playtest)

`tools/character/playtest_character.sh` now also checks:

| Check | Pass |
| ---- | ---- |
| Framing at rest | FOV 74-82°, camera at least 2 m away |
| Framing sprinting | FOV 82-90°, camera at least 2.4 m away |
| Stop after a sprint | Stops within 0.2-3 m and 1.2 s |
| Camera never behind a wall | Line from the shoulders to the camera clear on 99 % of frames or more |
| Auto recenter | Running diagonally for 6 s turns the view 15-200° |
| Third person view | Head visible, camera more than 1.2 m away |

`GTP_CAPTURE=<seconds>` films the run (frames by `UGTPFrameCapture`); frame
times come from a separate, unfilmed run with the m1 profile.

## 7. Results (M1 Pro, 2026-11-10, m1 profile, `L_RueRepublique`)

Evidence in [test-results/2026-11-10](test-results/2026-11-10/): both
playtest reports, both frame time summaries, three screenshots. The 15 s
video stays on the Mac (`.scratch/feel/on-foot-feel.mp4`).

| Check | Follow camera (after) | Sample camera (before) |
| ---- | ---- | ---- |
| Framing at rest | 78°, 293 cm | 80°, 179 cm |
| Framing sprinting | 86°, 385 cm | 80°, 224 cm |
| Stop after a sprint (700 cm/s) | 83 cm, 0.17 s | same (sample locomotion) |
| Auto recenter, 6 s diagonal run | 97.5° | 0° |
| Camera behind a wall | 0 of 881 frames | not measured |
| First person, respawn, back to third | pass | pass |
| Playtest result | **PASS 16/16** | 13/16 (framing and recenter checks target the new camera) |

| Frame time (ms) | p50 | p95 | p99 | GPU p50 | GPU p95 |
| ---- | ---- | ---- | ---- | ---- | ---- |
| Before | 28.85 | 44.26 | 70.31 | 25.30 | 36.13 |
| After | 29.18 | 45.33 | 70.19 | 25.54 | 36.47 |

Cost of the camera, prompts and HUD: about +0.3 ms median, within the
noise of a GPU-bound run. Run with the screen locked; the game log shows no
warning from our code and no view target fight.

Still to check by hand: the feel itself (mouse and gamepad), the prompts
next to the Clio in `L_City_RueDeLaRepublique`, the ambience level.

## 8. Camera collision as in the genre (2026-11-24, video of gate 76)

Seen at gate 76: the chase camera on the roofline against a wall (about 30 s), the view masked by a body at the
arrest, the on-foot camera pressed into a granite wall with the player's legs filling the picture (90 to 115 s).

- **What pulls the camera in** (`GTPCameraProbe`, shared by the on-foot camera and the car's chase camera): walls,
  ground, buildings and cars. People and small props (bounds radius under `SmallObjectRadius`, 120 cm on foot and
  `ChaseSmallObjectRadius`, 150 cm in a car: poles, bins, bollards, signs) never do. A sweep that starts inside a wall
  keeps the camera at the pivot instead of putting it on the far side.
- **Squeezed, it rises.** The camera goes up over the shoulder (`SqueezeLift`, 90 cm) or above the car
  (`ChaseSqueezeLift`, 160 cm), as far as the ceiling allows, and the on-foot view tips down to keep the player in the
  picture. It pulls in at once and comes back out slowly. The car's spring arm no longer does its own collision.
- **In the way, hidden.** People and small props between the camera and the player (or the car) are hidden while
  they are in the way, then shown again (rendering only: `bHideOccluders`, `bChaseHideOccluders`).
- **Camera in the head.** The whole player is hidden for the player, Nicolito's visual included (only the pawn's own
  mesh was before, so his legs and arms filled the picture).
- **Lines for the gate**, one every 10 s: `on-foot camera (10 s): squeezed ...%, raised up to ... cm, nearest ... cm
  from the shoulders, body hidden ...%, up to N parts hidden in the way` and `chase camera (10 s): squeezed ...% (last
  by <actor>), raised up to ... cm, arm down to ... cm of ..., up to N parts hidden in the way`.
- Not proven: nothing compiles in the cloud. To judge on the video at the same moments.

**Along a front the shoulder gives way before the arm (2026-12-25,** `GTPCameraShoulder.h`**).** Film of a run along the shops:
nearest 16 cm, squeezed 100 % of the time, the player hidden 40 to 100 %, in and out of the picture at every pilaster. The camera
stands 38 cm to his right; with the front on his right, its way there ends in the wall after a few centimetres. It now tries, when the
arm has no room, the places behind his head, over the other shoulder and a step further out (up to 95 cm), takes the one that keeps
the arm longest, and comes back to its shoulder once there has been room there for 0.7 s. Aiming is unchanged: the shoulder is the
weapon's. When the camera is in his head all the same he is hidden at once, and shown again only 15 cm further out for 0.15 s; his
hair comes back two frames after his head, for it was drawn for one image where the head had been (the loose tuft seen on that film).
In the model (`tools/character/camera_shoulder_test.cpp`, a front with pilasters, the view up to 24 degrees off it): 284 cm from him
on average instead of 181, nearer than 120 cm 1 % of the time instead of 35. `-CamShoulder=0`: always its own shoulder, as before. The
line of every 10 s ends with "off its shoulder for a wall ...%". Neither compiled nor seen when written.
