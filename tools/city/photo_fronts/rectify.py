"""Rectified picture of every street front of a photographed block, at PX pixels per metre.

Input: the files written by tools/landmarks/unpack.mjs-style decoding of the lyon-37 models
(<block>-pres.json/png: upper storeys, <block>-rdc.json/png: ground floors), in the real frame
(metres: x east, y up, z south). Every photographed front is a flat sheet with an affine
relation between the wall and its texture, so the picture is resampled once, without loss of
position. See README.md for the sources and their licences.
"""

import json
import os

import cv2
import numpy as np

PX = 62.5
Y_BOTTOM = -1.05   # lower than any pavement of the loop


def _sheets(prim):
    """Split a primitive into its separate sheets (vertices joined by triangles or by equal position and uv)."""
    pos = np.array(prim["P"]).reshape(-1, 3)
    uv = np.array(prim["UV"]).reshape(-1, 2)
    parent = np.arange(len(pos))

    def root(a):
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for a, b, c in np.array(prim["I"]).reshape(-1, 3):
        parent[root(b)] = root(a)
        parent[root(c)] = root(a)
    seen = {}
    for i in range(len(pos)):
        key = (*pos[i].round(3), *uv[i].round(5))
        if key in seen:
            parent[root(i)] = root(seen[key])
        else:
            seen[key] = i
    label = np.array([root(i) for i in range(len(pos))])
    for r in np.unique(label):
        keep = label == r
        if keep.sum() >= 3:
            yield pos[keep], uv[keep]


def _warp(img, pos, px, org, t, h, w, y_top):
    u = (pos[:, [0, 2]] - org) @ t
    m = np.linalg.lstsq(np.c_[u, pos[:, 1], np.ones(len(u))], px, rcond=None)[0]
    a = np.array([[m[0, k] / PX, -m[1, k] / PX, m[2, k] + m[1, k] * y_top] for k in (0, 1)])
    return cv2.warpAffine(img, a, (w, h), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP,
                          borderMode=cv2.BORDER_REPLICATE)


def walls(block, src, min_length=2.5):
    """List of fronts: kind, org (x, z of the left end seen from the street), t (unit direction to
    the right), L, y_top, y_cut (bottom of the upper picture), upper and ground (pictures, both on
    the same grid: column = u * PX, row = (y_top - y) * PX; ground is None without one)."""
    if not os.path.exists(os.path.join(src, block + "-pres.json")):
        return []          # a building that was never photographed from the air: "walls" of the block file
    with open(os.path.join(src, block + "-pres.json")) as f:
        pres = json.load(f)
    quads = []
    path = os.path.join(src, block + "-rdc.json")
    if os.path.exists(path):
        with open(path) as f:
            rdc = json.load(f)
        for p in rdc["prims"]:
            pos, uv = np.array(p["P"]).reshape(-1, 3), np.array(p["UV"]).reshape(-1, 2)
            idx = np.array(p["I"]).reshape(-1, 3)
            for k in range(0, len(idx), 2):
                v = np.unique(idx[k:k + 2])
                quads.append((pos[v], uv[v] * rdc["texs"][p["tex"]], "%s-rdc-%d.png" % (block, p["tex"])))
    out = []
    for p in pres["prims"]:
        kind = p["mat"].split("-")[-1]
        if kind not in ("fronts", "facades"):
            continue
        img = cv2.imread(os.path.join(src, "%s-pres-%d.png" % (block, p["tex"])))
        for pos, uv in _sheets(p):
            px = uv * pres["texs"][p["tex"]]
            q = pos[:, [0, 2]]
            c = q.mean(0)
            t = np.linalg.svd(q - c)[2][0]
            s = (q - c) @ t
            if np.ptp(s) < min_length:
                continue
            m = np.linalg.lstsq(np.c_[s, pos[:, 1], np.ones(len(s))], px, rcond=None)[0]
            if m[0, 0] < 0:
                t, s = -t, -s
            org, length, y_top = c + t * s.min(), float(np.ptp(s)), float(pos[:, 1].max())
            w, h = int(round(length * PX)), int(round((y_top - Y_BOTTOM) * PX))
            upper = _warp(img, pos, px, org, t, h, w, y_top)
            ground = None
            for gp, gpx, name in quads:
                d = gp[:, [0, 2]] - org
                along = d @ t
                if np.abs(d @ np.array([-t[1], t[0]])).max() > 0.6 or along.max() < 0.2 or along.min() > length - 0.2:
                    continue
                if ground is None:
                    ground = np.zeros_like(upper)
                g = _warp(cv2.imread(os.path.join(src, name)), gp, gpx, org, t, h, w, y_top)
                x0, x1 = max(0, int(along.min() * PX)), min(w, int(np.ceil(along.max() * PX)))
                y0, y1 = int((y_top - gp[:, 1].max()) * PX), min(h, int((y_top - gp[:, 1].min()) * PX))
                ground[y0:y1, x0:x1] = g[y0:y1, x0:x1]
            out.append(dict(kind=kind, org=org, t=t, L=length, y_top=y_top, y_cut=float(pos[:, 1].min()),
                            upper=upper, ground=ground))
    return out


def extend(w, left, right):
    """The same wall, longer: the street pictures often show the corner that the first ones cut off.
    `u` then starts at the new left end; the known pictures are continued with their edge column."""
    a = int(round(left * PX))
    b = int(round((w["L"] + left + right) * PX)) - a - w["upper"].shape[1]
    pad = lambda p: None if p is None else cv2.copyMakeBorder(p, 0, 0, a, b, cv2.BORDER_REPLICATE)
    return dict(w, org=w["org"] - w["t"] * left, L=w["L"] + left + right, upper=pad(w["upper"]), ground=pad(w["ground"]))


def more_walls(fronts, block):
    """The known fronts, then those of the block file that no earlier picture shows: "walls",
    [{"from": [x, z], "to": [x, z], "y_top", "like"}, ...], left end first, seen from the street.
    `like` is the known front, close by, that sets the colours of the street pictures (without it they
    keep their own)."""
    out = list(fronts)
    for w in block.get("walls", []):
        a, b = np.array(w["from"], float), np.array(w["to"], float)
        length = float(np.linalg.norm(b - a))
        size = (int(round((w["y_top"] - Y_BOTTOM) * PX)), int(round(length * PX)), 3)
        new = dict(kind="street", org=a, t=(b - a) / length, L=length, y_top=w["y_top"], y_cut=w.get("y_cut", 3.75),
                   upper=np.zeros(size, np.uint8), ground=None)
        if "like" in w:
            new.update(y_cut=fronts[w["like"]]["y_cut"], like=fronts[w["like"]])
        out.append(new)
    return out
