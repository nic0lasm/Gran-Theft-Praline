"""The windows of a photographed block that light up at night, put back on the windows of its photographs.

The survey gives a rectangle a window, found from the air: some span two windows or a cornice, some hang on a bare
wall, and at night each shone as a large bright pane across the front. Here the wall round each rectangle is drawn
flat, 10 cm a square, and the rectangle goes to the opening it belongs to: as dark as can be between two lighter
walls, 0.7 to 1.7 m wide. Where the photograph shows none, there is no light.

The light is then cut out of the wall itself (`laid`): a flat pane stood in front of the relief of the survey, and
seen from the pavement it was a board nailed over the window. An awning or a railing stays dark in front of it.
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
PANE = (0.91, 0.94)      # of the width and the height: the frame that the material draws round that stays the photograph's
LAID = 0.05              # m, a square of the picture of the depths
PROUD = 0.22             # m in front of the glass: an awning, a railing
LEFT = 0.4               # of the pane: under it, the awning hides the light
CLOTH = 7.0              # how much darker than the panes an awning drawn flat on the wall is, over them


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


def under_awning(wall, box):
    """How much of the top of a window (x0, y0, x1, y1, metres from the top left corner) an awning or a blind
    hides on the photograph: the darker rows over the lighter panes, up to two thirds of the window."""
    x0, y0, x1, y1 = (box * PX).astype(int)
    part = cv2.cvtColor(wall[y0:y1, x0:x1], cv2.COLOR_BGR2LAB)[:, :, 0].astype(float) * 100 / 255
    rows = part[:, part.shape[1] // 6:-(part.shape[1] // 6)].mean(1)
    high, best, cut = len(rows), CLOTH, 0
    bottom = int(0.85 * high)                          # under it, a railing
    for k in range(int(0.12 * high), int(0.67 * high)):
        near = rows[k:min(k + high // 3, bottom)]      # the panes just under the cloth
        gap = near.mean() - max(np.median(rows[:k]), rows[max(k - high // 8, 0):k].mean())
        if gap > best:
            best, cut = gap, k
    return cut / PX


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
        wall, there = flat_wall(p, uv, normals, picture, c, n, t, half)
        box, score = opening(wall, there, 2 * w, 2 * h)
        if score > SCORE:
            box[1] += under_awning(wall, box)
            if box[3] - box[1] < 0.9:
                continue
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


def clipped(tri, box):
    """What a rectangle (x0, y0, x1, y1) keeps of a triangle (3, x y and more): a polygon, its corners in order."""
    ring = list(tri)
    for axis, limit, side in ((0, box[0], 1), (0, box[2], -1), (1, box[1], 1), (1, box[3], -1)):
        inside = [side * (q[axis] - limit) >= 0 for q in ring]
        cut = []
        for k, q in enumerate(ring):
            last = ring[k - 1]
            if inside[k] != inside[k - 1]:
                cut.append(last + (q - last) * (limit - last[axis]) / (q[axis] - last[axis]))
            if inside[k]:
                cut.append(q)
        ring = cut
        if len(ring) < 3:
            return []
    return ring


def laid(lamps, p):
    """The windows (n, 6, xyz) cut out of the walls (m, 3, xyz): their triangles, the way each window looks, the
    place in the window of every corner (up, along) and the window each triangle belongs to."""
    normals = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-9)
    tris, looks, places, owner = [], [], [], []
    for number, quad in enumerate(lamps):
        c, n, t, w, h = frame(quad)
        if np.dot(quad[1] - quad[0], t) < 0:           # from its first corner to the second, as the material reads it
            t = -t
        w, h = w * PANE[0], h * PANE[1]
        near = np.flatnonzero((p.min(1) < c + w + h).all(1) & (p.max(1) > c - w - h).all(1) & (normals @ n > 0.35))
        flat = np.stack([(p[near] - c) @ t, p[near][:, :, 1] - c[1], (p[near] - c) @ n], 2)
        reached = (flat[:, :, 0].min(1) < w) & (flat[:, :, 0].max(1) > -w) & (flat[:, :, 1].min(1) < h) & \
            (flat[:, :, 1].max(1) > -h) & (np.abs(flat[:, :, 2].mean(1)) < 0.9)
        flat = flat[reached]
        # what is seen from ahead, and how far out
        size = np.maximum(np.ceil(2 * np.array([w, h]) / LAID).astype(int), 1)
        x, y = np.meshgrid((np.arange(size[0]) + 0.5) / size[0] * 2 * w - w, (np.arange(size[1]) + 0.5) / size[1] * 2 * h - h)
        depth, which = np.full(x.shape, -np.inf), np.full(x.shape, -1)
        for k, q in enumerate(flat):
            m = np.column_stack([q[1, :2] - q[0, :2], q[2, :2] - q[0, :2]])
            if abs(np.linalg.det(m)) < 1e-9:
                continue
            a, b = np.tensordot(np.linalg.inv(m), np.stack([x - q[0, 0], y - q[0, 1]]), 1)
            out = np.where((a > -1e-6) & (b > -1e-6) & (a + b < 1 + 1e-6), q[0, 2] + a * (q[1, 2] - q[0, 2]) + b * (q[2, 2] - q[0, 2]), -np.inf)
            which, depth = np.where(out > depth, k, which), np.maximum(out, depth)
        if not (which >= 0).any():
            continue
        glass = np.percentile(depth[which >= 0], 10)
        lit = (which >= 0) & (depth < glass + PROUD)
        if lit.mean() < LEFT:
            continue
        for k in np.unique(which[lit]):
            if flat[k][:, 2].mean() > glass + PROUD:
                continue
            ring = clipped(flat[k], (-w, -h, w, h))
            for i in range(1, len(ring) - 1):
                q = np.array([ring[0], ring[i], ring[i + 1]])
                if np.linalg.norm(np.cross(q[1] - q[0], q[2] - q[0])) < 1e-5:
                    continue
                tris.append(c + q[:, :1] * t + q[:, 1:2] * (0, 1, 0) + q[:, 2:] * n)
                looks.append(n)
                places.append(np.column_stack([q[:, 1] / h * PANE[1], q[:, 0] / w * PANE[0]]) / 2 + 0.5)
                owner.append(number)
    return (np.array(tris, float).reshape(-1, 3, 3), np.array(looks, float).reshape(-1, 3),
            np.array(places, float).reshape(-1, 3, 2), np.array(owner, int))
