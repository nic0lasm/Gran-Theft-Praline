# The graphics card's memory

*French version: [card-memory.fr.md](card-memory.fr.md)*

Target: no street where the game falls under 30 frames a second because the card
is full, with a browser open next to it, on a card of 8 GB at 1920 x 1080.

## What was measured

Version 88af908e, 2 January 2027. Other programs hold 1.1 to 1.3 GB of the card;
Windows allows the game about 6960 MB.

| Free of what Windows allows (walk of ten minutes) | pictures | graphics card, middle | one picture in twenty is over |
|---|---|---|---|
| 500 to 600 MB | 4450 | 9.1 ms | 10.7 ms |
| 400 to 500 MB | 3672 | 10.4 ms | 14.9 ms |
| 300 to 400 MB | 2157 | 11.5 ms | 32.8 ms |
| 200 to 300 MB | 37 | 36.8 ms | 136 ms |

- Caught between cars during a mission, 13 to 15 frames a second: 7.86 GB taken
  on the card, which then draws 139 W instead of 215 while busy all the time. It
  waits for what Windows moved out of it.
- The cars do not explain it by themselves: as many vertices to draw ran at 78
  frames a second less than two minutes before.
- At those moments the textures in use took 700 to 900 MB, and those kept in case
  they serve again, 920 to 1020 MB: the textures always fill the 1800 MB they
  are allowed.

## What changes

Twice a second, the game compares what Windows allows it with what it uses.

| State | What it does |
|---|---|
| under 600 MB free | the textures are allowed less, 300 MB at most at a time, every four seconds at most. Never less than what the pictures ask for and 100 MB more, nor than 900 MB |
| under 400 MB free | the same, every second, and down to 85 % of what the pictures ask for: a softer texture rather than a stutter |
| over 900 MB free for a minute | 100 MB more, up to the setting of the project |
| over 750 MB free for 20 s, the pictures asking for more than they get | 100 MB more |

For five minutes after a cut, the textures stay under what they had when the room
ran short. In three missions of twenty minutes on 2 January 2027 (version 5a456d01,
with 2 s, 20 s, 6 s and no such wait), the setting went down and up 19 to 30 times:
a street goes from plenty to short within a minute. The same courses of memory,
played again outside the game: 24 to 33 changes before, 6 to 9 now, and never less
than 470 MB free.

What Windows allows goes down when another program takes more. No other program is
touched. `-CardRoom=0`: as before. `-CardRoom=MB`: another room kept free.

## How to check

1. The log: `card memory: textures 1800 -> 1650 MB (short of room); ...` at each
   change, and a line every 30 s with the least room there was.
2. `-CardAllowed=6300`: the game behaves as if Windows allowed it 6300 MB at most.
   Expected within twenty seconds: cuts, then the memory used goes down with them,
   and nothing that goes up and down in turn.
3. The mission where it was seen, and the walk of ten minutes, with and without
   `-CardRoom=0`: free room (`GPUMem/LocalBudgetMB` less `GPUMem/LocalUsedMB` in the
   engine's CSV profile), pictures over 33 ms.
4. By eye, near a shop front and a passer-by, after a cut: as sharp as before.

First figures in the game (2 January 2027, missions by day), pictures over 20 ms on
the card for 1000: 33.4 in 88af908e, 6.4 with the same version held at 1300 MB, 1.7
to 1.9 in 5a456d01 with this. The runs are not identical. The five minutes' wait was
tried outside the engine only (`tools/performance/card_room_test`).
