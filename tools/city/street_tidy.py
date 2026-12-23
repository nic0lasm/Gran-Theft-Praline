"""What unreal/tidy_republique.py puts right on the kit fronts, in plain Python for the tests.

Seen on foot on 23 December, at the corner of McDonald's and at the Archers corner:
- a black slot 28 cm wide, over the whole height of the building, where two fronts meet on a cut corner;
- downpipes as thick as a leg, when a Lyon one is about 10 cm across;
- "retracted" awnings that hang like a wrinkled sheet over the sign of the shop, and striped awnings on chains
  that have none;
- in front of the doors, a slab of rough rubble for a doorstep, doormats that stand on edge like a block of
  foam, and orange heaps of leaves out of a drawing.
Centimetres and degrees of the Unreal tables; a module looks along (cos yaw, sin yaw).
"""

import math

WINDOW = (-5400.0, 20000.0, 36000.0, 63000.0)     # x0, x1, y0, y1: Bellecour and the loop of streets
TOUCH_CM = 12.0             # two modules whose ends are closer belong to the same corner
CORNER_CM = (15.0, 130.0)   # a cut corner; wider ones are turrets, narrower ones do not show
PROUD_CM, OVERLAP_CM, BACK_CM = 4.0, 4.0, 12.0
PIPE_CM = 14.0              # collars included
PIPE, SHEET, STRIPED = "W14-42", "W1-45", "W1-46"
LITTER = ("W14-39", "W14-34", "W14-62")            # doorstep, doormat, heap of leaves: the ids of catalogue
NO_AWNING = ("McDonald's", "Starbucks", "Five Guys")


def ends(m):
    """Both ends of a module on the ground."""
    a = math.radians(float(m["ue_yaw"]))
    x, y, half = float(m["ue_x"]), float(m["ue_y"]), float(m["width_m"]) * 50.0
    return (x + math.sin(a) * half, y - math.cos(a) * half), (x - math.sin(a) * half, y + math.cos(a) * half)


def corners(modules):
    """A stone pier for each cut corner of the street: {x, y, z, yaw, width, depth, height, colour, building}.
    x, y is the middle of the pier; it stands PROUD_CM out of the narrow blank modules it covers."""
    by, out = {}, []
    for m in modules:
        if m["kind"] == "blank" and m["side"] == "street" and m["typology"] == "haussmann" and m["storey"] == "0" \
                and WINDOW[0] < float(m["ue_x"]) < WINDOW[1] and WINDOW[2] < float(m["ue_y"]) < WINDOW[3]:
            by.setdefault(m["building_id"], []).append(m)
    for building, todo in sorted(by.items()):
        while todo:
            chain, grown = [todo.pop(0)], True
            while grown:
                near = [m for m in todo if any(math.dist(p, q) < TOUCH_CM for c in chain for p in ends(c) for q in ends(m))]
                chain, todo, grown = chain + near, [m for m in todo if m not in near], bool(near)
            nx = sum(math.cos(math.radians(float(m["ue_yaw"]))) * float(m["width_m"]) for m in chain)
            ny = sum(math.sin(math.radians(float(m["ue_yaw"]))) * float(m["width_m"]) for m in chain)
            size = math.hypot(nx, ny)
            if size < 0.05:
                continue
            nx, ny = nx / size, ny / size
            points = [p for m in chain for p in ends(m)]
            along = [-ny * x + nx * y for x, y in points]
            ahead = [nx * x + ny * y for x, y in points]
            wide = max(along) - min(along)
            if not CORNER_CM[0] <= wide <= CORNER_CM[1]:
                continue
            front, back = max(ahead) + PROUD_CM, min(ahead) - BACK_CM
            t, d = (max(along) + min(along)) / 2.0, (front + back) / 2.0
            out.append({"building": building, "x": round(nx * d - ny * t, 1), "y": round(ny * d + nx * t, 1),
                        "z": min(float(m["ue_z"]) for m in chain), "yaw": round(math.degrees(math.atan2(ny, nx)), 2),
                        "width": round(wide + 2 * OVERLAP_CM, 1), "depth": round(front - back, 1),
                        "height": round(max(float(m["height_m"]) for m in chain) * 100.0, 1), "colour": chain[0]["colour"]})
    return out


def courses(pier, tall=100.0):
    """The pier cut into blocks of a metre, the size the stone picture is drawn for: (middle z, height)."""
    n = max(1, int(round(pier["height"] / tall)))
    h = pier["height"] / n
    return [(pier["z"] + (i + 0.5) * h, h) for i in range(n)]


def unwanted(details, modules):
    """Places (x, y) of the striped awnings that hang on a chain which has none."""
    shops = [(float(m["ue_x"]), float(m["ue_y"])) for m in modules if m["sign_name"] in NO_AWNING]
    return [(float(d["ue_x"]), float(d["ue_y"])) for d in details if d["catalog_id"] == STRIPED
            and any(math.hypot(float(d["ue_x"]) - x, float(d["ue_y"]) - y) < 30.0 for x, y in shops)]


def pipe_scale(size_x, size_y):
    """Factor across a downpipe, from the size of its mesh: its thinnest side becomes PIPE_CM. Never thicker."""
    return max(0.15, min(1.0, PIPE_CM / max(1.0, min(size_x, size_y))))
