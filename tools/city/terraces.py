#!/usr/bin/env python3
"""Café and restaurant terraces of a zone, in the game frame.

The Ville de Lyon does not publish its terrace permits (occupation commerciale
du domaine public) as open data, so this uses OpenStreetMap:

  emprises   terraces mapped as areas (leisure=outdoor_seating): real outlines.
  declarees  establishments tagged outdoor_seating=yes: the terrace is laid on
             the sidewalk in front of their entrance, 6 m along the facade,
             as deep as the sidewalk allows while leaving 1.40 m free for
             pedestrians (Lyon's rule), 5 m at most on pedestrian streets and
             squares. These outlines are estimates (estimee: true).

Writes <zone-dir>/osm_terrasses.json (ODbL).

  python3 tools/city/terraces.py --zone-dir assets/geo/lyon-reel/presqu-ile
"""

import argparse
import json
import math
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import web_export as W  # noqa: E402

FOOD = {"cafe", "bar", "restaurant", "pub", "fast_food", "ice_cream", "biergarten"}
FREE_PASSAGE = 1.4
WIDTH = 6.0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--name", default="lyon")
    ap.add_argument("--zone-dir", default=os.path.join(W.REPO, "assets", "geo", "lyon-reel", "presqu-ile"))
    a = ap.parse_args()
    raw = W.Raw(a.name)
    sj = json.load(open(os.path.join(a.zone_dir, "sol.json")))
    sol = np.array(Image.open(os.path.join(a.zone_dir, "sol.png")))
    codes = sj["codes"]
    name_of = {v: k for k, v in codes.items()}
    x0, z0 = sj["x0"], sj["z0"]

    def code(x, z):
        i, j = int(math.floor(z - z0)), int(math.floor(x - x0))
        if 0 <= i < sol.shape[0] and 0 <= j < sol.shape[1]:
            return name_of.get(int(sol[i, j]), "none")
        return "none"
    inside = lambda x, z: x0 <= x < x0 + sj["nx"] and z0 <= z < z0 + sj["nz"]  # noqa: E731
    open_ground = {"sidewalk", "pedestrian", "gravel", "quay", "park", "courtyard", "lawn", "bridge_sidewalk"}
    wide = {"pedestrian", "gravel", "quay", "park"}

    _, union = W.buildings(raw)
    facade = W.make_facade(union)
    nodes, ways, game_xy = W.parse_osm(raw.dir)

    emprises = []
    for wid, (refs, t) in ways.items():
        if t.get("leisure") != "outdoor_seating" and t.get("amenity") != "outdoor_seating":
            continue
        pts = [game_xy(r) for r in refs if r in nodes]
        if len(pts) < 3 or not any(inside(x, z) for x, z in pts):
            continue
        if pts[0] == pts[-1]:
            pts = pts[:-1]
        emprises.append({"osm": "way/" + wid, "nom": t.get("name") or t.get("operator"),
                         "contour": [[W.r2(x), W.r2(z)] for x, z in pts],
                         "abri": t.get("weather_protection"), "saison": t.get("seasonal"), "eclairee": t.get("lit")})

    declared = []
    items = [(t, game_xy(nid), "node/" + nid) for nid, (lo, la, t) in nodes.items() if t]
    for wid, (refs, t) in ways.items():
        pts = [game_xy(r) for r in refs if r in nodes]
        if t and pts:
            items.append((t, (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)), "way/" + wid))
    for t, (x, z), oid in items:
        if t.get("outdoor_seating") != "yes" or t.get("amenity") not in FOOD or not inside(x, z):
            continue
        rec = {"osm": oid, "nom": t.get("name"), "type": t.get("amenity"),
               "adresse": " ".join(v for v in (t.get("addr:housenumber"), t.get("addr:street")) if v) or None,
               "x": W.r2(x), "z": W.r2(z), "estimee": True}
        e = facade(x, z, 30)
        if e:
            nx, nz = e["nx"], e["nz"]
            ex, ez = e["x"] + nx * 0.2, e["z"] + nz * 0.2
            # The roof edge can overhang the wall: step out of the building cells.
            k = 0
            while k < 8 and code(ex + nx * 0.5, ez + nz * 0.5) in ("building", "none"):
                ex, ez, k = ex + nx * 0.25, ez + nz * 0.25, k + 1
            ground = code(ex + nx * 0.5, ez + nz * 0.5)
            s = 0.0
            while s < 15 and code(ex + nx * (s + 0.75), ez + nz * (s + 0.75)) in open_ground:
                s += 0.25
            s = s + 0.5 if s > 0 or ground in open_ground else s
            depth = min(s - FREE_PASSAGE, 5.0) if ground in wide else s - FREE_PASSAGE
            depth = min(depth, 5.0)
            rec.update({"entree": [e["x"], e["z"]], "sol": ground, "trottoir_m": W.r2(s)})
            if depth >= 0.8:
                tx, tz = -nz, nx
                h = WIDTH / 2
                corners = [(ex - tx * h, ez - tz * h), (ex + tx * h, ez + tz * h),
                           (ex + tx * h + nx * depth, ez + tz * h + nz * depth), (ex - tx * h + nx * depth, ez - tz * h + nz * depth)]
                rec["contour"] = [[W.r2(cx), W.r2(cz)] for cx, cz in corners]
                rec["profondeur"] = W.r2(depth)
            else:
                rec["note"] = "sidewalk too narrow for a terrace against the facade (may stand at the kerb or across the street)"
        if "contour" in rec and any(min(math.hypot(px - c[0], pz - c[1]) for px, pz in e2["contour"]) < 8
                                    for e2 in emprises for c in rec["contour"]):
            rec.pop("contour")
            rec.pop("profondeur", None)
            rec["note"] = "its terrace is mapped in emprises"
        declared.append({k: v for k, v in rec.items() if v is not None})

    data = {"licence": "ODbL 1.0", "credit": "© OpenStreetMap contributors",
            "source": "OpenStreetMap; the Ville de Lyon's terrace permits are not open data",
            "frame": "x = E - 842498, z = -(N - 6519809), Lambert-93, metres",
            "emprises": emprises, "declarees": declared}
    path = os.path.join(a.zone_dir, "osm_terrasses.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(W.drop_rejected(data), fh, ensure_ascii=False, separators=(",", ":"))
    print("osm_terrasses.json: %d mapped outlines, %d declared (%d with an estimated outline)"
          % (len(emprises), len(declared), sum(1 for d in declared if "contour" in d)))


if __name__ == "__main__":
    main()
