"""Light place Bellecour and the streets that leave it north at night, in the file of night lights the game reads (plain Python, outside the editor).

  python3 square_night.py <project>/Content/Environment/Data/NightLights.csv [--undo]

On 23 December the middle of the square was black: its lamps stand along the trees, up to 80 m away, and
each lit as one lantern when the post carries five. Run after unreal/place_square_set.py, any number of times:
  lamps    the posts of the square give 9,000 lm (five lanterns of 1,800) and reach 35 m;
  statue   four floodlights round Louis XIV, a metre and a half over the top of the pedestal and turned up at
           the rider: the white stone below him (it goes up to 6.95 m) stays behind them, lit by the square alone;
  middle   lights without a post, 30 m up, a warm glow of 3 to 5 lux: enough to tell a face at ten metres.
           None casts a shadow: the budget of shadowed lights stays with the lamps;
  streets  the same, 9 m up along the middle of rue de la République, of rue Édouard-Herriot and of the street
           between them, where the real lanterns hang: the shop windows light the pavements, and the middle was black;
           and along the streets that leave rue des Archers north and west, rue de la Barre and rue Grolée, where nothing was lit at all;
  walls    rue Gasparin, rue Émile-Zola and the west of rue des Archers, all black: the lanterns on the fronts, each where the street pictures show
           it, the five small ones of a hotel, and the shop windows whose lights are on there, in front of the photographed fronts.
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
FLOOD = dict(width_cm=40.0, height_cm=30.0, lumens=8500.0, kelvin=3600.0, radius_cm=2500.0)
STATUE, RIDER_CM, FLOOD_AT_CM = (-8800.0, 57520.0), 950.0, 900.0
FLOOD_CM, FLOOD_UP_DEG = 850.0, 62.0         # the stone ends at 695, the rider goes from there to 1,238
HUNG = dict(height_cm=900.0, lumens=6500.0, kelvin=3300.0, radius_cm=2600.0)
STREET_CM, STEP_CM = 5.0, 2000.0            # the ground of these streets, one light every that far
STREETS = {                                 # the middle of the street, from the square to the north
    "republique": [(7955.0, 54000.0), (16040.0, 33000.0)],
    "herriot": [(3300.0, 54850.0), (4040.0, 53000.0), (4130.0, 52000.0), (4320.0, 51200.0), (4160.0, 47300.0),
                (4430.0, 46500.0), (4500.0, 43000.0), (4455.0, 39500.0), (4580.0, 31200.0)],
    "between": [(5100.0, 47480.0), (7065.0, 47895.0), (9200.0, 48340.0)],
    # past rue des Archers no front is photographed and nothing was lit: whoever stood at a crossing was a black shape
    "zola-north": [(-4430.0, 38900.0), (-3200.0, 31500.0)],
    "gasparin-north": [(-10.0, 39100.0), (620.0, 31600.0)],
    "archers-west": [(-4450.0, 38400.0), (-6000.0, 38200.0), (-9000.0, 37650.0), (-10400.0, 37400.0)],
    "archers-gasparin": [(-300.0, 39250.0), (1700.0, 39550.0)],
    # east of the square, between the fronts of ilot-145 and ilot-147 and the ones across
    "barre": [(7900.0, 56300.0), (17400.0, 59930.0)],
    # rue Grolée, where the first story mission hides the van, and the two streets that lead to it from the lit ones
    "grolee": [(26900.0, 11500.0), (27150.0, 15000.0), (27480.0, 19000.0), (27520.0, 20700.0), (27780.0, 24500.0), (27780.0, 25500.0),
               (27900.0, 30100.0)],
    "grolee-north-west": [(23300.0, 20420.0), (26600.0, 20680.0)],
    "grolee-south-west": [(22900.0, 25530.0), (26800.0, 25450.0)],
    # the loop of streets round the real Pralus shop, where the story starts: nothing was lit from rue Childebert to rue Grenette
    "herriot-north": [(4580.0, 31200.0), (4870.0, 25160.0), (5070.0, 14750.0), (5120.0, 10280.0), (5330.0, 700.0), (5520.0, -4220.0)],
    "grenette": [(4500.0, -4150.0), (-1950.0, -3470.0)],
    "brest-north": [(-1900.0, -2700.0), (-1680.0, 1000.0)],
    "brest-south": [(-980.0, 10820.0), (-680.0, 15390.0)],
    "thomassin": [(300.0, 15280.0), (4100.0, 14860.0)],
    "ferrandiere": [(4200.0, 10360.0), (400.0, 10700.0)],
    "tupin": [(4400.0, 760.0), (300.0, 1230.0)],
}
# The lanterns on brackets of rue Gasparin, rue Émile-Zola and rue des Archers: x, y and height in cm. OpenStreetMap has none of them.
# Each was read on two to eight street pictures whose place is known, and the lines of sight cross within 25 cm. The
# drawn fronts stand up to 1.5 m further out than the real ones: a lantern less than 90 cm out of them is moved there.
LANTERNS = [(-1705.0, 52428.0, 840.0), (-605.0, 51110.0, 935.0), (-1447.0, 49471.0, 850.0), (-377.0, 48488.0, 830.0),
            (-1246.0, 46283.0, 915.0), (-6433.0, 50765.0, 735.0), (-5899.0, 47812.0, 820.0), (-5418.0, 45420.0, 810.0),
            (-4984.0, 43086.0, 845.0), (111.0, 41697.0, 835.0), (-957.0, 42890.0, 890.0), (-727.0, 40098.0, 915.0),
             (-4469.0, 40236.0, 837.0), (-2788.0, 38240.0, 856.0), (1807.0, 38956.0, 783.0),
            # rue de Brest, west side then east side, each seen by three pictures or more
            (-1454.7, 8964.2, 650.0), (-1622.8, 6439.8, 710.0), (-1786.2, 3985.2, 620.0), (-997.2, 2467.3, 760.0),
            (-799.1, 5290.3, 790.0), (-641.0, 7544.8, 730.0), (-466.7, 10028.7, 720.0)]
# The five old lanterns of the Globe et Cecil hotel, at the height of a door: they light the foot of the wall only.
HOTEL = [(14.0, 43291.0, 300.0), (-25.0, 43700.0, 300.0), (-99.0, 44536.0, 315.0),
         (-170.0, 45383.0, 310.0), (-203.0, 45782.0, 315.0)]
SMALL = dict(lumens=1200.0, kelvin=2700.0, radius_cm=1200.0)
# The shop windows lit there, by front of the blocks of photo_fronts: from and to, in metres along the front. The empty
# shops, the closed blinds and the doors of the houses stay dark.
WINDOWS = {
    "rue-gasparin": [(0, 0.8, 7.5), (1, 2.6, 7.65), (2, 0.95, 4.35), (2, 5.25, 9.35), (3, 8.7, 13.85), (3, 17.8, 22.65),
                     (3, 23.5, 28.4), (4, 1.25, 8.55), (4, 9.5, 13.85), (4, 18.4, 23.15), (4, 24.6, 28.9), (5, 0.75, 10.4),
                     (5, 14.4, 21.8)],
    "rue-gasparin-nord": [(0, 1, 7.4), (0, 11.8, 18.15), (1, 4.35, 10.35), (1, 10.95, 14.7), (2, 1.55, 6.5), (2, 7.4, 11.8),
                          (2, 15.55, 20.25), (3, 6.25, 11.15), (4, 1.4, 6.15), (4, 6.85, 10.4), (4, 14.15, 17.6), (4, 18.75, 22.9),
                          (5, 2.25, 7.4), (8, 0.75, 2.65)],
    "rue-archers-ouest": [(0, 0.75, 5.8), (1, 3.6, 6.15), (1, 8.6, 11.2), (1, 12.5, 17.9), (2, 1.2, 4.05), (2, 8.05, 13.2),
                          (2, 16.95, 18.75), (2, 19.85, 25.1), (2, 25.7, 31.95), (3, 1.2, 5.65), (3, 10.0, 14.4),
                          (3, 20.5, 25.7), (3, 26.6, 31.0), (4, 1.05, 5.0), (4, 6.2, 10.2)],
    "rue-emile-zola-nord": [(0, 11.65, 15.65), (0, 21.65, 25.85), (1, 1.3, 8.3), (1, 16.05, 17.6), (1, 18.95, 23.55),
                            (1, 25.1, 26.6), (2, 1.15, 5.6), (2, 6.9, 8.15), (2, 14.75, 16.9), (2, 19.85, 21.05),
                            (3, 0.65, 5.05), (3, 7.9, 9.35), (3, 11.8, 14.1)],
    "rue-emile-zola": [(0, 18.65, 26.25), (0, 28.0, 32.75), (1, 1.0, 5.85), (1, 10.85, 15.4), (2, 1.05, 3.9),
                       (2, 5.35, 12.65), (2, 17.0, 21.2), (2, 22.2, 27.45), (3, 1.12, 3.52), (4, 0.15, 5.5),
                       (4, 9.3, 13.2), (5, 0.6, 8.05)],
    # south-east of the square; the map already lights the ground floor of front 0 of ilot-145
    "ilot-145": [(1, 2.4, 8.55), (1, 9.95, 12.35), (1, 14.3, 20.1)],
    "rue-de-brest-ouest": [(0, 0.75, 11.4), (1, 1.4, 5.85), (2, 0.65, 12.05), (3, 0.85, 5.0), (3, 6.15, 12.55), (4, 1.0, 7.05),
                           (5, 0.65, 4.3), (6, 0.85, 8.6), (6, 12.6, 14.85), (6, 15.5, 20.5), (7, 1.35, 5.7), (8, 2.85, 9.3)],
    "rue-de-brest-est": [(0, 1.4, 7.35), (0, 8.05, 12.2), (1, 0.63, 4.38), (1, 5.13, 11.68), (2, 0.5, 8.4),
                         (2, 12.0, 15.6), (2, 16.35, 19.85), (3, 0.6, 9.3), (4, 0.5, 4.2), (4, 7.35, 11.0), (5, 0.45, 5.15),
                         (5, 8.5, 13.5), (6, 2.3, 8.15), (8, 3.2, 8.15)],
    "ilot-147": [(0, 0.4, 5.95), (0, 6.7, 12.1), (1, 0.6, 5.5), (1, 9.4, 14.6), (2, 0.3, 6.6), (2, 10.0, 16.4)],
}
# As the shops of build_night_lights.py: 60 cm out of the front, 2.6 m up, turned down, 1,500 lm for 3 m of window.
PANEL_OUT_M, PANEL_UP_M, PANEL_DOWN_DEG, FRONT_OUT_M = 0.6, 2.6, -25.0, 0.22
WINDOW_LM_BY_M, WINDOW_LM = 500.0, (1200.0, 3000.0)
WINDOW_SHARE = {"rue-emile-zola-nord": 0.45, "rue-de-brest-ouest": 0.5, "rue-de-brest-est": 0.6}  # under 8 m wide, windows face to face: at full power twice as light as the other streets
WINDOW = dict(height_cm=150.0, kelvin=4000.0, radius_cm=1000.0)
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
    """(x, y, z, yaw, pitch) of the floodlights: out from the four corners of the pedestal, turned up."""
    out = []
    for k in range(4):
        a = math.radians(TURN_DEG + 45.0 + 90.0 * k)
        out.append((STATUE[0] + FLOOD_AT_CM * math.cos(a), STATUE[1] + FLOOD_AT_CM * math.sin(a), FLOOD_CM,
                    math.degrees(a) % 360.0 - 180.0, FLOOD_UP_DEG))
    return out


def beam(x, y, z):
    """What the four floodlights send to a point, whatever way its surface looks (lux)."""
    total = 0.0
    for fx, fy, fz, yaw, pitch in floods():
        dx, dy, dz = x - fx, y - fy, z - fz
        d = math.sqrt(dx * dx + dy * dy + dz * dz)
        ya, pi = math.radians(yaw), math.radians(pitch)
        ahead = (dx * math.cos(ya) + dy * math.sin(ya)) * math.cos(pi) + dz * math.sin(pi)
        total += FLOOD["lumens"] / math.pi * max(0.0, ahead / d) / (d / 100.0) ** 2
    return total


def hung():
    """Where the lights of the streets go: evenly along the middle, half a step from both ends."""
    out = []
    for line in STREETS.values():
        legs = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(line, line[1:])]
        n = max(1, round(sum(legs) / STEP_CM))
        for k in range(n):
            at, i = (k + 0.5) * sum(legs) / n, 0
            while at > legs[i]:
                at, i = at - legs[i], i + 1
            t = at / legs[i]
            out.append(tuple(round(p + t * (q - p), 1) for p, q in zip(line[i], line[i + 1])))
    return out


def windows():
    """The rows of the shop windows of WINDOWS, in front of the photographed fronts."""
    out = []
    for name, lit_ones in WINDOWS.items():
        with open(os.path.join(HERE, "photo_fronts", "blocks", name + ".json"), encoding="utf-8") as f:
            block = json.load(f)
        fronts = {front["front"]: front for front in block["fronts"]}
        for k, u0, u1 in lit_ones:
            front = fronts[k]
            wall = front.get("wall") or block["walls"][k]
            (xa, za), (xb, zb) = wall["from"], wall["to"]
            size = math.hypot(xb - xa, zb - za)
            tx, tz = (xb - xa) / size, (zb - za) / size
            u = (u0 + u1) / 2
            share = u / front["L"]
            ends = front.get("shift", [0.0, 0.0])
            along = u + ends[0] + (ends[1] - ends[0]) * share
            away = FRONT_OUT_M + front["gap"][0] + (front["gap"][1] - front["gap"][0]) * share + PANEL_OUT_M
            power = min(max(WINDOW_LM_BY_M * (u1 - u0), WINDOW_LM[0]), WINDOW_LM[1]) * WINDOW_SHARE.get(name, 1.0)
            out.append(dict(WINDOW, kind="shop", x=round(100 * (xa + tx * along - tz * away), 1),
                            y=round(100 * (za + tz * along + tx * away), 1),
                            z=round(100 * (front.get("ground", block["ground"]) + PANEL_UP_M), 1),
                            yaw=round(math.degrees(math.atan2(tx, -tz)), 1), pitch=PANEL_DOWN_DEG,
                            width_cm=round(80 * (u1 - u0), 1), lumens=round(power, 1)))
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
    new += [dict(kind="glow", x=x, y=y, z=STREET_CM + HUNG["height_cm"], yaw=0, pitch=0, width_cm=0, height_cm=0,
                 lumens=HUNG["lumens"], kelvin=HUNG["kelvin"], radius_cm=HUNG["radius_cm"]) for x, y in hung()]
    new += [dict(HUNG, kind="glow", x=x, y=y, z=z, yaw=0, pitch=0, width_cm=0, height_cm=0) for x, y, z in LANTERNS]
    new += [dict(SMALL, kind="glow", x=x, y=y, z=z, yaw=0, pitch=0, width_cm=0, height_cm=0) for x, y, z in HOTEL]
    new += windows()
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
    shops = sum(r["kind"] == "shop" for r in mine)
    print("night lights: %d rows, %d lamps of the square brighter, %d glows, %d floodlights, %d shop windows, middle %.1f "
          "lux, rue de la Republique %.1f lux, rue Gasparin %.1f lux, rue Emile-Zola %.1f lux" % (
              len(rows), sum(":" in r["by"] for r in mine), sum(r["kind"] == "glow" for r in mine),
              min(shops, len(floods())), max(0, shops - len(floods())), lux(rows, -9000.0, 60000.0),
              lux(rows, 10650.0, 47000.0, STREET_CM), lux(rows, -1010.0, 50000.0, -70.0), lux(rows, -6000.0, 48500.0, -70.0)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
