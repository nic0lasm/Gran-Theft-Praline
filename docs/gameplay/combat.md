# Combat and weapons (version 0.7 "Armed")

*French version: [combat.fr.md](combat.fr.md)* · ADR-0011 · switch: `-Combat=0` (off)

Status 2026-11-11: rules written and checked outside Unreal (`tools/combat/combat_logic_test.cpp`,
150 checks, CI job `Combat rules`). Unreal components not written yet: they wait for the ragdoll
thread's hit reactions and threat response to reach `next`.

## Numbers (defaults, all in `DefaultGame.ini` once the components exist)

| What | Value |
| --- | --- |
| Health, armour, stamina | 100, 0 to 100, 100 |
| Armour | takes 70 % of a hit while it lasts; melee and falls go through it |
| Regeneration | after 6 s without damage, 4 points/s, up to 50 (the rest: medkit, food, hospital) |
| Respawn | 6 s after death, nearest fictional hospital, 3 s without damage, armour lost |
| Pistol (fictional 9 mm) | 12 rounds, reserve up to 96, 330 rounds/min semi-automatic, reload 1.5 s (auto when empty) |
| Pistol damage | 20 at the torso up to 15 m, down to 10 at 45 m; head × 2.5, arm × 0.6, leg × 0.7 |
| Spread (half-angle) | hip 3°, aimed 0.5°, +0.7° per shot up to +4°, recovers 6°/s, +2° running, blind fire × 4 |
| Recoil | 1.4° up per shot (± 0.35° sideways), comes back at 10°/s |
| Player as target | takes 30 % of NPC damage, head never more than × 1.5 |
| Fists | 8, 10, then 18 (heavy, knocks down); 8 stamina per blow; combo of 3 |
| Dodge | 0.45 s, invulnerable from 0.05 to 0.30 s, 18 stamina |
| Guard | stops 80 % of a frontal blow (± 70°) for 14 stamina; heavy blow or no stamina = guard broken, stunned 1.2 s |
| Takedown | within 1.5 m, from behind (± 60°) on someone unaware, or on anyone stunned; never on someone aiming a gun |
| Aim assist (gamepad) | snap within 9° and 40 m on aim start (hostiles preferred), friction × 0.45 within 3.5° |
| Cover | taken within 1.2 m of a wall facing the player (± 50°); low (car, low wall) or high; jump to a cover up to 12 m in a 40° cone |

Balance checked by the test: an officer falls to 5 torso or 2 head shots at 10 m; the player survives 17
torso hits without armour, 34 with full armour; a full fist combo (36) never kills a fresh body.

## Contract for the other threads

**Out (delegates of `UGTPCombatSubsystem`):**

| Delegate | Arguments | Who listens |
| --- | --- | --- |
| `OnShotFired` | shooter, origin, direction, weapon, the bullet's `FHitResult` and whether it hit | Police (`ShotsFired`), Audio (gunshot, tail, echo by street), Pedestrians if they need more than fear |
| `OnDamageDealt` | instigator, victim, damage, zone, melee or not, health after | Police (`Assault`, `HitPolice`), HUD (hit marker), Audio (impact) |
| `OnPawnKilled` | killer, victim, melee or not | Police (`Killing`, `KillPolice`), missions, statistics |
| `OnPlayerDied` / `OnPlayerRespawned` | place, hospital | Police (clear the level), economy (hospital bill if wanted), save, HUD |
| `OnArmedThreat` | source, target, aiming or not | Hold-up script (fast-food), Police (`ArmedThreat`) |

**Calls this thread makes:** `UGTPHitReactionComponent::ReactToHit(FGTPHitInfo)` after each hit;
`UGTPThreatSubsystem::SetThreat(Source, bArmed, Origin, Aim)` every frame an armed body aims, `ClearThreat()`
when the aim ends, `NotifyShot(From, Target)` at each shot. This replaces `-ThreatDemo`.

**Proposed to the police thread:** new `EGTPCrimeKind` values `Assault` (fists, 15 heat), `ShotsFired` (20),
`ArmedThreat` (25), `Killing` (60), `KillPolice` (90). At two stars, officers shoot with `UGTPWeaponComponent`
(AI accuracy factor 2.5 × the player's spread, one shooter at a time per unit in 0.7).

**Proposed to the ragdoll thread:** when the body has a `UGTPHealthComponent`, `UGTPPlayerReactionComponent`
sends its car and fall damage there instead of its own `Health`.

**HUD (interface thread):** small dot reticle that opens with the spread (radius = spread angle on screen);
hit marker (a cross, 0.15 s, red on a kill); health and armour as two thin arcs around the mini-map, shown
only when changed or below 50 %; ammunition `12 / 36` bottom right only while armed; red vignette below 25 %
health; cover prompt and takedown prompt in the existing help corner; aim assist on/off and sensitivity in
the controls menu.

**Sounds (audio thread):** pistol shot close (dry, short) and far (crack and tail, delayed by distance),
street echo by width of the street (the zone map exists), dry click, magazine out and in, slide; bullet
impacts per impact kind (dust, sparks, car body, glass, wood, dirt, water, flesh); whizz of a near miss;
fist blows light and heavy, a block, a dodge swish; body falls exist already (ragdoll). Gunshots must duck
the ambience and traffic for 0.5 s.

**Controls (created here, remapped by the interface thread):**

| Action | Keyboard and mouse | Gamepad |
| --- | --- | --- |
| Aim (guard when unarmed) | right button | left trigger |
| Fire (punch when unarmed or not aiming) | left button | right trigger |
| Reload | R | B / Circle, gun drawn |
| Dodge | Space while aiming or guarding | X / Square while aiming or guarding |
| Cover (take, leave) | Q | right bumper |
| Swap shoulder | X | d-pad left |
| Holster, draw | 1 | d-pad down (d-pad up is the big map) |

To be checked against the existing actions (`F` enters a car, `E` interacts, `Space` jumps) by the
interface thread.

## Effects budget (proposed to the optimisation thread)

Line in the "night and effects" envelope (2 ms GPU), for the worst case of a firefight on the street at
step C, M1 profile, capped at 40 fps:

| Item | Cap on M1 | Cost target |
| --- | --- | --- |
| Impact effects (Niagara, CPU simulation, no lights, no collisions) | 12 alive at once, 0.6 s life, particles per kind 8 to 48 (`GTPDamage::MaxParticles`) | ≤ 0.25 ms GPU p95 |
| Impact decals (pooled, no normal-map blending) | 32 in the world, oldest recycled, 20 s fade | ≤ 0.05 ms GPU |
| Blood ("GTA-like", chosen by Nico on 2026-11-11) | a pool decal under each dead body (8 at most, 90 s, fade 10 s); stains on clothes through the material scalar `GTPBlood` (0 to 1, +0.25 per bullet), no extra draw | ≤ 0.05 ms GPU |
| Muzzle flash | sprite + a light of 0.05 s **without shadows**, player only; NPC shots: sprite only | ≤ 0.05 ms GPU |
| Smoke | one small puff per shot (≤ 6 particles, low overdraw), none in rain | included above |
| Tracers | off on M1, on in "fidelity" | 0 on M1 |
| Glass breaking (shop windows) | existing breakables (ragdoll thread's budget) | not counted here |
| Game thread (traces, health ticks at 10 Hz, aim assist) | 3 shooters, 1 trace per shot, cover probes on key press only | ≤ 0.4 ms CPU |

Total proposed (blood included): **≤ 0.35 ms GPU p95 and ≤ 0.4 ms game-thread CPU** in the firefight scene, A/B against
`-Combat=0`. When a cap is reached the oldest effect is removed; nothing waits. A "fidelity" profile can
double the caps and enable tracers.

Agreed by the optimisation thread on 2026-11-11 with three amendments, now part of the budget:

- The margin it comes from: on next 8b16340 the gate's GPU p95 is 20.05 / 22.31 / 22.27 / 22.54 ms (fixed /
  route / night / rain) against 24 ms, so 1.5 ms of margin in the worst scene; this line takes a quarter of it.
- Checked **at night and in the rain**, not only at noon (translucent sparks, smoke and glass cost more there).
  Hard caps on live particles and decals, pooled and recycled; no dynamic light casts shadows; muzzle flashes
  never cast shadows.
- **No frame over 100 ms at the first shot**: Niagara systems and their PSOs are preloaded when the level starts
  (a hidden warm-up spawn), and the first shot is measured cold.

## Plan

1. Rules outside Unreal (done, this branch).
2. Once feat/hit-reactions and feat/threat-response are on next: `UGTPHealthComponent`,
   `UGTPCombatSubsystem` (`ApplyHit`, delegates, `-Combat=0`), `UGTPWeaponComponent` with the pistol and
   impact effects, hospital respawn. Control compilation on the PC, then a Mac slot (gate + firefight scene).
3. Fists, dodge, guard, takedown (`UGTPCombatMeleeComponent`).
4. Cover (`UGTPCoverComponent`), blind fire.
5. Police shooting at two stars (with the police thread), 2-minute fight video.

## GTA-like shooting (batch of 13/11)

What the batch adds on top of the above:

- **Two weapons** (rules in `GTPWeaponLogic.h`, namespace `GTPArsenal`, tested outside Unreal):

  | | 9 mm pistol (fictional) | Carbine (fictional) |
  |---|---|---|
  | Fire | semi-automatic, 330 rpm | automatic, 600 rpm (trigger held) |
  | Magazine / starting reserve | 12 / 36 | 30 / 90 |
  | Reload | 1.5 s | 2.2 s |
  | Range | 60 m | 90 m |
  | Spread hip / aimed | 3° / 0.5° | 4.5° / 0.6° |
  | Recoil per shot | 1.4°, back at 10°/s | 0.75°, back at 4°/s (bursts climb) |
  | Torso damage at 10 m | 20 (officer: 5 shots) | 26 (officer: 4 shots) |
  | From a car | yes (one hand) | no (two hands) |

  The player carries both; police and shop staff only the pistol. Switching takes 0.45 s.
- **Over-the-shoulder aim**: while aiming, the on-foot camera (`UGTPFollowCameraComponent`) comes in to 175 cm
  behind the shoulder, 52 cm to the side, 4 cm up, 60° field of view, no auto-recenter: the character in the lower
  left third, head to waist, arms and gun in view (135 cm and 14 cm up showed only the head). The shoulder swap slides across.
  `Aim*` settings in `DefaultGame.ini`.
- **Gamepad aim assist**: the left trigger snaps to the body nearest the reticle (9°, 40 m, police first, never
  a dead body or someone behind a wall). The mouse is never assisted.
- **Drive-by**: at the wheel, aiming (right mouse, or left bumper on the gamepad) takes the pistol out; left
  mouse, or the right bumper while aiming (the handbrake comes back afterwards), fires out of the side windows or
  the windscreen, never straight back (`GTPDriveBy`: 150° either side, -30° to +35°). Spread ×1.6, growing with
  speed (+2.5° at 108 km/h). The player's car is never hit by its own driver's shots.
- **Police and panic**: every player shot goes to the threat system (pedestrians flee, the Mass crowd too, and
  traffic brakes or flees). Crimes go through one table only, the police thread's
  (`UGTPWantedComponent::BindCombat`, docs/gameplay/wanted.md), bound to the combat delegates: shots fired, armed
  threat, assault, officer hit, killing, police killing; witnesses decide whether it counts. Combat guarantees
  two things to that table: `OnArmedThreat` fires only when someone is in the sights (12°, 25 m), not when aiming
  at an empty street; at the wheel the shooter announced is the player's car (`UGTPWeaponComponent::GetShooter`),
  so a shot through the window counts like a shot on foot. `UGTPCombatSubsystem::IsBenchRunning()` tells
  listeners the `-CombatBench=1` bench is running.
- **Lyra** (Epic content, out of Git, migrated on the PC with its original paths): muzzle flash
  `NS_WeaponFire_MuzzleFlash_Rifle` (warmed up at load), impacts `NS_ImpactConcrete` and `NS_ImpactGlass`
  (`ImpactSystems`). Weapon meshes and animations: paths to fill in `Looks` and `Clips` (`UGTPWeaponComponent`)
  from the PC's report. Each missing asset is logged once; the game runs without it.

### Weapon wheel (2026-12-23)

On foot, one key for the weapons: **Tab**, or the **left bumper**.

- **Tapped** (under 0.15 s): the weapon comes out or goes away.
- **Held**: the wheel opens, the game runs at a quarter of its speed and the view stops turning. The mouse, the right
  stick or the mouse wheel chooses; letting go takes. The fists are at the top, then the weapons carried, clockwise.
- **1, 2, 3** take a slot at once: fists, pistol, carbine (on a French keyboard the same keys, `&`, `é`, `"`,
  without Shift; from Chrome the row always arrives as 1, 2, 3). The mouse wheel alone still goes from one gun to the
  next.

A menu, the map, death, a car or a lost window closes the wheel, takes nothing and gives the game its speed back.
Before, 1 took the weapon out, 2 or the left bumper took the next one, and nothing showed what was carried.

**What it has to do**, checked by `-FeelTest` in the game ([feel.md](feel.md)): open 0.2 s at most after the key goes
down, never on a tap, the game at 25 % then back at 100 %, the slot chosen in hand 0.5 s after letting go. Then a
player: he changes weapon without being told how, and never opens it by accident.

Logic and drawings in `GTPWeaponWheel.h`, tested by `tools/combat/weapon_wheel_test.cpp`; keys in `UGTPCombatInput`,
drawing in `GTPHudCombat::DrawWheel`. Not compiled nor played when written. At the wheel of a car nothing changes: only
the pistol comes out there.

### Lyra port (evening of 13/11)

From the PC's survey (`/mnt/project-files/combat/lyra-armes-valeurs.md`). Epic content, out of Git; no Lyra code
is taken: Lyra stands on GAS and ShooterCore, which ADR-0011 leaves out. We take its assets.

- **Guns in the hand**: `SK_Pistol` and `SK_Rifle` (Lyra paths), shots and flash from their `Muzzle` socket,
  visible only when drawn. Placement: the player's `weapon_r` socket when it exists, else `hand_r` with
  `AttachOffset` (set from the script's report).
- **Animations**: the Lyra montages (Fire, Reload, Equip, DryFire for both weapons) and the aim poses
  `MM_*_Idle_ADS` are on the UE5 Mannequin skeleton; the player is a UEFN Mannequin. The script
  `tools/combat/unreal/lyra_weapons_setup.py` (editor, Python) retargets them into `/Game/Combat/Weapons/Anim/`
  (suffix `_UEFN`), lists the slots in the player's animation blueprints, says whether `weapon_r` exists, and
  writes the `DefaultGame.ini` lines matching what really exists (`Saved/GTPCombat/lyra-weapons-setup.txt`).
- **Slots**: Lyra plays Fire in `FullBodyAdditivePreAim` and the rest in `UpperBody`. If the player's animation
  blueprint lacks them, a clip can force its slot (`Clips=(…,Slot="DefaultSlot")`); an additive animation never
  plays in a non-additive slot. The aim pose (`_AimLoop`) is held for the whole aim, in its slot. Without an
  upper-body slot it stays off: that is the main blocker, lifted by a change to the animation blueprint
  (`UpperBody` slot + AimOffset), a Content asset.
- **Impacts**: `NS_ImpactConcrete` and `NS_ImpactGlass` (if they do not depend on Lyra's data channels), bullet
  hole decals: ours (`M_GTP_BulletHole`, made by `make_blood_material.py`) and Lyra's on glass. 24 at most, 30 s,
  attached to what was hit, warmed up at load.
- **Sounds**: Lyra's fire MetaSounds (`MSS_Weapons_Pistol_Fire`, `MSS_Weapons_Rifle_Fire`) and the dry click are
  offered to the audio thread, which owns combat sound playback.
- **Values**: Lyra's readable multipliers (aim 0.65; crouch 0.6 to 0.65; jump 1.25 to 1.6) are close to ours;
  Lyra's fire rate, magazine, reload and damage cannot be read from Python, ours stay those of the table above.

### Disarming and pickups (night of 13/11)

- **Who drops**: a non-player body that holds ammunition drops its gun when it dies, or when it takes a heavy
  blow or a takedown with its gun drawn (`GTPPickup::Disarms`). A disarmed officer keeps the weapon component but
  has nothing left (`HasAmmo()` false): the police thread switches it to melee or arrest. A gun already dropped
  never drops twice.
- **What lies on the ground**: `AGTPWeaponPickup`, the gun's mesh (or a small dark box when the mesh is missing)
  turning slowly, with its magazine plus half of its reserve, at least 6 rounds and at most two magazines
  (`GTPPickup::DropRounds`). Six on the ground at most (`MaxPickups`, the oldest goes), 60 s each
  (`PickupLifeSeconds`).
- **Picking up**: walking over it, or driving over it (the driver's weapon, `FindHeld`). A weapon the player
  lacks is added with those rounds as reserve (the carbine taken from an officer); otherwise the rounds go to
  its reserve up to the maximum. Full: the pickup stays.
- **Crowd and shots**: every shot heard (`UGTPCombatAudio::PlayShot` → `UGTPAudioWorld::OnLoudSound`) scares the
  crowd within `ShotScareRadius`, and the threat system makes pedestrians and traffic flee. With `-Audio=0`
  only the threat system remains: no broadcast of loud sounds.
- **Lyra sounds**: `lyra_weapons_setup.py` also lists the full paths of the fire and dry fire sounds found after
  the migration, for the audio settings.

### Upper body and retarget (13/11, after the migration)

- **First run on the PC**: the Lyra assets are there, the retarget was blocked: no UEFN IK rig at the sample's
  path and no Lyra mannequin mesh. The script now builds its own retargeter (`RTG_GTP_UE5_to_UEFN`) from the
  first IK rigs found (target: the pedestrians' `IK_SKM_UEFN_Mannequin` when the sample's is missing), maps the
  chains by name (the method `create_pedestrian_retargeter.py` proved on 5.8), never reuses another thread's
  retargeter, takes Lyra's `SKM_Manny` as source mesh (or any mesh on the animations' skeleton), and calls the
  5.8 batch retarget with keywords (`target_path`).
- **Upper body only**: the player's blueprint (`SandboxCharacter_CMC_ABP`) has only `DefaultSlot`. Clips played
  in a slot go through a blend profile made at load from the player's skeleton, in WeightFactor mode (`UpperBodyRoot`,
  `spine_01` and its children weigh 1, every other bone 0; a BlendMask profile asserts in a montage slot in 5.8). Measured on candidate 32: this
  profile only shapes the blend in and out; at full weight the clip plays on the whole body (with `UpperBodyRoot`
  set to `spine_03` instead of `spine_01` the pose is identical to the centimetre). A real upper-body layer needs a
  layered blend in the player's animation blueprint. Without the bone, or if the mask cannot be made, clips play on the full body as before (logged once).
- **Upper-body layer in the player's blueprint (14/11, to run on the PC)**: `tools/combat/unreal/player_upper_body_layer.py`
  (editor, Python) calls `UGTPAnimGraphTools::AddUpperBodyLayer` (editor-only C++ of the game module) on the anim
  blueprint of `PlayerPawnClass`'s mesh: at the end of its AnimGraph the final pose is cached, then a Layered blend
  per bone from `spine_01` (rotations blended in mesh space) takes the base from the cache and the upper body from a
  new `UpperBody` slot fed by the same cache. With no montage in that slot the pose is unchanged. The slot name is
  registered on the skeleton; the script first copies both `.uasset` files to `Saved/GTPCombat/backup/` (the
  first copy is kept: it is the original), saves only if the blueprint compiles, and does nothing the second time.
  These are Epic's sample assets, out of Git: each machine's copy of the project needs the run. The weapon then
  plays the clips set for `DefaultSlot` in `UpperBody` (`UpperBodySlot`) as soon as the blueprint runs that slot
  (its node weight is above 0), without the blend profile: the legs and the pelvis keep the locomotion. The log
  says once `weapon: full-pose clips play in slot …` and the hand probe adds the layer's node weight. A montage
  that is additive in a non-additive slot is never played (Lyra's Fire stays in `FullBodyAdditivePreAim`).
- **Is the retargeted clip itself low?** `tools/combat/unreal/check_weapon_clip_pelvis.py` (editor, read only)
  compares, for every `_UEFN` sequence and its Lyra source, the root, pelvis and head heights in component space at
  frame 0 and mid-clip with each skeleton's reference pose, and dumps every op of `RTG_GTP_UE5_to_UEFN` with its
  settings. `lyra_weapons_setup.py` sets no pelvis translation mode: it adds the default ops and auto-aligns the
  bones, so the 5.8 defaults of its pelvis op apply (values not read yet: the report gives them).
- **Measured on the PC (candidate 32, 14/11)**: the layer is in the blueprint (`ok …, status 3`, backups made), the
  weapon plays in `UpperBody` (slot weight 1.00, node weight 1.00), and while aiming the pawn's pelvis stays at
  +3 cm (it was -62), the head at 61 cm, the left foot 7 cm above the ground; whole-body capture: standing upright,
  both hands in front of the face, gun forward. The pelvis check found the cause of the drop: every `_UEFN` clip has
  its root bone raised to 93.6 cm and its pelvis put back under it (component-space pelvis right, 97 to 98 % of
  standing), while the Lyra sources have their root at 0. The retargeter's Root Motion op had `SourceRoot=pelvis`
  with `RootHeightSource=CopyHeightFromSource`; a montage that locks the root drops such a body by about 90 cm.
  `lyra_weapons_setup.py` now sets that op's `SourceRoot` to the source's `root` bone (existing retargeter too),
  retargets every clip again over the old ones when it changed something (`GTP_RETARGET_AGAIN=1` forces it), and
  reports `root check …` for both aim poses (root expected at 0). First try on the PC: the op controller's
  `set_settings` did not keep the bone (`pelvis -> pelvis`, clips unchanged). The bone is now set in the asset
  itself by `UGTPAnimGraphTools::SetRetargetSourceRoot` (editor-only C++, reflection on the retargeter's ops, as the
  details panel does), read again through the op controller, and an unchanged bone is reported `BLOCKED`.
- **Clips**: full-pose Lyra actions (`MM_*_Equip`, `_Reload`, `_DryFire`, `_Idle_ADS`) in `DefaultSlot`. Lyra's
  Fire exists only as an additive: it waits for an additive slot in the player's blueprint, the camera kick and
  the flash carry the shot until then.
- **Nicolito, the player (MetaHuman visual)**: the gun goes in the hand that shows. When the pawn's own mesh is hidden and the
  visual's body hangs from it, the gun is attached to the body's `hand_r`, placed each frame at the grip of the
  pawn's `weapon_r` moved by the gap between the two hands (right orientation whatever the body's bone axes);
  otherwise on the pawn's `weapon_r`. With `-PlayerVisualBaked`, drawing a weapon puts the body back on the runtime
  retarget (it follows the pawn, weapon clips included) and holstering returns it to the baked clips. The default
  visual is a MetaHuman (`PlayerVisualClass` in `DefaultGame.ini`, runtime retarget with `RTG_UEFNped_to_Metahuman_Fixed`, made by `tools/character/fix_player_retargeter.py`;
  Nicolito since 2026-11-16, `BP_Nicolito_Full` made by `tools/character/create_nicolito_visual.py` from City
  Sample's crowd, head m_004, light skin, PulledBack hair, crowd garments; `-PlayerVisual=/Game/MetaHumans/Kellan/BP_Kellan.BP_Kellan_C`
  brings back the Game Animation Sample's Kellan, who stood in until then;
  `bPlayerVisualBaked=True` there or `-PlayerVisualBaked` switches to the baked clips); `-PlayerVisual=` (empty)
  shows the mannequin for weapon tests.
- **Test benches**: `-CombatBench=1` fires every 0.45 s standing, shoulder aim held (aim pose, aim camera);
  `-CombatBench=2` walks a slow circle (half speed, 15 degrees a second) and fires from the hip, so the wide camera
  shows the legs walking while the reload plays on the upper body.
- **Ammunition into an empty gun (2026-11-19)**: rounds given to an empty gun (`AddAmmo`: a pickup, the re-arm of
  `-GTARun` after an arrest) now load it, at once if the gun is out, else when it is drawn. Gates 46 to 49 showed
  `0 / 36` in red: the walk-armed step of `-GTARun` gave 36 rounds to the reserve without a reload, and the magazine
  stayed empty until a shot started the automatic reload.
- **Aim pose held (fix of 13/11 night)**: the capture of candidate 27 showed no aim pose. Every clip played as a
  montage ended the aim pose: Lyra's Fire montage (same montage group) at every shot, the reload and the draw in
  `DefaultSlot`, and nothing started it again. Fire now plays without stopping the other montages, and while the
  aim lasts the aim pose comes back as soon as its slot is free again (checked at most every 0.3 s). The player's
  log says `weapon: aim pose … playing` when it starts, and every 2 s with a gun out `weapon: hand probe (aim|hip)`:
  slot active, montage weight, and where the hands are from the head (`hand_r` height, reach forward and side,
  `hand_l` height) on the pawn and on the visible body, then `weapon: frame probe`: both heads' height above the
  capsule centre and the camera's place (up, behind, right, pitch, field of view): a raised hand well ahead of the head is an aim, a hand far
  below and level with the body is not. Measured on candidate 28b: the pose plays on the pawn (hand 12 cm under the
  head, 43 cm ahead) but not on the MetaHuman body (53 cm under, 3 cm behind): the runtime retarget does not carry
  it, under investigation: `tools/combat/unreal/player_visual_retarget.py` dumps the retargeters in use (ops, chain
  mapping, arm settings, the MetaHuman rig's IK goals) without changing them, and builds our own
  `RTG_GTP_UEFN_to_MetaHuman` to try with `-PlayerVisualRetargeter=`.
- **The MetaHuman body stays in its reference pose (candidate 30, 14/11)**: both of its hands sit 53 cm under the
  head, the right one 55 cm to the side, walking or aiming: the MetaHuman's A pose. With our single-stack
  retargeter the numbers are the same to the centimetre as with the pedestrians' one (whose ops are stacked three
  times by repeated runs of its script), so the retargeter is not what the body evaluates. The game mode now
  re-initialises the body's blueprint once and then points its retarget nodes, the variables bound to their pins
  and any retargeter variable of the visual's actor at the pawn's mesh and the retargeter, with no re-initialisation
  after (the blueprint's own initialisation could put the sample's values back). Its log says how many settings the
  initialisation undid, and every 2 s `body retarget probe` prints what the blueprint holds and sets again anything
  its graph put back. Result on candidate 31: the body follows at last (aiming, its right hand is 12 cm under the
  head and 43 cm ahead, as on the pawn), with no IK rig warning. The blueprint still put Epic's
  `RTG_UEFN_to_Metahuman_nrw` (no source rig) back twice in 349 s: the retarget is now checked four times a
  second, silently unless something had changed (`body retarget: N setting(s) put back`).
- **Aiming lowers the head (candidate 31)**: the head goes from 62 cm above the capsule centre to -4 when aiming,
  so the aim camera, framed for a standing head, shows only the back of it at the bottom of the image while the
  two-handed pistol pose itself is right. `weapon: frame probe` now adds the pelvis height and the spine's lean
  (forward, right) to tell a bent spine from a crouch before the camera or the upper-body mask changes.
  Candidate 32: the pawn's pelvis drops from 3 to -62 cm with the spine nearly upright (7 degrees): the Lyra pistol
  aim pose, played on the whole body, lowers the hips by 65 cm. The aim camera now follows the head's height
  (`bAimFollowsHead`, at most 90 cm down and 30 cm up), so the head and the gun stay in frame whatever the pose;
  the frame probe adds the left foot's height above the ground, and `-NoAimFraming` keeps the wide framing while
  aiming, to see the whole body and tell a crouch from a pose sunk into the ground.
- **Who is aimed at (fix of 13/11 night)**: the player on foot reports the threat from the eyes to what the reticle
  covers (the view's line to the first obstacle), as he shoots from the view, no longer from the muzzle. The
  muzzle sits in the visible body's hand: with that hand down at the hip, a pedestrian 2 m away fell outside the 12
  degree cone and nobody reacted (the hold-up step of `-GTARun` failed at 226 cm, passed at 498 cm). Drive-by keeps
  the muzzle. The hold-up step of `-GTARun` puts the view on the point the pedestrian's fear tests, as a player
  puts the reticle on someone.
- **The reticle on a person (14/11)**: `-GTARun` on candidate 32 aimed at a pedestrian 126 cm away and every
  pedestrian was 17.7 degrees or more off the aim. Pedestrians have no collision for traces, so the view's line went
  through the person under the reticle and hit what stood behind; seen from the eyes, with the camera over the
  shoulder 52 cm to the right, that point is beside the person (17 to 24 degrees at 1.3 m). The reticle now looks
  for the person it covers (`FindReticleTarget`: the nearest living body whose axis, a character's capsule or a
  pedestrian from the feet up `BodyHeightCm`, passes within `ReticleBodyRadiusCm` of the view's line, before the
  first obstacle) and the aim goes from the eyes to the middle of that body. The log says `weapon: reticle on …`
  when that person changes. `FindAimTarget` (armed threat for the police, aim assist) measures its cone to the
  point of the body's axis nearest to the aim line instead of the chest: up close the chest is far in degrees from
  a gun held on the person. The Pedestrians side widened its cone up close the same night; both hold together.

## The dead player falls (2026-12-24)

Pictures of the activity test: "You died", and the hero standing next to his car, his health at zero. The body was dropped by what hits it (a bullet, a car, a hard landing); a death by the health alone (a punch from a driver or a passer-by, a light landing, the lethal blow of the tests) left him on his feet for the 6 s before the respawn. `UGTPCombatSubsystem::DropDeadPlayer` now drops him on the next frame when nothing else did, whatever the number of bodies already falling. And a dead character whose physics stops keeps its pose: the animation took it back, and it stood up again. In the log: `combat: the dead player falls where he stood` (or `falls with what killed him`). `-MissionTest` measures it: `death FAILED: dead on his feet` when his pelvis is over 75 cm from the street two seconds after.

The screen says it since 24/12: "You died" from 1.8 s after the fall until he is back, then for 5 s "You start again
from: <street>" (the nearest named street of the map, within 60 m; the starting point when none). An activity lost by the
death keeps its own card, alone. Not played when written.

## Punches can be seen (2026-12-24)

Three sequences on the player's skeleton, played in the upper-body layer in the order of the combo. Their paths, the moment the fist arrives (`HitSeconds`), their speed and the time from the click to the blow are in `[/Script/GranTheftPraline.GTPCombatMeleeComponent]` of `DefaultGame.ini`; the clip starts so that the fist arrives when the blow lands. A driver who fights back makes the same gesture. A missing clip never stops the blow. The help names the punch only when a clip is there and the guard only when its pose is. The guard (right button) is one moment of a clip, held (`GuardClip`, `GuardSeconds`: the fists up at the end of the first punch); a blow takes the arms over, the guard comes back after it. Log: "melee: guard up". Not played when written. Log: "melee: 3 of 3 punches loaded", "melee: punch N played", "melee: punch N seen" (the gap between the fist and the blow).

## The barrel points where he looks (2026-12-24)

The carbine was held across the view, muzzle to the left; the pistol was right. Both meshes are made alike (grip at the origin, barrel along +Y): the hand is the cause. On the player's skeleton the gun bone (`weapon_r`) rests with the barrel across the fingers (90 degrees, measured on `SKM_UEFN_Mannequin`); the pistol clips move that bone, the rifle ones leave it at rest. The carbine now gets its quarter turn from `GunTurns` in `[/Script/GranTheftPraline.GTPWeaponComponent]` of `DefaultGame.ini`, with a shift per weapon in `GunShifts` (pistol first, then carbine). On the command line: `-PistolTurn=P,Y,R -CarbineTurn=P,Y,R -PistolShift=X,Y,Z -CarbineShift=X,Y,Z`. While the player aims on foot, and for the half second after a carbine shot from the hip, the barrel is brought onto the view itself, up and down included; the turn then only shows with the gun lowered. `-GunStraight=0` leaves it as the clips and the turn hold it. Log, every 2 s while aiming: "weapon: barrel N degrees off the view", with the distance from the left wrist to the gun's line. Not seen in the game when written.

## Bullets hit people (2026-12-24)

No bullet had ever hit anybody on his feet: 1,907 shots by officers in the logs kept, 1,190 of them from under 5 m, and not one hit on the player; the player's gun did no better. The trace of a bullet uses the channel of the camera and of sight, a character's capsule ignores it, and a passer-by has no collision at all. That channel stays as it is, for the camera, the reticle and the officers' sight. The bullet now looks for people itself, by their shape (`GTPBulletBody.h`: legs, trunk, head on the body's axis; `UGTPCombatSubsystem::FindBulletBody`), between the muzzle and the first thing the trace meets: cover stops it.

- The player's bullets hit officers, staff and passers-by, on the leg, the trunk or the head. A passer-by shot down falls as he does under a car (`AGTPPedestrian::StartRagdoll`: the crowd knows that fall), and his body goes back to the pool healed and clean (`ForgetBody`). The far silhouettes of the crowd have no body: nothing hits them.
- The officers' bullets hit the player only. In his car the metal stops them; one that goes on through his body leaves him a third of its damage, and never takes his last 10 points.
- **Dosage**: the player takes 30 % of a bullet (45 before); officers shoot wider at somebody who runs (twice) and close by (`GTPPoliceTactics::TargetSpread`), 0.7 s apart at least, 0.8 s after getting out at the earliest. No shot at one star. Worked out by `tools/combat/bullet_body_test.cpp`, not played: standing in the open at 15 m from two officers, 36 s in the worst fight of twenty; if they run up to 2 m, 16 s; four stars and three officers, 8 s; five stars, 5 s. Running, about twice as long.
- **Seen**: blood, a red arc in the middle of the screen on the side the shot came from, the ring of health, at the wheel too.
- **Log**, every 10 s of fire: `police: 14 shots at the player, 5 on him (0 through his car), 29 damage, health 71 %`. `-PoliceBullets=0`: the officers' bullets go through him, as before. `-BulletsHitPeople=0`: everybody's.

## Fists meet people (2026-12-25)

No fist had ever met a passer-by: 292 blows in the logs of one evening's tests, all in the air. The search asked the collision for bodies, and a passer-by has none (nor had he for the bullets, above). `FindStrikeTarget` now also looks at the passers-by by their place: 140 cm from middle to middle, 55 degrees on either side of the way the hero faces, feet within 90 cm of his in height, nothing solid of the town between the two chests; the nearest one takes it. The hidden, the fallen and the dead are left out. The crowd already knew what to do with a blow (`OnBlow`): it had never been told of one.

- A takedown from behind has no clip of its own: the person fell before anybody had moved. The heavy blow is played and the fall comes when the fist lands.
- The push of a blow is level; it pointed at the ground for a passer-by.
- **Log**, a line a blow: "melee: X hits Y from 96 cm, 12 degrees off: light blow, 8 damage, health left 92", or "melee: blow of X meets nobody; nearest passer-by 210 cm away, 80 degrees off".
- `-FistsHitPeople=0`: characters only, as before. Not compiled nor played when written.

## A blow given at a run (2026-12-25)

Filmed: at a run one blow took 99 of 100 points and laid the person down, two times out of three. It was the takedown from behind: a passer-by walks on, his back to who runs up to him, and has noticed nothing. Now who comes faster than 300 cm/s takes nobody by surprise (`GTPMelee::CanTakedown`): walking up to somebody from behind still knocks him out, running up to him gives a blow with his weight behind it, up to 9 points more at 450 cm/s (`DamageAtSpeed`): 17 instead of 8, enough to stagger and to bend him as a heavy blow does, not to lay him down. The third of a combo lays him down as before. The body never took a car for the cause: its log wrote "car at 17 km/h" for the push of the blow itself; it says "no car, pushed at" now. `-RunningBlows=0`: as before. Neither compiled nor seen in the game when written.

## The blow goes to somebody (2026-12-25)

Read in the logs of four films, nearly all at a run: 219 blows met nobody, 5 landed. In 189 of the misses there was nobody within 2.5 m; in the 30 others the person was a step too far, beside him or already behind: at 500 cm/s he goes a metre between the click and the blow. From the click to the blow the player now turns to the nearest person his step can reach, and takes that step (`GTPMelee::FAid`, `ChooseAid`, `StepAid`): up to 100 degrees off the way he faces (150 for the one he has just been hitting), 205 cm away when he stands, 245 at a run, ahead rather than beside, nothing solid in between. He stops 80 cm from the person. The blow is judged as before, so whoever moves away is missed; and the step adds no weight to the blow. Only the player, on foot, on the ground. In the model (people all around, walking any way, within reach of the step): 94 to 96 blows land in 100 instead of 31 standing, 28 walking, 14 at a run.

- **Log**: "melee: blow aided to X, 182 cm away, 40 degrees off, at 500 cm/s", then the line of the blow.
- `-FistsAid=0`: as before. Neither compiled nor played when written.

## A blow keeps clear of the walls (2026-12-25)

Filmed: along a shop front, the player's arm went through it at every blow. The hand goes 76 cm ahead of him, and his capsule lets him stand at 35 cm from a wall. From the click until his arm is back he now looks for a wall in five directions, ahead and to both sides (`GTPMelee::FWallRoom`, `StepOffWalls`), and is taken off it, by the movement component, as far as his arm is long: 90 cm ahead, 58 to the sides, at 420 cm/s at most. Nothing changes along the wall: he runs on. Only the player, on foot, on the ground. In the model (any facing, 35 to 120 cm from the wall, standing, walking, running along it or into it, 30 to 144 images a second) the arm goes 2 cm in at most, instead of 52.

- **Log**: "melee: a wall was 40 cm too near for the blow, he was taken off it".
- `-FistsWallRoom=0`: as before. Neither compiled nor played when written.

## The fists tried by themselves (2026-12-25)

`-Pedestrians=mass -PunchTest` tries the hero's fists on the passers-by without anybody at the keyboard (`GTPPunchTest.h`), 12 s after the start (`-PunchTestAfter=<seconds>`), seen from the side. Each case makes its own scene: the nearest place of a walkway, up to 55 m away, with room for two and for the camera on level ground; somebody near is brought there, whatever he was at, the hero is put at 90 cm from him, the others within 3.5 m are put elsewhere out of sight. That person stands and looks one way until the blows are given (the first version waited for somebody alone on a sidewalk and found nobody in 90 s: rue de la République is a pedestrian street, which it left out):

1. face to face, a combo of three blows: he falls at the third, not before;
2. from behind, one blow: he falls;
3. somebody given a bold nature (`GTPNature::OwnWith`), one light blow: his fist meets the hero within 14 s.

The one of the first case is held in place through the three blows: in the game a timid one runs after the first. The one of the third is let go as soon as he is hit. The keys and the mouse do nothing, the arrest is off and the level cleared meanwhile. Log: "PunchTest case N (what): ok: ..." or "FAILED: ..." with the blows, their damage, the distance and what he does, then "PunchTest: PASS (3 of 3)" or "FAIL". `-PunchTestQuit` leaves the game after it. With `-FistsHitPeople=0` all three must fail, with `-CrowdHitBack=0` the third. Not compiled nor run when written.

## Punching on the run (2026-12-25)

Films of 25 December: running, the hero dived to his left, head towards the ground, between two blows. That is the swing of the second punch, made for a man who stands and goes down on his legs. Only the back and the arms of a punch are played, over legs that keep running.

- On the run every vertebra, the neck and the head stay within 15 degrees of upright (`PunchLeanMostDeg`), and keep the way the punch turns them. The arms follow the chest but for the first 20 degrees: the fist lands within 5 cm of where it did in the check (`GTPPunchPose.h`, `tools/combat/punch_pose_test.cpp`). The legs are not touched, nor is the speed.
- Nothing changes under 120 cm/s, everything counts from 280. The guard held on the run is kept upright too. The player only.
- **Log**, after each blow or combo on the run: "melee: arms of a punch on the run, 500 cm/s: back 70 degrees off upright at most in the clip, 15 shown".
- `-PunchUpright=0`: the clips as they are, as before; the line above is still written. Not compiled nor played when written.
