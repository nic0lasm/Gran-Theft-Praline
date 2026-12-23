"""Projecting blade signs (enseignes drapeaux), in plain Python, shared by place_facades.py,
fix_blade_signs.py and the tests.

A blade is the sign panel twice, back to back, across the facade. The panel shows its texture
the right way round on its outer face only (local +Y in Unreal) and mirrored on its back. The two
panels were first placed face to face, 1.2 cm apart, so both sides of the street saw a back:
"JD SPORTS" and "LE DIPLOMATE" read as in a mirror (PC captures, 23 December).
"""

import math

HALF_GAP_CM = 0.6
PAIR_CM = 3.0
TOL_DEG = 5.0


def panels(x, y, facade_yaw, edge_cm, out_cm):
    """The two panels of a blade: [(x, y, outward yaw)]. (x, y) is the foot of the bay on the
    facade plane, facade_yaw the direction the facade looks to; each panel looks away from the other."""
    a = math.radians(facade_yaw)
    along = (-math.sin(a), math.cos(a))
    out = []
    for k in (1, -1):
        d = edge_cm + k * HALF_GAP_CM
        out.append((x + math.cos(a) * out_cm + along[0] * d, y + math.sin(a) * out_cm + along[1] * d,
                    facade_yaw + 90.0 * k))
    return out


def facing_inward(instances):
    """instances: [(key, x, y, z, outward yaw)]. Keys of the panels that look at their twin."""
    grid = {}
    for i, (_, x, y, _, _) in enumerate(instances):
        grid.setdefault((int(x // PAIR_CM), int(y // PAIR_CM)), []).append(i)
    keys = []
    for i, (key, x, y, z, yaw) in enumerate(instances):
        cx, cy = int(x // PAIR_CM), int(y // PAIR_CM)
        a = math.radians(yaw)
        for j in (j for gx in (cx - 1, cx, cx + 1) for gy in (cy - 1, cy, cy + 1) for j in grid.get((gx, gy), ())):
            _, bx, by, bz, byaw = instances[j]
            dx, dy = bx - x, by - y
            gap = math.hypot(dx, dy)
            if j == i or abs(bz - z) > 1.0 or not 0.1 < gap < PAIR_CM or \
                    abs((byaw - yaw) % 360.0 - 180.0) > TOL_DEG:
                continue
            if (dx * math.cos(a) + dy * math.sin(a)) / gap > 0.9:
                keys.append(key)
                break
    return keys
