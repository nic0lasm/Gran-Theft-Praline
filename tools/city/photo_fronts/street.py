"""Sharp ground floors, from the Métropole de Lyon's own 360 degree street pictures (Panoramax).

  python3 street.py fetch    --pano <folder> --box X0 X1 Z0 Z1
  python3 street.py fetch    --pano <folder> <blocks that name their own pictures>
  python3 street.py register --pano <folder> --src <decoded pictures> --box X0 X1 Z0 Z1 ilot-133 ilot-134 ...
  python3 street.py paint    --pano <folder> --src <decoded pictures> ilot-133 [--fronts 1 4 5]

The published place of these pictures is off by 0.3 to 0.7 m, their level by some 5 degrees. The
upper storeys of the fronts are already known in the real frame (rectify.py): each picture is laid
on the walls round it, its details are matched with theirs, and the camera is solved from the
matches (hundreds of them, about 1 to 5 cm off on the wall). `paint` then takes the ground floor
of each front from the pictures that see it most squarely: one picture per stretch of wall, never
a blend, so that shop names stay as sharp as they were photographed. The joints fall where the two
pictures agree, away from what only one of them shows (a passer-by, a van, a bicycle), and the
colours follow the known upper storeys. The storeys are painted the same way, straight windows
and whole balconies. Writes in --src <block>-street-<front>.png (G px per metre, heights Y0 to Y1)
and <block>-storeys-<front>.png (PX per metre, STOREYS to the top). Needs opencv, scipy and pyproj.
"""

import argparse
import glob
import json
import os
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np

import walk
from rectify import PX, extend, more_walls, walls

G, Y0, Y1 = 125.0, -1.05, 6.2       # ground floors
STOREYS = 4.5                       # the storeys are painted from here up, at PX per metre
API = "https://api.panoramax.xyz/api/search?limit=1000&bbox=%f,%f,%f,%f"
E0, N0 = 842498, 6519809        # Lambert 93 origin of the frame


def meta_of(folder):
    path = os.path.join(folder, "meta.json")
    if not os.path.exists(path):
        return {}
    with open(path) as f:
        return json.load(f)


def get(folder, i, url):
    path = os.path.join(folder, i + ".jpg")
    if not os.path.exists(path):
        with urllib.request.urlopen(url, timeout=90) as r, open(path + ".part", "wb") as f:
            f.write(r.read())
        os.replace(path + ".part", path)


def fetch_named(folder, ids):
    """The pictures that a block file names itself, with their place, in its "cameras"."""
    os.makedirs(folder, exist_ok=True)
    with urllib.request.urlopen(API.split("?")[0] + "?ids=" + ",".join(ids), timeout=60) as r:
        items = json.load(r)["features"]
    for it in items:
        get(folder, it["id"], it["assets"]["hd"]["href"])
    return len(items)


def fetch(folder, box):
    """The Métropole's pictures of a box of the frame (Licence Ouverte only)."""
    import pyproj
    to_deg = pyproj.Transformer.from_crs(2154, 4326, always_xy=True).transform
    to_l93 = pyproj.Transformer.from_crs(4326, 2154, always_xy=True).transform
    a, b = to_deg(E0 + box[0], N0 - box[3]), to_deg(E0 + box[1], N0 - box[2])
    os.makedirs(folder, exist_ok=True)
    meta = meta_of(folder)
    with urllib.request.urlopen(API % (*a, *b), timeout=60) as r:
        items = json.load(r)["features"]
    for it in items:
        p = it["properties"]
        if p.get("license") != "etalab-2.0" or not p["geovisio:producer"].replace("-", " ").startswith("grand lyon"):
            continue
        e, n = to_l93(*it["geometry"]["coordinates"][:2])
        meta[it["id"]] = dict(x=e - E0, z=N0 - n, yaw=p["view:azimuth"], who=p["geovisio:producer"],
                              date=p["datetime"][:10], url=it["assets"]["hd"]["href"])
    with open(os.path.join(folder, "meta.json"), "w") as f:
        json.dump(meta, f)
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(lambda i: get(folder, i, meta[i]["url"]), meta))
    return len(meta)


# camera: q = [x, y, z, yaw, pitch, roll], degrees, yaw = compass bearing of the middle column

def rotation(yaw, pitch, roll):
    y, p, r = np.radians([yaw, pitch, roll])
    a = np.array([[np.cos(y), 0, np.sin(y)], [0, 1, 0], [-np.sin(y), 0, np.cos(y)]])
    b = np.array([[1, 0, 0], [0, np.cos(p), -np.sin(p)], [0, np.sin(p), np.cos(p)]])
    c = np.array([[np.cos(r), -np.sin(r), 0], [np.sin(r), np.cos(r), 0], [0, 0, 1]])
    return c @ b @ a


def in_camera(pts, q):
    return (pts - np.asarray(q[:3])) @ rotation(*q[3:]).T


def on_wall(w, uy):
    return np.c_[w["org"][0] + w["t"][0] * uy[:, 0], uy[:, 1], w["org"][1] + w["t"][1] * uy[:, 0]]


def on_picture(img, right, up):
    """Pixels of a 360 degree picture in given directions: angles from its middle column and the horizon."""
    h, width = img.shape[:2]
    a, b = (0.5 + right / (2 * np.pi)) % 1.0 * width - 0.5, (0.5 - up / np.pi) * h - 0.5
    return cv2.remap(img, a.astype(np.float32), b.astype(np.float32), cv2.INTER_CUBIC, borderMode=cv2.BORDER_WRAP)


def view(img, w, q, u0, u1, y0, y1, px, fit=None):
    """What the picture shows of the plane of wall w, from u0 to u1 and y0 to y1, at px per metre.
    `fit`: 3 x 3, from the places on the wall to the places where this picture shows them."""
    cols, rows = int(round((u1 - u0) * px)), int(round((y1 - y0) * px))
    u, y = np.meshgrid(u0 + (np.arange(cols) + 0.5) / px, y1 - (np.arange(rows) + 0.5) / px)
    uy = np.c_[u.ravel(), y.ravel()]
    if fit is not None:
        uy = np.c_[uy, np.ones(len(uy))] @ fit.T
        uy = uy[:, :2] / uy[:, 2:]
    c = in_camera(on_wall(w, uy), q)
    return on_picture(img, np.arctan2(c[:, 0], -c[:, 2]).reshape(rows, cols),
                      np.arctan2(c[:, 1], np.hypot(c[:, 0], c[:, 2])).reshape(rows, cols))


def station(w, q):
    """Place of a camera before a wall: metres along it, metres out of it (negative behind)."""
    c = np.array([q[0], q[2]]) - w["org"]
    return float(c @ w["t"]), float(c @ np.array([-w["t"][1], w["t"][0]]))


MATCH_PX = 40.0


def details(sift, img, u0, y1):
    k, d = sift.detectAndCompute(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), None)
    if d is None:
        return np.zeros((0, 2)), None
    p = np.array([a.pt for a in k]) / MATCH_PX
    return np.c_[u0 + p[:, 0], y1 - p[:, 1]], d


def register_one(sift, img, m, fronts):
    from scipy.optimize import least_squares
    q = np.array([m["x"], 2.4, m["z"], m["yaw"], 0, 0], float)
    count = err = None
    for reach, tol in ((3.5, 0.12), (1.0, 0.08), (0.35, 0.05)):
        rays, pts, count = [], [], []
        for w in fronts:
            s, d = station(w, q)
            u0, u1 = max(-2, s - 14), min(w["L"] + 2, s + 14)
            if not 2 < d < 22 or u1 - u0 < 4:
                continue
            p, e = details(sift, view(img, w, q, u0, u1, w["y_cut"] - 2, w["y_top"] + 2, MATCH_PX), u0, w["y_top"] + 2)
            if e is None or len(p) < 30:
                continue
            pairs = []
            for near in cv2.BFMatcher().knnMatch(e, w["desc"], k=8):
                near = [g for g in near if np.abs(p[g.queryIdx] - w["pts"][g.trainIdx]).max() < reach]
                if near and near[0].distance < 330 and (len(near) == 1 or near[0].distance < 0.85 * near[1].distance):
                    pairs.append((near[0].queryIdx, near[0].trainIdx))
            if len(pairs) < 12:
                continue
            i, j = np.array(pairs).T
            hom, ok = cv2.findHomography(p[i].astype(np.float32), w["pts"][j].astype(np.float32), cv2.RANSAC, tol)
            if hom is None or ok.sum() < 12:
                continue
            ok = ok.ravel() > 0
            count.append(int(ok.sum()))
            c = in_camera(on_wall(w, p[i][ok]), q)
            rays.append(c / np.linalg.norm(c, axis=1)[:, None])
            pts.append(on_wall(w, w["pts"][j][ok]))
        if not rays:
            return None
        rays, pts = np.concatenate(rays), np.concatenate(pts)

        def off(x):
            c = in_camera(pts, x)
            return (c / np.linalg.norm(c, axis=1)[:, None] - rays) * 8      # metres at 8 m

        q = least_squares(lambda x: np.r_[off(x).ravel() / 0.02, x[4:] / 3], q, loss="soft_l1").x
        err = float(np.median(np.linalg.norm(off(q), axis=1)))
    return dict(q=[round(float(v), 4) for v in q], matches=count, err_m=round(err, 3))


def register(folder, src, box, blocks, part=0, parts=1):
    sift = cv2.SIFT_create(6000, contrastThreshold=0.02)
    fronts = []
    for b in blocks:
        for w in walls(b, src):
            top = w["upper"][:int((w["y_top"] - w["y_cut"] - 0.7) * PX)]
            top = cv2.resize(top, None, fx=MATCH_PX / PX, fy=MATCH_PX / PX, interpolation=cv2.INTER_AREA)
            w["pts"], w["desc"] = details(sift, top, 0, w["y_top"])
            if w["desc"] is not None:
                fronts.append(w)
    meta, known = meta_of(folder), poses_of(folder, 0)
    todo = [i for i in sorted(meta) if box[0] < meta[i]["x"] < box[1] and box[2] < meta[i]["z"] < box[3]
            and i not in known][part::parts]
    path, out = os.path.join(folder, "poses-%s-%d.json" % (blocks[0], part)), {}
    if os.path.exists(path):
        with open(path) as f:
            out = json.load(f)
    for i in todo:
        r = register_one(sift, cv2.imread(os.path.join(folder, i + ".jpg")), meta[i], fronts)
        print(i[:8], r, flush=True)
        if r:
            out[i] = r
            with open(path, "w") as f:
                json.dump(out, f)


def poses_of(folder, least=50):
    out = {}
    for path in glob.glob(os.path.join(folder, "poses-*.json")):
        with open(path) as f:
            out.update({i: r["q"] for i, r in json.load(f).items() if max(r["matches"]) >= least})
    return out


def colours(w, img, q):
    """Gain per channel that gives a picture the colours of the upper storeys of the wall."""
    y0, y1 = w["y_cut"] + 1, min(w["y_cut"] + 8, w["y_top"] - 0.5)
    a = view(img, w, q, 0, w["L"], y0, y1, 20)
    b = w["upper"][int((w["y_top"] - y1) * PX):int((w["y_top"] - y0) * PX)]
    b = cv2.resize(b, (a.shape[1], a.shape[0]), interpolation=cv2.INTER_AREA)
    level = lambda p: np.array([np.percentile(p[..., k], (15, 85)).mean() for k in range(3)])
    return level(b) / np.maximum(level(a), 2)


def follow(v, w, y1, px):
    """Give a picture of the storeys the broad colours of the known one (2 m wide): the street
    pictures are washed out by the sky towards the top."""
    top = int(round((w["y_top"] - y1) * PX))
    known = w["upper"][top:top + int(round(v.shape[0] / px * PX))]
    size = (max(1, v.shape[1] // 8), max(1, v.shape[0] // 8))
    broad = lambda p: cv2.GaussianBlur(cv2.resize(p, size, interpolation=cv2.INTER_AREA).astype(np.float32), (0, 0),
                                       px / 8, borderType=cv2.BORDER_REPLICATE)
    ratio = np.clip(broad(known) / np.maximum(broad(v), 4), 0.4, 2.5)
    return v * cv2.resize(ratio, (v.shape[1], v.shape[0]), interpolation=cv2.INTER_LINEAR)


def agree(w, images, poses, near, anchor, wide=1.0):
    """Make the pictures of a wall agree. From 5 m away, half a degree is half a metre at the cornice:
    each picture is matched with its neighbour, starting from `anchor`, and gets the small plane
    transform (`fit` of view) that lays it on the anchor's. `wide`: how much too wide the anchor shows
    the wall, or the whole 3 x 3 transform of the anchor."""
    sift = cv2.SIFT_create(6000, contrastThreshold=0.02)
    y0, y1 = Y0, w["y_top"]
    seen = {}

    def of(j):
        if j not in seen:
            s, d, i = near[j]
            u0, u1 = max(-1, s - 11), min(w["L"] + 1, s + 11)
            seen[j] = details(sift, view(images(i), w, poses[i], u0, u1, y0, y1, MATCH_PX), u0, y1)
        return seen[j]
    start = next(j for j in range(len(near)) if near[j][2].startswith(anchor))
    fits = {start: np.diag([wide, 1.0, 1.0]) if np.isscalar(wide) else wide}
    for step in (1, -1):
        last, j = start, start + step
        while 0 <= j < len(near):
            (p, e), (r, g) = of(last), of(j)
            pairs = [m[0] for m in cv2.BFMatcher().knnMatch(e, g, k=2) if len(m) == 2 and m[0].distance < 0.8 * m[1].distance]
            a = np.array([p[m.queryIdx] for m in pairs], np.float32).reshape(-1, 2)
            b = np.array([r[m.trainIdx] for m in pairs], np.float32).reshape(-1, 2)
            keep = np.abs(a - b).max(1) < 2.5
            hom, ok = cv2.findHomography(a[keep], b[keep], cv2.RANSAC, 0.06) if keep.sum() > 30 else (None, None)
            if hom is not None and ok.sum() > 30:
                fits[j] = hom @ fits[last]
                last = j
            j += step
    return fits


def level_rows(v, y1, px):
    """The same for a wall that no earlier picture shows: the light stone of each height gets the
    level of the storeys from 6 to 9 m."""
    small = cv2.resize(v.max(2), (max(1, v.shape[1] // 6), v.shape[0]), interpolation=cv2.INTER_AREA)
    light = cv2.GaussianBlur(np.percentile(small, 70, axis=1).astype(np.float32)[:, None], (1, int(3 * px) | 1), 0)
    ref = np.median(light[int((y1 - 9) * px):int((y1 - 6) * px)])
    return v * np.clip(ref / np.maximum(light, 4), 0.4, 1.4)[..., None]


def paint(w, images, poses, use=None, avoid=(), px=G, y0=Y0, y1=Y1, anchor=None, wide=1.0):
    """Picture of a wall from y0 to y1; `use`: [[from, to, picture], ...] imposes the picture of a stretch,
    `anchor` names the picture that the others are laid on (see agree)."""
    near = []
    for i, q in poses.items():
        s, d = station(w, q)
        asked = any(i.startswith(v[2]) for v in use or [])
        if 2.5 < d < 16 and (asked or -5 < s < w["L"] + 5) and not any(i.startswith(a) for a in avoid):
            near.append((s, d, i))
    if not near:
        return None, []
    near.sort()
    fits = {j: None for j in range(len(near))}
    if anchor:
        fits = agree(w, images, poses, near, anchor, wide)
        near, fits = [near[j] for j in sorted(fits)], [fits[j] for j in sorted(fits)]
    cols, k = int(round(w["L"] * px)), 5
    u = (np.arange(cols) + 0.5) / px
    pics, slant = [], []
    for j, (s, d, i) in enumerate(near):
        img = images(i)
        v = view(img, w, poses[i], 0, cols / px, y0, y1, px, fits[j]).astype(np.float32)
        if y0 >= w["y_cut"] and "like" not in w:
            v = follow(v, w, y1, px)
        else:
            v = v * colours(w.get("like", w), img, poses[i])
            if y0 >= w["y_cut"]:
                v = level_rows(v, y1, px)
        pics.append(np.clip(v, 0, 255).astype(np.uint8))
        slant.append(np.abs(u - s) / d)
    n, w5, h5 = len(pics), cols // k, pics[0].shape[0] // k
    small = np.stack([cv2.resize(v, (w5, h5), interpolation=cv2.INTER_AREA) for v in pics]).astype(np.float32)
    slant = np.stack([np.interp((np.arange(w5) + 0.5) * k, np.arange(cols), s) for s in slant])
    best = np.argsort(slant, 0)[:min(7, n)]
    middle = np.stack([np.median(small[best[:, x], :, x], 0) for x in range(w5)], 1)
    odd = np.minimum(np.abs(small - middle).mean(-1), 40).mean(1)
    cost = odd + slant * 6 + (slant > 1.1) * 30
    for a, b, name in use or []:
        x = slice(int(a * px / k), int(np.ceil(b * px / k)))
        for j in range(n):
            if not near[j][2].startswith(name):
                cost[j, x] += 1e4
    total, back = cost.copy(), np.zeros((n, w5), int)
    for x in range(1, w5):
        a = small[:, :, x]
        change = np.abs(a[:, None] - a[None]).mean((2, 3)) * 3 + 20
        np.fill_diagonal(change, 0)
        t = total[:, x - 1][:, None] + change
        back[:, x] = t.argmin(0)
        total[:, x] += t.min(0)
    pick = np.zeros(w5, int)
    pick[-1] = total[:, -1].argmin()
    for x in range(w5 - 1, 0, -1):
        pick[x - 1] = back[pick[x], x]
    pick = pick[np.minimum(np.arange(cols) // k, w5 - 1)]
    out = np.zeros(pics[0].shape, np.float32)
    for j in np.unique(pick):
        out += pics[j] * cv2.blur((pick == j).astype(np.float32)[None], (int(px / 4) | 1, 1))[0][None, :, None]
    cuts = [0, *[x for x in range(1, cols) if pick[x] != pick[x - 1]], cols]
    return np.clip(out, 0, 255).astype(np.uint8), [[round(a / px, 2), round(b / px, 2), near[pick[a]][2][:8]]
                                                   for a, b in zip(cuts, cuts[1:])]


def seen_through(w, q, img, other, out, y0, y1, px):
    """The front as the picture placed at `q` shows it, painted with another one, for what stands `out` metres
    in front of the wall."""
    n = np.array([-w["t"][1], w["t"][0]])
    s, d = station(w, q)
    near = lambda v, eye: v + (eye - v) * out / d
    u0, u1, low, high = near(0, s), near(w["L"], s), near(y0, q[1]), near(y1, q[1])
    pic = view(img, dict(w, org=np.asarray(w["org"]) + n * out), other, u0, u1, low, high, px)
    return cv2.resize(pic, (int(round(w["L"] * px)), int(round((y1 - y0) * px))), interpolation=cv2.INTER_LINEAR)


def levelled(img, px, y1, feet, at=STOREYS):
    """The ground floor of a street that climbs more on the picture than on the map: `feet` gives, along the wall,
    [[u, pavement seen, pavement wanted], ...]. Each column is stretched between the pavement and `at`, where the
    storeys start; nothing moves above."""
    rows, cols = img.shape[:2]
    u, seen, wanted = np.array(feet, float).T
    x = (np.arange(cols) + 0.5) / px
    seen, wanted = np.interp(x, u, seen)[None], np.interp(x, u, wanted)[None]
    y = y1 - (np.arange(rows)[:, None] + 0.5) / px
    between = seen + (y - wanted) * (at - seen) / (at - wanted)
    y = np.where(y > at, y, np.where(y < wanted, y - wanted + seen, between))
    across = np.repeat(np.arange(cols, dtype=np.float32)[None], rows, 0)
    return cv2.remap(img, across, ((y1 - y) * px - 0.5).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def paint_strips(w, images, poses, spec, px=G, y0=Y0, y1=Y1):
    """Along a narrow street, each bay from the picture that stands before it: `spec["strips"]`, [[to, picture],
    ...] from left to right, and `spec["high_strips"]` for the storeys. The joints are where the block file
    puts them, between two windows, because a balcony hides something else on each picture. The pictures must
    have been placed together. `patches` as for `clear`; a sixth value says how far out of the wall what they show
    stands. Each one gets the light of its neighbour at their joint, or the third
    value of its strip. `high_anchor`: the picture of the storeys that the others are laid on (see `agree`),
    `high_plane` its own small turn (see walk.plane_of). `feet`: see `levelled`."""
    strips = spec["strips"] if y0 == Y0 else spec["high_strips"]
    wall = w
    if y0 == Y0 and "out" in spec:     # a row of shops built in front of the wall: the pictures only agree on its plane
        w = dict(w, org=np.asarray(w["org"]) + np.array([-w["t"][1], w["t"][0]]) * spec["out"][0])
    cols = int(round(w["L"] * px))
    out, left, gain = np.zeros((int(round((y1 - y0) * px)), cols, 3), np.float32), 0.0, 1.0
    names, before = [], None
    half = 0.06                        # m, half the width of the fade
    u = (np.arange(cols) + 0.5) / px
    fits = {}
    if y0 != Y0 and "high_anchor" in spec:      # far up, a tenth of a degree is a step at every joint
        turn = walk.plane_of(spec["high_plane"]) if "high_plane" in spec else 1.0
        near = sorted({(*station(w, poses[i]), i) for _, name, *_ in strips for i in poses if i.startswith(name)})
        fits = {near[j][2]: fit for j, fit in agree(w, images, poses, near, spec["high_anchor"], turn).items()}
    for to, name, *own in strips:
        i = next(i for i in poses if i.startswith(name))
        pic = view(images(i), w, poses[i], 0, w["L"], y0, y1, px, fits.get(i)).astype(np.float32)
        if before is not None:
            near = np.s_[:, max(0, int((left - 0.8) * px)):int((left + 0.8) * px)]
            level = lambda p: np.percentile(p[near].max(2), (30, 50, 70)).mean() + 1
            gain = own[0] if own else np.clip(gain * level(before) / level(pic), 0.67, 1.5)
        ramp = lambda at: np.clip((u - at) / (2 * half) + 0.5, 0, 1)
        part = (ramp(left) if before is not None else 1.0) * (1 - ramp(to) if to < w["L"] else 1.0)
        out += np.clip(pic * gain, 0, 255) * (np.ones(cols) * part)[None, :, None]
        names.append([round(left, 2), round(min(to, w["L"]), 2), i[:8]])
        before, left = pic, to
    if y0 == Y0:
        out = np.clip(out * np.array(spec.get("light", 1.0), np.float32), 0, 255)
        for a, b, c, d, name, *stands in spec.get("patches", []):
            i = next(i for i in poses if i.startswith(name))
            if stands:                 # a valance: the pictures only agree on its own plane, that far out of the wall
                under = next(n for left, to, n in names if left <= (a + c) / 2 <= to)
                pic = seen_through(w, poses[next(i for i in poses if i.startswith(under))], images(i), poses[i], stands[0], y0, y1, px)
            else:
                pic = view(images(i), w, poses[i], 0, w["L"], y0, y1, px)
            out = walk.patched(out, pic, [int(round(v)) for v in (a * px, (y1 - d) * px, c * px, (y1 - b) * px)], px).astype(np.float32)
        if "feet" in spec:
            out = levelled(out, px, y1, spec["feet"])
    elif "stone" in spec:
        out = walk.even(np.clip(out, 0, 255).astype(np.uint8), y1, px, spec["stone"])
    if y0 != Y0 and "out" in spec:     # and where those shops go on above the joint of the two pictures
        low = paint_strips(wall, images, poses, spec, px)[0][int(round((Y1 - spec["out"][1]) * px)):int(round((Y1 - y0) * px))]
        out[len(out) - len(low):] = low
    return np.clip(out, 0, 255).astype(np.uint8), names


def paint_clear(w, images, poses, spec, px=G, y0=Y0, y1=Y1):
    """The same from pictures taken on foot, `spec["pictures"]`, the preferred one first (see walk.py).
    `spec["high_pictures"]`: others for the storeys, when the ground floor was taken from close by."""
    names = spec["pictures"] if y0 == Y0 else spec.get("high_pictures", spec["pictures"])
    near = []
    for name in names:
        i = next(i for i in poses if i.startswith(name))
        near.append((*station(w, poses[i]), i))
    first = near[0][2]
    near.sort()
    fits = agree(w, images, poses, near, first, walk.plane_of(spec["plane"]) if "plane" in spec else 1.0)
    order = sorted(fits, key=lambda j: [near[j][2].startswith(n) for n in names].index(True))
    pics = np.stack([view(images(near[j][2]), w, poses[near[j][2]], 0, w["L"], y0, y1, px, fits[j]) for j in order])
    img = walk.clear(pics, spec["clear"], px) if len(pics) > 2 else pics[0]
    if y0 == Y0:
        img = np.clip(img * spec.get("light", 1.0), 0, 255).astype(np.uint8)
        for u0, v0, u1, v1, name, *own in spec.get("patches", []):
            if own:             # too far away to be laid on the others: its own `plane`
                i = next(i for i in poses if i.startswith(name))
                pic = view(images(i), w, poses[i], 0, w["L"], y0, y1, px, walk.plane_of(own[0]))
            else:
                pic = pics[next(k for k, j in enumerate(order) if near[j][2].startswith(name))]
            box = [int(round(v)) for v in (u0 * px, (y1 - v1) * px, u1 * px, (y1 - v0) * px)]
            img = walk.patched(img, pic, box, px)
    elif "stone" in spec:
        img = walk.even(img, y1, px, spec["stone"])
    return img, [near[j][2][:8] for j in order]


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("step", choices=("fetch", "register", "paint"))
    ap.add_argument("blocks", nargs="*")
    ap.add_argument("--pano", required=True)
    ap.add_argument("--src")
    ap.add_argument("--box", nargs=4, type=float)
    ap.add_argument("--fronts", nargs="*", type=int)
    ap.add_argument("--part", type=int, default=0)
    ap.add_argument("--parts", type=int, default=1)
    a = ap.parse_args()
    def block_of(b):
        note = os.path.join(os.path.dirname(os.path.abspath(__file__)), "blocks", b + ".json")
        if not os.path.exists(note):
            return {}
        with open(note, encoding="utf-8") as f:
            return json.load(f)
    if a.step == "fetch":
        if a.box:
            print(fetch(a.pano, a.box), "pictures")
        for b in a.blocks:
            print(b, fetch_named(a.pano, list(block_of(b)["cameras"])), "pictures")
    elif a.step == "register":
        register(a.pano, a.src, a.box, a.blocks, a.part, a.parts)
    else:
        kept, order = {}, []

        def images(i):
            if i not in kept:
                if len(order) > 11:
                    kept.pop(order.pop(0))
                kept[i] = cv2.imread(os.path.join(a.pano, i + ".jpg"))
                order.append(i)
            return kept[i]
        poses = poses_of(a.pano)
        for b in a.blocks:
            block = block_of(b)
            known = {**poses, **block.get("cameras", {})}
            spec = {s["front"]: s for s in block.get("fronts", [])}
            for k, w in enumerate(more_walls(walls(b, a.src), block)):
                if a.fronts and k not in a.fronts:
                    continue
                w = extend(w, *spec.get(k, {}).get("extend", (0, 0)))
                s = spec.get(k, {}).get("street", {})
                if "clear" in s or "strips" in s:
                    how = paint_strips if "strips" in s else paint_clear
                    for name, at in (("street", (G, Y0, Y1)), ("storeys", (PX, STOREYS, w["y_top"]))):
                        img, used = how(w, images, known, s, *at)
                        print(b, k, name, used, flush=True)
                        cv2.imwrite(os.path.join(a.src, "%s-%s-%d.png" % (b, name, k)), img)
                    continue
                img, used = paint(w, images, known, s.get("use"), s.get("avoid", ()), anchor=s.get("anchor"), wide=s.get("wide", 1.0))
                print(b, k, used, flush=True)
                if img is None:
                    continue
                cv2.imwrite(os.path.join(a.src, "%s-street-%d.png" % (b, k)), img)
                img, used = paint(w, images, known, s.get("use_storeys"), s.get("avoid", ()), PX, STOREYS, w["y_top"], s.get("anchor"),
                                  s.get("wide", 1.0))
                print(b, k, "storeys", used, flush=True)
                cv2.imwrite(os.path.join(a.src, "%s-storeys-%d.png" % (b, k)), img)
