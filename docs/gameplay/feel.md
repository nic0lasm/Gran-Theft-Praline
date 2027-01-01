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
| Turned round from a run (90 % of the same speed the other way, the body turned that way) | 0.5 s at most |

| Car (Clio, dry flat street) | Aim |
| --- | --- |
| 0 to 50 km/h | 2.5 to 4 s |
| 50 to 0 km/h | 15 m at most |
| Key held 1.2 s at 50 (throttle held too), 80 and 100 km/h | never off its wheels (up.Z above 0.9), slip under 15 degrees |
| 90 % of the turn | 0.5 s at most |
| Straight again, key let go | 0.6 s at most |
| Right and left three times from 80 km/h | up.Z above 0.9 |
| Handbrake turn from 50 km/h | 60 degrees or more, slip under 10 degrees for good within 1.5 s, still going forwards |

| Shut in between standing cars | Aim |
| --- | --- |
| One key held, four standing cars round him | out within 5 s |
| The same, the nose of a traffic car with its driver in front | out within 5 s, the car went back 1 m or more, no car let him through |

| The jump key before something to climb (`-VaultTest`) | Aim |
| --- | --- |
| Barrier of 1 m, bench, running; barrier from a stand | over, on his feet behind it, the key to his feet free again within 1 s running, 1.1 s from a stand |
| Crate of 0.95 m, running and from a stand | up on it |
| Barrier with a wall behind, post | a plain jump |
| All seven, and any thing of the street | never left inside anything, never stuck |

One key does one thing; at most ten rows on foot in the controls screen (`tools/ui/tests`).

## 3. How it is measured

- Without the engine: `tools/vehicles/feel_test` (in the CI) checks `GTPDriveFeel.h` and `GTPFootFeel.h` on a car reduced
  to two axles and a body that leans. The same model turns candidate 115 over at 99 km/h. A second one, seen from above,
  goes through slides and handbrake turns with the engine's own rule for the grip.
- In the game: `-SkipTitle -TestVehicle -FeelTest -FeelTestQuit` (`GTPFeelTest.h`) presses the player's own keys and
  writes one `feel: ...` line per row of the tables. It makes a bare floor of 500 m, 200 m above the city, with the
  friction of the streets: nothing to run into, with or without traffic. Run it three times: one good run proves
  nothing. A line with health lost is worth nothing. Between the lines on foot and those of the car come four lines on the
  weapon wheel ([combat.md](combat.md)).
- Then the player.

## 4. How it works

- **Steering** (`AGTPVehicle::SteerByHand`): the lock a key can ask for falls with the speed (a corner of 1.1 g plus the
  slip the tyres need); the key goes there in 0.32 to 0.42 s and comes back in 0.18 s; in a slide the wheels turn towards
  where the car goes.
- **Handbrake** (`GTPDriveFeel::YawHelp`): the car is brought to 110 degrees a second, less and less past 30 degrees of
  slip; let go, the turn rate is damped until the tyres hold again. All of it goes by how fast the car moves, whatever way
  it points.
- **Balance**: centre of mass at 46 cm (60 for vans); the player's tyres hold less than the AI's, so they slide before the
  car leans; past 7 degrees of lean a spring brings it back; on its side it is put back on its wheels after 1.2 s.
- **Start and stop**: 45 % of the torque from a standstill, all of it at 25 km/h; anti-lock brakes and traction control.
- **Camera at the wheel**: no lag of its own, height smoothed, further back under power, follows slopes, turns round after
  0.8 s of reversing; the view inside turns with the car.
- **On foot** (`UGTPFootResponseComponent`): least acceleration and ground friction, put in after the sample Blueprint's
  update and before the movement.
- **Held against something** (same component, rules in `GTPFootBlock.h`): on 2026-12-24 the hero ran on the spot against a
  bench for 16 s, moving at 10 cm/s: the animation follows what the key asks, not what the body does. Now what the key asks
  is changed before the movement reads it. His shape is swept ahead over the room he needs to stop, the floor followed so
  that stairs and slopes are no wall. Something under his chest that ends within 160 cm to one side (50 cm if higher) is
  gone round; against the rest he slows down, stops when he pushes within 12 degrees of straight at it, and goes along it
  otherwise, at the pace the wall leaves him. In a corner, or held by something no look finds, he stops and tries again
  every 1.5 s. Bins and signs he can knock over, rolling things and passing cars do not hold him back. While he aims, fights
  or looks in first person he is never led round. No hand goes to the wall: there is no clip for it. `-FootBlock=0` (or
  `bAnswerObstacles=False`) goes back. Lines `foot block: ...`; once a minute the time on foot, the time run on the spot
  (asked for a pace over four times the real one), the longest and against what: counted with the switch off too. Model,
  before then after: bench 4.3 then 0 s of 5, wall 4.3 then 0 s, corner of two walls 5.2 then 0.9 s of 6
  (`tools/vehicles/foot_block_test`). Not yet seen in the game.
- **Over and up** (`UGTPVaultComponent`, rules in `GTPVault.h`): the list of controls says "Jump, climb", yet he climbed
  nothing in the city. The character has the clips, but its Blueprint only uses them on the blocks of its demonstration
  level. Now the jump key first looks ahead (1.1 m from a stand, 2.9 m running), feels the top of what stands there from
  above, and takes him over when it is 46 to 130 cm high and no deeper than 80 cm, or up on it when it is deep and even.
  The same clips carry him, led to the edge and to the ground behind by motion warping. Only with room over it and behind
  it, ground behind that is not over 130 cm under the top (he can always come back; not over the parapet of a quay), less
  than 50 degrees from straight, and something wide (not a post). Not over people, cars or things that roll. Otherwise the
  key jumps as before. Cut short on the way, he is put where he was to land or back where he came from, both seen to be
  free. Nothing is looked at between two presses of the key. `-Vault=0` goes back. Lines `vault: ...`; `-SkipTitle
  -VaultTest` (`-VaultTestQuit`) puts seven things in front of him, `vault test: PASS 7/7`. Model in
  `tools/vehicles/vault_test`. Not yet compiled nor seen in the game.
- **Keys**: `IMC_Combat_Fight` (while aiming or guarding: Space or X dodges) and `IMC_Combat_Gun` (gun drawn: B reloads)
  take the key over and consume it.
- **Never shut in** (`UGTPShutInGuard`, rules in `GTPShutInLogic.h`): on 2026-12-23 a van and a car stopped with their
  noses against the player, 0 of 8 ways free, each waiting for him to go. Now, when he pushes for 0.6 s and none of the
  sixteen ways round him is free, the traffic cars that have the room back off up to 1.5 m and stand for 2 s. Still there
  after 2.4 s of pushing, the cars against him (traffic, parked, police, wrecks) stop blocking people until he is out of
  them. Lines `shut in: ...`; `-ShutInGuard=0` switches it off. `-FeelTest` puts him between four cars without drivers
  (the second part), then borrows the nearest traffic car and puts its nose against him (the first); without traffic near
  by, the line says so and that round is left out. Climbing over a bonnet is not made: there is no
  climb in the game yet. Walls alone: next point.
- **Never kept in a wall** (same class, rules in `GTPWallTrail.h`): three times a building let the player in and kept him,
  the picture black: 18 s at gate 86, 47 s at gate 101, 22 s on 2026-12-23, rue de la République beside the SFR shop (the
  camera is held at his shoulders, and his shoulders are in the wall). His last twelve metres are kept, one place every
  half metre where he stood free. He is put back at the last one: at once when his middle goes through a wall, after
  0.75 s when a wall stands in his middle, after 3 s of pushing when walls leave no way free, after 3.5 s when he pushed
  three quarters of the way round and got nowhere. Without a kept place he is put beside the nearest lane. Lines
  `wall: ...` name the mesh that let him in, for the map to be mended: this net does not replace that. `-WallGuard=0`
  switches it off. `-FeelTest` shuts him in between four walls, then moves him through one. And nobody gets out of a car
  on the far side of a wall any more (`AGTPVehicle::FindExitLocation`): behind the front of a building the place was
  empty, hence taken for free.
- **Never fallen out of the city** (`UGTPFallGuard`, rules in `GTPFallNet.h`): under the streets there is nothing, or a
  surface nobody was meant to see. The last 32 places where he stood or drove on firm ground are kept, one every 1.5 m.
  1.5 m under the last one and in the air, he has fallen when there is no ground under him, when the street goes over the
  point where he went down, when it goes on all round with no walls under it (a stairwell has walls), or after 2.5 s far
  under the lanes. In a river: in the water, or landed on its flat ground 3 m or more under the quay. Then the picture goes
  black and he is back at the newest place that has ground and room, 2.5 m from the edge or more (7 m for a car): 1.4 s after
  the first step into nothing, 2.6 s off a quay. At the wheel his car comes with him, whole; his health is as before, his
  mission goes on. Whoever walks or drives down to a bank, a stairwell or a car park never fell, and is left there. A police
  car, an officer or an empty car that has fallen is taken away; the last car he drove is put back. Lines `fall: ...`, with
  why, from where and to where; `-FallNet=0` switches it off. `-SkipTitle -FallTest -FallTestQuit` drops him, then him in a
  car, through the street and into the river: `fall test: PASS 4/4` when each is back in 3 s at most. Not yet seen in the
  game.

The scripts (filmed flight, test drives), the traffic and the police keep the car they were tuned with. Only the lower
centre of mass of our own models is shared. `bHandsOn=False` in `DefaultGame.ini`
(`GTPVehicle`) and `bEnabled=False` (`GTPFootResponseComponent`) give the former feel back.

**What the screen says in the first minutes.** On foot, then at the wheel, two pages of keys of ten seconds each
(`UGTPInteractionComponent::AddFirstHints`): moving and getting in, then aiming, weapons and the map; the pedals, then
the view, the horn and the map. Keys are named in the language of the game only (`GTPControls.h`). F with no room to
get out says so. The first star of a session says how a chase ends. A player killed on his way into a car gets his
legs back when he comes back.

## 5. Results

2026-12-23, three runs on the bare floor in the packaged game, no health lost, each line the worst and the best of the three:

| | Aim | Measured |
| --- | --- | --- |
| Run, sprint | 0.3 s, 0.55 s | 0.24 s, 0.37 s |
| Stop | 0.35 s | 0.25 s |
| Turned round | 0.5 s, at the same speed | 0.33 to 0.34 s, the body 0 degrees off its way (three later runs; before, 300 cm/s for 500, see below) |
| 0 to 50 km/h | 2.5 to 4 s | 2.98 to 3.33 s |
| 50 to 0 km/h | 15 m at most | 8.5 to 9.3 m |
| Corners at 50, 80 and 100 km/h | up.Z above 0.9, slip under 15 degrees | 0.99, 2 degrees at most |
| 90 % of the turn | 0.5 s at most | 0.38 to 0.44 s |
| Straight again | 0.6 s at most | 0.19 to 0.24 s |
| Right and left three times from 80 km/h | up.Z above 0.9 | 0.99 |
| Handbrake turn from 50 km/h | 60 degrees or more, under 10 degrees of slip within 1.5 s, forwards | 66 to 70 degrees at release, 80 to 85 in all, 0.52 to 0.65 s, leaves at 55 to 58 km/h |

- **Turned round, the player walked backwards.** The sample's character always faces the view: the key towards the camera
  gave 300 cm/s, back first. The aim said nothing of the speed, so the line passed; it does now. The body turns to where
  it goes, and faces the view in first person, when aiming, fighting and for a second after a shot
  (`GTPFootFeel::FacesView`; `bTurnToMove=False` in `DefaultGame.ini` gives the former way back). Three more runs: 90 % of
  500 cm/s the other way after 0.33 to 0.34 s, the other lines unchanged.
- **Aiming on the spot, his waist was wrung round**: the chest followed the view, the feet stayed. The sample's animation
  turns them with a step from 50 degrees on, for somebody who "wants to aim" (`CharacterInputState.WantsToAim`), and nobody
  told it. `UGTPFootResponseComponent::TurnFeet` does; `-AimTurn=0`: feet left alone, as before. The log says after each
  aim: `on foot: aimed 6.0 s on the spot, hips 58 degrees off the view at most, 0.0 s beyond 70`. And the arms come down
  with the gun put away (`UGTPWeaponComponent::SetDrawn`): they stayed up during an arrest and after it.
- **His arms follow the view up and down.** The aim pose is one clip, level: aiming at a roof, the bullet went there and
  the gun stayed level. The pose of the pawn's mesh is now bent before the visible body copies it: the back takes 45 % of
  the angle, the arms the rest round the middle of the shoulders, so that both hands stay on the gun
  (`UGTPWeaponComponent::LeanIntoAim`). The log compares the angle of the view and that of the arms every 2 s:
  `weapon: aim lean: ...`. `-AimLean=0`: level, as before. Neither compiled nor seen when written.
- **The car hardly slides**: 2 degrees at most in a corner. If the player finds it glued to the road, the grip of the rear
  tyres is the first setting to go back to.
- The first runs, in a street, had shown a spin at the handbrake turn (143 to 148 degrees, rolling backwards): the helps
  went by the speed along the nose, which falls to nothing once the car is sideways. They go by the speed over the ground.
