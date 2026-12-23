"""Rasters and plain volumes: where the photographed blocks stand, and what stands behind them."""

import cv2
import numpy as np
from shapely import constrained_delaunay_triangles
from shapely.geometry import Polygon
from shapely.geometry.polygon import orient

K = 4            # raster cells a metre


class Plan:
    """A raster of the quarter seen from above."""

    def __init__(self, box):
        self.low = np.array(box[:2], float)
        self.shape = (int((box[3] - box[1]) * K), int((box[2] - box[0]) * K))

    def top(self, tris):
        """The highest point over each cell (0 where there is nothing), of triangles (n, 3, xyz)."""
        out = np.zeros(self.shape, np.float32)
        for t in tris[np.argsort(tris[:, :, 1].max(1))]:
            p = np.round((t[:, [0, 2]] - self.low) * K * 16).astype(np.int32)
            cv2.fillPoly(out, [p], float(t[:, 1].max()), shift=4)
        return out

    def walls(self, parts):
        """Where the upright triangles of the parts stand, a cell wide."""
        out = np.zeros(self.shape, np.uint8)
        for tris in parts:
            n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
            size = np.linalg.norm(n, axis=1)
            up = (np.abs(n[:, 1]) < 0.3 * size) & (size > 0.05)
            ends = np.round((tris[up][:, :, [0, 2]] - self.low) * K * 16).astype(np.int32)
            cv2.polylines(out, list(ends), True, 1, 1, shift=4)
        return out.astype(bool)

    def at(self, picture, xz):
        ij = np.floor((np.asarray(xz) - self.low) * K).astype(int)
        inside = ((ij >= 0) & (ij < np.array(self.shape)[::-1])).all(-1)
        ij = np.where(inside[..., None], ij, 0)
        return np.where(inside, picture[ij[..., 1], ij[..., 0]], 0)

    def polygons(self, mask, simple=0.35, least=6.0):
        """The outlines of a mask as shapely polygons with their holes, metres."""
        found, tree = cv2.findContours(mask.astype(np.uint8), cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        out = []
        for i, c in enumerate(found):
            if tree[0][i][3] >= 0 or len(c) < 4:
                continue
            rings = [c]
            j = tree[0][i][2]
            while j >= 0:
                rings.append(found[j])
                j = tree[0][j][0]
            flat = [(cv2.approxPolyDP(r, simple * K, True)[:, 0] + 0.5) / K + self.low for r in rings]
            flat = [r for r in flat if len(r) >= 3]
            if not flat:
                continue
            p = Polygon(flat[0], [r for r in flat[1:] if Polygon(r).area > least]).buffer(0)
            out += [q for q in getattr(p, "geoms", [p]) if q.area > least]
        return out


def shrink(mask, metres):
    n = int(round(2 * metres * K)) + 1
    return cv2.erode(mask.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))).astype(bool)


def grow(mask, metres):
    n = int(round(2 * metres * K)) + 1
    return cv2.dilate(mask.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))).astype(bool)


def prism_wall(a, b, y0, y1):
    """(two triangles, their normals) of the wall from a to b (x, z), which looks to the right of the way."""
    (ax, az), (bx, bz) = a, b
    length = np.hypot(bx - ax, bz - az)
    n = ((bz - az) / length, 0.0, (ax - bx) / length)
    a0, a1, b0, b1 = (ax, y0, az), (ax, y1, az), (bx, y0, bz), (bx, y1, bz)
    return [(a0, a1, b1), (a0, b1, b0)], [n, n]


def prism(polygon, y0, y1, cap=True):
    """(triangles (n, 3, xyz), normals (n, xyz)) of an upright volume, open below."""
    tris, normals = [], []
    p = orient(polygon)                       # outer ring counter-clockwise in (x, z)
    for ring in [p.exterior, *p.interiors]:
        r = np.array(ring.coords)
        for (ax, az), (bx, bz) in zip(r, r[1:]):
            if np.hypot(bx - ax, bz - az) < 0.02:
                continue
            t, n = prism_wall((ax, az), (bx, bz), y0, y1)
            tris += t
            normals += n
    tris, normals = np.array(tris, float).reshape(-1, 3, 3), np.array(normals, float).reshape(-1, 3)
    if cap:
        t, n = lid(p, y1)
        tris, normals = np.concatenate([tris, t]), np.concatenate([normals, n])
    return tris, normals


def lid(polygon, y):
    """(triangles, normals) of a flat roof."""
    tris = [[(x, y, z) for x, z in np.array(orient(t).exterior.coords)[2::-1]]
            for t in constrained_delaunay_triangles(polygon).geoms]
    return np.array(tris, float).reshape(-1, 3, 3), np.tile((0.0, 1.0, 0.0), (len(tris), 1))


def storeys(plan, inner, roof, low, step=3.0):
    """(triangles, normals) of the volumes under a roof, storey by storey, hollow: a floor inside
    would lift a car that slid into the wall, which looks for the road from 3 m above itself."""
    tris, normals = [], []
    while low < roof.max():
        here, over = (inner & (roof > low + n * step + 0.2) for n in (1, 2))
        parts = [prism(p, low, low + step, cap=False) for p in plan.polygons(here, simple=0.9, least=20.0)]
        parts += [lid(p, low + step) for p in plan.polygons(here & ~over, simple=0.9, least=1.0)]
        tris += [t for t, _ in parts]
        normals += [n for _, n in parts]
        low += step
    return tris, normals


def below(tris, normals, y):
    """The part of the triangles under a level, or each under its own."""
    out, keep = [], []
    for t, n, y in zip(tris, normals, np.broadcast_to(y, len(tris))):
        poly = []
        for a, b in zip(t, np.roll(t, -1, 0)):
            if a[1] <= y:
                poly.append(a)
            if (a[1] - y) * (b[1] - y) < 0:
                poly.append(a + (b - a) * (y - a[1]) / (b[1] - a[1]))
        for k in range(1, len(poly) - 1):
            out.append((poly[0], poly[k], poly[k + 1]))
            keep.append(n)
    return np.array(out, float).reshape(-1, 3, 3), np.array(keep, float).reshape(-1, 3)


STRAIGHT = 3.0          # degrees: walls that turn less than this from one another are one front
BAND = 0.70             # m: the shader draws another building past each step of this across a front


def packed(n):
    """The directions a wall's normal may take in the engine: as it is, or kept on 8 bits."""
    return [n] + [v / np.hypot(*v) for v in (np.trunc(n * 127), np.round(n * 127))]


def one_front(tris, normals):
    """The normals of the upright triangles, one for a whole front. The facade is drawn by the material from
    the place along the wall, read from the normal and the distance to the origin of the map: a fifth of a
    degree between two pieces of a wall moves the bays by two metres, 600 m from there."""
    out = normals.copy()
    up = np.flatnonzero(np.abs(normals[:, 1]) < 0.3)
    if not len(up):
        return out
    flat = tris[up][:, :, [0, 2]]
    n = normals[up][:, [0, 2]]
    n = n / np.linalg.norm(n, axis=1, keepdims=True)
    area = np.linalg.norm(np.cross(tris[up][:, 1] - tris[up][:, 0], tris[up][:, 2] - tris[up][:, 0]), axis=1) / 2
    _, foot = np.unique((flat.reshape(-1, 2) * 50).round().astype(np.int64), axis=0, return_inverse=True)
    foot = foot.reshape(-1, 3)
    at = {}
    for i, corners in enumerate(foot):
        for c in set(corners):
            at.setdefault(c, []).append(i)
    left, close = np.ones(len(up), bool), np.cos(np.radians(STRAIGHT))
    for seed in np.argsort(-area):
        if not left[seed]:
            continue
        left[seed] = False
        front, k = [seed], 0
        while k < len(front):
            for c in set(foot[front[k]]):
                for j in at[c]:
                    if left[j] and n[j] @ n[seed] > close:
                        left[j] = False
                        front.append(j)
            k += 1
        mean = (n[front] * area[front][:, None]).sum(0)
        angle, points = np.arctan2(mean[1], mean[0]), flat[front].reshape(-1, 2)
        for turn in np.radians(sorted(np.arange(-1.5, 1.51, 0.05), key=abs)):     # one building from end to end
            to = np.array([np.cos(angle + turn), np.sin(angle + turn)])
            if all(np.ptp(np.floor(points @ v / BAND)) == 0 for v in packed(to)):
                break
        else:
            to = np.array([np.cos(angle), np.sin(angle)])
        out[up[front]] = np.array([to[0], 0.0, to[1]])
    return out
