"""Checks shop_windows.py on a front made here: a wall 10 m long that looks west, two windows and a letter box.

  python3 tools/pedestrians/shop_windows_check.py
"""

import csv
import json
import os
import struct
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import shop_windows


def pane(z0, z1, y0, y1, x, number):
    places = [(x, y0, z0), (x, y0, z1), (x, y1, z1), (x, y0, z0), (x, y1, z1), (x, y1, z0)]
    return places, [(-1.0, 0.0, 0.0)] * 6, [(number, 0.0, 0.0, 1.0)] * 6


def write_glb(path, parts):
    body, views, accessors, primitives = b"", [], [], []
    for material, panes in parts:
        columns = [sum((p[k] for p in panes), []) for k in range(3)]
        first = len(accessors)
        for rows, kind in zip(columns, ("VEC3", "VEC3", "VEC4")):
            data = b"".join(struct.pack("<%df" % len(r), *r) for r in rows)
            views.append(dict(buffer=0, byteOffset=len(body), byteLength=len(data)))
            accessors.append(dict(bufferView=len(views) - 1, componentType=5126, count=len(rows), type=kind))
            body += data
        primitives.append(dict(attributes=dict(POSITION=first, NORMAL=first + 1, COLOR_0=first + 2), material=material))
    head = json.dumps(dict(meshes=[dict(name="Front", primitives=primitives)], accessors=accessors, bufferViews=views,
                           materials=[dict(name=shop_windows.WALL), dict(name=shop_windows.GLASS)])).encode()
    head += b" " * (-len(head) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sIIII", b"glTF", 2, 28 + len(head) + len(body), len(head), 0x4E4F534A) + head)
        f.write(struct.pack("<II", len(body), 0x004E4942) + body)


def main():
    with tempfile.TemporaryDirectory() as folder:
        # The two windows drew the same number; the third pane is 40 cm wide and the fourth is over a door.
        write_glb(os.path.join(folder, "made.glb"), [
            (0, [pane(0, 10, 0, 4, 5.0, 0.5)]),
            (1, [pane(1, 3, 0.5, 3, 5.2, 0.25), pane(8, 9.5, 0.5, 3, 5.2, 0.25), pane(4, 4.4, 1, 2, 5.2, 0.75), pane(5, 6, 2.6, 3, 5.2, 0.9)])])
        out = os.path.join(folder, "out", "made.windows.csv")
        assert shop_windows.main(["--fronts", folder, "--out", out]) == 0
        with open(out, encoding="utf-8") as f:
            rows = [[float(v) for v in r[1:]] for r in list(csv.reader(f))[1:]]
    assert sorted(rows) == [[520.0, 200.0, -1.0, 0.0, 200.0], [520.0, 875.0, -1.0, 0.0, 150.0]], rows
    print("shop_windows_check: all good")


if __name__ == "__main__":
    main()
