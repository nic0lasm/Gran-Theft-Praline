# Roadmap: Gran Theft Praline

*French version: [roadmap.fr.md](roadmap.fr.md)*
*Version 7, 2026-12-22: both versions of the game were compared, and the
Unreal game is the one that goes on. The web version is frozen. The
milestones are now short steps, each ended by someone playing. Replaces
version 6 (24 November); earlier versions stay in the Git history. State of
the steps updated on 25 December.*
*Where each point stands: [roadmap-status.md](roadmap-status.md).
Concept: [game-concept.md](../design/gdd/game-concept.md).
Want to help? [CONTRIBUTING.md](../CONTRIBUTING.md).*

---

## 1. The goal

**A small, realistic GTA-like in central Lyon, good to play before it is
big.** Walk, steal a car, drive through traffic, flee the police, in streets
that hold up next to a photo of the real ones.

Reachable, and to be proven step by step:

- one getaway loop of 1.8 km from the Rhône to place Bellecour and the
  Jacobins;
- walking, driving and a getaway that make you want another go;
- one street that stands next to a real photo, by day and by night;
- one complete mission.

Out of reach of this plan: all of Lyon in close-up detail, and the scale of
a big-studio game.

## 2. What happened since version 6

| When | What |
| ---- | ---- |
| 24 to 28 November | The getaway circuit was chosen and holds on film (candidate 103, the latest to pass the gate). The police still do not reach the player reliably. Work stopped at candidate 115, with one more change on 2 December (116, never built into a tested package) |
| 28 November to 22 December | Work moved to the web version in three.js: from one street to a large part of central Lyon, ten missions, many side activities |
| 22 December | The web version was frozen after a last update of its controls. Candidate 115 was **played by hand for the first time**: a convincing image and a playable game, but visible stutter and blur |
| 23 to 25 December | The stutter came from the video memory, which was full. Played again on 24 December: **smooth and sharp**. Walking, driving, the police, the traffic, the passers-by and the fronts round place Bellecour are reworked; of these, only the passers-by have been judged by a player: better, not good enough yet |

Two lessons shape this version:

1. **Breadth came before feel.** The web version gained dozens of systems
   while walking, driving and controls were still awkward.
2. **Automatic checks do not replace a player.** On the same day, an
   automatic two-minute run of candidate 115 measured a median of 14.9 ms
   per frame (67 fps) at 1080p, and the person playing it saw stutter.

## 3. The decision: one game, on Unreal

| | Unreal game | Web version (three.js) |
| ---- | ---- | ---- |
| Role | **The game.** All new work goes here | A playable demo, and the fallback |
| State | Pre-alpha, builds of 23 to 25 December | Online and complete in breadth, uneven in quality |
| What it receives | The steps below | Fixes for crashes and blocked players only |

Why Unreal: photorealism, physics and movement are where the engine already
provides a solid base, and where the web version starts from zero.

**Playing from a browser stays a goal**, by streaming: the game runs on a PC
and [Pixel Streaming](https://dev.epicgames.com/documentation/en-us/unreal-engine/pixel-streaming-in-unreal-engine)
shows it in Chrome. It works on the reference PC itself, and has not been
tried from another computer yet. It is meant for a personal
session, not for a public server.

Unreal 5.9 can also export a game to the web, but Epic calls it
[experimental](https://dev.epicgames.com/documentation/unreal-engine/unreal-engine-5-9-release-notes):
no Nanite, no virtual shadow maps, 4 GB of memory at most. To be looked at
again in spring 2027.

## 4. The steps

Accepted in order, and only by someone who played them. Work on steps 1b, 1c,
2 and 3 began between 23 and 25 December without waiting for each acceptance;
automatic runs prepare it, they do not replace it. **No dates are promised.**

| Step | What is done | Accepted when | State |
| ---- | ---- | ---- | ---- |
| **0. Compare** | Play both versions, choose one | One version is chosen | ✅ 22 December 2026 |
| **1a. Smooth and sharp** | Find and fix the causes of the stutter and the blur; back up the content kept outside Git first | A real session at 1080p, on foot and by car, shows no visible stutter and no annoying blur. The slowest frames are measured, not only the average | ✅ played on 24 December 2026 |
| **1b. Move** | Walking, camera, one car, ten controls at most | The player rates walking and driving at least 7 out of 10, at 60 fps or more at 1080p on the reference PC | 🟡 measured targets met, waiting for the player's rating |
| **1c. In the browser** | The same build shown in Chrome on another computer | The player finishes a drive from Chrome without being bothered by the delay, which is measured | 🟡 on the PC itself: 60 fps, 102 to 126 ms for 100 wanted |
| **2. Flee** | Traffic, theft, police, arrest or escape | The 10 points of the grid below hold, and the player plays the getaway three times without help | 🟡 in progress; last full reading: 3 out of 10 (24 November) |
| **3. Look right** | Façades, light, passers-by and furniture, on the loop only | Five views stand next to a real photo, by day and by night, still smooth | 🟡 in progress; only reading: 1 out of 5 (12 November) |
| **4. Tell** | One mission: the praline heist, the getaway, the resale | The player finishes it in one go, without getting stuck | ⬜ |

If a step is missed, it gets one round of fixes. If it is missed again, the
plan is reopened, and the fallback is a **smaller web version**: Bellecour
and rue de la République, ten controls, one mission.

### The 10-point grid (step 2)

Read on an unedited three-minute film of the getaway, then confirmed by
hand.

| # | What must be seen |
| ---- | ---- |
| 1 | **The theft**: a moving car taken in under 10 s |
| 2 | **Pace**: 50 km/h on average at least over the first minute, a 90 km/h peak |
| 3 | **Unaided**: never put back on a lane, never stopped more than 3 s against the scenery |
| 4 | **The police are there**: a recognisable police car in frame, units at 25 km/h on average at least |
| 5 | **Company**: 8 moving cars at least within 150 m |
| 6 | **A readable ending**: arrest or escape, announced on screen, before 120 s |
| 7 | **The camera holds**: never in a wall or a car, no black frame, nothing covering a quarter of the screen |
| 8 | **No emptiness**: no bare ground, empty horizon or block without façades |
| 9 | **Whole characters**: no missing hair, frozen pose or body under the car |
| 10 | **Smooth and clean**: 95 % of frames under 33 ms, no engine text on screen |

### Not before step 4 is accepted

A bigger city, new activities, more interiors, the Mac port of the Unreal
game. The systems that exist are kept and only get crash fixes.

### Next public build

The latest download is still [0.3.0 for macOS](../docs/releases/0.3.md), from
10 November. The next one will be for Windows, not before step 2.

## 5. How we work

| Rule | What it means |
| ---- | ---- |
| **Nothing is done until it is played** | A film and measurements prepare the session; the player decides |
| **Two workstreams at most** | The game and the scenery |
| **A criterion before the work** | A change with no visible effect in play does not start |
| **No endless passes** | If the same defect comes back twice, the method changes |
| **Fluidity is measured on the reference PC** | Windows 11, Ryzen 9 3900, RTX 3070 Ti, 1080p; slowest frames included |
| **The gate stays** | Build, package, automatic run and film before `next`; the full gate before `main` ([QA](../docs/qa/README.md)) |
| **The map is replayed** | A frozen base plus steps kept in Git, never the state left by the previous run |
| **Free assets only** | Epic's samples, Megascans, CC0, CC BY with credit, home-made. Each asset has its row in [assets/SOURCES.md](../assets/SOURCES.md) |

## 6. Risks

| Risk | Answer |
| ---- | ---- |
| The stutter comes from the limits of the card (8 GB of video memory, almost full) | Smaller textures and a smaller area before any new content |
| Part of the Unreal content lives outside Git | A verified copy comes before any change |
| The delay of streaming spoils the driving | Measured at step 1c, before the police and the scenery are worked on |
| The project spreads out again | The list of what waits for step 4, and two workstreams at most |

## 7. What has shipped

| Version | Contents | Released |
| ---- | ---- | ---- |
| 0.1 Play in one click | Launch the game and walk down rue de la République | 9 Nov 2026 |
| 0.2 The dressed street | A dressed street, playable on an M1 laptop | 10 Nov 2026 |
| 0.3 Behind the wheel | Steal a car, drive through traffic to the Rhône quay | 10 Nov 2026 |
| Web version | The browser game in [`web/`](../web/README.md), frozen on 22 December | Since 28 Nov 2026, access protected |
