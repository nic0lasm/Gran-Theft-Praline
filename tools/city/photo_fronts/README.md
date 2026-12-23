# Photographed street fronts for the Unreal city

Away from rue de la République the buildings of `L_City_RueDeLaRepublique` are plain volumes whose
facade is drawn by `M_City_Backdrop`: repeated windows and coloured shop bands without a name. This
tool hangs the real, photographed fronts of a block about 20 cm in front of those walls, with
openings, string courses and cornices in relief. Nothing is removed from the map.

## Steps

1. `unpack.mjs <pictures> <block>-pres.glb <block>-rdc.glb` decodes the photographed block
   (`assets/geo/processed/photos/lyon-37/`, Git LFS, branch `feat/ville-fidele-7`).
2. `blocks/<block>.json` describes the fronts, in metres (`u` along the wall from its left end seen
   from the street, `y` altitude on the raw picture):
   - `windows`, `shop`: glazed openings; `blind`: carriage doors and walled-up windows;
   - `bands`: `[bottom, top, depth]` of the mouldings, cornice first;
   - `copy`, `erase`: repairs of the picture (road signs, cables, missing pieces);
   - `cornice`, `tone_of`: cornice taken from the sharpest front, colour taken from another picture
     of the same building;
   - `gap`: what `gap.py` measures between the photographed wall and the wall of the map.
3. `gap.py <block> --src <pictures> --city <gen folder>` prints those gaps.
4. `build.py <block> --src <pictures> --out <folder>` writes `<block>.glb`,
   `T_PhotoFronts_<block>.png` and `<block>.manifest.json`. Python needs numpy and opencv-python and,
   for `gap.py`, trimesh.
5. Put the three files in `assets/geo/processed/<zone>/gen/<focus>/photo_fronts/` and run
   `tools/city/unreal/place_photo_fronts.py` in the editor. `GTP_PHOTO_FRONTS=0` takes the panels out.

Tests: `python3 tools/city/tests/test_photo_fronts.py`.

## Sources and licences

The pictures stay out of Git, like the other generated city data; only these scripts and the
measurements are committed. Credits to keep with any build that shows them: Métropole de Lyon and
IGN (Licence Ouverte), ecartip, and nuxper_np, olimago, benoitdd (Panoramax, CC BY-SA 4.0).
The shop signs are part of the photographs of the street.
