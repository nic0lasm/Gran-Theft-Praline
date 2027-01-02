# Cost of AI and police cars, and how to go past 3 + 3

*French version: [vehicle-cost.fr.md](vehicle-cost.fr.md)*

Status: analysis and a first switchable step (2026-11-10). Nothing here is
measured per component yet: the numbers marked *estimate* come from the
known measures and from reading the code, and the bench decides.

## 1. What one car costs

Known measures: before the 0.3 optimisations, 6 AI cars with drivers added
about 10 ms of GPU time (about 1.7 ms per car, 0.3 thread, M1 profile); the
provisional budget of ADR-0002 is 0.17 ms per car; the 0.3.0 release, with
all systems on, measured p95 44.5 ms for a target of 42 ms.

| Part | Side | What it is | Cost driver | Already done |
|---|---|---|---|---|
| Body mesh | GPU | 1.5 M triangles at LOD 0, skinned (wheel bones) | triangles x skinning, Substrate materials | forced far LOD beyond 25 m |
| Shadows | GPU | moving caster: its virtual shadow map pages are redrawn every frame | number of pages touched | no shadow beyond 25 m; lights never cast shadows |
| Lights | GPU | head, tail, brake lights (3-5 per car), police: 2 more | lit pixels x lights | unshadowed |
| Driver | GPU | skinned character at the wheel | skinning, shadow | hidden, no pose update, no shadow |
| Chaos physics | CPU | 4 wheel traces, suspension, 3 sub-steps | per car per frame | none |
| AI decision | CPU | obstacle sweep, queue along lanes, lights, junctions | per car per decision | none |
| Animation | CPU | wheel animation blueprint | per car per frame | none |
| Drawing | CPU | 4 glass meshes + body + wheels, draw calls | per visible car | not drawn beyond 150 m |

The GPU side is the one that limits the M1 (frame time is GPU bound in all
measures), so it comes first; the CPU side matters once there are 12 cars or
more.

## 2. How to go past 3 traffic and 3 police cars

| Idea | Side | Expected gain (estimate) | Risk | State |
|---|---|---|---|---|
| Driver decisions by distance: every frame under 35 m, 10 Hz under 90 m, 4 Hz beyond | CPU | 60 to 80 % of the sweeps of far cars, about 0.1 to 0.3 ms at 12 cars | low: pedals keep their last value | done, `-VehicleLod=1` |
| No pose refresh for a car not drawn | CPU | small, 0.05 ms per hidden car | low | done, same switch |
| Police light bar dark beyond 60 m | GPU | about 0.1 ms per police car out of view range | none | done, same switch |
| Far cars as kinematic ghosts: physics off beyond 90 m or out of sight, the car slides along its lane | CPU | the whole Chaos cost of far cars, about 0.2 ms per car | medium: re-enabling physics near the player, queues and junctions must keep working | proposed, test after the bench |
| Impostor mesh (LOD 3, about 2 k triangles) beyond 60 m | GPU | about 0.3 ms per far visible car | medium: import work (import thread) | proposed |
| Pool cars instead of spawning and destroying | CPU | removes spawn hitches | low | proposed |
| Limit live cars by cost, not by count: far cars out of sight count for one third | both | lets traffic reach 8 to 12 live cars for the cost of 5 | low | proposed |

The ghost mode is the one that decides whether 12 cars is reachable on the
M1, which is why it is next after the first measure.

## 3. The switch and the one-command test

- `-VehicleLod=1` (or `bVehicleLod=True` under `[/Script/GranTheftPraline.GTPTrafficNetwork]`)
  turns the three first rows of section 2 on. Default off until measured.
  Distances: `LodNearDistance` 35 m, `LodMidDistance` 90 m, `LightBarDistance` 60 m.
- `tools/perf/vehicle-count-bench.sh <build_dir>` runs the bench at 3, 6 and 12
  cars, each with the switch off and on (`COUNTS="3 6 12"`, `POLICE=1` adds a
  2-star police chase, `DURATION=90`) and writes `vehicle-cost.md`. It uses
  `tools/perf/bench.sh` (branch feat/perf-bench) and needs the Mac.
- Reading the result: the cost per car is the slope between 3 and 12 cars of
  GPU p50 and of frame p95; the switch is kept on if p95 does not get worse
  and the slope drops.

## 4. Ghost mode and car pool (measured 10 Nov 2026)

- `-VehicleGhost=1` (or `bVehicleGhost=True`): past `GhostDistance` (90 m) from
  the player an AI car turns into a ghost: physics and the Chaos vehicle off,
  it slides along its planned path 20 times a second under the same stops as
  a driven car (bends, the car ahead along the lanes, red lights, junction
  stop lines), on the ground found a few times a second. It is driven again
  inside `GhostWakeDistance` (70 m), at the ghost's speed. No sweep for
  ghosts. Logic in `GTPTrafficGhost.h`, checked by `tools/vehicles/ghost_test`.
- `-TrafficPool=1` (or `bTrafficPool=True`): a car taken away is hidden and
  kept, then reused for the next spawn, instead of destroy and spawn.
- Police cars are driven by the police director, not by an AI driver: they
  never turn into ghosts.
- `tools/perf/vehicle-count-bench.sh` now runs three tiers per count: none,
  `-VehicleLod=1`, then `-VehicleLod=1 -VehicleGhost=1 -TrafficPool=1`.

Measured on 10 Nov 2026 (M1 Pro, profile m1, street-demo, 90 s, build
4c7906b, map 799c8d5 with facade LODs): 12 cars with
`-VehicleLod=1 -VehicleGhost=1 -TrafficPool=1` give frame p50/p95
28.9/38.8 ms, 86 % of frames under 33 ms and no hitch, the same as 3 cars
(28.9/38.2). Without the tiers, 12 cars give 41.5/55.0.

## 5. Parked cars as instances (switch, not measured yet)

- `tools/city/parking.py --map <Map>` writes `Content/City/Traffic/<Map>.parking.csv`:
  one slot every 5.6 m where the measured carriageway leaves 2.1 m between the
  outer lane and the kerb, 15 m away from the junctions, 70 % of the slots
  taken (the same ones at every run). About 1,100 slots on the whole
  presqu'île zone.
- `-ParkedCars=1` (or `bParkedCars=True` on the traffic network) spawns
  `AGTPParkedCars`: one hierarchical instanced static mesh per model
  (`SM_Parked_<Name>_A` from `tools/vehicles/unreal/import_parked_static.py`),
  body colour per instance in `PerInstanceCustomData[0..2]`, no shadows,
  faded out between 120 and 150 m, simple box collision. No physics, no tick.
- Not done yet: swapping a parked instance for a real car when the player
  walks up to it (to steal it).

## 6. Far traffic and the CPU budget per car (measured 11 Nov 2026)

Measured on 11 Nov 2026 (M1 Pro, profile m1, street-demo, 90 s, build
d0f7aea, every case with LOD, ghosts and pool; the route varies by about
1.5 ms). Frame p50/p95 in ms:

| Case | Driven + far | p50 / p95 |
|---|---|---|
| d12 | 12 + 0 | 18.2 / 28.2 |
| d25 | 25 + 0 | 20.0 / 35.2 |
| d12-f13 | 12 + 13 | 17.9 / 28.3 |
| d40 | 39 + 0 | 20.1 / 34.3 |
| d12-f28 | 12 + 28 | 17.9 / 29.6 |
| d16-f24-p | 16 + 24, parked cars | 18.0 / 28.2 |

Far traffic costs about 0.1 ms of CPU, and 0 to 1.3 ms at p95. The AI
drivers cost 0.37 ms at 39 cars. Past about 16 driven cars, the p95 goes
over 33 ms: that cost is the GPU drawing the cars. 40 perceived vehicles
hold with 16 driven cars and 24 far ones (p95 28.2 ms). More driven cars
need a cheaper draw: earlier LODs or a shorter ghost distance.

The aim is 25, then 40 vehicles in view without 25 or 40 Chaos cars with a
driver. Past the ghost distance, a car does not need to be an actor at all.

- `-FarTraffic=N` (or `NumFarCars` on the traffic network) creates
  `AGTPFarTraffic`: N more cars past the ghost distance, with no physics and
  no driver at work. The switch turns the ghost mode on. They are drawn in
  one of two ways:
  - puppets (default): cars of the traffic classes, spawned once at the
    start. Each is kept at its lowest LOD, with no shadow, no pose update and
    no collision, hidden past 150 m, and moved by `AGTPFarTraffic`;
  - instances (`-FarInstances=1`): moving instances of the parked car meshes,
    one `InstancedStaticMeshComponent` per model, with no actor at all. This
    needs good `/Game/Vehicles/Parked` meshes; without them the game falls
    back to puppets.
- A far car follows the lanes and takes a random next lane at the end. It
  keeps 8 m to the car ahead on its lane, driven cars included, and stops at
  red lights. Junction claims and the obstacle probe are left out: at that
  distance nobody sees two cars cross. The logic is in `GTPTrafficFar.h`,
  checked by `tools/vehicles/far_test`.
- Handover: a far car that comes within 90 m of the player swaps with the
  farthest driven car, which is a ghost by then. With puppets the two cars
  swap roles: the puppet becomes a driven car (a ghost, waking up at 70 m),
  and the driven car becomes the puppet of that far car. The same car stays
  in view, colour included. With instances, the driven car takes the far
  car's lane, position and speed, and the far car takes the driven car's
  old place. When no driven car can be freed, a far
  car out of sight that comes within 50 m starts again elsewhere. One in
  view keeps going and never vanishes. Out of sight, a far car past 250 m or
  at a dead end also starts again elsewhere, 120 to 250 m away.
- Fixed at candidate 63: a puppet's AI driver had no network (made by
  `CreateCar`, never started), so `PlaceGhost` did nothing at its first
  handover. The puppet stood still where it was, with no route and no
  decisions, counted as a driven ghost stopped for nothing; taken away and
  reused from the pool, it came back where it had been put away. Gate 60's
  default pass: 0 of 22 driven cars moving at 102 s, 13 to 17 "nothing
  ahead". Its -GTARun pass: 1 936 "reused on lane", cars left over 250 m
  behind taken away as far, put back where they stood, and taken away again.
  `CreateCar` now gives the driver its network, and the "traffic cars" line
  counts the driven cars "not driving (no route or no decisions)".
- Gate 61's video (candidate 61 still had the frozen puppets): the player's
  van, stopped where the player gives up, thrown over the roofs with the
  passers-by around it, and a car floating over the camera at the end.
  Probable cause, from the code, not proven: a frozen car taken from the
  pool got its collision back where it had been put away, and the chase
  script puts away the car in front of the van; a kinematic car appearing
  inside a simulated one makes the solver throw it out. Two guards since:
  a car `PlaceGhost` cannot place is destroyed, never turned back on; and a
  ghost rides at the height it stood when it became one only when that is
  a car on its wheels (spawn height minus 80 cm to plus 60 cm), otherwise at
  its spawn height on the ground found down to 1 km, with the line
  "traffic: ... off its wheels: ridden at N cm".
- One owner for a car (after gate 81, whose -GTARun pass crashed at 152 s on
  an index past the end of the list of driven cars). Read in the code, not
  seen in a log: the chase script hands every car with an AI driver near the
  player's to the network to be taken off the road, far traffic puppets
  too. A puppet went to the pool and came back as a driven car, with its
  collision, while the far traffic still moved it at every tick; at its
  next handover it was listed a second time among the driven cars, and
  taking it away removed two entries in one pass. Since then the network
  refuses a puppet (line "traffic: ... is a far traffic puppet, not taken
  away") and a car that is in the pool already, and a handover never lists
  a car twice (line "far traffic: puppet ... was a driven car already").
- Perceived traffic is the driven cars plus the far cars: palier C (25) is
  `-Traffic=12 -FarTraffic=13`, the target (40) is
  `-Traffic=12 -FarTraffic=28`.
- CPU budget: every 5 s the game logs one line,
  `traffic budget: D driven (G ghosts), P pooled, F far | drivers x ms/frame
  (y us per driver tick), network z ms/frame, far w ms/frame`, Shipping
  included.
- One command: `tools/perf/traffic-perceived-bench.sh <build_dir>` measures
  12 driven cars (palier B reference), 25 and 40 driven cars, then 12+13 and
  12+28 with far traffic, and 16+24 with parked cars. It writes the table
  and the budget lines. Parked cars and `-FarInstances=1` need the
  `/Game/Vehicles/Parked` meshes in the build; puppets do not.
- One Mac slot: from the root of the clone,
  `caffeinate -dimsu tools/perf/traffic-pass-mac.sh` packages, runs a 30 s
  control launch, then each case. Every step runs under a time guard:
  package 50 min, control 3 min, a case 2 x (duration + 60 s). Past its
  limit, a step is killed and the pass stops. A heartbeat line is written
  every minute. `DRY_RUN=1` checks the paths and guards without Unreal.

## 7. Draw cost of the driven cars (swept 11 Nov 2026: not a lever)

Swept on 11 Nov 2026 (candidate 09429f1, M1, fixed camera, 75 s per case, 16
driven and 24 far cars, no police): all six cases stay between 13.5 and 14.4
ms at p50 and between 25.2 and 27.0 ms at p95, with 100 % of frames under 33
ms and no hitch. That spread is noise, so neither the ghost distance (60 to
90 m) nor the full-detail distance (8 to 20 m) is a lever, and the defaults
(90 m, 20 m) stay. Traffic CPU stays at 0.3 ms or less.

Past about 16 driven cars the GPU is what limits. Two distances set what a
driven car costs to draw, and both can now be set on the command line, in
metres:

- `-GhostDistance=M`: cars past M are ghosts and wake up again 20 m nearer.
  Far cars hand over at the same distance. The default is 90.
- `-LodNear=M`: full LOD and shadow only under M, `FarLOD` beyond (default 2,
  or `-FarLOD=N`). The default is 20.
- One command on an existing build:
  `caffeinate -dimsu tools/perf/traffic-lod-sweep-mac.sh <build_dir>`. It
  runs 6 cases of 75 s with 16 driven and 24 far cars: g90-l20 (today),
  g75-l20, g60-l20, g90-l12, g90-l8 and g60-l8. It uses a fixed camera by
  default, or the demo route with `DETERMINISTIC=1` (`-DemoDeterministic=1`).
  Each case has a time guard. The sweep stops when the screen is locked, and
  `DRY_RUN=1` checks it without the game.
- Since the next candidate, the defaults are 16 driven cars and 24 far cars,
  with tiers, ghosts and the pool on and parked cars off.
  `-Traffic=0` also turns the far cars off.

## 8. Draw levers per driven car (switches, not measured yet)

Past about 16 driven cars, p95 goes over 33 ms on the M1, and the GPU is the
limit. These levers cut what each driven car draws. All of them are off by
default, so the game is unchanged without a switch. Distances are in metres,
and a negative value means never.

- `-CarDriverDraw=M`: the AI driver's body is hidden past M.
- `-CarLightDistance=M`: the car's lights are off past M. Far cars have none.
- `-CarRenderStatic=M`: the body is drawn static past M. There is no skinning
  and no velocity pass, and the wheels stop turning there. Far cars are static
  too while it is on.
- `-CarNearLOD=N`: LOD N under the full-detail distance, instead of LOD 0.
- `-CarShadows=0`: no car casts a shadow, even when near.
- One command on an existing build:
  `caffeinate -dimsu tools/perf/car-draw-bench-mac.sh <build_dir>`. It runs
  11 cases of 75 s with a fixed camera and 24 far cars, in about 26 minutes:
  - base and cheap (all levers but shadows) at 16, 20 and 24 driven cars;
  - each lever alone at 24.

  It has the same time guard, screen-lock test, heartbeat and `DRY_RUN=1` as
  the sweep.
- `-FarLean=0`: the far puppets stay whole. By default they are lean: no
  translucent glass, no engine-sound tick and no actor tick. The glass is the
  suspect for the cost of far traffic at night (+1.4 ms p50, +3.4 ms p95) and
  in the rain (+2.9 ms p50, +5.8 ms p95), which day scenes do not show.
  Translucent glass is lit by every street lamp and fogged in the rain. To be
  measured at night and in the rain, with and without the switch.
- Measured on 11 Nov 2026 (M1, 24 driven and 24 far cars, fixed camera,
  single 75 s passes, about 2 ms of noise), GPU p50/p95 in ms:
  - base: 15.0/26.9;
  - all levers ("cheap"): 12.2/24.6;
  - static past 30 m alone: 12.3/24.9;
  - near LOD 1: 12.8/25.4;
  - lights: 13.1/26.4;
  - driver and shadows: noise.

  Since then, the default is `StaticRenderDistance=3000` (static past 30 m),
  and `-CarRenderStatic=-1` turns it off. Lean puppets are off by default
  until Nico approves them (`-FarLean=1`).
- A lever goes into the defaults only if p95 at 20 or 24 driven cars stays
  under 33 ms with no frame over 100 ms.

## 9. Lite seated drivers (switch on by default)

Every traffic, far and police car seats a full player character
(BP_PlayerCharacter, the game mode's pawn). Each one ticks its camera,
spring arm, camera director and movement. On world C that is about 44
characters, and the Windows CPU profile shows 3 to 4 ms per frame in camera
logic plus about 3 ms in movement. `SeatOccupant` now makes a seated
non-player driver lite: no actor tick, no controller tick, no tick on any
component but the meshes, cameras and spring arms off, movement None.
Leaving the car (`ReleaseCharacter`) restores exactly what it turned off.
`-DriverLite=0` keeps the drivers whole.

## 10. Traffic over the whole streamed quarter (11 Nov 2026)

The quarter network has 1,043 lanes over about 1.3 × 1.5 km, against a few
dozen on the street. Spawns used to draw a lane at random from all of them,
so most tries landed on lanes far outside the spawn ring.
`AGTPTrafficNetwork::LanesInRing` now keeps only the lanes whose bounding box
reaches the ring, and both driven and far cars draw from that list.

Measured off Unreal on the quarter's lanes.csv (400 player positions, 20 tries
each), the share of tries that land in the ring went:
- for driven cars (40 to 250 m): from 8.2 % to 83.9 %;
- for far cars (120 to 250 m): from 6.5 % to 75.5 %.

The quarter has 124 junctions with lights and 471 signal heads. A head whose
streamed cell was not loaded at start finds its ground when it comes within
draw distance. It stays hidden until then, instead of floating or being
buried.

## 11. Car lights by day (12/11/2026, to measure)

The PC diagnostic counted up to 44 car lights on in broad daylight on street-demo. The code turns none on by day: the environment's headlights only come on at night, on the nearest `LitCars` cars. These lights come from the car blueprint, always on, on every traffic car.

Fix: `MakeCheap` now switches the blueprint's lights off on traffic cars, puppets and police (the player keeps theirs). At night, headlights stay the environment's, capped at `LitCars`. `-CarBPLights=1` restores the old behaviour for the A/B. No wreck effect exists in C++: a wreck only draws what the blueprint adds in `OnWrecked`.

## 12. Traffic no longer wrecks itself (12/11/2026, to measure)

A car has 1,000 health and loses 0.12 per cm/s of impact above 300 cm/s: wrecking in a single hit takes a speed change of about 310 km/h. Only an infinite-mass body produces that: a ghost car (kinematic, teleported along its lane) brushing a driven car. Hence 0 to 5 wrecks in 90 s with a fixed camera.

Rule: a hit between two AI cars, or from a moving kinematic body, no longer deals damage unless the player's car is one of the two. Walls still damage. `-TrafficCrashDamage=1` restores the old rule. The log names every ignored hit and who caused each wreck.

## 13. Heavy cars leave their finest level sooner (25/12/2026, to measure)

At the slowest place of the drive, one Clio of the traffic was drawn at level 0, 637,728 vertices. Read in the assets:

| Car | Level 0 | Level 1 | Level 2 | Level 3 |
| --- | --- | --- | --- | --- |
| Clio (1.49 M triangles; 208 and Kangoo have the same shares and sizes) | up to 11.6 m on foot, 12 m driving | 8 %, about 119,000 | 2.7 %, about 40,000, forced past 20 m | 0.8 %, about 12,000 |
| City Sample car, two parts (not in the traffic today) | 144,000 vertices | parts from 6.5 and 17 m | from 10 and 35 m | none |
| City Sample police car, two parts | 172,000 vertices | same kind of sizes | same | none |
| Parked, static | about 6,500 triangles | half | quarter | eighth |

The distances of City Sample's cars are reckoned for the same radius and are not read in the game.

A mesh of more than 150,000 vertices now leaves its finest level at 6 m from its middle, on foot (`GTPCarLevels.h`, checked by
`car_levels_test`; 8 m when he aims, since the engine goes by the size on the screen). Only that size is changed, in memory,
when the first car of the kind starts: no asset changes. The player's car keeps its finest level. In the picture, the
velocities and the shadows alike: the engine files read here have no level of their own for the shadows of a skinned mesh.
A second, lighter body for the shadow alone was left out: its shadow would fall on the finer body in stains. In the model, nine
cars queueing round his go from 3.7 to 2.4 million triangles; what is left is mostly the one car beside the camera.

Our three cars are one surface with one material: they have no inside, engine or underbody to leave out. City Sample's have,
but their underbody shows in the wheel arches: they are left whole, and the log gives the triangles of each piece.

Switches: `-CarLevels=0` as before, `-CarFine=M` for the distance. Log: "car levels: ..." once per mesh (levels, distances,
vertices, pieces), then every 5 s the cars drawn by level, the shadows, and which are at their finest. If that is not enough,
the next step is in the editor: a level of about 25 % between 0 and 1, in the `LODS_` asset of each car, which rebuilds its
`SKM_` (300 MB each, not in Git: a copy first). Not compiled nor seen in the game when written.

## 14. Lamps lit by day on cars that come back into the picture (25/12/2026)

In a street at 2 pm, 16 cars of 69 had their four lamps on (`GTPEnvironmentSubsystem::FindNewCars` gives them: two headlights,
one tail light, one for the indicator or reverse). A car past `DrawDistance` leaves the picture, and it came back by
`SetVisibility(true, true)`, which shows all that is attached to its body: the lamps with it, while the subsystem took them for
out already. The same call showed again broken windows and bodies hidden on purpose.

`AGTPVehicle::ShowInPicture` now puts out of the picture what was in it, piece by piece, and brings back those pieces only.
Lamps are left out of it both ways: they belong to those who switch them (the subsystem, the police for its light bar). The
subsystem also puts right a lamp that something else has switched. By night the lit cars stay within `LitCars` again.

`-CarLampsKept=0`: as before. Log, every 30 s: "car lamps: N cars, N to be lit, N lamps on, N put right since the last line"; by
day the second and third are 0. Not compiled nor seen in the game when written.

## 15. Treads and plain ovals put on by the code (26/12/2026)

**Holed wheels.** On a picture of a street a wheel showed two thin black sidewalls with the road between them. Read in the
three source models: the wheels were cut out of a car made as one surface, seen from outside, and there is no tread where the
wing hid it. The twelve wheels have one on their lower half only, so that each shows its hole at every turn.

**Badges.** They are painted and modelled in the cars, and the brands rule (`docs/qa/brands-rule.md`) keeps them out of any
build. The models are not in Git and stay as they are.

`UGTPCarTrimSubsystem` puts small pieces on the cars within 30 m of the view (`GTPCarTrim.h`, checked by `car_trim_test`): a
tread all round each wheel, 4 mm under the modelled one, which still shows where there is one; a plain oval over each badge
that can be read (Clio and 208 front and rear, Kangoo front), a thin metal rim and a dark dome. They wear the car's own
material, one point of its textures each: same rubber, same metal, same light. An oval goes in with the dent under it. Left as
they are: the scribbles of the 208 (edge of the bonnet, right of the tailgate), which spell nothing.

Cost, reckoned and not measured: six draws and about 8,000 triangles per car near the view (each face is there twice, one of
them culled), no shadow, no ray tracing, one look round every 0.2 s, two cars fitted at most each time.

Switches: `-CarTyres=0` (the holes), `-CarBadges=0` (the badges), `-CarTrimNear=M`. Log: "car trim: ..." at the start, once per
model (4 treads and 1 or 2 ovals expected, no "NOT THERE" nor "NOT AS MEASURED"), then every 30 s. Checked on the source models
outside the game: no badge comes through its oval, no hole left at any turn. Not compiled nor seen in the game when written.

### Lit lamps at night (2/1/2027)

At 22:00 the street views showed cars with dark fronts: the lamps of the ten nearest light the road, but they are lights
without a body, and the headlights are only painted in the car's texture. The same subsystem now lays a lit glass on each
headlight and each tail light of our three cars, from dusk on, as far as 250 m: an ellipse that follows the painted glass, 1 cm
before it (measured on the source models, nowhere under it but for 0.01 % of the Clio's tail lights). Same paint as the lenses of
the traffic lights, 15 middle greys for the headlights, a third of that for the tail lights, as much when one of the ten nearest
cars brakes. Out on a wreck, at the end of a car dented by more than a quarter, and from inside the player's car. The police car
is another model: its paint for bulbs and reflectors (`MI_Veh_Light`, City Sample) can shine and carries the amounts at 0. They are
set to 1, as bright as the other cars' (its own 750 nits are made for a sunlit picture), the brake lights as on ours.

Cost, reckoned: one component, two draws and 640 triangles seen per car, none by day. Switches: `-CarLamps=0` (as before),
`-CarLampGreys=N`, `-CarLampNear=M`. Log: "car trim: ... with lit lamps" every 30 s. Not compiled nor seen in the game when written.
