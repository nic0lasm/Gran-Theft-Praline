# Photographed street fronts for the Unreal city

Away from rue de la République the buildings of `L_City_RueDeLaRepublique` are plain volumes whose
facade is drawn by `M_City_Backdrop`: repeated windows and coloured shop bands without a name. This
tool hangs the real, photographed fronts of a block about 20 cm in front of those walls, with
openings, string courses and cornices in relief. Nothing is removed from the map.

## Steps

1. `unpack.mjs <pictures> <block>-pres.glb <block>-rdc.glb` decodes the photographed block
   (`assets/geo/processed/photos/lyon-37/`, Git LFS, branch `feat/ville-fidele-7`).
2. `street.py fetch`, `register`, `paint` give the sharp pictures: the Métropole's own 360° street
   pictures (Panoramax), placed on the walls to a few centimetres from the storeys of step 1, then
   laid flat, one picture per stretch of wall. Ground floors come out at 125 px per metre. Look at
   the result front by front and set `street.use` in the block file, `[[from, to, picture], ...]`,
   to choose a picture without a van or a passer-by before each window.
3. `blocks/<block>.json` describes the fronts, in metres (`u` along the wall from its left end seen
   from the street, `y` altitude on the raw picture):
   - `windows`, `shop`: glazed openings; `blind`: carriage doors and walled-up windows;
   - `bands`: `[bottom, top, depth]` of the mouldings, cornice first;
   - `street`: the front is painted by `street.py` (`{}` lets it choose the pictures); `base` is then
     the height of the pavement on that picture, and the front is stretched evenly from the
     pavement of the map to the cornice (3 %);
     `street.anchor` names the picture that the others are laid on, for joints without a step (the
     pictures are taken 5 m from the wall: half a degree is half a metre at the cornice);
     `street.wide` is how much too wide that picture shows the wall;
     `street.clear` paints the front from pictures taken on foot (`walk.py`) instead: `pictures` names
     them, the preferred one first; they are laid on each other and what only one or two of them show
     (trees, vans, people) disappears. `clear` is the percentile that is kept: 50, more against bare
     trees. `plane` lays the first one on the wall, `[u, y, u seen, y seen]` pairs; `stone` (blue,
     green, red) evens out the sunlight of the storeys, `light` brightens the ground floor; `patches`,
     `[[u0, y0, u1, y1, picture, plane], ...]`, takes a piece of the ground floor from another picture,
     in the light of the first one (parasols, a sign cut by the joint); `plane` is only needed when
     that picture is too far away to be laid on the first one; `high_pictures` names other pictures for
     the storeys, when the ground floor was taken from close by (the central pavilion west of the square);
     `street.strips`, `[[to, picture], ...]` from left to right, and `street.high_strips` for the storeys, are for a
     narrow street: each bay is taken from the picture that stands before it, and the joints fall between two windows
     (from 7 m away a balcony hides something else on every picture). The pictures must have been placed together, on
     both sides of the street at once, or the front comes out too long wherever a scaffolding or a row of like windows
     deceived the matching: compare the houses with the plots of the map. A third value is the light of the strip.
     There, the sixth value of `patches` is how far out of the wall the thing hangs, in metres (the valance of an
     awning, cut by a post): the pictures only agree on its own plane. `out`, `[metres, height]`, is the same for a whole ground
     floor of wooden shopfronts that stand that far before the wall, up to that height. `feet`, `[[u, seen, wanted], ...]`, is for a
     street that climbs more on the pictures than on the map: the pavement seen at `u` goes to the height `wanted`,
     and the ground floor is stretched between it and the storeys, column by column. `high_anchor` names the picture that
     the storeys of the others are laid on, `high_plane` (`[u, y, u seen, y seen]` pairs) lays that one: 20 m up, a tenth
     of a degree is a step at every joint. A front lengthened by more than 25 cm to meet the one round the corner only
     stretches the picture of its last pier;
   - `awnings`: `[[u0, u1, y] top edge, [u0, u1, y] bottom edge, valance height, reach]`, as the
     picture shows them, slanted; they are rebuilt square and standing out of the wall;
     `balconies`: `[u0, y0, u1, y1, reach]`. Both go to the slot `Awning`, drawn like the wall but
     without collision: the game's camera would otherwise be caught between them and the wall;
   - `copy`, `erase`: repairs of the picture (road signs, cables, missing pieces); `from_front` copies
     from another front of the block, `tile` repeats a piece of plain wall this wide;
   - `side`: `[left, right]`, a plain stretch `[u, u]` of the ground floor for the end of the front that shows from the next
     street, `null` for the picture itself as in a mirror (a street plate would read backwards);
   - `letters`: a name that no picture shows sharp, written again: `box`, `text`, `ink`, `type` of
     letters, and `plain`, the stretch of the same fascia that covers the old ones;
   - `blur`: `[u0, y0, u1, y1]` around each face on a poster. The passers-by and the number plates are blurred at the
     source, the adverts are not: look at the finished ground floors before a delivery;
   - `cornice`, `tone_of`: cornice taken from the sharpest front, colour taken from another picture
     of the same building;
   - `alone`: `true` for the ground floor of a photographed block (`tools/city/photo_blocks`): the survey from the air
     stops at 3.4 to 3.9 m, and the wall drawn by the map hides the shops under it. The front stops at `top`, between
     5 and 6.2 m, under a string course, and is painted by `street.py` up to there; `attic` is `false` (south-east of place Bellecour);
     `wall` repeats the two ends of a front that step 1 knows, for the shop lights of `square_night.py`;
   - `extend`: metres added at the left and at the right of the known wall, up to the real corner;
     `meet`: the front that joins this one at its left and at its right corner;
   - `walls` (of the block): fronts that step 1 does not have, painted from the street pictures
     alone; they are numbered after the known ones, or from 0 when step 1 has nothing at all;
   - `atlas` (of the block): `[highest atlas in pixels, pixels per metre of the storeys]`, 4096 and 62.5
     without it; 2048 halves the texture memory of the block, the ground floors get what is left;
   - `cameras` (of the block): place of the pictures taken on foot, `[x, y, z, yaw, pitch, roll]`;
     `street.py fetch --pano <folder> <block>` downloads them;
   - `gap`: what `gap.py` measures between the photographed wall and the wall of the map, at its left and
     right ends; `shift`: metres to move these two ends along the wall, onto the corners of the map; `deep`:
     how much further behind the wall the sides and the top go, where the storeys of the map stand back
     from its ground floor (1.3 m west of place Bellecour);
   - `ground`: pavement of this front, where the street slopes; `attic`: `false` when the front is shown up
     to its eaves. Where the wall of the map is higher than the real eaves, its drawn windows show above the cornice
     from afar: `{"top", "wall", "roof", "dormers"}` covers it with the foot of the roof up to `wall`, in slate of the
     colour `roof` (blue, green, red). Each dormer is its outline on the picture, `line`, from one foot to the other
     (`from`: metres to the place where the picture shows it straight); one that rises above `wall` is built and goes
     back over the roof, the others are painted. `top` is the head of that picture, just above the highest dormer.
4. `gap.py <block> --src <pictures> --city <gen folder>` prints those gaps.
5. `build.py <block> --src <pictures> --out <folder>` writes `<block>.glb`,
   `T_PhotoFronts_<block>.png` and `<block>.manifest.json`; the ground floors get the sharpest scale
   that fits an atlas of 4096 × 4096. Python needs numpy, opencv-python and Pillow, scipy and pyproj for
   `street.py`, trimesh for `gap.py`. `calm.py <atlas> <new atlas>` then takes the colour specks out of the dark
   shop windows listed in it, and lifts what the picture has as a black hole; `joinery.py <atlas> <new atlas>` draws
   again the glass that a picture shows only through a hedge (the restaurant at the corner of place Bellecour);
   `plaster.py <atlas> <new atlas>` gives the two fronts of a house on a corner the same plaster, when one was
   photographed on a dull day and the other in the evening sun (Seiko, rue Édouard-Herriot and rue des Archers).
   `corners.py --fronts <out> --city backdrop.glb <cells> volumes.glb` then looks at the ends of the panels: one that
   stops short of its neighbour, or goes on past it, lets the player walk behind it. Move the end with `shift` until
   the two meet, or close it with `ends: 0` and a `deep` that reaches the wall.
6. Put the three files in `assets/geo/processed/<zone>/gen/<focus>/photo_fronts/` and run
   `tools/city/unreal/place_photo_fronts.py` in the editor, with `GTP_PHOTO_FRONTS_MAP=<copy>`: the result goes to a
   copy of the city map, and the city map itself is refused, because it is not in Git. `GTP_PHOTO_FRONTS=0` makes
   that copy without the panels.
   `GTP_PHOTO_FRONTS_NO_RAYS` and `GTP_PHOTO_FRONTS_NO_SHADOW` lighten some blocks; the levers of the game
   to measure that first are in the docstring of the script.

## Names of the empty shopfronts

The kit facades leave the fascia empty where OpenStreetMap has no shop at that very place. `names.py
<zone> --modules <gen folder>/facade_modules.csv --out <folder>` hangs the real name there: `names/<zone>.json`
lists the names, their colours and their places, read on the street pictures. A bay that is a door or
a wall in the street gets none. It writes the same three files as `build.py`, for the same step 6.
Needs Pillow.

## A ground floor alone

The map leaves out the ground floor in front of an interior that the player can enter
(`tools/city/interior_cutouts.py`). The interiors are off by default, so the street shows a dark, empty
hall there. `ground.py rez-bellecour --pano <pictures> --out <folder>` closes it with the photographed
shopfront, straightened from two pictures taken on foot, and writes the same three files. Leave this
block out (`GTP_PHOTO_FRONTS_BLOCKS`) in a build that runs with `-Interiors=1`.

Tests: `python3 tools/city/tests/test_photo_fronts.py`.

## Sources and licences

The pictures stay out of Git, like the other generated city data; only these scripts and the
measurements are committed. `credits.csv` gives the author, the date and the licence of each street picture:
add a line there for every new one. Credits to keep with any build that shows them: Métropole de Lyon,
IGN and ecartip (Licence Ouverte 2.0), nuxper_np (Panoramax, CC BY-SA 4.0). A texture with a picture of
nuxper_np in it is itself under CC BY-SA 4.0. The same credits are in `THIRD_PARTY_NOTICES` and on the credits screen.
The shop signs are part of the photographs of the street.
