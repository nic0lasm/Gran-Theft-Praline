"""Street furniture left on top of other furniture, in plain Python, shared by
fix_perched_props.py and the tests.

place_props.py dropped each piece onto the first thing under it, and the pieces placed just before
were already solid: on every terrace the second table, its two chairs and a planter ended up on
the canopy of the parasol (PC captures, 23 December). The placement table holds the height of the
ground measured by lidar at each place: a piece far above it goes back there.
"""

SAME_PLACE_CM = 5.0
PERCHED_CM = 60.0       # a kerb or a slope is less than that, a table or a canopy is more


def perched(instances, rows, least=PERCHED_CM):
    """[(key, z)] of the pieces to bring down. instances: (key, catalogue id, x, y, z);
    rows: (catalogue id, x, y, z of the ground), both in Unreal cm."""
    cells = {}
    for cid, x, y, z in rows:
        cells.setdefault((cid, round(x / 100), round(y / 100)), []).append((x, y, z))
    out = []
    for key, cid, x, y, z in instances:
        i, j = round(x / 100), round(y / 100)
        near = [p for a in (i - 1, i, i + 1) for b in (j - 1, j, j + 1) for p in cells.get((cid, a, b), ())
                if abs(p[0] - x) <= SAME_PLACE_CM and abs(p[1] - y) <= SAME_PLACE_CM]
        if near:
            ground = min(near, key=lambda p: abs(p[2] - z))[2]
            if z - ground > least:
                out.append((key, ground))
    return out
