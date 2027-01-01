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
import csv
import json
import os
import sys
import zlib

import cv2
import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(1, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import signs
import street
from panel import JOIN, SKIRT, Mesh, add_dormers, add_front, corners, join_of, relief, to_world, write_glb
from rectify import PX, extend, more_walls, walls

HERE = os.path.dirname(os.path.abspath(__file__))
MARGIN = 8          # px of replicated edge round each picture of the atlas
ATLAS_W = 4096      # and the most its height may be
LOW_PX = [125.0 - 2.5 * i for i in range(26)]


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


def roof_strip(upper, y_top, top, attic, w):
    """Foot of the roof above the eaves: plain slate with its seams, and the dormers cut out of the picture
    of the storeys along their outline (the sky between them would be painted on the wall of the map)."""
    h = int(round((attic["top"] - top) * PX))
    out = np.full((h, w, 3), attic["roof"], np.float32)
    out *= 1 + 0.05 * np.sin(np.arange(h) * 2 * np.pi / (0.22 * PX))[:, None, None]       # rows of slates
    out[:, ::int(0.6 * PX)] *= 0.8
    for d in attic.get("dormers", []):
        line = np.array(d["line"], np.float32)
        mask = np.zeros((h, w), np.uint8)
        cv2.fillPoly(mask, [np.round((line * [1, -1] + [0, attic["top"]]) * PX).astype(np.int32)], 255)
        a, b = int(line[:, 0].min() * PX), min(int(line[:, 0].max() * PX) + 1, w)
        x, y = int((line[:, 0].min() + d.get("from", 0)) * PX), int(round((y_top - attic["top"]) * PX))
        m = cv2.GaussianBlur(mask, (3, 3), 0)[:, a:b, None] / 255.0
        out[:, a:b] = upper[y:y + h, x:x + b - a] * m + out[:, a:b] * (1 - m)
    return np.clip(out, 0, 255).astype(np.uint8)


def blend_down(low, wall, join):
    """Give the head of a street picture the colours of the storey just above it, faded over 1.5 m."""
    y0 = max(wall["y_cut"] + 0.05, join - 0.8)
    a = low[:int((street.Y1 - y0) * street.G)]
    b = wall["upper"][int((wall["y_top"] - street.Y1) * PX):int((wall["y_top"] - y0) * PX)]
    b = cv2.resize(b, (a.shape[1], a.shape[0]), interpolation=cv2.INTER_AREA)
    k = int(2 * street.G) | 1
    mean = lambda p: cv2.blur(p.astype(np.float32).mean(0)[None], (k, 1), borderType=cv2.BORDER_REPLICATE)
    gain = np.clip(mean(b) / np.maximum(mean(a), 4), 0.6, 1.7)
    y = street.Y1 - np.arange(low.shape[0]) / street.G
    f = np.clip(1 - (join - y) / 1.5, 0, 1).astype(np.float32)[:, None, None]
    return np.clip(low * (1 + (gain - 1) * f), 0, 255).astype(np.uint8)


def letter(img, c, row, col):
    """Write a name again that no picture shows sharp: {"box": where it stands, "text", "ink", "type",
    "plain": [u0, u1] of the same fascia without letters, which covers the old ones first}."""
    u0, y0, u1, y1 = c["box"]
    at = np.s_[row(y1):row(y0), col(u0):col(u1)]
    plain = np.median(img[row(y1):row(y0), col(c["plain"][0]):col(c["plain"][1])], axis=1, keepdims=True)
    h, w = img[at].shape[:2]
    side = [np.median(img[row(y1):row(y0), max(0, i):i + 8], axis=(0, 1)) for i in (col(u0) - 9, col(u1) + 1)
            if 0 <= i < img.shape[1] - 1]                                     # the fascia fades along the shop
    if side:
        t = np.linspace(0, 1, w)[None, :, None]
        gain = (side[0] * (1 - t) + side[-1] * t) / np.maximum(np.median(plain, axis=(0, 1)), 1)
        plain = plain * np.clip(gain, 0.7, 1.4)
    big = Image.new("RGBA", (4 * w, 4 * h), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    f, (l, t, r, b) = signs.fit_text(d, c["text"], signs.font_path(c["type"]), int(3.8 * w), int(2.9 * h))
    x, y = (4 * w - (r - l)) / 2 - l, (4 * h - (b - t)) / 2 - t
    d.text((x + 5, y + 7), c["text"], font=f, fill=(20, 18, 16, 170))          # their shadow on the fascia
    d.text((x, y), c["text"], font=f, fill=(*signs.hex_rgb(c["ink"]), 255))
    text = np.asarray(big.resize((w, h), Image.LANCZOS)).astype(np.float32)
    a = text[..., 3:] / 255
    img[at] = np.clip(plain * (1 - a) + text[..., 2::-1] * a, 0, 255).astype(np.uint8)


def credits(block):
    """Authors and licences of a block: the survey from the air, then its street pictures (credits.csv)."""
    with open(os.path.join(HERE, "credits.csv"), encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if block in r["blocks"].split()]
    return ["Métropole de Lyon (Licence Ouverte 2.0)"] + sorted({"%(author)s (Panoramax, %(licence)s)" % r for r in rows})


def veil(part):
    """Blur a piece of picture in place, beyond recognition (a face on a poster), fading at its edge."""
    h, w = part.shape[:2]
    few = cv2.resize(part, (4, 5), interpolation=cv2.INTER_AREA)
    y, x = np.mgrid[0:h, 0:w]
    away = np.hypot((x + 0.5) / w - 0.5, (y + 0.5) / h - 0.5) * 2
    k = np.clip((1.0 - away) / 0.2, 0, 1)[..., None]
    part[:] = (cv2.resize(few, (w, h), interpolation=cv2.INTER_CUBIC) * k + part * (1 - k)).astype(np.uint8)


def picture(fronts, spec, block, strip, low_px):
    """Clean pictures of a front: from the attic down to JOIN, then from JOIN to SKIRT under the
    pavement at low_px per metre when a street picture gives the ground floor (PX otherwise)."""
    wall = fronts[spec["front"]]
    y_top, length = wall["y_top"], spec["L"]
    pics = dict(upper=[wall["upper"].copy(), y_top, PX], ground=[wall["ground"], y_top, PX],
                street=[wall.get("street"), street.Y1, street.G])
    row = lambda y, pic="upper": int(round((pics[pic][1] - y) * pics[pic][2]))
    col = lambda u, pic="upper": int(round(u * pics[pic][2]))
    join = join_of(spec, block)
    if "street" in spec:
        pics["street"][0] = blend_down(pics["street"][0], wall, join)
    for c in spec.get("copy", []):
        pic, other = c["pic"], c.get("from_pic", c["pic"])
        u0, y0, u1, y1 = c["to"]
        dst, src = pics[pic][0], pics[other][0]
        if "from_front" in c:       # the same bay on another front of the building
            src = fronts[c["from_front"]][other]
        h, w = row(y0, pic) - row(y1, pic), col(u1, pic) - col(u0, pic)
        a, b = row(c["from"][1], other) - h, col(c["from"][0], other)
        patch = src[a:a + h, b:b + w]
        if "tile" in c:             # a piece of plain wall, this wide, repeated
            patch = tile_to(src[a:a + h, b:b + col(c["tile"], other)], w, h)
        if c.get("mirror"):
            patch = patch[:, ::-1]
        mask = np.zeros((h, w), np.float32)
        mask[4:-4, 4 if u0 > 0.02 else 0:w - 4 if u1 < spec["L"] - 0.02 else w] = 1      # whole up to the end of the front
        mask = cv2.GaussianBlur(mask, (9, 9), 0)[..., None]
        part = dst[row(y1, pic):row(y0, pic), col(u0, pic):col(u1, pic)]
        part[:] = (patch * mask + part * (1 - mask)).astype(np.uint8)
    for pic in ("upper", "street"):
        lines = [e for e in spec.get("erase", []) if e.get("pic", "upper") == pic]
        if lines:
            mask = np.zeros(pics[pic][0].shape[:2], np.uint8)
            for e in lines:
                pts = np.array([[col(u, pic), row(y, pic)] for u, y in e["line"]], np.int32)
                cv2.polylines(mask, [pts], False, 255, max(2, int(2 * e["r"] * pics[pic][2])))
            pics[pic][0] = cv2.inpaint(pics[pic][0], mask, 5, cv2.INPAINT_TELEA)
    for c in spec.get("letters", []):
        letter(pics["street"][0], c, lambda y: row(y, "street"), lambda u: col(u, "street"))
    for u0, y0, u1, y1 in spec.get("blur", []):
        veil(pics["street"][0][row(y1, "street"):row(y0, "street"), col(u0, "street"):col(u1, "street")])
    img = pics["upper"][0]
    if spec.get("haze", spec.get("cornice", False)):
        img = clear_haze(img, y_top, spec["top"])
    if "street" in spec:
        raw = pics["street"][0][row(join, "street"):row(spec["base"], "street"), :col(length, "street")]
    else:
        # undo the overlap of the two pictures
        cut, low_px = row(wall["y_cut"]), PX
        raw = img[row(JOIN):cut]
        if pics["ground"][0] is not None:
            raw = np.concatenate([raw, pics["ground"][0][cut + int(block["seam"] * PX):row(spec["base"])]])
        raw = raw[:, :col(length)]
    # the ground floor is stretched from the pavement of the map to JOIN
    size = (int(round(length * low_px)), int(round((JOIN - block["ground"]) * low_px)))
    how = cv2.INTER_AREA if low_px < street.G and "street" in spec else cv2.INTER_CUBIC
    low = cv2.resize(raw, size, interpolation=how)
    foot = low[-max(2, int(0.1 * low_px)):].mean((0, 1)).astype(np.uint8)       # under the pavement: one plain colour
    low = np.concatenate([low, np.full((int(SKIRT * low_px), low.shape[1], 3), foot, np.uint8)])
    if spec.get("alone"):       # no storeys: the street picture goes on above JOIN, as sharp as below
        size = (int(round(length * street.G)), int(round((spec["top"] - JOIN) * street.G)))
        high = pics["street"][0][row(spec["top"], "street"):row(join, "street"), :col(length, "street")]
        return dict(high=cv2.resize(high, size, interpolation=cv2.INTER_AREA), low=low, low_px=low_px, top=spec["top"], px=street.G)
    img = img[:row(join), :col(length)]
    w = img.shape[1]
    top = row(spec["top"])
    if spec.get("cornice"):
        b0, b1 = spec["bands"][0], spec["bands"][1]
        a, b = top, row(min(b0[0], b1[0]))
        ref = img[row(17.5):row(5.5)]
        at = block["cornice"] if spec["cornice"] is True else spec["cornice"]
        img[a:b] = match(tile_to(strip(at), w, b - a), ref)
    whole, img = img, img[top:]
    if "street" in spec:
        img = cv2.resize(img, (w, int(round((spec["top"] - JOIN) * PX))), interpolation=cv2.INTER_CUBIC)
    h = row(spec["top"]) - row(block["attic"]["top"])
    if h > 0 and "roof" in block["attic"]:
        img = np.concatenate([roof_strip(whole, y_top, spec["top"], block["attic"], w), img])
    elif h > 0:
        img = np.concatenate([tile_to(strip(block["attic"]), w, h).astype(np.uint8), img])
    return dict(high=img, low=low, low_px=low_px, top=block["attic"]["top"])


def own(spec, block):
    """The block as this front sees it: a street that slopes has a pavement of its own for each front, and
    a front that is shown up to its eaves needs no attic strip above."""
    ends = dict(top=spec["top"]) if spec.get("attic") is False else spec.get("attic", block.get("attic"))
    return dict(block, ground=spec.get("ground", block["ground"]), attic=ends)


def pow2(v):
    return 1 << int(np.ceil(np.log2(v)))


def shelves(sizes):
    """Place of every picture in the atlas, tallest first, each on the first shelf with room for it,
    and the height they take."""
    rows, place = [], {}        # rows: [top, width taken]
    height = 0
    for k in sorted(sizes, key=lambda k: -sizes[k][0]):
        h, w = (v + 2 * MARGIN for v in sizes[k])
        if w > ATLAS_W:
            return {}, 2 * ATLAS_W
        row = next((r for r in rows if r[1] + w <= ATLAS_W), None)
        if row is None:
            row = [height, 0]
            rows.append(row)
            height += h
        place[k] = (row[1] + MARGIN, row[0] + MARGIN)
        row[1] += w
    return place, height


def build(block_name, src, out):
    with open(os.path.join(HERE, "blocks", block_name + ".json"), encoding="utf-8") as f:
        block = json.load(f)
    fronts = more_walls(walls(block_name, src), block)
    others = {block_name: fronts}

    def strip(at):          # {"front", "box"}, or the same with the "block" it is borrowed from
        name = at.get("block", block_name)
        if name not in others:
            others[name] = walls(name, src)
        w = others[name][at["front"]]
        return crop(w["upper"], w["y_top"], at["box"])

    for spec in block["fronts"]:
        if "extend" in spec:
            fronts[spec["front"]] = extend(fronts[spec["front"]], *spec["extend"])
        if "street" in spec:
            path = os.path.join(src, "%s-street-%d.png" % (block_name, spec["front"]))
            fronts[spec["front"]]["street"] = cv2.imread(path)
            high = cv2.imread(path.replace("-street-", "-storeys-"))
            fronts[spec["front"]]["upper"][:high.shape[0], :high.shape[1]] = high
    limit, high_px = block.get("atlas", [ATLAS_W, PX])
    for low_px in LOW_PX:          # the sharpest ground floors that the atlas can hold
        pics = {s["front"]: picture(fronts, s, own(s, block), strip, low_px) for s in block["fronts"]}
        for p in pics.values():
            if "px" in p:
                continue
            p["px"] = high_px
            if high_px != PX:
                size = [int(round(v * high_px / PX)) for v in p["high"].shape[1::-1]]
                p["high"] = cv2.resize(p["high"], size, interpolation=cv2.INTER_AREA)
        place, height = shelves({(k, part): p[part].shape[:2] for k, p in pics.items() for part in ("high", "low")})
        if height <= limit:
            break
    for spec in block["fronts"]:
        if spec.get("tone_of"):    # the same building, photographed from two places
            p, other = pics[spec["front"]], pics[spec["tone_of"]]
            a, b = (int((p["top"] - y) * p["px"]) for y in (18.5, 5.5))
            p["high"][a:b] = match(p["high"][a:b].astype(np.float32), other["high"][a:b])
    size = (ATLAS_W, pow2(height))
    atlas = np.full((size[1], size[0], 3), 128, np.uint8)
    mesh, area = Mesh(), 0.0
    corners(block["fronts"], fronts)
    for spec in block["fronts"]:
        k = spec["front"]
        wall, p, here = fronts[k], pics[k], own(spec, block)
        for part in ("high", "low"):
            x, y = place[k, part]
            h, w = p[part].shape[:2]
            atlas[y - MARGIN:y + h + MARGIN, x - MARGIN:x + w + MARGIN] = cv2.copyMakeBorder(
                p[part], MARGIN, MARGIN, MARGIN, MARGIN, cv2.BORDER_REPLICATE)
        us, ys, cells = relief(spec, here, wall["y_cut"], zlib.crc32(("%s-%d" % (block_name, k)).encode()))

        def uv_of(u, v, low, k=k, p=p):
            x, y = place[k, "low" if low else "high"]
            px, head = (p["low_px"], JOIN) if low else (p["px"], p["top"])
            return [(x + u * px) / size[0], (y + (head - v) * px) / size[1]]
        add_front(mesh, wall, spec, us, ys, cells, uv_of, lambda y: to_world(y, spec, here, wall["y_cut"]))
        add_dormers(mesh, wall, spec, here["attic"], uv_of)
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
               texture=dict(size=size, px_per_m=high_px, ground_px_per_m=max(p["low_px"] for p in pics.values()),
                            bc1_mb_with_mips=round(size[0] * size[1] / 2 * 4 / 3 / 1048576, 1)),
               credits=credits(block_name))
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
