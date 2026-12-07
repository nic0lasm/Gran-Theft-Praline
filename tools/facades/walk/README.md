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
