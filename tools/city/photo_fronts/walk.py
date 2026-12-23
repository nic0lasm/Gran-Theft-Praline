"""Fronts of the pedestrian streets, from several pictures taken on foot (used by street.py paint).

A walker takes a picture every 2 to 3 m, 3 to 13 m away from the wall: trees, parked vans and people
stand in front of it on each of them, but never at the same place of the wall. The pictures are laid
on each other, then the wall is what most of them show. The result is not a blend: every place is
copied from one picture, the preferred one wherever nothing hides the wall there.
"""

import cv2
import numpy as np


def plane_of(pairs):
    """3 x 3, from the places on the wall to the places where a picture shows them, from the pairs
    [u, y, u seen, y seen]. A pose is only good to a degree or so when no known wall is near."""
    p = np.array(pairs, float)
    return cv2.findHomography(p[:, :2], p[:, 2:], 0)[0]


def usual(pics, percent):
    """What most pictures show. More than 50: rather the light side, against bare trees."""
    return np.percentile(pics, percent, axis=0, method="nearest").astype(np.uint8)


def shifts(pic, ref, px, cell=2.4, reach=0.35):
    """What to add to the place of each pixel of `ref` to find it on `pic`: local shifts on a grid of
    cells (metres), to a fraction of a pixel."""
    grey = lambda p: cv2.GaussianBlur(cv2.cvtColor(p, cv2.COLOR_BGR2GRAY), (0, 0), 1.2).astype(np.float32)
    aim, g = grey(ref), grey(pic)
    h, w = aim.shape
    size = int(min(cell * px, h, w)) // 2 * 2
    step = size // 2
    ys, xs = np.arange(0, h - size + 1, step), np.arange(0, w - size + 1, step)
    window = cv2.createHanningWindow((size, size), cv2.CV_32F)
    shift, trust = np.zeros((len(ys), len(xs), 2), np.float32), np.zeros((len(ys), len(xs)), np.float32)
    for i, y in enumerate(ys):
        for j, x in enumerate(xs):
            at = np.s_[y:y + size, x:x + size]
            (dx, dy), r = cv2.phaseCorrelate(aim[at], g[at], window)
            if max(abs(dx), abs(dy)) < reach * px and r > 0.08:
                shift[i, j], trust[i, j] = (dx, dy), r
    broad = lambda a: cv2.GaussianBlur(a, (0, 0), 1.0).reshape(len(ys), len(xs), -1)
    s = (broad(shift * trust[..., None]) / (broad(trust) + 1e-3)).astype(np.float32)
    rows, cols = np.mgrid[0:h, 0:w].astype(np.float32)
    return cv2.remap(s, (cols - size / 2) / step, (rows - size / 2) / step, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def moved(pic, shift):
    rows, cols = np.mgrid[0:pic.shape[0], 0:pic.shape[1]].astype(np.float32)
    return cv2.remap(pic, cols + shift[..., 0], rows + shift[..., 1], cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def clear(pics, percent, px, work=62.5):
    """The wall behind what hides it. pics: the preferred first. The pictures are compared at `work` px
    per metre, about what they really hold from 12 m away."""
    k = max(1.0, px / work)
    size = (int(round(pics.shape[2] / k)), int(round(pics.shape[1] / k)))
    full = (pics.shape[2], pics.shape[1])
    small = np.stack([cv2.resize(p, size, interpolation=cv2.INTER_AREA) for p in pics])
    first, total = small, np.zeros((len(pics), size[1], size[0], 2), np.float32)
    for _ in range(2):
        ref = usual(small, percent)
        total += np.stack([shifts(p, ref, work) for p in small])
        small = np.stack([moved(p, s) for p, s in zip(first, total)])
    ref = usual(small, percent)
    cost = []
    for j, p in enumerate(small):
        odd = np.abs(p.astype(np.int16) - ref).max(2).astype(np.float32)
        odd = cv2.dilate(np.clip(odd - 10, 0, 60), np.ones((3, 3)))
        cost.append(cv2.GaussianBlur(odd, (0, 0), 0.08 * work) + j)
    pick = np.argmin(cost, 0)
    out = np.zeros(pics[0].shape, np.float32)
    soft = int(0.08 * work) | 1
    for j, p in enumerate(pics):
        part = cv2.resize(cv2.blur((pick == j).astype(np.float32), (soft, soft)), full, interpolation=cv2.INTER_LINEAR)
        out += moved(p, cv2.resize(total[j], full, interpolation=cv2.INTER_LINEAR) * k) * part[..., None]
    return np.clip(out, 0, 255).astype(np.uint8)


def patched(img, pic, box, px):
    """The picture with a piece of another one, [left, top, right, bottom] in pixels, in its own light:
    the light is compared just above the piece, where nothing hides the wall on either."""
    x0, y0, x1, y1 = box
    x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, img.shape[1]), min(y1, img.shape[0])
    top, step = max(0, y0 - int(1.5 * px)), max(1, int(0.5 * px))
    at = np.arange(x0, x1, step)
    bright = lambda p: np.stack([np.percentile(p[top:y0, max(0, x - 3 * step):x + 3 * step].reshape(-1, 3), 70, axis=0) + 1
                                 for x in at])
    gain = bright(img) / bright(pic)
    gain = np.stack([np.interp(np.arange(img.shape[1]), at, g) for g in gain.T], 1)
    piece = pic * gain[None].astype(np.float32)
    edge = max(3, int(0.12 * px) | 1)
    mask = np.zeros(img.shape[:2], np.float32)
    mask[y0:y1, x0:x1] = 1
    mask = cv2.blur(mask, (edge, edge))[..., None]
    return np.clip(img * (1 - mask) + piece * mask, 0, 255).astype(np.uint8)


def even(img, y1, px, stone):
    """Take the light of that day out of the storeys (sun patch, washed-out top): the light stone gets
    the same colour everywhere, `stone` (blue, green, red)."""
    k = max(1, int(px / 8))
    small = cv2.resize(img, None, fx=1 / k, fy=1 / k, interpolation=cv2.INTER_AREA)
    size = int(1.1 * px / k) | 1
    light = cv2.medianBlur(cv2.dilate(cv2.medianBlur(small, 5), np.ones((size // 2, size // 2))), min(size * 2 + 1, 31))
    light = light.astype(np.float32)
    light = np.maximum(light, 0.75 * np.percentile(light, 70, axis=1, keepdims=True))      # a dark door is not a shadow
    light = cv2.GaussianBlur(light, (0, 0), size / 2, borderType=cv2.BORDER_REPLICATE)
    light = cv2.resize(light, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_LINEAR)
    return np.clip(img * np.clip(np.array(stone, np.float32) / np.maximum(light, 8), 0.4, 2.0), 0, 255).astype(np.uint8)
