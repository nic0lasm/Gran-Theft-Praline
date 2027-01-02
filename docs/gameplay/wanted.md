# Wanted level and police (gameplay)

Code: `GTPWantedLogic.h` (rules, tested in CI), `GTPWanted.*` (component and director), `GTPPoliceTactics.h`, `GTPPoliceOfficer.*`. Decisions: ADR-0004.

## What earns stars

Each crime adds heat; stars are a step of the heat (1 at 20, 2 at 60, 3 at 120, 4 at 220, 5 at 360). A crime counts only if a witness could see or hear it (`GTPWitnessLogic.h`); `-Witnesses=0` makes every crime count. A witness's line of sight ends 150 cm above the place of the crime; the thing the crime is done to (the stolen car, the car that hit somebody) and the player never cut it. When nobody saw it, the log line `crime N not witnessed` says how many people were near and what cut the nearest person's view.

A crime of one kind is looked at once every half second (`FGTPCrimeReportGate`): a car scraping another is a hit at every contact, and at gate 85 one collision was reported 26 times in three frames, each time asking every person of the map for a line of sight. The log says how many reports were left out.

| What the player does | Crime | Heat | Stars alone | Reported by |
|---|---|---|---|---|
| Takes a car (seen) | CarTheft | 25 | 1 | `AGTPVehicle` |
| Runs into a pedestrian | HitPedestrian | 35 | 1 | `AGTPVehicle` |
| Crashes into another car at 30 km/h or more, mostly his doing | HitVehicle | 12 | 0 | `AGTPVehicle` |
| Runs into a police car at 15 km/h or more, mostly his doing | HitPolice | 45 | 1 | `AGTPVehicle` |
| Hurts someone (gun or fists) | Assault | 15 | 0 | combat events |
| Hurts a police officer | HitPolice | 45 | 1 | combat events |
| Fires a gun (once per 5 s burst) | ShotsFired | 20 | 1 | combat events |
| Points a gun at someone | ArmedThreat | 25 | 1 | combat events |
| Kills a person | Killing | 60 | 2 | combat events |
| Kills a police officer | KillPolice | 130 | 3 | combat events |

Crimes add up: car theft, then a shot, then a hit on a police car is already 3 stars.

**A bump is not a crime** (`GTPCarCrash.h`, tested in `tools/vehicles/wanted_sim/car_crash_test.cpp`; `-CrashFault=0`: as
before). Until 25/12 any touch of a car above 12 km/h was one, whoever drove into whom, and two of them made a star,
however far apart. In nine missions played by the test that day 13 were reported, 12 of them at 28 km/h or less, five
while backing out of a queue; two missions ended with an arrest that began so. What counts now is the speed at which
the two bodies close in, along the line of the touch, just before it: 30 km/h for a car, 15 for a police car, and
his part of it must be the larger one. Being run into, scraping along a parked car and backing into the car behind are no crimes.
Somebody on foot still counts from 12 km/h, run into and not brushed. Knocking over a bench or a lamp was never a crime.
Under one star, what he did is forgotten after 60 s without anything more. With the speeds of that day's log, three of the four plays with such touches
reached a star; none would now. Log: `crash: a crime | no crime, <car> ... at N km/h, N of them his`. Not compiled
nor played when written.

## Escalation

See ADR-0004: level 1 one car at 70 km/h; 2 three cars at 90, one comes from in front; 3 four cars at 105 that ram, two roadblock cars; 4 and 5 four cars at 120 and 135 km/h. Officers get out when the player is on foot or has been still in a car for 2 s, and shoot from 2 stars when the player is aggressive, from 3 otherwise.

**What a unit that rams still brakes for.** From three stars a unit rams: it does not brake for the player's car. Until gate 101 it looked at nothing at all ahead of it, and drove at 105 to 135 km/h into the parked cars, the roadblock cars of its own side, the other units and the people on the road. Gate 93's long take, three then four stars: four units with no wheel on the ground in a minute, one on its roof five seconds after it was made and 1.1 m higher than it was made, one 1.6 m higher six seconds after it backed off from a car 75 cm ahead of its bumper, one that had just slowed from 44 to 6 km/h where a roadblock car stood. Their lines all say `obstacle=-1`; none says what each of them climbed, so the cause is read from the code. A unit that rams now brakes for everything but the man it is after and the car he drives (`GTPPoliceTactics::ObstacleFor`). Held up 1.5 s behind a car nearer than 12 m, at whatever speed, it pushes through it for 3 s; behind a colleague or a person it waits (`IsHeldUp`, `ShovesThrough`), and a unit stopped 4 s far from the player still pushes through whatever holds it. The unit's line in the log says `met=` (nothing, quarry, police, person, other) after `obstacle=`. `-PoliceRamBlind`: as before. Not played yet.

## Losing the police

- Out of sight, the search timer runs (14 s plus 4 s per star). Seen again: it starts over.
- Hiding: out of sight, still (under 1.5 m/s) and more than 80 m from every unit (25 m until gate 75), the search runs twice as fast.
- Changing car (or getting out) out of sight keeps only 35 % of the search time.

## Arrested

A unit within 7 m, for three seconds, of a player on foot who gives up: under 5 km/h with no aim, shot or blow of his for 2 s, or lying on the ground. As soon as they are on him the police shout (`OnArrestWarning`, for sound and subtitle). Then: banner, the weapon is holstered and the ammunition taken, the stars are cleared, and after `BustedSeconds` the player reappears at a TargetPoint tagged `GTPPoliceStation`, else at `ArrestReturnLocation`, else at the player start.

**At the wheel, the time to drive on or to get out** (27/12, `-WheelArrest=0`: three seconds under 12 km/h, as before). A
player stopped in a queue, behind cars, was taken in three seconds. The bar now fills in 12 s with an officer on foot at the
driver's door (1.8 m), in 20 s with the police only within 7 m, and under 5 km/h only: at a crawl in a queue he drives. The
screen says "Police! Drive on or get out: arrest in N s", and with an officer at the door "Get clear or get out, they are
opening the door: N s". Every other officer goes to that door, round the car (`GTPDoorWalk.h`); before, he stayed where he
arrived, at times in front of the bonnet. **A car that struggles is not opened** (2/1): 40 cm gained, forwards, backwards or
shoving the one ahead, and the bar goes down; 15 s at most at one place (8 m), so that nobody rocks there for ever.
`-WheelArrest=1`: 6 s with an officer within 3.5 m, whatever the car does, as from 27/12 to 2/1; four games in six of the first
mission ended there, stuck in a queue. The bar empties as soon as he drives on; getting out he keeps a quarter of it at
most. The arrests at the wheel of `-GTARun` before that date no longer compare.

**A player who runs or fights is not arrested** (`-ArrestStill=0`: anybody on foot within 7 m is, as before). Measured in
the game on 24/12: a player who ran in circles at three stars and more was arrested 3.7 to 6.2 s after the first officer
got out, with 61 to 100 % of his health: no fight on foot could take place. What had filled goes down again, twice as
fast, when he runs off. While the police do not shoot at him (one star, two when he has done no violence) an officer who
keeps within 2.6 m of a runner arrests him all the same. An officer who shoots now stops 5.5 m away instead of 2, follows
once the player is 8.5 m away, and comes up to him when he gives up. Computed (`bullet_body_test`), one fight in twenty
is shorter: at four stars 22 s for a player who runs, 11 s for one who stands and shoots; at five 13 and 6 s. The damage is
unchanged. Log: `wanted: arrest: on foot at N km/h, police N m away, last aim, shot or blow N s before`. Played on
24/12: arrested when still, never while running, from one to five stars; running he lasts over 61 s at three stars, 39 s
at four, 30 s at five.

**An officer with no round left seizes him.** In the same runs officers who had shot all their rounds (48) stayed 1 or
2 m from a running player for 23 s, neither shooting nor arresting him. They now carry 108 (`NpcPistolReserve`), and one
who has none left, or whose gun was knocked out of his hand, puts it away, comes to 0.9 m and arrests a player who has
not fought for 2 s, though he runs, after three seconds within 2.6 m. Log: `police: officer has nothing left to shoot
with`. Not played when written.

**Officers on foot shove no car.** Gate 99's long take, 97 to 107 s: the stolen car stands empty on place Bellecour
(the player gave himself up), two officers run to it and along it, and it goes sideways at 35 km/h, onto its roof and
over the square. No line of the log says why. Probable cause, read in the code and in Epic's reference, not measured:
an officer is a character, and a character's movement pushes every simulating body it runs into
(`bEnablePhysicsInteraction`, on by default, with a push force that is not scaled to the weight of the body); he
walks along what stands in his way, a hand on it. Officers, the player on foot and whoever is put out of a car no
longer push (`GTPOnFoot::NoShoving`; `-PeopleShoveCars` gives the push back). To read at the gate: `police: officers
on foot do not push the cars they run into`, and, if a car nobody drives is still touched by somebody on foot,
`<car>: with nobody at the wheel, touched by <who> …, impulse N; the car up U, N km/h` (six lines a car at most).
Gate 100 showed the same car on its side 16 s after the arrest, then on its roof, with nothing filmed in between: a
car nobody drives now says once a second, twice a car at most, when it is off its wheels or moves at more than
15 km/h: `<car>: nobody at the wheel and it is off its wheels: up U, N km/h at …; on foot within 5 m: <who> (class) at
D m, V cm/s, pushes 0|1; cars within 8 m: <which> at D m, N km/h`. The player's own car says it too when it is off
its wheels: at gate 99 he was still in it, stopped, waiting to be arrested.

**The car of an arrest does not stay for good.** The player is taken out of his car when he is arrested and reappears
at the police station; the car stayed where it was, and at gate 100 the second flight stopped against it on place
Bellecour at 235 s. It is now a car left in the street like one its driver ran from (`GTPLeftCars.h`): taken away
once the player is 80 m away and does not see it. Lines: `traffic: <car>, the car the player was arrested in, stays
at … until he is 80 m away and does not see it`, then `traffic: <car>, left in the street … taken away … far from the
player and out of sight`. `-KeepArrestCars` leaves it. **Not compiled, not played.**

## Dead

When the player dies (`OnPlayerDied`), pending reports are dropped; at the respawn at the hospital the stars are cleared.

## Proof in the packaged game (`-GTARun`, 2026-11-19)

Four steps of the automatic run cover the wanted level, counted on their own line (`GTARun police: N/4 ok`); the seven others keep their line (`GTARun done: N/7 ok`); the crash step, informative, has its own (`GTARun informative: N/1 ok (crash)`, see traffic-mass.md).

| Step | What happens | Passes when |
| ---- | ---- | ---- |
| `witness` (2) | Right after the carjack | A crime phoned in by a person (the victim, a passer-by) reached the police and gave a star. A star forced by the chase script does not count. Fails with `-Witnesses=0`. |
| `pursuit` (4) | The flight goes on for 40 s with the level left to itself (no forced stars, arrest possible), then until the car is on the place the [flight circuit](flight-circuit.md) ends on (the place Bellecour), 20 s more at most | The police follow, and nothing helped them: over the time a chasing car was on the road, the cars average 60 % of the player's own average and never less than 25 km/h (unless they stay within 30 m of him on average: a player boxed in), and a car is within 80 m for 30 % of the time (25 % until 23/12); no replacement car was made nearer than 150 m from the player, and the script never put the player's car back on a lane. Roadblock cars are left out. |
| `outcome` (5) | The player gives up: the car stops and waits | Arrested then released on foot, able to walk, no star left; or killed and back; or the level was lost. Whatever ended the chase since it began counts. An arrest counts only when a police car or an officer was within 10 m when it was made, and when the chase script had not moved the player's car in the 8 s before (the detail says who made the arrest and from how far). Fails when the player is still wanted 60 s after stopping. |
| `wasted` (11) | The player takes a lethal hit through the health component | Dead, back on his feet (hospital point, else the player start) with full health, able to walk, no star left. |

The numbers of the pursuit come from the police director (`FGTPChaseTally`, `GTPChaseTally.h`, tested in `tools/vehicles/wanted_sim/chase_tally_test.cpp`): every frame while the player is wanted, the speed of each chasing car and the distance of the nearest. It logs them every 10 s (`police chase: units mean=... km/h ... nearest mean=... m`), and the chase demo adds `police mean=` and `nearest mean=` to its `DemoChase` line. No unit is ever moved by hand. The cars a level asks for are made in the spawn ring (50 to 120 m, out of sight); once it has had them, a car sent replaces one that was lost (left more than 300 m behind, given up, wrecked) and is made 150 to 255 m away, in front of a moving player when a place is found there: it has to drive to him. The lines count them (`N sent, N of them replacements (nearest made N m from the player)`), and each car says where it was made (`police: <name> on lane N at ..., N m from the player (replacement)`).

Behind a player who drives, a car is made upstream of him (`GTPPoliceUpstream.h`, tested in `tools/vehicles/wanted_sim/police_upstream_test.cpp`): on the lanes that lead to the one he is on, walked back from his place until the distances above are met (50 to 120 m in a straight line for the cars of a level, 150 to 255 m for a replacement), at a place free of cars and out of his sight. It then has his own road to drive and nothing else, and it rolls from its first frame at his speed, 80 km/h at most, as a traffic car does when it is handed back to the solver. Until gate 91 every car was made on any lane of the ring, heading wherever that lane went: in a quarter of one-way streets it had the block to drive round first, and the nearest unit stayed 98 to 165 m from the player on average (gates 83 to 91; at gate 91 no unit came within 97 m). The flank cars of a level (every other one, from two stars) still come from in front; a replacement is looked for upstream first, then in front, then anywhere. The line of the car says so (`(upstream: N m of road to him, rolling at N km/h; N made so, N time(s) no place there)`), and `-PoliceUpstream=0` goes back to the ring alone. Not compiled nor played when written: whether the units now stay in the mirror is for the next gate to say.

**A car that waits for him, units that follow one another, a unit left behind (written after gate 102).** Gates 99 to 102: a unit within 80 m of the player 10, 43, 8 and 5 % of the time, the nearest one 146 to 169 m away on average, with units that drive (at gate 102: 40 km/h on average after a player at 59, no back-off, none given up). The lines of the `-GTARun` pass of gate 102 show the three units behind him on his own road, 130 to 290 m away, braking for one another (`speed=66 km/h obstacle=29.8 m met=police brake=1.00`) and standing in a queue at the corner of the rue Childebert. A car that follows another through the same bends at the same speeds stays the same number of seconds behind it: made 100 m behind a car that leaves its kerb at 20 km/h, it is ten seconds behind, and ten seconds are 160 m once that car does 59 km/h. `tools/vehicles/wanted_sim/police_intercept_test.cpp` replays the flight of gates 93 and 102 second by second: a car that follows from 100 m behind is within 80 m 10 % of the time, 142 m away on average, as the gates measured; a replacement made 150 m behind never comes within 80 m, at its level's speed or at 140 km/h; a car that pulls out 25 to 45 m behind him is within 80 m 63 % of the time at worst. Four changes, three switches:

- **A car waits in a side street** (`GTPPoliceIntercept.h`, `-PoliceIntercept=0`). From two stars, a replacement and the flank cars of a level are made ahead of a player who drives, in a street that leads into the road he takes (the way of the [flight circuit](flight-circuit.md) when a script drives the flight, the exit that turns the least otherwise) and meets it at 26 to 134 degrees, 30 m long or more, 25 m from the junction, never within 8 m of the line of a flight a script drives, out of his sight, at a replacement's distances (150 to 255 m) or a flank car's (80 to 168 m). It stands there, lights on, until he is 2.5 s from it (27 m at least), then drives to his road 30 m past the junction and after him: it gets to the junction 0.8 to 3.1 s after he has passed it. It also goes when he turns off before its street, after 20 s, or once he has stood still for 2 s (gate 103: the player stopped and no police car came for 41 s). One car waits at a time, and only while another drives after him; where no such street is found the car is made as before. While it waits it is not counted in the pursuit's numbers, as a roadblock car is not: it stands by design, and its distance says nothing of how the police drive. Lines: `police: <car> on lane N … (waits in a side street: N m of his way to its junction; N made so, N time(s) no street found)`, `police: <car> pulls out of its side street after N s: he is about to pass | he goes away from it | it has waited long enough | he stands still, …`.
- **A unit left behind is replaced by one that waits** (same switch). From two stars, a unit more than 180 m from a player who drives at 30 km/h and more, for 6 s, made 12 s ago or more, is a unit left behind. While there is one, another unit drives after him and no car waits, a side street is looked for every second at a replacement's distances; when one is found a car is made there, and only then is the unit left behind taken away, out of his sight, one every 10 s at most. Where no street is found nothing changes. Line: `police: <car> taken away out of his sight, N m behind a player at N km/h for N s: a car waits ahead of him in its place`.
- **A unit follows what drives its way** (`GTPPoliceTactics::LeaderSpeed`, `-PoliceFollow=0`): a colleague, a car of the traffic, the car of the man it is after below the ramming levels are followed at a time gap of 0.7 s (the law the traffic's cars follow one another by), no longer braked for as a wall. What stands, creeps under 2 m/s or comes the other way, and any person, is still stopped for.
- **A unit left behind may drive faster** (`GTPPoliceTactics::CatchUpKmh`, `-PoliceCatchUp=0`): from two stars, past 60 m from a player who drives, its top speed rises from its level's (81 km/h on the lanes at two stars, 94 at three) to 140 km/h at 150 m, and is never under his own speed. It holds as soon as the police know where he is, seen or told by radio after a crime: a unit 150 m away does not see him, it sees at 65 m. Bends, obstacles and the end of the road slow it as before. The replay says what this is worth on this circuit: the first car 25 m nearer on average, a replacement made before the quay 15 to 21 m nearer, one made after it no nearer, and not one second more within 80 m: it counts on a long straight, not between two corners.

The line of a unit ends with `leader=N km/h top=N km/h waits=N s behind=N s` (-1: follows nothing, does not wait). Not compiled nor played when written. The lanes of the map have few side streets: on a 255-lane file of the quarter, walked along the circuit, a street is found from about a fifth of the places of the flight, three to six streets a lap, before the game refuses those he sees or a car stands on. What the gate has to say: how many are found in the game (`N made so, N time(s) no street found`), whether the car comes out behind him and not into him, and the share of the time within 80 m.

**A unit left behind comes back while he does not see it (23/12, nine flights).** Within 80 m of him 12 to 91 % of the time, 45 % on average. When the nearest unit is further, seven times in ten it has the throttle down and nothing ahead of it: it picks up again from a corner at 3.2 m/s2 while he is already in the next street. A traffic car holds it one time in ten. Three changes (`GTPPoliceRush.h`, `tools/vehicles/wanted_sim/police_rush_test.cpp`):

- **A push out of his sight** (`-PoliceRush=0`): from two stars, a unit more than 55 m from a player who drives is pulled along on top of its engine, by 7 m/s2 from 90 m. It drives the same lanes, takes the same corners at the same speeds, brakes for the same cars and hits what it would have hit; none against something, from a standstill, off its wheels, nor above its top speed, and a third of it at full lock. It goes in 0.3 s once he sees the car, and in the same way when the police no longer know where he is: one who hides loses them as before. The unit's line says `rush=` (its share) and `pull=`.
- **Made behind him it rolls at his speed**, 80 km/h at most (50 before; `-PoliceRollKmh=50`), less when a bend or a car is close ahead of it.
- **A unit thrown up by a collision goes up 1 m** (`-PoliceKeepDown=0`): in two of the nine flights a unit squeezed between two cars of the traffic left the road at about 28 m/s and rose above 35 m. Line: `police unit: <car> thrown up at N m/s …, kept to 4.5 m/s`.

On the pursuit model, the flights measured in the game: 66 % of the time within 80 m without the push, 78 % with it, and one flight in ten under 70 % instead of 46. The model is kinder than the game. The share of the time within 80 m measured from here on is that of units helped in this way: it is not to be compared with the earlier ones as a measure of how well they drive. A replacement is still made no nearer than 150 m on his road. No side street was added: between the quay and the rue Childebert the lanes of the map have none.

**A car that stands on the way, a roadblock car near a man who stands (written after gate 103).** The player stopped at 77 s, 17 m from a roadblock car, with three units 160 to 210 m behind him. Nobody arrested him and the level was lost 40 s later. The lines say why. The three units came down his road and stood in a queue 84 to 101 m from him behind a traffic car that stood on the lane (`ahead: BP_Renault_ClioV… -98 cm from the bumper`): the first braked for it, pushed, backed off and came again, the others braked for the one ahead, and two of them ended off their wheels, one on the other. The roadblock car saw him for 9 s, stood where it had been put, and was taken away after 12 s as a car that does not move. Two changes, two switches:

- **A car that stands is gone round** (`FGTPUnitAvoid::IsStandingCar`, `-PoliceRoundCars=0`). A car slower than 1.5 m/s, a colleague's too, never the car of the man they are after, is looked at as scenery is: the unit steers round it on the side that is free and stands short of it where there is no room. While a way round is taken the car is not braked for. Replayed outside Unreal (`unit_avoid_test.cpp`): a unit that stood behind the car for good goes round it without touching it, 4 m aside at most, and loses 3 s on 120 m. A unit that stands far from him no longer pushes through a colleague (`GTPPoliceTactics::PushesThrough`). Line: `police unit: <car> goes round <car>, which stands N m ahead of it, by the left|right (N car(s) gone round so far)`.
- **A roadblock car comes to a man who stands** (`GTPPoliceTactics::FBlockRelease`, `-PoliceBlocksArrest=0`). On foot or slower than 12 km/h within 60 m of it for 1.5 s: the car leaves its place and is a unit like the others, counted in the pursuit's numbers from then on. Line: `police: <car> leaves its roadblock for a player who stands N m from it …`.
- **No traffic car is put on the road near a police car** (`AGTPTrafficNetwork::PoliceSpawnRoom`, `-TrafficPoliceRoom=<m>`, 0 to turn it off). Where the standing car came from, read in the traffic's lines of the same gate: taken back from the pool, it was refused one place for that very unit (`reuse blocked by BP_GTP_Police13…`) and put in the same frame on another place of lane 187, a car's length in front of the unit, which drove there at 25 km/h. A place was kept 15 m clear of the traffic's own cars and clear of what stood on it, nothing more. It is now 50 m clear of any police car. Line, every 10 s at most: `traffic: no car put on lane N at …, a police car is N m from that place (N place(s) left to the police so far)`.

Not compiled nor played when written. Not treated: the two officers on foot who went round something 118 to 158 m from their goal for 40 s, four changes of hand.

The picture of the chase: when the `chase` step ends, the run puts the view for one second on a camera 9 m in front of the player's car, looking back at it and at the nearest police car, by day (the clock is set to 14 h if it is before 9 h or after 16 h), motion blur off, and writes `gtarun-chase.png` in the screenshots folder. A line says what it shows (`GTARun: picture of the chase asked: ... N police car(s) on the road, N of them in the frame with nothing in front`): the player's own camera looks ahead and never shows the cars behind.

What these steps do not prove: that a player can outrun the police by driving (the test car is driven by a script, and gives up), and who can kill the player (the lethal hit is the test's). After the outcome the run clears what is left of the level and turns the arrest off until its end, so that the steps on foot test the theft and the hold-up, not the police.

## What the first gate showed, and what a unit does when its driving goes wrong (2026-11-19)

Candidate 48, packaged: `pursuit` failed. The chasing cars averaged 13 km/h (24 wanted, player 39) and moved 29 % of their time. Their lines read a throttle of 1.00 in every stopped sample and no obstacle seen: the drivers were asking to go. Two things held the cars:

- a car at 0 km/h for 24 s on its four wheels, in first gear, 2086 N.m on each rear wheel and no wheel turning: pushed against something. A unit never backed off; only the chase demo's car knew how. And the "stopped, pushing through" rule reset the stopped time every 4 s, so the rule that takes a stuck unit away after 12 s never applied;
- cars with their two inner wheels in the air three seconds after pulling away, then with none on the ground: the driving asked for full lock with the throttle held down (a target behind the car, a lane picked at an angle), on tyres that grip harder (friction 0.7 x 3) than the car needs to roll over (centre of mass 83 cm up; the vehicle side of this is the traffic thread's).

The `outcome` step passed on an arrest the test had made itself: the chase script had just put the player's car 11 m from a roadblock car. The script now leaves 60 m to any police car when it moves the player, the arrest is off for 8 s after such a move, and the step checks who made the arrest.

Since then (`GTPUnitRecovery.h`, tested in `tools/vehicles/wanted_sim/unit_recovery_test.cpp`):

| Case | What the unit does |
| ---- | ---- |
| Any driving | The pedals follow the steering: no throttle, and some brake, above the speed the steering asked can be held at (6 m/s2: 15 km/h at full lock); the steering never asks for more than 7.5 m/s2 at the speed the car has; no more than 0.6 of the throttle under 20 km/h. |
| Not moving for 1.5 s with the throttle held, 0.6 s with something within 1.2 m of the bumper | Backs off for 1.4 s, the pedal down (1.5 and 1.8 s until 23/12), wheels turned the other way, then picks its lane again. Not within 12 m of the wanted player: there a stopped unit boxes him in. |
| Held again in the same place (12 m) after four back-offs, or no wheel on the ground (or on its side) for 5 s | Given up where it is: brakes on, its officers get out when the player is within 60 m, it is taken away once out of sight, and another car is sent at once (two wrecks at most). It is never moved back onto a lane. The 5 s leave the vehicle's own rule its turn: a car lying on its side or roof is put back on its wheels after 2.5 s, the player's and the AI's alike, and a unit righted that way drives on. |

A given-up car no longer counts among the chasing cars, in the speed average either; the count is in the same lines (`... N back-off(s), N unit(s) given up`), and one line per event says where the car is, how it lies and what is in front of it (`police unit: <name> held with the throttle down, backing off at ... ahead: ...`). None of this has run in the engine at the time of writing: the logic is tested outside it only.

## What the second gate showed: corners, dead ends and a test that helped (2026-11-19)

Candidate 49, packaged: `pursuit` passed (22 km/h against 20 wanted, a car within 80 m 56 % of the time), with help: 4 units put back at 50 to 120 m from the player, and the player's car put back on a lane 4 times by the script. Three causes, each reproduced outside the engine.

**The speed of a corner.** Where two lanes meet at a right angle with their points 10 to 20 m apart, the corner read as a wide bend, one segment further away: 46 to 65 km/h wanted at a corner worth 19 (`GTPDrive::BendSpeed` measured the turn over whole segments and its distance from the point behind the car). The chase demo's car and the units share that code: both left the road at such corners. The turn is now measured 6 m of path each side of the vertex, and its distance from the car itself: 19 km/h whatever the spacing (`bend_test.cpp`). The point the steering aims at is counted from the car along the path, not from its closest point. And the chase settings (`GTPDrive::SetChaseDriving`, shared by the units and the demo's car) plan a braking of 4 m/s2 with a brake that answers the whole error: with 6 or 7 m/s2 planned and a brake at 0.4 of the error the pedals ran behind the plan. A bicycle model driven round a right angle reaches it at 21 to 25 km/h with brakes of 6 to 12 m/s2, where the settings of candidate 49 gave 26 to 54 (`corner_drive_test.cpp`). The calm traffic uses the same decisions: on the lanes of the quarter the traffic simulation goes from 974 frames of contact to none (`tools/vehicles/traffic_sim`, one run of 25 cars, 300 s).

**The way to the player.** At each junction a unit took the exit whose end was the nearest to the player. On the lanes of the quarter (1043 lanes, 137 dead ends) that walk ends in a dead end in 193 chases out of 341 started 60 to 300 m from the target. And a unit stopped at the end of a dead end started again on the same lane, for good. The way is now the shortest one on the lanes (`GTPLaneRoute.h`, Dijkstra, tested in `lane_route_test.cpp`), looked for again every 2 s as the player moves, keeping the lanes the car can no longer avoid at its speed. At the end of a dead end the unit turns round: it takes the lane back the other way, at full lock, backing off when it is held against the kerb (a three-point turn), and that dead end is kept out of its way for half a minute (`police unit: <name> at the end of lane N, a dead end, at ...: turning round`).

**The help.** Units are no longer put back near the player, replacements are made far (above), and the `pursuit` step fails when a replacement was made nearer than 150 m or when the script moved the player's car, whatever the other numbers. Its speed criterion has a fixed floor: 60 % of the player's average made the step easier with a slower player (20 km/h wanted for a player at 33); it is now never under 25 km/h, the speed of ordinary traffic in streets posted at 20 to 30 km/h. Candidate 49 would fail on both counts.

None of this has run in the engine at the time of writing. The lanes used outside it are those of 2026-11-11, not the map of the gate; the real braking of the cars is not known (the settings leave it a margin, they do not measure it).

## What the gate of candidate 51 showed: a car made on another car (2026-11-20)

Candidate 51, packaged, with the changes above: no unit put back, no replacement nearer than 150 m (one, at 152 m), the player's car never moved by the script, a police car 4 m behind the player in the picture of the chase, the player arrested by a chasing car 2 m away. `pursuit` failed all the same: 23 km/h against the floor of 25 (the player averaged 24 over the same seconds, which start before he drives off).

Its lines give one cause. The third unit was made on lane 54 at a height 72 cm above the place it then lay, tilted (2 wheels on the ground), a traffic car 130 cm inside its bumper: it had been made on that car. It stayed 12 s at 0 km/h, backing off three times, before it was given up. Those 12 s are about 15 % of the units' time; without them the average is about 27 km/h (worked out from the lines, not measured).

Why: the place of a new police car was checked against the other police cars only, and the ground under it was found by a trace that stops on a roof. Now a place is refused when that trace stops on a car or a person, when one stands in the room the new car takes, or when any car on the road is within 15 m. Roadblock cars get the first two checks (a roadblock car of the same gate was made 112 cm higher than its neighbours). When no place is found, a line says how many tries failed on what (`police: no place for a car in 60 tries`), at most every 10 s.

A second unit of that run stood on its four wheels, 751 N.m forwards then 1287 N.m backwards on rear wheels that did not turn, nothing within 3 m of its bumper: three back-offs that moved it 30 cm, 12 s at 0 km/h. Why it was held is not known. A back-off that moves the car less than 0.5 m did nothing, and two of them in a row now give the car up (`moves neither forwards nor backwards`): about 7 s instead of 13 before its replacement is sent (`GTPUnitRecovery.h`, tested outside the engine). This shortens the time a stuck car weighs on the average of the `pursuit` step; the criterion itself is unchanged.

The player's car stood at 0 km/h when it was arrested: it had braked for a pedestrian at 0 m, then was held with the throttle down, the wheel turned (850 rpm, first gear) for 2 s. Against that pedestrian or against the scenery beside it: the lines do not say.

Not compiled at the time of writing, and no test outside the engine: these are collision queries.

## The officers' uniform (2026-11-22)

In the video of candidate 59 the officers on foot were the player's orange mannequin with a pistol: `AGTPPoliceOfficer` took the body of `AGTPLiteDriver`, which is the player's mesh when the config names none. An officer is now an assembled character of City Sample Crowds, like the people of the street: the tall normal-weight male body, a shirt, long trousers and shoes that follow its pose, a head, the run loop baked on that skeleton, a colour for the garments, and rigid pieces (cap, vest, belt) hung on bones of the body. Everything is read from `[/Script/GranTheftPraline.GTPPoliceOfficer]` in `DefaultGame.ini`; an asset that does not load is left out and named in the line `police: officer in uniform: ...`, and without the body or the face the officer keeps the mannequin. `-PoliceUniform=0` keeps it too.

Not known at the time of writing, and not compiled: how the garments' materials take a colour (the navy blue is given only once their parameters are named in the config), the name of the upper spine bone for the vest, whether the head `m_002` and the run loop `CS_M_Neutral_Run_Loop_F_R_20` are in the project. The cap, the vest and the belt do not exist yet.

## The police car's livery and the officers' navy blue (2026-11-23)

Video of candidate 62: the police car is City Sample's saloon (vehicle13 of City Sample Vehicles) in Epic's own paint with our two lights, and nothing on it says "police". Two things are added to every police car when it is made (`AGTPPoliceDirector::AddLivery`): a blue band on both sides, which is one deferred decal projected across the car at door height, between the wheel arches, so that it lies on the body's own shape; and white paint, a material per body slot. The officers' garments get navy blue materials the same way.

None of these materials is in Git: `tools/police/unreal/make_police_look.py`, run once in the editor, makes the band's decal material, and children of Epic's paint and garment materials with their colour parameters set. The names of those parameters are not known in the repository: the script takes the vector parameters whose name reads as a colour, makes nothing for a slot that has none, and writes every slot, material and parameter to `Saved/PoliceLook/police_look_report.txt` (with the bones from the head to the root of the officers' body). Without the script's assets the game runs as before. The log says what was found: `police: livery on ...`, `police: officer in uniform: ...`. `-PoliceLivery=0` turns the livery off.

Not compiled and not seen at the time of writing. Not known: whether Epic's paint takes a decal, where the band falls on the door (the place is worked out from the mesh's box and set by `LiveryBand*` in the config), which parameters the script will find.

First run on the PC (23/11): the band's material and five navy materials were made, no paint. The police car's mesh has a single slot, `lambert1`, with no material in it, so the sentence above about Epic's own paint is not established: no picture read so far shows a police car closely enough. The script now reports, for such a slot, what the car's Blueprint puts on it and what the mesh of Epic's it was copied from holds (and the skeletal meshes next to it, in case ours is a stand-in). Only when nothing draws the slot but the engine's grey default material does it make a paint of its own, `M_GTP_PolicePlain`: white, darkened at the windows' height and at the bottom of the car. One slot covers the whole car, so glass, pillars and tyres are told apart by height only (`GTP_POLICE_GLASS`, `GTP_POLICE_SKIRT`, shares of the mesh's box). Not run and not seen at the time of writing.

Gates 67 and 68 (23/11): that paint did not compile. The script had taken the first enum name ending with `WORLD` in alphabetical order instead of the plain world space, the material asked for a transform that does not exist, was cooked without shaders, and the game logged three `LogMaterial` errors when the first police car loaded it (`invalid ShaderMap`, `uncooked shader map ID`). The script now takes the plain name, writes the material's pixel shader instructions in its report (0 = not compiled) and makes the paint again white all over when the mask does not compile. The paint stays off in the config (`LiveryPaintFolder` points at a folder that does not exist) until a run of the script reports instructions and a gate loads it without errors.

The same day the pictures were read again for the car itself: no picture of gates 51 to 68 shows a police car, not even the one of gate 51 taken when the log gives a unit 4 m from the player, and in the video of gate 67 the player steals and drives a City Sample car that is not drawn at all. Read on pictures, not measured: City Sample's cars rebuilt by `make_epic_vehicles.py` (the police car among them) have no visible body in the game. Until they have one, the police drive the white van (`PoliceVehicleClass` = the Kangoo, `LightBarOffset` on its roof), which is drawn, takes the band's decal and needs no paint. It is a van: heavier and slower than the saloon (`AGTPVehicle` gives it 200 N.m for 1 500 kg), so the pursuit's mean speed has to be read again at the next gate.

Gates 70 to 74 (24/11). The white van was not read as police on the video of gate 72, and `make_epic_vehicles.py` now gives City Sample's cars their real bodies as look parts posed by the rig (`AGTPVehicle::LookMeshes`), so the police are back on vehicle13 at 74, with the band and without paint: `AddLivery` painted the rig, which has no geometry. From the candidate after 74: the paint goes on every mesh that draws the car (body and look parts), asked for as `MI_GTP_PolicePaint_<mesh>_<slot>`; the script makes it for the paint slots (`veh_carPaint`) as a child of Epic's own paint with its colour parameters set to white, as it does the officers' navy, whose children have loaded without an error since gate 66. A child that only changes colours has no shader of its own, so nothing home-made is cooked for the paint; `M_GTP_PolicePlain` is no longer made nor loaded (its pixel shader instructions read 0 in the commandlet whatever its nodes: that figure could not tell whether it compiled). The band is taller (26 cm) and a thin red stripe goes above it (`M_GTP_PoliceStripe`, the band's material in red). Not known: the names of the colour parameters of Epic's paint (the script guesses and reports them; when it finds none it makes nothing and the car keeps Epic's cream white), and where the band and the stripe fall on the saloon's door.

## What gate 75 showed: scenery, an officer behind a building, a player who stops (2026-11-24)

Gate 75 passed and showed the police car at last: white, a blue band, a red stripe, its light bar (`2 of 32 material slot(s) painted on 3 mesh(es)`). The pursuit did not pass: in the filmed run the units averaged 18 km/h (25 wanted) and moved 62 % of their time, and the player, stopped against a block at three stars, was lost 19 s later with no arrest. The lines of that run say why.

- **Scenery.** Nine times in 68 s a unit was "held with the throttle down"; eight times its nose was against the street's furniture (an instanced static mesh: lamp post, lights, tree), on its lane (0.1 to 1.3 m off its path) as often as far off it (10 to 53 m, driving at a lane across a square). A unit only looked ahead for cars and people, and at three stars and more not at all. It now looks ahead for what does not move (`GTPUnitAvoid.h`): a box at bonnet height pushed along its heading, leaned into the turn, as far as it needs to stop; when something is there, the same look 35 degrees to each side, the freer side taken and kept 1.5 s, the wheel turned the more the nearer it is, the speed cut to what it can stop from. While it goes round, the look is wider than the car, so it does not turn back in before its side is past. With no way round it stands short of it, and the recovery backs it off as before. `tools/vehicles/wanted_sim/unit_avoid_test.cpp` drives the car of a chase at a post on its lane (it runs into it without the look, goes round it without touching with it, 0.2 s lost), past parked cars 30 cm from its side (not slowed), at a wall (it turns along it) and into a dead end (it stops short).
- **A player stopped off the lanes.** A unit 91 m from the stopped player drove away from him, to 200 m: with a car or a tree's crown in the line of sight it took the lanes, and the lanes do not stop where the player is. Within `CloseInDistance` (60 m) of a player whose place is known, a unit now drives straight at him when no scenery stands between (a sweep as wide as the car, cars and people left out). And a unit driving straight at a player on foot or under 12 km/h slows as it comes and stops 5 m from him (`CloseInStop`): at 3 stars it ran into the stopped car, pushed it, and the arrest, begun (40 %), was lost.
- **The officer.** One officer was out for the whole run and stayed 36 m from the stopped player for 25 s: he walked straight at his goal, whatever stood between. He now follows what he meets (a wall, a car, his own first), the same hand on it, until the way to his goal is free, and tries the other hand when he has not moved 60 cm in 2 s. In the same test he goes round a building 12 m wide in 13 s, and out of a corner.
- **Roadblocks.** The roadblock "ahead" of the stopped player was taken away and made again every 2 s (about 40 cars in 80 s): a car that stands has a velocity that points anywhere, and the roadblock was "passed". It is now passed only by a player driving away from it, and put only ahead of one driving at 20 km/h and more (`RoadblockMinSpeed`).
- **Roadblocks and the filmed flight.** A roadblock stands across the player's road ahead: for the flight the chase script drives, that is the line of its circuit. Gate 91's long take: 19 roadblock cars, 11 of them within 8 m of that line (8 within 1.5 m). One stood in the rue Bellecordière 13 m past the parked car that ended the first flight, short of the place Bellecour; at another the second flight stood 5 s with an officer in front of its bonnet and was put elsewhere. The script follows a line: it cannot go round two cars across a street, and it has no reason to stop before the place the circuit ends on. While it drives, it tells the police (`AGTPPoliceDirector::KeepFlightLineClear`, asked again every frame, gone 2 s after the script stops driving), and no roadblock is put on a place nearer than 8 m to a driving line of the circuit (`RoadblockFlightClearance`; the two cars reach 3.8 m from the middle of their lane and the flight strays up to 2.3 m from its line). Roadblocks still close the streets beside the circuit, and a player at the wheel gets them as before. In the log: `police: a script drives the flight, no roadblock within 8.0 m of the driving lines of the map's circuit while it does`, then each `police: roadblock car N at ..., M m from the flight circuit's line`. `-RoadblocksOnFlightLine`: as before. Not compiled nor played when written.
- **Hiding.** Three stars were gone 13 s after the police stopped being told where he was: stopped in the street, 36 m from an officer, the player was "hiding" (out of sight, still, more than 25 m from every unit), and the search ran twice as fast. Hiding now asks for 80 m (`HiddenMinDistance`).
- **Paint.** The 30 slots that have no paint were each asked for once (a line each in the log). The folder is now listed once from the asset registry and only what it holds is loaded.

`-PoliceAvoid=0` turns the look for scenery and the straight way off (to compare). The unit's line every 3 s now ends with `scenery=<m> side=<-1|0|1> rounds=<n> stood=<n> straight=<0|1>`. Not compiled and not played at the time of writing: what the units do in the real streets is to be read at the next gate (the back-offs, `rounds`, the mean speed), and so is whether the box catches the ground on a ramp (a hit whose face looks up is taken for ground and left out).

## A police car in the mirror: five flights measured, four changes (2026-12-23)

**The criterion of this step.** Over five `-GTARun` flights: a police car within 80 m of the player at least 50 % of the time on average, no flight under 30 %, units at 25 km/h on average or more (point 4 of the grid). To be judged in the game, then by a player.

**What was measured.** Four flights of one and the same build (gate 113) and that of gate 115, first minute: within 80 m 20, 28, 5, 12 and 8 % of the time, units at 33 to 42 km/h after a player at 57. From the tenth second on the units are 110 to 200 m behind and stay there. Half of their lines read the throttle fully down at 26 to 38 km/h: they pick up again, corner after corner, from corners taken at 17 km/h where he takes them at 35. The first car to wait for him in a side street is made 43 to 56 s after the start; four times of five it pulls out as he passes, but 3 to 4 s before the flight ends: these flights do not say how well it follows him afterwards. One gate said little: the same build gives 5 or 28 %.

**What changes.**

| | Until gate 115 | Now |
| ---- | ---- | ---- |
| Bends and braking planned by a unit (`GTPDrive::SetPoliceDriving`) | 6 and 4 m/s2 | 8 and 6 m/s2 |
| A car that waits in a side street is made (`GTPPoliceIntercept::FSettings`) | 150 to 255 m from him (80 to 168 m for a flank car) | 60 to 255 m, and no nearer than what he drives in 3.5 s |
| A unit left behind is replaced by one that waits (`FLeftBehind`) | past 180 m for 6 s | past 110 m for 3 s |
| Cars at 2 and 3 stars (`GTPPoliceTactics::Profile`) | 2 and 3 | 3 and 4 |

The faster bends rely on the lower centre of mass of the cars ([feel.md](feel.md)); the filmed flight's car keeps its own driving. The rule of 150 m stays for a replacement that has to drive to him. A car that waits is no longer counted as one: he comes to it, and it still counts for nothing in the pursuit until it pulls out.

**What a model says** (`tools/vehicles/wanted_sim/pursuit_sim.cpp`: the game's own decisions, a simple car, the lanes of the map). It is kinder than the game, so only the difference counts.

| Within 80 m of him | Until gate 115 | Now |
| ---- | ---- | ---- |
| The five flights measured | 29 % | 73 % |
| The same, heavier traffic, slower cars, fewer places to wait | | 55 % |
| 24 flights at random on the lanes of the map | 63 % | 76 % |
| 16 flights at random in one-way streets | 52 % | 73 % |

On the measured flights the unit replaced sooner counts the most (42 % without it). Tried and left out for want of any gain: more power for a unit left behind, a longer wait, a second car waiting. The units' average hardly moves (a car that pulls out starts from a standstill): the 60 % of the player's average asked by the `pursuit` step may well be missed while a police car is in the mirror. Not compiled nor played when written.

### Measured in the game: 45 %, and four more corrections (2026-12-23)

Five `-GTARun` flights of the build with these changes, no crash: a police car within 80 m of him 57, 97, 18, 34 and 20 % of the time, 45 % on average (29 % over four flights of the build without them), units at 36 to 46 km/h after a player at 59. **The criterion is not met**: 50 % on average, none under 30 %. The model had promised 73 %.

What the lines of the five flights say:

- **A level's new car was taken for a replacement.** Once a unit was made close to him it stayed 4 to 30 m behind him until the end of the flight: the units drive well enough. At three stars the level asks for a fourth car, 40 to 120 m from him. But a unit replaced at two stars had used that place up: in flights 2 and 3 the fourth car was made 162 and 165 m away, as a replacement. The car a higher level adds is now the level's own, whatever was replaced before (`GTPPoliceTactics::SentForLevel`).
- **The level's car came from in front when nobody was behind him.** In flights 4 and 5 it was made 75 and 138 m ahead of him while the nearest unit was 84 and 174 m away. It now comes from behind, on his own road, when no unit is within 80 m of him (`ComesFromInFront`).
- **A unit that drove straight at him looked 40 m ahead at any speed.** In flight 1 one met a traffic car 9.6 m ahead at 106 km/h. It now looks as far as it needs to stop, as on the lanes.
- **Two units held each other.** After that same crash they stood side by side for 12 s, each stopping for the other, until they were taken away. The one further from him now backs off and lets the other go (`GivesWay`).

`-PoliceLevelCars=0` goes back on the first two.

The model was wrong on one point: it refused places to wait at random where the game refuses those within 8 m of the flight's line. With the game's rule it gives 30 % for the build without the changes above (the game: 29 %) and 38 % for the build measured (the game: 45 %). With the first two corrections it gives 70 %, one flight in ten under 62 %; 58 % in heavier traffic with slower cars. It says nothing of the last two: its cars do not hold one another. Not compiled nor played when written.

Seen and left alone: a car that waits gives up after 20 s, once in each of the five flights, when he was 80 to 91 m from its street and coming; the model gains nothing from more patience.

### Measured again: 58 %, one flight at 21 %, and three more corrections (2026-12-23)

Five flights of that build, no crash: 59, 68, 92, 21 and 52 % of the time within 80 m, 58 % on average, units at 42 to 45 km/h. The average holds, the worst flight does not (30 % wanted).

- **No place behind him.** At three stars the first try found no place on his road in all five flights. At that instant the test takes its picture of the chase with a camera that looks back, which may be why; the traffic behind him is the other candidate, and the lines did not say. The car was then made on any lane of the ring (flight 1: 102 m away), or tried again 2 s later. Flight 4 found nothing for 8 s, then made one 115 m away in a street of its own that never came near him. On the lanes alone, without cars, a place is found from 163 of the 164 instants looked at. While no unit is within 80 m, a level's car is now looked for every half second, on his own road only for 4 s, and up to 200 m away after 1 s (`GTPPoliceTactics::FTailSearch`). A line says what refused the places: `police: no place on his road behind him, …`.
- **The car that waits gave up too soon.** Ten flights out of ten, the one of the rue Simon Maupin left after 20 s with him 80 to 91 m away and coming. It now waits while he comes nearer, 45 s at most.
- **A roadblock car in front of the car that waits.** In flights 2 and 4 one was made 4 m ahead of its nose, and it never got out. No roadblock within 40 m of a car that waits (`RoadblockWaitingRoom`).

The model now refuses one try in two on his road, as the lines show. It gives 61 % for the build measured, one flight in ten under 35 % (the game: 58, 21 at worst), and 65 %, one in ten under 46 %, with the search behind him.

**Measured in the game: the criterion is met, narrowly.** Five flights, no crash: 34, 55, 41, 93 and 34 % of the time within 80 m, 51 % on average, units at 41 to 47 km/h. The worst flight goes from 21 to 34 %; the average does not rise (58 % before), and with flights this far apart five of them do not tell the two builds from each other. The rest is for a player to say.

## The police car's wheels, and officers who stand down (2026-12-24)

Pictures of the packaged game, night of 24/12: the police car stands without any wheel, on screen and in its shadow. City Sample keeps the wheels of its cars in four meshes apart, hung on the wheel bones by Epic's Blueprints; ours takes the body and its look parts only. `AGTPVehicle::FitWheels` now puts them on: four static meshes named by `PoliceWheelMeshes` in `DefaultGame.ini` (named there, they are packaged), without collision, that turn, steer and follow the suspension by the figures of the physics, put together as Chaos's own wheel animation does. They are hidden and lose their shadow with the body. `-PoliceWheels=0` goes back. In the log: `police wheels: 4 of 4 loaded`, or the names of those that do not load. The first version left the four wheels floating a metre up, far from the car, and its log said 4 of 4 all the same: these meshes are modelled at their place in the car (middle of the front left one at 152, -77.6, 33.6 cm), so the place counted twice. Each wheel is now put and turned by the middle of its mesh, and a second line says where it really is, two seconds later: `police wheels: 4 of 4 in place`, with the distance from the bone and the height over the ground.

**The officers.** They had one animation, the run, and played it whether they moved or not: after an arrest, three of them ran on the spot beside the player for almost a minute, weapon in hand. They now stand when they do not move (`UniformIdleAnimation`), and when the level is back to zero, an arrest, a death or a pursuit lost, they stop where they are and put their weapon away. In the log: `police: officer stands down (slot 0/3), weapon put away`. `-PoliceStand=0` goes back. The change from one loop to the other is a cut, without blending.

They also walked 88 cm above the street, giants with their shadow apart: the body stood at the middle of the capsule, not at its bottom. It is put down (`AGTPPoliceOfficer`'s constructor), with or without the uniform. In the log, three seconds after each comes out: `police: officer feet N cm above the ground`, measured on the bones, 2 to 4 cm when all is well. The gun follows the hand, so the bullets leave 88 cm lower too: the spread is the same, but a bonnet, a bench or a bin between him and the player now stops them, while he sees over it.

A dead officer went on seeing, arresting and shooting from the ground: his tick did not look at his health. He now stops at once (`police: officer dead (slot 0/3): sees and shoots no more`), and one knocked down does nothing until he is up. He still counts among the officers out until the stars are gone, as before: nobody replaces him.

## Officers who come on foot where no road leads (2026-12-24)

One run in eight, the police never came: the player stood in the pedestrian part of rue de la République, 51 m from the nearest lane, and officers get out under 35 m only. Four cars drove round the block for 100 s, never nearer than 52 m. One walkable place in five of the map is more than 35 m from a lane, none more than 120 m.

Now, when cars have spent 15 s within 120 m of a player on foot whose place is known, none of them nearer than 35 m and no officer on his way, the car with the shortest walk to him stops for up to 9 s and lets its officers out, as many as the level has. The walk is counted on the map's walkways, 260 m at most: the other bank of the river is not a walk. An officer who does not see the player goes by the pavements and the crossings (`GTPWalkRoute.h`), straight as soon as he sees him. A player whose place is not known is left alone: a hiding place stays one. An officer left more than 160 m behind for 10 s, out of sight, goes off the hunt: he kept the others from getting out. Rules: `GTPPoliceFoot.h`, checked by `police_foot_test`.

In the log: `police on foot: no car came nearer than ...`, then `police on foot: officer sees him, N m away, N s after getting out`. `-PoliceFoot=0` goes back.

**Officers on a car.** One was seen standing on a stopped car, 1 m above the street: probably put down on the car beside his own. An officer now gets out where there is room, on the right, on the left or behind, and one who stands on a car anyway jumps off its side (`police: officer stood on ..., jumps off it`).

Neither compiled nor played when written.

## Units that lost the player on a straight quay (2026-12-25)

Three flights with the same police code: a unit within 80 m of him 14, 95 and 40 % of the time. The step from one lane of the map to the next is 0.5 to 4.6 m aside, and a unit took it for a bend: on the straight quai Jules Courmont, five of them in 350 m, at 10 to 64 km/h, while he did 99. In the log of the first flight, a unit alone there with nothing ahead brakes from 82 to 34 km/h. Only the lanes of the [flight circuit](flight-circuit.md) had a clean line; the good flight is the one whose units took them. And a car made behind him rolled at the speed of those false bends, 27 to 44 km/h.

**The way without the jogs** (`GTPPathEase.h`, `path_ease_test`, `-PoliceEasePath=0`). A unit's way is averaged over some metres where it goes straight on; a real corner keeps its points, and no point is moved by more than 2.5 m. On a quay of seven lanes: 27.5 s to drive it, then 11.9. In the replay of the three flights (`pursuit_sim`), units off the circuit's lines: within 80 m 53 % of the time (23 for one flight in ten), then 75 (62).

**Two cars hooked together** (`-PoliceUnhook=0`). In the first flight the second car came from a side street into the first and they stayed one against the other for 12 s, 25 km/h: the one behind held the whole brake for a colleague 0 m ahead, who had the whole throttle. A unit against a colleague that drives its way now lets go of its pedals, and the one ahead pulls clear. Log: `police unit: ... against ..., both at N km/h: lets go of its pedals`.

**The traffic on their way** (`GTPPoliceRush::FClearWay`, `-PoliceClearWay=0`). Behind him the units caught up with the cars he had just passed, 10 to 30 km/h in a street of one lane, and went round them one by one: 24 times in 45 s. While a unit has the push (left behind, out of his sight, his place known), the cars of the traffic on its next 25 to 60 m of way go off the road, if he does not see them and they are more than 60 m from him. One who hides gets nothing of it: the push stops when the police no longer know where he is. Log: `police: ... taken off the way of ...`.

In the replay, 120 pursuits on the three flights: within 80 m 83 to 87 % of the time, 59 % at the lowest, none under 50 (until then 61 to 83, 18 at the lowest); with twice the traffic and slower cars one in a hundred goes under 50, at 46. Of 24 drives at random, two in a hundred still do. He is out of their sight 41 % of the time against 42: room to turn off and hide is what it was. The replay is kinder than the game (78 % where the game gave 14, 95 and 40): it knows neither walls nor parked cars.

Neither compiled nor played when written.

## Switches

`-PolicePerception=0|1|2` (off, perception only, both = default), `-PoliceFoot=0` (officers get out under 35 m only and walk straight), `-PoliceEqs=0` (officers sweep a fixed circle again), `-Police=0`, `-PoliceAvoid=0` (units do not look at the scenery), `-PoliceLevelCars=0` (the car a higher level adds is a replacement once a car was replaced, as until 23/12), `-PoliceRush=0` (no push for a unit left behind), `-PoliceRollKmh=50` (a car made behind him rolls at 50 km/h at most), `-PoliceKeepDown=0` (a unit thrown up is not held), `-PoliceIntercept=0` (no car waits for the player in a side street, no unit left behind is replaced), `-PoliceFollow=0` (a unit brakes for a colleague who drives as for a wall), `-PoliceCatchUp=0` (a unit keeps to its level's speed however far behind), `-PoliceEasePath=0` (units drive the lanes point by point), `-PoliceUnhook=0` (a unit against a colleague brakes), `-PoliceClearWay=0` (the traffic stays in front of a unit left behind), `-PoliceCircuitLines=0` (on the lanes of the [flight circuit](flight-circuit.md) units drive the lanes' own points, not the circuit's line), `-WantedStars=N`, `-WantedHold`, `-Witnesses=0`. `-PoliceRoundCars=0` (a standing car is only braked for), `-PoliceBlocksArrest=0` (a roadblock car never leaves its place), `-TrafficPoliceRoom=0` (traffic cars are put on the road without a look at the police cars). `-FlightCircuit=0`: the filmed flight is free on the lanes instead of keeping to its circuit ([flight-circuit.md](flight-circuit.md)).

`-DemoFreeCar=Car02` (with `-PoliceChaseDemo` or `-GTARun`): the car the automatic run steals is made of the traffic class whose name holds that text, instead of the nearest free car, whose model changes from run to run. For playing a run again with the same car: the theft was seen by passers-by in Car05 and Car12 and not in Car02 (gates 49 to 52), and only a run in Car02 can say whether the witness's line of sight is repaired.

### One corner decides, and a thing on the road stops the units there (2026-12-23)

Eighteen `-GTARun` flights of four builds, one route. A unit within 54 m of the player nine seconds after his sharpest corner (about 30 s after the start): the flight ends with a unit within 80 m of him 68 to 94 % of the time, five of five. None that near: 12 to 59 %, thirteen of thirteen. The units average 21 km/h round that corner against 52 elsewhere.

What stopped them, one time in five they were slow: `obstacle=0.0 m met=other`, the whole brake on, nothing seen by the look for scenery. It is street furniture knocked over by a car (a free body, on the road for 25 s, [breakable-street-furniture.md](breakable-street-furniture.md)). The look ahead braked for it as for a wall, the look for scenery left it to the other one, and a unit 0 m from it did not count as held up. It stood 4 s, then pushed through and picked up again from a standstill.

What changes:

- **Furniture on the road is driven through** (`GTPLooseThings.h`, `-LooseThings=0` goes back): up to 60 kg at any speed; up to 260 kg (a bench, a traffic light, a lamp) pushed at 25 km/h or less. For the units and the traffic. The scripted car of the flight still stops for it: the flights stay comparable with the ones before.
- **A unit against something is held up** (`GTPPoliceTactics::IsHeldUp`): it pushes after 1.5 s, not 4.
- **The traffic makes way for the sirens** (`GTPSirenRoom.h`, `-SirenRoom=0` goes back), see [traffic-reactions.md](traffic-reactions.md).
- **The `pursuit` step asks for 30 % of the time within 80 m**, not 25: a flight at 27 % was called a success.

In the log: `police after a corner:` gives the distance of the nearest unit nine seconds after each corner; `police unit:` names what the unit met; `police chase:` ends with the cars that made way; `breakables:` names each thing knocked over and its mass. Checked by `loose_things_test`, `siren_room_test`, `tactics_test` and `chase_tally_test`. Not compiled nor played when written: ten flights are to say whether the criterion is met.

### Into the building at the corner (2026-12-23, evening)

Four flights of the build with the changes above: 29, 91, 20 and 73 % of the time with a unit within 80 m, 53 % on average. The average holds, the worst flights do not (30 % wanted). Read second by second, two causes:

- **The cars that made way drove in front of the units.** A unit coming to a junction from another street counted as "behind" the cars of the side streets, which stood near their line, so in a corner, so were sent on. In three flights out of four a unit at 83 to 87 km/h met one in the middle of the junction. Such a car now waits at its line; only a siren in its own street, or behind it round the corner it has just taken, sends it on ([traffic-reactions.md](traffic-reactions.md)).
- **A unit going round a standing car by the inside of a bend kept that side for 1.5 s, and ended against the building at the corner.** It pushed the wall for 1.5 s more, backed off gently, and had lost about 8 s. A side that has closed is now left at once when the other is open (`GTPUnitAvoid.h`, `ChangeSeconds`), the looks to the sides are closer to the car's way, and a unit with something at its bumper backs off after 0.6 s, harder. When backing off did not move it, it turns its wheels the other way the next time.

Tried outside the engine (`unit_avoid_test`): a right-angled bend between buildings, a car standing at its end in 189 places, streets of three widths. Before: 81 shocks, 11.1 s on average. Now: no shock, 9.6 s. Starting the units faster than 50 km/h was tried on the pursuit's model and brought one point: left as it was. Not compiled nor played when written.
