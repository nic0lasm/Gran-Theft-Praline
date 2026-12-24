"""Where the shop windows of the photographed fronts are, for the passers-by who stop at one.

  python3 tools/pedestrians/shop_windows.py --fronts <folder of the lots> [<another>...] \
      --out GranTheftPraline/Content/City/Pedestrians/L_City_RueDeLaRepublique.windows.csv

Reads the <block>.glb that place_photo_fronts.py imports (tools/city/photo_fronts) and writes one row a window: the
middle of the glass on the ground, the way it looks and its width, in Unreal's centimetres. The facade kit needs no
row: its modules are named after what they are. Of two folders with the same block, the last one counts.
"""

import argparse
import csv
import json
import math
import os
import struct
import sys

GLASS, WALL = "PhotoFront_Shop", "PhotoFront_Wall"
NARROWEST = 80.0        # cm: under this it is a post or a letter box, not a window to look at
HIGHEST_FOOT = 160.0    # cm over the pavement: glass that begins higher is above a door
SIZES = {5121: ("B", 1), 5123: ("H", 2), 5125: ("I", 4), 5126: ("f", 4)}
WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    if data[:4] != b"glTF":
        raise ValueError("%s is not a glb" % path)
    size = struct.unpack_from("<I", data, 12)[0]
    head = json.loads(data[20:20 + size])
    return head, data[20 + size + 8:]


def accessor(head, body, index):
    a = head["accessors"][index]
    view = head["bufferViews"][a["bufferView"]]
    kind, bytes_each = SIZES[a["componentType"]]
    wide = WIDTHS[a["type"]]
    step = view.get("byteStride") or wide * bytes_each
    start = view.get("byteOffset", 0) + a.get("byteOffset", 0)
    return [struct.unpack_from("<%d%s" % (wide, kind), body, start + i * step) for i in range(a["count"])]


def windows_of(path):
    """[x, y, out_x, out_y, width] of every shop window, cm."""
    head, body = read_glb(path)
    parts = [p for m in head["meshes"] for p in m["primitives"]]
    names = [head["materials"][p["material"]]["name"] for p in parts]
    if WALL not in names or GLASS not in names:
        return []               # the names hung on the fascias, not a front
    ground = min(y for p, n in zip(parts, names) if n == WALL for _, y, _ in accessor(head, body, p["attributes"]["POSITION"]))
    panes = {}
    for part, name in zip(parts, names):
        if name != GLASS:
            continue
        places = accessor(head, body, part["attributes"]["POSITION"])
        ways = accessor(head, body, part["attributes"]["NORMAL"])
        ids = accessor(head, body, part["attributes"]["COLOR_0"])
        faces = [i[0] for i in accessor(head, body, part["indices"])] if "indices" in part else range(len(places))
        for i in set(faces):
            (x, y, z), (nx, ny, nz) = places[i], ways[i]
            if abs(ny) > 0.3 or math.hypot(nx, nz) < 0.5:
                continue        # the sill and the head of the opening
            panes.setdefault((ids[i][0], round(nx, 1), round(nz, 1)), []).append((x * 100, z * 100, y * 100, nx, nz))
    # Unreal: x = x, y = z, z = y, and the front of the wall is where its normal looks.
    found = []
    for points in panes.values():
        nx, ny = (sum(p[k] for p in points) / len(points) for k in (3, 4))
        long = math.hypot(nx, ny)
        nx, ny = nx / long, ny / long
        tx, ty = -ny, nx
        along = sorted(((p[0] * tx + p[1] * ty), p) for p in points)
        # The same number may have been drawn for two openings: they are apart.
        run = [along[0]]
        for a in along[1:] + [(math.inf, None)]:
            if a[0] - run[-1][0] < 500.0 and a[1]:
                run.append(a)
                continue
            wide = run[-1][0] - run[0][0]
            foot = min(p[2] for _, p in run) - ground * 100
            if wide >= NARROWEST and foot <= HIGHEST_FOOT:
                middle = (run[0][0] + run[-1][0]) / 2
                deep = sum(p[0] * nx + p[1] * ny for _, p in run) / len(run)
                found.append([tx * middle + nx * deep, ty * middle + ny * deep, nx, ny, wide])
            run = [a]
    return found


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fronts", nargs="+", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args(argv)
    blocks = {}
    for folder in args.fronts:
        for name in sorted(os.listdir(folder)):
            if name.endswith(".glb"):
                blocks[name[:-4]] = os.path.join(folder, name)
    rows = []
    for block, path in sorted(blocks.items()):
        found = windows_of(path)
        print("SHOPWINDOWS %s: %d" % (block, len(found)))
        rows += [[block] + ["%.1f" % x, "%.1f" % y, "%.4f" % ox, "%.4f" % oy, "%.0f" % w] for x, y, ox, oy, w in found]
    if not rows:
        print("SHOPWINDOWS RESULT: no window found, nothing written")
        return 1
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8", newline="") as f:
        out = csv.writer(f, lineterminator="\n")
        out.writerow(["block", "x_ue_cm", "y_ue_cm", "out_x", "out_y", "width_cm"])
        out.writerows(rows)
    print("SHOPWINDOWS RESULT: %d windows of %d blocks in %s" % (len(rows), len({r[0] for r in rows}), args.out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
