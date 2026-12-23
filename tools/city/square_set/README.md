# Place Bellecour for the Unreal city

In the generated map the square is a red ground with trees, benches and lamps: its statue is made of 17 cubes and
nothing else stands on it. The web game already models what is there, at its real place: the statue of Louis XIV on
its marble pedestal, the Saint-Exupéry column, the two pavilions of 1852, the kiosks, the playground, the metro
entrances and the big wheel. This tool takes those triangles and makes a set of the size of one shop front.

1. `export.mjs <web folder> out.json [date]` runs the web game's own code (`web/src/world/bellecour.js`, branch `main`)
   in a headless browser and writes its triangles, pictures and positions. The date decides what stands there: from
   17 October 2026 the tourist office has burnt; the festival of 8 December is never taken.
2. `build.py out.json <folder> --terrain … --placed … --lanes … --circuit …` writes a `.glb` per group of objects,
   seven small pictures and `square.manifest.json`. What has a plain colour reads one palette of 256 texels, so the
   whole square needs six materials and about 5 MB of pictures. Each group stands on the ground of `terrain.glb`. What
   the map already has (`--placed`) is not placed twice, and the few lamps and benches that would stand inside a kiosk
   are listed for removal. A group on a traffic lane stops the build.
3. `../unreal/place_square_set.py` imports the set and places it on a copy of the map (`GTP_SQUARE_MAP`, required).

`GTP_SQUARE_WHEEL=0` leaves the wheel out: it stands there from the end of November to the beginning of March, and the
game opens in October. Its rotor and its 28 cabins are separate meshes, so that the game can turn them.

The positions come from OpenStreetMap (ODbL) and from the Métropole de Lyon (Licence Ouverte 2.0): the set stays out of
Git, like the other generated city files.
