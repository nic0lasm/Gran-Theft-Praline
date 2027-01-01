"""Relief of the photographed fronts: height field, mesh and glTF file (numpy only)."""

import json
import struct

import numpy as np

OUT, SUNK, ATTIC, BACK = 0.22, 0.17, -0.12, 0.05   # m: panel, openings, attic strip, depth into the wall behind
LONG = 0.25          # m, of an end lengthened to a corner (see corners)
JOIN = 5.0          # m: the ground-floor picture is stretched between the pavement and this level
SKIRT = 0.30        # m of panel below the pavement
THIN = 0.30         # m: under what stands out less than that, the light is the wall's (see Mesh.quad)
PIXEL = 1 / 62.5    # m: the sides of the relief are painted 1.5 pixel inside the outer face
SLOTS = ("Wall", "Window", "Shop", "Awning")   # Awning: what stands out of the wall, which nothing bumps into


def to_world(y, spec, block, y_cut):
    """Altitude of an annotation (made on the raw pictures) on the finished panel."""
    if "street" in spec:
        # one continuous picture whose pavement is some 0.6 m above the map's: 3 % taller, all the way up
        return spec["top"] + (y - spec["top"]) * (spec["top"] - block["ground"]) / (spec["top"] - spec["base"])
    if y >= JOIN:
        return y
    base = spec["base"] + block["seam"]
    c = y if y >= y_cut else y + block["seam"]
    return block["ground"] + (c - base) * (JOIN - block["ground"]) / (JOIN - base)


def join_of(spec, block):
    """Height of JOIN on the raw pictures."""
    if "street" not in spec:
        return JOIN
    return spec["top"] + (JOIN - spec["top"]) * (spec["top"] - spec["base"]) / (spec["top"] - block["ground"])


def relief(spec, block, y_cut, seed):
    """Height field of a front: cuts along u and y, depth, slot and random number of every cell."""
    fix = lambda y: to_world(y, spec, block, y_cut)
    length, y0, y1 = spec["L"], block["ground"] - SKIRT, block["attic"].get("wall", block["attic"]["top"])
    holes = [(b, "Window") for b in spec["windows"]] + [(b, "Shop") for b in spec["shop"]] + \
        [(b, "Wall") for b in spec.get("blind", [])]
    holes = [((max(0, b[0]), fix(b[1]), min(length, b[2]), fix(b[3])), s) for b, s in holes if b[0] < length - 0.1]
    bands = [(fix(a), fix(b), d) for a, b, d in spec["bands"]]
    us = sorted({0.0, length, *[round(b[k], 3) for b, _ in holes for k in (0, 2)]})
    ys = sorted({y0, y1, JOIN, spec["top"], *[round(b[k], 3) for b, _ in holes for k in (1, 3)],
                 *[round(b[k], 3) for b in bands for k in (0, 1)]})
    ys = [y for y in ys if y <= y1]         # a ground floor alone stops under JOIN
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
        self.slots = {s: dict(P=[], N=[], T=[], C=[], I=[]) for s in SLOTS}

    def quad(self, slot, p, n, uv, r=0.0, light=None):
        """`n` is the side the face is seen from. `light`: the normal it is lit with, when another one. The street
        lanterns cast no shadow: one that hangs round the corner, level with the wall, leaves the wall dark and
        drew a bright line under every sill and railing above it."""
        s = self.slots[slot]
        k = len(s["P"])
        s["P"] += p
        s["N"] += [light or n] * len(p)
        s["T"] += uv
        s["C"] += [[r, 0.0, 0.0, 1.0]] * len(p)
        g = np.cross(np.subtract(p[1], p[0]), np.subtract(p[2], p[0]))
        faces = [k, k + 1, k + 2, k, k + 2, k + 3] if g @ np.array(n) > 0 else [k, k + 2, k + 1, k, k + 3, k + 2]
        s["I"] += faces[:3 * (len(p) - 2)]          # three corners make a single triangle


def corners(specs, walls):
    """Where two fronts of the block meet ("meet": [front on the left, front on the right]), lengthen
    both to the point where their outer faces cross, whatever their distance to the wall of the map."""
    by_front = {s["front"]: s for s in specs}

    def face(k, right):
        s, w = by_front[k], walls[k]
        n = np.array([-w["t"][1], w["t"][0]])
        g = s.get("gap", [0, 0])
        along = (s["L"] if right else 0) + s.get("shift", [0, 0])[1 if right else 0]
        return w["org"] + w["t"] * along + n * (OUT + g[1 if right else 0]), w["t"]

    for s in specs:
        ends = s.get("ends", [0, 0])
        s["corner"] = [OUT if e else None for e in ends]
        for side, other in enumerate(s.get("meet", [None, None])):
            if other is None:
                continue
            (p, t), (q, v) = face(s["front"], side == 1), face(other, side == 0)
            along = np.linalg.solve(np.c_[t, -v], q - p)[0]
            s["corner"][side] = float(along if side == 1 else -along)


def add_front(mesh, wall, spec, us, ys, cells, uv_of, fix=None):
    org, t = wall["org"], wall["t"]
    n = np.array([-t[1], t[0]])
    e0, e1 = spec.get("corner") or [OUT if e else None for e in spec.get("ends", [0, 0])]
    L = spec["L"]
    g0, g1 = spec.get("gap", [0, 0])       # measured by gap.py: the panel follows the wall of the map
    s0, s1 = spec.get("shift", [0, 0])     # and its two ends, along it

    def at(u, y, d):
        # a corner end is lengthened with the depth so that two fronts meet on the mitre
        if e0 is not None and u <= 0:
            u = -(e0 + d)
        if e1 is not None and u >= L:
            u = L + e1 + d
        f = min(max(u / L, 0), 1)
        q = org + t * (u + s0 + (s1 - s0) * f) + n * (OUT + d + g0 + (g1 - g0) * f)
        return [float(q[0]), float(y), float(q[1])]

    nu, ny = len(us) - 1, len(ys) - 1
    nn, tt = [float(n[0]), 0.0, float(n[1])], [float(t[0]), 0.0, float(t[1])]
    neg = [-v for v in tt]
    back = -OUT - BACK - spec.get("deep", 0.0)
    # faces, merged along u where depth, slot and opening are the same
    for j in range(ny):
        i, low = 0, ys[j + 1] <= JOIN
        while i < nu:
            k = i
            # an end lengthened by much stretches the picture of its pier, not of the whole front
            while k + 1 < nu and cells[k + 1, j] == cells[i, j] and not (k == 0 and (e0 or 0) > LONG) \
                    and not (k + 2 == nu and (e1 or 0) > LONG):
                k += 1
            d, slot, r = cells[i, j]
            a, b, y0, y1 = us[i], us[k + 1], ys[j], ys[j + 1]
            mesh.quad(slot, [at(a, y0, d), at(b, y0, d), at(b, y1, d), at(a, y1, d)], nn,
                      [uv_of(a, y0, low), uv_of(b, y0, low), uv_of(b, y1, low), uv_of(a, y1, low)], r)
            i = k + 1
    # sides between two cells of different depth: the outer face goes on round the edge, as in a
    # mirror (one stretched column of pixels would draw stripes), as far as that face is wide
    inset = 1.5 * PIXEL

    def room(line, k, step, cut):
        """Width of the face of one depth that starts at cell k and goes on by step."""
        d, end = line(k), k
        while 0 <= end + step < len(cut) - 1 and line(end + step) == d:
            end += step
        return cut[max(end, k) + 1] - cut[min(end, k)]

    for j in range(ny):
        y0, y1, low = ys[j], ys[j + 1], ys[j + 1] <= JOIN
        for i in range(nu + 1):
            dl = cells[i - 1, j][0] if i else back
            dr = cells[i, j][0] if i < nu else back
            if (i == 0 and e0 is not None) or (i == nu and e1 is not None) or abs(dl - dr) < 1e-6:
                continue
            u, way, first = (us[i], -1, i - 1) if dl > dr else (us[i], 1, i)
            wide = room(lambda c: cells[c, j][0], first, way, us) - inset
            edge, deep = u + way * inset, u + way * min(inset + abs(dl - dr), max(wide, inset))
            if low and i in (0, nu) and spec.get("side", [None, None])[i == nu]:
                edge, deep = spec["side"][i == nu]       # a plain stretch: in the mirror a street plate reads backwards
            sl, sr = (edge, deep) if dl > dr else (deep, edge)
            mesh.quad("Wall", [at(u, y0, dl), at(u, y0, dr), at(u, y1, dr), at(u, y1, dl)], tt if dl > dr else neg,
                      [uv_of(sl, y0, low), uv_of(sr, y0, low), uv_of(sr, y1, low), uv_of(sl, y1, low)])
    for i in range(nu):
        a, b = us[i], us[i + 1]
        for j in range(1, ny + 1):
            dl = cells[i, j - 1][0]
            du = cells[i, j][0] if j < ny else back
            if abs(dl - du) < 1e-6:
                continue
            y, way, first = (ys[j], -1, j - 1) if dl > du else (ys[j], 1, j)
            tall = room(lambda c: cells[i, c][0], first, way, ys) - inset
            edge, deep = y + way * inset, y + way * min(inset + abs(dl - du), max(tall, inset))
            low = edge < JOIN
            deep = min(deep, JOIN - inset) if low else max(deep, JOIN + inset)      # two pictures meet there
            sl, sr = (edge, deep) if dl > du else (deep, edge)
            mesh.quad("Wall", [at(a, y, dl), at(b, y, dl), at(b, y, du), at(a, y, du)], [0, 1.0 if dl > du else -1.0, 0],
                      [uv_of(a, sl, low), uv_of(b, sl, low), uv_of(b, sr, low), uv_of(a, sr, low)],
                      light=nn if 0 < du - dl <= THIN else None)
    if fix:
        add_awnings(mesh, spec, at, uv_of, fix)


def add_awnings(mesh, spec, at, uv_of, fix):
    """Awnings and balconies, which stand out of the wall. The street pictures show them flat and
    slanted, as seen from the place of the camera; they get back their depth and square corners.
      awnings: [[u0, u1, y] of the top edge, [u0, u1, y] of the bottom edge, valance height, reach]
      balconies: [u0, y0, u1, y1, reach], the railing with its slab"""
    up, down = [0.0, 0.7, 0.0], [0.0, -1.0, 0.0]
    for (a0, a1, top), (b0, b1, bottom), fall, reach in spec.get("awnings", []):
        n = 6
        hem = bottom - fall
        cut = [i / n for i in range(n + 1)]
        out = [float(v) for v in np.subtract(at(a0, 0, 1), at(a0, 0, 0))]
        slope = [out[0] * 0.7, up[1], out[2] * 0.7]
        for f, g in zip(cut, cut[1:]):
            u, v = a0 + (a1 - a0) * f, a0 + (a1 - a0) * g          # where it stands
            bu, bv = b0 + (b1 - b0) * f, b0 + (b1 - b0) * g        # where the picture shows its lower edge
            low = lambda x, y: uv_of(x, fix(y), True)
            cloth = [at(u, fix(top), 0.02), at(v, fix(top), 0.02), at(v, fix(bottom), reach), at(u, fix(bottom), reach)]
            paint = [low(u, top), low(v, top), low(bv, bottom), low(bu, bottom)]
            hang = [at(u, fix(bottom), reach), at(v, fix(bottom), reach), at(v, fix(hem), reach), at(u, fix(hem), reach)]
            trim = [low(bu, bottom), low(bv, bottom), low(bv, hem), low(bu, hem)]
            for p, uv, face in ((cloth, paint, slope), (hang, trim, out)):
                mesh.quad("Awning", p, face, uv)
                mesh.quad("Awning", p, [-c for c in face], uv)        # seen from below
        # behind it, what is seen under its lower edge goes on upwards, as in a mirror (a stretched line of
        # pixels would draw stripes for who walks under it)
        u0, u1, y = min(a0, b0), max(a1, b1), hem - 0.06
        deep = y - min(top - hem, max(y - spec["base"], 0.1))
        steps = np.linspace(u0, u1, 13)
        for u, v in zip(steps, steps[1:]):
            mesh.quad("Wall", [at(u, fix(hem - 0.02), 0.01), at(v, fix(hem - 0.02), 0.01), at(v, fix(top), 0.01), at(u, fix(top), 0.01)],
                      out, [uv_of(u, fix(y), True), uv_of(v, fix(y), True), uv_of(v, fix(deep), True), uv_of(u, fix(deep), True)])
    for u0, y0, u1, y1, reach in spec.get("balconies", []):
        # square at a corner of the house, not on the mitre of the two walls: nothing goes on round it, and the
        # tip of the slab hung in the air, seen from the other street
        ends = spec.get("corner") or spec.get("ends", [0, 0])
        u0 = max(u0, 1e-3) if ends[0] else u0
        u1 = min(u1, spec["L"] - 1e-3) if ends[1] else u1
        out = [float(v) for v in np.subtract(at(u0, 0, 1), at(u0, 0, 0))]
        side = [-out[2], 0.0, out[0]]        # away from the balcony, at its left end
        a, b = fix(y0), fix(y1)
        def paint(low, high, *corners):        # one picture for the whole face, also when it crosses JOIN
            return [uv_of(u, y, (low + high) / 2 < JOIN) for u, y in corners]
        mesh.quad("Awning", [at(u0, a, reach), at(u1, a, reach), at(u1, b, reach), at(u0, b, reach)], out,
                  paint(a, b, (u0, a), (u1, a), (u1, b), (u0, b)))
        for u, w, sign in ((u0, u0 + reach, 1), (u1, u1 - reach, -1)):
            mesh.quad("Awning", [at(u, a, 0), at(u, a, reach), at(u, b, reach), at(u, b, 0)], [sign * c for c in side],
                      paint(a, b, (w, a), (u, a), (u, b), (w, b)))
        mesh.quad("Awning", [at(u0, a, 0), at(u1, a, 0), at(u1, a, reach), at(u0, a, reach)], down,
                  paint(a - reach, a, (u0, a - reach), (u1, a - reach), (u1, a), (u0, a)), light=out if reach <= THIN else None)
        mesh.quad("Awning", [at(u0, b, 0), at(u1, b, 0), at(u1, b, reach), at(u0, b, reach)], [0.0, 1.0, 0.0],
                  paint(b - 0.05, b, (u0, b), (u1, b), (u1, b - 0.05), (u0, b - 0.05)))


def add_dormers(mesh, wall, spec, attic, uv_of, deep=2.2, reach=0.05):
    """Dormers that rise above the wall of the map ("wall" of the attic): the outline of each one, cut in
    the picture, stands on the eaves and goes back over the roof. The lower ones are only painted."""
    t = wall["t"]
    n = np.array([-t[1], t[0]])
    (g0, g1), (s0, s1) = spec.get("gap", [0, 0]), spec.get("shift", [0, 0])

    def at(u, y, d):
        f = u / spec["L"]
        q = wall["org"] + t * (u + s0 + (s1 - s0) * f) + n * (OUT + d + g0 + (g1 - g0) * f)
        return [float(q[0]), float(y), float(q[1])]

    slate = attic["top"] - 0.05         # the picture has nothing but roof up there
    for d in attic.get("dormers", []):
        line = d["line"]
        if max(y for _, y in line) <= attic.get("wall", attic["top"]):
            continue
        u, y = (line[0][0] + line[-1][0]) / 2, line[0][1]
        for a, b in zip(line, line[1:]):
            mesh.quad("Wall", [at(u, y, reach), at(*a, reach), at(*b, reach)], [float(n[0]), 0.0, float(n[1])],
                      [uv_of(u, y, False), uv_of(*a, False), uv_of(*b, False)])
            along, up = b[0] - a[0], b[1] - a[1]
            size = float(np.hypot(along, up))
            out = [float(-t[0] * up / size), along / size, float(-t[1] * up / size)]
            mesh.quad("Wall", [at(*a, reach), at(*b, reach), at(*b, -deep), at(*a, -deep)], out,
                      [uv_of(v, slate, False) for v in (a[0], b[0], b[0], a[0])])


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
