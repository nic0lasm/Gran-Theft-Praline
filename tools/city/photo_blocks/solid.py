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


def prism(polygon, y0, y1, cap=True):
    """(triangles (n, 3, xyz), normals (n, xyz)) of an upright volume, open below."""
    tris, normals = [], []
    p = orient(polygon)                       # outer ring counter-clockwise in (x, z)
    for ring in [p.exterior, *p.interiors]:
        r = np.array(ring.coords)
        for (ax, az), (bx, bz) in zip(r, r[1:]):
            length = np.hypot(bx - ax, bz - az)
            if length < 0.02:
                continue
            n = ((bz - az) / length, 0.0, (ax - bx) / length)
            a0, a1, b0, b1 = (ax, y0, az), (ax, y1, az), (bx, y0, bz), (bx, y1, bz)
            tris += [(a0, a1, b1), (a0, b1, b0)]
            normals += [n, n]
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
    """The part of the triangles under a level."""
    out, keep = [], []
    for t, n in zip(tris, normals):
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
