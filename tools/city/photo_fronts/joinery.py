"""Draw again the glass of a restaurant that its picture shows only through a hedge.

Under the awnings of the corner of place Bellecour and rue Edouard-Herriot the picture has a hedge, bare
twigs with small lamps and the reflections of a grey day in front of the panes. Laid flat on the wall, one
metre from the player, it reads as stains. This draws, at the same place of the atlas, what stands there: red
wooden frames, panes with a warm dining room behind, a panelled base, and the glazed door under the canopy.
Everything above the edge of the awnings stays the photograph.

    python joinery.py T_PhotoFronts_ilot_133.png out/T_PhotoFronts_ilot_133.png

After calm.py. The mesh and the size of the atlas do not change. Pictures stay out of Git.
"""
import argparse
import os

import cv2
import numpy as np

FINE = 4                                    # drawn that much larger, then reduced
# atlas: the frame of the drawing in pixels, the line of the sill, and what stands from left to right
FRONTS = {
    "T_PhotoFronts_ilot_133.png": dict(left=0, right=2284, top=3505, sill=3642, foot=3712, parts=(
        ("panes", 0, 1112, 7), ("door", 1112, 1604, 4), ("panes", 1604, 2284, 4))),
}
RED, SHADE, SHINE = (44, 30, 128), (26, 17, 78), (72, 58, 168)          # blue, green, red


def soft(size, sigma, rng):
    """A smooth random field between 0 and 1."""
    small = rng.random((size[0] // 16 + 2, size[1] // 16 + 2)).astype(np.float32)
    field = cv2.GaussianBlur(cv2.resize(small, (size[1], size[0]), interpolation=cv2.INTER_CUBIC), (0, 0), sigma)
    return (field - field.min()) / max(1e-6, float(np.ptp(field)))


def room(w, h, rng):
    """A dining room at dusk seen through the glass, out of focus."""
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
    out = np.array((30, 42, 62), np.float32) * (1 - y) + np.array((22, 28, 40), np.float32) * y
    out = np.repeat(out, w, 1) * (0.75 + 0.5 * soft((h, w), 30, rng)[:, :, None])
    spots, x = [], int(rng.integers(15, 60))
    while x * FINE < w:
        spots.append((x * FINE, rng.random(3)))
        x += int(rng.integers(62, 150))
    for x, luck in spots:                                               # tables, their cloth, two chairs
        top, half = int(h * (0.70 + 0.12 * luck[0])), int((15 + 11 * luck[1]) * FINE)
        for side in (-1, 1):
            a = x + side * (half + 8 * FINE)
            cv2.rectangle(out, (a - 7 * FINE, top - 18 * FINE), (a + 7 * FINE, h), (18, 24, 44), -1)
        cv2.rectangle(out, (x - half, top), (x + half, top + int((9 + 9 * luck[2]) * FINE)), (84, 102, 118), -1)
        cv2.rectangle(out, (x - half, top), (x + half, top + 2 * FINE), (128, 148, 164), -1)
    out = cv2.GaussianBlur(out, (0, 0), 2.6 * FINE)
    glow = np.zeros_like(out)
    for x, luck in spots:                                               # hanging lamps, some nearer than others
        at, size = (x + int(20 * FINE * (luck[2] - 0.5)), int(h * (0.16 + 0.26 * luck[1]))), 2.5 + 2.5 * luck[0]
        cv2.circle(glow, at, int(2.6 * size * FINE), (15, 38, 66), -1)
        cv2.circle(glow, at, int(size * FINE), (84, 156, 220), -1)
    return out + cv2.GaussianBlur(glow, (0, 0), 6 * FINE) + 0.7 * cv2.GaussianBlur(glow, (0, 0), 1.4 * FINE)


def bar(picture, x0, y0, x1, y1):
    """A piece of moulded wood, light on its upper left edges."""
    x0, y0, x1, y1 = (int(round(v)) for v in (x0, y0, x1, y1))
    e = max(1, FINE)
    picture[y0:y1, x0:x1] = RED
    picture[y0:y1, x0:x0 + e] = SHINE
    picture[y0:y0 + e, x0:x1] = SHINE
    picture[y0:y1, x1 - e:x1] = SHADE
    picture[y1 - e:y1, x0:x1] = SHADE


def panel(picture, x0, y0, x1, y1):
    """A sunk panel in the base."""
    x0, y0, x1, y1 = (int(round(v)) for v in (x0, y0, x1, y1))
    e = 2 * FINE
    cv2.rectangle(picture, (x0, y0), (x1, y1), SHADE, e)
    cv2.line(picture, (x0, y1), (x1, y1), SHINE, e)
    picture[y0 + e:y1 - e, x0 + e:x1 - e] = tuple(0.86 * c for c in RED)


def draw(front, seed=7):
    """The drawing of one front, blue green red."""
    rng = np.random.default_rng(seed)
    w, h = (front["right"] - front["left"]) * FINE, (front["foot"] - front["top"]) * FINE
    sill = (front["sill"] - front["top"]) * FINE
    out = np.zeros((h, w, 3), np.float32)
    out[:sill] = room(w, sill, rng)
    out[sill:] = RED
    for kind, left, right, count in front["parts"]:
        a, b = (left - front["left"]) * FINE, (right - front["left"]) * FINE
        if kind == "door":
            out[:, a:b] = room(b - a, int(h * 1.35), rng)[:h]
        wide, post = (b - a) / count, 5 * FINE
        for k in range(count):
            x0, x1 = a + k * wide, a + (k + 1) * wide
            if kind == "door":
                bar(out, x0 + post, h - 26 * FINE, x1 - post, h)
            else:
                bar(out, x0, sill - 5 * FINE, x1, sill + 3 * FINE)
                panel(out, x0 + 14 * FINE, sill + 14 * FINE, x1 - 14 * FINE, h - 12 * FINE)
            for x in (x0, x1 - post):
                bar(out, x, 0, x + post, h if kind == "door" else sill)
        bar(out, a, 0, b, 5 * FINE)
    if any(p[0] == "door" for p in front["parts"]):                     # brass pulls on the two middle leaves
        _, left, right, count = next(p for p in front["parts"] if p[0] == "door")
        middle = ((left + right) / 2 - front["left"]) * FINE
        for side in (-1, 1):
            x = int(middle + side * 12 * FINE)
            cv2.rectangle(out, (x - FINE, int(0.42 * h)), (x + FINE, int(0.62 * h)), (96, 150, 178), -1)
    grain = soft((h, w), 6, rng)[:, :, None] * 0.10 + 0.95
    small = cv2.resize(out * grain, (w // FINE, h // FINE), interpolation=cv2.INTER_AREA)
    return np.clip(small + rng.normal(0, 1.2, small.shape[:2])[:, :, None], 0, 255).astype(np.uint8)


def redraw(atlas, front):
    out = atlas.copy()
    out[front["top"]:front["foot"], front["left"]:front["right"]] = draw(front)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("source")
    parser.add_argument("target")
    args = parser.parse_args()
    front = FRONTS[os.path.basename(args.source)]
    atlas = cv2.imread(args.source)
    os.makedirs(os.path.dirname(os.path.abspath(args.target)), exist_ok=True)
    cv2.imwrite(args.target, redraw(atlas, front))
    print("glass drawn again on %d pixels" % ((front["right"] - front["left"]) * (front["foot"] - front["top"])))


if __name__ == "__main__":
    main()
