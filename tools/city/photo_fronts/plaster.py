"""Give two fronts of one house the same plaster in the atlas of the photo fronts.

A house on a corner is photographed twice: rue Edouard-Herriot from a car on a
dull day, rue des Archers on foot in the evening sun. Side by side on the
corner, one is beige and the other orange. Here the warm pixels of a front
take the tone of the wall next to it; windows, shutters and signs keep theirs.
A shop pillar can also be widened over the strip of street that the picture
shows beyond the corner. The mesh and the size of the atlas do not change.

    python plaster.py T_PhotoFronts_rue_archers.png out/T_PhotoFronts_rue_archers.png

Pictures stay out of Git.
"""
import argparse
import os

import cv2
import numpy as np

# the wall of the same house on rue Edouard-Herriot, OpenCV Lab, a little of the evening left in it
HERRIOT = (180, 131, 137)
# atlas: ((left, top, right, bottom) in pixels, tone of the plaster)
WALLS = {
    "T_PhotoFronts_rue_archers.png": (((2534, 100, 3740, 845), HERRIOT),        # the storeys, Seiko to Zaga
                                      ((0, 1436, 1861, 1526), HERRIOT),         # the strip over the shops
                                      ((2414, 1436, 2950, 1482), HERRIOT)),
}
# atlas: ((left, top, right, bottom), first column that shows the pillar): stretched back to `left`
PILLARS = {
    "T_PhotoFronts_rue_archers.png": (((0, 1536, 96, 1992), 42),),
}
WARM = (4, 14)          # b above grey: a pixel is plaster from the second on, not at all under the first


def plaster(picture, tone):
    lab = cv2.cvtColor(picture, cv2.COLOR_BGR2LAB).astype(np.float32)
    share = np.clip((lab[:, :, 2] - 128 - WARM[0]) / (WARM[1] - WARM[0]), 0, 1)
    light = lab[:, :, 0]
    wall = (share > 0.9) & (light > np.percentile(light, 45)) & (light < np.percentile(light, 85))
    if not wall.any():
        return picture
    now = np.median(lab[wall], 0)
    soft = cv2.GaussianBlur(share, (0, 0), 1.5)
    lab[:, :, 0] = light * (1 + soft * (tone[0] / now[0] - 1))
    for k in (1, 2):
        # shades of the plaster shrink with it: an orange stain does not become a blue one
        lab[:, :, k] += soft * ((lab[:, :, k] - 128) * ((tone[k] - 128) / (now[k] - 128) - 1))
    return cv2.cvtColor(np.clip(lab, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)


def widen(picture, first):
    """The columns from `first` on, stretched over the whole piece."""
    return cv2.resize(picture[:, first:], picture.shape[1::-1], interpolation=cv2.INTER_CUBIC)


def match(atlas, walls, pillars=()):
    out = atlas.copy()
    for (left, top, right, bottom), tone in walls:
        out[top:bottom, left:right] = plaster(atlas[top:bottom, left:right], tone)
    for (left, top, right, bottom), first in pillars:
        out[top:bottom, left:right] = widen(atlas[top:bottom, left:right], first)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("source")
    parser.add_argument("target")
    args = parser.parse_args()
    name = os.path.basename(args.source)
    atlas = cv2.imread(args.source)
    os.makedirs(os.path.dirname(os.path.abspath(args.target)), exist_ok=True)
    cv2.imwrite(args.target, match(atlas, WALLS[name], PILLARS.get(name, ())))
    print("%d walls, %d pillars" % (len(WALLS[name]), len(PILLARS.get(name, ()))))


if __name__ == "__main__":
    main()
