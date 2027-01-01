# Pace at the wheel

*French version: [driving-pace.fr.md](driving-pace.fr.md)*

Target: at least 75 frames a second in the middle of the frames at the wheel
(1920 x 1080, PC with a 12-core processor), and no frame over 50 ms once the
city is there, even when another program takes a quarter of the processor.

## What was measured

Thirty minutes on the driving route, and the nine missions, most of them driven.
Times in ms, middle of the frames.

| Run | frame | game | render | graphics card |
|---|---|---|---|---|
| route, 38c9957a | 11.55 | 10.12 | 11.30 | 9.95 |
| route, 9cb5edef | 14.00 | 13.49 | 13.31 | 10.16 |
| missions, 38c9957a | 12.13 | 11.12 | 11.60 | 10.38 |
| missions, 9cb5edef | 11.78 | 10.91 | 11.27 | 10.37 |

- The newer version is not slower: half an hour before its slow run on the route, it
  drove the missions as fast as the older one, with the same recording on.
- On the slow run the graphics card took the same time and the processor more.
  Measured minutes after it on the same machine, another program was taking 23
  to 28 % of it; during the missions, other programs took 7 %.
- What makes it worse: over 16.7 ms a frame had its physics worked out twice. In
  a chase, the wait for the physics goes from 1.75 to 2.6 ms between frames
  just under and just over that length.

Where the game's thread goes at the wheel (chase, 83fe8509, 12.3 ms): actors
3.0, animation 1.6, physics 1.5, waiting for it 1.3, screen texts and map 1.0.
Of the actors, the far cars were the dearest part known: 0.55 ms, up to 0.9,
for cars 90 to 150 m away, each moved whole at each frame, seen or not.

## What changed

| Change | Switch back |
|---|---|
| A far car is moved when it shows: once it is off by a third of a pixel; out of the picture, by 5 m. One that stands at a light is not moved. In the test, 11 of 30 are moved a frame | `-FarMoving=0` |
| A far car has no work of its own at each frame | `-FarStill=0` |
| One physics step for a frame of up to 22 ms | `-PhysicsStep=16.667` |
| While the game is the window in front, Windows serves it before the programs behind it (one notch over normal). Those programs are not touched | `-GamePriority=0` |

`GTP/...` columns in the engine's CSV profile (`csvprofile start`): what the cars,
the drivers, the far cars, the engines' sound, the crowd, the map and the lights
cost, in ms (`GTPCost.h`).

## How to check it

1. Driving route, five minutes, nothing else running: with and without the four
   switches. Expected: 0.4 to 0.8 ms less on the game's thread.
2. The same with the other program at work. Target: 75 frames a second.
3. The log: `far traffic: ... moved a frame` and `pace: ...`.
4. By eye: cars 90 to 150 m away roll without jerks; turn the camera round
   quickly, none jumps into place. The car drives as before.

Written and tested outside the engine; none of it was measured in the game when
this page was written.
