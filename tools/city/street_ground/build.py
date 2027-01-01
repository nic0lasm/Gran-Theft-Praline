"""The real ground of a street, laid flat from pictures taken in the street.

  python3 build.py rue-emile-zola --pano <folder of pictures> [--pano <another>] --terrain <terrain.glb> --out <folder>

Every picture sees the ground round it, but for the one who carries the camera. Seen from above, each texel takes the
nearest picture; the slow light of all of them is shared, so no seam shows; what stood there (cars, bicycles, benches,
tree guards, passers-by) is covered with a clean stretch of the same street.

<street>.json, in metres of the city frame (x east, z south):
  axis     from, to: the line of the street. u runs along it, v across, to the right of the walk from `from` to `to`
           being negative (towards the east in rue Émile-Zola)
  cameras  picture: [x, y, z, yaw, pitch, roll], as in ../photo_fronts/blocks, set to a centimetre or two on each other
  body     what hides the ground round the camera: a radius (BODY_M: somebody on foot), or for a car [along, across]
  lift     [u, m]: how far the ground of the pictures stands above the terrain of the city
  drift    [u, m]: how far across the map's street stands from the real one
  edges    [u, v, v]: the feet of the two rows of houses: past them the last stone is drawn out
  lanes    [u, v, v]: the two rows of flat stones: pavement, roadway and pavement keep one tone each
  pieces   u, v: what is drawn, in the map's street; real_v: the same in the real one. cuts: from u to u, and the place
           of that length in the picture. soft: centimetres over which its first
           end, its last end and its sides give way. cover: [u0, v0, u1, v1, u, v]: that
           box of the real street takes the stones found from (u, v) on; "second": true reads them in the second picture

It writes T_StreetGround.png and streets.json, both out of Git, for ../unreal/place_square_ground.py. Needs opencv.
"""

import argparse
import json
import os
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, "..", "photo_fronts"), os.path.join(HERE, "..")]
import street  # noqa: E402
import terrain_file  # noqa: E402

BODY_M, FAR_M = 1.75, 7.5       # who carries the camera hides that much; further out a stone is a few pixels
SEAM_M, SOFT_M = 0.08, 0.05
TONE = 0.17                     # mean of the stones, linear: worn granite, dry


def linear(img):
    return (img.astype(np.float32) / 255.0) ** 2.2


def slow(img, mask, sigma):
    """Mean colour round each texel, where the mask lets see; and how much it saw."""
    k = 4
    h, w = mask.shape
    size = (max(1, w // k), max(1, h // k))
    a = cv2.GaussianBlur(cv2.resize(img * mask[..., None], size, interpolation=cv2.INTER_AREA), (0, 0), sigma / k)
    b = cv2.GaussianBlur(cv2.resize(mask, size, interpolation=cv2.INTER_AREA), (0, 0), sigma / k)
    return cv2.resize(a / np.maximum(b, 1e-4)[..., None], (w, h)), cv2.resize(b, (w, h))


class Street:
    def __init__(self, plan, terrain):
        self.plan, self.px = plan, float(plan["px_per_m"])
        a, b = (np.array(plan["axis"][k], float) for k in ("from", "to"))
        self.a, self.t = a, (b - a) / np.linalg.norm(b - a)
        self.n = np.array([-self.t[1], self.t[0]])
        self.terrain = terrain

    def at(self, name, u, column=1):
        rows = np.array(self.plan[name], float)
        return np.interp(u, rows[:, 0], rows[:, column])

    def place(self, u, v):
        return self.a[0] + self.t[0] * u + self.n[0] * v, self.a[1] + self.t[1] * u + self.n[1] * v

    def across(self, q):
        d = np.array([q[0], q[2]]) - self.a
        return float(d @ self.t), float(d @ self.n)

    def ground(self, u, v):
        x, z = self.place(u, v)
        return np.stack([x, self.terrain(x, z) + self.at("lift", u), z], -1)


def terrain_of(path, box):
    """Height of the ground, in metres, over a box of the city: a grid of half a metre."""
    from scipy.interpolate import LinearNDInterpolator
    p = np.unique(np.concatenate([np.array(p) for _, p in terrain_file.read_glb(path)]).round(1), axis=0) / 100.0
    x0, z0, x1, z1 = box
    p = p[(p[:, 0] > x0 - 20) & (p[:, 0] < x1 + 20) & (p[:, 1] > z0 - 20) & (p[:, 1] < z1 + 20)]
    x, z = np.meshgrid(np.arange(x0, x1, 0.5), np.arange(z0, z1, 0.5))
    grid = LinearNDInterpolator(p[:, :2], p[:, 2])(x, z).astype(np.float32)
    return lambda x, z: cv2.remap(grid, ((x - x0) * 2).astype(np.float32), ((z - z0) * 2).astype(np.float32), cv2.INTER_LINEAR)


def boxes(piece, u0, v0, px, shape):
    """Every cover in texels: (rows, columns) of the box, and how far its stones are."""
    for c in piece.get("cover", []):
        x0, x1 = (int(round((k - u0) * px)) for k in (c[0], c[2]))
        y0, y1 = (int(round((k - v0) * px)) for k in (c[1], c[3]))
        x0, y0, x1, y1 = max(0, x0), max(0, y0), min(shape[1], x1), min(shape[0], y1)
        if x1 > x0 and y1 > y0:
            yield x0, y0, x1, y1, int(round((c[4] - c[0]) * px)), int(round((c[5] - c[1]) * px)), len(c) > 6 and c[6]


def cover(out, src, box, soft):
    """The box takes the stones found further on; the seam is outside the box, `soft` texels wide."""
    x0, y0, x1, y1, dx, dy = box[:6]
    h, w = out.shape[:2]
    ya, yb = max(0, y0 - soft, -dy), min(h, y1 + soft, h - dy)
    xa, xb = max(0, x0 - soft, -dx), min(w, x1 + soft, w - dx)
    if yb <= ya or xb <= xa:
        raise ValueError("no stones there: %s" % (box,))
    ys, xs = np.arange(ya, yb), np.arange(xa, xb)
    ky = np.clip(np.minimum(ys - y0 + soft, y1 + soft - 1 - ys) / soft, 0, 1)
    kx = np.clip(np.minimum(xs - x0 + soft, x1 + soft - 1 - xs) / soft, 0, 1)
    k = np.minimum(ky[:, None], kx[None])[..., None]
    out[ya:yb, xa:xb] = out[ya:yb, xa:xb] * (1 - k) + src[ya + dy:yb + dy, xa + dx:xb + dx] * k


def draw(st, piece, pictures):
    """The real street over the piece, linear colours: (picture, u and v of its first texel)."""
    px = st.px
    u0, u1 = piece["u"][0] - piece.get("spare", 0), piece["u"][1] + piece.get("spare", 0)
    v0, v1 = piece["real_v"]
    h, w = int(round((v1 - v0) * px)), int(round((u1 - u0) * px))
    us, vs = u0 + (np.arange(w) + 0.5) / px, v0 + (np.arange(h) + 0.5) / px
    seen = np.ones((h, w), np.float32)
    todo = list(boxes(piece, u0, v0, px, (h, w)))
    for x0, y0, x1, y1, *_ in todo:
        seen[y0:y1, x0:x1] = 0
    seen[(vs[:, None] < st.at("edges", us)[None] - 0.1) | (vs[:, None] > st.at("edges", us, 2)[None] + 0.1)] = 0
    if piece.get("open"):       # a crossing: no house to leave out
        seen[:] = np.maximum(seen, 1.0)
        for x0, y0, x1, y1, *_ in todo:
            seen[y0:y1, x0:x1] = 0
    far, body = piece.get("far", FAR_M), st.plan.get("body", BODY_M)
    shots, total, weight = [], np.zeros((h, w, 3), np.float32), np.zeros((h, w), np.float32)
    first, second = np.full((h, w), 1e3, np.float32), np.full((h, w), 1e3, np.float32)
    for name, q in st.plan["cameras"].items():
        u, v = st.across(q)
        c0, c1 = max(0, int((u - far - u0) * px)), min(w, int((u + far - u0) * px))
        if c1 - c0 < 2 * px:
            continue
        g = st.ground(*np.meshgrid(us[c0:c1], vs))
        c = street.in_camera(g.reshape(-1, 3).astype(float), q)
        img = street.on_picture(pictures(name), np.arctan2(c[:, 0], -c[:, 2]).reshape(h, -1),
                                np.arctan2(c[:, 1], np.hypot(c[:, 0], c[:, 2])).reshape(h, -1))
        d = np.hypot(us[None, c0:c1] - u, vs[:, None] - v).astype(np.float32)
        hidden = (np.abs(us[None, c0:c1] - u) < body[0]) & (np.abs(vs[:, None] - v) < body[1]) if isinstance(body, list) else d < body
        d[hidden | (d > far)] = 1e3
        light, saw = slow(linear(img), (d < 1e3) * seen[:, c0:c1], 0.5 * px)
        k = np.clip((far - d) / 2.5, 0, 1) ** 2 * np.minimum(saw * 4, 1)
        total[:, c0:c1] += light * k[..., None]
        weight[:, c0:c1] += k
        a, b = first[:, c0:c1], second[:, c0:c1]
        b[:] = np.where(d < a, a, np.minimum(b, d))
        a[:] = np.minimum(a, d)
        shots.append((c0, c1, img, d, light))
    common = total / np.maximum(weight, 1e-4)[..., None]

    def nearest(rank):
        out, sums = np.zeros((h, w, 3), np.float32), np.zeros((h, w), np.float32)
        for c0, c1, img, d, light in shots:
            k = np.clip(1 - np.abs(d - rank[:, c0:c1]) / SEAM_M, 0, 1) * (d < 1e3)
            out[:, c0:c1] += linear(img) / np.maximum(light, 0.003) * common[:, c0:c1] * k[..., None]
            sums[:, c0:c1] += k
        return out / np.maximum(sums, 1e-4)[..., None]

    out = nearest(first)
    ok = seen * (weight > 0.01)
    level = slow(common, ok, 3 * px)[0].mean(2)
    even = ((np.median(level[ok > 0]) / np.maximum(level, 0.01)) ** 0.8)[..., None]
    out *= even
    src = out.copy()
    other = nearest(second) * even if any(b[6] for b in todo) else None
    for b in todo:
        cover(out, other if b[6] else src, b, max(1, int(SOFT_M * px)))
    if not piece.get("open"):
        lo, hi = st.at("lanes", us)[None], st.at("lanes", us, 2)[None]
        v = vs[:, None]
        for lane in ((v > hi) & (v < st.at("edges", us, 2)[None]), (v > lo + 0.4) & (v < hi - 0.42),
                     (v < lo) & (v > st.at("edges", us)[None])):
            lane = lane.astype(np.float32)
            tone = np.clip(np.median(out[lane > 0], 0) / np.maximum(slow(out, lane, 0.35 * px)[0], 0.01), 0.5, 2) ** 0.85
            out *= 1 + lane[..., None] * (tone - 1)
    return out, u0, v0


def voted(st, piece, pictures):
    """Like draw, for a street that a car photographed from end to end several times: what most of the pictures
    agree on. A bollard, a railing or a passer-by is drawn out away from each camera, never twice at the same
    place, so the ground wins; each texel keeps the sharpest picture that shows it."""
    px, far, body = st.px, piece.get("far", FAR_M), st.plan.get("body", BODY_M)
    u0, u1 = piece["u"][0] - piece.get("spare", 0), piece["u"][1] + piece.get("spare", 0)
    v0, v1 = piece["real_v"]
    h, w = int(round((v1 - v0) * px)), int(round((u1 - u0) * px))
    us, vs = u0 + (np.arange(w) + 0.5) / px, v0 + (np.arange(h) + 0.5) / px
    out, step, lap = np.zeros((h, w, 3), np.float32), int(6 * px), int(0.3 * px)
    weight = np.zeros((1, w, 1), np.float32)
    for c0 in range(0, w, step):
        a, b = max(0, c0 - lap), min(w, c0 + step + lap)
        g = st.ground(*np.meshgrid(us[a:b], vs)).reshape(-1, 3).astype(float)
        shots = []
        for name, q in st.plan["cameras"].items():
            u, v = st.across(q)
            if u + far < us[a] or u - far > us[b - 1]:
                continue
            d = np.hypot(us[None, a:b] - u, vs[:, None] - v).astype(np.float32)
            hidden = (np.abs(us[None, a:b] - u) < body[0]) & (np.abs(vs[:, None] - v) < body[1]) if isinstance(body, list) else d < body
            ok = (~hidden & (d < far)).astype(np.float32)
            if ok.mean() < 0.02:
                continue
            c = street.in_camera(g, q)
            img = linear(street.on_picture(pictures(name), np.arctan2(c[:, 0], -c[:, 2]).reshape(h, -1),
                                           np.arctan2(c[:, 1], np.hypot(c[:, 0], c[:, 2])).reshape(h, -1)))
            level = np.median(img[ok > 0].mean(1))
            img = img / max(level, 0.003)
            shots.append((np.where(ok > 0, d, 1e3).astype(np.float32), img.astype(np.float16),
                          cv2.GaussianBlur(img, (0, 0), 0.05 * px).astype(np.float16)))
        d = np.stack([s[0] for s in shots])
        soft = np.stack([s[2] for s in shots]).astype(np.float32)
        soft[d >= 1e3] = np.nan
        with np.errstate(all="ignore"):
            mid = np.nan_to_num(np.nanmedian(soft, 0), nan=1.0)
        away = np.nan_to_num(np.abs(soft - mid).mean(-1) / np.maximum(mid.mean(-1), 0.05), nan=9.0)
        cost = d / far + np.maximum(away - 0.06, 0) * 12 + (d >= 1e3) * 100
        cost = np.stack([cv2.GaussianBlur(np.minimum(k, 20), (0, 0), 0.06 * px) for k in cost]) + (d >= 1e3) * 100
        best = cost.argmin(0)
        pic, total = np.zeros_like(mid), np.zeros(mid.shape[:2], np.float32)
        for i, (_, img, low) in enumerate(shots):
            k = cv2.GaussianBlur((best == i).astype(np.float32), (0, 0), 0.03 * px) * (d[i] < 1e3)
            if k.any():
                pic += (img.astype(np.float32) / np.maximum(low.astype(np.float32), 0.02) * mid) * k[..., None]
                total += k
        pic /= np.maximum(total, 1e-4)[..., None]
        k = np.clip(np.minimum(np.arange(b - a) + 1 if a else 1e6, (np.arange(b - a)[::-1] + 1) if b < w else 1e6) / (2.0 * lap), 0, 1)
        k = np.broadcast_to(k, (b - a,)).astype(np.float32)[None, :, None]
        out[:, a:b] += pic * k
        weight[:, a:b] += k
    out *= TONE / np.maximum(weight, 1e-4)
    src, todo = out.copy(), list(boxes(piece, u0, v0, px, (h, w)))
    other = draw(st, dict(piece, cover=[], far=FAR_M), pictures)[0] if any(b[6] for b in todo) else None
    for b in todo:
        if b[6]:            # the nearest picture, where it is clean: sharper than the vote, in the tone of the vote
            x0, y0, x1, y1, dx, dy = b[:6]
            at = np.s_[y0 + dy:y1 + dy, x0 + dx:x1 + dx]
            tone = np.median(src[at], (0, 1)) / np.maximum(np.median(other[at], (0, 1)), 1e-3)
            cover(out, other * tone, b, max(1, int(SOFT_M * 2 * px)))
        else:
            cover(out, src, b, max(1, int(SOFT_M * 2 * px)))
    return out, u0, v0


def lay(st, piece, pictures):
    """(cut, picture) for every length of the piece, as the map's street wants it: shifted across, the last stones drawn out under the houses."""
    out, u0, v0 = (voted if piece.get("vote") else draw)(st, piece, pictures)
    px, done = st.px, []
    for a, b, *at in piece["cuts"]:
        w, h = int(round((b - a) * px)), int(round((piece["v"][1] - piece["v"][0]) * px))
        u, v = np.meshgrid(a + (np.arange(w) + 0.5) / px, piece["v"][0] + (np.arange(h) + 0.5) / px)
        v = v - st.at("drift", u)
        if not piece.get("open"):
            v = np.clip(v, st.at("edges", u), st.at("edges", u, 2))
        done.append((dict(piece, u=[a, b], at=at), cv2.remap(out, ((u - u0) * px - 0.5).astype(np.float32),
                                                             ((v - v0) * px - 0.5).astype(np.float32),
                                                             cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)))
    return done


def sheet(st, laid):
    """All the pieces on one picture, each with a rim of its own colours, and where to read them."""
    size = st.plan["atlas"]
    rim = 8
    out, taken, where = np.full((size[1], size[0], 3), TONE, np.float32), np.zeros((size[1], size[0]), bool), []
    for piece, img in laid:
        if piece.get("turned"):
            img = img.transpose(1, 0, 2)
        x, y = piece["at"]
        h, w = img.shape[:2]
        if x < rim or y < rim or x + w + rim > size[0] or y + h + rim > size[1]:
            raise ValueError("the piece at %s leaves the picture" % (piece["at"],))
        box = np.s_[y - rim:y + h + rim, x - rim:x + w + rim]
        if taken[box].any():
            raise ValueError("the piece at %s covers another" % (piece["at"],))
        taken[box] = True
        out[box] = cv2.copyMakeBorder(np.maximum(img, 0), rim, rim, rim, rim, cv2.BORDER_REPLICATE)
        where.append(dict(u_cm=[100 * k for k in piece["u"]], v_cm=[100 * k for k in piece["v"]], turned=bool(piece.get("turned")),
                          at_px=[x, y], size_px=[w, h], soft_cm=piece["soft"]))
    return out, where


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("street")
    ap.add_argument("--pano", action="append", required=True)
    ap.add_argument("--terrain", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    with open(os.path.join(HERE, args.street + ".json"), encoding="utf-8") as f:
        plan = json.load(f)
    ends = np.array([plan["axis"]["from"], plan["axis"]["to"]])
    st = Street(plan, terrain_of(args.terrain, (*(ends.min(0) - 25), *(ends.max(0) + 25))))
    kept = {}

    def pictures(name):
        if name not in kept:
            path = next((p for p in (os.path.join(d, name + ".jpg") for d in args.pano) if os.path.isfile(p)), None)
            if path is None:
                raise SystemExit("no picture %s: ../photo_fronts/street.py fetches them" % name)
            kept[name] = cv2.imread(path)
        return kept[name]

    laid = [cut for p in plan["pieces"] for cut in lay(st, p, pictures)]
    street_mean = np.median(np.concatenate([i.reshape(-1, 3) for p, i in laid if not p.get("open")]).mean(1))
    for i, (p, img) in enumerate(laid):
        laid[i] = (p, img * p.get("gain", 1.0) * TONE / street_mean)
    atlas, where = sheet(st, laid)
    os.makedirs(args.out, exist_ok=True)
    srgb = np.where(atlas <= 0.0031308, 12.92 * atlas, 1.055 * np.maximum(atlas, 1e-6) ** (1 / 2.4) - 0.055)
    cv2.imwrite(os.path.join(args.out, "T_StreetGround.png"), np.clip(srgb * 255 + 0.5, 0, 255).astype(np.uint8),
                [cv2.IMWRITE_PNG_COMPRESSION, 9])
    corners = [st.place(u, v) for p in plan["pieces"] for u in p["u"] for v in p["v"]]
    info = dict(street=args.street, texture="T_StreetGround", size=plan["atlas"], px_per_m=st.px,
                from_ue_cm=[round(100 * k, 2) for k in st.a], along=[round(float(k), 6) for k in st.t], pieces=where,
                box_ue_cm=[round(100 * f(c[i] for c in corners), 1) for f, i in ((min, 0), (min, 1), (max, 0), (max, 1))],
                credits=plan["credits"])
    with open(os.path.join(args.out, "streets.json"), "w", encoding="utf-8") as f:
        json.dump(info, f, indent=1, ensure_ascii=False)
    print(json.dumps({k: info[k] for k in ("street", "size", "box_ue_cm")}))


if __name__ == "__main__":
    main()
