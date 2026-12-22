# Walking and driving feel: the criterion of step 1b

*French version: [feel.fr.md](feel.fr.md).*

Step 1b of the roadmap is accepted when the player gives walking and driving at least 7 out of 10, at 60 fps or more in
1080p on the reference PC. The numbers below come first: a build that misses one is not handed to him.

## 1. What was wrong (candidate 115, first game played by hand, 2026-12-22)

- The Clio turned over at 99 km/h on a flat street, 7 s after it was started, and stayed on its roof. A held key gave the
  front wheels 20 degrees at 80 km/h where the tyres can use 6; the tyres held 2.1 g under a centre of mass 71 cm up,
  which tips the car at 1.07 g.
- The view was smoothed twice (mouse smoothing on foot; recentring, position lag and rotation lag at the wheel).
- Alt walked and dodged, B crouched and dodged, X jumped and reloaded. The controls screen listed no move on foot.
- The player stood arms out at the start: the check that corrects his pose runs on game time, which the title stopped.

## 2. Criterion

| On foot | Aim |
| --- | --- |
| Standstill to 90 % of a run | 0.3 s at most |
| Standstill to 90 % of a sprint | 0.55 s at most |
| Run to a stop | 0.35 s at most |
| Turned round from a run (90 % of the speed the other way) | 0.5 s at most |

| Car (Clio, dry flat street) | Aim |
| --- | --- |
| 0 to 50 km/h | 2.5 to 4 s |
| 50 to 0 km/h | 15 m at most |
| Key held 1.2 s at 50, 80 and 100 km/h | never off its wheels (up.Z above 0.9), slip under 15 degrees |
| 90 % of the turn | 0.5 s at most |
| Straight again, key let go | 0.6 s at most |
| Right and left three times from 80 km/h | up.Z above 0.9 |
| Handbrake turn from 50 km/h | 60 degrees or more, slip under 10 degrees within 1.5 s |

One key does one thing; at most ten rows on foot in the controls screen (`tools/ui/tests`).

## 3. How it is measured

- Without the engine: `tools/vehicles/feel_test` (in the CI) checks `GTPDriveFeel.h` and `GTPFootFeel.h` on a car reduced
  to two axles and a body that leans. The same model turns candidate 115 over at 99 km/h.
- In the game: `-SkipTitle -TestVehicle -FeelTest -FeelTestQuit` (`GTPFeelTest.h`) presses the player's own keys and
  writes one `feel: ...` line per row of the tables. Run it three times: one good run proves nothing.
- Then the player.

## 4. How it works

- **Steering** (`AGTPVehicle::SteerByHand`): the lock a key can ask for falls with the speed (a corner of 1.1 g plus the
  slip the tyres need); the key goes there in 0.32 to 0.42 s and comes back in 0.18 s; in a slide the wheels turn towards
  where the car goes.
- **Balance**: centre of mass at 46 cm (60 for vans); the player's tyres hold less than the AI's, so they slide before the
  car leans; past 7 degrees of lean a spring brings it back; on its side it is put back on its wheels after 1.2 s.
- **Start and stop**: 45 % of the torque from a standstill, all of it at 25 km/h; anti-lock brakes and traction control.
- **Camera at the wheel**: no lag of its own, height smoothed, further back under power, follows slopes, turns round after
  0.8 s of reversing; the view inside turns with the car.
- **On foot** (`UGTPFootResponseComponent`): least acceleration and ground friction, put in after the sample Blueprint's
  update and before the movement.
- **Keys**: `IMC_Combat_Fight` (while aiming or guarding: Space or X dodges) and `IMC_Combat_Gun` (gun drawn: B reloads)
  take the key over and consume it.

The scripts (filmed flight, test drives), the traffic and the police keep the car they were tuned with. Only the lower
centre of mass of our own models is shared. `bHandsOn=False` in `DefaultGame.ini`
(`GTPVehicle`) and `bEnabled=False` (`GTPFootResponseComponent`) give the former feel back.

## 5. Results

None yet: not compiled nor run in the game at this commit. The table of the runs goes here.
