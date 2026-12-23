"""One photographed ground floor, to close an opening that the map leaves in a building.

  python3 street.py fetch --pano <folder> rez-bellecour
  python3 ground.py rez-bellecour --pano <folder> --out <folder>

The map leaves out the ground floor in front of an interior that the player can enter
(tools/city/interior_cutouts.py): as long as the game runs without its interiors, the street shows a
dark empty hall there. This panel closes it and stops at the storey above, which stays the map's.
Same relief, same files and same import as the fronts of build.py; take the block away
(GTP_PHOTO_FRONTS_BLOCKS) when the interiors are on.

blocks/<block>.json gives heights in metres above the pavement and places in metres from the left end:
"cameras": for each picture taken on foot, where to look ("look": yaw from its middle column, pitch,
roll, width of the view in degrees, columns, rows), what the wall shows there ("pairs": [u, y, column,
row]) and the stretch it paints; "copies": what stood before the wall is covered with a clean piece of
it, repeated as in a mirror or stretched. Needs opencv.
"""

import argparse
import json
import os

import cv2
import numpy as np

from panel import SKIRT, Mesh, add_front, relief, write_glb
from street import on_picture

HERE = os.path.dirname(os.path.abspath(__file__))
PX = 125.0
SIZE = (2048, 1024)
MARGIN = 8


def look(img, yaw, pitch, roll, wide, cols, rows):
    """A flat view of a 360 degree picture."""
    f = cols / 2 / np.tan(np.radians(wide / 2))
    x, y = np.meshgrid(np.arange(cols) - cols / 2, np.arange(rows) - rows / 2)
    r, p = np.radians([roll, pitch])
    x, y = x * np.cos(r) - y * np.sin(r), x * np.sin(r) + y * np.cos(r)
    up, ahead = -y * np.cos(p) + f * np.sin(p), y * np.sin(p) + f * np.cos(p)
    return on_picture(img, np.arctan2(x, ahead) + np.radians(yaw), np.arctan2(up, np.hypot(x, ahead)))


def flat(img, cam, top, bottom):
    """The stretch of wall that a picture paints, straightened."""
    p = np.array(cam["pairs"], float)
    a, b = cam["paints"]
    fit = cv2.findHomography(np.c_[(p[:, 0] - a) * PX, (top - p[:, 1]) * PX], p[:, 2:])[0]
    size = (int(round((b - a) * PX)), int(round((top - bottom) * PX)))
    return cv2.warpPerspective(look(img, *cam["look"]), fit, size, flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP)


def cover(img, top, to, src, tile=False, tone=True):
    """Paint the box `to` with the box `src` of the same picture: [u0, y0, u1, y1]."""
    box = lambda b: (int(round(b[0] * PX)), int(round((top - b[3]) * PX)), int(round(b[2] * PX)), int(round((top - b[1]) * PX)))
    x0, y0, x1, y1 = box(to)
    a, b, c, d = box(src)
    y1, x1, d = min(y1, img.shape[0]), min(x1, img.shape[1]), min(d, img.shape[0])
    piece = img[b:d, a:c]
    if tile:
        both = np.concatenate([piece, piece[:, ::-1]], 1)
        piece = np.concatenate([both] * ((x1 - x0) // both.shape[1] + 1), 1)[:, :x1 - x0]
    if tile and tone:           # the tone of what stays just above
        level = lambda p: np.median(p.reshape(-1, 3), 0)
        above = img[y0 - int(0.3 * PX):y0 - 4, x0 + 4:x1 - 4]
        piece = np.clip(piece * np.clip(level(above) / level(piece[:int(0.3 * PX)]), 0.6, 1.5), 0, 255)
    new = cv2.resize(piece, (x1 - x0, y1 - y0), interpolation=cv2.INTER_AREA if piece.shape[0] > y1 - y0 else cv2.INTER_LINEAR)
    soft = np.zeros(img.shape[:2], np.float32)
    soft[y0:y1, x0:x1] = 1
    soft = cv2.blur(soft, (5, 5))[..., None]
    full = img.astype(np.float32)
    full[y0:y1, x0:x1] = new
    edge = np.s_[max(0, y0 - 3):y1 + 3, max(0, x0 - 3):x1 + 3]
    around = cv2.copyMakeBorder(new, 3, 3, 3, 3, cv2.BORDER_REPLICATE)
    around = around[max(0, 3 - y0):, max(0, 3 - x0):][:full[edge].shape[0], :full[edge].shape[1]]
    img[edge] = np.clip(img[edge] * (1 - soft[edge]) + around * soft[edge], 0, 255).astype(np.uint8)


def paint(block, pano, bottom=-0.05):
    top = block["top"]
    stretches = sorted(block["cameras"].items(), key=lambda c: c[1]["paints"][0])
    img = np.concatenate([flat(cv2.imread(os.path.join(pano, i + ".jpg")), cam, top, bottom) for i, cam in stretches], 1)
    for c in block["copies"]:
        cover(img, top, c["to"], c["from"], c.get("tile", False), c.get("tone", True))
    return np.clip(img * block.get("light", 1.0), 0, 255).astype(np.uint8)


def build(name, pano, out):
    with open(os.path.join(HERE, "blocks", name + ".json"), encoding="utf-8") as f:
        block = json.load(f)
    img = paint(block, pano)
    a, b = np.array(block["wall"]["from"], float), np.array(block["wall"]["to"], float)
    length = float(np.hypot(*(b - a)))
    wall = dict(org=a, t=(b - a) / length, L=length)
    ground, wide = block["ground"], img.shape[1] / PX
    k = length / wide                       # the picture is laid on the wall of the map, end to end
    box = lambda o: [o[0] * k, o[1] + ground, o[2] * k, o[3] + ground]
    spec = dict(front=0, L=length, top=block["top"] + ground, base=ground, windows=[], shop=[box(o) for o in block["shop"]],
                bands=[[lo + ground, hi + ground, d] for lo, hi, d in block["bands"]], gap=block.get("gap", [0, 0]),
                awnings=[[[p[0] * k, p[1] * k, p[2] + ground], [q[0] * k, q[1] * k, q[2] + ground], fall, reach]
                         for p, q, fall, reach in block["awnings"]])
    us, ys, cells = relief(spec, dict(ground=ground, seam=0.0, attic=dict(top=spec["top"])), 0.0, 1)
    h, w = SIZE[1] - 2 * MARGIN, SIZE[0] - 2 * MARGIN
    tall = block["top"] + 0.05

    def uv_of(u, y, _low):
        v = min((spec["top"] - y) / tall, 1.0)
        return [(MARGIN + u / length * w) / SIZE[0], (MARGIN + v * h) / SIZE[1]]
    mesh = Mesh()
    add_front(mesh, wall, spec, us, ys, cells, uv_of, lambda y: y)
    atlas = cv2.copyMakeBorder(cv2.resize(img, (w, h), interpolation=cv2.INTER_CUBIC), *[MARGIN] * 4, cv2.BORDER_REPLICATE)
    os.makedirs(out, exist_ok=True)
    slug = name.replace("-", "_")
    write_glb(os.path.join(out, name + ".glb"), "SM_PhotoFronts_" + slug, mesh)
    cv2.imwrite(os.path.join(out, "T_PhotoFronts_%s.png" % slug), atlas)
    P = np.array([p for s in mesh.slots.values() for p in s["P"]])
    ue = P[:, [0, 2, 1]] * 100
    man = dict(block=name, mesh="SM_PhotoFronts_" + slug, frame="x = E - 842498, z = 6519809 - N, y = NGF - 167.8 (m)",
               bounds_ue_cm=[round(float(v), 1) for v in (*ue.min(0), *ue.max(0))],
               triangles=sum(len(s["I"]) // 3 for s in mesh.slots.values()), wall_m2=round(length * (block["top"] + SKIRT)),
               openings=dict(Window=0, Shop=len(block["shop"])),
               texture=dict(size=SIZE, ground_px_per_m=round(w / length), bc1_mb_with_mips=round(SIZE[0] * SIZE[1] / 2 * 4 / 3 / 1048576, 1)),
               credits=block["credits"])
    with open(os.path.join(out, name + ".manifest.json"), "w", encoding="utf-8") as f:
        json.dump(man, f, indent=1, ensure_ascii=False)
    return man


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("block")
    ap.add_argument("--pano", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    print(json.dumps(build(a.block, a.pano, a.out), indent=1, ensure_ascii=False))
