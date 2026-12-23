"""How far the walls already in the map stand in front of (+) or behind (-) each photographed front.

  python3 gap.py ilot-133 --src <decoded pictures> --city <gen folder>

Rays are cast from the street at the walls of backdrop.glb, shell.glb and landmarks.glb. The first and last values
of a front are its "gap" in blocks/<block>.json: build.py then sets the panel parallel to that wall,
otherwise the wall shows through the sunken openings.
"""

import argparse
import json
import os

import numpy as np
import trimesh

from rectify import extend, more_walls, walls

HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("block")
    ap.add_argument("--src", required=True)
    ap.add_argument("--city", required=True)
    a = ap.parse_args()
    with open(os.path.join(HERE, "blocks", a.block + ".json"), encoding="utf-8") as f:
        block = json.load(f)
    specs, fronts = block["fronts"], more_walls(walls(a.block, a.src), block)
    tris = []
    for name in ("backdrop.glb", "shell.glb", "landmarks.glb"):
        m = trimesh.load(os.path.join(a.city, name), force="scene").to_geometry()
        tris.append(m.triangles)
    tris = np.concatenate(tris)
    for s in specs:
        w = extend(fronts[s["front"]], *s.get("extend", (0, 0)))
        t, n = w["t"], np.array([-w["t"][1], w["t"][0]])
        rel = tris[:, :, [0, 2]] - w["org"]
        u, d = rel @ t, rel @ n
        for y in (2.0, 12.0, 20.0):
            row = []
            for at in np.linspace(0.3, s["L"] - 0.3, 8):
                k = (u.min(1) < at) & (u.max(1) > at) & (tris[:, :, 1].min(1) < y) & (tris[:, :, 1].max(1) > y) & (np.abs(d).min(1) < 6)
                if not k.any():
                    row.append(None)
                    continue
                o = np.array([*(w["org"] + t * at + n * 5.0), y])
                v0, v1, v2 = (tris[k][:, i][:, [0, 2, 1]] for i in range(3))
                dr = np.array([-n[0], -n[1], 0.0])
                e1, e2 = v1 - v0, v2 - v0
                p = np.cross(dr, e2)
                det = (e1 * p).sum(1)
                det = np.where(np.abs(det) < 1e-9, np.nan, det)
                q0 = o - v0
                a1 = (q0 * p).sum(1) / det
                q = np.cross(q0, e1)
                b1 = (q @ dr) / det
                h = (e2 * q).sum(1) / det
                ok = (a1 >= 0) & (b1 >= 0) & (a1 + b1 <= 1) & (h > 0)
                row.append(round(5.0 - float(h[ok].min()), 2) if ok.any() else None)
            print("front %d, y %4.1f:" % (s["front"], y), row)


if __name__ == "__main__":
    main()
