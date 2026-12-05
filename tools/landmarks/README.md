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
regular grid (`step`, median filtered over `smooth` cells on the sides), and each part of the surface is kept
in the view that sees it most squarely, as long as that view really keeps a
surface there (otherwise the parts one view hides would become holes). The
skirts of a view (sides of projections seen edge on, stretched pictures)
stay only where no other view sees that surface. Below `flat` metres the walls are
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
- `osm`: name of the building in the OSM export; only what stands on its
  ring (or less than `keep` m from it) is kept. `reach` ({"W": 4}): on that
  side walls may stand up to that far out of the ring (a porch or upper
  floors overhanging the ground plan).
- `hide`: IGN (B_) and survey (S_) buildings of the slice that the landmark
  replaces in the game (web/src/world/landmarks.js).
