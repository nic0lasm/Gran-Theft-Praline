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
