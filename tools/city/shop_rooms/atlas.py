"""The rooms in two pictures, and which bay of the city shows which.

  python3 atlas.py <folder of rooms.py> <folder of the generated city> <out> [--tile 1024]

The generated city gives facade_modules.csv (every bay, its shop when it has one) and signs/signs.csv
(the trade of each shop, OpenStreetMap). Written:
  T_ShopRooms.png   4 x 4 rooms
  T_ShopFronts.png  what stands behind the glass of each, with its holes
  T_ShopMap.png     the city from above, one byte a square: the room (low half) and a number from 1 to 15
                    (high half) that turns it round and shades it, so that two bays are not the same; 0: no shop
  shops.manifest.json
"""

import argparse
import csv
import json
import os
import zlib

import cv2
import numpy as np

ROOMS = ["clothes", "menswear", "shoes", "jewels", "beauty", "phones", "bakery", "cafe",
         "fastfood", "agency", "pharmacy", "grocery", "bookshop", "salon", "home", "gallery"]
TRADES = {
    "clothes": ["clothes", "clothes", "menswear"], "sports": ["shoes", "menswear"], "outdoor": ["menswear"], "department_store": ["clothes", "beauty"],
    "leather": ["shoes"], "sewing": ["clothes"], "shoes": ["shoes"], "shoemaker": ["shoes"], "shoe_repair": ["shoes"],
    "jewelry": ["jewels"], "watches": ["jewels"], "gold_buyer": ["jewels"], "bureau_de_change": ["agency"],
    "cosmetics": ["beauty"], "perfumery": ["beauty"], "candles": ["beauty"], "optician": ["beauty"], "hearing_aids": ["agency"],
    "electronics": ["phones"], "mobile_phone": ["phones"], "hifi": ["phones"], "it": ["phones"], "e-cigarette": ["phones"],
    "bakery": ["bakery"], "pastry": ["bakery"], "chocolate": ["bakery"], "confectionery": ["bakery"], "ice_cream": ["bakery"],
    "restaurant": ["cafe"], "cafe": ["cafe"], "bar": ["cafe"], "pub": ["cafe"], "fast_food": ["fastfood"],
    "pharmacy": ["pharmacy"], "veterinary": ["pharmacy"], "pet": ["pharmacy"],
    "supermarket": ["grocery"], "convenience": ["grocery"], "greengrocer": ["grocery"], "deli": ["grocery"], "variety_store": ["grocery"],
    "books": ["bookshop"], "newsagent": ["bookshop"], "tobacco": ["bookshop"], "kiosk": ["bookshop"], "toys": ["bookshop"], "games": ["bookshop"],
    "copyshop": ["bookshop"], "gift": ["home"],
    "hairdresser": ["salon"], "beauty": ["salon"], "massage": ["salon"],
    "furniture": ["home"], "household_linen": ["home"], "flooring": ["home"], "florist": ["home"], "hotel": ["home"],
    "museum": ["gallery"], "artwork": ["gallery"], "cinema": ["gallery"], "fitness_centre": ["shoes"],
}
OFFICE = "agency"                   # bank, travel, insurance, association: whatever has a desk
NO_NAME = ["agency", "gallery", "clothes", "home", "shoes", "menswear", "beauty", "gallery", "bookshop", "salon", "jewels", "cafe", "phones"]
KINDS = ("shop", "shopfront_closed", "gf_window")
SHARE = 3                           # bays without a name that make one shop
STEP_M = 1.0
REACH_M = 1.6                       # half a bay: how far its number goes on the map
MEAN = 0.17                         # of the light of the rooms before, in the game's material


def pick(names, key):
    return names[zlib.crc32(key.encode()) % len(names)]


def room_of(row, trades):
    """Index of the room behind a bay."""
    shop = row["shop_osm_id"]
    if shop:
        kinds = [t for t in trades.get(shop, "").split(";") if t in TRADES]
        return ROOMS.index(pick(TRADES[kinds[0]], shop) if kinds else OFFICE)
    group = "%s|%s|%d" % (row["building_id"], row["side"], int(row["bay"]) // SHARE)
    return ROOMS.index(pick(NO_NAME, group))


def city_map(rows, trades):
    """(picture, corner x y in m of Unreal's frame) of the bays of the ground floor."""
    bays = [(float(r["ue_x"]) / 100, float(r["ue_y"]) / 100, room_of(r, trades), int(r["bay"])) for r in rows
            if r["kind"] in KINDS and r["storey"] == "0"]
    xy = np.array([b[:2] for b in bays])
    corner = np.floor(xy.min(0)) - 4
    size = np.ceil((xy.max(0) - corner) / STEP_M).astype(int) + 4
    out, best = np.zeros((size[1], size[0]), np.uint8), np.full((size[1], size[0]), REACH_M)
    for x, y, room, bay in bays:
        turn = 1 + (zlib.crc32(b"%d %d" % (round(x), round(y))) % 7) * 2 + bay % 2      # neighbours are turned round
        i, j = (x - corner[0]) / STEP_M, (y - corner[1]) / STEP_M
        for q in range(max(0, int(j) - 2), min(size[1], int(j) + 3)):
            for p in range(max(0, int(i) - 2), min(size[0], int(i) + 3)):
                d = np.hypot(p + 0.5 - i, q + 0.5 - j) * STEP_M
                if d < best[q, p] or (p == int(i) and q == int(j)):
                    best[q, p] = -1 if (p == int(i) and q == int(j)) else d
                    out[q, p] = room | (min(turn, 15) << 4)
    return out, corner, bays


def bleed(img):
    """The colour of the shapes carried on past their edge, for the smaller levels of the picture."""
    rgb, a = img[..., :3].astype(np.float32), img[..., 3:].astype(np.float32) / 255
    out, seen = rgb * a, a.copy()
    for s in (2, 4, 8, 16, 32, 64):
        c, w = cv2.GaussianBlur(rgb * a, (0, 0), s), cv2.GaussianBlur(a, (0, 0), s)[..., None]
        fill = (seen < 0.02) & (w > 0.002)
        out = np.where(fill, c / np.maximum(w, 1e-4), out)
        seen = np.where(fill, 1.0, seen)
    solid = a > 0.02
    out = np.where(solid, rgb, out)
    return np.dstack([np.clip(out, 0, 255), img[..., 3]]).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("rooms")
    ap.add_argument("city")
    ap.add_argument("out")
    ap.add_argument("--tile", type=int, default=1024)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    n = a.tile
    back, front = np.zeros((4 * n, 4 * n, 3), np.uint8), np.zeros((4 * n, 4 * n, 4), np.uint8)
    for i, name in enumerate(ROOMS):
        y, x = i // 4 * n, i % 4 * n
        r = cv2.imread(os.path.join(a.rooms, name + ".room.png"), cv2.IMREAD_UNCHANGED)
        f = cv2.imread(os.path.join(a.rooms, name + ".front.png"), cv2.IMREAD_UNCHANGED)
        back[y:y + n, x:x + n] = cv2.resize(r, (n, n), interpolation=cv2.INTER_AREA)[..., :3]
        front[y:y + n, x:x + n] = bleed(cv2.resize(f, (n, n), interpolation=cv2.INTER_AREA))
    cv2.imwrite(os.path.join(a.out, "T_ShopRooms.png"), back)
    cv2.imwrite(os.path.join(a.out, "T_ShopFronts.png"), front)
    with open(os.path.join(a.city, "facade_modules.csv"), encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    with open(os.path.join(a.city, "signs", "signs.csv"), encoding="utf-8") as f:
        trades = {r["shop_osm_id"]: r["trade"] for r in csv.DictReader(f)}
    plan, corner, bays = city_map(rows, trades)
    cv2.imwrite(os.path.join(a.out, "T_ShopMap.png"), plan)
    light = float(np.power(back[::4, ::4].astype(np.float32) / 255, 2.2).mean())
    manifest = {"map_corner_cm": [float(v) * 100 for v in corner], "map_step_cm": STEP_M * 100, "map_size": [int(plan.shape[1]), int(plan.shape[0])],
                "gain": round(MEAN / light, 3), "bays": len(bays),
                "rooms": {k: sum(b[2] == i for b in bays) for i, k in enumerate(ROOMS)}}
    with open(os.path.join(a.out, "shops.manifest.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1)
    print(json.dumps(manifest))


if __name__ == "__main__":
    main()
