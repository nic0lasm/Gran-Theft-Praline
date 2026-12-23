"""Clean the dark shop windows of one atlas of the photo fronts.

A window photographed on a dull day holds more colour noise than picture: up
close it reads as black glass with red, green and blue specks. The colour is
taken from the neighbourhood, the light keeps its edges, and the dark band is
lifted. The mesh and the size of the atlas do not change.

    python calm.py T_PhotoFronts_ilot_133.png out/T_PhotoFronts_ilot_133.png

Pictures stay out of Git.
"""
import argparse
import os

import cv2
import numpy as np

# atlas: ((left, top, right, bottom) in pixels, exponent of the light: 1 keeps it)
BANDS = {
    # the restaurant at the south corner of rue Edouard-Herriot
    "T_PhotoFronts_ilot_133.png": (((8, 3139, 2283, 3503), 1.0),
                                   ((8, 3503, 2283, 3712), 0.78)),
    # the black metal door in the shade of the street off rue de la Republique: 9 of 255 on the picture, a hole in the
    # wall from one metre; its slats, frames and handles are there once it is lifted
    "T_PhotoFronts_coin_archers.png": (((1622, 1624, 1910, 2003), 0.5),),
}


def calm(picture, lift=1.0):
    lab = cv2.cvtColor(picture, cv2.COLOR_BGR2LAB)
    light = lab[:, :, 0].astype(np.float32)
    colour = []
    for channel, cold in ((1, 0.30), (2, 0.25)):
        c = cv2.medianBlur(lab[:, :, channel], 9).astype(np.float32)
        c = cv2.GaussianBlur(c, (0, 0), 2.0) - 128
        # green and blue there are noise, red and warm are the joinery
        colour.append(128 + c * np.where(c > 0, 1.0, cold))
    soft = cv2.bilateralFilter(light, 9, 18, 4)
    sharp = soft + 0.7 * (soft - cv2.GaussianBlur(soft, (0, 0), 2.2))
    light = 255 * np.clip(sharp / 255, 0, 1) ** lift
    lab = np.clip(np.dstack([light] + colour), 0, 255).astype(np.uint8)
    return cv2.cvtColor(lab, cv2.COLOR_LAB2BGR)


def clean(atlas, bands):
    out = atlas.copy()
    for (left, top, right, bottom), lift in bands:
        out[top:bottom, left:right] = calm(atlas[top:bottom, left:right], lift)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("source")
    parser.add_argument("target")
    args = parser.parse_args()
    bands = BANDS[os.path.basename(args.source)]
    atlas = cv2.imread(args.source)
    os.makedirs(os.path.dirname(os.path.abspath(args.target)), exist_ok=True)
    cv2.imwrite(args.target, clean(atlas, bands))
    print("%d bands cleaned" % len(bands))


if __name__ == "__main__":
    main()
