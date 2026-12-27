"""The windows of a photographed block that light up at night, put back on the windows of its photographs.

The survey gives a rectangle a window, found from the air: some span two windows or a cornice, some hang on a bare
wall, and at night each shone as a large bright pane across the front. Here the wall round each rectangle is drawn
flat, 10 cm a square, and the rectangle goes to the opening it belongs to: as dark as can be between two lighter
walls, 0.7 to 1.7 m wide. Where the photograph shows none, there is no light.
"""

import cv2
import numpy as np

PX = 32                  # px for a metre of wall, drawn flat
CELL = 0.1               # m
ROUND = 1.2              # m of wall drawn round a rectangle
REACH = 0.8              # m, how far the middle of a window may go
WIDE, HIGH = (7, 17), (11, 30)      # cells
SHARE = 0.45             # of the smaller of the two rectangles: what they must have in common
PLAIN = 10.0             # how much the light changes inside: bars, curtains, reflections
WARM = 1.5               # glass is bluer than the plaster round it: as much as darker, times this
SCORE = 80.0             # under it, a pipe, a cornice or a stain


def frame(quad):
    """The middle of a window, the unit vectors out of the wall and along it, its half width and half height."""
    n = np.cross(quad[1] - quad[0], quad[2] - quad[0])
    n = n / max(np.linalg.norm(n), 1e-9)
    t = np.array([-n[2], 0.0, n[0]])
    if np.linalg.norm(t) < 0.5:              # a window in a roof: left alone by flat_wall
        return None
    t /= np.linalg.norm(t)
    c = (quad.min(0) + quad.max(0)) / 2
    return c, n, t, np.ptp((quad - c) @ t) / 2, np.ptp(quad[:, 1]) / 2


def flat_wall(p, uv, normals, picture, c, n, t, half):
    """The photographed wall round a window, seen from straight ahead, and where there is one."""
    reach = half.sum()
    near = np.flatnonzero((p.min(1) < c + reach).all(1) & (p.max(1) > c - reach).all(1))
    out = (p[near].mean(1) - c) @ n
    good = (np.abs(out) < 0.7) & (normals[near] @ n > 0.6)
    near = near[good][np.argsort(out[good])]
    size = (2 * half * PX).astype(int)
    wall, there = np.zeros((size[1], size[0], 3), np.uint8), np.zeros((size[1], size[0]), np.uint8)
    for k in near:
        at = np.column_stack([(p[k] - c) @ t + half[0], half[1] - (p[k][:, 1] - c[1])]).astype(np.float32) * PX
        low = np.maximum(np.floor(at.min(0)).astype(int) - 1, 0)
        high = np.minimum(np.ceil(at.max(0)).astype(int) + 2, size)
        if (high <= low).any():
            continue
        m = cv2.getAffineTransform(uv[k].astype(np.float32), at - low.astype(np.float32))
        box = tuple(int(v) for v in high - low)
        mask = np.zeros(box[::-1], np.uint8)
        cv2.fillConvexPoly(mask, np.round((at - low) * 16).astype(np.int32), 1, shift=4)
        part = (slice(low[1], high[1]), slice(low[0], high[0]))
        wall[part][mask > 0] = cv2.warpAffine(picture, m, box)[mask > 0]
        there[part][mask > 0] = 1
    return wall, there


def opening(wall, there, width, height):
    """The window a rectangle in the middle of a flat wall stands for: (x0, y0, x1, y1) in metres from the
    top left corner, and how sure it is. A patch as plain as slate between two dormers is no window."""
    size = tuple(int(v / (PX * CELL)) for v in wall.shape[1::-1])
    there = there.astype(np.float32)
    lab = cv2.cvtColor(wall, cv2.COLOR_BGR2LAB).astype(np.float32)
    light = (lab[:, :, 0] + WARM * (lab[:, :, 2] - 128)) * there
    share = cv2.resize(there, size, interpolation=cv2.INTER_AREA)
    a = np.where(share > 0.5, cv2.resize(light, size, interpolation=cv2.INTER_AREA) / np.maximum(share, 0.5), np.nan)
    w, h = size
    middle = np.array(wall.shape[1::-1]) / PX / CELL / 2
    (l, t), (r, b) = middle - np.array([width, height]) / CELL / 2, middle + np.array([width, height]) / CELL / 2
    best, found = -1.0, None
    for x0 in range(3, w - 3):
        for x1 in range(x0 + WIDE[0], min(x0 + WIDE[1], w - 3)):
            wide = x1 - x0
            if abs((x0 + x1) / 2 - middle[0]) * CELL > max(REACH, (width - wide * CELL) / 2 + 0.1) or \
                    min(x1, r) - max(x0, l) < SHARE * min(wide, r - l):
                continue
            left, right = a[:, x0 - 2:x0].mean(1), a[:, x1:x1 + 2].mean(1)
            edge = np.minimum(left - a[:, x0:x0 + 2].mean(1), right - a[:, x1 - 2:x1].mean(1))
            dark = (edge + np.minimum(left, right) - a[:, x0:x1].mean(1)) / 2        # row by row
            dark = np.where(np.isfinite(dark), np.clip(dark, -25, 25) - 7, -60)
            total = np.concatenate([[0], dark.cumsum()])
            row = a[:, x0 + 1:x1 - 1].mean(1)
            for high in range(max(HIGH[0], int(1.05 * wide)), min(HIGH[1], 3 * wide, h - 4) + 1):
                y0 = np.arange(2, h - 1 - high)
                y1 = y0 + high
                score = 2 * (total[y1] - total[y0]) / np.sqrt(high) + 0.3 * np.clip(row[y0 - 1] - row[y0 + 1], -25, 25) \
                    + 0.3 * np.clip(row[y1] - row[y1 - 2], -25, 25)
                score[~(np.minimum(y1, b) - np.maximum(y0, t) > SHARE * min(high, b - t))] = -1
                k = int(np.nan_to_num(score, nan=-1).argmax())
                if score[k] > best:
                    best, found = float(score[k]), np.array([x0, y0[k], x1, y1[k]]) * CELL
    if found is not None:
        x0, y0, x1, y1 = np.round(found / CELL).astype(int)
        if np.nanstd(a[y0 + 2:y1 - 2, x0 + 2:x1 - 2]) < PLAIN:
            return found, -1.0
    return found, best


def fitted(lamps, p, uv, picture):
    """The windows (n, 6, xyz) on the openings of the photograph, without those that have none, nor two on one.
    `uv` is 0..1 in `picture`."""
    uv = uv * picture.shape[1::-1]
    normals = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)
    found = []
    for quad in lamps:
        at = frame(quad)
        if at is None or min(at[3:]) < 0.05:
            continue
        c, n, t, w, h = at
        half = np.array([w, h]) + ROUND
        box, score = opening(*flat_wall(p, uv, normals, picture, c, n, t, half), 2 * w, 2 * h)
        if score > SCORE:
            x0, y0, x1, y1 = box - np.tile(half, 2)
            # as the survey's: its first corner, along, up
            turn = t if np.dot(np.cross(t, (0, 1, 0)), n) > 0 else -t
            x = (x0, x1) if turn is t else (-x1, -x0)
            corners = [c + turn * x[i] + np.array([0.0, -(y1, y0)[j], 0.0]) for i, j in ((0, 0), (1, 0), (1, 1), (0, 1))]
            found.append((score, np.array(corners)[[0, 1, 2, 0, 2, 3]]))
    kept = []
    for score, q in sorted(found, key=lambda f: -f[0]):
        c = q.mean(0)
        if all(np.abs(c - k.mean(0)).max() > 0.6 for k in kept):
            kept.append(q)
    return np.array(kept, float).reshape(-1, 6, 3)
