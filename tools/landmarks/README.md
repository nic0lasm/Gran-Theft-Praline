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

## The ordinary buildings of the slice (blocks)

The same pictures make the upper floors of every block (îlot) of the
République slice. The ground floor stays the game's own: its real shops,
doors, house numbers and plinths are placed on the game's walls, so the
photomesh starts at the top of it (`GROUND_H`, 4.2 m) on a level edge.

```sh
(cd web && npx vite --port 5173)   # the game's dev server
node dump-slice.cjs                # walls and footprints as the game builds them
node blocks.cjs --tiles <…>/photomesh/tranche/tiles [--only 23,25]   # -> out/tranche
node pack.mjs                      # -> assets/geo/processed/tranche (KTX2 + meshopt)
```

`pack.mjs` needs the dependencies of `package.json` here (the same as
tools/photomesh on feat/web-next: gltf-transform, ktx2-encoder, meshoptimizer,
sharp).

`dump-slice.cjs` reads, in the running game, every building of the slice with
its footprint, its block (connected building cells of the game's grid) and
its wall feet with what lies 1 m out of each (another building, a street or a
courtyard). `blocks.cjs` merges the street walls of a block into straight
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
The plan (blocks, the colour of each building's stone just above the
ground floor, and the street walls whose upper floors the photomesh draws)
goes to `web/src/world/sliceBaked.json` for the game (`sliceBlocks.js`).
Party walls and courtyards stay procedural.

Flown, not walked, the photomesh is soft seen from the pavement, and no
measure of a wall in the pictures (cover, lumps, windows found) tells the
fronts that run from the ones that hold. So the game keeps its own detailed
buildings near the camera and hands each block over to its photograph, as
a whole, once the block's nearest point is some 50 m away (`NEAR` in
`sliceBlocks.js`), through a dithered crossfade of a fraction of a second.
The stone colours of the plan (`tints`) are kept for tuning; the game does
not use them. `blocks.cjs` also writes per-wall measures to the block's json
(`metrics`: run, length, cover, lumps, windows per 100 m², wall ends) for
tuning.

## The fronts of place Bellecour

The game's square is Bellecour's real size, but it does not stand where
the real one does and its blocks are the game's own. So its fronts are not
cut out of the photomesh where they stand: each real side of the square is
photographed whole and laid on the matching side of the game's square.

```sh
# 1. photomesh tiles around the square (branch feat/web-next, tools/photomesh)
node select.mjs --name bellecour --bbox -360,390,140,880
node reproject.mjs --name bellecour
# 2. the game's buildings, then the bake
(cd web && npx vite --port 5173)
node dump-slice.cjs                        # also writes the square's boxes
node fronts.cjs --tiles <…>/photomesh/bellecour/tiles --zone <lyon-reel/bellecour>   # -> out/bellecour
node pack.mjs --in out/bellecour --out ../../assets/geo/processed/bellecour
```

`fronts.cjs` finds each real side in the survey of the zone (`--zone`: the
`batiments.json`, `mnt.f32` of tools/city/web_export.py): rays from the
square meet the first wall, a line is fitted through what they hit. That
line is baked like a block of the slice (`blocks.js`: street views from the
top of the ground floor up, windows, poor walls). Then `fronts.json` says
which real stretch (along the square's axes, as in
tools/city/web_bellecour.py) goes on which stretch of the game's front: at
its real size, or at most a tenth wider or narrower. Where the game's front
is longer than the real one, part of it is laid twice (the east and west
fronts are one design, bay after bay). The east and west pictures are
scaled up or down to the game's eaves (21.2 m); the south buildings of the
game take their real eaves instead (`heights` in the plan). The pictures
stop under the game's cornice, but for what stands on the wall line (the
balustrades of the east and west fronts), and stand a few centimetres out
of the game's painted fronts, which show only where the photomesh has a
hole. The plan goes to `web/src/world/bellecourBaked.json`; the game loads
the GLBs with the slice's blocks (`sliceBlocks.js`).
