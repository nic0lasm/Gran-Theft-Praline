# Missions and activities

*French version: [missions.fr.md](missions.fr.md)*

Decision and alternatives: [ADR-0014](../adr/adr-0014-missions-framework.md). An activity is a short
job with a goal, a failure and a payment, without a story or a named character. A story mission has people and lines on top:
the first one is "The Pralus round", below.

## How a mission runs

- **Start**: a marker (map, from 0.9) or a point in the street. Standing in the start zone shows
  the prompt "Start: <title>". Starting is refused while another mission runs, during the
  cooldown, once done (non-repeatable) or while a prerequisite is missing.
- **Objectives**: played in order. The HUD shows the hint text, the map shows the waypoint.
  Events that arrive before their objective begins are ignored.
- **Failure**: arrested, dead, a time limit, or a rule of the objective (car destroyed, car
  abandoned). A card offers Retry or Give up. Retry resumes at the last checkpoint or restarts
  (per mission); the clock of the attempt restarts; nothing was paid.
- **Success**: the money reward is paid once, the completion is counted, the game saves.
- **Save**: completion counts, cooldowns, running mission and its checkpoint. Loading resumes
  the running mission at its checkpoint.

## Data

`GranTheftPraline/Content/Data/Missions/`: `missions.csv`, `objectives.csv`, `zones.csv`,
`strings.tsv`, and for the story `dialogues.csv` (the lines) and `people.csv` (who stands where). Objective types: `GoTo` (zone, `max_stars`), `EnterInterior` (interior id),
`WaitEvent` (event name, `min`), `EnterVehicle` (vehicle tag, `search_zone`), `DeliverVehicle`
(zone, `min_health`, `abandon_m`, `abandon_s`), `LoseWanted` (`hold_s`), `Talk` (zone, `dialogue`,
`max_stars`: on foot, the mission waits for the end of the lines). Rules checked by CI
(`tools/missions/mission_test`): see [ADR-0014](../adr/adr-0014-missions-framework.md).

```
g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/missions/mission_test/mission_test.cpp -o mission_test
./mission_test GranTheftPraline/Content/Data/Missions tools/missions/mission_test/fixtures
```

## What the framework reads and sends

| Read from | What | Used for |
|---|---|---|
| Police (`UGTPWantedComponent`) | stars, arrest, `player.arrested` | LoseWanted, GoTo `max_stars`, failure |
| Reference interior | current interior id, `holdup.cash_taken` (value = euros) | EnterInterior, WaitEvent |
| Traffic and vehicles | driven vehicle tag, health, distance to the mission car, `vehicle.destroyed` | EnterVehicle, DeliverVehicle |
| Player | position, `player.died` | zones, failure |

| Sent to | Command |
|---|---|
| Economy (shops thread) | `GiveReward(amount, runKey)`, paid once per run key |
| SaveGame (ADR-0013) | mission data, written when the save is dirty |
| Police | `EnsureStars` (flee activity), through `ReportCrime`, no change to the police code |
| Interface | objective hint key, waypoint zone, result, Retry or Give up card |
| Traffic / parked cars | `SpawnVehicle` (tag near a zone) if no matching car exists |

## Story, mission 1: the Pralus round (`story_pralus_van`)

- **Story**: Lulu, at the foot of Louis XIV, offers a job: the delivery van of Pralus, full of pralines, in rue
  Édouard-Herriot. The delivery man is on the telephone on the pavement. Nono swaps the plates in rue Grolée. Lulu pays in
  rue de la Barre and speaks of the Baron, who sells fake Pralus pralines. The shop in rue de Brest is not in the finished
  streets yet, so it is the van that is stolen.
- **Objectives**: 1. talk to Lulu. 2. go to rue Édouard-Herriot (checkpoint). 3. steal the van. 4. go to Nono's with
  two stars after him. 5. deliver in rue de la Barre, with no star. 6. get out and talk to Lulu. 1,200 €, paid once a run.
- **The call**: who never played it gets a call from Lulu after 10 s of freedom (no mission being played, no star, more than
  20 m from him), once a game, and "follow the pink mark" stays 30 s at the top of the screen. Dialogue `call_<mission>`, text
  `mission.invite.<mission>`, both required for every mission of the story. Log: `story: called about ...`.
- **Out of it on the way**: a second out of the van and the screen says to get back in, the mark over it (`afoot_hint`);
  not when he left it within 60 m of the delivery. The mark used to stay at Nono's, where nothing happens on foot.
- **Losing the police**: stop the van at Nono's, within 10 m of the point and under 12 km/h for 2 s. The picture goes dark
  for 5 s ("Nono pulls down his shutter and swaps the plates...", `hide_text`); in the dark the stars
  fall and the police leave, whether they saw him or not, and the van comes out in rue Childebert (`hide_exit`), 400 m from
  the delivery instead of 900 by the quays. Who shakes the police off by himself goes to Nono's all the same, for the plates
  (`hide_always`, `alone_hint`). The rule is written on the screen. With no room in rue Childebert the van stays where it is.
  Log: `mission: the car comes out at ...` or `NO WAY OUT`. A star earned during the delivery
  leads back to Nono.
- **Blocked before Nono's**: the van stopped for 4 s within 70 m of him with the police after it (16 s without them, a red
  light is not enough), or left within 70 m and the player come on foot, is hidden too (`hide_near_m`, `hide_near_s`,
  `afoot_near_hint`, `done_hideout_near`): Nono's men fetch it, and he comes out at the wheel in rue Childebert. The 4 s come
  before the 12 s of the arrest at the wheel. Log: `mission: he came in on foot, the car is fetched at ...`.
- **The way kept clear**: as long as he has to go there, the traffic keeps off the lanes that lead to Nono's over the last 150 m
  (`clear_m`, `GTPClearWay.h`), and off the whole way from the van as soon as it is there to steal (`clear_to`): no car is put there nor turns in there when it has another way, those there drive on, and out of
  sight they are taken away (beyond 120 m one that stands goes even when seen). Police cars come all the same. `-TrafficClearWay=0`: as before. Log: `traffic: N lane(s) kept
  clear over 150 m ... on the way there: ...`. He was arrested 58 m from Nono's in a queue of rue Grolée in the first game played.
- **The van**: parked in rue Édouard-Herriot, just past the junction of rue des Archers, where a queue blocked the way out, then brought against the
  kerb (`GTPKerbSide.h`, by the walkways of the passers-by) when nothing is in the way; the delivery man stands on that
  pavement. Log: `mission: the car goes against the kerb` and `story: beside the car, on the pavement`.
- **Nothing parked ahead of it**: from the mission taken until the theft, no car is parked within 30 m of the van (`KeepParkedOff`), and
  those that stand there go, out of sight or beyond 80 m. One parked 8 m ahead was hit a second after the start, 4 times in 15. For
  every mission that gives a car (`spawn_vehicle`). Log: `traffic: no car parked within ...`.
- **Delivered from a queue**: stopped for 4 s within 60 m of the end, or come on foot with the van left within 60 m, it is
  delivered (`near_m`, `near_s`, `done_near`): Lulu says to leave it there. One night test never ended, 36 m away.
- **The ground under people**: looked for within 1.5 m of the player's street, else the person waits for him to come nearer;
  looked at again until he is 25 m away. At the wheel the street was taken 90 cm too low: Lulu was put 6 m under rue de la
  Barre (first game played). Log: `story: ... waits`, `story: ... set down again`.
- **Night**: by Lulu, at the foot of the statue, some light and no lamp to be seen (no wall within 4.5 m). At Nono's, a lamp on the wall behind him and a little light before him (`lamp` in `people.csv`, in lumens), lit
  with the street lamps. Log: `story: a lamp of ...`.
- **Failure**: arrested, dead, van destroyed, under 20 % health or left over 150 m away for 25 s. Retry takes up the theft
  again, with a van in its place. No clock. A game left in the middle offers it again from Lulu.
- **On the screen**: a pink diamond seen from 400 m and on the edge of the map; the names of
  two starts close together go one under the other, the story then the nearest first (`GTPHudLabels.h`); lines at the bottom centre, Enter (or A on
  the pad, during a talk) passes to the next. With nobody to speak the mission goes on by itself.
- **People** (`GTPStory.h`): dressed by the crowd, always the same for the same number, there within 120 m only; bullets,
  blows and cars do not touch them. No logo: the name Pralus is in the texts only.
- **Switch**: `Story` in `DefaultGame.ini`, section `GTPStorySubsystem`, at 1 (offered) since 2 January. A file
  `Saved/Config/GTPStory.ini` with the line `Story=0` wins over it, without building the game again, and `-Story=0` or `-Story=1` wins
  over both. At 0 its people do not exist. Log: `story: offered by ...` or `story: NOT offered by ...`.
- **Criterion**: played from start to end in under ten minutes, three times out of three, never stuck; taken up again after a
  death and after an arrest; won at least once by a slow driver (`-MissionTestKmh=25`). First played on 27/12: one out of three, in 639 s; two
  arrests at the wheel in queues. Corrected since, not compiled nor played again when written.

## Activity 1: rob the shop (`act_holdup_shop`)

- **Pitch**: walk into the fast-food restaurant on place Bellecour, have a cashier empty the till
  under threat, get away from the police.
- **Start**: in the street in front of the restaurant (zone `z_start_holdup`).
- **Objectives**: 1. enter `fastfood_bellecour`. 2. wait for `holdup.cash_taken` (any amount > 0;
  the loot itself goes to the player's money through the till, not through this mission).
  3. lose the police: stars at 0 for 2 s, within 180 s.
- **Failure**: arrested, dead, 180 s ran out. Retry restarts at the entrance. Cash already taken
  stays with the player or is lost by the economy rules (the police can recover it), not decided here.
- **Reward**: 150 € for a clean escape (on top of the loot). Repeatable, 60 s cooldown.
- **Fake danger**: the alarm (`holdup.alarm_raised`) is not an objective: the police thread's
  response to the crime is the pressure.
- **Depends on**: reference interior (till, hold-up script, `ReportCrime`), combat (threat).

## Activity 2: steal a car to order (`act_order_car`)

- **Start**: rue de la Barre, north-east of the square (`z_start_order`). A car is parked within 30 m
  (`order_car@z_order_search`), or a little further when there is no room; the marker follows the car itself.
- **Objectives**: 1. drive it. 2. deliver it in rue Jean-de-Tournes (`z_garage_fictif`) with at least 40 % health.
- **Failure**: car destroyed, gone or too damaged; left over 150 m away for 20 s; 600 s; arrested or dead.
- **Reward**: 400 €. Repeatable, 60 s cooldown.

## Activity 3: lose the police (`act_lose_cops`), not offered yet

- **Start**: rue de la République (`z_start_flee`); two stars at the start (`ensure_stars=2`).
- **Objective**: stars back to 0 for 2 s, within 300 s. 250 €.
- Held back (`HeldBack` in `DefaultGame.ini`) until a flight has lost them once by itself: in the tests the police
  always came back. `-MissionsAll` offers it.

## Activity 4: time trial (`act_time_trial`)

- **Start**: rue de la Barre (`z_start_trial`); a car waits close by, any other one will do.
- **Objectives**: get into a car (the clock starts at the wheel only, `clock=off`), three checkpoints by rue
  Édouard-Herriot and rue Jean-de-Tournes, finish in rue Stella. 150 s. 300 €.

## Activity 5: courier run (`act_courier`)

- **Start**: rue de la République (`z_start_courier`), on foot, about 580 m: rue des Archers, rue
  Édouard-Herriot, place Bellecour, statue of Louis XIV. 300 s. 120 €.

The hold-up needs the restaurant open and its till: it is offered with `-Interiors=1 -HoldUp=1` only.

## Automatic test

`-SkipTitle -MissionTest [-MissionTestRuns=3] [-MissionTestOnly=<id>] [-MissionTestQuit]` (`GTPMissionTest.h`) plays every
activity offered to its end, three times: on foot along the pavements to the start, the E key, then what the screen asks,
on foot or at the wheel. It then gives one up with the keys, and dies in the middle of another. One line a play, then
`mission test: <id> 3/3 done` and `mission test: over, 12/12 plays done, give up ok, death ok`.
Criterion: three out of three, or the activity goes into `HeldBack`.

The story mission is played with the others (12 plays then, 9 with `-Story=0`), another way each round: 1. straight through; 2. he dies in the
chase, tries again with Enter, and passes the lines with the key; 3. he stops, is arrested, and tries again.
`-MissionTestTrips=0`: straight through each time. `-MissionTestKmh=<n>`: how fast he drives (45), 25 for somebody slow. By
itself: `-Story=1 -MissionTestOnly=story_pralus_van`. 60 m from Nono's the police are put after him again when he had lost
them, so that the hideout is seen with them there. Chased, he passes a queue by the lane or the pavement that is free instead
of waiting in it (`-MissionTestPass=0`: he stays; log `he passes it on the left`, `past the queue`). He waits for the end of
an arrest before the next play. The time said at the end sets apart that of the failure asked for. Log: `mission test: lost in
the chase (...)`, `taken up again at objective 1`,
`heard out in N s, N person(s) there`.

**The car of a mission is not left in a dead end** (25/12). The third time trial was lost against walls: its car had been
parked in the street that ends at the edge of the map west of place Bellecour, nose to the end, and the test's driver
went back to that end for the whole 150 s. A mission's car now stands beside a lane from which some way goes on, as
long as such a place is free within 120 m (`-MissionCarDeadEnd=1`: as before; the street's own parked cars are unchanged). The
test's driver no longer follows a lane that ends there: he heads for the nearest one that goes on, and backs off turning
round the same way. Log: `traffic: parked ... N in a street that ends`. Not compiled nor played when written.

**The test's driver waits in a queue** (26/12). In three runs (9 plays each) 27 to 37 cars were taken off the road before
him. 70 of his 110 halts were at a plain red light: a lane sees red for 19 s, he lost patience after 4 and took away the car
ahead, then the next one. Two in three of these cars went during `act_order_car`, which gives 600 s and takes about 115. He
now stays behind the traffic for up to 45 s (`-MissionTestPatience=4`: as before), except while an activity's clock has less
than 180 s left, as in the time trial, where he keeps on clearing his way. When he does take a car away the line names the first
car of the queue, what stops it and, at a junction in use, who keeps it. At the end: `mission test: N car(s) taken off the road
before him, K of them with the clock running, ...`, by cause. Criterion: fewer than 10 by his own choice; a play lasts
longer than before. "traffic heads" names who keeps a junction too. Not compiled nor played when written.

## Scripted scenarios

`-MissionStart=<id> [-MissionStartDelay=<s>]` starts a mission by itself once the game has run that long,
so a scenario of the methods thread can combine it with `-TestDrive=<name> -TestVehicle -SkipTitle` and read
the log: `LogGTPMission: mission: <id> done in N s` or `<id> failed after N s: <reason>`. Example, lose the police:
`-SkipTitle -MissionsAll -MissionStart=act_lose_cops` (the framework raises 2 stars, the test drive or the tester gets away).

## Activities 4 and 5 (data only)

- **Time trial** (`act_time_trial`): start place Bellecour, three checkpoints along rue de la République in a
  car, at most one star at the last one, 150 s. 300 €.
- **Courier run** (`act_courier`): start rue Mercière, on foot to the garage spot, then to place des Terreaux,
  240 s. 120 €.

## Done when (0.9)

The three activities played from start to end, three times each, in a packaged build without
a blocker; failure and retry work; the reward is paid and saved; start from the map or from a
point in the street; merge gate held. Cost with no active mission: 0 ms.

## Unreal adapter (`UGTPMissionSubsystem`)

World subsystem, off with `-Missions=0` (nothing is created). It reads the player pawn, the wanted
component (stars, arrest banner) and the driven `AGTPVehicle` (actor tag, health, wreck), feeds the
runner and executes its commands. Tables are read from `Content/Data/Missions/`; the interim save is
`Saved/SaveGames/GTPMissions.txt` (written beside, then moved over) until ADR-0013 carries it.
Tests without the interface: `-MissionAutoStart=1` starts a mission on entering its zone;
console `GTPMission.Start <id>`, `.Retry`, `.Abort`, `.TagVehicle <tag>` (tags the car you drive).
Delegates for the other threads: `OnStartAvailable`, `OnObjective`, `OnFailed`, `OnSucceeded`,
`OnReward(amount, runKey, mission)`; getters `GetWaypoint` and `GetStartMarkers` for the map.
Wired to the real APIs of candidate 9: `OnArrested` and `EnsureMinStars` (police), `OnVehicleWrecked` and
`SpawnParkedVehicle` (traffic), `OnPlayerDied` (combat). Still missing: the interior id accessor (reference
interior, step 7), so the hold-up cannot start its first objective yet; the economy `AddMoney` (the reward
is broadcast on `OnReward`). Zones are real
vertices of named roads of the city data (rue de la République, rue Confort, rue Mercière,
place des Terreaux).
