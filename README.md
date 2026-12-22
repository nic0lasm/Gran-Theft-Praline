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
| **Unreal Engine 5.8** (the game) | `GranTheftPraline/`, `tools/`, `docs/` | Pre-alpha, [being made smooth and sharp](#roadmap) |
| three.js, in the browser (frozen demo) | [`web/`](web/README.md) | Online, broad but uneven, [see below](#the-web-version) |

**Which branch to read:**

| You want | Branch |
| ---- | ---- |
| The web version as it is online, and this documentation | [`main`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/main) |
| The Unreal code of the build played on 22 December (candidate 115) | [`feat/next-candidate-115`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/feat/next-candidate-115) |
| The latest Unreal code that passed the gate (candidate 103) | [`next`](https://github.com/nic0lasm/Gran-Theft-Praline/tree/next) |

The Unreal code on `main` is older (candidate 87, 25 November). It will catch
up when a candidate passes the full gate.

## Where it stands

*Table checked on 28 November 2026, against the gate logs and the video of
candidate 103 (25 November), the latest one to have passed the gate on the
reference PC, and for the police and the traffic against the gate logs of
candidates 104 to 113.*

**First hands-on session, 22 December 2026 (candidate 115): the image is
convincing and the game is playable, but it stutters and looks blurry in
motion.** An automatic two-minute run had measured a median of 14.9 ms per
frame (67 fps) at 1080p the same day, so the average hides the problem. Fixing
this comes before anything else.

This is a work in progress, and this section says what is **proven** in the
packaged game, not what the code is meant to do.

| | What the player does | State at candidate 103 |
| :--: | ---- | ---- |
| ✅ | Walk, run and look around as **Nicolito**, a fictional character made from City Sample parts | Proven in every automated run |
| ✅ | Walk up to a parked car and steal it | Proven in every automated run; a moving car is taken in 6 s (candidate 76) |
| ✅ | Hold up a passer-by with a pistol: they raise their hands | Proven by measurement; the close-up view still renders almost black |
| ✅ | A passer-by who saw the theft calls the police: a wanted star | Proven in the automated run |
| 🟡 | Drive away with the police behind | The automated getaway, filmed on the 1.8 km circuit, peaks at 98 km/h on the quay and reaches place Bellecour after about a minute, without once being put back on a lane. Its average speed is not read yet (35 km/h at candidate 76, for 50 wanted) |
| 🟡 | The police chase the player and arrest him | A recognisable white police car and a warning on screen, but they do not reach the player reliably: a unit is within 80 m of him 9 % of the time (25 % wanted), and nobody comes once he gives up. Candidates 104 to 113 pass that check on some runs and not on others |
| 🟡 | Drive through living traffic | Cars drive upright (none lying on its side at candidates 103 and 107); between 2 and 11 move within 150 m of the player during the getaway, depending on the run, for 8 wanted. Lights and avoidance not measured yet |
| 🟡 | Passers-by who react | They run away and step aside as the car comes, and people on foot no longer shove parked cars. Some characters still have shaved heads |
| ⬜ | Lose the police, die and respawn | Not measured yet |
| ⬜ | An image that matches the real street | 1 out of 5 on the only photo / capture comparison (12 November). Since then place Bellecour has its red ground, its equestrian statue and its trees, with a hill for Fourvière on the skyline; shop signs are still blank bands and the stone looks pale |

The getaway is judged on a 10-point grid read on an unedited video recorded
on the PC, then by hand. The last full reading (candidate 76, 24 November)
met 3 of the 10 points ([dashboard](production/roadmap-status.md)). Since
then the circuit has been chosen and holds on film; the police reaching the
player is the main gap left in the game itself.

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

What the game still lacks next to the photo, honestly: leaves on the plane
trees, the real shop signs, believable light in the shade, and a city that
continues beyond the slice. The city is being moved to Epic's City Sample
procedural tools; the pictures here predate that work.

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
StateTree, Perception and EQS for the police. Home-made C++ (about 69,000
lines in two modules) glues them to the city of Lyon and to the rules of
the game.

**The city from open data.** Python tools turn IGN, Métropole de Lyon and
OpenStreetMap data into an Unreal level: building shells at their LiDAR
height, façades, pavements, trees and street furniture at their real
coordinates, traffic lanes for the Mass traffic system.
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
results are kept in the [dashboard](production/roadmap-status.md).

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
date: a step starts when the previous one is accepted.

| Step | What | State |
| ---- | ---- | ---- |
| **0. Compare** | Play both versions, choose one | ✅ Unreal, 22 December 2026 |
| **1a. Smooth and sharp** | A real session at 1080p, on foot and by car, with no visible stutter and no annoying blur | 🟡 In progress |
| **1b. Move** | Walking and driving that feel good, ten controls at most, 60 fps on the reference PC | ⬜ |
| **1c. In the browser** | The game runs on a PC and is played from Chrome (Pixel Streaming) | ⬜ |
| **2. Flee** | Traffic, theft, police, arrest or escape: the 10-point grid, played three times without help | ⬜ |
| **3. Look right** | Five views that stand next to a real photo, by day and by night | ⬜ |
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
git switch feat/next-candidate-115   # the latest Unreal code played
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

| Action | Keyboard (AZERTY) | Keyboard (QWERTY) | Gamepad |
| ---- | ---- | ---- | ---- |
| Move | Z Q S D | W A S D | Left stick |
| Look around | Mouse | Mouse | Right stick |
| Sprint (hold) | Left Shift | Left Shift | A / Cross |
| Jump, vault | Space | Space | X / Square |
| First / third person | V | V | View / Share |
| Get in / out of a car | F | F | Y / Triangle |
| Accelerate / brake, reverse | Z / S | W / S | Right / left trigger |
| Steer | Q / D | A / D | Left stick |
| Handbrake | Space | Space | RB / R1 |

Full details: [player character](docs/gameplay/player-character.md),
[vehicles](docs/gameplay/vehicles.md), [combat](docs/gameplay/combat.md).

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
