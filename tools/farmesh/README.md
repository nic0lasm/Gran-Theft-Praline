# The far city from the photomesh

Beyond the streets one can walk, the web game shows Lyon as the Métropole de
Lyon photographed it from the air in 2023 (photomesh, Licence Ouverte 2.0):
the hill of Fourvière with its basilica, Saint-Just, the left bank of the
Rhône, the Part-Dieu, the Croix-Rousse beyond the plateau, Perrache. The
game's own far city (web/src/world/farCity.js) stays only where these
pictures do not reach.

## How

The photomesh is a pyramid of 3D Tiles 1.0 (b3dm, glTF 1.0). Its level-8
tiles ("tops", ~300 m, a few metres of error) each hold about four ~150 m
blocks, external tilesets whose root content is the whole block at a
coarser level (L0, ~1.7 m) and whose first children split it into about six
finer tiles (L1, ~0.8 m). The game draws a top beyond 700 m from the camera,
its blocks nearer, their L1 within 260 m (web/src/world/farMesh.js).

1. `select.py` downloads the tops touching a box, and the blocks of the tops
   touching a second, smaller one (the game's zone and ~700 m round it).
2. `build.mjs` reads the b3dm itself, moves them into the game frame
   (Earth-centred → Lambert-93 → tools/city frame minus (166.55, 36.35),
   y = NGF − 167.8 with the geoid at 49.36 m), simplifies them and writes
   GLBs with their pictures (512 px a tile) and `index.json`.
3. `cover.mjs` writes into `index.json` where the tops cover the ground
   (8 m cells): farCity.js leaves those cells to the photographs.
4. `merge.mjs` merges the tops that never give way to blocks into one
   model per 800 m square (one draw each).
5. `tools/landmarks/pack.mjs` turns the pictures into KTX2 and compresses
   the geometry.

```sh
npm install
python3 select.py -2200,-2300,1700,2600 ring.json -1680,-2290,1040,1540
node build.mjs --list ring.json --raw ../../assets/geo/raw/photomesh --out out/ring \
  --street ../../web/src/world/sliceStreet.json --flags LockBorder,Permissive --uvw 1 --errt 3
node cover.mjs --dir out/ring
node merge.mjs --dir out/ring
(cd ../landmarks && node pack.mjs --in ../farmesh/out/ring --out ../../assets/geo/processed/photos/<version>/far --quality 160)
cp out/ring/index.json ../../web/src/world/farMesh.json
```

The packed models travel with the street photographs (Git LFS,
assets/geo/processed/photos/<version>/far/), served by the site beside the
game (photos/<version>/far/).

## In the game

As a model comes in, the triangles over the game's own ground (its grid
but the far banks: the playable land, the rivers, the bridges) are dropped,
and near the playable land the hill comes down to the level streets as the
far ground does (farCity settle). The metal tower of Fourvière is too fine
a lattice for the photomesh: the game draws its own and drops the
photographed lump. `?sansloin` shows the far city as it was before.
