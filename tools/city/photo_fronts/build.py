"""Photographed street fronts of a block, as thin panels to hang in front of the existing walls.

  python3 build.py ilot-133 --src <decoded pictures> --out <folder>

Writes <block>.glb (one mesh in the real frame, metres, three material slots: Wall, Window, Shop;
COLOR_0.r = a fixed random number per opening), T_<block>.png (one power-of-two colour atlas, so
that Unreal can stream it) and <block>.manifest.json (bounds, counts, texture memory, sources).

The panels stand OUT metres in front of the walls that are already in the map: nothing has to be
removed from it. Relief is real geometry, a height field cut along the openings and the mouldings:
openings are sunk by SUNK, string courses and cornices stand out by the depth given in
blocks/<block>.json. That file also names the places where the picture is repaired.
"""

import argparse
import json
import os
import struct
import zlib

import cv2
import numpy as np

from rectify import PX, walls

HERE = os.path.dirname(os.path.abspath(__file__))
OUT, SUNK, ATTIC, BACK = 0.22, 0.17, -0.12, 0.05   # m: panel, openings, attic strip, depth into the wall behind
JOIN = 5.0          # m: the ground-floor picture is stretched between the pavement and this level
SKIRT = 0.30        # m of panel below the pavement
MARGIN = 8          # px of replicated edge round each picture of the atlas
ATLAS_W = 4096


def crop(img, y_top, box):
    u0, y0, u1, y1 = box
    return img[int((y_top - y1) * PX):int((y_top - y0) * PX), int(u0 * PX):int(u1 * PX)]


def tile_to(strip, w, h):
    """Repeat a strip along the wall, at its own scale, with a short cross-fade at each joint."""
    k = 8
    strip = cv2.resize(strip, (strip.shape[1], h), interpolation=cv2.INTER_AREA).astype(np.float32)
    out = strip
    ramp = np.linspace(0, 1, k, dtype=np.float32)[None, :, None]
    while out.shape[1] < w:
        joint = out[:, -k:] * (1 - ramp) + strip[:, :k] * ramp
        out = np.concatenate([out[:, :-k], joint, strip[:, k:]], 1)
    return out[:, :w]


def match(strip, ref):
    """Give a strip the mean colour and contrast of the wall it is set on."""
    a, b = strip.reshape(-1, 3), ref.reshape(-1, 3).astype(np.float32)
    gain = np.clip(b.std(0) / (a.std(0) + 1e-3), 0.7, 1.3)
    return np.clip((strip - a.mean(0)) * gain + b.mean(0), 0, 255)


def clear_haze(img, y_top, top):
    """The top storeys were photographed from far below and are washed out: give each row the
    contrast and the dark level of the storeys from 6 to 13 m."""
    f = img.astype(np.float32)
    lum = f.mean(2)
    row = lambda y: int((y_top - y) * PX)
    ref = lum[row(13):row(6)]
    lo, hi = np.percentile(ref, 4), np.percentile(ref, 92)
    k = int(2.6 * PX) | 1
    for y in range(max(0, row(top)), row(12)):
        a, b = max(0, y - k // 2), y + k // 2
        if y % 4 == 0 or y == max(0, row(top)):
            l, h = np.percentile(lum[a:b:6, ::6], (4, 92))
            gain = float(np.clip((hi - lo) / max(h - l, 1), 1.0, 1.7))
        w = np.clip((row(12) - y) / (1.5 * PX), 0, 1)
        grey = f[y].mean(1, keepdims=True)
        tint = f[y].mean(0) - f[y].mean()
        line = grey + tint + (f[y] - grey - tint) * 0.45      # colour fringes of the lens
        f[y] += w * ((line - h) * gain + hi - f[y])
    return np.clip(f, 0, 255).astype(np.uint8)


def picture(wall, spec, block, strips):
    """Clean picture of a front from SKIRT under the pavement to the attic; returns it with its top altitude."""
    y_top, length = wall["y_top"], spec["L"]
    pics = dict(upper=wall["upper"].copy(), ground=wall["ground"])
    row = lambda y: int(round((y_top - y) * PX))
    col = lambda u: int(round(u * PX))
    for c in spec.get("copy", []):
        u0, y0, u1, y1 = c["to"]
        dst, src = pics[c["pic"]], pics[c.get("from_pic", c["pic"])]
        h, w = row(y0) - row(y1), col(u1) - col(u0)
        a, b = row(c["from"][1]) - h, col(c["from"][0])
        patch = src[a:a + h, b:b + w]
        if c.get("mirror"):
            patch = patch[:, ::-1]
        mask = np.zeros((h, w), np.float32)
        mask[4:-4, 4:-4] = 1
        mask = cv2.GaussianBlur(mask, (9, 9), 0)[..., None]
        part = dst[row(y1):row(y0), col(u0):col(u1)]
        part[:] = (patch * mask + part * (1 - mask)).astype(np.uint8)
    img = pics["upper"]
    if spec.get("erase"):
        mask = np.zeros(img.shape[:2], np.uint8)
        for e in spec["erase"]:
            pts = np.array([[col(u), row(y)] for u, y in e["line"]], np.int32)
            cv2.polylines(mask, [pts], False, 255, max(2, int(2 * e["r"] * PX)))
        img = cv2.inpaint(img, mask, 5, cv2.INPAINT_TELEA)
    if spec.get("haze", spec.get("cornice", False)):
        img = clear_haze(img, y_top, spec["top"])
    # ground floor: undo the overlap of the two pictures, then stretch from the pavement to JOIN
    cut = row(wall["y_cut"])
    full = img[:cut]
    if pics["ground"] is not None:
        g = pics["ground"][cut + int(block["seam"] * PX):row(spec["base"])]
        full = np.concatenate([full, g])
    a = row(JOIN)
    low = cv2.resize(full[a:], (full.shape[1], row(block["ground"]) - a), interpolation=cv2.INTER_CUBIC)
    skirt = np.repeat(low[-1:], int(SKIRT * PX), 0)
    img = np.concatenate([full[:a], low, skirt])[:, :col(length)]
    w = img.shape[1]
    top = row(spec["top"])
    if spec.get("cornice"):
        b0, b1 = spec["bands"][0], spec["bands"][1]
        a, b = top, row(min(b0[0], b1[0]))
        ref = img[row(17.5):row(5.5)]
        img[a:b] = match(tile_to(strips["cornice"], w, b - a), ref)
    h = row(spec["top"]) - row(block["attic"]["top"])
    attic = tile_to(strips["attic"], w, h).astype(np.uint8)
    return np.concatenate([attic, img[top:]]), block["attic"]["top"]


def to_world(y, spec, block, y_cut):
    """Altitude of an annotation (made on the raw pictures) on the finished panel."""
    if y >= JOIN:
        return y
    base = spec["base"] + block["seam"]
    c = y if y >= y_cut else y + block["seam"]
    return block["ground"] + (c - base) * (JOIN - block["ground"]) / (JOIN - base)


def relief(spec, block, y_cut, seed):
    """Height field of a front: cuts along u and y, depth, slot and random number of every cell."""
    fix = lambda y: to_world(y, spec, block, y_cut)
    length, y0, y1 = spec["L"], block["ground"] - SKIRT, block["attic"]["top"]
    holes = [(b, "Window") for b in spec["windows"]] + [(b, "Shop") for b in spec["shop"]] + \
        [(b, "Wall") for b in spec.get("blind", [])]
    holes = [((max(0, b[0]), fix(b[1]), min(length, b[2]), fix(b[3])), s) for b, s in holes if b[0] < length - 0.1]
    bands = [(fix(a), fix(b), d) for a, b, d in spec["bands"]]
    us = sorted({0.0, length, *[round(b[k], 3) for b, _ in holes for k in (0, 2)]})
    ys = sorted({y0, y1, spec["top"], *[round(b[k], 3) for b, _ in holes for k in (1, 3)],
                 *[round(b[k], 3) for b in bands for k in (0, 1)]})
    rng = np.random.default_rng(seed)
    rnd = [float(r) for r in rng.random(len(holes))]
    cells = {}
    for i in range(len(us) - 1):
        for j in range(len(ys) - 1):
            u, y = (us[i] + us[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2
            depth, slot, r = (ATTIC, "Wall", 0.0) if y > spec["top"] else (0.0, "Wall", 0.0)
            for a, b, d in bands:
                if a < y < b:
                    depth = d
            for k, (b, s) in enumerate(holes):
                if b[0] < u < b[2] and b[1] < y < b[3]:
                    depth, slot, r = -SUNK, s, rnd[k]
            cells[i, j] = (depth, slot, r)
    return us, ys, cells


class Mesh:
    def __init__(self):
        self.slots = {s: dict(P=[], N=[], T=[], C=[], I=[]) for s in ("Wall", "Window", "Shop")}

    def quad(self, slot, p, n, uv, r=0.0):
        s = self.slots[slot]
        k = len(s["P"])
        s["P"] += p
        s["N"] += [n] * 4
        s["T"] += uv
        s["C"] += [[r, 0.0, 0.0, 1.0]] * 4
        g = np.cross(np.subtract(p[1], p[0]), np.subtract(p[2], p[0]))
        s["I"] += [k, k + 1, k + 2, k, k + 2, k + 3] if g @ np.array(n) > 0 else [k, k + 2, k + 1, k, k + 3, k + 2]


def add_front(mesh, wall, spec, us, ys, cells, uv_of):
    org, t = wall["org"], wall["t"]
    n = np.array([-t[1], t[0]])
    e0, e1 = spec.get("ends", [0, 0])
    L = spec["L"]
    g0, g1 = spec.get("gap", [0, 0])       # measured by gap.py: the panel follows the wall of the map

    def at(u, y, d):
        # a corner end is lengthened with the depth so that two fronts meet on the mitre
        if e0 and u <= 0:
            u = -(OUT + d) * e0 / OUT
        if e1 and u >= L:
            u = L + (OUT + d) * e1 / OUT
        q = org + t * u + n * (OUT + d + g0 + (g1 - g0) * min(max(u / L, 0), 1))
        return [float(q[0]), float(y), float(q[1])]

    nu, ny = len(us) - 1, len(ys) - 1
    nn, tt = [float(n[0]), 0.0, float(n[1])], [float(t[0]), 0.0, float(t[1])]
    neg = [-v for v in tt]
    back = -OUT - BACK
    # faces, merged along u where depth, slot and opening are the same
    for j in range(ny):
        i = 0
        while i < nu:
            k = i
            while k + 1 < nu and cells[k + 1, j] == cells[i, j]:
                k += 1
            d, slot, r = cells[i, j]
            a, b, y0, y1 = us[i], us[k + 1], ys[j], ys[j + 1]
            mesh.quad(slot, [at(a, y0, d), at(b, y0, d), at(b, y1, d), at(a, y1, d)], nn,
                      [uv_of(a, y0), uv_of(b, y0), uv_of(b, y1), uv_of(a, y1)], r)
            i = k + 1
    # sides between two cells of different depth, painted with the edge of the outer one
    inset = 1.5 / PX
    for j in range(ny):
        y0, y1 = ys[j], ys[j + 1]
        for i in range(nu + 1):
            dl = cells[i - 1, j][0] if i else back
            dr = cells[i, j][0] if i < nu else back
            if (i == 0 and e0) or (i == nu and e1) or abs(dl - dr) < 1e-6:
                continue
            u, su = us[i], us[i] - inset if dl > dr else us[i] + inset
            mesh.quad("Wall", [at(u, y0, dl), at(u, y0, dr), at(u, y1, dr), at(u, y1, dl)], tt if dl > dr else neg,
                      [uv_of(su, y0), uv_of(su, y0), uv_of(su, y1), uv_of(su, y1)])
    for i in range(nu):
        a, b = us[i], us[i + 1]
        for j in range(1, ny + 1):
            dl = cells[i, j - 1][0]
            du = cells[i, j][0] if j < ny else back
            if abs(dl - du) < 1e-6:
                continue
            y, sy = ys[j], ys[j] - inset if dl > du else ys[j] + inset
            mesh.quad("Wall", [at(a, y, dl), at(b, y, dl), at(b, y, du), at(a, y, du)], [0, 1.0 if dl > du else -1.0, 0],
                      [uv_of(a, sy), uv_of(b, sy), uv_of(b, sy), uv_of(a, sy)])


def write_glb(path, name, mesh):
    blob, views, accs, prims, mats = b"", [], [], [], []
    for slot, s in mesh.slots.items():
        if not s["I"]:
            continue
        ref = {}
        for key, sem, typ in (("P", "POSITION", "VEC3"), ("N", "NORMAL", "VEC3"), ("T", "TEXCOORD_0", "VEC2"),
                              ("C", "COLOR_0", "VEC4"), ("I", None, "SCALAR")):
            a = np.array(s[key], np.uint32 if key == "I" else np.float32)
            views.append(dict(buffer=0, byteOffset=len(blob), byteLength=a.nbytes, target=34963 if key == "I" else 34962))
            acc = dict(bufferView=len(views) - 1, componentType=5125 if key == "I" else 5126, count=len(a), type=typ)
            if key == "P":
                acc.update(min=a.min(0).tolist(), max=a.max(0).tolist())
            accs.append(acc)
            blob += a.tobytes()
            if sem:
                ref[sem] = len(accs) - 1
            else:
                index = len(accs) - 1
        mats.append(dict(name="PhotoFront_" + slot, pbrMetallicRoughness=dict(metallicFactor=0.0, roughnessFactor=0.9)))
        prims.append(dict(attributes=ref, indices=index, material=len(mats) - 1))
    g = dict(asset=dict(version="2.0"), scene=0, scenes=[dict(nodes=[0])], nodes=[dict(name=name, mesh=0)],
             meshes=[dict(name=name, primitives=prims)], materials=mats, accessors=accs, bufferViews=views,
             buffers=[dict(byteLength=len(blob))])
    j = json.dumps(g, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(j) + len(blob)))
        f.write(struct.pack("<I4s", len(j), b"JSON") + j + struct.pack("<I4s", len(blob), b"BIN\0") + blob)


def pow2(v):
    return 1 << int(np.ceil(np.log2(v)))


def build(block_name, src, out):
    with open(os.path.join(HERE, "blocks", block_name + ".json"), encoding="utf-8") as f:
        block = json.load(f)
    fronts = walls(block_name, src)
    strips = {k: crop(fronts[block[k]["front"]]["upper"], fronts[block[k]["front"]]["y_top"], block[k]["box"])
              for k in ("cornice", "attic")}
    pics = [(spec, fronts[spec["front"]], *picture(fronts[spec["front"]], spec, block, strips)) for spec in block["fronts"]]
    by_front = {p[0]["front"]: p for p in pics}
    for spec, wall, img, top in pics:
        if spec.get("tone_of"):    # the same building, photographed from two places
            other = by_front[spec["tone_of"]]
            a, b = (int((top - y) * PX) for y in (18.5, 5.5))
            img[a:b] = match(img[a:b].astype(np.float32), other[2][a:b])
    # atlas: shelves, tallest first
    x = y = shelf = 0
    place = {}
    for k in sorted(range(len(pics)), key=lambda k: -pics[k][2].shape[0]):
        h, w = pics[k][2].shape[:2]
        if x + w + 2 * MARGIN > ATLAS_W:
            x, y, shelf = 0, y + shelf, 0
        place[k] = (x + MARGIN, y + MARGIN)
        x += w + 2 * MARGIN
        shelf = max(shelf, h + 2 * MARGIN)
    size = (ATLAS_W, pow2(y + shelf))
    atlas = np.full((size[1], size[0], 3), 128, np.uint8)
    mesh, area = Mesh(), 0.0
    for k, (spec, wall, img, top) in enumerate(pics):
        px, py = place[k]
        h, w = img.shape[:2]
        atlas[py - MARGIN:py + h + MARGIN, px - MARGIN:px + w + MARGIN] = cv2.copyMakeBorder(
            img, MARGIN, MARGIN, MARGIN, MARGIN, cv2.BORDER_REPLICATE)
        us, ys, cells = relief(spec, block, wall["y_cut"], zlib.crc32(("%s-%d" % (block_name, spec["front"])).encode()))
        uv_of = lambda u, v, px=px, py=py, top=top: [(px + u * PX) / size[0], (py + (top - v) * PX) / size[1]]
        add_front(mesh, wall, spec, us, ys, cells, uv_of)
        area += spec["L"] * (ys[-1] - ys[0])
    os.makedirs(out, exist_ok=True)
    name = "SM_PhotoFronts_" + block_name.replace("-", "_")
    write_glb(os.path.join(out, block_name + ".glb"), name, mesh)
    cv2.imwrite(os.path.join(out, "T_PhotoFronts_%s.png" % block_name.replace("-", "_")), atlas)
    P = np.array([p for s in mesh.slots.values() for p in s["P"]])
    ue = np.c_[P[:, 0], P[:, 2], P[:, 1]] * 100
    man = dict(block=block_name, mesh=name, frame="x = E - 842498, z = 6519809 - N, y = NGF - 167.8 (m)",
               bounds_ue_cm=[round(float(v), 1) for v in (*ue.min(0), *ue.max(0))],
               triangles=sum(len(s["I"]) // 3 for s in mesh.slots.values()), wall_m2=round(area),
               openings={s: len({c[0] for c in mesh.slots[s]["C"]}) for s in ("Window", "Shop")},
               texture=dict(size=size, px_per_m=PX, bc1_mb_with_mips=round(size[0] * size[1] / 2 * 4 / 3 / 1048576, 1)),
               credits=["Métropole de Lyon (Licence Ouverte)", "IGN (Licence Ouverte)", "ecartip (Panoramax)",
                        "nuxper_np, olimago, benoitdd (Panoramax, CC BY-SA 4.0)"])
    with open(os.path.join(out, block_name + ".manifest.json"), "w", encoding="utf-8") as f:
        json.dump(man, f, indent=1, ensure_ascii=False)
    return man


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("block")
    ap.add_argument("--src", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    print(json.dumps(build(a.block, a.src, a.out), indent=1, ensure_ascii=False))
