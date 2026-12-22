# Street facades from 360° street pictures

Seen from the pavement, the 2023 photomesh blocks of the Presqu'île
(tools/landmarks) are soft: the aircraft saw the fronts from far above and at
a slant. The Métropole de Lyon's own 360° street pictures (Grand Lyon
campaigns 2022-2023, 8192 × 4096, Licence Ouverte 2.0, published on
[Panoramax](https://panoramax.fr)) see the same fronts from a few metres, a
dozen times over. This bake lays those pictures on the photomesh blocks, so
that the street stays photographed up close.

## How

```sh
pip install numpy scipy opencv-python pyproj pillow     # Python 3.10+
export FACADES_WORK=<scratch folder>                    # some 50 GB (pictures, caches)
export PRESQUILE_DATA=<presqu-ile>                      # tools/city export (mnt.f32, batiments.json)
sh fetch.sh presquile-1                                 # the photomesh bake (input, Git LFS)
python3 fetch_panoramas.py                              # Grand Lyon 360° pictures of the zone
node ../landmarks/unpack.mjs ../../assets/geo/processed/photos/presquile-1 "$FACADES_WORK/blocks" $(cd ../../assets/geo/processed/photos/presquile-1 && ls | sed 's/\.glb$//')
python3 register_all.py &                               # A: registers the pictures round each block
python3 texture_all.py                                  # B: street texture, walls and models, as A goes
node ../landmarks/pack.mjs --in "$FACADES_WORK/glb" --out "$FACADES_WORK/packed"
sh publish.sh                                           # assembles assets/geo/processed/photos/presquile-4
python3 mark.py                                         # the game's plan: version, blocks with a sharp model
```

Both phases go from the start of the game (Bellecour's north-east corner)
outwards; a block that is done is skipped when they are run again.

**Registration** (`register.py`, `regist.py`). The GPS of a car picture is
off by up to a couple of metres and its heading by a few degrees, far too
much to paint a wall with it. Each picture is registered on the photomesh
blocks round it (within 60 m): the coloured points of their surfaces
(`block_points`, cached per block) are projected into the picture (an
equirectangular camera: position, height, heading, pitch, roll), hidden ones
dropped by a z-buffer, and the grey levels of the projected points compared
with the picture's by normalised cross-correlation, at three blurs
(coarse to fine). A random search round the GPS and the published heading,
then Nelder-Mead, with priors that keep the camera near its GPS position,
some 2.6 m above the ground and level. Pictures scoring under 0.3, or whose
best pose barely beats the others (`margin`), are not used. Only the Grand
Lyon pictures are used: the heading of the other campaigns (hand-held 360°
cameras) does not follow one convention.

**Texture** (`texture.py`). Every street side of the block's atlas (a piece
of surface whose normal is level) is rasterised at 2.5 cm per texel; each
texel's point is projected into every registered picture that sees it (closer
than 50 m, at more than 78° from grazing, not hidden). The samples are
weighted by how squarely and closely each picture sees the texel, winter
pictures first (bare plane trees), and the ten best are kept; their weighted
median, then the mean of those close to it, drives passers-by, cars and
branches out. Where trees hide a texel in most pictures, or no picture sees
it well, the photomesh stays. The colour of the pictures is brought to the
photomesh's over about a metre, so the sharp front and the far one are the
same picture.

With `SHARP=1` the median is only a guide: pictures registered a few centimetres
apart from one another spread every edge over several texels when blended, and
the wall looks soft from a few metres. Each cell of about 40 cm takes its texels
from one picture, the one whose samples there agree most with the median
(weighted as above); the choice is smoothed from cell to cell, the seams fade over
a few texels, and where the chosen picture strays from the median (a passer-by, a
car), the median stays. The colour noise of the pictures is softened (chroma
only). `TEX_TARGET=0.016` paints at 1.6 cm per texel (the pictures resolve about
half a centimetre at 5 to 8 m), within the atlas's 12 Mpx; `TEX_NT` keeps fewer
samples per texel (6 is enough with `SHARP`, and halves the memory of a big block).

`PICK_SPLIT=0.5` (with `SHARP`): window glass reflects another sky in every
picture, and blinds and shutters stand at other heights from one day to the
next, so the pictures never agree there and the median is a ghost of them all
(the windows of a front looked smeared up close). Where under half the weight
of a texel's samples lies near the median (over ~10 cm), the cell's chosen
picture is kept as it is: one sky, one blind, crisp frames. Passers-by and
cars hardly reach the storeys painted (above the game's ground floor), and
where the pictures do agree the median still rules. It pays on fronts painted
from pictures on foot (taken on many days: lyon-25 repaints the east of the rive
gauche with it); on car pictures the windows stay soft for another reason, the
pictures' own registration, and a repaint changed little (lyon-27 registers them
by structure from motion instead: walk/README, "Car pictures").

`AGREE` (0.5) and `OCC_CLEAR` (off): a texel is left to the photomesh where the
tree mask says a crown stands before the wall, or where under `AGREE` of its
views' weight agree over a metre or so. Pictures of the same street taken in
other seasons and years (the trees in leaf or bare, other shutters, other light)
agree less than one day's pictures do: on the rive gauche's car fronts the
median share was 0.47, and half of every front went back to the soft photomesh
in blocks. `AGREE=0.3` keeps them. `OCC_CLEAR=2` lifts the tree mask wherever at
least two pictures see the texel clear of any crown (the mask is the union of all
pictures' trees, so a plane tree seen from one side hid the wall from all of them).

**Walls** (`walls.py`). Fronts first (above). Each street triangle of the block goes to the
game's wall it lies on (the plan's walls, `sliceBaked.json`). A wall is
sharp (7th field of the plan wall) when the pictures cover three quarters at
least of its photographed front, its photomesh fills four fifths at least of
its rectangle seen square on (holes, torn storeys), and the street trees of
the inventory (`arbres.json`, over 5 m, crown plus 1.5 m) hide less than a
third of its length: winter pictures see through bare plane trees but paint
their branches on the wall. The relief of a sharp wall (balcony returns) goes
with it; its set-back storeys keep the photomesh near the camera too, since
the game hides its own upper floors there. On the other walls the game keeps
its own floors near the camera and their photomesh is shown from afar only.

**Fronts** (`fronts.py`). The photomesh blocks are orthographic heightfields
simplified to a few thousand triangles: from the pavement their fronts fold
round the windows (zigzags) and, where the aircraft saw nothing, they are torn
(holes onto the sky, shreds of storeys). So every plan wall of a block is
rebuilt as a sheet on the game's wall line, from the top of the ground floor
to its eaves (the highest wall face of each 25 cm column, no higher than the
gutter the Métropole's roof survey gives the building behind it), keeping
only the photomesh's broad relief (half-metre cells, -0.4 to +0.6 m). Its
texels are painted where the photomesh says the stone is (window recesses and
all, so that the pictures agree) but shown on the flat sheet, a straight
picture of the front; where no picture sees it, the photomesh's own
orthographic picture, unfolded. A front the pictures cover for 55 % at least
(trees aside) is sharp: the photomesh triangles under its eaves leave the
sharp model, the sheet takes their place (`-fronts`), and the night window
quads are moved onto it.

**Missed walls** (`poorwalls.py`). The street walls the photomesh bake left
to the game (its flown pictures did not see them well: narrow streets,
trees, glass) are footprint edges of the real buildings (`batiments.json`)
that no other building touches and that face out of the block. Each becomes
a flat front on the game's wall line, from the top of the ground floor to the
eaves, painted by the same texture pass; what the pictures do not see is
filled from around. One covered for two thirds at least goes into the
block's models (`facades`) and the plan (`painted`): the game then draws it
instead of its own wall.

**Models** (`build_glb.py`). `ilot-NNN.glb`: the block as before, its
atlas with the street pictures shrunk into it (seen from afar). `ilot-NNN-pres.glb`:
the same mesh, the fronts of its sharp walls on a sharp atlas (at most 8192
px wide), the others apart (`-loin` material), which the game shows within
some 110 m of the camera (`PRES_R` in web/src/world/sliceBlocks.js) instead
of its own procedural floors. The
game's ground floor (shops, doors, numbers) stays below the cut.

**Pedestrian streets** (`walk/`, see its README). The Métropole's cars do not drive down them, but
360° pictures taken on foot are on Panoramax (Licence Ouverte sets only). Their GPS is off by some ten
metres, so they are registered with one another by structure from motion (COLMAP), one model per
sequence segment, each anchored on the photomesh's walls and on the ground model; their poses then go
through the same texture pass, with three changes for blocks seen on foot only: up to 64 pictures
chosen for coverage (`spread`), the fronts painted where the pictures' own points say the stone
stands (`walkdepth.py`) rather than at the photomesh's depth, and each picture brought to the others'
light by a gain map (`relight`: pictures of different days and hours, sun and shade). `aligncheck.py`
then compares each painted front with the photomesh's own picture of it and leaves to the game the
ones shifted along the wall (a sequence placed a bay off paints a sharp, wrong front). presquile-5
adds 10 such blocks to presquile-4 (`PHOTOS_SOURCE=presquile-4 sh publish.sh`, `MARK_KEEP=1 python3
mark.py`, which keeps the marks of the blocks not redone).

**Vieux Lyon** (blocks `vieux-NNN`, tools/landmarks): its quais and the streets cars use (quai
Romain Rolland, quai Fulchiron, quai Pierre Scize, avenue Adolphe Max, rue de la Bombarde) are in
the same Grand Lyon campaigns. The same passes run on its blocks alone (`register.py vieux-000 …`,
then `texture.py`, `walls.py`, `build_glb.py` per block; the Presqu'île blocks within 70 m must be
unpacked too, for the registration's z-buffer). Its pedestrian lanes (rue Saint-Jean, rue du Bœuf)
are seen by no car: `lyon-8` paints 14 of their blocks from the pictures taken there on foot (`walk/`,
its README), the other lane fronts stay the photomesh's from afar and the game's up close. `lyon-7` is `presquile-6`, the Vieux Lyon
blocks' photomesh models (tools/landmarks `pack.mjs`) and, over them, their street-picture models
(`$FACADES_WORK/packed`); then `PHOTOS_VERSION=lyon-7 MARK_KEEP=1 python3 mark.py`. `lyon-9` repaints
the lane blocks the car pictures had already painted (quai Romain Rolland, quai Fulchiron, avenue Adolphe
Max, the cathedral) with both the car and the walking pictures (`WALK_MIX=1`, walk/README): 8 of 15 came
out better and replace their `lyon-8` model, the other 7 keep it.

**The Croix-Rousse slopes** (blocks `pentes-NNN`, drawn at their real height less the relief's lift,
`web/src/world/relief.js`). The car pictures alone register badly on streets that climb 5 to 15 %:
`lyon-12` kept 150 of their fronts and turned down 205. `lyon-13` registers the car pictures and the
pictures taken on foot up the montées (Grande Côte, Tables Claudiennes, Annonciade...) together, in one
structure-from-motion survey (`walk/`, its README), and paints with both (`WALK_MIX=1`); a block whose
sharp walls come out shorter than in `lyon-12` keeps its `lyon-12` model. These blocks are cut level at
the top of the game's ground floor at their lowest street, while the game's ground floor climbs with
the street: `fronts.py` starts each column of a front on a block over the relief at the top of the
game's ground floor in front of it (`relief.json`, 0.3 m under it), so the front fills the gap the cut
left instead of floating up to 4 m over the game's floor with the sky under it.
`lyon-14` paints the slopes again with `SHARP=1 TEX_TARGET=0.016 TEX_NT=6` (above), from the same
survey mapped again (car and walk pictures together, `CAMERA_MODE=PER_IMAGE`): 57 blocks replaced, the 17
whose sharp walls came out shorter keep their `lyon-13` model; the slopes' sharp walls go from 2,656 m to
3,275 m. A big block takes up to 7.7 GB while painted: one at a time. Further than the near models, the
photomesh of a slope block was still cut level, up to 15 m over the street downhill: the game now keeps its
own walls under that cut at any distance (`web/src/world/sliceBlocks.js`, `NEAR.cut`), except where the
block's sharp model is in.

**The Croix-Rousse plateau** (blocks `plateau-NNN`: boulevard de la Croix-Rousse, place de la Croix-Rousse,
Gros Caillou, and the tops of the slopes). `lyon-16` paints them as the slopes were (`SHARP=1 TEX_TARGET=0.016
TEX_NT=6 WALK_MIX=1`), from one structure-from-motion survey of 4,324 pictures (car and walk together,
`CAMERA_MODE=PER_IMAGE MAXSZ=3200 NFEAT=8192`), mapped in four districts by the game's x (`SUBSET`, overlapping
by some 80 m) with the GPS as priors; `prior_align.py` and `icp.py` need the blocks' points (`ctx/`, built by
`regist.block_points`) first. The boulevard's plane trees spoil the wall-distance measure (a quarter of the
facade points are leaves), so the models were judged on their fronts. The blocks with at least 25 poses within
60 m were painted; every sharp candidate front was then looked over by eye and about a third turned down
(`out/<id>-check.json`). `texture.py` reads each picture (and its trees and z-buffer) in a thread while the one
before paints: same textures, about twice as fast. A block whose atlas is big takes 6-7 GB while painted:
paint those one at a time.

**Roofs of the buildings left to the game** (`tools/landmarks/loinroofs.mjs`). Up close a sharp model
shows the fronts the pictures cover well and leaves the block's other walls to the game's own floors
(`-loin`); its roofs, courtyard backs and the photomesh's torn roof edges stayed in the main part, so
over a building whose walls were all the game's the photographed roof floated a storey above them,
its edges hanging down as torn sheets (wide views of the place de la Croix-Rousse). Now a building is
the game's or the photograph's as a whole: the main part's triangles over a building with no sharp
wall (its roof facets, `sliceRoofs.json`, or within 3 m) go to `<block>-toits-loin`, and its night
windows to `fenetres-loin`, shown from afar only; the game draws that building's roof near the camera
(`roofNear`, web/src/world/sliceBlocks.js). A steep triangle between two buildings (the gable of a
taller one over a lower neighbour) is the taller one's. It runs on a version once assembled; `lyon-18`
is `lyon-17` through it:

```sh
node ../landmarks/loinroofs.mjs --in ../../assets/geo/processed/photos/lyon-17 --out /tmp/loin
cp -al ../../assets/geo/processed/photos/lyon-17 ../../assets/geo/processed/photos/lyon-18
cp --remove-destination /tmp/loin/*.glb ../../assets/geo/processed/photos/lyon-18/
```

**Eaves over the lanes** (`tools/landmarks/eaves.mjs`). Over a lane a few metres wide the aircraft saw
the eaves of both sides nearly touch, and the simplified heightfield keeps shelves and steps that stand
out over the street: from below they hang as dark torn steps against the sky. `eaves.mjs` drops, from
the photomesh primitives of the packed models (not the fronts, painted walls or windows), the level
pieces more than 0.6 m out of every surveyed building (`batiments.json`) and the steep ones more than
0.5 m out that face the building they hang from, where the ground map (`sol.png`) has a street under
them and another building stands within 9 m across it. The fronts of squares keep what stands out of
them (a church's galleries and pinnacles). It runs on a version once assembled:

```sh
node ../landmarks/eaves.mjs --in ../../assets/geo/processed/photos/lyon-9 --out /tmp/trimmed --zone "$PRESQUILE_DATA" --only vieux-
cp /tmp/trimmed/*.glb ../../assets/geo/processed/photos/lyon-9/
```

**Ground floors** (`rdc.py`, `seg.py`, `rdc_glb.py`, `rdc_mark.py`). The sharp fronts stop at the cut
(`groundH`, 4.2 m): under them the game built its own ground floor, stone, made-up shopfronts and signs,
under a photographed building. With `RDC=1`, `texture.py` paints instead, under each sharp street wall
(`back` <= 0.6 m), a sheet from 0.6 m over the cut down to 0.4 m under the pavement, from the same car
pictures (`register.py`), brought to the front's colours through the 0.6 m they share. What stands
between the pictures and the shops is masked per picture (`seg.py`: torchvision's Mask R-CNN, COCO;
`seg/<id>-v2.png`): a vehicle or a bicycle drops the sample, a person only turns it down (mannequins are
"people" in every picture of their window). The texels no picture saw clearly (behind a car parked
for the whole survey) are copied from the same rows a little along the wall when the hole is wide
(plinths, sills and window bottoms run along the street), smoothed from around when it is small.
Two masks are kept off the ground floors that the fronts above use. The leaf mask (green in the picture)
is mostly the street's trees mirrored in the shop windows down there, and the vehicles the network sees
higher than `RDC_VEH_H` (2.4 m) over the pavement are reflections, a bus behind, a van's roof: both punched
grey holes into every shop window, filled from around. So no leaves (`RDC_LEAF=1` puts them back), and a
vehicle seen that high is only turned down, like a passer-by. The car's own roof, mast and the black nadir
stand at the bottom of every Grand Lyon picture, where the walls' feet are seen from close by: `rig.png` in
the scratch folder (`rig.py`: 1024 × 512, 255 on them, from the median and spread of some 80 registered
pictures, each column filled down from the roof's edge) drops those samples. `out/<id>-rdc.json` gives each wall's `cover` (seen over the ground floor) and `cover_low` (its lowest
1.6 m); the walls were then picked by eye on a contact sheet (`out/<id>-rdc-keep.json`: blurred walls,
ghosted ones and the ones a delivery van hid are left to the game). `rdc_glb.py` makes one `<id>-rdc.glb`
per block (a quad per wall, 3 cm in front of the game's wall line, one atlas), `pack.mjs` compresses it,
and `rdc_mark.py` lists the walls in the plan (`rdc`): the game shows the sheet with the block's far model
and drops its own dressing in front of those walls under the top of the ground floor
(web/src/world/photoGround.js); the shops' doors, rooms and people are unchanged. `?sansrdc` shows the
game's ground floors. lyon-32 took it over the whole Presqu'île: every `ilot-*` block registered
(`register_all.py` needs the neighbouring blocks unpacked too, `sud-*` and `vieux-*` at the edges), 109
painted, 294 walls seen on contact sheets and 130 kept (about 1.6 km): the others had a terrace, a kiosk,
an awning or bicycles flattened on the wall, a ghost, or were blurred. `rdc_mark.py` keeps the
plan's walls of the blocks whose model was not rebuilt this time.
lyon-33 added the pedestrian streets from the pictures taken on foot (walk/README "The Presqu'île's
pedestrian streets"): ground floors on 32 blocks, 96 walls kept (about 1 km). A block painted again loses the walls
of its earlier `<id>-rdc.glb` unless `rdc_mark.py` runs with `RDC_MERGE=<list>`: then the earlier walls no
new one covers stay in the plan, and `../landmarks/rdcmerge.mjs` puts their quads from the earlier version's
model into the new one (36 walls on 14 blocks).
lyon-34 did the south: Ainay, Perrache, Carnot (`sud-*`) and the south of the Guillotière
(`guillotiere-*`), from the Grand Lyon car pictures placed by structure from motion in five districts as for
their fronts (walk/README "The south ... (lyon-30)", `reg/<id>.json` again, 2,181 poses, walls at 0.14 to
0.28 m from the photomesh). 145 blocks painted, 536 walls seen on contact sheets, 279 kept (about 3.9 km)
on 92 blocks; turned down: road signs and poles in front of the wall, café terraces, building-site
barriers, parked motorbikes, bins, bus shelters, the "teeth" a row of bollards leaves at the foot, ghosts.
The plan now lists 542 ground floors. The game's stone string course over the shops (glbDetail.js) is
no longer laid along these walls: the sheet runs up over the cut and shows the real moulding, and the
course stood in front of it like a plank.
lyon-35 did the rive gauche (`rivegauche-*`): 1,964 Grand Lyon car pictures within 22 m of the 77 sharp blocks'
walls (`cars.py`; the collections uploaded again on 3 June 2021 dropped), one database mapped in four districts
along the game's z (`walk/README` "Car pictures"); the middle one came out bent (cameras 0.74 m apart in height
over the street) and was mapped again in two halves. Five models, 1,823 pictures placed, walls at 0.12 to 0.21 m
from the photomesh. 44 blocks painted (16 are seen by no placed picture: the east of the rive gauche has no car
picture, and the far south broke into small models that fit badly, as in lyon-27), 155 walls on the contact
sheets, 74 kept (about 1 km) on 29 blocks; turned down besides the usual: Vélo'v stations, scaffolding,
courtyard railings flattened on the wall. The plan lists 616 ground floors. `unpack.mjs` now keeps a block's
photographed primitive when its mesh also holds the missed walls painted flat (`-facades`): it kept the last
one, two triangles, and those blocks could not be painted.
lyon-37 did rue Victor-Hugo and the streets south of Bellecour (walk/README "Rue Victor-Hugo and the south of
the Presqu'île"). Three things it needed: poses on foot are lifted by `LIFT` (0.42 m) so that the upper floors fall
on the photomesh's, and the pavement came up the foot of the walls by as much: `RDC_LIFT=0.42` takes it back, less
and less up to the front above, and follows the street's slope along the wall. `RDC_BACK=0.8` takes the shop fronts
set a little further back. And the gain of each picture is held (2.2 at most, 25 % between channels): the band it is
measured on is often a dark fascia, and shops came out burnt, in false colours; the wall's own is held under the white.

```sh
python3 rig.py                                          # once, after some registrations
RDC=1 SHARP=1 TEX_TARGET=0.016 TEX_NT=6 AGREE=0.25 PICK_SPLIT=0.5 python3 texture.py ilot-051
python3 rdc_glb.py ilot-051 && node ../landmarks/pack.mjs --in "$FACADES_WORK/glb" --out /tmp/rdc
cp -al ../../assets/geo/processed/photos/lyon-31 ../../assets/geo/processed/photos/lyon-32
cp --remove-destination /tmp/rdc/*-rdc.glb ../../assets/geo/processed/photos/lyon-32/   # not through the links
PHOTOS_VERSION=lyon-32 python3 rdc_mark.py
# a block painted again (lyon-33): the earlier walls no new one covers are kept
PHOTOS_VERSION=lyon-33 RDC_MERGE=/tmp/rdc-old.json python3 rdc_mark.py
node ../landmarks/rdcmerge.mjs --old ../../assets/geo/processed/photos/lyon-32 --new /tmp/rdc --walls /tmp/rdc-old.json --out /tmp/rdcm
cp --remove-destination /tmp/rdcm/*.glb ../../assets/geo/processed/photos/lyon-33/
```

## Hosting

The models are in Git LFS, `assets/geo/processed/photos/<version>/`, and not in
the game's build (some hundred MB): the site (nclsmgr.com, `deploy/photos`)
builds an image of its own from the version and commit it names and serves it
at `/praline/photos/`; the development server serves the folder itself
(`fetch.sh` pulls it). `publish.sh` puts a version together (the blocks no
picture sees keep their photomesh model, which Git LFS stores once) and
`mark.py` names it in the game's plan. Bump `PHOTOS_VERSION` for a new bake.

## Sources

- Street pictures: Métropole de Lyon, 360° survey of the roads 2022-2023, via
  Panoramax (api.panoramax.xyz), Licence Ouverte 2.0 (Etalab).
- Photomesh: Métropole de Lyon, 2023 photomesh, Licence Ouverte 2.0.
