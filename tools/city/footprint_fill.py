"""Fill a footprint with boxes: what stops a walker inside the outline of a building whose own
walls do not (pure Python, used by unreal/backdrop_collision.py and tested without the engine).

A landmark that stands for a whole building (landmarks.py, kind "building") is a LiDAR hull:
walls from the ground to the roof edge, left out where the roof edge reads at street level, and
wound either way: a wall wound inwards lets a walker in and not out. Gate 101, 157 to 203 s: the player on foot walked through the north wall of
the cinema at the corner of rue de la Republique, stood a metre inside it, could not come out,
and the picture stayed black for 47 s. The hull keeps its look; boxes that are not drawn fill
its outline (`strips`).

The strips alone were not enough: on a slanted front their stair stands up to half a metre behind
the wall that is seen. On 2026-12-23 the player went through the east front of the same cinema
and stopped against the stair, 10 to 14 cm past the wall: it let him in and not out, twice out of
four tries. A slanted box now runs along every edge of the outline (`skin`), flush with what is seen.
"""

import math

STEP_CM = 50.0         # width of a strip
INSET_CM = 10.0        # the boxes stop this far inside the walls
MIN_SIDE_CM = 30.0     # nothing thinner
SAMPLES = 5            # lines read across each strip
SKIN_CM = 20.0         # thickness of the boxes along the edges, inwards
PROUD_CM = 1.0         # they stand this far out of the wall that is seen: touched before it
MIN_EDGE_CM = 2.0      # an edge shorter than this is no gap


def spans(ring, x):
    """[(y0, y1)] where the line of abscissa x lies inside the ring (even-odd)."""
    ys = []
    for i in range(len(ring)):
        (xa, ya), (xb, yb) = ring[i], ring[(i + 1) % len(ring)]
        if (xa <= x) != (xb <= x):
            ys.append(ya + (yb - ya) * (x - xa) / (xb - xa))
    ys.sort()
    return [(ys[i], ys[i + 1]) for i in range(0, len(ys) - 1, 2)]


def common(a, b):
    """The part two lists of spans share."""
    out = []
    for a0, a1 in a:
        for b0, b1 in b:
            lo, hi = max(a0, b0), min(a1, b1)
            if hi > lo:
                out.append((lo, hi))
    return out


def inside(ring, x, y):
    return any(y0 <= y <= y1 for y0, y1 in spans(ring, x))


def strips(ring, step=STEP_CM, inset=INSET_CM, min_side=MIN_SIDE_CM):
    """Boxes (x0, y0, x1, y1) that lie inside the ring and cover it, one strip of `step` after
    the other along x. A box holds only what every line read across its strip finds inside, so
    none passes a wall, straight or slanted; the walls keep a stair of at most a strip."""
    if len(ring) < 3:
        return []
    x_lo, x_hi = min(p[0] for p in ring), max(p[0] for p in ring)
    out = []
    for i in range(int(math.ceil((x_hi - x_lo) / step))):
        xa, xb = x_lo + i * step, min(x_hi, x_lo + (i + 1) * step)
        if xb - xa < min_side:
            continue
        eps = 0.01 * (xb - xa)
        xs = [xa + eps + (xb - xa - 2.0 * eps) * k / (SAMPLES - 1) for k in range(SAMPLES)]
        # a corner of the outline inside the strip is read too: the outline turns there
        xs += [p[0] for p in ring if xa + eps < p[0] < xb - eps]
        found = spans(ring, xs[0])
        for x in xs[1:]:
            found = common(found, spans(ring, x))
        for y0, y1 in found:
            if y1 - y0 - 2.0 * inset >= min_side:
                out.append((round(xa, 1), round(y0 + inset, 1), round(xb, 1), round(y1 - inset, 1)))
    return out


def skin(ring, thick=SKIN_CM, proud=PROUD_CM, min_edge=MIN_EDGE_CM):
    """Boxes (cx, cy, length, thickness, yaw in degrees) along every edge of the ring, their length
    along the yaw, their outer face `proud` outside the edge and the rest inside. At a corner
    sharper than a right angle a box is cut short, or its end would come out of the next wall."""
    pts = [p for i, p in enumerate(ring) if math.dist(p, ring[i - 1]) >= min_edge]
    n = len(pts)
    if n < 3:
        return []
    turn = 1.0 if sum(pts[i - 1][0] * pts[i][1] - pts[i][0] * pts[i - 1][1] for i in range(n)) > 0.0 else -1.0

    def cut(i):
        (ax, ay), (bx, by), (cx, cy) = pts[i - 1], pts[i], pts[(i + 1) % n]
        ux, uy, vx, vy = ax - bx, ay - by, cx - bx, cy - by
        cross, dot = turn * (vx * uy - vy * ux), ux * vx + uy * vy
        return thick * dot / cross if cross > 0.0 and dot > 0.0 else 0.0

    out = []
    for i in range(n):
        (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]
        length = math.hypot(bx - ax, by - ay)
        ux, uy = (bx - ax) / length, (by - ay) / length
        t0, t1 = cut(i), length - cut((i + 1) % n)
        if t1 - t0 < min_edge:
            continue
        mid, deep = 0.5 * (t0 + t1), 0.5 * (thick - proud)
        out.append((round(ax + ux * mid - turn * uy * deep, 1), round(ay + uy * mid + turn * ux * deep, 1),
                    round(t1 - t0, 1), round(thick + proud, 1), round(math.degrees(math.atan2(uy, ux)), 3)))
    return out


def area(boxes):
    return sum((x1 - x0) * (y1 - y0) for x0, y0, x1, y1 in boxes)
