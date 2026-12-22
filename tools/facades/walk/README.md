# Pictures on foot: structure from motion

The pedestrian streets of the Presqu'île have no car picture; 360° pictures taken on foot (GoPro Max
on a trike, Panoramax, Licence Ouverte) see them, but their GPS is off by some ten metres and their
heading follows no convention. They are registered with one another by structure from motion
(COLMAP, `pip install pycolmap`: its equirectangular camera works on the panoramas directly), then the
models are anchored on the photomesh and the ground model. Scratch in `$FACADES_WORK/sfm/<name>`.

```sh
python3 ../register_walk.py               # (its search) or any list of walk pictures -> walk.json, img/
python3 prep.py all all                   # images (symlinks), masks (the trike, lower third)
python3 sfm.py all feat && python3 sfm.py all priors && python3 sfm.py all match
python3 segments.py all                   # one model per sequence segment (repeated fronts merge wrongly)
python3 sfm.py all map                    # global mapper -> sparse/<i>
for i in $(ls $FACADES_WORK/sfm/all/sparse); do python3 align.py all $i; IDX=$i python3 icp.py all; done
python3 trust.py all                      # models well fitted on the walls, the ground and their GPS
for i in $(cat $FACADES_WORK/sfm/all/trusted.txt); do IDX=$i python3 export.py all; done
```

- `align.py`: gravity from the panoramas, a coarse search (scales from the GPS and the rig height,
  headings, shifts) of the points above the ground floor on a distance map of the footprints and the
  photomesh's walls, then least squares.
- `icp.py`: 7 degrees of freedom, point to plane on the photomesh's wall texels plus the camera heights
  above the ground model (the rig rides at a steady height): the panoramas' own vertical is ~2° off.
- `export.py`: smooth local corrections round anchors every 10 m, poses written as `reg/<id>.json`
  v 5, and the points (`walkpts/`) that tell `texture.py` where the stone stands (`walkdepth.py`).
  The painted fronts came out 0.4 m low against the photomesh's own picture: the poses carry +0.4 m.
- Then `texture.py`, `aligncheck.py` (fronts shifted along the wall against the photomesh are left to
  the game), `walls.py`, `build_glb.py` as for the car pictures.

## Mapped on their GPS (presquile-6)

Where the Licence Ouverte pictures are few (the Grand Hôtel-Dieu's quai, Ainay), the CC BY-SA 4.0 sets
of Panoramax contributors (olimago, nuxper_np) are taken too: their GPS holds within 1-3 m. Mapped all
together with no prior, the models bent (cameras from -3 to +12 m above the street) or merged streets
that look alike; the global mapper with the panoramas' gravity did no better. What works: the
incremental mapper with the positions as priors, each rig by its own accuracy (sigma 9 m for the
ecartip trike, 2-3 m for the others) and some 2 m above the ground model:

```sh
SIGMA_ecartip=9 SIGMA_nuxper=2 SIGMA_ign=3 SIGMA_olimago=3 python3 sfm.py ainay priors
MAPPER=inc PRIORS=1 python3 sfm.py ainay map    # one model of 523 pictures, ~18 min
python3 prior_align.py ainay 0                  # the model is already in metres, east-north-up
IDX=0 python3 icp.py ainay                      # turned about the vertical only (LEVEL)
LOCAL=0 LIFT=0 IDX=0 python3 export.py ainay    # no local correction, no lift: the photomesh hardly sees these walls
PAINT_LICENCES=etalab-2.0,CC-BY-SA-4.0 python3 ../texture.py ilot-171
```

(`src` of each picture in walk.json names its rig for the `SIGMA_<src>` of `sfm.py`.) The GoPro
panoramas' own vertical is up to 20° off: nothing should trust it. Each block was painted twice
(the CC BY-SA rig alone, and all) and the better kept; the painted fronts and missed walls were then
looked over and the bad ones (doubled windows, the street painted on a wall seen at a slant) turned down
in `out/<id>-check.json` (`reject`, `reject_quads`), as aligncheck.py would: the photomesh's own picture
of these narrow streets is too poor for it to judge. Textures painted from CC BY-SA pictures carry that
licence (THIRD_PARTY_NOTICES).

## Vieux Lyon's lanes (lyon-8)

Rue Saint-Jean, rue du Bœuf, rue Juiverie, rue Saint-Georges and the other lanes are seen by no car;
four walks of benoitdd (2025-07, CC BY-SA 4.0) go down nearly all of them, a picture every 5 to 9 m,
and one of ecartip (2025-05) round Saint-Georges. What it took:

- **Whole sequences.** Keeping only the pictures on pedestrian cells cut the walks into pieces where
  they crossed a street: the chains broke (278 of 474 registered). The whole sequences within the
  quarter: 423 of 446.
- **Sharper features**: `MAXSZ=4096 NFEAT=12000` (some 3.5 s a picture on 4 CPUs, ~10 GB): consecutive
  pictures of a narrow lane share few matches at 3200 px.
- **The ground.** mnt.f32 is interpolated from too few spot heights at the foot of Fourvière: it climbs
  the hill across the lanes (up to 20 m above rue Saint-Jean), so the camera height priors bent the
  models. `blk.ground` now takes Vieux Lyon's street level from its photomesh blocks (each block's
  cut, the plan's `y`, along its walls, inverse distance weighted; `VIEUX_GROUND=0` for the old one).
- **No relaxed registration.** `RELAX=1` (fewer inliers, 2D-2D fallback) registers more pictures but
  some land metres off (cameras 10 to 100 m under the street): not used. `export.py` `HTOL=0.7`
  leaves out the cameras whose height above the street is off by more than 0.7 m. Incremental models
  may share pictures: the last exported wins.

```sh
SIGMA_benoitdd=4 SIGMA_ecartip=9 MAXSZ=4096 NFEAT=12000 python3 sfm.py vl2 feat && python3 sfm.py vl2 match
MAPPER=inc PRIORS=1 python3 sfm.py vl2 map                # 13 models, ~5 min
for i in ...; do python3 prior_align.py vl2 $i > align$i.log; IDX=$i python3 icp.py vl2; done
LOCAL=0 LIFT=0 HTOL=0.7 IDX=$i python3 export.py vl2      # the models whose cameras stand in the lanes
PAINT_LICENCES=etalab-2.0,CC-BY-SA-4.0 python3 ../texture.py vieux-023
```

The photomesh's own walls of these lanes are poor (wall fits of 0.3 to 0.6 m median): `trust.py` and
`aligncheck.py` cannot judge them. Every sharp front and painted wall was looked at in contact sheets;
about half were turned down (smeared upper storeys, doubled windows, a scaffold, the street painted on a
wall) in `out/<id>-check.json`. 14 lane blocks got a sharp model (62 sharp walls). The lane blocks that
already had one from the car pictures (quais, avenue Adolphe Max) were not redone: their car pictures
would have to be registered again with the walking ones (`WALK_MIX=1` in `texture.py` gives such a
mixed block the walk treatment).

## Mixed blocks (lyon-9)

`lyon-9` does it for the 15 lane blocks the car pictures had painted: the same walks again (442
pictures, 407 registered in 13 models, 9 kept, 242 poses within 0.7 m of the rig's height), the car
pictures registered round the same blocks (`REG_WORKERS=2 python3 ../register.py vieux-011 …`: 28 of
226 above 0.3, the quais' plane trees hide most fronts), then
`WALK_MIX=1 PAINT_LICENCES=etalab-2.0,CC-BY-SA-4.0 python3 ../texture.py vieux-012`. Contact sheets of
every sharp front and painted wall again (about a third turned down); a block whose sharp walls came out
shorter than its `lyon-8` ones keeps its `lyon-8` model (move its `out/` and `glb/` files aside before
`mark.py`, which takes every `out/<id>-walls.json` for redone). Kept: vieux-012, 015, 018, 022, 026,
035, 038 (the cathedral's south side), 039; 011, 051, 052, 053 had no picture left after the filters,
029, 045, 054 came out worse.

## The Croix-Rousse slopes (lyon-13)

The montées of the Croix-Rousse (Grande Côte, Tables Claudiennes, Annonciade, Capucins, Pierre-Blanc,
the passages and stairs between them) are seen by no car, and the car pictures of the streets that climb
registered badly one by one. Here the car pictures and the walks are mapped together: 1,708 pictures
within 22 m of the slopes' walls (the car ones every 7 m, the walks every 2.5 m), from the Panoramax
search by tiles of the slopes' box (a search returns at most 1,000 items). Licence Ouverte walks are
painted; the CC BY-SA ones (luppano, bpeel) only help the others register (`PAINT_LICENCES` left to
etalab).

- **One database, mapped by district.** The pictures are of mixed sizes: `PER_IMAGE` cameras. Features
  and matches (sequential, then spatial on the GPS) for all of them at once; then the incremental
  mapper on three overlapping districts of the same database, `SUBSET=<json list of picture names>`
  (a model over the whole slope drifts and takes hours). Rig sigmas: Grand Lyon cars 2 m, IGN 3 m,
  luppano 4 m, bpeel 5 m, ecartip 9 m.
- **Kept**: the models whose wall fit after `prior_align.py` and `icp.py` is under 0.5 m median
  (five, 0.13 to 0.20 m): 1,472 poses.
- **Height.** `aligncheck.py` found the painted fronts 0.4 to 0.5 m low: `export.py` with `LIFT=0.45
  HTOL=1.0`. Its shift along the wall is no judge here (a soft photomesh at the foot of the walls, bays
  repeating every 2 m): every sharp front was looked at in contact sheets instead, about 60 % turned
  down (arcs where a picture's coverage ends on a wall seen at a grazing angle in a narrow street,
  smears, the street painted on a wall, ghosts).

```sh
CAMERA_MODE=PER_IMAGE SIGMA_grandlyon=2 SIGMA_ign=3 SIGMA_luppano=4 SIGMA_bpeel=5 SIGMA_ecartip=9 MAXSZ=4096 NFEAT=10000 python3 sfm.py pentes feat
python3 sfm.py pentes match                                   # sequential, then NEIGH=20 MAXD=25 spatial
SUBSET=districtA.json MAPPER=inc PRIORS=1 python3 sfm.py pentes map
LIFT=0.45 HTOL=1.0 IDX=$i python3 export.py pentes
WALK_MIX=1 python3 ../texture.py pentes-010
```

43 blocks came out better than with the car pictures alone, and 11 more whose `lyon-12` fronts stood
over the gap of the level cut were painted again the same way (`fronts.py`, ../README): 54 blocks
replaced, the sharp walls of the slopes from 1,484 m to 2,656 m (none left over a gap of more than
0.5 m: `walls.py` leaves to the game the walls painted on the photomesh, without a front of their own,
whose cut stands more than `GAP` over the game's ground floor).

`lyon-14` maps the same pictures again (1,474 poses) and paints each texel from one picture
(`SHARP=1`, ../README): sharp from a few metres, 3,275 m of sharp walls on the slopes.

## The east of the rive gauche (lyon-24)

The blocks along the zone's east edge (rivegauche-025 to 085: the streets east of the Guillotière, the
Préfecture, the 3rd's grid of Haussmann streets) are seen by no Grand Lyon car picture that registers.
1,240 pictures within 22 m of their walls (Panoramax search by tiles: ecartip's walks of 2026, a
gyroroue survey of 2023, IGN, the few Grand Lyon cars of 2023; the CC BY-SA sets only help registration),
mapped as the plateau was (`CAMERA_MODE=PER_IMAGE`, four districts by the game's z, `MAPPER=inc PRIORS=1`).
On this flat ground a model came out tilted by 6 % (cameras up to 6 m above the street): `level.py`
rights each model before `prior_align.py` and `icp.py`. Wall fits of 0.13 to 0.30 m; exported worst
first with `LIFT=0.45 HTOL=1.0`, 1,134 poses. Painted with `SHARP=1 TEX_TARGET=0.016 TEX_NT=6 WALK_MIX=1`,
one block at a time (the big ones take 7 GB and more: rivegauche-064, 93 Mtexels, does not fit in 16 GB and
keeps its photomesh). Every sharp front and painted wall looked at in contact sheets: about 40 % turned down
(trees, lamps and road signs painted on the wall, balconies seen at a slant, ghosts, seams); 15 blocks
replaced, +53 sharp walls (some 720 m).

```sh
python3 level.py rge d20 write           # before prior_align.py and icp.py
```

## Fourvière (lyon-25)

The hill's blocks (`fourviere-NNN`, the streets round the basilica, rue Roger Radisson, montée Saint-Barthélemy,
the Minimes, Saint-Just's edge) had no street picture at all. 983 pictures within 22 m of their walls (Panoramax
search by tiles of the hill's box: the Grand Lyon cars of 2022, ecartip's walks, IGN; benoitdd's CC BY-SA walks only
help registration), mapped together as on the plateau (`CAMERA_MODE=PER_IMAGE MAXSZ=3200 NFEAT=8192`, three
districts by the game's z, `MAPPER=inc PRIORS=1`, `VIEUX_GROUND=0` with the LiDAR ground model as `mnt.f32`).
Two districts must not be mapped at once on the same database (SQLite lock). The middle district came out bent
(cameras 1 to 2 m off the street's height): mapped again in two halves by the game's x, still bent, its poses kept
only within `HTOL=1.0` of the rig's height. Fits of 0.17 to 0.30 m wall median; 559 poses. Painted with
`SHARP=1 TEX_TARGET=0.016 TEX_NT=6 WALK_MIX=1`; every front looked at in contact sheets, about a quarter turned
down (trees, lamp posts and cars painted on the wall, mixed buildings, smears), and the blocks left with no sharp
wall keep their photomesh model (fourviere-059, the biggest, came out smeared). 32 blocks replaced, 126 sharp
walls. The hill's many low garden and retaining walls are fronts too: plain, but they are the real stone.

## Car pictures (lyon-27)

The rive gauche's blocks painted from the Grand Lyon car pictures (lyon-23) stayed soft up close, and a repaint
with one picture per window (lyon-26) changed little: the pictures were registered one by one on the photomesh
from their GPS, and one whole survey (collection 6b8c3b02, January 2020, the one that sees most of the
rive gauche) has its GPS 20 to 27 m off along the street, so most of its pictures registered wrongly or not at
all. They are now registered with one another by structure from motion, as the pictures on foot are, and
anchored on the photomesh the same way.

- `cars.py` gathers the car pictures within 22 m of the target blocks' walls, one every 5 m of each sequence
  (2,000 pictures for the rive gauche, the summer surveys of 2020 and 2021 included: without them some fronts
  were seen by too few pictures, a dozen, to be called sharp),
  flagged `car`: `texture.py` paints them as car pictures (at the photomesh's depth, not on the flat stone of
  the narrow lanes), only their registration changes.
- `sfm.py` with `SIGMA_grandlyon=2` (the GPS as loose priors), `MAXSZ=3200 NFEAT=8192`, sequential and spatial
  matching (`OVERLAP=6 NEIGH=20 MAXD=25`), mapped by districts (`SUBSET`, the game's z, overlapping) with
  `MAPPER=inc PRIORS=1`; the January 2020 survey falls in place among the others. Then `level.py`,
  `prior_align.py`, `icp.py` and `export.py` (`LIFT=0.45 HTOL=1.0`) as above; wall fits of 0.12 to 0.16 m.
  The far north (rivegauche-070 to 091) broke into small models that fit badly: left as they were.
- Painted with `SHARP=1 TEX_TARGET=0.016 TEX_NT=6 WALK_MIX=1 PICK_SPLIT=0.5 OCC_CLEAR=2 AGREE=0.3` (README,
  `AGREE` and `OCC_CLEAR`: pictures of several years agree less, and the tree mask hid whole fronts). Every
  picture now lands on the same stone: the fronts come out sharp to the mouldings. One block at a time when it
  is big (the biggest take 8 GB).
- Every front looked at in contact sheets (`out/<id>-check.json`: smears at the roof line, trees and lamp posts
  on the wall, scaffolding); a block replaces the last version's only where its sharp walls are not shorter
  than before. 34 blocks replaced, their sharp walls from 2.6 to 4.0 km.
- Fourvière's two blocks left without a sharp model (lyon-25): 143 Grand Lyon car pictures of January 2022 round
  them, mapped together (two models, 76 and 34 pictures; only the first fits the walls, 0.17 m). fourviere-059
  got 6 sharp fronts, but seen in the game its loggias are torn open to the sky in the photomesh's shapes:
  left to the game's buildings as before. fourviere-097 is seen by none of the registered pictures.

```sh
python3 cars.py targets.json                 # -> walk.json (fetch_panoramas.py and the pictures first)
python3 prep.py rg all
CAMERA_MODE=PER_IMAGE SIGMA_grandlyon=2 MAXSZ=3200 NFEAT=8192 python3 sfm.py rg feat
OVERLAP=6 NEIGH=20 MAXD=25 python3 sfm.py rg match
SUBSET=$FACADES_WORK/sfm/rg/d1.json OUT=sp_d1 MAPPER=inc PRIORS=1 SIGMA_grandlyon=2 python3 sfm.py rg map
```

## The south of the Presqu'île and of the Guillotière (lyon-30)

The 177 blocks playable since lyon-28 (`sud-*`: Ainay, Perrache, place Carnot; `guillotiere-*`: south of the
Guillotière) had only their photomesh models. Painted from the Grand Lyon car pictures as above.

- `fetch_panoramas.py` over the south (9,768 Grand Lyon pictures once deduplicated: the collections uploaded
  again on 3 June 2021 repeat those of 15 April 2021 picture for picture, keep one), `cars.py` for the 177
  blocks: 2,879 pictures, one every 5 m within 22 m of their walls.
- One database, mapped in five districts along the game's x (Ainay west, Perrache, the quai side, the
  Guillotière west and east), two mappers at once on copies of the database (SQLite locks it otherwise).
  Only each district's main model is kept: the small ones (under ~100 pictures) settle tens of metres off
  however the priors hold them. Wall fits 0.13 to 0.21 m, about 2,200 pictures placed.
- Painted as above, the big blocks alone (two painters with an export or a pack beside them were killed for
  memory). About 410 fronts rejected in the contact sheets: trees, road signs and bus shelters standing on the
  wall, scaffolding, buses, smears, torn modern fronts. sud-030 (Saint-Martin d'Ainay's block) dropped whole.
- 142 blocks get a sharp model (11.8 km of sharp walls); 18 keep their photomesh model (no front left sharp,
  or no picture sees them). The plan has 773 blocks with a sharp model and 3,676 sharp walls.

## The Presqu'île's pedestrian streets (lyon-33)

No car drives rue de la République, rue Victor-Hugo, rue Mercière and the lanes round them: their fronts
were painted at a slant from the cross streets or flat, and their ground floors stayed the game's own.
280 street walls (4 km) of the `ilot-*` blocks had no sharp front; 3,058 pictures within 22 m of them
(one every 3 m on foot, every 6 m by car): ecartip's trike walks of 2025-2026 (Licence Ouverte),
nuxper_np's and olimago's walks (CC BY-SA 4.0, credited), IGN, and the Grand Lyon cars of the cross streets
(`car=True`). One database, `CAMERA_MODE=PER_IMAGE`, mapped in districts along the game's z with
`MAPPER=inc PRIORS=1`, two mappers at once on copies of the database.

- Rue de la République's long run of alike fronts (between the Cordeliers and Bellecour) did not hold: its
  models drift along the street (ICP stuck at the 0.30 m cut with a 4-5 m shift), with tighter priors too.
  The district south of Bellecour's first model as well. The others fit at 0.19-0.24 m (wall median).
- Painted as above, plus `SPREAD_MOST=48` (`texture.py`: at most that many pictures per block on foot;
  each costs the same time to read and project, and the big blocks ran out of memory with 64). One fronts
  painter and one ground-floor painter at once (16 GB).
- Ground floors as in `../README.md` "Ground floors", with the walk rigs masked too: `rig.py SRC=<rig>`
  makes `rig-<rig>.png` from the rig's own pictures (the trike's front disc, the pole, the walker), with
  `FLOOR=<v>` taking every row under v (0.655 for the trike, 0.74 for nuxper_np's, 0.66 olimago, 0.68 IGN).
  `RDC_WALLS=out` paints the ground floors under this bake's own sharp walls (`out/<id>-walls.json`, before
  `mark.py` writes them in the plan); without it, under the plan's, for the blocks whose new fronts were
  not kept.
- A block's new model is kept when it does not lose sharp length (some 0.85 of the old one, unless it gains
  the pedestrian walls); otherwise it keeps its model and only gets its ground floors.
- 39 blocks painted (the others are seen by no registered picture), every front and ground floor looked at
  on contact sheets: 31 new models kept, 8 kept their earlier one (013, 020, 072, 078, 092, 093, 103, 134).
  Sharp walls 3,676 -> 3,800 in the plan. Ground floors: 32 blocks, 96 walls (about 1 km) kept, most of
  rue de la République's shops among them; the terraces of rue Mercière and the Jacobins, the bicycles,
  bollards and chairs flattened on the wall, and the night pictures were turned down. The blocks' holes and
  curtains (`../../landmarks/holes.mjs --curtains`, `--sky 1.0 --minh 1.5`) found again for the new models
  only, the plan's for the others.

```sh
SRC=ecartip FLOOR=0.655 python3 ../rig.py      # rig-ecartip.png, for the trike's pictures
RDC_WALLS=out RDC=1 SPREAD_MOST=40 SHARP=1 TEX_TARGET=0.016 TEX_NT=6 AGREE=0.25 PICK_SPLIT=0.5 WALK_MIX=1 \
  PAINT_LICENCES=etalab-2.0,CC-BY-SA-4.0 python3 ../texture.py ilot-018
```

## The Presqu'île's car streets again (lyon-36)

The `ilot-*` (Presqu'île) and `nord-*` (Terreaux, foot of the slopes) blocks were the first painted from the
car pictures (presquile-3 and -4), one by one on their GPS, before the recipe of "Car pictures" above; their
street walls left to the game up close were still some 12 km in the Presqu'île and 4.5 km in the north, against
8.7 and 1.4 km sharp. Painted again with the structure from motion recipe:

- 120 blocks with at least 60 m of street wall not sharp (`targets.json`); `fetch_panoramas.py` over the
  Presqu'île (65,936 Grand Lyon pictures, 60,788 once the collections uploaded again in June 2021 are dropped),
  `cars.py`: 2,663 pictures within 22 m of their walls, one every 5 m (November 2022 for the most part,
  April 2023, December 2022, a few of 2020).
- One database, five overlapping districts along the game's z from the Terreaux down past Bellecour, two
  mappers at once on copies of the database. The main models and a few second ones that
  fit: 2,288 pictures placed, walls at 0.08 to 0.19 m from the photomesh (`icp.py` wall median).
- Painted as above (`SHARP=1 TEX_TARGET=0.016 TEX_NT=6 WALK_MIX=1 PICK_SPLIT=0.5 OCC_CLEAR=2 AGREE=0.3`), two
  painters, the biggest blocks again alone (up to 8 GB). 101 blocks painted; the others are seen by no placed
  picture (the pedestrian streets, lyon-33). nord-043 ran out of memory alone too: left as it was.
- 260 fronts and painted walls turned down on the contact sheets: trees and lamp posts painted on the wall,
  scaffolding and its advertising sheets, flags, road signs, balconies of the modern buildings smeared,
  storeys doubled where two pictures disagree, the grey wedges no picture filled. A block replaces its last
  model when it keeps at least 0.85 of its sharp length (walls of the plan the new `out/<id>-walls.json` makes sharp): 75 blocks (57 `ilot`,
  18 `nord`), their sharp walls from 3.4 to 5.9 km; 26 kept theirs or came out with no sharp front (033, 042, 047, 066, 107, 111 among them:
  the old model was sharper or the new one lost too many fronts).
- `mark.py` with `MARK_KEEP=1` on a work folder holding only the kept blocks' `out/` files; then
  `../../landmarks/loinroofs.mjs` on the new sharp models and `../../landmarks/holes.mjs --curtains`
  (`--only` now takes a list) for those blocks. The ground floors (`-rdc`) are unchanged. The plan has 4,014
  sharp walls (3,800).

```sh
node ../../landmarks/loinroofs.mjs --in <folder of the new -pres models> --out /tmp/loin
node ../../landmarks/holes.mjs --walls upper-walls.json --models ../../../assets/geo/processed/photos/lyon-36 \
    --only ilot-001,ilot-014,nord-001 --curtains /tmp/curt --stretch 40 --sky 1.0 --minh 1.5 --write 1
```

## Rue Victor-Hugo and the south of the Presqu'île (lyon-37)

Measured from every road section of the plan (rays to the walls): of 145 km of street front, 55 km have a sharp
picture, 67 km only the photomesh (the game's own floors up close). Rue Victor-Hugo, next to the start of the
game, had 40 m sharp out of a kilometre: no car drives there, and lyon-33 had lost its district to a bent model.

- 49 blocks (`sud-*` and `ilot-15x` to `18x`, 5 km of street walls without a picture); 2,526 pictures, the trike
  walks of ecartip (2025 and 2026), nuxper_np's (2025, CC BY-SA) and the Grand Lyon cars of the cross streets.
  SIFT 32 pictures a minute on 4 CPUs; districts under 900 pictures (one of 1,155 never got through its global
  adjustment, one of 510 took 25 minutes).
- Long pedestrian streets walked in one go come out bent over hundreds of metres: `icp.py` stops at 0.28 m and no
  rigid fit holds. `COARSE=1` in `export.py` fits wide pieces first (every 40 m, then every 25 m, walls caught up to
  2 m off), before the anchors every 10 m: the four districts end at 0.13 to 0.17 m from the walls. The fits are
  Gauss-Newton with one look-up of the walls a round: minutes, where the general solver took an hour.
- `SPREAD_MOST=60` for the fronts: with 48 pictures a block, whole streets of the big blocks stayed unpainted.
- `out/<id>-check.json` takes an `accept` list too: fronts left out for the trees before them whose painting is clean.
- Walls under scaffolding when the photomesh was flown (2023) and bare in the pictures: `SCAFFOLD=<front j,...>`
  leaves the scaffolding out of what hides the wall. The other way round (bare in 2023, sheeted in 2025-2026), paint
  the block in a second work folder whose `reg/` holds one rig's pictures only and take that front, when one is clean.
- Every front and ground floor looked at on contact sheets, as before: 41 blocks painted, 35 new models kept (their
  sharp walls from 1.7 to 4.8 km; rue Victor-Hugo from 41 to 723 m out of 765), the others keep their lyon-36 model.
  Ground floors of 16 blocks, 77 walls. The plan has 4,220 sharp walls (4,014) and 688 ground floors (616).
- `mark.py`, `rdc_mark.py`, `rdcmerge.mjs`, then `loinroofs.mjs` and `holes.mjs --curtains` as for lyon-36.

```sh
COARSE=1 LIFT=0.42 python3 export.py ...
SHARP=1 TEX_TARGET=0.016 TEX_NT=4 SPREAD_MOST=60 WALK_MIX=1 PICK_SPLIT=0.5 OCC_CLEAR=2 AGREE=0.3 \
  PAINT_LICENCES=etalab-2.0,CC-BY-SA-4.0 python3 ../texture.py sud-017
RDC_LIFT=0.42 RDC_BACK=0.8 RDC_WALLS=out RDC=1 SPREAD_MOST=40 SHARP=1 TEX_TARGET=0.016 TEX_NT=6 AGREE=0.25 \
  PICK_SPLIT=0.5 WALK_MIX=1 PAINT_LICENCES=etalab-2.0,CC-BY-SA-4.0 python3 ../texture.py sud-017
```
