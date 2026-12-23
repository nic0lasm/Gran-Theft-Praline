"""Real shop names for the shopfronts of the facade kit that have an empty fascia.

  python3 names.py bellecour --modules <gen folder>/facade_modules.csv --out <folder>

names/<zone>.json says what stands at each place, read shopfront by shopfront on the street pictures:
"signs" gives each name its colours and typeface, "at" the places, [x, z, name], in metres in the frame
of the city (see README.md). Each place takes the empty shopfront of facade_modules.csv that stands
there. Same outputs as build.py, for the same Unreal script: one small mesh, one atlas. The lettering is
that of tools/city/signs.py: the name, no trademark artwork.
"""

import argparse
import csv
import json
import math
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, ".."), os.path.join(HERE, "..", "facade_kit")]
import kit_layout  # noqa: E402
import signs  # noqa: E402
from panel import Mesh, write_glb  # noqa: E402

ATLAS, COLUMNS, MARGIN = 2048, 3, 4
NOMINAL_H = 4.2                 # m: height of the ground-floor modules of the kit
REACH = 0.6                     # m: how far a place may be from its shopfront
FRONT = {"SM_Facade_Haussmann_ShopClosed" + v: kit_layout.FASCIA_FRONT_Y["SM_Facade_Haussmann_Shop" + v]
         for v in ("", "_B", "_C")}


def empty_shopfronts(path):
    with open(path, encoding="utf-8") as f:
        return [r for r in csv.DictReader(f) if r["kind"] == "shopfront_closed" and r["storey"] == "0"
                and r["typology"] == "haussmann"]


def corners(row):
    """The four corners of the name on the fascia of a shopfront, from the bottom left one, and its normal."""
    module = kit_layout.module_for(row["typology"], row["kind"], row["building_id"])
    fascia = kit_layout.FASCIA["haussmann"]
    w, h, yaw = float(row["width_m"]), float(row["height_m"]), math.radians(float(row["ue_yaw"]))
    out = 0.01 - FRONT[module]
    centre = (NOMINAL_H - fascia["top_below_storey_top_m"] - fascia["height_m"] / 2) * h / NOMINAL_H
    n = np.array([math.cos(yaw), 0.0, math.sin(yaw)])
    right = np.array([n[2], 0.0, -n[0]])                        # seen from the street
    c = np.array([float(row["ue_x"]), float(row["ue_z"]), float(row["ue_y"])]) / 100 + n * out + [0, centre, 0]
    a = right * (w * fascia["width_share"] - 0.04) / 2
    b = np.array([0, (fascia["height_m"] * h / NOMINAL_H - 0.04) / 2, 0])
    return [(c + p).tolist() for p in (-a - b, a - b, a + b, -a + b)], n.tolist()


def build(zone, modules, out):
    with open(os.path.join(HERE, "names", zone + ".json"), encoding="utf-8") as f:
        spec = json.load(f)
    rows = empty_shopfronts(modules)
    where = np.array([[float(r["ue_x"]) / 100, float(r["ue_y"]) / 100] for r in rows])
    cell_w = ATLAS // COLUMNS
    face = (cell_w - 2 * MARGIN, round((cell_w - 2 * MARGIN) * signs.SIZE[1] / signs.SIZE[0]))
    cell_h = face[1] + 2 * MARGIN
    atlas, uv = Image.new("RGB", (ATLAS, ATLAS), (28, 30, 33)), {}
    for i, (name, s) in enumerate(spec["signs"].items()):
        x, y = i % COLUMNS * cell_w, i // COLUMNS * cell_h
        if y + cell_h > ATLAS:
            raise SystemExit("too many names for one atlas")
        img = signs.lettering(s.get("text", name), signs.hex_rgb(s["ground"]), signs.hex_rgb(s["letters"]), s["type"])
        atlas.paste(img.resize((cell_w, cell_h), Image.LANCZOS), (x, y))        # its own ground as a margin
        atlas.paste(img.resize(face, Image.LANCZOS), (x + MARGIN, y + MARGIN))
        u0, u1, v0, v1 = x + MARGIN, x + MARGIN + face[0], y + MARGIN, y + MARGIN + face[1]
        uv[name] = [[u / ATLAS, v / ATLAS] for u, v in ((u0, v1), (u1, v1), (u1, v0), (u0, v0))]
    mesh, taken = Mesh(), set()
    for x, z, name in spec["at"]:
        d = np.hypot(*(where - [x, z]).T)
        k = int(d.argmin())
        if d[k] > REACH or k in taken:
            raise SystemExit("no empty shopfront for %s at %.1f, %.1f" % (name, x, z))
        taken.add(k)
        p, n = corners(rows[k])
        mesh.quad("Shop", p, n, uv[name])
    os.makedirs(out, exist_ok=True)
    block = "enseignes-" + zone
    slug = block.replace("-", "_")
    write_glb(os.path.join(out, block + ".glb"), "SM_PhotoFronts_" + slug, mesh)
    atlas.save(os.path.join(out, "T_PhotoFronts_%s.png" % slug))
    P = np.array(mesh.slots["Shop"]["P"])
    ue = P[:, [0, 2, 1]] * 100
    man = dict(block=block, mesh="SM_PhotoFronts_" + slug, frame="x = E - 842498, z = 6519809 - N, y = NGF - 167.8 (m)",
               bounds_ue_cm=[round(float(v), 1) for v in (*ue.min(0), *ue.max(0))],
               triangles=len(mesh.slots["Shop"]["I"]) // 3, openings=dict(Window=0, Shop=len(taken)),
               texture=dict(size=[ATLAS, ATLAS], bc1_mb_with_mips=round(ATLAS * ATLAS / 2 * 4 / 3 / 1048576, 1)),
               credits=["Names: OpenStreetMap contributors (ODbL), read on the pictures of ecartip and of the "
                        "Métropole de Lyon (Panoramax, Licence Ouverte)"])
    with open(os.path.join(out, block + ".manifest.json"), "w", encoding="utf-8") as f:
        json.dump(man, f, indent=1, ensure_ascii=False)
    return man


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("zone")
    ap.add_argument("--modules", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    print(json.dumps(build(a.zone, a.modules, a.out), indent=1, ensure_ascii=False))
