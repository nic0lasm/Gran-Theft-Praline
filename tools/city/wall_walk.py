"""Walk along the walls of a building and push against them: where a walker is tried, and what its
place at rest says (pure Python, used by unreal/check_landmark_walls.py and tested without the engine).

On 2026-12-23 the player stood 10 to 14 cm past the wall that is seen of the cinema of rue de la
Republique, and stayed there: the boxes that stop him made a stair behind a slanted front. Nobody
sees that in the editor; a body pushed against every wall does.
"""

import math

STEP_CM = 25.0         # one try every so many cm of wall
AWAY_CM = 250.0        # from so far in front of the wall
DEEP_CM = 200.0        # to so far behind it
RADIUS_CM = 34.0       # the body of the player
ALLOWED_CM = 3.0       # deeper in the wall than this is seen
CORNER_CM = 5.0        # the ends of an edge are left to the next one


def tries(ring, step=STEP_CM, corner=CORNER_CM):
    """[(x, y, nx, ny)] every `step` along the ring, with the direction out of the building."""
    n = len(ring)
    turn = sum(ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1] for i in range(n))
    turn = 1.0 if turn > 0.0 else -1.0
    out = []
    for i in range(n):
        (ax, ay), (bx, by) = ring[i], ring[(i + 1) % n]
        length = math.hypot(bx - ax, by - ay)
        if length <= 2.0 * corner:
            continue
        ux, uy = (bx - ax) / length, (by - ay) / length
        count = max(1, int(math.ceil((length - 2.0 * corner) / step)))
        for k in range(count + 1):
            t = corner + (length - 2.0 * corner) * k / count
            out.append((ax + ux * t, ay + uy * t, turn * uy, -turn * ux))
    return out


def inside(ring, x, y):
    hit = False
    for i in range(len(ring)):
        (xa, ya), (xb, yb) = ring[i - 1], ring[i]
        if (ya <= y) != (yb <= y) and x < xa + (xb - xa) * (y - ya) / (yb - ya):
            hit = not hit
    return hit


def to_wall(ring, x, y):
    """Distance from the point to the nearest wall, below 0 inside the building."""
    best = math.inf
    for i in range(len(ring)):
        (ax, ay), (bx, by) = ring[i - 1], ring[i]
        dx, dy = bx - ax, by - ay
        size = dx * dx + dy * dy
        t = 0.0 if size == 0.0 else min(1.0, max(0.0, ((x - ax) * dx + (y - ay) * dy) / size))
        best = min(best, math.hypot(x - ax - dx * t, y - ay - dy * t))
    return -best if inside(ring, x, y) else best


def start(ring, x, y, nx, ny):
    """Where the body stands before it is pushed at x, y; None in a recess too narrow for a run-up."""
    sx, sy = x + nx * AWAY_CM, y + ny * AWAY_CM
    return (sx, sy) if to_wall(ring, sx, sy) > RADIUS_CM + CORNER_CM else None


def depth(ring, x, y, radius=RADIUS_CM):
    """How far (cm) the body at x, y is in the wall that is seen; 0 when it only touches it."""
    return max(0.0, radius - to_wall(ring, x, y))


def groups(found, gap=2.0 * STEP_CM):
    """The places found, side by side ones together: [{"from", "to", "count", "depth_cm"}]."""
    out = []
    for x, y, deep in found:
        last = out[-1] if out else None
        if last and math.hypot(x - last["to"][0], y - last["to"][1]) <= gap:
            last["to"], last["count"], last["depth_cm"] = [round(x), round(y)], last["count"] + 1, max(last["depth_cm"], round(deep, 1))
        else:
            out.append({"from": [round(x), round(y)], "to": [round(x), round(y)], "count": 1, "depth_cm": round(deep, 1)})
    return out
