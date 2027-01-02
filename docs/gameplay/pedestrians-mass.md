# Pedestrians on Mass (GTPMass module)

## First module: the crowd (GTPMass, `-Pedestrians=mass`)

`GTPCrowd.h/.cpp`: `UGTPCrowdSubsystem` loads the walkway graph, creates `CrowdCount` (300, `-PedMass=N`) Mass entities
(`FGTPCrowdWalkerFragment` = the engine-free `GTPWalk::FWalker` of the legacy system, `FGTPCrowdLookFragment`,
`FGTPCrowdTag`) and the instanced far meshes (a man and a woman, else the stand-in `CrowdMesh`).
`UGTPCrowdMoveProcessor` walks them (same `GTPWalk::Step`) and puts those left behind back around the player;
`UGTPCrowdRepresentationProcessor` writes the instance transforms. `-Pedestrians=legacy` or a number keeps the legacy system.
Next: near people swapped for the pooled `AGTPPedestrian` (panic, hands up, ragdoll bridge), crossings with the lights, ZoneGraph lanes instead of the walkway graph.

**Default (feat/mass-default):** with no argument the Mass crowd is the pedestrian system; `-Pedestrians=legacy` (profile density)
or `-Pedestrians=N` brings the legacy system back. The Mass crowd does what the legacy one does for panic spreading, gawking at
an accident, flight from a shot, hands up under a threat and ragdoll under the player's vehicle; its density is 300 people with 24 full
characters near the player (`CrowdCount`, `NearCount` in `[/Script/GTPMass.GTPCrowdSubsystem]`).

## Crossings with MassTraffic cars (`-CrowdCrossingWait=0` to switch off)

Until candidate 57 the crowd crossed one by one whatever the cars did (`GTPWalk::Step` with `bCrossingUnsafe` always false),
and each person on a crossing is an obstacle the MassTraffic cars brake for: with a steady flow of people the car at the head of a
queue never left (queues held up to 250 s at gate 57). Since candidate 58:

- **What a car is to a crossing** (`GTPWalk::LookAtCar`, engine-free): only a car whose line goes over the crossing counts, not one
  that drives along it or passes in the next street. It is *near* when its front is within 12 m of the crossing, stopped or not, and
  *dangerous* when it will be on it within 3 s at its speed, or rolls over it. The subsystem looks four times a second at the driving
  MassTraffic cars around the player (`GTPMassTrafficCars::Find`) and at the car the player drives.
- **In groups, as at a pedestrian light.** With a car near, people step off the kerb only during the first `CrossingWalkSeconds` (8)
  of every `CrossingCycleSeconds` (30); each crossing has its own clock. The car gets through between two groups. With a
  dangerous car they wait whatever the clock says. With no car in sight they cross at once, as before.
- **Nobody is stuck, on either side.** Who waits at the kerb is not an obstacle for the cars (no `FMassTrafficObstacleTag` until they
  step off), so a car never waits for somebody who waits for it. Nobody waits longer than `CrossingWaitMaxSeconds` (45): after
  that they cross and the cars brake. Those who wait stand apart, see below.
- **Each his place on the pavement** (2026-12-24, `-CrowdWaitRoom=0` to switch off). At the corner of rue Édouard-Herriot and rue des
  Archers about ten people touched one another in the middle of the road: in the data a pedestrian street ends on the axis of the next
  one, and all of them waited on that one point (the sideways offset is nil at the end of a walkway). The kerb is now where the pavement
  of the next street is met (`GTPWalk::FindKerbs`), the crossing is chosen before he gets there (`LookAhead`), and everybody takes a
  place (`FWaitRoom`): three rows, one to four abreast depending on the width. When all are taken people go another way. On the real
  walkways with cars always near: 72 % of those who wait had another under 45 cm away, 5 % now. Log: `crowd: waiting at crossings: N
  now, N at once at most, N sent another way for want of a place`.
- **The log line, every 10 s:** `crowd: crossings: N waiting at the kerb (longest wait now N s), N on a crossing; since the start:
  most waiting at once N, longest wait N s, N stepped off after the longest wait allowed (45 s); cars: N seen, N of the N crossings
  around have one near (N dangerous)`. A good run has people waiting whenever a crossing has a car near, a longest wait under
  about 25 s, and nobody (or almost) stepping off after the longest wait allowed. `cars: 0 seen (no MassTraffic cars to ask for)` means
  the map has no MassTraffic cars: nobody waits.
- **Checked offline** (`python3 tools/pedestrians/check_walk_logic.py`): one person every 2 s for 300 s at a crossing where a car
  waits. One by one, the crossing is never free. In groups it is free 62 % of the time, never busy more than 11 s in a row, the
  longest wait is 21 s and as many people get across. Twelve cars are read (stopped before it, coming fast, past it, in the next
  street, along it). **Not proven in the game**: that the queues of gate 57 drain.

## Hair of the assembled characters (`-CrowdHair=0` for none, `-CrowdGrooms=0` for no groom)

Until candidate 63 every passer-by was bald (video of gate 59). Not a cook problem: City Sample's crowd heads have no
hair of their own, its character code adds it (a groom bound to the face, and a baked texture painted on the scalp), and
our assembly (`UGTPCrowdSubsystem::DressFromCitySample`) gave none.

Since candidate 64 the crowd wears City Sample's own hair, the way City Sample puts it on (`FindHair`, `GiveHair`,
`AGTPPedestrian::SetGroom`, `SetHair`, `SetHairNear`):

- **What the project holds is asked of the asset registry** under `CrowdCharacterRoot`: the grooms
  (`Hair_<size>_<style>`), their hair cards (`…_CardsMesh_Group0_LOD0` to `LOD4`), the bindings Epic made of every groom
  for every face (`<sex>/GroomBindings/GB_<face mesh>_<groom>`), the hair meshes shown from a distance
  (`…_Helmet_LOD5`, `…_Mesh_LOD5`), the baked scalp textures (`…_baked`) and the baked eyebrows (`Eyebrows_*_baked`).
  The hair is drawn where the head is in the same frame (`r.HairStrands.SwapType=3` in `DefaultEngine.ini`): the engine's
  default (2) reads the place of the head when the groom ticks, before the crowd is moved, so walkers wore their hair one
  frame behind them (woman with half a bare skull, visit of 23 December; read in the engine, to be judged on pictures).
  The style named in `CrowdHairKeptForPlayer` (`PulledBack`) is left to the player.
- **Near the player, the groom**: a groom component on the face, with the binding of that groom for that face and the
  groom the binding names (two heads of the pack can have a groom of the same name; a binding holds only on its own).
  As hair cards (`bCrowdGroomCards`, the component's `bUseCards`), and only the grooms that have cards: strands cost
  several times more. The component's class and properties are reached by name, as for the player's grooms: the
  HairStrands plugin is not a dependency of the modules. It shows and ticks within `CrowdGroomDistance` (20 m) of the
  player only: a groom's tick is its game-thread cost (measured on the player's), so that distance is the lever if the
  frame time rises.
  It hangs from the face's `head` bone, put back by the inverse of the bone's reference pose. City Sample's grooms follow
  the skin of the face on levels 0 to 3 only (`Skinning`); on levels 4 to 7 (`Rigid`, from about ten metres) the engine
  draws the hair where its component is. Until 2026-12-23 the component hung from the face itself: past ten metres the
  hair stayed where the head is in the reference pose, behind a head that leans forward. The component's own
  `AttachmentName` is left empty: it would shrink the bounds to the hair and bring the coarse levels nearer.
- **Further away, the far hair mesh** of the style on the head: a static mesh is fixed to the `head` bone, put back by
  the inverse of that bone's reference pose; a skeletal one follows the body's pose like a garment.
  **The inverse alone is right only on a body as broad as it is tall** (`GTPBoneHang.h`, `-CrowdHairOnHead=0`). The engine
  multiplies scales axis by axis, each in its own space, and the first axis of the head bone points up: the way from the
  head to the feet took the width of the body, the head its height. Somebody 8 % narrower wore his hair 13 cm over his
  skull, as a bun; somebody 4 % broader 6 cm too low, a band over his eyes, from ten metres on (film of 2026-12-26). The
  place is now worked out for the size of the body, again each time it changes (`SetSize`), for the groom too. Log:
  `crowd: hair on the head: for the width of the bodies it was up to N cm off`. Not compiled nor seen when written.
- **Under both, painted on the face**: on every material of the face that has the head material's `HairAttributeMap`, a
  dynamic instance takes the baked texture of the style, baked eyebrows (`EyebrowsAttributeMap`) and
  `ShowBakedGroomTextures` (only a texture of the same kind as the one it replaces, virtual or not). A style without a
  baked texture takes a short hair that covers most of the skull (`Coil` for women, `AfroFade` for men): a groom drawn
  rigid keeps the shape of the head it was made on, and another head came through it, half bare (2026-12-23).
- **Colours**: one melanin and one redness per person, dark more often than fair, on the head material and on the
  scalars of the hair materials whose name contains `Melanin` or `Redness`. `CrowdBaldShare` (0.03) of the men keep a
  bare scalp.
- **Log**: at the first person dressed, `crowd hair: men: N styles in the project under …: AfroFade (groom yes, cards
  yes, bindings 3, far mesh yes, painted yes), …`, the same for women (`NONE, they stay bald` when the project has
  nothing) and `crowd hair: N groom bindings and N baked eyebrows in the project; …`; once per face and style,
  `crowd hair: face m_001_nrw_FaceMesh, style AfroFade: groom …, binding …, cards asked for (bUseCards)` or `…: NO GROOM
  on this head`; once per material, `crowd hair: face slot N <material>: HairAttributeMap was …, set to …; eyebrows …`
  and `crowd hair: groom … slot N material …, its scalars: …`; `crowd hair: NO material of the face … has a
  HairAttributeMap texture: …`; every 10 s, `crowd: dressed N times: groom on the head N (not made N), far hair mesh N,
  hair painted on the scalp N, eyebrows painted N, left bald N, no head material that takes hair N; grooms shown now N
  (most at once N); without a top N, without trousers or a skirt N, without shoes N (women N), without a face N`.
- **What to copy** (assets outside Git, editor closed, City Sample read only), as for Nicolito's hair: by the inventory of 14 November the
  project has one groom (the player's) and two baked scalp textures, so without the copy the crowd only gets a painted
  scalp. `GTP_CROWD_HAIR=1` with `tools/character/crowd_hair_deps.py` lists what is missing: the 27 bindings of the
  nine grooms with cards for the faces 001 to 003 of each sex (the grooms and their cards follow at the next run, as
  what the bindings depend on), the nine far meshes, five baked textures and every garment mesh the code asks for;
  `tools/vehicles/copy_citysample_content.py --list Saved/CitySampleCopy/missing.txt` copies them (`--dry-run` first,
  for the size); run both again until only garments City Sample does not have remain ("nothing matches").
- **Not proven**: anything in the game. Not known from here: whether a groom binds on a face held at its level 4 and
  following the body's pose, what 24 grooms as cards cost, whether the far meshes are static or skeletal and how they
  sit on each head, whether the face at level 4 has a material with `HairAttributeMap`. The lines above answer each.

**A groom made in game asks for its pipeline states before it registers (candidate 67).** With the hair copied to
the PC (gate 65: 6 styles for the men, 5 for the women, 31 bindings found), every run that put a groom on a near
character raised one handled ensure, about 36 `Error` lines, and failed the gate's "0 error" rule: `PSOPrecache.cpp`,
`!IsComponentPSOPrecachingEnabled() || bPSOPrecacheCalled`, under `AGTPPedestrian::SetGroom`. The engine's groom
component only asks for its pipeline states when it is loaded from disk (its `PostLoad`); one made with `NewObject`
reached `CreateSceneProxy` without having asked. `SetGroom` now calls `PrecachePSOs` on the component once the groom,
the binding and the cards are set and before `RegisterComponent`, as the engine does itself for a skinned mesh. The
line `crowd hair: face …` ends with "pipeline states asked for before it registered". **Not proven**: nothing compiled;
expected at the next gate, no `PSOPrecache` ensure in any run.

**Shoes.** A top, trousers or a skirt and shoes are loaded for everybody (`LoadAny`, the first mesh of the list the
project has). At gate 55 the man held up at 3 m wears tan leather shoes (`gtarun-aim.jpg`); from 10 m in the video of
gate 59 the same shoes read as bare feet. For the women nothing shows it: the materials listed at gate 36 had none for
her shoes. The log now says it: `crowd: garments of the first man|woman: top …, bottom …, shoes …` (`NONE: … barefoot`
when the project has none of the meshes), and the script above lists the shoe meshes present and brings the missing.

The far crowd (beige figures beyond the near characters) was another matter: see the next section.

## Distant people are dressed and walk (`-CrowdFar=still` for the stand-in of before)

Everybody beyond the 36 near characters was one still mesh, `CrowdMesh`, baked from the mannequin: naked, beige by day,
white in the headlights at night, sliding along the pavement with no step. Now each is a man or a woman of City
Sample's far crowd (`FarManMesh`, `FarWomanMesh`: `Crowd/VAT/Meshes/SM_{m,f}_tal_nrw_combined`, 2,044 triangles, one
material).

- **Nothing to bake.** Their material moves the body from two textures, one row per frame. City Sample's textures
  already hold two loops, read on the files: frames 0 to 319 standing, 320 to 429 walking (three strides, the loop
  closes). Measured on the baked feet, that walk goes at 112 cm/s (`FarWalkSpeed`).
- **Five numbers per person** (`GTPFarPeople.h`, engine-free), in the order the material reads them: first frame,
  number of frames, rate, looping, start time. They are written when somebody starts, stops or changes pace by more than
  8 %, never every frame. The rate follows his speed and height, so that his feet stay where they land; a change of
  pace keeps the pose; two neighbours are never in step. Clothes, skin and hair change from one person to the next in
  the material itself.
- **To copy first** (Epic content, out of Git, about 0.6 MB, editor closed):
  `python tools/vehicles/copy_citysample_content.py --src <CitySample>/Content --dst GranTheftPraline/Content --list tools/pedestrians/far_people_files.txt`.
  Without the two meshes the game falls back to the stand-in and says which one is missing.
- **Log**: at the start `crowd: distant people: dressed, standing or walking (…)` or `crowd: distant people: one still
  stand-in for everybody (…)`; every 10 s `crowd: distant people: N walking, N standing; since the start: N changes of
  loop or of pace`.
- **`CrowdRedraw=0`**, the default since 26 December: the far meshes are not handed whole to the renderer again each frame,
  only what changed (see "What distant people cost the render thread"). 1: as before.
- **Checked offline** (`tools/pedestrians/far_people_test.cpp`): 300 people for ten minutes, no pose that jumps, feet
  within 10 % of the speed, 1.3 people written per image.
- **Criterion, written before the runs**: in the same street pictures by day and by night, nobody naked, white or still
  while moving beyond 25 m, nobody facing away from where he walks, feet on the ground; the frame rate within 2 % of
  the run with `-CrowdFar=still`.
- **Not proven in the game**: everything above but the offline test. **Known limit**: there is no run in the
  textures, somebody who flees far away walks very fast (2.2 times at most) and slides a little.

## The ground under a person, and no stand-in near the player (candidate 66)

Video of gate 62, 96 to 140 s: people run in the air at the height of the balls of the signal poles, one stands on a
parasol, others float beside the trees; and among the fleeing crowd some are still white mannequins, one of them 3 m
from the camera.

- **In the air.** The ground under a person was the first surface met from 4 m above the player's ground: the top of a
  tree, a parasol or a signal pole when he passed under one, kept until the next look (about every 2 s). Now
  (`UGTPCrowdSubsystem::GroundUnder`, `GTPWalk::PickGround`, engine-free) the town's surfaces are met one component
  after the other, from head height (1.5 m) above his own ground, and his ground is the highest one he can step onto
  (`GroundStepUp`, 35 cm): what hangs over him is never met, a bench or a bin is left for the ground beneath it. When
  every surface is higher than a step (a ramp run up fast), the least high. Somebody just placed takes the surface
  nearest the player's ground, looked for from 4 m above it. Checked offline (`check_walk_logic.py`): 12 cases of 12
  (tree, signal pole, bench, kerb, ramp, cellar, parasol over a table).
- **In the ground** (`CrowdFirmGround`, 1; film of quai Jean Moulin of 27/12: a woman walks in the pavement to her calves). A second
  surface lies under the pavements, some 40 cm down. One look straight down through a joint between two meshes or in the pit of a
  tree put her on it; the pavement was then higher than a step, so it was left aside as a thing, at every look after. Now
  (`GTPFirmGround.h`, eight looks 2 m around, only when there is a doubt) a drop of more than a step is a hole when the ground goes on
  around it, and she stays at her height; and a surface above her, up to 1.5 m, is the ground when it goes on around her, and she is
  brought up. A bench, a planter or a car ends before 2 m; at the edge of a quay the ground does not go on; stairs fall less than a step.
  Test: `tools/pedestrians/firm_ground_test.cpp`. `CrowdFirmGround=0`: as before. Log every 10 s: `crowd: firm ground: ...`, how many stand
  lower than the people around them (0 expected but on stairs) and where, holes not followed, people brought up and where.
- **White mannequins.** They are not passers-by left undressed: they are the stand-in of the far crowd
  (`CrowdMesh`, one still mesh baked from the mannequin). The full characters go to the nearest people, 24 of them
  until candidate 65; when more people flee round the player, the others were drawn as that stand-in, however near.
  Now `NearCount` is 36 (`-CrowdNear=N` to measure another number without a build) and no stand-in is drawn within
  `StandInMinDistance` (25 m) of the player: somebody left without a full character there is not drawn until one is
  free. Beyond that distance the stand-in was unchanged then; it is now a dressed person who walks (section above).
- **Log**, every 10 s: `crowd: ground: N people standing more than 1.5 m above the player's ground within 60 m of him
  now (highest N m); since the start: most at once N, highest N m, a surface above the ground left aside N times` (a
  good run keeps the first two at 0 on flat ground) and `crowd: bodies: N full characters; people within 40 m of the
  player without one N now (most N), of whom not drawn because nearer than 25 m N now (most N)` (the last "most" tells
  whether 36 is enough).
- **Not proven in the game.** Not known: what 12 more full characters cost (measured 13.4 ms of game p50 with 24
  against a limit of 17.38), and whether the people seen black in that video are only against the light (those nearer
  than 20 m, sun behind the camera, are lit as usual).

- **The height of each walkway** (`CrowdWalkGround`, 1; film of quai Jean Moulin of 27/12: a man walks in the ground to his chest,
  another to his neck). The walkways have no height of their own: each person looked for the ground from the height he had, and one
  mistake led to the next. Who was placed from the player's ground where the street is more than a step higher took the surface below:
  the slope that goes on under the street, or the flat ground of the far landscape, laid 7 m down under the whole map. Now (`GTPWalkGround.h`) the height is worked out once
  along the whole walkway, as for the lanes of the cars: a look every 1.5 m, every surface met, and the way that rises and falls
  least without going under the ground nor onto a thing. Nobody is put more than 1.2 m below that height nor more than 1.5 m above.
  It takes about 0.3 ms a frame at most, the nearest walkway first; until it is known, as before; it is done again when the town was
  not all there. Test: `tools/pedestrians/walk_ground_test.cpp`. `CrowdWalkGround=0`: as before. Log every 10 s:
  `crowd: ground along the walkways: ...`. In `crowd: firm ground`, those brought up as they are placed are counted apart.

## A body on the ground leaves the cars' way (candidate 66)

Gate of candidate 62, `-GTARun` pass: the traffic's lines show five cars going `cruise -> waiting (ahead
GTPPedestrian_2147479682 …)` from 22:23:05 to 22:24:10, and the crowd's own line counts `fallen 1` from 22:23:12 to
22:24:02, then 0. It is not somebody standing on the lane: a walking person of the crowd has no collision at all, so the
only pedestrian the traffic's probe ahead (a sweep on pawns, vehicles and physics bodies) can meet is a body knocked
down, which has the `Ragdoll` profile. The person run over stays where his body lies until the body is given to
somebody else, and every car on that lane waited behind it all that time.

Since candidate 66 a body that has been down for 3 s leaves the cars' way (`AGTPPedestrian::SettleRagdoll`, a timer
set by `StartRagdoll`): its collision becomes physics only (no query sees it: the probe, a bullet) and ignores vehicles
and pawns, so it still lies on the ground and the cars pass over it without touching it. Log:
`pedestrian <name>: down for 3 s, the body leaves the cars' way …`. At the gate: no car waits behind the same
`GTPPedestrian` for more than a few seconds. **Not proven in the game.** Not done: the person getting up and running
off (no animation for it), and the traffic's cars stopping for people who stand or walk (they do not see them).

## A body thrown by the player's car stays within bounds and slides off the car

Long video of gate 74 (`-GTARun`, candidate 74): at 75 s the stolen car, at about 30 km/h, hits a man who goes 4 to 5 m
up, comes down on the roof and slides off its left side; at 143 s and 148 s, at 38 to 40 km/h through a crowd, bodies
fly as high and 15 m ahead; at 160 s one lands on the van's roof. (At 80 s the body lies on the road against the car's
left side; the light patch on the roof is its glass reflecting the sky.) Two causes in the code:

- **The fall began inside the car.** The rule was "within 170 cm of the car's centre": a car is 4 m long, so the
  bumper was already 30 cm into the person when his body got its collision, and the physics threw it out of the car's
  volume. Now the car's own box is read once a frame (`UGTPCrowdSubsystem::ReadPlayerCar`) and
  `GTPImpact::CarReaches` says when its leading end is about to touch the person (his radius, plus what the car covers
  in 0.05 s) or when a flank brushes him. Somebody 20 cm from the flank is no longer knocked down.
- **Nothing bounded what the car's collision did to the body afterwards.** `AGTPPedestrian` now ticks while its body
  falls and holds every part to `GTPImpact::FBodyBounds`: never faster along the ground than the car that hit
  (times 1.05), never up faster than 3 m/s, nothing going up once the pelvis is 1.4 m above the ground the person
  stood on (under a car's roof), spin at most 10 rad/s, and a part that starts inside the car is pushed out at 3 m/s
  at most. The launch itself is the rule the player run over already has (`GTPImpact::ClassifyCarHit`: 5.7 m/s ahead
  and 2 m/s up at 40 km/h), given to the whole body at once: on the pelvis alone it made the body somersault.

**A body that lies on a car.** Pelvis more than 60 cm above the ground and neither falling nor thrown
(`GTPImpact::StepOnCar`): after 0.4 s the body is pushed across the car, off its nearer side, at 2.8 m/s; still up
there after 1.5 s (another car, or the push did not do), the cars stop holding it and it drops to the ground. The
count only starts 0.8 s after the hit, the time a person takes to go down.

Checked without the engine (`python3 tools/ragdoll/check_impact_logic.py`): a pelvis kicked upward at 20 m/s at every
frame never passes 1.4 m by more than one frame's travel, and tops at 143 cm after one kick; from 18 to 130 km/h, at
30 and 60 frames a second, the person falls before the bumper is inside him; a free throw is never taken for a body
lying on a car. Log, every 10 s: `crowd: run over: N people hit by the player's car, N bodies fell; highest a pelvis
went above its ground … cm (bound 140), fastest part found … cm/s, … frames brought back within bounds, … bodies slid
off a car, … dropped through one`; per hit `crowd: <name> hit by the player's car at … km/h …` and
`pedestrian <name>: falls, leaves at …`; the line `down for 3 s …` now ends with the highest the pelvis went.
**Not proven**: nothing compiled, nothing seen in the game. Expected in the next long video: nobody above a car's
roof, no body left on a car for more than 2 to 3 s, "highest" at 140 cm or just above.

## A body that fell stays with its person until it lies still

The crowd has 36 bodies for the people within 40 m of the player: a body goes from whoever left the closest set to
somebody nearer. A person run over at 73 km/h is 40 m behind the car two seconds later. His body, still falling, was
taken from him: its physics and its collision went in one frame, in the middle of its contacts, and it stood elsewhere
the next. Gate 92's long take: a person falls at 150.2 s, the line `down for 3 s` of his body never comes, and at
153.9 s the physics engine reports a disabled body in a group that goes to sleep (`Ensure condition failed:
!PBDRigid->Disabled()`), 5.3 s to write its stack: the picture froze for 6 s. The link between the two is read in the
code and in the order of the lines, not proven.

A body that fell now stays until it has been down for its 3 s and none of its parts moves, 8 s at most
(`AGTPPedestrian::CanBeTaken`, `GTPImpact::BodyCanBeTaken`, checked by `tools/ragdoll/check_impact_logic.py`). The
crowd asks before it takes a body, and so does the older pedestrian subsystem before it moves a far person. A body
run over therefore lies in the street for 3 s and more instead of 2. Log: the line `crowd: run over` ends with
`N kept with their person while they fell, N taken still moving`, and the first ten bodies taken while they moved are
named (`pedestrian <name>: its body is taken … s after it fell`). At the gate: every `falls` has its `down for 3 s`,
no `Handled ensure`. Not compiled nor played when written.

## Cars standing on a walkway (`-CrowdAvoidCars=0` to walk through them as before)

Video of gate 59, 130 to 180 s: the player's car stands in a pedestrian street and people walk through it, one of them
up onto the bonnet. Two causes, two answers:

- **The ground under a person** was a visibility trace, which stops on a car: the person stood on it. It is now a trace on
  the static objects only (`ECC_WorldStatic`, as the cars' own ground traces), and something more than 40 cm higher than
  the ground 60 cm behind the person is not taken for ground (a bench, a planter). Since candidate 66 the ground is told
  from what stands on it or hangs over it by the section above.
- **A car in the way is walked round** (`GTPWalk::AvoidBox`, engine-free): four times a second the subsystem lists the
  vehicles of the game standing or slower than 5 km/h within `CarAvoidDistance` (70 m) of the player, as the box of
  their body seen from above, and the slow MassTraffic cars that have no such actor. A person whose next 3.5 m go
  through a box (45 cm of margin) takes a line beside it on his walkway; right in front of it he stands and steps
  sideways; with no room on either side he waits 4 s and turns back. A fast car is not walked round: people run from it
  or are knocked down.
- **Log**, every 10 s: `crowd: cars: N standing or slow within 70 m of the player; people going round one N, standing in
  front of one N, within the body of one N; since the start: most within a body at once N, turned back at one N,
  something high not taken for the ground N times`. A good run keeps "within the body of one" at 0 or 1 (a car that
  stops on somebody).
- **Checked offline** (`python3 tools/pedestrians/check_walk_logic.py`): a car on a walkway, 20 people for 180 s. Not
  avoided: 5 114 frames inside its body. Avoided on a 7 m walkway: 0 frames inside and as many passages (173 for 174);
  on a 2 m walkway: 0 frames inside, nobody passes, everybody turns back after 4 s. **Not proven in the game.**

### Nobody inside a standing car (`-CrowdCarBody=0` for before)

Picture of 24/12: the player gets out of the car he stole, a woman stands by its door, and her head comes out of the
roof. The stolen car was in the list above; the log counted nobody within it, because it reads the place on the walkway.
Read in the code: the body is drawn beside that place, pushed by the player, by other people and by the walls
(`GTPBodySpace.h`), and that push knew nothing of cars. He pushed her into it.

- **The drawn body** is put out of any standing car by the shortest way (28 cm clear). Between the car and the player it
  goes along the car. The player's own car is read each frame up to 11 km/h: people go to its sides.
- **The place on the walkway** (`GTPWalk::HoldOutOfCar`): a drift sideways, the way back to the line at the end of a
  walkway or a place at a kerb may not take a person into a car; after 4 s he goes the other way.
- Same list for every vehicle of the game that stands: the player's, a stolen one he left, the police's once its officers
  are out, a wreck, on a pavement or on a crossing.
- **Log**, every 10 s: `crowd: bodies and standing cars: N drawn within one now (most at once N), N held back from one now
  (most N)`. Expected: 0 drawn within one, or 1 for an instant when a car stops on somebody.
- **Checked offline** (`body_space_test.cpp`, `walk_sim.cpp`): the scene of the picture, pushed into the car without the
  rule, never with it; a car where people wait, stepped into 3 times without, 0 with. **Not proven in the game.**

## A car that comes fast: people get out of its way (`-CrowdDodgeCars=0` for the crowd of gate 93)

Gate 93, the long take: the filmed flight runs 47 people over, 16 of them in 10 s on place Bellecour at 73 km/h, 12 at
26 km/h or less, often two to five in the same instant. The log does not say where each one stood. Read in the code:
nobody looked at a fast car except at the kerb of a crossing, and there only at MassTraffic's cars and the player's;
whoever ran from a siren or an engine ran onto a crossing whatever came; and a street closed to cars has three lines of
walkers, the middle one where a car drives. Three rules (`GTPWalkLogic.h`, engine-free):

- **In its way** (`InTheWay`, `ComesAt`): a car's way is taken straight, as wide as its body plus 70 cm on each side,
  from its back to where its front will be in 1.5 s (35 m at most). A person is in it where he stands, or when his walk
  takes him into it within 1.5 s (at the end of an edge everybody comes back to the line of the walkway).
- **Out of it** (`Dodge`): he takes 0.1 to 0.45 s to react, one in eight 0.7 to 1.2 s, then goes the way that is sooner
  out. A **leap sideways** at 3 m/s on his walkway, up to 60 cm past its edge, and he stands there until the car has
  passed (a street the car drives along); or a **run along** his walkway (a crossing the car drives over). With no room
  he goes as far aside as the walkway lets him. Not somebody lying on the ground, nor somebody held at gunpoint.
- **At the kerb** (`Step`): a car about to pass keeps at the kerb even somebody who runs from something.

The fast cars are listed four times a second with the standing ones and put where they are now each frame: the
player's car from 14 km/h (it knocks nobody down under 18), any other vehicle of the game from 40 km/h, so the police
in a chase and the legacy traffic are seen, by the crossings too. Only the player's car knocks people down; the others
are got out of the way of all the same. Who leaps is turned the way he goes and plays the run.

- **Log**, once: `crowd: fast cars: people get out of the way of the player's car from 14 km/h and of any other from
  40 km/h, …`; every 10 s: `crowd: fast cars: N coming fast within N m of the player now (his own: yes); people with
  one coming at them N now (most N); since the start: N leapt aside, N ran off along their walkway; people who run from
  something kept at a kerb by a car about to pass N now (most N)`. To read with `crowd: run over: N people hit by the
  player's car`: 47 at gate 93.
- **Checked offline** (`tools/pedestrians/dodge_test.cpp`, in CI): a car driven straight along a street closed to
  cars, 80 people on it, at 26, 50, 73 and 99 km/h: 49 to 51 run over when nobody moves, nobody when everybody is
  quick; as the game plays it, over twelve runs, 10 for 475. A crossing at 26, 60 and 99 km/h: 2 to 4 of 12 before,
  nobody after. A pavement 3 m from the car's line: nobody does anything. Nobody moves faster than 6 m/s, and
  everybody walks on once the car has passed. The car of the test goes straight and is seen every frame: one that
  turns into a street gives less warning. **Not compiled, not played.**
- **What it may cost**: people standing aside on a pavement the car passes within 1.7 m of its line; a crowd that
  parts in front of the flight shows less of the bodies that fell.

## The room each person keeps (`-CrowdSpace=0` for one in the other, as before)

The crowd walks on the lines of a graph where nobody knows of anybody else. Pictures of 23 December: three people held up
standing in one another, runners merged into one, the player inside somebody, a face and a shoe coming out of a shop window.

- **The rule** (`GTPBodySpace.h`, engine-free, `tools/pedestrians/body_space_test.cpp` in CI): a person keeps his place on
  the graph and his body is drawn beside it, by a push that comes when somebody is too near and goes when he has left. 58 cm
  between two people, 62 with the player, never more than 1.1 m from his place. Who walks steps aside for whom he will meet
  within 1.6 m (since then in time, two seconds ahead: "Stepping aside in time" below). For the full characters near the player only.
- **Walls** (`UGTPCrowdSubsystem::LookForWall`): four times a second for each, two traces side by side from the street towards
  the facades, static objects only. Both must stop at about the same place, so a post is not a wall. Whoever is less than 34 cm
  from its face is put out of it; deeper than 60 cm nothing of him shows and he is left there.
- **The camera**: somebody it stands in is not drawn.
- **White and pink locks**: each person's melanin also went to the settings that make one lock differ from the next
  (`MelaninVariationFine`, `MelaninVariationRough`, `WhiteMelaninVariation`), up to six times their value: white locks on
  brown hair, glaring under every lamp at night. Only `HairMelanin` and `HairRedness` are changed now;
  `-CrowdHairStreaks=1` goes back. To be seen in the game.
- **Hair lit from behind**: the hair shading lets light through, far more than a matt surface gives back, and headlights and
  street lamps cast no shadow: they went through heads and the whole hair shone, white or blond above a dark face. The hair of
  passers-by moves to lighting channel 1, which only the sun gets on top of its own (`UGTPCrowdSubsystem::KeepLampsOffHair`);
  the sky and indirect light still reach it. So at night it is dark, under a lamp too. `CrowdHairLamps=1` goes back. Bright pink
  hair came back on 26 December: this was done when the first body near the player asked for its hair, and the builds had asked
  before; and the far hair, newer, had never left the lamps. It is now done with the search itself, every hair made goes through
  `TakeOffLamps`, near or far, and a sun that comes later is looked for again. Log: `crowd: hair and lamps: ...`, 0 lit by lamps.
- **Skin through the clothes**: the head mesh goes down to the shoulders. `CrowdNeckTuckCm` (4, `-CrowdNeckTuck=2` as made)
  pulls that part in, as for the player; the same for the police officer, who also gets the short painted hair.
- **The log line, every 10 s:** `crowd: room: on; pairs of people one in the other (under 40 cm) N now (most N), N where the graph
  has them; ...`. A good run has 0 or 1 now while the graph has several. **To be judged on pictures**: no skin at the shoulders,
  nobody in a shop window.

## Where people are put back (`-CrowdRing=0` for a place drawn in the whole city, as before)

Whoever is more than 150 m from the player is put back between 25 and 120 m from him. The place was drawn in the whole city, sixty
times a person and a frame, and kept when it fell between the two. The walkways of the map end at place Bellecour: with the player in
the west half of it no place fits, and the search took 136 ms of a frame of 141 (trace of 24 December), 6 to 7 frames a second.

- **The rule** (`GTPWalkRing.h`, engine-free, `tools/pedestrians/walk_ring_test.cpp` in CI): the walkways between the two distances
  are cut out once, again when the player has moved 2 m, and places are drawn from them only, with the same chances as before. None:
  nothing is looked for. At most 12 people a frame, and half a second without looking after somebody found no room.
- **No crowding**: one person every 2.5 m of walkway at most (`PlaceSpacing`), counted by lengths of about 20 m. Who finds no room
  walks on where he is, more than 150 m away. On the walkways of the original map: 300 people around the player everywhere but at
  the west edge of the square (x = -9000), where 161 m of walkway take about 170, and none further west, as before.
- **The log line, every 10 s:** `crowd: put back: on the walkways around the player; N people in N frames, N tries a frame (most N),
  N ms a frame (most N); all the walking N ms a frame (most N); N m of walkway ...`. Expected: under 2 ms at any place.

## The street the player looks at (`-CrowdPassBy=0` to leave it as it is)

The people around the player are spread over all the walkways within 135 m, most of them behind walls: on the films of 24
December, rue des Archers showed nobody half of the time with thirteen people within 30 m. When fewer than 14 are seen in the
picture within 50 m or on their way there, one of those nobody has seen for 4 s, 40 m away or more, at nothing and without a full
body, is taken every 0.4 s and put on a way of 70 m at most that leads by the place 35 m before the player, further when he moves,
and given somewhere to go beyond it (`GTPPassBy.h`). When that place is behind a wall, the nearest one he sees counts instead. He is put where the player does not see him (`IsSeen`), 25 m off or more, so
nobody appears nor vanishes in the picture, and there are as many people as before: the streets nobody looks at have fewer. Not at
the wheel (faster than 7 m/s).

When he has just come (the start, a mission, a hospital: a jump of more than 60 m), the street itself is filled within the first
second, before he sees it, from 8 m on; people then come and go as above.

**Before a player who runs (`-CrowdRunAhead=1`, off by default since the first films).** Two films of one same run, there and back, one pass each: 11.7 people seen with it and 13.3 without (12.6 and 11.1 on the way there, 10.8 and 15.4 on the way back), and under 57 images a second for 25 s instead of 10. The model promised 14.0 instead of 10.2: it does not count the way back. An earlier pair (frappe-2a) compares nothing after 40 s, the player with it stood against a wall ("crowd: put back" writes where he is: two lines at one place and he has stopped). He goes through those 50 m in ten seconds, and past the people sent
before they are there. Up to 4.5 m/s, in proportion: 1.5 more people wanted for each m/s, one sent every 0.25 s instead of 0.4, on a
way of 50 m at most instead of 70 (`GTPPassBy::AtSpeed`). In the model, on the run measured in the game along rue de la République
(5.2 m/s, where it gives 10.2 people seen as the game's log did): 14.0, and 15.4 instead of 11.6 the other way; walking, 15.2 instead
of 13.4; four or fewer 6 % of the time instead of 9. The dip just after he sets off (about 7 people) stays. The busiest moments have more
bodies near him: 55 to 58 frames a second for 11 s in the game, the player standing before 25 to 29 of them. Hence what follows.

**Not more whole bodies close by than the picture can draw (`-CrowdCloseMost=0` for no limit).** From 14 people seen within 30 m on,
or 22 within 50 m, nobody more is sent; and at the same pace, the nearest person between 25 and 60 m whom nobody has seen for 4 s, who
is at nothing, neither runs nor waits at a kerb, goes 70 m away or more, out of sight. Nobody in view is touched, so the number comes
down as people leave by themselves (`GTPPassBy::FWatch::IsFull`, `UGTPCrowdSubsystem::MakeRoom`). In the model, on the measured way of
the player's test (a player who runs then stands at the crossing): 41 people within 30 m after 45 s of standing without it, as the game's log
(42), 16 with it; more than 22 seen 0.4 % of the time instead of 4.7; still 16 seen within 50 m. The model has nobody standing at a
window or in talk. Log: the end of "crowd: street", `within 30 m N at most, N put elsewhere to leave room`.

**With more than 14 people around, hair in strands and full poses go less far (`-CrowdCare=0`: the usual distances).** Down to about the
fourteenth person, never under three quarters: hair in strands from 20 m to 15, a pose every frame from 15 m to 11, 20 a second from
25 m to 19. It moves by a tenth a second at most (`GTPPassBy::CareShare`). Shadows and levels of detail stay as they are. Log: the end
of "crowd: bodies". Neither compiled nor seen in the game when written.

**The nearest in the picture are posed at every image, nobody else (`-CrowdPoses=0`: by distance alone; `-CrowdPoses=<how many>`).** Counted
by the engine while people ran past the player (etape-2r, 45 people within 30 m): the game thread went from 12 to 18 ms and the picture to
52 images a second. The crowd's own decisions had not moved (1.2 ms, then 1.0): 17 poses an image had become 46, at about 0.2 ms each
with their waits, a third of them those of cars. All the people around were posed as if they were seen, those behind the camera too, for
the engine takes who casts a shadow for somebody seen. Now the 8 nearest in the picture are posed at every image, the next 8 at every
second one, the others 12 to 20 times a second, and those behind him 12 (20 within 5 m, their shadow may show); by distance as before when
that is less (`GTPPoseShare.h`, `tools/pedestrians/pose_share_test.cpp`). In the model: 21 poses an image, then 11, when 45 people run past;
45, then 17, in a crowd within 15 m. The foot measures only read bodies posed at every image. Log: "crowd: poses: N bodies posed a frame",
with the share of frames under 58 a second. Neither compiled nor seen in the game when written.

**The same flight, played again and again (`-Pedestrians=mass -FleeTest`, `GTPFleeTest.h`, `GTPFleeScene.h`).** Two runs of the game never have the same people in the same place, so a gain of a few bodies an image could not be told from luck. 12 s after the start (`-FleeTestAfter=<seconds>`) the hero is taken to a straight pedestrian piece of rue de la République, always the same (`-FleeTestAt=<x>,<y>`, in cm, looks elsewhere), after checking that nothing stands in his way. 28 passers-by, always the same ones, are put from 4 m behind him to 30 m ahead, on the walkways side by side. After two seconds all of them run, the way he does, from something 14 m behind him, and he runs for eight seconds, 45 m at most, with nobody at the keyboard. Then everybody is put back and it starts again: once for nothing, then five times counted, 40 s in all. The two seconds of putting back are not counted. The other people are at places drawn once from a fixed number, 55 m away at the least, nobody is sent into the street, and the draws of the crowd begin again at each flight. The keys do nothing, the arrest is off, the level is cleared. Still free: the cars, the weather (`-DemoDeterministic=1` fixes the draws of both), and the draws of the walk itself.

Log: "FleeTest: he runs from ... to ...", a line a flight, then "FleeTest: done: -CrowdPoses=8: 5 flights, N images in 40 s; X bodies posed an image (most Y); median, 99th centile, share of the images under 58 a second; game thread median and 99th centile; people who ran within 30 m of him, how far he ran". With the images held at 60 a second, read the game thread: it tells a gain that the time of an image hides. "VOID (why)" instead of "done": fewer than 20 people around him on average, something held him, or he did not run as far each time (4 m apart). `-FleeTestQuit` leaves the game after it, ten seconds later: a CSV profile of the engine that is still being taken is ended and written first. The model on the city's walkways has 28 people within 30 m all along, 22 bodies posed an image by distance alone and 14 with the count kept. Not compiled nor run when written.

**What a person costs the graphics card.** With the poses counted, `-FleeTest` is held by the card: 15.4 ms an image against 11 for the game thread. The game now tells what it draws: once for each mesh of the crowd, "crowd: mesh ...: level 0 from 1.00 of the screen: V vertices, T triangles, S sections; level 1 ..."; every 10 s, "crowd: on the card: N full characters drawn, N at level 0, ... thousand vertices posed, triangles, draws, in the shadows ..., grooms". `-FleeTest` tells the same for its people, and the time of the card (median, 99th centile) in its lines.

**Lighter as soon as it cannot be told (`-CrowdLevels=<pixels>`, 0.7; 0: as before; `GTPPersonCost.h`).** Under 20 m a body and its clothes were left to the engine's levels, by their size on screen, and the face was held at its level 3 however far. Now, from 7 m from the camera on, the lightest level is taken whose outline is off by less than 0.7 pixel, worked out from the real triangles of what that person wears, the width of the screen and the field of view: a sight brings the detail back. Never coarser than the level 2 of those further than 20 m; the face goes to its level 5 at the coarsest. The engine may still pick a coarser one. Films: nobody changes shape while walking off, no face changes colour. Not compiled nor seen when written.

**Hair in locks within 10 m of the camera (`-CrowdHairWithin=<cm>`, 1000; 0: 20 m from the player as before).** Further, the cap of hair City Sample itself shows from a distance, over the painted scalp. A sight brings the locks back, and nobody changes back and forth at the edge. Besides, the grooms are no longer among what light rays meet (`-CrowdHairRays=1`: as before): the bodies had been taken out of there for the memory, the hair alone had stayed, without a head under it. Films: no flash and no change of colour when somebody goes past 10 m. Not compiled nor seen when written.

**One shadow a person beyond 9 m, not four (`-CrowdShadowsWithin=<cm>`, 900; 0: as before).** Up to 20 m from the player each garment was drawn again in the shadow maps on top of the body under it. Beyond 9 m from the camera only the body, the face and a skirt are: the shadow is a centimetre or two thinner. To be checked first on a film, because it was not seen: that the bodies of City Sample are whole under their clothes (a shadow with a hole at the chest or the legs says they are not, and this one is then to be put at 0). Not compiled nor seen when written.

**The whole shadow of everybody (`CrowdShadowMetres`, 45; 0: as before), and the last level past 18 m (`CrowdLastLevel`, 3; 2: as before).**
The one shadow a person above was wrong: on the film of quai Jean Moulin, 26 December, the shadow of whoever walks off goes from one image to
the next and leaves a small patch away from the feet, that of the head. The bodies of the pack are not whole under the clothes, they are little
more than hands: past 9 m the trunk and the legs cast nothing, and past 20 m from the player nobody cast any, while the far bodies past 40 m do.
Now everything a full character wears casts its shadow, up to 45 m from the camera, so as far as he is one. It is the shadow of what is drawn:
nothing changes at 9 m nor at 20 m and it holds to the feet. What it costs: in `-FleeTest` 184 draws and 328 thousand triangles in the shadow
maps instead of 94 and 150, more for those between 20 and 40 m. Part of it comes back from the level of detail: past 18 m from the camera, where
the pack itself goes to its last level (a tenth of the screen) and where people were held at the one before, that last one may be taken, with half the
vertices and triangles, its outline off by a fifth of a pixel. Log: "crowd: shadows: N full characters, N of them cast the shadow of all they
wear", "crowd: on the card". Test: `person_cost_test.cpp`. Not compiled nor seen when written.

**What distant people cost the render thread (`CrowdRedraw`, 0; 1: as before. `CrowdFarPlain`, 1; 0: as before. `CrowdFarSend`, 1; 0: as before).**
The render thread is what holds the image now. Three things were done again at each frame for people far away:

- *The far bodies were made again whole* (`CrowdRedraw=1`): their two meshes left the renderer's scene and came back into it at each image,
  300 people each time, walking or not. It dates from the first dressed crowd, where the trail behind them was looked for; the trail was not due to it.
  Their hair never went through this, it is only told who moved, and it stays on the heads: the bodies now do the same.
- *Bodies and hair were in the distance fields* (`CrowdFarPlain=0`), which wrote them again at each image: 0.1 ms measured for the hair alone
  on 26 December. A distance field knows the pose of the mesh, arms out, and not the walk the material gives; full characters are not in it either.
- *Everybody was sent at each image* (`CrowdFarSend=0`), full characters whose far body is put away and people who stand included. Now one is sent
  when he is off by a third of a pixel, body and hair together. More than 40 m away, and 25 degrees out of the picture, by half a metre.

Checked offline (`far_people_test.cpp`: 270 people, a minute, the camera going round fast): 62 sent a frame instead of 270, and nobody in the picture is ever off by more than
a third of a pixel. Log: "crowd: far people for the renderer: N bodies and N heads of hair sent a frame, of N people". Not compiled nor seen when written:
to be looked at on a film, distant people who walk, stand, become full characters and go back, with their hair, by day and by night.

**A quiet machine first.** On 26 December the game thread of the flight went from 11.0 to 13.7 ms between two versions, and it was not the
version: the walking of the whole crowd, the same code on the same people, took 0.24 ms a frame in every log until then, 0.33 for that hour, and
0.24 again half an hour later with the same build. Something else kept the PC busy. The test now says so itself, "FleeTest: the machine:
quiet" or "BUSY ELSEWHERE, measure again": what the other programs took of the processor during the flights (over 4 %, one processor of 24, is
too much), and what a calculation that never changes took before each flight. Two launches are compared only when that one took as long in
both. For older logs, read "all the walking ... ms a frame".

**Every head of the pack.** Each body kept ready near the player was given one of the first three heads of his sex, at random: the
same face twice in most views. City Sample has six of each sex. `GTPBodyKinds.h` deals them like cards: all of them go round
before one comes back, never the same twice running (`tools/pedestrians/body_kinds_test.cpp`). The heads are looked for in the
project; the player's is left out (`CrowdHeadKeptForPlayer`, `m_004`), and so is a head none of the crowd's hair was bound to by
Epic, since a groom only holds on the head it was bound to. `tools/pedestrians/more_heads_files.txt` lists what to copy for the
missing ones (about 90 MB, out of Git): five heads for the men, six for the women. Log: `crowd: heads: ...`, with the heads dealt
and those left out. `-CrowdHeads=0`: the first three, drawn, as before.

**The same size near as from afar.** The bodies kept ready near the player had a height and a width of their own, drawn once:
somebody who came near could grow by a tenth in one image. He now keeps his own (`GTPBodyKinds::SizeOf`): his height, and up to
4 % broader or narrower across the shoulders only, since a body scaled from back to front takes longer steps than the way it goes.
`-CrowdSameSize=0`: the size of the body, as before.

**Strong and thin people.** Everybody had the same body of the pack. A quarter of the people are now strong and a fifth thin
(`GTPBodyKinds::BuildOf`, from the person's number, always the same). Near the player the 46 bodies kept ready are dressed in the
three builds, each with the clothes City Sample made for it, and somebody who comes near takes one of his build, his own again
first. From afar the far mesh, which has one build, is drawn 12 % wider or 7 % narrower; when no body of his build is free he gets
another one, drawn as wide as he was. The bodies are Epic content, out of Git: `tools/pedestrians/more_builds_files.txt` lists
them (about 320 MB). A build the project lacks is not used. Log: `crowd: builds: ...`. `-CrowdBuilds=0`: one body for all.
`tools/pedestrians/probe_bodies.py` (read only, in the editor) says beforehand whether the walks suit the three bodies.

**Each his own walk.** Two loops, recorded on a man, walked everybody, women included. City Sample recorded walks for each sex and
each build: `GTPBodyKinds::Walks` lists 19 of them, three at least for each kind of body, and a body keeps the one it was given.
They are Epic content, out of Git (`tools/pedestrians/more_walks_files.txt`, 18 MB); a kind with none in the project walks as
before. `probe_bodies.py` read how fast each goes (137 to 147 cm/s, where the two loops go 206 and 170), which the steps need to stay
where they land; read on their own bodies, a foot slips 0.4 to 2.5 cm a step. Log: `crowd: own walks: ...`.
`-CrowdOwnWalks=0`: the two loops.

**Faces that live.** A face did nothing: eyes wide open and fixed, the mouth shut on somebody who talks. The six nearest to the
camera, within 6 m and in the picture, now blink every 2 to 6 s, look where the head is about to turn, open their mouth on
syllables when they speak, and show fear or anger (`GTPFaceLife.h`, tested by `tools/pedestrians/face_life_test.cpp`). City
Sample's faces carry a rig (`Face_PostProcess_AnimBP`) that turns 0 to 1 controls into the bones of the lids and the mouth, and
its facial clips are only such curves: `UGTPFaceAnim` writes them itself, with the neck and the head taken from the body, so no
clip is needed. The other faces follow the body as before and cost nothing. Log: `crowd: faces: ...`, with what the first one is
made of, how long it takes to wake one, and how far an upper lid goes when it shuts. `-CrowdFacesMost=N`; `-CrowdFaces=0`: none. These two, `CrowdHeads`,
`CrowdSameSize`, `CrowdBuilds` and `CrowdOwnWalks` can also be set in `DefaultGame.ini`, section `[GTPCrowdSwitches]`; the
command line wins.

**No balding men for now.** City Sample's HairLoss does not hold three metres from the camera: its cards let the skull through in
dots, its far mesh in a square patch (film of 26/12). Those men wear one of the other styles; bald men stay.
`CrowdHairLoss=1`: as before.

**A face wakes without being noticed.** Each first waking cost 11 to 22 ms of the game thread in one frame (films of 26/12, 59 more
frames under 58 a second in a flight of a minute): the instance and City Sample's rig were made then, a second time, and the
first pose was made at once on the game thread. All of it is made with the body now, at the start; each face makes one pose
then, a body a frame, so the rig is warm; and a face that wakes makes its first pose in its own tick, on the animation
threads (`UGTPFaceMesh`). One wakes at a time, every half second at most, the nearest first (`GTPFaceLife::FTurns`). Log:
`crowd: faces waking: ...`, with the time of a first pose and how many of the frames that made one were slow.
`CrowdFacesReady=0`: as before.

**A head stays on its neck** (`CrowdHeadsKept`, 1). Seen once in the pictures of a tour of the square: a man standing with
his head beside his shoulder. A face that lives was made to spare its pose while nobody sees it, and the engine asks the
part's own tick whether it was seen. Put to sleep it has no tick any more: the answer stays what it was, and a face put to
sleep out of sight (all of them at the start, but those in the picture) was drawn in the pose of that moment from then on,
whatever the body did; a few centimetres on somebody who walks, a head beside the neck on somebody who stands another way. A
face always sends its pose now, as the garments do. Log: `crowd: heads kept: ...`, with how many faces asleep are drawn in
an old pose: 0. `CrowdHeadsKept=0`: as before.

**Nobody stops on the road** (`CrowdOffRoad`, 1). A man read his phone for 20 s in the middle of a junction, cars all round him
(film of 27/12). A crossing was no place to stop, but the joins between two walkways go over a junction too, some for 15 m, and
some walkways end on the axis of the next street: one stop in thirteen of the real map was on a lane. The crowd now reads the
lanes of the traffic (`<Map>.lanes.csv`, `GTPRoadway.h`), and nobody stops for a phone, a window or a talk on one, nor within
40 cm of it. `CrowdOffRoad=0`: as before.

**Nor right by the player** (`CrowdPlayerRoom`, 350). On the film of the south of the square of 1 January a man stopped to talk 1.5 m from
the camera and hid a third of the picture for 45 s. Nobody begins an errand within 3.5 m of the player, of the camera or of the line
between them any more; people walk past as before, and those the player walks up to stay. `CrowdPlayerRoom=0`: as before.

**Round a car that stands on the crossing** (`CrowdRoundCars`, 1). A crossing is 2 m wide and a car 4.4 m long: before one that
stood across it there was no way, so people waited 4 s, turned back, waited 4 s before the next car, and so on (a woman between
two cars and the player for 14 s, same film). After 0.7 s they now look for a way over the road, from corner to corner of the cars
and round the player on foot, never through a car, and come back to their line behind it (`GTPRoundCar.h`); with no way at all
they turn back after 2 s, and later each time more. In the model, a car across the crossing in 36 ways: 726 of 864 people were
not over after 25 s, now all are. `CrowdRoundCars=0`: as before. Log for both: `crowd: the road: ...` at the start and `crowd: off
the road: ...`. Test: `tools/pedestrians/roadway_test.cpp`, which takes the walkways and the lanes of a map.

**People go by the lights (`CrowdGreenMan`, 1; `CrowdRoadSides`, 1).** The crowd knew the cars, not their lights: people crossed at
the red man as soon as no car was within 12 m, and waited at the green one before cars that stood at their light.

- *Which light.* That of the lanes really gone over from kerb to kerb (`GTPCrossingLight.h`, built by `AGTPTrafficNetwork::BuildLights`),
  not the one the heading points at: the heading gave the light of the other road to 45 of the 162 crossings that have one. The
  pedestrian lights on their poles ask the same way, so a person and the man lit before them agree.
- *At the kerb.* They set off at the green man (`UGTPWalkSignalSubsystem::SecondsToCross`, 6 s before the cars go), each after 0.2 to
  1.6 s, and not at all when what is left does not cover their way (up to 14 s). One in five does not wait when the road is empty: no
  car on it within 7 s, none within 15 m, those held by their light counted too. Never before a car that comes. A crossing
  without a light goes by the cars alone, as before.
- *Away from the crossings.* The walkways of the map run on over the side streets and through some junctions, where no kerb was known:
  half of the people on a lane were there. The 503 places are found from the lanes at the start (`GTPRoadSide.h`) and people stop
  there as at a kerb, in rows, with the same rule.
- *Measured in the model* (`tools/pedestrians/crossing_light_test.cpp`, which takes the walkways and the lanes of a map). A street with
  cars and people: from 32 to 61 % of the people crossed at the red man, 4 to 16 % now, on an empty road; no longer queue of cars,
  longest wait 26 s. The real map, 4000 people, 10 minutes: over a lane away from the crossings with the cars let go, 2634 of 5698
  before, 1 of 5426 now.
- *Not in the middle (`CrowdMidRoad`, 500 cm).* Many walkways of the map end between two carriageways, in a gap of a metre or two with
  paint or a row of trees, and people waited there, cars before and behind them (seen on quai Jean Moulin). Two lanes less than this
  apart are now one road: the kerb is before the first (`GTPRoadSide::MoveKerbs`), whoever comes to such an end by a crossing goes on, and
  where one light holds both roads the green man has to last for both. A walkway that
  lies between two lanes from one end to the other has no kerb: nobody waits on it for a crossing without a light. On the real map 141
  kerbs move and the time spent waiting in the middle of a road falls by 92 %, with as few steps before cars let go and no longer wait. 0: as before. Log: `crowd: middle of the road: ...`.
- *Not along the lanes (`CrowdOffLanes`, 1).* The map lays the low quay of the Rhône at street level: one of its three lines ran 194 m down the
  lanes of quai Jean Moulin, another over the bank, where people were seen 2.5 m lower than their neighbours. A walkway that lies on
  the lanes, or between two of them that are one road (`CrowdMidRoad`), for nine tenths of its length is taken out at the start, with the lines of the same way beside it (`GTPRoadway::TakeOffLanes`):
  12 of the map, 1.2 of 37 km, and nothing is cut off. 0: as before. Log: `crowd: walkways on the lanes: ...`. Test: `tools/pedestrians/roadway_test.cpp`.
- *Not beside a car that waits (`CrowdPassHeld`, 1).* Whoever steps out of the way of a car that comes on stood beside it until it had gone,
  40 s at most. Where the car then waited for its turn at the junction he stood between two lanes with it, and others with him. He
  now goes round it after a second, unless a car comes on past him (`FSettings::CarOutStill`, then `GTPRoundCar.h`). In a model of the
  junction quai Jean Moulin and rue Gentil (the map's walkways and lanes, 150 people, more cars than it lets through), with the two
  points above: 16.7 people stood in the road on average, 4.5 now; 25 a minute for more than 8 s, 3.6 now; 5.9 cars a minute, 8.6 now.
  0: as before. Log: `crowd: beside a car that waits for something else: ...`.
- Either switch at 0: as before. Logs: `crowd: the green man: ...` and `crowd: road sides: ...` at the start, `crowd: the lights: ...`
  every 10 s; "as it changed" is to stay near 0.

**The foot that is down stays where it landed (`GTPFootHold.h`, tested by `tools/pedestrians/foot_hold_test.cpp`).** A foot slipped 4
to 5 cm a step on average in the films of 26/12, three quarters of it across the way he goes, hardly less with the walks of
their own: most steps were clean and one in eight slipped by over 10 cm. Those belong to whoever is moved while his loop
walks straight on: let past, on his way back to his line, round a corner. Two things now. The body turns towards the way it
really goes, up to 35 degrees, and the head keeps looking along the walkway (`CrowdWayLean=0`: as before). And for the 8
people nearest in the picture the leg bends so that the ball of the foot stays where it landed, up to 16 cm from where the
loop has it; it comes back in the air (`CrowdFeetHeld=N`, 0: nobody). What the pose of a frame needs is known one frame
late, so the rate it goes at is carried over; in the test a foot that slips 15 cm is held within 2. Log: `crowd: feet held: ...`, with
the slip of the held feet and what it would have been.

**The same hair at the end of the street and under one's nose (`GTPCrowdHair.h`, `-CrowdSameHair=0`: as before).** Past
twenty-five metres everybody had the same short paint on the skull, and near by the hair of whichever body was free: a
bun came to somebody, a ponytail to somebody else. A person now has a style of his own, drawn from his number, and City
Sample's own far hair over his far mesh up to 90 m (`CrowdFarHairMetres`): one instanced mesh for each style and each of
three shades, moved by the five numbers of the far body. He is given a free body with his style, else with the same
outline (short, long, tied, bun, bare), else of the nearest one; a wrong outline counts more than another build. When it
is not his own he keeps the new one from then on. In the model, two dozen people within 25 m: his own style 92 times in a
hundred (21 before), the same outline 96; with every body taken 69 and 84; the build stays right 79 times in a hundred.
Files first: `tools/pedestrians/far_hair_files.txt` (0.5 MB). Not covered: from afar the bald still have painted hair, it is
in the far material. Log: `crowd: same hair of the start` (meshes missing) and `crowd: same hair` every 10 s. Not compiled
nor seen when written.

**The walkways must lead somewhere.** They stopped 60 m from the generated houses, in the middle of most side streets: at the end
of rue Simon Maupin (the "rue des Archers" of the films) nobody could come round the corner, and all that was left hidden was
further than the way allowed: 0 people sent in 74 s. `pedestrians.py --join 140` follows such a street to the next one (rue
Gasparin there) and leaves it cut as before when it leads nowhere: 755 walkways instead of 565.

- **Model** (`tools/pedestrians/pass_by_test.cpp`, with the walkways of the map and the outlines of the houses as arguments; six times
  150 s): with the former walkways it sends nobody at the end of rue Simon Maupin, as the game did. With the longer ones, 2 people
  seen there without this and 12 with it, 13 after a second and a half; before the shops of the start, 10 m from the wall, where
  the picture shows 12 m of pavement, 0 then 4. Walking and running along busy streets it changes little. The first model guessed
  the houses from the walkways, hid part of the street itself and promised 13 people where the game sent none.
- **Cost:** eight people looked at a frame (twenty in the first second) and sixteen places tried at most now and then, two rays each when they are in the picture.
  More full bodies are in the picture: the frame rate is to be read again.
- **The log line, every 10 s:** `crowd: street: N people seen in the picture within 50 m (least N, 14 wanted), N on their way; N put
  there as he came, N sent through it, N times nobody to send, N times no place out of sight; N ms a frame (most N)`. "appeared before the player's eyes" (above)
  stays 0.

## People who go somewhere, seen as such (four switches)

Played on 24 December, version `etape-1d`: passers-by "do anything". Read in the log and the film of that session: people
put back from 25 m on, before the player's eyes (148 in ten seconds of running); up to five people within 25 m not drawn
at all and up to 24 without a body; a way drawn at every corner, so that people turned round or crossed a street and came
straight back; nobody waiting for a car, since only those above 40 km/h were seen, and no car braking for a passer-by,
who has no collision; from one loop to another in one frame, with the same long strides at every speed.

| Switch (0 = as before) | What it does |
| --- | --- |
| `-CrowdPurpose=` | Each person walks to one of 48 places of the map (`GTPWalk::FindGoals`, shortest way, a crossing costs a detour), keeps to his side of the pavement round the corners, walks to the side before he stops there, and starts over 0.6 s. The file has several ends of walkways for one corner, crossings written twice and ways that end beside another without being joined: `MergeNear`, `SplitNear` and `JoinNear` put that right when the map starts. |
| `-CrowdUnseen=` | Nobody is put back in the picture nearer than 110 m unless a wall hides him (`IsSeen`: two rays, only for places in the picture). Who has no full body is drawn by the far mesh at any distance. Who has one keeps it until another is 4 m nearer, and gets one of his own sex: ten bodies more are kept ready, hidden. |
| `-CrowdGait=` | Loops are mixed over 0.3 s (`UGTPPersonAnim`, no animation blueprint). The walk is mixed with the standing loop to shorten its strides and played at the pace of the speed he is drawn at, pushes included (`GTPGait::StrideFor`). The speed a loop is made for is read on the feet of those who play it. Who looks at an accident stands and looks: he no longer cowers. |
| `-CrowdTraffic=` | Crossings see the traffic at any speed, but for a car held by a red light. The drivers are told who is on a crossing (`GTPStreetPeople.h`) and stop for whoever is on their way or will be before they have passed (`GTPPersonAhead.h`). |

The film of the same way showed one more: everybody near the player walked a quarter turn off his way, like a crab. The
bodies of the pack face +Y as the mannequin does, and were put on as if they faced +X (`-CrowdBodyYaw=0` goes back; -90
otherwise). And who walks is turned where he really goes, not along his walkway (`GTPWalk::WayGone`, with
`-CrowdPurpose`): 8.0 then 0.6 % of the walk more than 30 degrees off, offline.

**A car and people no longer wait for each other** (`-CrowdLeaveCar=0` as before): whoever a car had stopped against stood four
seconds, turned back, was still against it, and stood again; the driver waited for him all that time. He now walks on whenever
his way does not take him nearer to the car. Offline, 186 cars stopped at a light with people crossing at their nose: 64 were
still there 25 s after it turned green, then none (`tools/pedestrians/car_and_people_test.cpp`).

**Who stands in front of a car that waits for him steps out of its way** (`-CrowdStepOut=0` as before): in thirty minutes of
driving on 26 December, four queues of 33 to 52 s stood behind a driver who waited "for a person". Between two crossings, both
ways of that person went past the nose of the car: he turned back every four seconds and neither of them ever left. After
2.5 s he now walks across its nose to the nearer flank, 65 cm from it, stands there until it has gone (two seconds with no car
behind him, 40 s at most) and comes back to his way (`GTPWalk::StepOutOfWay`). With another car on both sides he stays. On the
walkways and the lanes of the map, 10,000 passages of a car among 300 people: 64 waited over 10 s, 39 over 40 s, the
longest 149; then none over 10, the longest 9. Log: "stepped out of the way of one that waited N" in the line "crowd: cars:".

**Out of the way for good, and a driver who comes on** (26/12, quai Jean Moulin). In ten minutes on foot, a car in the middle
of the crossroads stood over six minutes "for a person" and shut four lanes. The rule above was the cause: who walks beside his
line, round a bench or somebody (up to about a metre), stepped out by his line only. He was beside the car by his reckoning and
before it on the road, up to 40 s, then again. Where the walkways of the map meet in the middle of the road, others took over
in between. What he walks beside his line now counts. And a driver no longer waits for ever for people who cross one after another
(`GTPPersonAhead::Wait`): after 5 s of standing he comes on at a walk, up to 1.2 m from them; nobody enters the 2.5 m before his
nose any more and who is there steps out at once; after 15 s (25 at first) he goes on at 0.7 m/s whoever of the crowd is there. A red light, a
junction in use or a car ahead does not count: people cross in peace before it. The player on foot always stops him. `-TrafficPatience=0`: he waits as before.

On the walkways and the lanes of the map, a car that crosses there among 450 people for 6 times 10 minutes: longest wait 226 s,
25 waits over 40 s in 82 passages; then 6 s, none over 10 in 274. The model draws how people walk beside their line, and has no
other cars that move. Not compiled nor seen in the game when written. Log: "traffic people: ... comes on at a walk after 5 s:
person N of the crowd, who ..."; the line "traffic heads" names the person, what he does and how many it has been.

**Still up to 218 s for a person** (26/12, the same place, ten minutes with the rules above). Four causes, all put right:
- Who steps aside stood 65 cm from the car's flank. The body of our Clio is 85 cm on each side, so he stood 1.50 m from its
  middle, exactly where the driver still waits for him: 25 s each time. He now stands 1.70 m from the middle at least, 40 cm from
  the flank where another car leaves no more, and the driver counts him only where the car itself would touch him (1.15 m). Who
  arrives stops as far off, and no longer holds a driver who comes on.
- A driver forgot what he had waited each time something else stopped him, a junction taken by turns for one: 219 s without
  ever coming on. He keeps it now, and still pushes nobody at a red light or before a junction in use.
- Standing behind people for 2 s he gave his junction back, and found it taken when they had gone. Not once he comes on.
- The last resort comes after 15 s instead of 25.

And the drivers saw only who was on a crossing. On the map 38 % of the places where a walkway goes over a lane are no crossing
(a walkway that ends in the middle of the road, a street people cross on their way): cars drove through these people. They now
count too, past the kerb as on a crossing, elsewhere only where the car would touch them. `-CrowdTellAll=0`: as before.

The same model with the body 85 cm wide on each side and the walkways as they are installed, 5 times 10 minutes: longest wait
25 s, 100 s with a junction taken by turns; then 8 s and 6 s, no last resort. People seen in a car that rolls: 8.5 frames a
passage, then about 1 (who walks into the flank of a car that goes by). A passage takes 17 to 20 s, as drivers now stop for
everybody; 11 to 14 s with the crossings only. Not compiled nor seen in the game when written. The log lines "traffic people:"
and "traffic heads" say how far the person is from the middle of the car's way and how long the driver has waited for people.

**His turn, whoever comes** (27/12, the same place: still 139 s for a person). The log said "0 s of it for people" of nearly every
driver who had stood a minute: his patience did not start again, it did not run, as the junction ahead was in use or a car stood
near. When his turn came people were before him, and he gave it away. Now:
- all he waits counts, for people, for his turn at a junction, for the car before the people; not a red light, where they have
  the green man. After 3 s his turn finds him ready, and it lasts for 25 m, over the junction (`GTPPersonAhead::FWaitRules`).
- Who arrives stays at the kerb while such a car is within 6 m of the crossing, before its nose (`GTPWalk::LookAtCarThatComes`), for
  45 s at the most as before any car; who is on the road goes on. He drives at up to 2.5 m/s among them, and they see his car
  as they see one that stands: they walk round it, and who stands aside steps further off when it turns towards him.
- A car whose nose is past its line keeps the junction (`FGTPJunctionClaims::KeepWithin`): it gave it back after 2 s, and the next
  one came in and stood nose to nose with it. This is what shut the junction for good.

`-TrafficTurns=0`: all of this as before. In a model of the place (four lanes that take turns at the junction, 300 people on the
installed walkways, 4 times 5 minutes): 53 cars through, then 142; longest stand for a person 130 s, then 39 s, 10 of 260 over 20 s,
most of these at the line with people passing in between; cars that move 9 %, then 18 %; people seen in a car that rolls 13
twentieths of a second a passage, then 3. Not compiled nor seen in the game when written.

**The street has a life** (`-CrowdLife=0` as before): out of ten people about three are at something, the others walk
(`GTPErrand.h`; model `tools/pedestrians/errand_test.cpp`, five minutes of a street of 70 people: 30 to 33 % at something,
nobody jumps, nobody stands in another). Some stop before a shop window (looked for with three traces towards the fronts: the
kit's modules that are no shop, or closed, are left out), some by the side of the pavement with their phone, some in twos and
threes to talk, each having the word in turn. Who does leaves his line, walks to his spot, stays 6 to 90 s and comes back;
the others walk round him as round a bench. A shot, a car or an accident comes before it.

A photographed front (`/PhotoFronts/`) is one mesh, whose name does not tell a window from a porch: people stopped anywhere
before it. `tools/pedestrians/shop_windows.py` reads the panes of glass in the `<block>.glb` files that were imported and writes
`Content/City/Pedestrians/<map>.windows.csv` (111 windows for the seven blocks around Bellecour); people then stand 85 cm from
one of these, or go on (`GTPShopWindows.h`, `tools/pedestrians/shop_windows_test.cpp`). Without the file, or with
`-CrowdWindows=0`, they stop anywhere before such a front. The line "crowd: windows of the photographed fronts" gives the count.

What the hands do is computed on top of the loops (`GTPArms.h`, `tools/pedestrians/arms_test.cpp`), no animation is needed: a
phone read or at the ear, a hand or both in the pockets, hands that move with the talk, a shopping bag in the left hand, a
phone held up by four onlookers out of ten. An arm bends about its elbow's own axis, read on the loop, and the forearm
shares the turn of the wrist. The phone and the bag are boxes hung from the hand. A hand at the ear is
placed from the head and turns with it (it was placed from the shoulders: on a film of 24 December, a woman who looked at the
player as she called had her hand on her eye), and the head turns 20 degrees at most to that side. The phone goes from the ear
to the mouth and stands out before the fingers. Expected on a film: within 30 m a third of
the people at something and another third with something in their hands, no two neighbours doing the same in step, no hand in a
body. The line "crowd: life" gives the counts. People just put in the street are given something
to do 24 at a time, 0.05 s apart, instead of all three hundred in one frame (the log read up to 2.9 ms in version `d52fb774`).

**Who stands and talks is alive** (`GTPTalkLife.h`, `CrowdTalkLife=0`: as before). On the films of 27 December those who talk move their
forearms and nothing else for a whole minute. Of everybody near the player who stands for something, the weight now goes from one leg
to the other every 3 to 7 s: the hips go 3 cm over the leg that carries him and that side is the higher one, the other knee bends by itself
because the feet stay where they are, and the shoulders lean the other way. Who has the word does one of seven things with his hands for
two seconds, then another (`GTPArms::SpeakKey`: both hands open, forward at each stress, counting on the other hand, on his chest, a shrug, round
and round, at rest), and his back leans and turns with it. The turns to speak last 2 to 7 s instead of 4.3 each. The others look at the one
who speaks, away for a moment now and then, and nod; who speaks looks from one to the other. The head and the eyes follow the player first.
Nothing is loaded for it. Test: `talk_life_test.cpp` (540 people seen for twenty seconds each: two changes of leg at least, three different things with
the hands for who speaks seven seconds, the speaker looked at 79 % of the time); log: "crowd: who stands lives". Not seen in the game when written.

**Some sit on the benches** (`-CrowdBenches=0`: nobody). A mesh whose name has "Bench" in it is felt across, in 13 places, with
a ball let down on its triangles: that tells the height of the seat, and its front from its back (`GTPSeat.h`,
`tools/pedestrians/seat_test.cpp`). Somebody without a bag walks to a free place, turns his back to it and sits for 25 to 100 s:
his hips go back and down onto the seat in 1.5 s while his feet stay where they are, and the legs are bent to join them, so no
animation has to fit the bench. He reads his phone, calls, or has his hands on his knees. He is up in 0.45 s when something
happens. From afar (stand-ins) he stands before the bench. The seat is the widest level part between 31 and 63 cm (the wooden
bench of the town has it at 59), the back what is 14 cm higher beside it; on a high seat he sits nearer to its edge, so that his
feet stay on the ground. Four benches of the town are also known by their heights (`GTPSeat::KnownBenches`), for a build where only
one hull is met; the log says once for each mesh what was read ("crowd: bench SM_..."). Expected on a film: feet still, hips on the wood, nobody in the back
of the bench nor in his neighbour. The line "crowd: benches" counts the benches, their places and who sits.

**Who sits does not sit still** (`GTPSeat::FSettling`, `-CrowdSitLife=0`: he does): every 9 to 16 s he sits another way, over
1.6 s: upright, leaning on his knees with his hands together, against the back, a leg out, or his feet under the seat. A foot
that moves leaves the ground, and goes no further than his leg does. In between he looks elsewhere every 3 to 8 s, unless he looks
at the player or at his phone, and he sways a little. Everything is drawn from his own number, so two on a bench do not do it
together. He leaves his pose before he gets up. Computed on top of the loop like the seat itself: no animation, near bodies only.

**They stop over a step and turn on their feet** (`-CrowdEase=0`: in one frame, as before): who has to stand goes on for the
step he was at (0.6 s, about 45 cm, never over a kerb; at once with a gun on him), slows down for the last 70 cm to his place at
a crossing, and turns at 170 degrees a second at most where he stands, 330 along a corner, 720 when he runs away. While he turns
on the spot his feet lift: a part of the walk is mixed in, the more the faster he turns (`GTPGait::TurnTo`, `TurningSteps`).

**Other ways of walking and standing** (`-CrowdMoves=0`: none): a second walk, straight walk and run loops and eight ways of
standing, taken when `tools/pedestrians/make_crowd_animations.py` has made them (`CS_*`); the line "crowd: moves" says which.

**Each has a nature** (`-CrowdNature=0` as before: everybody runs from a noise, or stops and looks, in the same frame): out of
a hundred people 34 are timid, 26 quiet, 10 freeze, 13 are bold and 17 curious, the same all day, near or far (`GTPNature.h`,
`tools/pedestrians/nature_test.cpp`). It says what each does, and he takes 0.1 to 1 s to begin:

| | Timid | Quiet | Freezes | Bold | Curious |
|---|---|---|---|---|---|
| Shot, killing | runs | runs, or looks first when over 12 m away | crouches, then runs | runs, or looks first | runs, or looks first |
| Crash | a few steps away | looks, or walks on | looks, or walks on | looks, or walks on | films |
| Somebody run over | runs within 12 m | calls for help or looks | looks | protests within 15 m | films |
| Driver pulled out of his car | runs within 8 m | calls for help or looks | looks | protests within 13 m | films |
| Fight | runs | runs within 4 m, else looks | looks | protests | films |
| The player runs into him | gets away | protests, looks, gets away the second time | looks | protests, turned to him | protests |
| The player hits him with his fists | runs | runs, or shows his hands, then runs | crouches, then runs | hits back | protests, then runs |
| Gun held on him | runs or puts his hands up | hands up | hands up | faces it, hands before him, then hands up | hands up |

Who runs from a shot runs 9 to 16 s (4 before); a runner takes the timid and most of the quiet with him, the others turn to
see. Nobody stands in the road for it. The crowd now screams and cries out, as the older pedestrians did. The player's crimes
reach the crowd by `UGTPWantedComponent::OnCrime`. Expected on a film: a shot in a busy street does not empty it in one frame,
at least three different things are seen, and nobody keeps his hands up or his phone out for ever. The line "crowd: natures"
gives the counts.

**The bold hits back** (`-CrowdHitBack=0`: who is hit walks on, as before): fists up, he turns to the player, comes to 1 m of him
without leaving his walkway, and hits with one hand then the other, every 1 to 2 s, for 6 points of health; the player's guard and
dodge count (`UGTPCombatMeleeComponent::Strike`). He stops 8 to 14 s later, when the player is 6 m away, in a car or down, and runs
after the fifth blow he takes. A heavy blow still puts him on the ground. Hit on a crossing everybody runs. Log lines: "is hit by
the player", "hits back from".
On the PC on 25 December one of them hit back nine times and met nobody. She had been hit in the middle of a step and finished it,
into the player; she was drawn pushed aside of him, and turned to him from where the graph had her, up to a quarter turn off. A blow
now stops the step short, whoever looks at something is turned to it from where he is seen, and a fighter keeps 80 cm from the player
instead of 62. The log line gives how many degrees off the blow was. `nature_test.cpp` plays the scene both ways.

**A blow is seen on the body** (`GTPFlinch.h`, `-CrowdFlinch=0`: nothing to see, as before): the recorded reactions have no effect on
these bodies, so somebody hit in the face went on as if nothing had happened until he fell. The back now gives way in the direction of
the blow, the shoulders turn to the side it came from, the head goes further and a little later, and all of it swings back in about a
second, on top of whatever he does (sitting, on the phone). A light blow bends him by 21 degrees, a heavy one that leaves him standing
30, a bullet 20 (11, 19 and 13 at first, over in a quarter of a second: the direction was right on the films of 25 December, but one had to look for it frame by frame); a bump turns his shoulders, by 9 degrees or, when the hero runs, 17. The feet do not move. Test: `flinch_test.cpp`; log:
"crowd: bodies that give way". Not seen in the game when written.

**Who is hit goes back a few steps** (`GTPStagger.h`, `CrowdStagger=0`: the bust gives way and the feet do not move). On the films of
27 December the head of somebody hit in the face goes back and his two feet stay as if nailed down. He now goes back 36 to 48 cm for a
light blow, 56 to 70 for a heavy one, in 0.8 s at most, one foot after the other: the one that is down stays where it is in the street while
the other one is lifted 7 cm and put down further. His hips go down as much as the longer leg needs. He keeps the way he faced, his right
hand goes to his cheek and the left one before him, and he stands there 1.6 s before he goes back to his place. Who hits back waits until he
has both feet on the ground, and a fist already on its way is stopped. Run into at more than 3.3 m/s, he steps out of the runner's way with
both arms out. Two looks behind him (at 45 and 110 cm) shorten the way before a wall; with no room he stays and only bends. Who sits, lies,
crouches or leaps out of a car's way is not concerned. Test: `stagger_test.cpp` (30, 60 and 120 images a second, all round him: 2.4 cm of slip at
most, all steps together); log: "crowd: steps back". Not seen in the game when written.

**One in four walks with somebody** (`GTPPairs.h`, `CrowdPairs=0`: everybody alone). On the films of 27 December nobody walks with
anybody. Of every eight people two now go together: the first goes where he goes, as before, the other walks 76 cm beside him at his pace,
on the side there is room on, and goes behind him for a moment where a tree, a bin, a parked car or a narrow pavement leaves room for one.
They turn and wait at the lights together, and what slows down one slows down both. Two times in three they talk: the one who has the
word moves one hand, the other arm goes with his steps, and each looks at the other now and then. Neither reads his phone nor stops at a
window. A fright, a blow or a car that comes parts them, each on his own as before; they join again when they are within 3 m on the same
way, or out of sight. Test: `pairs_test.cpp`; log: "crowd: pairs". Not seen in the game when written.

**Before a gun** (`CrowdHandsUp`, `CrowdArmedRoom`, `CrowdStepBack`, 0: as before). On the pictures of 26 December a woman with her
hands up had black teeth at the armpits. There is no hole: the baked loop raises the upper arm to 35 degrees from the vertical, a good
hundred degrees over the pose the clothes are made in, the pack's small bones that shape the shoulder follow none of our loops, and the
sleeve goes through the side of the sweater, in its shade. Worked out again on the mesh itself, with its bones and weights, the same teeth
come at the same place. The hands are now held up by the arms alone (`GTPArms::EGesture::HandsUp`): elbows at the height of the shoulders
and a little before him, forearms upright, open hands beside the head, no two people alike, a slight tremble. The legs are free under it.
Everybody but who fights, crouches or lies leaves 120 cm to the player while he aims and 1.5 s after (62 before: one stood against him),
stepping back at 1.2 m/s at most, not into a wall nor a car; who is held turns with him. Who goes backwards plays his walk backwards. Tests: `arms_test.cpp`,
`body_space_test.cpp`; log: "crowd: before the gun". Not seen in the game when written.

**He lets go of what he holds** (`GTPLetGo.h`, `AGTPDroppedThing`, `-CrowdLetGo=0`: the bag stays in his hand): somebody held at gunpoint
raised one hand, the other still had its shopping bag. Hands up, hands before him, fists up or knocked down, he drops the bag and the
phone he holds; of those who run about six in ten drop the bag and half the phone. The bag comes down upright and topples over, the phone
lands flat; no collision. They lie there 45 s at least and go away when nobody looks, 16 at most in the street. He has neither any more
until he is somebody else. Test: `let_go_test.cpp`; log: "crowd: what they hold falls". Not seen in the game when written.

**Who runs away runs away** (`GTPWalk::FleeHow`, `-CrowdFleeWise=0` as before): on the film some ran up to the hero and right past him.
The way was chosen once, by the first step of the walkway, and whoever caught the panic ran from the person who had it, towards the
hero when he stood beyond. They now look 18 m ahead along the streets, both ways, take the way that keeps them furthest from him, look
again twice a second, turn round only for a clearly better way, and the panic says what it is about. What they run from moves with the
player when it was where he stood. In a dead end behind him they stand and watch. Worked out by `tools/pedestrians/flee_test.cpp` on the
walkways of the city: 1.0 % of those who run came up to a hero who stands, none now; 3.4 then 1.2 % when he runs after one of them. Log:
"crowd: running away". Not seen in the game when written.

**A gun in the player's hand is seen** (`-CrowdGunSeen=0`: only a gun held on somebody, or a shot), on 9 m, by who has the player
before him and no wall between, nearer sooner: the timid runs, the quiet hurries away, the frozen stares then runs, the bold holds
his hands out, the curious films. On a film of 24 December people walked past the gun at 1 m. Log: "saw a gun in his hand".

**Benches, bins and posts are walked round** (`-CrowdThings=0` as before): the walkways say nothing of what stands on them, and
people walked through a bench. The static objects that stop the player (at least 35 cm high, 7 m long at most, standing on the
ground) are looked for around him, a square of 15 m at a time (`GTPStreetScan`); a passer-by keeps his place on the graph and is
seen beside it, early enough to walk past (`GTPStreetThings.h`, `tools/pedestrians/street_things_test.cpp`). What has no
collision is still walked through, as it is by the player. Where a thing fills the walkway he goes on as he is. Log line
"crowd: street things"; expected: 0 drawn within one.

**The same person from afar and near** (`GTPPersonColours.h`, `-CrowdColours=0` for the colours of the body): the far material
takes skin, hair, top and bottom from one number the engine draws for each instance. Whoever came near got one of 34 dressed
bodies with colours of its own: hair and clothes changed in one frame, and the same outfits came back. The seed is now ours, so
the number of each person is known, and his near body takes the same colours: the tone of the skin (3 tiles of the atlas), the
hair, the cloth of the top and of the bottom (`A_CrowdColor_main`; jeans and shoes stay as made). The far clothes, nearly black
in the pack, go up to 0.42 for men and 0.46 for women, from
black by grey blue and brick to beige over navy (`-CrowdLightClothes=0`: 0.28 and 0.34, darker, and green over mauve for men). The hue goes
once round with that number, so a quarter of the people came in lilac or pink over bottle green, and the lightest in lime. The hue now
starts a little earlier and most of the pink ones are passed over (`FKeeper`, `-CrowdFewPinks=0`: neither): about 11 % are left, and the
lightest wear beige over navy. The engine draws the numbers in the order of the instances, so a number passed over stays with an
instance of no size, about seven for ten people. The skin comes from the same number, so as many are kept of each: 45 % fair, 30 % between,
25 % dark, as before (`far_people_test.cpp` allows two points). Whoever comes back finds his own body again when nobody took it. The cut
of the clothes and of the hair may still change. Two men out of five looked bald: hair loss and the buzz cut, a mere paint, are
now drawn five times less often (`CrowdScantHairShare`), and the buzz cut takes the short hair painted for the player. Log:
"crowd: colours".

**Four ways to dress** (`GTPPersonColours::EWardrobe`, `-CrowdWardrobes=0`: one for all). Skin, hue and lightness come from one number, so
on the films of 25 December a street wore one line of the colour chart: khaki, grey and mauve. There is now a far mesh of a man and one
of a woman for each of four wardrobes, with its own numbers of the material: the usual one (two in five), a pale one (white, light blue,
cream), a deep one (slate, navy, burgundy, brick) and a dark one (black). The near body gets the same, so nobody changes clothes on the
way. In the model the tops of 14 people who pass are alike half as often (11 % of the pairs instead of 20), with as many of each skin.
Eight far meshes instead of two: a few more draw calls, no more people, to be measured. Log: "crowd: clothes", with everything else the
far material could be told. Neither compiled nor seen in the game when written.

**Winter clothes** (`GTPWinterClothes.h`, `-CrowdWinter=0`: the four wardrobes). Even with four wardrobes a colour is never stronger than 0.4 in
the far material, and the trousers always have the opposite hue of the top. A copy of that material reads two colours of the instance
instead, a coat and trousers, after the five numbers that say what he does. They come from a list for December: more than half of the
coats are dark (black, charcoal, navy), four in ten neutral (grey, camel, khaki, brown, off-white; more light grey, camel and beige since
the film of 2026-12-26, where the whole looked dark), one in twenty is red, blue or mustard; the
trousers are jeans, black or grey, seldom beige. The same person always wears the same, near and far; the skin and the hair are drawn as
before, and no longer hang on the clothes, so nobody has to be passed over. Two far meshes are enough again instead of eight. The near
jeans stay as City Sample made them. The copy is Epic content, out of Git: `tools/pedestrians/make_far_clothes.py`, an editor script, makes
it in `/Game/MetaHumans/GTP/FarClothes` and never changes the original. Without it the game says "crowd: winter clothes: OFF" and dresses
people as before. Log: "crowd: winter clothes: on, coats dark N, neutral N, vivid N". Checked by `winter_clothes_test.cpp`; neither
compiled nor seen in the game when written.

**Less black, and folds in it (`CrowdLessBlack`, 1; 0: the first list).** On the films of 26 December nearly everybody is dark on dark, and that dark is
empty: 0 to 5 of 255 in full daylight, no fold, no seam, a silhouette at night. The list had black at 1.2 % of the light where cotton gives back 3 or 4.
Dark cloth is now lifted to 3.4 % at least, its hue kept, near and far alike, and the trousers of the pack that hardly shine get the sheen of its
jeans. Three dark tops in ten are drawn again among the others, and a dark top goes less often over dark trousers: 15 % of the people are dark from
head to foot instead of 40. Whoever is put in the street is dressed after those within 25 m of him (`UGTPCrowdSubsystem::DressApart`), and a body with
the top of somebody close by, in the same colours, is not the first one given: in the model 1.2 % of the pairs are alike instead of 6.5. Log: "crowd:
outfits: N full characters, N dark from head to foot, N pairs dressed alike within 8 m". Criterion on film: black cloth between 15 and 45 of 255 in the
sun, no pair alike within 8 m on three films of 60 s. Checked by `winter_clothes_test.cpp`. Not compiled nor seen when written.

**Everybody stands his own way (`CrowdOwnStands`, 1; 0: as before).** On the films, people who wait stand in rows with the same legs apart, arms along
the body, and half of them play the same loop. City Sample has ways to stand recorded for each sex and build, seven to forty seconds long, in which one
shifts his weight and looks about: four for each of the six bodies (`GTPBodyKinds::Stands`, files listed in `tools/pedestrians/more_stands_files.txt`;
missing ones fall back to the loops of before). The one he will take is chosen while he walks at his pace, other than that of the nearest person of his
sex and build, and his walk is slowed down with it, so that he stops into the pose he keeps. Three more things to do with the hands (`GTPArms.h`): arms
crossed, hands clasped before him, hands behind his back. Who waits at a crossing takes one of seven ways by his place in the group, never the way of who
stands beside or behind him; before a window and among those who listen, half of those who did nothing do one of them; who has a bag uses his free hand.
And who calls has his elbow 15 cm under his shoulder: it was level with it, the arm straight out before him. Log: `crowd: own ways to stand: ...` at the
start, `crowd: ways to stand: N people stand within 30 m, in N ways (N with the hands), N pairs alike within 3 m` (five ways at least for ten people).
Tests: `arms_test.cpp`, `body_kinds_test.cpp`, `errand_test.cpp`.

**What people carry (`CrowdBags`, 1; 0: the boxes of before).** The bags were boxes of the engine in one plain colour, which went through the leg, and
nobody had anything on his back. City Sample has backpacks made for each of the six bodies, two handbags and a briefcase (143 MB of files, listed in
`tools/pedestrians/bags_files.txt`). Of a hundred people 24 have something in the hand (women a handbag of two kinds or a paper bag, men a briefcase or a
paper bag) and 13 a backpack (`GTPCarry.h`); backpacks come in eight cloths, handbags and briefcases in seven leathers, paper in five colours. A backpack
hangs from `spine_05`, where its straps lie on the shoulders: read by laying each mesh over the bodies and a sweater of the pack, not by eye in the game.
The paper bag is made at the start from `GTPCarry::PaperBag`: folded gussets, open at the top, two cords, 290 triangles. The arm is held a little away
from the body, so that the bag hangs beside the thigh, and the fingers close on the handle (`GTPArms::FArm::Curl`). With a backpack nobody puts his hands
behind his back, two walkers in five hold a strap, and nobody sits on a bench. The phone is City Sample's too. What is dropped falls as it is.

The pack's own material lays pictures of cloth of 4K and 8K over a bag: 350 MB more on the disk for something seen for a few seconds. After the copy,
`tools/pedestrians/make_bag_materials.py` (editor script, once) gives the meshes a light material of ours and has their pictures cooked at 1024, 512 for
the phone: 15 MB of video memory for the 13 pictures all seen at once, about 25 with the meshes (worked out, not measured). A mesh that has not been
through it is not worn: a paper bag instead, no backpack, the slab for the phone. Rays meet none of them, as for the bodies. Log: `crowd: bags: on; N of
10 meshes of the pack in the project`, `crowd: carried: of N people within 30 m, N have a bag in the hand and N a backpack`. Tests: `carry_test.cpp`,
`python3 tools/pedestrians/make_bag_materials.py`.

**They notice the player** (`GTPGaze.h`, `-CrowdNotice=0` as before): on the film he ran past people at less than a metre and
nobody looked nor moved. Whoever sees him run up steps off his line about a second before (`GTPBodySpace::FromRunner`, 95 cm)
and goes back afterwards; not who has his back to him. Heads turn to the player who runs within 7 m or stops within 2.2 m, 65
degrees at most, for five seconds at most when he only stands there; otherwise people look round them a little, more when they
stand. The head and the neck are turned on top of the loops (`UGTPPersonAnim::TurnHead`). Tests: `gaze_test.cpp`,
`body_space_test.cpp`; log: "crowd: notice".

**Letting each other pass** (`GTPWalkFlow.h`, `-CrowdFlow=0` for each on his own): nobody knew of anybody on the walkways, and
where several met five or six people walked in one another. Ten times a second each looks two seconds ahead: whoever will be
second where two ways cross slows down, whoever catches up somebody slower walks past him when the walkway is wide enough and
behind him otherwise, three seconds at most. Offline, 300 people round rue de la République: somebody within 45 cm of somebody
else 3.95 then 1.33 % of the time, three others within 1.5 m 1.01 then 0.68 %, pace kept 99 %. What is left is mostly people who
start over a crossing together. Test: `tools/pedestrians/walk_flow_test.cpp`; log: "crowd: letting others pass".

**Stepping aside in time** (`GTPSidestep.h`, `CrowdAvoid=0`: as before). On the film of 26 December a man met two people abreast on a
crossing and went through both, arms and chest. The push that keeps bodies apart came when somebody was 1.6 m ahead, half a second
before they met, the pushes of two people took each other back, and the lines of the graph do not change on a crossing. Now whoever
has a body near the player looks two seconds ahead: everybody he would meet rules out the ways to go on that end in him, each of the
two does his half of the way round (optimal reciprocal collision avoidance), and he takes the way nearest to his own among those
left, between two people as well as past one. He comes back to his line at leisure. Held up, his place on the graph waits for him; held up
for a second he makes himself smaller and bears to his right. As a last resort two bodies part at 42 cm. The player, his gun, cars and
walls keep their rules. Whoever passes somebody closer than 85 cm turns the near shoulder back, up to 26 degrees, and keeps looking
before him (`CrowdShoulders=0`: not); two who walk together do not. Offline, on the walkways of the map where the film was made, 36
bodies, two and a half minutes: 8 times one through another within 25 m, then none; from side to side 54 times a minute walked, then
5; nobody held longer than 1 s; about 0.02 ms a frame. Test: `tools/pedestrians/sidestep_test.cpp`; log: "crowd: stepping aside". Not
seen in the game when written.

Offline, on the walkways of the city (`tools/pedestrians/walk_purpose_test.cpp <Map>.walkways.csv`), a person and a
minute: turned round 1.00 then 0.24 times, stepped onto a crossing 2.27 then 0.35 times, 47 then 65 m from where he was a
minute before. The other tests: `gait_test.cpp`, `person_ahead_test.cpp`.

In the log every ten seconds: "crowd: appeared before the player's eyes within 110 m" (0 expected), "crowd: bodies: ...
not drawn" (0 expected), "crowd: steps: the ball of a foot slips ... cm" (from where it lands to where it leaves, in the street; under 5 expected; the older "crowd: feet" line reads the ankle, which rolls over a foot that does not move, and is no measure of it; each body trims its own pace on its feet, `GTPGait::FTrim`), "crowd: bodies look ...
degrees off the way they go" (under 15 expected), "crowd: crossings: ... waiting at the kerb" and, for the cars, "a person" among what holds them.

## City Sample characters (default; `-CrowdCitySample=0` for the mannequins)

The 24 near characters are assembled from the City Sample Crowds subset under `/Game/Crowd` (outside Git): body, three
garments and a face that follow the body by leader pose. On by default since candidate 43: at the gate of candidate 42
the packaged game held a game p50 of 11.49 ms with them (budget 13) and logged no material error.
`-CrowdCitySample=0` brings back the mannequins of before (the player's own body mesh); a project without the pack
falls back to them by itself and says so ("crowd: assembled City Sample characters off, mannequins"). With the
mannequins the log names their body and materials ("crowd: mannequin material slot …").

### Head material

`M_Crowd_Head_v2` (`/Game/Crowd/Character/Shared/Materials/MetaHuman`) fails one permutation in the SM6 cook: the Nanite
base pass (`TBasePassCSFNoLightMapPolicy`, `FNaniteVertexFactory`) needs 65 SRVs and D3D allows 64. One failed
permutation leaves the whole hierarchy without a shader map, and the packaged game logs "Loading a material resource
None with an invalid ShaderMap" and "Tried to access an uncooked shader map ID" as soon as a head loads (the crowd's and
Nicolito's, which use the same hierarchy). The editor never asks for that permutation, so it shows nothing.

City Sample meets the same failure and answers it in its own `DefaultEngine.ini`: `r.Nanite.AllowSkinnedMeshes=0`, with a
comment that names `M_Crowd_Head_v2` and its more than 64 SRVs. Our `[SystemSettings]` has the same line since
candidate 41: the Nanite permutation of skinned meshes is no longer compiled, Epic's material stays untouched, and the
packaged game has no `LogMaterial: Error` with the crowd or with Nicolito (gate of candidate 41). It also means no
skeletal mesh of the game can be drawn through Nanite.

### Cost of the near characters

Each near character follows the economy of the legacy pedestrians and of the AI cars: beyond `NearDetailDistance` (20 m)
no shadow and the body's level of detail `NearFarLOD` (2), the garments at the body's level (`bSyncAttachParentLOD`);
the pose is refreshed 20 times a second beyond 15 m and 12 times beyond 25 m (`bNearReduceAnimRate`), every frame for
a body that falls. Settings in `[/Script/GTPMass.GTPCrowdSubsystem]`.

### Animations of the assembled characters

The City Sample bodies have the MetaHuman skeleton, not the mannequin's: walk, idle, run and the hands-up loop are baked
for it under `/Game/MetaHumans/GTP/Anims` (`tools/character/retarget_player_animations.py`, prefix `MH_`). The hands-up
loop is `MH_A_HandsUp` (`CrowdHandsUpAnimation`); while it is not baked the mannequin's own is played and the log says
"ANOTHER SKELETON". `-GTARun` saves what the player sees when the hold-up succeeds
(`Saved/Screenshots/gtarun-aim.png`, `gtarun-aimclose.png`): the states it counts say nothing of the pose shown.
