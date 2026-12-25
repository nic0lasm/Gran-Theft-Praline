<p align="center">
  <b>English</b> · <a href="README.fr.md">Français</a>
</p>

<h1 align="center">Gran Theft Praline</h1>

<p align="center">
  <b>An original open-world game in a faithful Lyon, street by street.</b><br>
  Steal a car by the Rhône, then try to lose the police all the way to place Bellecour.
</p>

<p align="center">
  <img src="docs/media/readme/pc-getaway-bellecour.jpg" alt="In-game: a blue car drives onto place Bellecour while passers-by run away, three wanted stars on screen" width="100%">
  <br><sub><i>In-game, place Bellecour, three wanted stars. A frame of the getaway video the game recorded of itself on the reference PC (candidate 104, 26 November 2026), cropped on the left to hide a debug counter, otherwise untouched.</i></sub>
</p>

<p align="center">
  <a href="https://github.com/nic0lasm/Gran-Theft-Praline/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/nic0lasm/Gran-Theft-Praline/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <img alt="Status: pre-alpha" src="https://img.shields.io/badge/status-pre--alpha-orange">
  <img alt="Unreal Engine 5.8" src="https://img.shields.io/badge/Unreal%20Engine-5.8-0e1128?logo=unrealengine">
  <img alt="C++" src="https://img.shields.io/badge/C%2B%2B-game%20systems-00599C?logo=cplusplus">
  <a href="https://github.com/nic0lasm/Gran-Theft-Praline/releases/tag/v0.3.0"><img alt="Latest release 0.3.0 for macOS" src="https://img.shields.io/badge/latest%20release-0.3.0%20(macOS)-success?logo=apple"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

<p align="center">
  <a href="#at-a-glance">At a glance</a> ·
  <a href="#where-it-stands">Where it stands</a> ·
  <a href="#lyon-for-real">Lyon, for real</a> ·
  <a href="#in-pictures">In pictures</a> ·
  <a href="#how-it-is-built">How it is built</a> ·
  <a href="#roadmap">Roadmap</a> ·
  <a href="#play-or-build-it">Play or build</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="#the-web-version">Web version</a> ·
  <a href="#credits-and-licence">Credits</a>
</p>

---

## At a glance

Gran Theft Praline is a personal, open-source, non-commercial project: a
GTA-like set on **the real map of Lyon**, rebuilt from public geographic
data, made with Unreal Engine 5.8 and Epic's free sample content. The aim is
the feel of today's best open-world games: a car you can steal, traffic and
passers-by who react, a police that hunts you down, and an image that holds
up next to a photo of the real street.

The work is focused on **one getaway circuit of 1.8 km** through central
Lyon: the theft on the quai Jean-Moulin by the Rhône, then rue Childebert,
place de la République, rue de la Barre, **place Bellecour** and rue du
Président-Édouard-Herriot past the Jacobins. It runs through the project's
first slice, 300 to 400 m of street between Bellecour and the Jacobins,
and beyond. Everything is judged on a Windows PC (RTX 3070 Ti). There is no
story yet, on purpose: the playground comes first.

This repository holds two versions of the game. **Since 22 December 2026 all
new work goes to the Unreal game**; the web version is frozen.

| Version | Code | State |
| ---- | ---- | ---- |
| **Unreal Engine 5.8** (the game) | `GranTheftPraline/`, `tools/`, `docs/` | Pre-alpha, smooth and sharp since 24 December, [the rest is in progress](#where-it-stands) |
| three.js, in the browser (frozen demo) | [`web/`](web/README.md) | Online, broad but uneven, [see below](#the-web-version) |

**Which branch to read:**

| You want | Branch |
| ---- | ---- |
| The web version as it is online, and this documentation | [`main`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/main) |
| The latest Unreal code: passers-by, combat, activities | [`feat/assis-vivants`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/feat/assis-vivants) |
| The latest Unreal code: driving, traffic, police cars | [`fix/habitacle-et-contournements`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/fix/habitacle-et-contournements) |
| The tools for the streets round place Bellecour | [`feat/carte-facades`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/feat/carte-facades) |
| The latest Unreal code that passed the full film check, the *gate* (candidate 103) | [`next`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/next) |

The three working branches start from the same code. The build we play puts
them together on the reference PC; that merge is not published yet, so **no
single branch is the exact game described below**. The Unreal code on `main`
is much older (candidate 87, 25 November) and will catch up when a build
passes the full gate.

## Where it stands

*Checked on 25 December 2026, on the builds of that evening, on the reference
PC at 1080p. "Automatic" means the game played itself and its log was read.*

**Played by hand on 24 December: the game is smooth, and the picture is
sharp.** Two days earlier it stuttered and blurred. The player's main
complaint was the passers-by; reworked the same evening, they were found
better, but not good enough yet. Walking, driving and the police **have not
been rated by a player yet**: for those, the table only gives measurements.

| | What the player does | State |
| :--: | ---- | ---- |
| ✅ | Play without stutter or blur | Judged by hand on 24 December. Automatic: of 76 points measured round place Bellecour, only one falls below 60 frames per second (57); 30 minutes on foot without a crash |
| ✅ | Walk up to a car and steal it, hold up a passer-by, be reported by a witness | Automatic |
| ✅ | Take one of three short jobs: a courier run, a car stolen to order, a time trial | Automatic: each one played to its end three times out of three |
| 🟡 | Walk and drive | Rebuilt: the car no longer rolls over by itself, turning round on foot is quicker, there is a weapon wheel and an interior view with a real cabin. The measured targets are met; no player has rated them |
| 🟡 | Flee the police | Automatic, ten getaways: a police car stays within 80 m at least 66 % of the time, 89 % in half of them (it was 9 % in November). Officers also come on foot. To be judged by hand |
| 🟡 | Lose the police | Automatic: hide, and the stars fall in 13 to 27 seconds. To be judged by hand |
| 🟡 | Drive through living traffic | Automatic: 46 % of the cars are moving when the player is on foot, about 60 % when he drives. The 30-minute drive has not been repeated on this build |
| 🟡 | Meet believable passers-by | They look at shop windows, phone, talk, sit on benches and carry bags; faced with a gun or a blow, each reacts in his own way: runs, freezes, films, protests, hits back. Better, not there yet: this is the main work in progress, and a crowd running away still costs frames |
| 🟡 | Walk through streets that look like the real ones | The fronts round place Bellecour are being replaced by the real ones, from street photographs. Up close (under 2 m) they are blurred, and away from the loop the buildings are still plain volumes. The photo comparison has not been done again since 12 November (1 view out of 5) |
| 🟡 | Play from a browser | First tries in Chrome on the reference PC itself: 60 frames per second, 102 to 126 ms of delay (100 wanted). Not tried from another computer yet |
| ⬜ | Play a story | The praline heist is the last step of the roadmap |

The getaway is judged on a 10-point grid, on an unedited film and then by
hand. The last full reading (candidate 76, 24 November) met 3 of the 10
points; it has not been done again since the police and the traffic were
reworked ([dashboard](production/roadmap-status.md)).

## Lyon, for real

The city is not drawn by hand: it is **rebuilt from public data**. Building
footprints and heights come from IGN's LiDAR and BD TOPO, trees, kerbs and
street furniture from the Métropole de Lyon, shop names from OpenStreetMap.
Every plane tree, bench and shopfront stands where it stands in the real
street.

<table>
  <tr>
    <th width="50%">The real rue de la République</th>
    <th width="50%">The same street in the game (version 0.3)</th>
  </tr>
  <tr>
    <td><img src="docs/media/readme/real-rue-republique.jpg" alt="Photo of the pedestrian rue de la République in Lyon, stone façades and plane trees" width="100%"></td>
    <td><img src="docs/media/readme/0.3-rue-republique-wide.jpg" alt="In-game: running down rue de la République between stone façades, shopfronts and plane trees" width="100%"></td>
  </tr>
  <tr>
    <td><sub>Photo: Corentin Eustacchi, <a href="https://commons.wikimedia.org/wiki/File:Rue_de_la_R%C3%A9publique_Nord_pi%C3%A9tonne_(Lyon,_2025).jpg">Wikimedia Commons</a>, CC BY-SA 4.0, cropped.</sub></td>
    <td><sub>Real building heights from IGN LiDAR (median roof error 0.39 m), 175 buildings, 13,000 façade modules, 112 plane trees.</sub></td>
  </tr>
</table>

The streets round place Bellecour now go one step further: their fronts are
made from street photographs of the real buildings, published as open data,
with windows, balconies and cornices in relief. What the game still lacks,
honestly: sharp shopfronts at arm's length, and the same care beyond this
small loop. The pictures on this page were all taken before that work.

## In pictures

These are frames from videos the game recorded of itself during its
automated tests. The first is from the reference PC (candidate 104, the
getaway circuit); the others are from a MacBook Pro M1 Pro (versions 0.2
and 0.3, before the move to PC) and show the street, not today's
characters or traffic. Nothing is retouched; the PC frame is only cropped
on the left to hide a debug counter.

<table>
  <tr>
    <td width="50%"><img src="docs/media/readme/pc-getaway-quay.jpg" alt="In-game: a blue car at 99 km/h along the quai, trees on the left, a stone block on the right, two wanted stars" width="100%"><br><sub>Fleeing along the quai at 99 km/h, two wanted stars (candidate 104, PC)</sub></td>
    <td width="50%"><img src="docs/media/readme/hero-cafe-terrace.jpg" alt="In-game: a café terrace and a car driving down rue de la République, version 0.2" width="100%"><br><sub>A café terrace and a car on rue de la République (0.2)</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/readme/0.3-driving-rue-republique.jpg" alt="In-game: driving a car down rue de la République in third person" width="100%"><br><sub>Behind the wheel down rue de la République (0.3)</sub></td>
    <td><img src="docs/media/readme/0.2-carjack-approach.jpg" alt="In-game: the character walks up to a parked car to steal it" width="100%"><br><sub>Walking up to a parked car to take it (0.2)</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/readme/0.3-square-benches.jpg" alt="In-game: a small square with cast-iron benches, plane trees and a Lyon lamppost" width="100%"><br><sub>Cast-iron benches and a Lyon lamppost, where the real ones are (0.3)</sub></td>
    <td><img src="docs/media/readme/0.3-plane-trees-lamppost.jpg" alt="In-game: on foot between plane trees and benches, a parked car on the right" width="100%"><br><sub>On foot between the plane trees (0.3)</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/readme/0.3-on-foot-crossroads.jpg" alt="In-game: a crossroads with a corner building, benches and a car in the distance" width="100%"><br><sub>A crossroads with traffic in the distance (0.3)</sub></td>
    <td><img src="docs/media/readme/real-quai-jean-moulin.jpg" alt="Photo of quai Jean-Moulin along the Rhône, plane trees, traffic and the riverside walk" width="100%"><br><sub>The real quai Jean-Moulin by the Rhône, at the end of the 0.3 drive. Photo: Corentin Eustacchi, <a href="https://commons.wikimedia.org/wiki/File:Quai_Jean-Moulin_(Lyon,_2025).jpg">Wikimedia Commons</a>, CC BY-SA 4.0, cropped.</sub></td>
  </tr>
</table>

## How it is built

The interesting part of the project, beyond the game itself, is how it is
made and checked.

**Reuse before code.** Gameplay stands on Epic's free building blocks
rather than home-made systems: the Game Animation Sample for movement,
City Sample for crowds, cars and the procedural city, the Mass framework
for hundreds of pedestrians and cars, Lyra for combat, Chaos Vehicles,
StateTree, Perception and EQS for the police. Home-made C++ (about 95,000
lines in two modules) glues them to the city of Lyon and to the rules of
the game.

**The city from open data.** Python tools turn IGN, Métropole de Lyon and
OpenStreetMap data into an Unreal level: building shells at their LiDAR
height, façades, pavements, trees and street furniture at their real
coordinates, traffic lanes for the Mass traffic system. Street photographs
shared on [Panoramax](https://panoramax.fr) give the fronts round place
Bellecour their real shops and windows.
See [tools/city](tools/city/) and [tools/geo-pipeline](tools/geo-pipeline/).

**Every change is played before it lands.** A change reaches the `next`
branch, then `main`, only after a *gate* on the reference PC. Every
candidate goes through a short gate: the game is compiled and packaged,
plays itself for several minutes, and the getaway is filmed; `next` moves on
it. Once a day a full gate, a dozen configurations, decides what `main`
gets. A gate fails on any crash, on a frame-time regression (game logic
median at most 1.3 times the previous gate, about 14 ms today), on too few
moving cars or any car lying on its side, or when the automated run
`-GTARun` fails more than one of its seven steps: steal a car, be seen by a
witness, draw the police, get chased, hold someone up, and more. **And a
person watches the video**: a candidate that meets every number can still
be turned down on what the frames show. More than a hundred candidates have
gone through since 9 November 2026 (113 at the time of writing); the
results are kept in the [dashboard](production/roadmap-status.md). The builds
of 23 to 25 December had their own automatic runs, and one was played by hand;
they have not been through the gate, which is why `next` and `main` have not
moved.

**One getaway circuit, one grid.** Since 24 November the getaway is no
longer free over the whole map: it follows one fixed lap of 1.8 km, chosen
once on the lane data and kept in Git
([flight circuit](docs/gameplay/flight-circuit.md)). The film is judged on
a 10-point grid read on its frames: the theft in under 10 s, 50 km/h on
average, no aid, the police in frame, 8 moving cars around, a readable
ending, a camera that holds, no emptiness, whole characters, smooth and
clean. The map the game plays on is a frozen base plus steps replayed in
order, all in Git, never the state left by the previous run.

**Honest measurements.** A test that passes is not taken as proof until we
check what it measures. Two examples from the logs: the traffic count used
to include cars lying on their side, and a witness test passed with a car
model the fix did not concern. Both were caught and the tests rewritten. A
more recent one: a candidate that painted the traffic in thirteen colours painted no car at all and cost
36 % more draw calls; the gate said so, and it was dropped.

**A clean repository.** Continuous integration runs the tool tests and a
provenance check on every push (commit identities, tracked files, branch
names). Epic's content and the raw city tables stay out of Git for licence
reasons.

| Area | Choice |
| ---- | ---- |
| Engine | Unreal Engine 5.8: Lumen, Nanite, Virtual Shadow Maps, TSR |
| Code | C++ for the game systems, Python for the city and build tools, Blueprint for prototypes |
| Reference machine | Windows 11, Ryzen 9 3900, RTX 3070 Ti, DirectX 12 |
| Earlier releases | macOS on Apple Silicon (Metal), versions 0.1 to 0.3 |
| Architecture decisions | [docs/adr](docs/adr/), 14 decision records |

All documentation, in English and French: **[docs/README.md](docs/README.md)**.

## Roadmap

Short steps, in order. Each one ends with **someone playing**, not with a
date: only a player can accept a step, whatever the measurements say.

| Step | What | State |
| ---- | ---- | ---- |
| **0. Compare** | Play both versions, choose one | ✅ Unreal, 22 December 2026 |
| **1a. Smooth and sharp** | A real session at 1080p, on foot and by car, with no visible stutter and no annoying blur | ✅ Played, 24 December 2026 |
| **1b. Move** | Walking and driving that feel good, ten controls at most, 60 fps on the reference PC | 🟡 Built and measured, waiting for a player's rating |
| **1c. In the browser** | The game runs on a PC and is played from Chrome (Pixel Streaming) | 🟡 First tries on the PC itself |
| **2. Flee** | Traffic, theft, police, arrest or escape: the 10-point grid, played three times without help | 🟡 The police and the traffic measure well, the grid is to be read again |
| **3. Look right** | Five views that stand next to a real photo, by day and by night | 🟡 Passers-by and fronts round place Bellecour in progress |
| **4. Tell** | One complete mission: the praline heist | ⬜ |

A bigger city, new activities and the Mac port wait until step 4 is accepted.
Assets stay **free only** (Megascans, City Sample, free Fab content, CC0,
home-made). The reasons, the criteria and the fallback:
[roadmap](production/roadmap.md). Point by point:
[dashboard](production/roadmap-status.md). The idea of the game:
[game concept](design/gdd/game-concept.md).

## Play or build it

**The latest public build is [version 0.3.0 for macOS](https://github.com/nic0lasm/Gran-Theft-Praline/releases/tag/v0.3.0)**
(Apple Silicon, 10 November 2026): steal a car and drive through traffic
from rue de la République to the Rhône. It is older than the PC work
described above. The next one will be for Windows, not before step 2 of the
roadmap. [Release notes](docs/releases/0.3.md), including how to open an
unsigned app.

<details>
<summary><b>Build it yourself</b></summary>

Requirements: Unreal Engine 5.8, Visual Studio with the C++ tools (Windows)
or Xcode (Mac), [Git LFS](https://git-lfs.com/) and Python 3.

Some content is **not stored in Git**, for licence or size reasons:

| Content | How to get it |
| ---- | ---- |
| Epic's Game Animation Sample and City Sample content | Free on Fab, then [`tools/character/install_gasp_content.sh`](tools/character/README.md) |
| The rue de la République level | Generated from public data by [`tools/city`](docs/city/plan.md) and [`tools/level`](tools/level/README.md) |
| City data (OpenStreetMap tables) | Regenerated by [`tools/city`](docs/city/plan.md) (ODbL, no key needed) |
| Real brand logos and textures (Unreal) | Kept outside Git |

```zsh
git lfs install
git clone https://github.com/nic0lasm/Gran-Theft-Praline.git
cd Gran-Theft-Praline
git switch feat/assis-vivants   # or another branch of the table above
```

**Be warned:** the dressed map and part of the content of our own builds are
not in Git yet, so a clone gives you the code and the tools, not the exact
game of the pictures. The rules of the game (police, traffic, driving,
combat) have tests that run **without Unreal**, with a C++ compiler only: see
[CONTRIBUTING.md](CONTRIBUTING.md).

Windows package: `powershell -ExecutionPolicy Bypass -File tools\build\package-win.ps1`.
macOS package and test: `tools/build/package-mac.sh` then
`tools/build/test-build-mac.sh`. Guide: [one-click build](docs/build/one-click-build.md).

</details>

<details>
<summary><b>Controls</b> (keyboard and gamepad)</summary>

Those of the current Unreal build. The keyboard is AZERTY by default, and
QWERTY can be chosen in the options.

| Action | Keyboard (AZERTY) | Keyboard (QWERTY) | Gamepad |
| ---- | ---- | ---- | ---- |
| Move | Z Q S D | W A S D | Left stick |
| Look around | Mouse | Mouse | Right stick |
| Sprint (hold) | Left Shift | Left Shift | A / Cross |
| Jump, vault | Space | Space | X / Square |
| Crouch | C | C | B / Circle |
| Weapon: tap to draw, hold for the wheel | Tab | Tab | LB / L1 |
| Aim, fire or punch | Right, left button | Right, left button | LT, RT / L2, R2 |
| Reload | R | R | B / Circle |
| Interact, start a job | E | E | D-pad right |
| Get in / out of a car | F | F | Y / Triangle |
| Accelerate / brake, reverse | Z / S | W / S | Right / left trigger |
| Steer | Q / D | A / D | Left stick |
| Handbrake | Space | Space | RB / R1 |
| Look behind, horn (in a car) | C, H | C, H | Right, left stick click |
| Change view | V | V | View / Share |
| Map, pause | M, Esc | M, Esc | D-pad up, Menu |

The gamepad has not been tried by hand on this build. Full details:
[player character](https://github.com/nic0lasm/Gran-Theft-Praline/blob/feat/assis-vivants/docs/gameplay/player-character.md),
[feel of walking and driving](https://github.com/nic0lasm/Gran-Theft-Praline/blob/feat/assis-vivants/docs/gameplay/feel.md),
[combat](https://github.com/nic0lasm/Gran-Theft-Praline/blob/feat/assis-vivants/docs/gameplay/combat.md).

</details>

## Contributing

Help is welcome, and you don't need to write code or own Unreal: point out a
missing shop or a wrong building, or tell us how a build runs on your machine.

- **[CONTRIBUTING.md](CONTRIBUTING.md)**: where to start, how to run the web
  version and the tests, what may and may not be added.
- **[Open an issue](https://github.com/nic0lasm/Gran-Theft-Praline/issues/new/choose)**
  to report something or start a discussion, especially before a large piece
  of work.

## The web version

A version made with [three.js](https://threejs.org) lives in
[`web/`](web/README.md). It covers a large part of central Lyon (the
Presqu'île, Vieux Lyon, Fourvière, the slopes of the Croix-Rousse, part of
the left bank), with traffic and passers-by, a 5-star police, a ten-mission
story, shops to walk into, the metro, boats and many side activities.

**It has been frozen since 22 December 2026.** It still gets fixes for
crashes and blocked players, nothing else. It is broad rather than polished:
most façades are photographs of the real ones, some of them soft up close.
It stays as a playable demo, and as the fallback if the Unreal game misses
its steps.

- **Online:** [nclsmgr.com/praline](https://nclsmgr.com/praline), protected by
  a password.
- **On your machine**, no password and no account needed (about 200 MB of
  files, Node.js 20 or later):

```sh
git clone https://github.com/nic0lasm/Gran-Theft-Praline.git
cd Gran-Theft-Praline/web
npm install
npm run dev        # http://localhost:5173
```

The photographed façades (2.7 GB) are left out of a normal clone; without
them the game draws its own. To fetch them: `sh tools/facades/fetch.sh`.

## Credits and licence

- Geographic data: contains data from **IGN** (BD TOPO, LiDAR HD, RGE ALTI)
  and **Métropole de Lyon** (Licence Ouverte / Etalab Open Licence), and
  **© OpenStreetMap contributors** ([ODbL](https://opendatacommons.org/licenses/odbl/)).
- Street photographs used for the building fronts: published on
  [Panoramax](https://panoramax.fr) by **Métropole de Lyon**, **IGN** and
  **ecartip** (Licence Ouverte), and by **olimago**, **nuxper_np** and
  **benoitdd** ([CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)).
- Photos of the real city in this README: **Corentin Eustacchi**, Wikimedia
  Commons, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/),
  cropped and resized; the two image files keep that licence.
- **Epic Games**: Unreal Engine, the Game Animation Sample, City Sample and
  Lyra are used under the Unreal Engine EULA; they are not in this
  repository and not covered by its licence.
- Shop signs and brands belong to their owners. The Unreal project does
  not distribute logos; the web version (`web/`) draws simplified real shop
  signs by decision of the owner, see
  [docs/qa/brands-rule.md](docs/qa/brands-rule.md). No real people are depicted in the game, and no assets are taken
  from other games. Details: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md),
  [assets/SOURCES.md](assets/SOURCES.md).

The code and documentation in this repository are released under the
[MIT License](LICENSE). **The MIT licence does not cover the data and the
assets**, which keep their own: the OpenStreetMap tables (ODbL), some
photographed façades of the web version (CC BY-SA 4.0), its music (CC BY 4.0).
Read [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) before reusing anything
but code.

<p align="center"><i>Made in Lyon, with love for its streets.</i></p>
