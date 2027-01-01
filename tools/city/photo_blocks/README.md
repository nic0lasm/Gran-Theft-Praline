# Photographed blocks round a square

Round place Bellecour the map had plain volumes with drawn windows, and six cubes on the south side. This tool puts
the real blocks there: fronts, cornices, chimneys and roofs from the 2023 survey from the air of the Métropole de Lyon,
with the sharper fronts taken from its street pictures (both Licence Ouverte 2.0).

1. `../photo_fronts/unpack.mjs <folder> ilot-*.glb` decodes the blocks (`assets/geo/processed/photos/lyon-37/`, Git LFS,
   branch `feat/ville-fidele-7`).
2. `build.py place-bellecour --src … --gen … --out … --ways …` lays the blocks on the plan of the map. A plain building
   is replaced when the photographs cover it, down to its ground floor, which stays: the survey does not see the
   shops. The buildings of rue de la République, made shop by shop, are never touched. The build stops when a new
   block would stand on a traffic lane or a walkway.
3. `see.mjs <out>` finds the triangles that somebody on the square or in the streets round it can see: about half.
4. `build.py … --seen <out>/seen.json` keeps those, without the torn pieces that hang apart and the windows whose wall is
   gone, packs what they show into one picture a block, and writes the
   package. A lit window of the survey is first put back on the window the photograph shows there (`lamps.py`): some spanned
   two of them or a cornice, some hung on a bare wall and are dropped. Its light is then cut out of the wall itself, inside the
   frame of the photograph and under its awning, if any. Behind the photographs stand plain volumes, a metre back, that cast their shade, fill their holes and stop
   whoever walks; they have roofs but no floors inside, which a car that slid in would climb one by one.
   `python3 ../over_lanes.py <map>.lanes.csv <out>/volumes.glb <out>/SM_Backdrop_*0.glb --known "COUR DES ARCHERS" "PL DE L'HOPITAL"`
   checks that nothing solid hangs over a lane less than 6 m up, and that no such stair is left beside one.
5. `../unreal/place_photo_blocks.py` places the package on a copy of the map (`GTP_PHOTO_BLOCKS_MAP`, required).

`place-bellecour.json`: `box` and `walk`, the area and where the eye goes (x, z in metres); `square`, the ring whose plain
volumes are removed because `../square_set/` puts the real pavilions and kiosks there; `hung`, the fronts that
`../photo_fronts/` already has (x0, z0, x1, z1, then the height under which the survey goes away: the cornice of that
front, `hung_top` if there is none); `drawn`, the sides of a block that the survey shows torn (x0, z0, x1, z1 and the height of
the eaves): the plain wall of the map stays there, whole; `beside`, a front that starts against a house of the map (x0, z0, x1, z1, from that house): its first two metres were
taken for the end of the house and torn away; `returns`, the narrow walls between two fronts, which it does not
show at all (the two ends, then the heights), laid in the plaster next to them; `far`, the blocks whose first model is better than the sharp one; `whole`, those kept
whole; `below`, the height over which nothing of a block is kept (a scrap of its neighbour hangs there in the survey);
`back`, walls of the map that stand in the street (x0, z0, x1, z1 with the street on the left, how
far in front of that line to look, how far behind it they go); `storey`, the storey a tower lost between its walls and its roof (x, z, radius, bottom and top of the hole): the one under
it is laid there once more, round a plain core. Without its line, each block is as the survey gives it.

What hangs apart from its block in the survey itself is dropped at any height; what is only cut off by the choice of the
visible triangles is kept over 12 m: it is a chimney whose roof nobody sees.

The plain walls are drawn by the material of the map from their normal and their place: a normal that turns by a fifth of a
degree within a wall makes slanted shop windows. `solid.one_front` gives one normal to the pieces of a front, and
`write_glb` never welds two different ones.

`rue-de-brest.json`, the blocks round the real Pralus shop, is a second place: `GTP_PHOTO_BLOCKS_PLACE=rue-de-brest` gives it its own
assets, outliner folder and report, beside those of the square. Two places never share a cell of the map.

The package holds photographs: it stays out of Git.

Block 141, at the corner of rue de la Barre, is left out: rue de la République takes most of it, and what remains of the
photograph is torn where it is seen from the square. The plain building of the map stands there.
