# Landmarks from the photomesh

The great buildings of the République slice (Palais de la Bourse, Saint-Nizier,
Saint-Bonaventure) are drawn in the web game from the Métropole de Lyon 2023
photomesh (Licence Ouverte 2.0) instead of the IGN prism and the facade
textures of ordinary buildings.

## How

`bake.cjs` loads the finest photomesh tiles around each building of
`landmarks.json` in headless Chromium (Playwright) and `bake.js` photographs
them square on: from the four sides of the building's rectangle and from
above, orthographic, colour and depth. Each view becomes a heightfield on a
regular grid (`step`, median filtered over `smooth` cells on the sides). The
photomesh walls undulate by a decimetre or so, which the game's sun turns into
blobs: whatever lies within `planeTol` m of the broad surface of a side view
(a separable median over `planeR` cells each way) is eased onto it, so walls
come out flat and only real reliefs stand out of them. Each part of the surface is kept
in the view that sees it most squarely, as long as that view really keeps a
surface there (otherwise the parts one view hides would become holes). The
skirts of a view (sides of projections seen edge on, stretched pictures)
stay only where no other view sees that surface, and below `clutterY` only
inside the footprint (trunks and kiosks in front of a building). Near the
ground a rectangle keeps only what stands within 0.3 m of it. Below `flat` metres the walls are
reduced to two layers (pier faces and one recess) and the holes left by what
stood in front are walled in. The shaded sides are brought to the colour of
the sunlit one (`reference`, default `S`), the patches that were in the sun
when photographed toned down so they do not burn. Each piece is simplified with
meshoptimizer (absolute error `error`) and the whole lands in
`assets/geo/processed/landmarks/<id>.glb`: one mesh and one JPEG per view.

## Run

```sh
# 1. photomesh tiles in the game frame (branch feat/web-next, tools/photomesh)
node select.mjs --name monuments --bbox -60,-240,300,40
node reproject.mjs --name monuments
# 2. bake (web/node_modules must be installed: three, its exporter and simplifier)
node bake.cjs --tiles <…>/photomesh/monuments/tiles --osm <presqu-ile/osm.json> [--only saint-nizier] [--previews /tmp/prev]
# 3. KTX2 pictures and meshopt geometry (a JPEG view decoded takes up to
#    30 MB of video memory, its KTX2 a tenth of that; the game loads both)
node pack.mjs --in ../../assets/geo/processed/landmarks --out /tmp/lmk --only saint-nizier && cp /tmp/lmk/*.glb ../../assets/geo/processed/landmarks/
```

`--osm` is the Presqu'île export of tools/city: a landmark with an `osm`
name keeps only what stands on its footprint ring (the houses built against
a church stay the game's own). It is read at bake time and not copied.

## Fields of landmarks.json

- `centre`, `north`, `half`: the building's rectangle in the tools/city frame
  (x = E − 842498, z = −(N − 6519809)); `north` is the unit vector of the
  side facing north.
- `margin`, `keep`: views reach `margin` m past the rectangle, surfaces are
  kept up to `keep` m out.
- `height`: [bottom, top] of the side views; `front`, `back`: depth of the
  side views in front of and behind the rectangle's side.
- `px`, `pxTop`: picture size of a pixel; `step`: grid step; `smooth`:
  radius of the side views' median (cells, default 2); `error`:
  simplification error, metres.
- `flat`, `recess`: height of the two-layer ground floor, deepest recess.
- `topMinY`: from above, only roofs higher than this.
- `planeTol`, `planeR`: wall flattening tolerance (m, default 0.35) and
  radius (cells, default 10); `clutterY`: height under which skirts outside
  the footprint are dropped (default 8).
- `osm`: name of the building in the OSM export; only what stands on its
  ring (or less than `keep` m from it) is kept. `reach` ({"W": 4}): on that
  side walls may stand up to that far out of the ring (a porch or upper
  floors overhanging the ground plan).
- `hide`: IGN (B_) and survey (S_) buildings of the slice that the landmark
  replaces in the game (web/src/world/landmarks.js).

## The ordinary buildings of the Presqu'île (blocks)

The same pictures make the upper floors of every block (îlot) of the
Presqu'île, from the Cordeliers to Ainay, place Bellecour's fronts
included: the game's buildings stand where the real ones do, so each block
is cut out of the photomesh where it stands. The ground floor stays the
game's own: its real shops, doors, house numbers and plinths are placed on
the game's walls, so the photomesh starts at the top of it (`GROUND_H`,
4.2 m above the real ground in front of the block) on a level edge.

```sh
# 1. photomesh tiles of the zone (branch feat/web-next, tools/photomesh; ~7 GB, scratch only)
node select.mjs --name zone --bbox -540,-390,430,880
node reproject.mjs --name zone
# 2. the game's buildings, then the bake
(cd web && npx vite --port 5173)   # the game's dev server
node dump-slice.cjs                # walls and footprints as the game builds them
node blocks.cjs --tiles <…>/photomesh/zone/tiles --zone <presqu-ile>   # -> out/presquile [--only 23,25] [--resume 1]
node pack.mjs                      # -> assets/geo/processed/photos/presquile-1 (KTX2 + meshopt)
```

`pack.mjs` needs the dependencies of `package.json` here (the same as
tools/photomesh on feat/web-next: gltf-transform, ktx2-encoder, meshoptimizer,
sharp). `--zone` is the Presqu'île export of tools/city/web_export.py
(`mnt.f32`, `sol.png`); `--resume` skips the blocks already in the output
folder.

`dump-slice.cjs` reads, in the running game, every building of the zone with
its footprint, its block (connected building cells of the game's grid) and
its wall feet with what lies 1 m out of each (another building, a street or a
courtyard). Where the game takes a wall for a courtyard's (far from any
carriageway) but the road survey (`sol.png`) has a square, a pedestrian
street or a park in front of it, it is a front too (the fronts of place
Bellecour). Blocks wider than 117 m are baked in pieces of whole buildings
(`CHUNK`, 90 m cells of their centres), so that no atlas has to shrink its
pictures. Each piece is cut at the top of the game's ground floor above the
real ground in front of it (`mnt.f32`, median 3 m out of its fronts) and
moved down by that much in the game (plan `y`, the game's ground is level);
before squares, lawns and parks the tall trees in front of the fronts go on
the walls up to 30 m instead of 10. `blocks.cjs` merges the street walls of
a block into straight
runs, photographs each run square on from the street and the block from
above, and `blocks.js` turns the pictures into one mesh over one texture
atlas per block. Below `GROUND_H` + 0.4 m each column of a street view comes
back to the game's wall line, so the photographed front meets the game's
ground floor on a level edge. The windows found in the pictures
(`windows.js`: blobs clearly darker than the stone around them, the size and
shape of a window) become a second mesh of quads, `fenetres`, each with a
level and a lamp in its colour: the game lights them at night and sets the
lumignons of 8 December on their sills. Where the photomesh is poor (narrow
streets the aircraft did not see into, trees, glass), a street wall whose
first floors above the cut are not mostly there on its line (`cover`, 60 %)
is left out of the mesh and of the plan: the game keeps its own front there,
which looks better up close than ragged melted stone. How far behind the
game's wall line each photographed front stands (`setbacks`) tells the game
where to put the shaded wall it keeps behind the pictures, against holes.
The page is reloaded every dozen blocks (the browser's image memory would
run out after some sixty). `pack.mjs` turns the atlas into KTX2
(ETC1S, compressed on the GPU too) and compresses the geometry (meshopt).
The plan (blocks with their box and ground, the colour of each building's
stone just above the ground floor, and the street walls whose upper floors
the photomesh draws) goes to `web/src/world/sliceBaked.json` for the game
(`sliceBlocks.js`). Party walls and courtyards stay procedural.

Flown, not walked, the photomesh is soft seen from the pavement, and no
measure of a wall in the pictures (cover, lumps, windows found) tells the
fronts that run from the ones that hold. So the game keeps its own detailed
buildings near the camera and hands each block over to its photograph, as
a whole, once the block's nearest point is some 50 m away (`NEAR` in
`sliceBlocks.js`), through a dithered crossfade of a fraction of a second.
Seen from afar the game's ground floor under a photographed block takes the
stone colour of the plan (`tints`), so the photographed front and the
painted ground floor meet without a seam; up close it is the game's own
colour again, like the floors above it. Only the blocks within a few
hundred metres of the camera are loaded (`LOAD_R`, `DROP_R`). `blocks.cjs`
also writes per-wall measures to the block's json
(`metrics`: run, length, cover, lumps, windows per 100 m², wall ends) for
tuning.

**Vieux Lyon** (across the Saône, from Saint-Paul to Saint-Georges) is baked
the same way into blocks of its own, `vieux-NNN`, beside the Presqu'île's in
the plan: the tiles of its bbox (`select.mjs --name vieux --bbox
-650,-470,-330,900`, some 3 GB), the buildings standing on its land
(`web_zone.py` `quarter()`), then

```sh
node blocks.cjs --tiles <…>/photomesh/vieux/tiles --zone <presqu-ile> \
    --names <JSON list of its buildings> --prefix vieux --merge 1
```

`--names` bakes only those buildings, `--prefix` names the blocks, `--merge`
adds them to the plan and keeps the other quarters' blocks as they are.

**The south of the Presqu'île and the left bank opposite** (lyon-28: Ainay
south of rue Sainte-Hélène, place Ampère and place Carnot down to the cours
de Verdun, `sud-NNN`; the quai, the universities and rue de Marseille down to
the pont Gallieni, `guillotiere-NNN`) are baked the same way, once the zone
reaches them (`web_zone.py` `SUD`, `RIVEG`). `select.mjs --bbox` takes the
tools/city frame (game + 166.55, 36.35):

```sh
node select.mjs --name sud --bbox -760,830,200,1480      # ~3.2 GB
node select.mjs --name rgsud --bbox 90,860,910,1480      # ~2.4 GB
node dump-slice.cjs
# names: the buildings whose footprint's centre web_zone.quarter() puts in
# 'sud' (and in 'rivegauche' south of z 780), not in a block already
node blocks.cjs --tiles <…>/photomesh/sud/tiles --zone <presqu-ile-3> --names sud.json --prefix sud --merge 1 --out out/sud
node blocks.cjs --tiles <…>/photomesh/rgsud/tiles --zone <presqu-ile-3> --names rg.json --prefix guillotiere --merge 1 --out out/guillotiere
node pack.mjs --in out/sud --out <photos/lyon-28>       # (and out/guillotiere)
node holes.mjs --walls upper-walls.json --models <photos/lyon-28> --only sud- --write 1   # (and guillotiere-)
```

The block models are in Git LFS under `assets/geo/processed/photos/<version>/`
but not in the game's build: the site serves them from `photos/<version>/`
beside the game (an image of their own), the development server from that
folder (`tools/facades/fetch.sh` pulls the version the game names,
`sliceBaked.json`, `photos`). `presquile-1` is this photomesh bake alone; the
street pictures of `tools/facades` make the later versions, which also carry a
sharp model (`-pres`) of the blocks the street panoramas see.

### Holes

The aircraft did not see every side of every building, and the bake keeps
the walls the street runs see and the roofs seen from above: where a tall
building rises over a low neighbour or a narrow courtyard, its side can be
missing from the block, open onto the sky and the inside of the building (the
tall building at the corner of place de la Croix-Rousse). The game raises its
own walls over the cut of each building (`roofs.js` `emitSurveyWalls`: the
sides of its real roof, blind party walls over a lower neighbour) but hides
them where the block is photographed. `holes.mjs` looks through each of those
walls in the models every 25 cm along and 50 cm up: a point is open when
nothing photographed stands from 1.5 m out to 6 m in, the sky is above the
point just out of the wall (not a wall inside a photographed neighbour) and
the building's photographed roof, as high as the wall, is above the point
just in (not a gallery or a porch in front of a front the photograph has
further back). Stretches mostly open, 50 cm wide and 3 m² at least, go to the
plan (`holes`: building, x0, z0, x1, z1 in the game frame, and 1 for a hole
only the sharp model has up close); the game keeps its wall drawn there
(`sliceBlocks.js` `holeSplit`), in its own colour where it draws that
building and in the hue of the stone photographed on it where the
photograph does (`tintFar`). The same run lists the walls the game takes
for blind party walls (plain render) on which the windows found in the
street pictures stand, at least 4 and 2.5 per 100 m² (plan `windowed`): the
game gives them the windows of its fronts. `?sanstrous` leaves both as
before.

```sh
node dump-upper.cjs --url 'http://127.0.0.1:5173/?sanstrous' --out upper-walls.json   # the game's dev server running, holes left open
node holes.mjs --walls upper-walls.json --models ../../assets/geo/processed/photos/<version> [--only plateau-] --write 1
```

The models must be pulled from LFS first (`git lfs pull -I "assets/geo/processed/photos/<version>/*" -X ""`).
Run it again after any new bake of the blocks.

**Curtains.** A wall none of the street views saw (the side of a tall
building over a lower neighbour, the attic storey set back behind a cornice,
the edge of a roof over the slopes down to the Rhône) is still in the model,
but painted from the view from above: seen from the side, its few pixels
hang down it as a curtain of streaks a storey or two deep. With
`--curtains <folder>`, the near upright triangles whose picture holds fewer
than `--stretch` pixels a square metre (the street views give some 200, the
view from above about 90 on a level roof and a few on a wall) count as no
wall: where they stand in front of one of the game's walls over the cut, the
stretch is a hole like the others, those triangles leave the models (within
2.5 m of the wall's line, over its stretch and its heights) and the models
are written to that folder. In this mode a level line of sight only stops on
upright triangles (not on a roof coming down to its eaves further in), the
sky is looked for `--sky` metres out of the wall (the photographed eaves
overhang the survey's wall line) and walls down to `--minh` metres high are
looked through.

```sh
node holes.mjs --walls upper-walls.json --models ../../assets/geo/processed/photos/<version> \
    --curtains <out folder> --stretch 40 --sky 1.0 --minh 1.5 --write 1
```

The new version of the models is the old one with the written ones in place.

### Seen from high up

The game streams the far model of a block within 420 m of the camera only
(`sliceBlocks.js` `LOAD_R`): from a helicopter, a parachute or across a river
the city beyond would be its own buildings. `haut.mjs` makes light copies of
the far models for that: by squares of 400 m (40 for the whole zone), the far
model of each block simplified to about a metre (meshopt, the seams of its
pictures held), its pictures scaled to 0.18 into one atlas (a texel some
40 cm on the walls, about a screen pixel at 420 m), its lit windows kept,
all in one model (one draw); each vertex carries the number of
its block in `sliceBaked.json` (`_BLOCK`), by which the game hides a block's
part while its own far model is in and sets it at its block's height. The
game loads the squares within 1 km of the camera on the ground and up to
2.8 km from the air (`hautR`). The 24 M triangles of the far models make
0.75 M, 17 MB packed (66 M texels: some 45 MB of video memory for the whole zone). Run it again after any new bake of the blocks: the game
ignores squares made from another plan (`n`). `?sanshaut` shows the city
without them.

```sh
node haut.mjs --photos ../../assets/geo/processed/photos/<version> --out out/haut   # [--only -1_0,0_2] [--err 0.9] [--tex 0.18]
node pack.mjs --in out/haut --out ../../assets/geo/processed/photos/<new version>/haut --quality 160
cp out/haut/index.json ../../web/src/world/sliceHaut.json
```

## The bridges

Their two long faces (arches, spandrels, cornices, piers) come from the
photomesh, the game keeps its own deck, parapets and lamps on top
(web/src/world/bridgeFaces.js, riverScene.js). For each bridge of
`bridges.json`, an orthographic view of each face from the river side:
the cells within a few metres of the face's own plane (per column, the
20th percentile depth of the band under the road) are kept, the arches are
found on the sunlit face (from the water up, dark and deep cells until
stone), smoothed, opened only over the water (farCity.json rings), and
the faces are cut under their intrados; vaults and jambs are added in
the faces' shaded stone. The shaded face takes the colours of the sunlit
one. Heights are written from the road above (the game's decks are flat:
the real humps go, the arches keep their height over the real water).

```
# 1. one tile set per bridge (branch feat/web-next, tools/photomesh)
node bridges.cjs --boxes                       # the box of each bridge
node select.mjs --name br-wilson --bbox <box> && node reproject.mjs --name br-wilson
# 2. the bake (the game's dev server need not run)
node bridges.cjs --tiles <…>/photomesh --previews /tmp/br   # -> assets/geo/processed/bridges, web/src/world/bridgeFaces.json
node pack.mjs --in ../../assets/geo/processed/bridges --out /tmp/brk && cp /tmp/brk/*.glb ../../assets/geo/processed/bridges/
```

Look at each bridge in the game before keeping it: steel arches and
suspension cables come out poorly; `"game": false` leaves a bridge out of
the faces. Gallieni, Kitchener-Marchand, Maréchal-Juin and the Homme de la
Roche footbridge are such (smooth beams and a truss give no usable
picture): the game rebuilds them from their real structure instead
(web/src/world/bridgeBeams.js and .json). Their piers were read on the
side views of this bake (`--previews`, 0.05 m a pixel from l0 − 3 m;
`--out /tmp/x` keeps the real GLBs) and checked against the published
spans, their colours on the Grand Lyon 360° street pictures. `parapet: "fonte"` gives a
cast-iron railing instead of a stone parapet (Lafayette's are cast iron,
Fives-Lille 1889).
