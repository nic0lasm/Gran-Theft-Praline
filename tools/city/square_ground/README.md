# The real ground of place Bellecour

In the generated map the square is one plain red. The real one has a packed dark half, a loose light half crossed by
a trodden path, bands of stone, a paved strip under the trees, two basins and beds of hedges. This tool takes it from
the air.

1. `build.py place-bellecour.json <folder> --terrain … --walkways … --lanes …` reads five years of the aerial
   photographs of the Métropole de Lyon (5 cm a pixel, Licence Ouverte 2.0), lays them on each other and keeps, at each
   point, what is lit in most of them: passers-by, cars, tents, shadows and most crowns go. What stands there
   (pavilions, stairs, statue: `cover` in the JSON file) is filled along the rows of the square. It writes the ground
   (4096 x 4096), a small picture of its kinds (loose gravel, stone, planted), a tile of grain with its relief, and
   the hedges as short pieces with a way through wherever the game's people walk.
2. `../unreal/place_square_ground.py` lays it on a copy of the map (`GTP_SQUARE_GROUND_MAP`, required). It duplicates
   `M_City_Ground` and changes the duplicate only: the original map keeps its material.

About 14 MB of video memory with everything loaded; the noise of the old sand is no longer computed. The pictures stay
out of Git, like the other generated city files.

The two basins are empty, as in every photograph. Their outline (`basins` in the JSON file) was fitted on the pictures;
the rim is a stone mesh, 45 cm wide and 32 cm high (the height is a guess), and the painted one with its shadow is
taken off the ground.
