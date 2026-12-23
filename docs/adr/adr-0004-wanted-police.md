# ADR-0004: Wanted level and police pursuit

*French version: [adr-0004-wanted-police.fr.md](adr-0004-wanted-police.fr.md)*

## Status

Proposed on 2026-11-10 for the version after 0.3 (code written in the cloud,
not yet compiled or measured on the Mac).

## Decision Makers

nic0lasm (project lead)

## Summary

A GTA-style wanted system in four small pieces, built on the 0.3 traffic
code (ADR-0003) instead of a new AI stack:

1. **Rules without the engine** (`GTPWantedLogic.h`): crimes add heat, heat
   gives 1 to 5 stars, police sight keeps the level, hiding loses it,
   a close police car and a stopped player mean arrest. Plain C++, tested
   outside Unreal (`tools/vehicles/wanted_sim/wanted_test.cpp`, run in CI).
2. **`UGTPWantedComponent`** on the player controller: the single entry
   point `ReportCrime(kind, location)`, the sight test, the arrest and the
   state the HUD reads. Any system can report a crime through it
   (pedestrians, weapons later).
3. **`AGTPPoliceDirector`**: spawns police cars on traffic lanes out of
   sight, drives them (straight at the player when seen, along the lanes
   towards the last known position otherwise), removes them out of sight
   when the level is gone.
4. **HUD**: five stars top right, solid in pursuit, flashing while the
   police search, a blue bar for the search time left, a red bar for the
   arrest, an "ARRÊTÉ" banner. Added to `AGTPHUD` without changing the
   driving panel or the prompts.

## Rules (all values in `FGTPWantedSettings`)

| Crime | Heat | Reported by |
|---|---|---|
| Car taken from its driver, window broken | 25 | `AGTPVehicle::BeginEnter` |
| Person hit by the player's car (> 12 km/h) | 35 | `AGTPVehicle::OnBodyHit` |
| Car hit (> 12 km/h) | 12 | same |
| Police car hit | 45 | same (tag `GTPPolice`) |

Stars at 20, 60, 120, 220, 360 heat. The same crime kind counts once per
2 s. Search time after the last sighting: 14 s + 4 s per star. Arrest:
police within 7 m for 3 s while the player is on foot or below 12 km/h.
Arrest clears the level, makes the player step out and freezes them 3 s.
Fines, losing weapons and a respawn at a station come with the money and
weapons systems.

## Performance budget (M1, ADR-0002)

Police cars cost like traffic cars (same cheap mode: no far shadows, far
LOD, no shadowed lights). Units per level: 1, 2, 2, 3, 4 stars, never more
than `MaxUnits` (2 on M1 until the traffic cost is measured, `-PoliceMax=N` up to 3 for tests). Command line: `-Police=0` turns everything off, `-WantedStars=N` forces a level after 5 s (`-WantedDelay=S`), `-WantedHold` keeps it; a `wanted:` line every 2 s is logged while wanted. Light bar: two unshadowed point
lights per car, switched only when the blink phase changes. The director and
the wanted component do nothing at zero stars except one cheap check.
Target: p95 ≤ 42 ms with three police cars and traffic; to be measured.

## Limits of this first stage

- Cars chase in a straight line when they see the player, otherwise by
  lanes: no pathfinding through the city, no roadblocks, no spike strips.
- Police stay in their cars: arrest is by proximity, no officer on foot.
- No siren sound and a generic car (traffic cars, or `PoliceVehicleClass`
  once a livery exists; real livery and logos stay outside Git).
- Every crime is reported; witnesses and the police radio come later.
- No helicopter at 4-5 stars.

## Coordination

- Lanes, AI drivers and the HUD belong to the 0.3 thread: this work only
  adds `FGTPLaneFollower::SetGoal`, `AGTPTrafficNetwork::PickNextToward`, a
  friend declaration and one HUD method.
- Pedestrian hits: the pedestrian thread calls
  `UGTPWantedComponent::ReportCrime(EGTPCrimeKind::HitPedestrian, Location)`.
- No map change: everything appears at runtime.

## Spawn hitch fix (2026-11-11)

The M1 bench showed one hitch (47 ms CPU spike) each time police units appear: a unit was a full player character (with its gameplay camera system) plus a car, created in one frame, and destroyed when the level was lost, about every 110 s. Now: the car, the driver and the light bar are created on three successive frames; units are kept `IdleLifetime` (150 s) after the level is lost, driving the lanes with lights off, and a kept unit far from a new chase is moved near the player out of sight instead of being created again; `PoliceDriverClass` lets a light character without camera replace the player's character.

## Combat crimes (2026-11-11)

Added for the combat framework, reported through `ReportCrime` (heat): assault 15, shots fired 20, armed threat 25, killing 60 (2 stars), killing a police officer 130 (3 stars). Shots and threats count once per 5 s (a burst), the other crimes once per 2 s. Not yet checked: witnesses (every crime counts).

## Witnesses (2026-11-11)

A crime counts only if somebody saw or heard it (`GTPWitnessLogic.h`, tested in CI): a police car in sight within 60 m reports it at once; a person in sight within 25 m calls the police 4 s later; shots and killings are heard without sight (police 120 m, people 40 m); the person directly involved (the driver pulled out of a car, a person hit by a car) counts as a person who saw it. Nobody around: no heat. `-Witnesses=0` makes every crime count at once (tests, scripted demos); `bRequireWitnesses=False` in the config does the same. Pedestrians are found among the pedestrian actors near the crime; people drawn only as far crowd are not witnesses.

## Cost of a police unit and `-PoliceLite=1` (2026-11-12)

M1 Shipping, fixed scene, `-WantedStars=2 -WantedHold -PoliceMax=6`, 600 s: GPU p50 18.1 ms and p95 29.2 ms against 13.2 / 20.2 without a chase, so about 0.8 ms (p50) and 1.5 ms (p95) per unit. Estimate by part (not measured per part): the roof lights are two unshadowed point lights with one lit at a time, about 0.05 to 0.1 ms per car; the emissive material and the seated driver cost almost nothing; the rest (about 0.6 to 1.3 ms) is the car body at full detail with its moving shadow, because a chase keeps every unit within 25 m of the player, so none gets the far LOD or the shadow cut. `-PoliceLite=1` (default off, for A/B): one light per car whose colour alternates, lights only within 30 m, shadow and full detail only within 15 m (instead of 25 m), and at most 3 units unless `-PoliceMax` is given. Expected: about 0.1 ms per unit from the lights and a third to a half of the body cost beyond 15 m; to be measured with a chase scene at 3 and 6 units, Lite off and on.

## Officers on foot, shooting and the search (2026-11-12)

Rules in `GTPPoliceTactics.h` (plain C++, tested in CI by `tactics_test`), behaviour in `AGTPPoliceOfficer` (a light body, no navigation mesh yet: it steers straight and slides along walls).

- **Out of the car**: with the player on foot within 35 m of a unit, or at any time for a stuck unit within 60 m, the director puts an officer on the ground; quota by level 1/2/2/3/4, at most `MaxOfficers` (3, `-PoliceOfficers=N`, 0 = cars only; 2 with `-PoliceLite=1`). They count for sight, witnesses and arrest like the cars.
- **On foot**: they run (4.3 m/s, slower than a sprinting player: officers alone do not catch a runner, the cars and the stars do) at the player while seen, to the last known position otherwise, then sweep a circle around it that widens by 0.6 m/s from 15 m up to 60 m, one sector per officer.
- **Shooting**: never at one star; at two only for 20 s after the player fired, threatened or hit someone; from three stars on sight within 35 m with a clear line, through `UGTPWeaponComponent::FireAt`. Aim improves and fire speeds up with the level (spread 2.5 at three stars, 0.35 less per star; 1.1 s down to 0.5 s between shots).
- **Off duty**: 15 s after the level is gone out of the player's sight, all of them after 60 s.
- Not done: roadblocks and encirclement (logic in `feat/police-roadblocks`, frozen until the alleys scenario), a run animation (config `RunAnimation`, `-PoliceRunAnim=`), real paths through alleys.
- Demo and proof: `-WantedStars=3 -WantedHold -PoliceOfficers=3` with the player on foot; the `wanted:` trace gives `officers=N`, the log `police: officer out`.

## GTA-style chase when the player drives (2026-11-13)

`GTPPoliceTactics::Profile(stars)` is the escalation table, tested in CI. Level 1: one car at 70 km/h, no ramming. Level 2: two cars at 90 km/h, every other car comes from in front of a moving player (spawn point 100-170 m ahead within 35 degrees of the direction of travel, out of sight). Level 3: three cars at 105 km/h that ignore the obstacle probe (they ram traffic and the player's car), and two roadblock cars (a V across a road the player is driving along, 140-240 m ahead, handbrake on, lights on; they go once the player is past them, or 8 s after the level is lost). Levels 4 and 5: four cars at 120 and 135 km/h. A unit slower than 15 km/h with something within 12 m ahead for 1.5 s shoves through it for 3 s (levels 2 and up). Cars use the lanes at 90 % of the chase speed with the lane's posted limit ignored, and a harder driving setup (lateral 6 m/s2, braking 7 m/s2, gap 3 m, throttle gain 0.8; since 2026-11-19 the braking planned is 4 m/s2 with a brake gain of 1; since 2026-12-23 lateral 8 and braking 6 m/s2, three cars at level 2 and four at level 3, see `docs/gameplay/wanted.md`). `MaxUnits` is 4 (3 with `-PoliceLite=1`). Officers on foot, arrest and shooting are as described above. Not compiled when written; StateTree, AI Perception and EQS are not enabled in the project yet, so these rules stay plain logic until then.

## Crimes, arrest, death, hiding (2026-11-13)

The combat events (shot, threat, damage, kill) now feed the wanted component, so every row of the crime table in `docs/gameplay/wanted.md` has a source (`BindCombat`); police officers carry the `GTPPolice` tag so a hit on one is HitPolice or KillPolice. Out of sight the search runs 2x faster for a still player far from the police, and a change of car out of sight keeps 35 % of it (`FGTPWantedState::ShortenSearch`, tested). Officers also get out when the player has been still in a car for 2 s. Arrest warns once (`OnArrestWarning`), takes the weapon and ammunition, and respawns the player at a `GTPPoliceStation` target point or the player start; death clears the level at the respawn. Light bars are brighter (3000 cd, 4500 cm) and shown to 120 m so they read from the end of the street. StateTree is enabled in the project but these rules stay plain logic: the tested headers are the contract, a StateTree would only call them. Not compiled when written.

## Perception and EQS for the police (2026-11-13)

Decision of 12/11 applied in part. **AIPerception**: every police unit (driver controller of a car, officer on foot) gets sight and hearing (`UGTPPoliceSenses`, one eye per unit, on the AI controller that already possesses the pawn: the view point is the pawn's, a controller without a pawn sees from the world origin). Sight 65 m, 100 degrees either side, memory 6 s; shots and crashes are reported as noise events and make units head for the noise without holding the level. `-PolicePerception=0` off, `1` perception only, default both (a unit sees the player when either the old line test or perception does; the `wanted:` log line carries `perceived=` so the PC logs show whether they agree before the old test goes). **EQS**: the search points of the officers come from a query built in C++ (`UGTPPoliceQueries`: ring around the last known position, scored by distance from the player; `-PoliceEqs=0` off). Roadblock sites still come from the traffic lanes: EQS knows no lanes, a custom generator over them is the next step. **Unit states** (Idle, Pursue, Search, Arrest, Block) are `GTPPoliceBrainLogic.h`, tested in CI; they drive the siren and are logged (`brain=`). **StateTree is not adopted yet**: an asset cannot be filled by Python (the tree editor API is C++ templates only), so it needs a small editor module and a compile step; the states above are the graph it would encode, and the tasks would call this header. Not compiled when written.

## Roadblock sites by EQS, warning on screen (2026-11-13)

Roadblock sites now come from an EQS query with a custom generator over the traffic lanes (`UGTPEnvGenerator_RoadblockSites`, geometry in `AGTPPoliceDirector::CollectRoadblockSites`), refreshed every 4 s while a roadblock is wanted; the random lane scan stays as the fallback. The arrest warning shows "POLICE ! NE BOUGEZ PLUS !" under the banner position for 2.5 s and the nearest police car sounds its horn for half a second (no voice asset: free assets only). Not compiled when written.

## Chase speed held near 70 km/h (2026-11-16)

Cause read in our own code, reproduced in CI (`tools/vehicles/wanted_sim/chase_speed_test.cpp`): `GTPDrive::Decide` brakes for the end of the path it knows (v² = 2 a d). A police car on the lanes knew its lane plus 50 m and drove with the lane follower's calm city settings (braking 3.5 m/s², bends at 2.2 m/s²), not with its unit's chase settings: asked 105 to 135 km/h by the escalation table, it was held between 67 and 82 km/h at every lane change. Fix: the unit's settings go to its follower (`FGTPLaneFollower::SetSettings`), and a follower that ignores the posted limit plans as many lanes ahead as the speed asked needs to brake (`GTPDrive::PathNeeded`); bends are watched from the braking distance instead of a fixed 40 m (`GTPDrive::BendHorizon`, unchanged up to 52 km/h, so the city's traffic drives as before). The chase demo (`-PoliceChaseDemo`, the player's car driven by the script): its pedals no longer go through Chaos's reverse-as-brake, which is made for a key held down (same rule as `AGTPVehicle::SetAIDriveInput`), and the firm throttle no longer applies when the drive logic asks for none. `DemoDrive` lines carry `gear=` and `rpm=`, `DemoChase` lines `peak=`. **Packaged game, door 41** (log read on 16/11): the demo car never fled; it reached 26 km/h, turned into a lane whose way ends on the quay and stood still from its 8th second to the end, held up with nothing ahead, while the `-GTARun` chase step passed on stars and units. The first 50 m of the route were drawn at random because the follower planned before `bPreferStraight` was set. Fix: the flags are set before the first plan; exits are chosen by the open road behind them first (`GTPDrive::OpenRoad`, 250 m searched 6 junctions deep), then by straightness; a car held up twice within 15 m (pushed for 3 s, still there) is put on a lane with open road 80 to 150 m away, as at the end of the lanes, with its physics off for half a second (the solver undid the teleport of the simulated car: first smoke of 16/11, the car was back where it stood seven times in a row); and the chase step of `-GTARun` also wants 150 m really driven (`driven=`, `peak=` in its line), so a car that does not flee fails the step. The player's own car: nothing in our tuning caps it (top gear of the City Sample saloon is good for far more than 200 km/h at 5 400 rpm); not measured. Not compiled when written. **Measured in the smoke of 16/11** (`DemoDrive` lines, stolen car Car05): 3 to 8 km/h for 4 s in first gear at 4,300-4,850 rpm, 49 km/h after 15 s in fourth; the engine speed follows the driven wheels, which therefore turn far faster than the car moves: the cars made from City Sample spin their wheels and hardly accelerate (tuning of the generated vehicles, traffic thread), which this change does not fix. The chase step of `-GTARun` is limited to 90 s instead of 170. A chase car more than 6 m off its lane for 1.5 s, or at the edge of the river, is also put on another lane (`FGTPLaneFollower::OffPathMetres`): on the quay it went down the bank, 7 m from its lane and 2 m below the street.

## The pursuit and its end measured by the run (2026-11-19)

The chase step of `-GTARun` looks at the player's car and counts units; at candidate 43 it passed with police cars averaging 1 km/h. The director now counts what the player would see (`FGTPChaseTally`: speed of the chasing cars, distance of the nearest, time within 80 m) and four steps of the run read the wanted level in the packaged game: `witness`, `pursuit`, `outcome`, `wasted` (table in `docs/gameplay/wanted.md`). The chase script takes two orders from the run: stop scripting the level, and give up (the car stops). No rule of the police changed in this lot: it measures. Not compiled in the cloud; first numbers come with the first gate that runs it.
