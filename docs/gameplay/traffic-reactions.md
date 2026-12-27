# Traffic reactions

The traffic drivers react to the street, on top of plain driving (lanes, lights, junctions, gaps, stopping for people ahead). Rules: `GTPTrafficReactLogic.h`, without engine types, checked by `tools/vehicles/react_test` in CI. Wiring: `UGTPAIDriverComponent::UpdateReactions` (`GTPTraffic.cpp`).

| State | When | What the driver does |
|---|---|---|
| Waiting | stopped behind something that stays in the same place: the player, his car (even one that rocks on the spot), a wreck, an abandoned car, a person standing in the road | horn after 5 s (4 to 6 with the temperament), then one every 3 s |
| Bypass | blocked 8 s and a way round found (below) | drives that way at 11 km/h at most, stops for whoever crosses it, back into the lane |
| Panic | a shot fired within 35 m, or a gun pointed at the moving driver (20 m, 10°) | horn, 1.6 times the lane speed for 8 s, red lights and junction turns ignored |
| Flee | a gun pointed at the stopped or slow driver for 1 s | stops, gets out (bails out above 40 km/h) and runs away from the gun; the car stays, free to take |
| Shaken | the player's car hits the car | one long horn, stands still 2.5 s, drives on |

A queue at a red light is not "still": the driver waits quietly. The horn is synthesised (`GTPHornSynth.h`, two tones near 410 and 512 Hz, a pitch of its own per car) and only sounds within 80 m of the camera. Ghost cars (far) do not react.

## Round what stands in the lane

On 25 December a car stood 435 s behind the player's. His car rocked on the spot and each move began the wait again, and the side only counted as free when a straight look 30 m long met nothing. Now (`GTPGoRound.h`, tested by `tools/vehicles/go_round_test`):

| Seconds behind it | What happens |
|---|---|
| 5 | the horn |
| 8 | the driver tries ways round on paper: 2.5 to 4.3 m to the left, 2.8 to 4.2 m to the right, his car's own body, oncoming cars where they will be, no wall, no post, never up a kerb. Too close to pull out, he and those behind him back off first, by 1.5 to 7 m |
| 22, no way round | the cars of the queue go back the way they came, up to 25 m, the last one first; those the player does not see, 15 m away or more, are taken away |

The next cars go round after 2.5 s. The seconds do not count while the light ahead is not green. A row of standing cars longer than 16 m is a queue: nobody passes it. In the test, 200 places and headings of the player's car: all the cars past in 191, never more than 45 s at the head.

## Making way for a siren

A police car that chases the player, siren on, within 60 m (`GTPSirenRoom.h`, checked by `tools/vehicles/wanted_sim/siren_room_test.cpp`). Not the cars of a roadblock, nor one that waits in a side street.

| Where the car is | What it does |
|---|---|
| within 15 m of a corner (its lane's end or start), the siren behind it in its street or round the corner it has just taken | never stops there: 1.6 times the lane speed, through a red light when the siren is within 30 m |
| on a straight, the siren behind it, room at the kerb | draws 1 m to the right and stops until it is past, 8 s at most |
| on a straight, no room | drives on at 1.6 times the lane speed |
| before a junction a siren is coming to from another street, however near the line it is | waits at the line, 8 s at most, unless a siren comes up behind it in its own lane |

A queue at a red light: with the siren behind it in its street within 60 m, the first car leaves on red when the junction is free; it still takes its turn there, stops for people, and the cars of the other streets wait at their line for the siren (3rd line above). On paper a queue of six moves off to its last car in 7.5 s, instead of 29.9 s at the end of the red light. It does not draw aside: at 4 m from bumper to bumper a car moves 0.4 m to the side before it touches the next, too little to let anybody by. `-SirenRed=0`: only within 30 m, as until 27 December. Not yet seen in the game.

After 8 s it drives normally for 10 s, but still clears a corner. A ghost car speeds up or waits, and never leaves its path.

## Switches and settings

- `-TrafficGoRound=0`: the way round as until 25 December (30 m clear on the left, or nothing). Logged: `traffic round: <car>, <s> behind <what> ...`, and the end of the `traffic cars` line.
- `-TrafficInTurn=0`: an empty junction goes to the first car that asks, as until 25 December, instead of the lane that has waited longest (three busy streets on paper: 90 s at worst, then 6 s).
- `-SirenRoom=0`: nobody makes way for a siren. Each change is logged: `traffic siren: <car> <what it does>`.
- `-LooseThings=0`: a driver stops for street furniture knocked over on the road, as until 23/12 ([wanted.md](wanted.md)).

- `-TrafficReact=0`: no reactions at all (A/B for measurements).
- `-TrafficReactDemo=S`: every S seconds the nearest driven car 10 to 50 m away in view is, in turn, aimed at, rammed and shot near. The log says `traffic react demo: <event> on <car>`.
- `[/Script/GranTheftPraline.GTPTrafficNetwork]` in `DefaultGame.ini`: `ReactHonkAfter`, `ReactBypassAfter`, `ReactPanicSeconds`, `ReactAimRange`, `ReactAimHalfAngle`, `ReactShotRange`, `ReactHornDistance`.
- Every change of state is logged: `traffic react: <car> <from> -> <to> (ahead <actor> <m>, <km/h>)`.

## Demo scenes for the PC

1. Reactions in turn: `-TrafficReactDemo=12`, standing in a busy street, 120 s. Expected: `panic` or `flee` after `aim`, `shaken` after `ram`, `panic` after `shot`, and horns heard.
2. Blocked lane: `-TestDrive=hold-gentil -TestDriveMode=rail` holds the player's car still for 90 s at the start of the Gentil to Bourse drive. Expected, if traffic comes up behind it: `cruise -> waiting`, horns, then `waiting -> bypass` when the left side is free.
3. Cost: the same street-demo run with and without `-TrafficReact=0`. Expected: no measurable GPU change, game thread under 0.1 ms more (one side sweep only when a bypass is due).

## What is still missing compared with the target

Several car models (a single Clio today: assets, not code), lane changes on multi-lane roads, cars giving way to pedestrians at zebra crossings without lights, and a driver who gets back into a car the player left.
