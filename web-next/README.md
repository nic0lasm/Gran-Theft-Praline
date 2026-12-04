# web-next: the real Lyon, new engine

Prototype of the next web version, on Place Bellecour: the Métropole de Lyon
photomesh 2023 for the picture, three.js WebGPU (WebGL 2 fallback) for the
renderer, Jolt for the physics, and the real city data (ground, buildings,
surfaces, street trees) from `assets/geo/lyon-reel/`.

- `src/render.js`: renderer, sky, sun matched to the light of the aerial photos, quality levels.
- `src/city.js`: photomesh tiles (3d-tiles-renderer) and the city data.
- `src/street.js`: street layer. The photomesh is cut near the ground and under the
  trees, and replaced by our own textured ground and our own trees at their real positions.
- `src/trees.js`, `src/treegen.js`: the surveyed street trees grown by genus (lime, oak, plane,
  maple, cherry, alder habits: fork height, branch angles, bending, crown outline), trunk and three
  orders of branches as tapered tubes with real bark per genus (Poly Haven, CC0, in
  `public/textures/bark/`), sized by the survey's height and crown width. From December to early
  April the deciduous crowns are bare: blended twig cards whose mips are box filtered by hand, so
  the fine twigs fade into the haze of a winter crown far away. The finest branches are drawn
  within 70 m of the camera only.
- `src/render.js`: sun shadows in three cascades over 300 m (CSMShadowNode). The photomesh casts
  on our ground, trees and cars, but receives none (its photos already hold their shadows); bare
  crowns cast where their lace is dense.
- `src/facades.js`: ground floors along the street side of the building footprints, stone bays
  with real depth, and the shops of OpenStreetMap at their entrances with their names on the fascia.
- `src/furniture.js`: street furniture at its real positions (Métropole de Lyon inventory and
  OpenStreetMap): bins, benches, lamps, traffic lights, Vélo'v stations, bus shelters, fountains.
- `src/bench.js`: the benches of OpenStreetMap by their tags: wooden slats on cast-iron frames where
  they have a backrest, pale stone blocks where they have none, facing their `direction` (two
  bearings make a double bench).
- `src/upper.js`: upper facades of the street, straightened: each facade near the player is
  photographed square on from the photomesh and shown on a flat wall, the melted photomesh wall
  behind it is cut away (`?fondu` keeps the photomesh walls); the picture's melted detail is
  toned down over the grain of cut stone (`?photobrute` shows the pictures as taken).
- `src/windows.js`: windows of those walls, found in their pictures (columns and floors of dark
  openings) and opened: stone reveals, sills casting their shadow, painted frames with
  casements, glazing bars and fanlights, wrought-iron guards across the French windows, the
  photographed window behind a glossy pane (`?plat` keeps the walls flat). Holes of the
  pictures take the colour of the wall around them.
- `src/people.js`: passers-by on the sidewalks along the street facades, with the rig and the
  Rocketbox avatars of the first web game (`web/src/entities/`).
- `src/balconies.js`: balconies of the upper facades. A second picture of each wall records its
  relief (distance out of the wall plane as colour); bands standing 0.3 m out, between the ground
  floor's cornice and the eaves, get a stone slab on consoles and a wrought-iron railing at the floor
  of the windows above, and the smear of the melted balcony in the picture gives way to the wall's
  colour.
- `src/traffic.js`: traffic on the real streets (Métropole road sections: one way or two, lanes,
  speed limits), stopping at the OpenStreetMap traffic lights, queueing, giving way at merges
  and junctions, braking for the player; the cars of the first web game, as kinematic Jolt
  boxes (`?sansvoitures` without traffic).
- `src/markings.js`: road markings on the carriageway: zebra crossings, lane lines, bus lane
  lines and stop lines, from OpenStreetMap and the Métropole's road sections.
- `src/physics.js`: Jolt world (ground height field, building walls, walker, car).

## Running

The tiles are built locally (about 2 GB, never committed):

```sh
cd tools/photomesh && npm ci
node select.mjs --name bellecour --bbox -400,300,200,900
node reproject.mjs --name bellecour
cd ../../web-next && npm ci && npm run dev
```

Options: `?webgl`, `?q=ultra|haute|basse`, `?cam=x,y,z,yaw,pitch`, `?brut` (photomesh without the cut).
Keys: ZQSD / WASD, Shift, Space, E (car), P (photo mode), F3 (stats).

Credits: Métropole de Lyon, photomaillage 2023 (Licence Ouverte 2.0); ground
textures from Poly Haven (CC0), leaves from ambientCG (CC0); shops © OpenStreetMap contributors (ODbL); JoltPhysics.js (MIT); 3d-tiles-renderer (Apache 2.0).
