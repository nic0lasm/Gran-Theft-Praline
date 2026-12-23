"""Light place Bellecour at night, in the file of night lights the game reads (plain Python, outside the editor).

  python3 square_night.py <project>/Content/Environment/Data/NightLights.csv [--undo]

On 23 December the middle of the square was black: its lamps stand along the trees, up to 80 m away, and
each lit as one lantern when the post carries five. Run after unreal/place_square_set.py, any number of times:
  lamps    the posts of the square give 9,000 lm (five lanterns of 1,800) and reach 35 m;
  statue   four floodlights on the lawn of Louis XIV, aimed at the rider;
  middle   lights without a post, 30 m up, a warm glow of 3 to 5 lux: enough to tell a face at ten metres.
           None casts a shadow: the budget of shadowed lights stays with the lamps.
The rows added or changed carry a last column, "by", that --undo reads; the game ignores it.
"""

import argparse
import csv
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
CITY = "L_City_RueDeLaRepublique"           # the copy that is played reads the data of the original
LAMP_LM, LAMP_REACH_CM = 9000.0, 3500.0
GLOW = dict(height_cm=3000.0, lumens=34000.0, kelvin=3300.0, radius_cm=8000.0)
GRID_CM, TURN_DEG, EDGE_CM = 5000.0, 21.5, 2600.0       # along the streets, that far inside the square
GROUND_CM = -110.0
FLOOD = dict(width_cm=40.0, height_cm=30.0, lumens=9000.0, kelvin=3600.0, radius_cm=2500.0)
STATUE, RIDER_CM, FLOOD_AT_CM = (-8800.0, 57520.0), 850.0, 800.0
MARK = "square_night"


def ring():
    """The outline of the square, Unreal cm."""
    with open(os.path.join(HERE, "photo_blocks", "place-bellecour.json"), encoding="utf-8") as f:
        return [(100.0 * x, 100.0 * y) for x, y in json.load(f)["square"]]


def inside(outline, x, y):
    odd = False
    for (xa, ya), (xb, yb) in zip(outline, outline[1:] + outline[:1]):
        if (ya > y) != (yb > y) and x < xa + (xb - xa) * (y - ya) / (yb - ya):
            odd = not odd
    return odd


def edge(outline, x, y):
    """How far a point stands from the outline."""
    best = 1e12
    for (xa, ya), (xb, yb) in zip(outline, outline[1:] + outline[:1]):
        dx, dy = xb - xa, yb - ya
        t = min(1.0, max(0.0, ((x - xa) * dx + (y - ya) * dy) / (dx * dx + dy * dy)))
        best = min(best, math.hypot(xa + t * dx - x, ya + t * dy - y))
    return best


def glows(outline):
    """Where the lights without a post go: a grid along the streets, clear of the houses."""
    cx, cy = (sum(p[k] for p in outline) / len(outline) for k in (0, 1))
    c, s = math.cos(math.radians(TURN_DEG)), math.sin(math.radians(TURN_DEG))
    out = []
    for i in range(-6, 7):
        for j in range(-6, 7):
            u, v = i * GRID_CM, j * GRID_CM
            x, y = cx + u * c - v * s, cy + u * s + v * c
            if inside(outline, x, y) and edge(outline, x, y) > EDGE_CM:
                out.append((round(x, 1), round(y, 1)))
    return out


def floods():
    """(x, y, z, yaw, pitch) of the floodlights: at the four corners of the pedestal, low, looking up."""
    out = []
    for k in range(4):
        a = math.radians(TURN_DEG + 45.0 + 90.0 * k)
        z = GROUND_CM + 40.0
        out.append((STATUE[0] + FLOOD_AT_CM * math.cos(a), STATUE[1] + FLOOD_AT_CM * math.sin(a), z,
                    math.degrees(a) % 360.0 - 180.0, math.degrees(math.atan2(RIDER_CM - z, FLOOD_AT_CM))))
    return out


def undone(rows):
    out = []
    for r in rows:
        by = r.get("by") or ""
        if by == MARK:
            continue
        if by.startswith(MARK + ":"):
            r = dict(r, by="")
            r["lumens"], r["radius_cm"] = by.split(":")[1:3]
        out.append(r)
    return out


def lit(rows, outline):
    out = []
    for r in undone(rows):
        x, y = float(r["x"]), float(r["y"])
        if r["kind"] in ("street", "square") and r["map"].strip() in (CITY, "*", "") and \
                (inside(outline, x, y) or edge(outline, x, y) < 600.0):
            r = dict(r, lumens=LAMP_LM, radius_cm=LAMP_REACH_CM, by="%s:%s:%s" % (MARK, r["lumens"], r["radius_cm"]))
        out.append(r)
    new = [dict(kind="glow", x=x, y=y, z=GROUND_CM + GLOW["height_cm"], yaw=0, pitch=0, width_cm=0, height_cm=0,
                lumens=GLOW["lumens"], kelvin=GLOW["kelvin"], radius_cm=GLOW["radius_cm"]) for x, y in glows(outline)]
    # "shop": the game makes a rectangle that shines one way of it
    new += [dict(FLOOD, kind="shop", x=round(x, 1), y=round(y, 1), z=z, yaw=round(yaw, 1), pitch=round(pitch, 1))
            for x, y, z, yaw, pitch in floods()]
    return out + [dict(r, shadow=0, map=CITY, by=MARK) for r in new]


def lux(rows, x, y, z=GROUND_CM):
    """What the round lights of the file give on flat ground, as the engine counts them."""
    total = 0.0
    for r in rows:
        if r["kind"] == "shop":
            continue
        dx, dy, dz = float(r["x"]) - x, float(r["y"]) - y, float(r["z"]) - z
        d = math.sqrt(dx * dx + dy * dy + dz * dz)
        if 0 < dz and d < float(r["radius_cm"]):
            fade = (1.0 - (d / float(r["radius_cm"])) ** 4) ** 2
            total += float(r["lumens"]) / (4 * math.pi) / (d / 100.0) ** 2 * dz / d * fade
    return total


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("lights")
    ap.add_argument("--undo", action="store_true")
    a = ap.parse_args()
    with open(a.lights, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    if not rows or "lumens" not in rows[0]:
        print("no night light in " + a.lights)
        return 1
    fields = [k for k in rows[0] if k != "by"]
    outline = ring()
    rows = undone(rows) if a.undo else lit(rows, outline)
    with open(a.lights, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields + ([] if a.undo else ["by"]), extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    mine = [r for r in rows if (r.get("by") or "").startswith(MARK)]
    print("night lights: %d rows, %d lamps of the square brighter, %d glows, %d floodlights, middle %.1f lux" % (
        len(rows), sum(":" in r["by"] for r in mine), sum(r["kind"] == "glow" for r in mine),
        sum(r["kind"] == "shop" for r in mine), lux(rows, -9000.0, 60000.0)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
