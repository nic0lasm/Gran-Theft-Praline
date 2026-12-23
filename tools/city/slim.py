"""Collision boxes that follow the shape of a piece of furniture, in plain Python (shared by
unreal/slim_furniture.py and the tests). Centimetres, z up, foot of the piece at z = 0.

The importer wraps a prop in one convex hull. Round a parasol, a street lamp or a bus shelter that hull
is mostly air: the walker, the camera and the cars stop against nothing. Two ways to fill it better:
  tower(points, ...)  a pole, a trunk: one box per slice of height, as wide as what is there
  panels(points, ...) a shelter: thin boxes along the walls, the posts and the roof
Both work on points laid over the triangles by spread(), so a long pole drawn with two triangles counts too.
"""

from wall_walk import RADIUS_CM

SLICE_CM = 20.0
WAIST = (40.0, 180.0)         # what a walker meets, above the step he climbs
LEVEL_CM = 3.0                # slices closer than this to one another make one box

# How each piece is filled. core: how far from the pole things still count, below `head`; above it, a
# parasol opens and a lantern hangs over the passers-by. crown: False leaves what is above `head` free.
KINDS = {
    "SM_StreetLamp_OldStyle_A": dict(kind="tower", core=60.0, head=300.0, crown=True),
    "SM_Parasol_Open_A": dict(kind="tower", core=45.0, head=200.0, crown=True),
    "SM_PlaneTree_YoungGuard_A": dict(kind="tower", core=60.0, head=220.0, crown=False),
    "SM_BusShelter_Glass_A": dict(kind="panels", cell=10.0),
}


def spread(corners, triangles, step):
    """Points over the triangles, never more than `step` apart; corners first."""
    out = [corners[i] for i in sorted({i for t in triangles for i in t})]
    for t in triangles:
        a, b, c = (corners[i] for i in t)
        longest = max(sum((p[k] - q[k]) ** 2 for k in range(3)) for p, q in ((a, b), (b, c), (c, a))) ** 0.5
        n = int(longest / step) + 1
        if n == 1:
            continue
        for i in range(n + 1):
            for j in range(n + 1 - i):
                u, v = i / n, j / n
                out.append(tuple(a[k] + u * (b[k] - a[k]) + v * (c[k] - a[k]) for k in range(3)))
    return out


def bounds(points):
    return tuple(min(p[k] for p in points) for k in range(3)) + tuple(max(p[k] for p in points) for k in range(3))


def onto(corners, box):
    """The corners {id: point} stretched so that their bounds are `box`: a mesh may be drawn at another scale
    than it is shown."""
    b = bounds(list(corners.values()))
    f = [(box[k + 3] - box[k]) / (b[k + 3] - b[k]) if b[k + 3] > b[k] else 1.0 for k in range(3)]
    return {i: tuple(box[k] + (p[k] - b[k]) * f[k] for k in range(3)) for i, p in corners.items()}


def axis(points):
    """Where the pole stands: the middle of what is found between the knee and the chest."""
    mid = [p for p in points if 60.0 <= p[2] <= 140.0]
    if not mid:
        raise ValueError("nothing between 60 and 140 cm: no pole")
    return tuple(sorted(p[k] for p in mid)[len(mid) // 2] for k in (0, 1))


def tower(points, core, head, crown=True, slice_cm=SLICE_CM):
    """Boxes (x0, y0, z0, x1, y1, z1), one per slice of height, joined when they are alike."""
    ax, ay = axis(points)
    slices = {}
    for x, y, z in points:
        if z >= head and not crown:
            continue
        if z < head and (x - ax) ** 2 + (y - ay) ** 2 > core * core:
            continue
        k = int(z // slice_cm)
        s = slices.get(k)
        if s is None:
            slices[k] = [x, y, x, y]
        else:
            s[0], s[1], s[2], s[3] = min(s[0], x), min(s[1], y), max(s[2], x), max(s[3], y)
    if not slices:
        raise ValueError("no slice")
    low, high = min(p[2] for p in points), max(p[2] for p in points)
    out = []
    for k in sorted(slices):
        s, z0, z1 = slices[k], max(low, k * slice_cm), min(high, (k + 1) * slice_cm)
        if z1 - z0 < 0.5:
            continue
        last = out[-1] if out else None
        if last and abs(last[5] - z0) < 0.1 and max(abs(last[0] - s[0]), abs(last[1] - s[1]), abs(last[3] - s[2]),
                                                   abs(last[4] - s[3])) <= LEVEL_CM:
            out[-1] = (min(last[0], s[0]), min(last[1], s[1]), last[2], max(last[3], s[2]), max(last[4], s[3]), z1)
        else:
            out.append((s[0], s[1], z0, s[2], s[3], z1))
    return [thick(b) for b in out]


def thick(box, least=2.0):
    """The same box, no side thinner than `least`: a flat one stops nobody."""
    b = list(box)
    for k in range(3):
        if b[k + 3] - b[k] < least:
            m = 0.5 * (b[k] + b[k + 3])
            b[k], b[k + 3] = m - 0.5 * least, m + 0.5 * least
    return tuple(b)


def panels(points, cell, most=120):
    """Boxes along whatever is there: cells of `cell` cm holding a point, joined into the largest blocks,
    each then drawn in to what it holds; what is smaller than a cell every way is a crumb, left out. The cells
    grow until no more than `most` boxes are left."""
    low = bounds(points)[:3]
    while True:
        held = {}
        for p in points:
            key = tuple(int((p[k] - low[k]) / cell + 0.37) for k in range(3))     # no outer face on a limit of cells
            b = held.get(key)
            if b is None:
                held[key] = list(p) + list(p)
            else:
                for k in range(3):
                    if p[k] < b[k]:
                        b[k] = p[k]
                    elif p[k] > b[k + 3]:
                        b[k + 3] = p[k]
        free, out = set(held), []
        for seed in sorted(held):
            if seed not in free:
                continue
            block = max((grow(seed, free, order) for order in ((0, 1, 2), (0, 2, 1), (1, 0, 2), (1, 2, 0), (2, 0, 1), (2, 1, 0))), key=len)
            free.difference_update(block)
            b = [held[c] for c in block]
            b = tuple(min(q[k] for q in b) for k in range(3)) + tuple(max(q[k + 3] for q in b) for k in range(3))
            if max(b[k + 3] - b[k] for k in range(3)) >= cell:
                out.append(thick(b))
        if len(out) <= most:
            return out
        cell *= 1.25


def grow(seed, free, order):
    """The block of free cells that starts at `seed` and grows along each axis in turn."""
    size = [1, 1, 1]
    for k in order:
        while True:
            spans = [range(seed[m], seed[m] + size[m]) for m in range(3)]
            spans[k] = (seed[k] + size[k],)
            if not all((x, y, z) in free for x in spans[0] for y in spans[1] for z in spans[2]):
                break
            size[k] += 1
    return [(x, y, z) for x in range(seed[0], seed[0] + size[0]) for y in range(seed[1], seed[1] + size[1])
            for z in range(seed[2], seed[2] + size[2])]


def boxes_of(name, points):
    how = dict(KINDS[name])
    if how.pop("kind") == "tower":
        return tower(points, **how)
    return panels(points, **how)


def room(boxes, box, radius=RADIUS_CM, step=10.0):
    """Share of the ground under the former hull, taken as its box, where a walker can now stand."""
    met = [b for b in boxes if b[5] > WAIST[0] and b[2] < WAIST[1]]
    free = tried = 0
    x = box[0] + 0.5 * step
    while x < box[3]:
        y = box[1] + 0.5 * step
        while y < box[4]:
            tried += 1
            free += all(max(b[0] - x, 0.0, x - b[3]) ** 2 + max(b[1] - y, 0.0, y - b[4]) ** 2 >= radius * radius for b in met)
            y += step
        x += step
    return free / tried if tried else 0.0


def seen(boxes, box):
    """What the report says of them: how wide the piece is for a walker, and how much room is left round it."""
    met = [b for b in boxes if b[5] > WAIST[0] and b[2] < WAIST[1]]
    wide = [max(b[k + 3] for b in met) - min(b[k] for b in met) if met else 0.0 for k in (0, 1)]
    return {"boxes": len(boxes), "size_cm": [round(box[k + 3] - box[k]) for k in range(3)],
            "at_the_waist_cm": [round(v) for v in wide], "room": round(room(boxes, box), 2)}
