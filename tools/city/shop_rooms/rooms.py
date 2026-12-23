"""Rooms behind the shop windows, modelled and rendered with Blender (the bpy module, Cycles).

  python rooms.py <folder> [--only clothes,shoes] [--size 1024] [--samples 96]

Each room is 3 m wide, 4 m deep, 3 m high, the size of a shop bay, seen from 5 m in front of its open
side, at mid height: the picture's frame is the window. The game's glass finds where a look meets the
walls, and reads the picture there (../unreal/shop_windows.py). What stands just behind the glass is a
second picture, with holes, on a plane of its own: near things slide over the room as one walks past.

Written: <name>.room.png and <name>.front.png, RGBA for the second. atlas.py puts them together.
Every shape is made here; no brand, no readable text.
"""

import argparse
import math
import os
import random

import bpy
import numpy as np

WIDE, DEEP, HIGH, EYE = 3.0, 4.0, 3.0, 5.0
FRONT = 1.05                # what is nearer to the glass than this is in the front picture

WHITE, BLACK, STEEL = (0.78, 0.77, 0.74), (0.02, 0.02, 0.022), (0.55, 0.56, 0.58)
OAK, WALNUT, PINE = (0.42, 0.27, 0.15), (0.13, 0.07, 0.04), (0.58, 0.42, 0.25)
BRASS = (0.72, 0.5, 0.2)
CLOTHS = [(0.03, 0.03, 0.035), (0.75, 0.72, 0.66), (0.05, 0.08, 0.17), (0.33, 0.04, 0.06), (0.52, 0.40, 0.25),
          (0.10, 0.14, 0.08), (0.28, 0.33, 0.38), (0.58, 0.33, 0.30), (0.09, 0.05, 0.04), (0.45, 0.17, 0.06)]
GOODS = [(0.55, 0.06, 0.05), (0.70, 0.45, 0.06), (0.08, 0.28, 0.12), (0.06, 0.16, 0.42), (0.75, 0.73, 0.68),
         (0.45, 0.20, 0.08), (0.62, 0.62, 0.20), (0.35, 0.10, 0.30)]


class Room:
    def __init__(self, name, seed):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.name, self.rng, self.mats, self.scene = name, random.Random(seed), {}, bpy.context.scene

    # ---- matter
    def mat(self, colour, rough=0.6, metal=0.0, glow=0.0, bump=0.0, grain=None):
        key = (tuple(round(c, 3) for c in colour), rough, metal, glow, bump, grain)
        if key in self.mats:
            return self.mats[key]
        m = bpy.data.materials.new("m%d" % len(self.mats))
        m.use_nodes = True
        n, link = m.node_tree.nodes, m.node_tree.links
        p = next(x for x in n if x.type == "BSDF_PRINCIPLED")
        p.inputs["Base Color"].default_value = (*colour, 1)
        p.inputs["Roughness"].default_value = rough
        p.inputs["Metallic"].default_value = metal
        if glow:
            p.inputs["Emission Color"].default_value = (*colour, 1)
            p.inputs["Emission Strength"].default_value = glow
        if grain or bump:
            at = n.new("ShaderNodeTexCoord")
            stretch = n.new("ShaderNodeMapping")
            stretch.inputs["Scale"].default_value = {"wood": (1.2, 9, 16), "plank": (14, 1.2, 14), "cloth": (60, 60, 6), None: (8, 8, 8)}[grain]
            noise = n.new("ShaderNodeTexNoise")
            noise.inputs["Scale"].default_value = 3.0
            noise.inputs["Detail"].default_value = 6.0
            link.new(at.outputs["Object"], stretch.inputs["Vector"])
            link.new(stretch.outputs["Vector"], noise.inputs["Vector"])
            if grain:
                ramp = n.new("ShaderNodeValToRGB")
                dark = 0.8 if grain == "cloth" else 0.66
                ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.3, 0.7
                ramp.color_ramp.elements[0].color = (*[c * dark for c in colour], 1)
                ramp.color_ramp.elements[1].color = (*[min(1, c * 1.15) for c in colour], 1)
                link.new(noise.outputs["Fac"], ramp.inputs["Fac"])
                link.new(ramp.outputs["Color"], p.inputs["Base Color"])
            if bump:
                b = n.new("ShaderNodeBump")
                b.inputs["Strength"].default_value = bump
                link.new(noise.outputs["Fac"], b.inputs["Height"])
                link.new(b.outputs["Normal"], p.inputs["Normal"])
        self.mats[key] = m
        return m

    def photo(self, pixels, glow=0.0):
        """Matter that shows a picture (rows from the top, 0 to 1), once over each face."""
        h, w = pixels.shape[:2]
        m = bpy.data.materials.new("photo%d" % len(bpy.data.images))
        image = bpy.data.images.new(m.name, w, h)
        image.pixels.foreach_set(np.dstack([pixels[::-1], np.ones((h, w))]).astype(np.float32).ravel())
        image.pack()
        m.use_nodes = True
        n, link = m.node_tree.nodes, m.node_tree.links
        p, tex = next(x for x in n if x.type == "BSDF_PRINCIPLED"), n.new("ShaderNodeTexImage")
        at = n.new("ShaderNodeTexCoord")
        flat = n.new("ShaderNodeMapping")
        flat.vector_type, flat.inputs["Rotation"].default_value = "POINT", (-math.pi / 2, 0, 0)     # the wall stands
        tex.image = image
        link.new(at.outputs["Generated"], flat.inputs["Vector"])
        link.new(flat.outputs["Vector"], tex.inputs["Vector"])
        link.new(tex.outputs["Color"], p.inputs["Base Color"])
        link.new(tex.outputs["Color"], p.inputs["Emission Color"])
        p.inputs["Emission Strength"].default_value, p.inputs["Roughness"].default_value = glow, 0.35
        return m

    def wood(self, colour=OAK):
        return self.mat(colour, 0.45, grain="wood")

    def cloth(self, colour=None):
        return self.mat(colour or self.rng.choice(CLOTHS), 0.9, grain="cloth")

    def goods(self):
        return self.mat(self.rng.choice(GOODS), 0.4)

    # ---- shapes
    def mesh(self, verts, faces, mat, smooth=False, at=(0, 0, 0), turn=0.0):
        me = bpy.data.meshes.new("s")
        me.from_pydata(verts, [], faces)
        me.materials.append(mat)
        if smooth:
            me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        me.update()
        o = bpy.data.objects.new("o", me)
        o.location, o.rotation_euler = at, (0, 0, turn)
        self.scene.collection.objects.link(o)
        return o

    def box(self, x0, x1, y0, y1, z0, z1, mat, bevel=0.0):
        cx, cy, cz, hx, hy, hz = (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2
        v = [(sx * hx, sy * hy, sz * hz) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
        o = self.mesh(v, [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)], mat, at=(cx, cy, cz))
        if bevel:
            b = o.modifiers.new("b", "BEVEL")
            b.width, b.segments = bevel, 3
        return o

    def lathe(self, x, y, rings, mat, sides=24, flat=1.0, turn=0.0):
        """rings [(z, r)] or [(z, rx, ry, dx, dy)] from the bottom up."""
        v, f = [], []
        for ring in rings:
            z, rx, ry, dx, dy = (*ring, ring[1] * flat, 0, 0) if len(ring) == 2 else ring
            for k in range(sides):
                a = 2 * math.pi * k / sides
                v.append((dx + rx * math.cos(a), dy + ry * math.sin(a), z))
        for i in range(len(rings) - 1):
            for k in range(sides):
                a, b = i * sides + k, i * sides + (k + 1) % sides
                f.append((a, b, b + sides, a + sides))
        f += [tuple(range(sides - 1, -1, -1)), tuple(range((len(rings) - 1) * sides, len(rings) * sides))]
        return self.mesh(v, f, mat, True, (x, y, 0), turn)

    def rod(self, a, b, r, mat, sides=10):
        import mathutils
        a, b = mathutils.Vector(a), mathutils.Vector(b)
        q = (b - a).to_track_quat("Z", "Y")
        v = [tuple(p + q @ mathutils.Vector((r * math.cos(t), r * math.sin(t), 0))) for p in (a, b)
             for t in (2 * math.pi * k / sides for k in range(sides))]
        return self.mesh(v, [(k, (k + 1) % sides, sides + (k + 1) % sides, sides + k) for k in range(sides)], mat, True)

    def ball(self, x, y, z, r, mat, sx=1.0, sy=1.0, sz=1.0, turn=0.0):
        n = 8
        o = self.lathe(0, 0, [(-r * sz * math.cos(math.pi * i / n), max(1e-3, r * math.sin(math.pi * i / n)) * sx,
                               max(1e-3, r * math.sin(math.pi * i / n)) * sy, 0, 0) for i in range(n + 1)], mat, 14)
        o.location, o.rotation_euler = (x, y, z), (0, 0, turn)
        return o

    # ---- the shell
    def shell(self, wall=WHITE, floor=OAK, ceiling=(0.7, 0.7, 0.68), back=None, planks=True, panels=4, light=9.0, warm=(1, 0.86, 0.7)):
        w, m = WIDE / 2, self.mat(wall, 0.85)
        self.box(-w - 0.1, -w, 0, DEEP, 0, HIGH, m)
        self.box(w, w + 0.1, 0, DEEP, 0, HIGH, m)
        self.box(-w - 0.1, w + 0.1, DEEP, DEEP + 0.1, 0, HIGH, back or m)
        self.box(-w - 0.1, w + 0.1, 0, DEEP + 0.1, HIGH, HIGH + 0.1, self.mat(ceiling, 0.9))
        if planks:
            for i in range(20):
                k = self.rng.uniform(0.8, 1.1)
                self.box(-w + i * 0.15, -w + i * 0.15 + 0.147, -0.2, DEEP, -0.1, 0, self.mat(tuple(c * k for c in floor), 0.35, grain="plank"))
        else:
            for i in range(5):
                for j in range(7):
                    k = self.rng.uniform(0.93, 1.03)
                    self.box(-w + i * 0.6, -w + i * 0.6 + 0.596, j * 0.6 - 0.2, j * 0.6 + 0.396, -0.1, 0, self.mat(tuple(c * k for c in floor), 0.22))
        self.box(-w - 0.1, w + 0.1, -0.3, DEEP + 0.1, -0.2, -0.09, self.mat((0.05, 0.045, 0.04)))        # under the joints
        skirting = self.mat(tuple(c * 0.75 for c in wall), 0.6)
        self.box(-w, -w + 0.015, 0, DEEP, 0, 0.09, skirting)
        self.box(w - 0.015, w, 0, DEEP, 0, 0.09, skirting)
        for i in range(panels):
            y = 0.5 + i * (DEEP - 0.8) / max(1, panels - 1)
            for x in (-0.75, 0.75):
                self.lathe(x, y, [(HIGH - 0.02, 0.07), (HIGH - 0.005, 0.07)], self.mat(warm, glow=14))
                self.lamp(x, y, HIGH - 0.06, light, warm, 0.12, spot=True)
        self.lamp(0, DEEP * 0.5, HIGH - 0.05, light * 4, warm, 1.6)
        self.walls = set(self.scene.collection.objects)

    def lamp(self, x, y, z, watts, colour=(1, 0.86, 0.7), size=0.3, spot=False, turn=None):
        d = bpy.data.lights.new("l", "SPOT" if spot else "AREA")
        d.energy, d.color = watts * (3 if spot else 1), colour
        if spot:
            d.spot_size, d.spot_blend, d.shadow_soft_size = math.radians(85), 0.7, 0.06
        else:
            d.size = size
        o = bpy.data.objects.new("l", d)
        o.location = (x, y, z)
        if turn:
            o.rotation_euler = turn
        self.scene.collection.objects.link(o)

    # ---- furniture
    def garment(self, x, y, top, length, wide, mat, along_y=True, sleeves=True):
        """Hung on a rail: a flat thing with folds, seen by its edge or its face."""
        n, m, v, f = 10, 8, [], []
        phase = self.rng.uniform(0, 6)
        for side in (1, -1):
            for i in range(m + 1):
                t = i / m
                half = wide * (0.30 + 0.2 * min(1, t * 5) + 0.05 * t) if t > 0 else wide * 0.12
                for k in range(n + 1):
                    s = 2 * k / n - 1
                    thick = 0.022 * (1 - s * s) * (0.5 + t) + 0.012 * t * math.sin(9 * s + phase)
                    v.append((s * half, side * thick + 0.004 * side, -t * length))
        row = n + 1
        for base, flip in ((0, False), ((m + 1) * row, True)):
            for i in range(m):
                for k in range(n):
                    q = [base + i * row + k, base + i * row + k + 1, base + (i + 1) * row + k + 1, base + (i + 1) * row + k]
                    f.append(tuple(reversed(q) if flip else q))
        self.mesh(v, f, mat, True, (x, y, top), (0 if along_y else math.pi / 2) + self.rng.uniform(-0.12, 0.12))
        if sleeves:
            for s in (-1, 1):
                a, b = s * wide * 0.44, s * wide * 0.52
                c, d = (math.cos(0 if along_y else math.pi / 2), math.sin(0 if along_y else math.pi / 2))
                self.rod((x + a * c, y + a * d, top - 0.06), (x + b * c, y + b * d, top - length * 0.75), 0.035, mat)

    def rail(self, x, y0, y1, height=1.5, metal=None, colours=3, long=False, step=0.075, legs=True):
        metal = metal or self.mat(STEEL, 0.25, 1.0)
        self.rod((x, y0, height), (x, y1, height), 0.012, metal)
        for y in (y0, y1) if legs else ():
            self.rod((x, y, 0), (x, y, height), 0.012, metal)
            self.rod((x - 0.22, y, 0.02), (x + 0.22, y, 0.02), 0.012, metal)
        kinds, y = [self.rng.choice(CLOTHS) for _ in range(colours)], y0 + 0.06
        while y < y1 - 0.05:
            c = self.rng.choice(kinds)
            for _ in range(self.rng.randint(2, 4)):
                if y < y1 - 0.05:
                    self.garment(x, y, height - 0.03, (1.05 if long else 0.72) + self.rng.uniform(-0.05, 0.08), 0.46, self.cloth(c))
                    y += step * self.rng.uniform(0.7, 1.3)

    def wall_rail(self, side, y0, y1, height, colours=3, long=False):
        """Clothes along a side wall, their edge to the room: side -1 left, 1 right."""
        x = side * (WIDE / 2 - 0.3)
        self.rod((x, y0, height), (x, y1, height), 0.012, self.mat(STEEL, 0.25, 1.0))
        for y in (y0, y1):
            self.rod((x, y, height), (side * WIDE / 2, y, height), 0.01, self.mat(STEEL, 0.25, 1.0))
        kinds, y = [self.rng.choice(CLOTHS) for _ in range(colours)], y0 + 0.05
        while y < y1:
            self.garment(x, y, height - 0.03, (1.1 if long else 0.75) + self.rng.uniform(-0.05, 0.08), 0.46, self.cloth(self.rng.choice(kinds)))
            y += 0.07

    def figure(self, x, y, turn=0.0, skin=None, top=None, bottom=None, dress=False, coat=False):
        """A headless shop mannequin, dressed."""
        skin = skin or self.mat(WHITE, 0.3)
        top, bottom = self.cloth(top), self.cloth(bottom)
        self.lathe(x, y, [(0, 0.17), (0.015, 0.17), (0.02, 0.16)], self.mat(STEEL, 0.2, 1.0))
        c, s = math.cos(turn), math.sin(turn)

        def put(dx, dy, rings, mat):
            self.lathe(x + dx * c - dy * s, y + dx * s + dy * c, rings, mat, turn=turn)
        for k in (-1, 1):
            step = 0.03 * k
            leg = [(0.05, 0.035, 0.09, 0, -0.03), (0.09, 0.035, 0.05, 0, 0), (0.28, 0.052, 0.058, 0, 0.01), (0.46, 0.05, 0.053, 0, 0), (0.72, 0.075, 0.08, 0, 0),
                   (0.9, 0.088, 0.095, -k * 0.01, 0)]
            put(k * 0.085, step, leg if dress else [(z, a + 0.018, b + 0.02, p, q) for z, a, b, p, q in leg[1:]], skin if dress else bottom)
            if not dress:
                put(k * 0.085, step, [(0.02, 0.045, 0.12, 0, -0.04), (0.06, 0.045, 0.11, 0, -0.03), (0.1, 0.04, 0.05, 0, 0)], self.mat(BLACK, 0.4))
            arm = [(0.80, 0.022, 0.03, k * 0.055, -0.05), (0.88, 0.03, 0.032, k * 0.045, -0.03), (1.08, 0.04, 0.042, k * 0.03, 0), (1.3, 0.052, 0.055, k * 0.01, 0), (1.42, 0.055, 0.06, -k * 0.02, 0)]
            put(k * 0.215, 0, arm[:2], skin)
            put(k * 0.215, 0, [(z, a + 0.012, b + 0.012, p, q) for z, a, b, p, q in arm[1:]], top)
        if dress:
            hem = 0.48
            put(0, 0, [(hem, 0.27, 0.22, 0, 0), (0.75, 0.215, 0.17, 0, 0), (0.95, 0.175, 0.125, 0, 0), (1.1, 0.135, 0.1, 0, 0), (1.28, 0.165, 0.115, 0, 0),
                       (1.42, 0.17, 0.095, 0, 0), (1.47, 0.075, 0.065, 0, 0)], top)
        else:
            put(0, 0, [(0.84, 0.165, 0.12, 0, 0), (0.98, 0.17, 0.125, 0, 0), (1.06, 0.15, 0.11, 0, 0)], bottom)
            low = 0.62 if coat else 0.9
            put(0, 0, [(low, 0.215, 0.165, 0, 0), (1.0, 0.185, 0.14, 0, 0), (1.1, 0.165, 0.122, 0, 0), (1.28, 0.19, 0.132, 0, 0), (1.41, 0.19, 0.105, 0, 0), (1.47, 0.085, 0.075, 0, 0)], top)
            if coat:
                put(0, -0.012, [(0.95, 0.05, 0.15, 0, 0), (1.3, 0.07, 0.125, 0, 0), (1.45, 0.06, 0.08, 0, 0)], self.cloth((0.72, 0.7, 0.66)))
        put(0, 0, [(1.44, 0.058, 0.058, 0, 0), (1.56, 0.05, 0.052, 0, 0), (1.58, 0.045, 0.045, 0, 0)], skin)

    def table(self, x, y, w, d, h, top, legs=None, solid=False):
        self.box(x - w / 2, x + w / 2, y - d / 2, y + d / 2, h - 0.04, h, top, 0.006)
        if solid:
            self.box(x - w / 2 + 0.03, x + w / 2 - 0.03, y - d / 2 + 0.03, y + d / 2 - 0.03, 0, h - 0.04, legs or top)
        else:
            for a in (-1, 1):
                for b in (-1, 1):
                    self.rod((x + a * (w / 2 - 0.05), y + b * (d / 2 - 0.05), 0), (x + a * (w / 2 - 0.05), y + b * (d / 2 - 0.05), h - 0.04), 0.018, legs or top)

    def folded(self, x, y, z, n=4, mat=None):
        for i in range(n):
            self.box(x - 0.14, x + 0.14, y - 0.12, y + 0.12, z + i * 0.036, z + i * 0.036 + 0.034, mat or self.cloth(), 0.012)

    def shoe(self, x, y, z, mat, turn=0.0, heel=0.0):
        sole = [(0, 0.04, 0.13, 0, 0), (0.02, 0.043, 0.135, 0, 0), (0.05, 0.04, 0.12, 0, 0.005), (0.075, 0.034, 0.075, 0, 0.05), (0.1, 0.03, 0.05, 0, 0.075), (0.11, 0.024, 0.042, 0, 0.078)]
        for s in (-1, 1):
            o = self.lathe(x + s * 0.055, y, sole, mat, turn=turn)
            o.location.z = z + heel

    def shelves(self, x0, x1, y0, y1, z0, z1, rows, mat, fill, back=None, lit=False):
        """Against the back (deep along y) wall: boards, sides, and what fill(x0, x1, y, z, height) puts on each."""
        self.box(x0, x0 + 0.025, y0, y1, z0, z1, mat)
        self.box(x1 - 0.025, x1, y0, y1, z0, z1, mat)
        self.box(x0, x1, y1 - 0.015, y1, z0, z1, back or mat)
        gap = (z1 - z0) / rows
        for i in range(rows + 1):
            self.box(x0, x1, y0, y1, z0 + i * gap - 0.02, z0 + i * gap, mat)
            if i < rows:
                if lit:
                    self.box(x0 + 0.03, x1 - 0.03, y0 + 0.01, y0 + 0.025, z0 + (i + 1) * gap - 0.032, z0 + (i + 1) * gap - 0.022, self.mat((1, 0.93, 0.82), glow=9))
                fill(x0 + 0.04, x1 - 0.04, (y0 + y1) / 2, z0 + i * gap, gap - 0.05)

    def side_shelves(self, side, y0, y1, z0, z1, rows, mat, fill, depth=0.32):
        """The same along a side wall: fill(y0, y1, x, z, height, side)."""
        xa, xb = sorted((side * WIDE / 2, side * (WIDE / 2 - depth)))
        for y in (y0, y1 - 0.025):
            self.box(xa, xb, y, y + 0.025, z0, z1, mat)
        gap = (z1 - z0) / rows
        for i in range(rows + 1):
            self.box(xa, xb, y0, y1, z0 + i * gap - 0.02, z0 + i * gap, mat)
            if i < rows:
                fill(y0 + 0.04, y1 - 0.04, side * (WIDE / 2 - depth / 2), z0 + i * gap, gap - 0.05, side)

    def bottles(self, small=True, colours=None):
        def fill(a, b, y, z, room, side=0):
            x = a + 0.04
            while x < b - 0.03:
                r = self.rng.uniform(0.018, 0.03) if small else 0.037
                h = min(room, self.rng.uniform(0.08, 0.16) if small else 0.3)
                m = self.mat(self.rng.choice(colours or GOODS), 0.15)
                p = (x, y) if side == 0 else (y, x)
                rings = [(0, r), (h * 0.62, r), (h * 0.72, r * 0.4), (h, r * 0.38)]
                for _ in range(1):
                    self.lathe(*p, [(z + q, s) for q, s in rings], m, 12)
                x += 2 * r + self.rng.uniform(0.012, 0.05 if small else 0.016)
        return fill

    def books(self, a, b, y, z, room, side=0):
        x = a
        while x < b - 0.03:
            w, h, d = self.rng.uniform(0.014, 0.04), min(room, self.rng.uniform(0.19, 0.27)), self.rng.uniform(0.13, 0.18)
            m = self.mat(self.rng.choice(GOODS + CLOTHS), 0.6)
            if self.rng.random() < 0.06:
                x += 0.08
            if side == 0:
                self.box(x, x + w, y - d / 2, y + d / 2, z, z + h, m)
            else:
                self.box(y - d / 2, y + d / 2, x, x + w, z, z + h, m)
            x += w + 0.001

    def packs(self, a, b, y, z, room, side=0):
        x = a
        while x < b - 0.06:
            w, h, n = self.rng.uniform(0.07, 0.16), min(room, self.rng.uniform(0.12, 0.28)), self.rng.randint(2, 4)
            m, l = self.goods(), self.mat(self.rng.choice(GOODS), 0.4)
            for _ in range(n):
                if x + w > b:
                    return
                for p, q, r, k in ((0, 1, 1, m), (0.15, 0.85, 0.72, l)):
                    d, lo, hi = 0.1 if k is m else 0.102, z + (h * 0.3 if k is l else 0), z + h * r
                    if side == 0:
                        self.box(x + w * p, x + w * q, y - d, y + d, lo, hi, k)
                    else:
                        self.box(y - d, y + d, x + w * p, x + w * q, lo, hi, k)
                x += w + 0.006

    def shoes_on(self, a, b, y, z, room, side=0):
        x = a + 0.12
        while x < b - 0.08:
            c = self.mat(self.rng.choice(CLOTHS + [(0.7, 0.7, 0.68)]), 0.4)
            self.shoe(*((x, y) if side == 0 else (y, x)), z, c, turn=0 if side == 0 else -side * math.pi / 2 + math.pi)
            x += 0.26

    def boxes_on(self, a, b, y, z, room, side=0):
        x = a
        while x < b - 0.25:
            self.box(*((x, x + 0.27, y - 0.14, y + 0.14) if side == 0 else (y - 0.14, y + 0.14, x, x + 0.27)), z, z + min(room, 0.11), self.mat(self.rng.choice([WHITE, (0.5, 0.35, 0.2), BLACK]), 0.7))
            x += 0.29

    def chair(self, x, y, turn, mat, legs):
        c, s = math.cos(turn), math.sin(turn)
        at = lambda a, b, z: (x + a * c - b * s, y + a * s + b * c, z)  # noqa: E731
        o = self.box(-0.2, 0.2, -0.2, 0.2, 0.43, 0.47, mat, 0.012)
        o.location, o.rotation_euler = (x, y, 0.45), (0, 0, turn)
        for a in (-0.17, 0.17):
            self.rod(at(a, -0.17, 0), at(a, -0.16, 0.44), 0.013, legs)
            self.rod(at(a, 0.19, 0), at(a, 0.21, 0.88), 0.013, legs)
        o = self.box(-0.2, 0.2, -0.012, 0.012, 0, 0.26, mat, 0.01)
        o.location, o.rotation_euler = at(0, 0.21, 0.76), (0, 0, turn)

    def pendant(self, x, y, z, mat, r=0.16):
        self.rod((x, y, z + 0.18), (x, y, HIGH), 0.006, self.mat(BLACK))
        self.lathe(x, y, [(z, r), (z + 0.06, r * 0.93), (z + 0.13, r * 0.55), (z + 0.19, 0.03)], mat)
        self.ball(x, y, z + 0.03, 0.05, self.mat((1, 0.8, 0.5), glow=25))
        self.lamp(x, y, z - 0.03, 14, (1, 0.75, 0.45), 0.12)

    def plant(self, x, y, z, size, pot=None):
        self.lathe(x, y, [(z, size * 0.18), (z + size * 0.3, size * 0.25), (z + size * 0.31, size * 0.22)], pot or self.mat(WHITE, 0.5))
        green = [self.mat((0.04 * k, 0.13 * k, 0.03 * k), 0.5) for k in (0.7, 1.0, 1.4)]
        for i in range(34):
            a, up, reach = i * 2.4, self.rng.uniform(0.3, 1.0), self.rng.uniform(0.2, 0.42) * size
            ox, oy, oz = x, y, z + size * 0.3
            tip = (ox + math.cos(a) * reach, oy + math.sin(a) * reach, oz + up * size * 0.7)
            mid = (ox + math.cos(a) * reach * 0.45, oy + math.sin(a) * reach * 0.45, oz + up * size * 0.62)
            w = size * 0.045
            px, py = -math.sin(a) * w, math.cos(a) * w
            self.mesh([(ox, oy, oz), (mid[0] + px, mid[1] + py, mid[2]), tip, (mid[0] - px, mid[1] - py, mid[2])], [(0, 1, 2, 3)], self.rng.choice(green))

    def picture(self, x, y, z, w, h, side=0, frame=BLACK, tones=None):
        """An abstract picture in a frame, on the back wall (side 0) or a side wall."""
        def slab(a0, a1, b0, b1, out, m):
            if side == 0:
                self.box(x + a0, x + a1, y - out, y, z + b0, z + b1, m)
            else:
                e = side * WIDE / 2
                self.box(*sorted((e, e - side * out)), y + a0, y + a1, z + b0, z + b1, m)
        slab(-w / 2, w / 2, -h / 2, h / 2, 0.025, self.mat(frame, 0.4))
        tones = tones or self.rng.sample(CLOTHS + GOODS, 4)
        slab(-w / 2 + 0.03, w / 2 - 0.03, -h / 2 + 0.03, h / 2 - 0.03, 0.027, self.mat(tones[0], 0.6))
        for i, c in enumerate(tones[1:]):
            a, b = sorted(self.rng.uniform(-w / 2 + 0.05, w / 2 - 0.05) for _ in range(2))
            d, e = sorted(self.rng.uniform(-h / 2 + 0.05, h / 2 - 0.05) for _ in range(2))
            slab(a, max(b, a + 0.06), d, max(e, d + 0.06), 0.029 + i * 0.001, self.mat(c, 0.6))

    # ---- pictures
    def render(self, folder, size, samples):
        sc = self.scene
        cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
        cam.location, cam.rotation_euler = (0, -EYE, HIGH / 2), (math.pi / 2, 0, 0)
        cam.data.sensor_width, cam.data.lens = 36, 36 * EYE / WIDE
        sc.collection.objects.link(cam)
        sc.camera = cam
        sc.world = bpy.data.worlds.new("w")
        sc.world.use_nodes = True
        sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.87, 1, 1)     # the street
        sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.6
        sc.render.engine = "CYCLES"
        cy = sc.cycles
        cy.device, cy.samples, cy.use_denoising, cy.max_bounces, cy.sample_clamp_indirect = "CPU", samples, True, 5, 4
        sc.render.resolution_x = sc.render.resolution_y = size
        sc.render.film_transparent = True
        sc.view_settings.view_transform = "Standard"
        sc.view_settings.exposure = 0.0
        sc.render.image_settings.file_format, sc.render.image_settings.color_mode = "PNG", "RGBA"
        things = [o for o in sc.collection.objects if o.type == "MESH"]
        bpy.context.view_layer.update()

        def near(o):
            ys = [(o.matrix_world @ v.co).y for v in o.data.vertices]
            return max(ys) < FRONT
        front = {o for o in things if o not in self.walls and near(o)}
        for part in ("room", "front"):
            for o in things:
                o.visible_camera = (o in front) == (part == "front")
                o.hide_render = part == "room" and o in front       # nor its shadow, which would stay behind
            sc.render.filepath = os.path.join(folder, "%s.%s.png" % (self.name, part))
            bpy.ops.render.render(write_still=True)


def clothes(r):
    r.shell((0.74, 0.70, 0.64), (0.50, 0.36, 0.22))
    r.wall_rail(-1, 1.2, 3.7, 1.75, 4)
    r.wall_rail(1, 1.2, 3.7, 1.75, 3, long=True)
    r.shelves(-0.9, 0.9, 3.62, 3.98, 0.9, 2.5, 4, r.wood(), lambda a, b, y, z, h: [r.folded(a + 0.17 + i * 0.33, y, z, r.rng.randint(3, 6)) for i in range(int((b - a) / 0.33))])
    r.table(0, 2.1, 1.0, 0.7, 0.8, r.wood(), r.mat(BLACK))
    for i in range(6):
        r.folded(-0.33 + i % 3 * 0.33, 1.95 + i // 3 * 0.3, 0.8, r.rng.randint(2, 5))
    r.figure(-0.85, 0.55, 0.25, dress=True, top=(0.33, 0.04, 0.06))
    r.figure(-0.15, 0.7, -0.1, top=(0.75, 0.72, 0.66), bottom=(0.05, 0.08, 0.17))
    r.figure(0.85, 0.5, -0.3, top=(0.52, 0.40, 0.25), bottom=(0.03, 0.03, 0.035), coat=True)


def menswear(r):
    r.shell((0.10, 0.12, 0.13), WALNUT, back=r.wood(WALNUT), light=13)
    fill = lambda a, b, y, z, h: [r.folded(a + 0.17 + i * 0.32, y, z, r.rng.randint(4, 7)) for i in range(int((b - a) / 0.32))]  # noqa: E731
    r.shelves(-1.45, -0.05, 3.6, 3.98, 0.4, 2.6, 5, r.wood(OAK), fill, lit=True)
    r.shelves(0.05, 1.45, 3.6, 3.98, 0.4, 2.6, 5, r.wood(OAK), fill, lit=True)
    r.rail(-0.95, 1.3, 2.9, 1.45, r.mat(BRASS, 0.3, 1.0), 3)
    r.rail(0.95, 1.3, 2.9, 1.45, r.mat(BRASS, 0.3, 1.0), 2)
    r.figure(-0.7, 0.55, 0.2, r.mat(BLACK, 0.4), (0.05, 0.08, 0.17), (0.28, 0.33, 0.38), coat=True)
    r.figure(0.75, 0.6, -0.2, r.mat(BLACK, 0.4), (0.10, 0.14, 0.08), (0.03, 0.03, 0.035))
    r.table(0.05, 0.6, 0.55, 0.4, 0.55, r.wood(OAK), r.mat(BRASS, 0.3, 1.0))
    r.folded(-0.05, 0.6, 0.55, 3)
    r.shoe(0.2, 0.6, 0.55, r.mat((0.2, 0.08, 0.03), 0.3), 0.3)


def shoes(r):
    r.shell((0.80, 0.79, 0.77), (0.45, 0.44, 0.42), planks=False, light=10)
    r.shelves(-1.3, 1.3, 3.66, 3.98, 0.5, 2.6, 6, r.mat(WHITE, 0.4), r.shoes_on, lit=True)
    r.side_shelves(-1, 1.2, 3.5, 0.5, 2.3, 5, r.mat(WHITE, 0.4), r.shoes_on)
    r.side_shelves(1, 1.2, 3.5, 0.5, 2.3, 5, r.mat(WHITE, 0.4), r.boxes_on)
    r.box(-0.65, 0.65, 2.1, 2.6, 0.12, 0.44, r.cloth((0.45, 0.17, 0.06)), 0.03)
    for x, y, h in ((-1.1, 0.5, 0.5), (-0.65, 0.65, 0.8), (-0.2, 0.45, 0.4), (0.3, 0.65, 0.95), (0.75, 0.45, 0.6), (1.15, 0.65, 0.35)):
        r.box(x - 0.18, x + 0.18, y - 0.18, y + 0.18, 0, h, r.mat(WHITE, 0.4), 0.008)
        r.shoe(x, y, h, r.mat(r.rng.choice(CLOTHS + GOODS), 0.35), r.rng.uniform(-0.7, 0.7) + math.pi)


def jewels(r):
    r.shell((0.16, 0.10, 0.11), (0.18, 0.10, 0.07), back=r.mat((0.10, 0.05, 0.06), 0.8), light=11)
    for x in (-0.95, 0, 0.95):
        r.shelves(x - 0.4, x + 0.4, 3.7, 3.98, 1.0, 2.4, 3, r.mat(BRASS, 0.3, 1.0), r.bottles(True, [(0.7, 0.55, 0.25), (0.75, 0.74, 0.72), (0.05, 0.03, 0.03)]), r.mat(BLACK), lit=True)
    r.table(0, 2.4, 1.9, 0.55, 0.95, r.mat((0.6, 0.62, 0.63), 0.05), r.wood(WALNUT), solid=True)
    r.box(-1.45, 1.45, 0.25, 0.85, 0, 0.72, r.wood(WALNUT), 0.01)
    velvet = r.mat((0.62, 0.58, 0.52), 0.95)
    for i in range(7):
        x, h = -1.2 + i * 0.4, r.rng.choice((0.1, 0.2, 0.3))
        r.box(x - 0.13, x + 0.13, 0.42, 0.68, 0.72, 0.72 + h, velvet, 0.01)
        if i % 2:
            r.lathe(x, 0.55, [(0.72 + h, 0.05, 0.04, 0, 0), (0.80 + h, 0.055, 0.045, 0, 0), (0.88 + h, 0.1, 0.05, 0, 0), (0.95 + h, 0.05, 0.035, 0, 0), (1.03 + h, 0.032, 0.03, 0, 0)], r.mat((0.05, 0.04, 0.045), 0.9))
            for k in range(9):
                a = math.pi * (k / 8 - 0.0)
                r.ball(x + 0.065 * math.cos(a), 0.495, 0.93 + h - 0.075 * math.sin(a), 0.011, r.mat(BRASS, 0.15, 1.0))
        else:
            r.lathe(x, 0.55, [(0.72 + h, 0.05), (0.75 + h, 0.05), (0.76 + h, 0.02), (0.82 + h, 0.02)], velvet)
            r.lathe(x, 0.55, [(0.775 + h, 0.034), (0.795 + h, 0.034)], r.mat(BRASS, 0.12, 1.0))


def beauty(r):
    r.shell((0.82, 0.80, 0.79), (0.6, 0.6, 0.58), planks=False, light=11, warm=(1, 0.93, 0.85))
    pale = [(0.75, 0.55, 0.52), (0.75, 0.73, 0.7), (0.5, 0.25, 0.28), (0.7, 0.55, 0.25), (0.1, 0.09, 0.1), (0.35, 0.5, 0.5)]
    for x in (-0.98, 0, 0.98):
        r.shelves(x - 0.45, x + 0.45, 3.7, 3.98, 0.7, 2.5, 5, r.mat(WHITE, 0.3), r.bottles(True, pale), lit=True)
    r.side_shelves(-1, 1.2, 3.5, 0.7, 2.2, 4, r.mat(WHITE, 0.3), lambda a, b, y, z, h, s: r.bottles(True, pale)(a, b, y, z, h, s))
    r.side_shelves(1, 1.2, 3.5, 0.7, 2.2, 4, r.mat(WHITE, 0.3), lambda a, b, y, z, h, s: r.bottles(True, pale)(a, b, y, z, h, s))
    r.table(0, 2.2, 1.0, 0.6, 0.9, r.mat(WHITE, 0.2), solid=True)
    r.bottles(True, pale)(-0.45, 0.45, 2.1, 0.9, 0.3)
    r.bottles(True, pale)(-0.45, 0.45, 2.3, 0.9, 0.3)
    for x, h in ((-1.0, 0.7), (-0.45, 0.95), (0.2, 0.6), (0.75, 0.85), (1.2, 0.5)):
        r.lathe(x, 0.55, [(0, 0.2), (h, 0.2)], r.mat(r.rng.choice(pale[:2]), 0.4), 40)
        for k in range(5):
            a = k * 1.257
            R, H = r.rng.uniform(0.022, 0.04), r.rng.uniform(0.1, 0.24)
            r.lathe(x + 0.11 * math.cos(a), 0.55 + 0.11 * math.sin(a), [(h, R), (h + H * 0.65, R), (h + H * 0.7, R * 0.5), (h + H, R * 0.5)], r.mat(r.rng.choice(pale), 0.15), 16)


def phones(r):
    r.shell((0.80, 0.81, 0.83), (0.42, 0.43, 0.45), planks=False, light=12, warm=(1, 0.97, 0.93))
    for i in range(3):
        r.box(-1.3 + i * 0.9, -0.5 + i * 0.9, 3.95, 3.99, 1.3, 2.1, r.photo(view(r.rng, ["peaks", "sea", "house"][i]), 0.7))
    r.box(-1.4, 1.4, 3.6, 3.98, 0, 1.0, r.mat(WHITE, 0.3))
    for y in (1.7, 2.8):
        r.table(0, y, 1.9, 0.6, 0.92, r.wood(PINE), r.mat(WHITE, 0.4), solid=True)
        for i in range(6):
            r.box(-0.8 + i * 0.32 - 0.04, -0.8 + i * 0.32 + 0.04, y - 0.17, y - 0.03, 0.92, 0.935, r.mat(BLACK, 0.1))
    for x, c in ((-0.95, (0.05, 0.3, 0.75)), (0.95, (0.75, 0.25, 0.08))):
        r.box(x - 0.36, x + 0.36, 0.5, 0.53, 1.0, 2.1, r.mat(c, glow=0.6))
        r.box(x - 0.2, x + 0.2, 0.485, 0.5, 1.17, 1.97, r.mat(BLACK, 0.2), 0.012)        # a telephone as tall as a child
        r.box(x - 0.18, x + 0.18, 0.481, 0.485, 1.2, 1.94, r.photo(view(r.rng, "peaks" if x < 0 else "sea", 96, 168), 0.5))
    r.box(-0.45, 0.45, 0.4, 0.7, 0, 0.85, r.mat(WHITE, 0.3), 0.01)
    for i in range(4):
        r.box(-0.33 + i * 0.22 - 0.04, -0.33 + i * 0.22 + 0.04, 0.5, 0.52, 0.86, 1.02, r.mat(BLACK, 0.08), 0.004)
        r.box(-0.33 + i * 0.22 - 0.035, -0.33 + i * 0.22 + 0.035, 0.497, 0.5, 0.867, 1.013, r.mat(r.rng.choice(GOODS), glow=1.0))


def bakery(r):
    r.shell((0.70, 0.58, 0.42), (0.35, 0.26, 0.20), planks=False, light=12, warm=(1, 0.8, 0.58))
    crust = [r.mat(c, 0.55, bump=0.4) for c in ((0.45, 0.22, 0.07), (0.55, 0.30, 0.10), (0.36, 0.16, 0.05))]

    def loaves(a, b, y, z, h):
        x = a + 0.12
        while x < b - 0.1:
            r.ball(x, y, z + 0.055, 0.1, r.rng.choice(crust), 1.0, 1.2, 0.6)
            x += 0.21

    def sticks(a, b, y, z, h):
        x = a + 0.04
        while x < b:
            r.rod((x, y + 0.1, z), (x + r.rng.uniform(-0.03, 0.03), y + 0.04, z + min(h, 0.55)), 0.028, r.rng.choice(crust))
            x += 0.07
    r.shelves(-1.4, 0.1, 3.6, 3.98, 1.0, 2.5, 4, r.wood(OAK), loaves)
    r.shelves(0.15, 1.4, 3.6, 3.98, 1.0, 2.5, 2, r.wood(OAK), sticks)
    r.box(-1.4, 1.4, 2.3, 2.9, 0, 0.9, r.wood(PINE), 0.01)
    r.box(-1.4, 1.4, 2.25, 2.95, 0.9, 0.94, r.mat((0.7, 0.68, 0.64), 0.2), 0.005)
    r.box(-1.2, -0.2, 2.4, 2.8, 0.94, 1.25, r.mat((0.55, 0.6, 0.6), 0.05))
    r.box(-1.4, 1.4, 0.25, 0.95, 0, 0.7, r.wood(PINE), 0.01)
    sweet = [(0.5, 0.05, 0.06), (0.7, 0.6, 0.45), (0.12, 0.05, 0.03), (0.35, 0.45, 0.12), (0.75, 0.45, 0.5)]
    for i in range(6):
        x = -1.17 + i * 0.47
        r.box(x - 0.2, x + 0.2, 0.36, 0.86, 0.70, 0.715, r.mat(STEEL if i % 2 else WHITE, 0.25))
        c = r.mat(r.rng.choice(sweet), 0.3)
        for k in range(12):
            px, py = x - 0.13 + k % 3 * 0.13, 0.43 + k // 3 * 0.12
            if i in (1, 4):
                r.ball(px, py, 0.745, 0.055, r.rng.choice(crust), 0.9, 1.3, 0.6, 0.5)
            else:
                r.lathe(px, py, [(0.715, 0.045), (0.74, 0.048), (0.742, 0.042)], crust[0], 16)
                r.ball(px, py, 0.75, 0.032, c, sz=0.7)
    for x in (-0.9, 0, 0.9):
        r.pendant(x, 0.6, 2.2, r.mat(BRASS, 0.3, 1.0))


def cafe(r):
    r.shell((0.22, 0.27, 0.22), (0.30, 0.18, 0.10), back=r.wood(WALNUT), light=5, warm=(1, 0.74, 0.46))
    r.box(-1.45, 1.1, 2.9, 3.35, 0, 1.08, r.wood(WALNUT), 0.01)
    r.box(-1.48, 1.13, 2.85, 3.4, 1.08, 1.12, r.mat((0.6, 0.58, 0.55), 0.15), 0.006)
    r.shelves(-1.3, 0.9, 3.72, 3.98, 1.35, 2.6, 3, r.mat(BRASS, 0.3, 1.0), r.bottles(False, [(0.05, 0.12, 0.05), (0.35, 0.14, 0.03), (0.6, 0.58, 0.5), (0.2, 0.02, 0.03)]), r.mat((0.25, 0.27, 0.28), 0.08, 0.9), lit=True)
    dark, seat = r.mat(BLACK, 0.4), r.wood(OAK)
    for x, y in ((-0.85, 1.9), (0.85, 2.0)):
        r.lathe(x, y, [(0, 0.2), (0.02, 0.2), (0.03, 0.03), (0.72, 0.03), (0.73, 0.32), (0.76, 0.32)], seat, 32)
        r.chair(x - 0.42, y, math.pi / 2, seat, dark)
        r.chair(x + 0.42, y, -math.pi / 2, seat, dark)
    for x in (-0.8, 0.8):
        r.lathe(x, 0.6, [(0, 0.19), (0.02, 0.19), (0.03, 0.03), (0.72, 0.03)], dark, 24)
        r.lathe(x, 0.6, [(0.72, 0.31), (0.755, 0.31)], r.mat((0.62, 0.6, 0.56), 0.2), 40)
        r.chair(x - 0.42, 0.6, math.pi / 2, seat, dark)
        r.chair(x + 0.42, 0.6, -math.pi / 2, seat, dark)
        r.lathe(x - 0.12, 0.55, [(0.757, 0.035), (0.76, 0.006), (0.83, 0.006), (0.86, 0.034), (0.94, 0.03)], r.mat((0.6, 0.63, 0.63), 0.05), 16)
        r.lathe(x + 0.1, 0.62, [(0.757, 0.07), (0.765, 0.075)], r.mat(WHITE, 0.2))
        r.lathe(x + 0.1, 0.62, [(0.766, 0.025), (0.82, 0.038)], r.mat(WHITE, 0.2))
        r.pendant(x, 0.6, 1.95, r.mat((0.35, 0.05, 0.03), 0.35))
    r.pendant(0, 2.4, 2.1, r.mat(BRASS, 0.3, 1.0))


def fastfood(r):
    r.shell((0.62, 0.58, 0.52), (0.28, 0.27, 0.26), back=r.mat((0.35, 0.05, 0.04), 0.5), planks=False, light=11, warm=(1, 0.9, 0.76))
    r.box(-1.45, 1.45, 2.6, 3.1, 0, 1.05, r.mat((0.40, 0.06, 0.04), 0.35), 0.01)
    r.box(-1.48, 1.48, 2.55, 3.15, 1.05, 1.1, r.mat((0.7, 0.68, 0.65), 0.2), 0.006)
    for i in range(4):
        x = -1.08 + i * 0.72
        r.box(x - 0.33, x + 0.33, 2.9, 2.94, 2.05, 2.6, r.mat(BLACK, 0.4))
        r.box(x - 0.31, x + 0.31, 2.89, 2.9, 2.07, 2.58, r.mat((0.75, 0.62, 0.42) if i % 2 else (0.62, 0.2, 0.08), glow=0.8))
        r.ball(x - 0.12, 2.885, 2.3, 0.11, r.mat((0.6, 0.33, 0.1), glow=0.7), 1, 0.05, 0.8)
        for k in range(4):
            r.box(x + 0.04, x + 0.26, 2.88, 2.89, 2.18 + k * 0.09, 2.2 + k * 0.09, r.mat(WHITE, glow=0.6))
    for x in (-0.7, 0.25):
        r.box(x - 0.13, x + 0.13, 2.7, 2.75, 1.12, 1.4, r.mat(BLACK, 0.2))
    seat, leg = r.mat((0.62, 0.45, 0.10), 0.4), r.mat(BLACK, 0.4)
    r.box(-1.45, 1.45, 0.3, 0.68, 1.0, 1.04, r.wood(PINE), 0.006)
    for x in (-1.4, 0, 1.4):
        r.rod((x, 0.5, 0), (x, 0.5, 1.0), 0.03, leg)
    for i in range(4):
        x = -1.05 + i * 0.7
        r.lathe(x, 0.86, [(0, 0.17), (0.02, 0.17), (0.03, 0.025), (0.7, 0.025), (0.71, 0.17), (0.75, 0.17)], seat, 28)
    r.box(-0.75, -0.45, 0.38, 0.6, 1.04, 1.055, r.mat((0.25, 0.1, 0.05), 0.5))
    r.lathe(-0.5, 0.45, [(1.055, 0.03), (1.19, 0.042)], r.mat((0.6, 0.08, 0.05), 0.4))
    r.box(-0.72, -0.6, 0.42, 0.54, 1.055, 1.13, r.mat((0.6, 0.45, 0.25), 0.6))


def ridge(rng, x, level, rough):
    """A skyline: a few waves of random phase, higher ones smaller."""
    return level + sum(rough / k ** 1.15 * np.sin(k * x * 5.0 + rng.uniform(0, 6.28)) for k in range(1, 24))


def view(rng, kind, w=168, h=96):
    """A holiday or property picture, painted: sea, mountains, house or street front."""
    y, x = np.mgrid[0:h, 0:w]
    x, y = x / w * w / h, y / h
    out = np.empty((h, w, 3))
    top, low = [((0.20, 0.42, 0.72), (0.72, 0.84, 0.92)), ((0.25, 0.30, 0.55), (0.98, 0.70, 0.45))][rng.random() < 0.35]
    out[:] = np.array(top) + (np.array(low) - np.array(top)) * np.clip(y / 0.6, 0, 1)[..., None]
    grain = np.random.default_rng(rng.randrange(1 << 30)).normal(0, 1, (h, w))
    soft = (grain + np.roll(grain, 1, 0) + np.roll(grain, 1, 1) + np.roll(grain, 2, 1)) / 4

    def fill(where, colour, noise=0.05):
        out[where] = (np.array(colour) * (1 + noise * soft[..., None] * 2))[where]
    if kind == "sea":
        fill(y > 0.5, (0.05, 0.30, 0.42), 0.10)
        fill(y > 0.62, (0.10, 0.48, 0.52), 0.08)
        fill((y > ridge(rng, x, 0.47, 0.03)) & (y < 0.5), (0.24, 0.33, 0.36))
        fill(y > 0.80 + 0.10 * x - 0.08, (0.80, 0.70, 0.52), 0.04)
        for _ in range(3):
            cx, cy = rng.uniform(0.2, 1.5), rng.uniform(0.86, 0.94)
            fill(((x - cx) / 0.10) ** 2 + ((y - cy + 0.10) / 0.05) ** 2 < 1, rng.choice([(0.85, 0.25, 0.2), (0.95, 0.9, 0.8), (0.2, 0.4, 0.6)]))
            fill((abs(x - cx) < 0.006) & (y > cy - 0.08) & (y < cy + 0.03), (0.4, 0.3, 0.2))
    elif kind == "peaks":
        far, near, wood = ridge(rng, x, 0.40, 0.10), ridge(rng, x, 0.55, 0.07), ridge(rng, x, 0.74, 0.04)
        fill(y > far, (0.45, 0.52, 0.62))
        fill((y > far) & (y < far + 0.10 + 0.05 * soft), (0.92, 0.94, 0.97), 0.03)
        fill(y > near, (0.25, 0.33, 0.34), 0.10)
        fill(y > wood, (0.10, 0.20, 0.11), 0.25)
        fill(y > 0.88, (0.35, 0.45, 0.20), 0.15)
    else:
        house = kind == "house"
        wall = rng.choice([(0.86, 0.78, 0.64), (0.80, 0.62, 0.45), (0.88, 0.86, 0.82), (0.72, 0.50, 0.40)])
        fill(y > ridge(rng, x, 0.55, 0.05), (0.16, 0.28, 0.13), 0.25)
        x0, x1, eave, foot = (0.35, 1.40, 0.42, 0.80) if house else (0.0, 1.75, 0.06, 0.90)
        fill((y > eave) & (y < foot) & (x > x0) & (x < x1), wall, 0.03)
        if house:
            fill((y < eave) & (y > eave - 0.2 + 0.2 * np.clip(abs(x - 0.875) - 0.35, 0, 1) / 0.25), (0.55, 0.27, 0.17), 0.12)
        floors, bays = (2, 5) if house else (4, 8)
        dx, dy = (x1 - x0) / bays, (foot - eave) / floors
        u, v = (x - x0) % dx / dx, (y - eave) % dy / dy
        on = (x > x0) & (x < x1) & (y > eave) & (y < foot)
        fill(on & (abs(u - 0.5) < 0.42) & (v > 0.2) & (v < 0.82), rng.choice([(0.35, 0.45, 0.50), (0.45, 0.30, 0.22), (0.30, 0.42, 0.33)]))
        fill(on & (abs(u - 0.5) < 0.22) & (v > 0.2) & (v < 0.82), (0.10, 0.14, 0.18), 0.2)
        fill(on & (abs(u - 0.5) < 0.02) & (v > 0.2) & (v < 0.82), (0.9, 0.9, 0.88))
        fill(y > foot, (0.36, 0.46, 0.22) if house else (0.45, 0.44, 0.42), 0.15)
    return np.clip(out, 0, 1)


def agency(r):
    r.shell((0.76, 0.77, 0.78), (0.26, 0.29, 0.33), planks=False, light=11, warm=(1, 0.96, 0.9))
    r.box(-1.5, 1.5, 3.9, 3.99, 0, HIGH, r.mat((0.06, 0.16, 0.30), 0.6))
    r.picture(-0.75, 3.9, 1.8, 0.7, 0.9, frame=WHITE)
    r.box(-0.1, 1.2, 2.7, 3.3, 0.70, 0.74, r.wood(PINE), 0.006)
    r.box(-0.1, -0.06, 2.7, 3.3, 0, 0.7, r.mat(WHITE))
    r.box(1.16, 1.2, 2.7, 3.3, 0, 0.7, r.mat(WHITE))
    r.box(0.35, 0.85, 3.05, 3.08, 0.86, 1.18, r.mat(BLACK, 0.3))
    r.rod((0.6, 3.1, 0.74), (0.6, 3.1, 0.9), 0.02, r.mat(BLACK))
    r.chair(0.3, 2.3, 0.1, r.cloth((0.06, 0.16, 0.30)), r.mat(STEEL, 0.3, 1.0))
    r.chair(0.95, 2.35, -0.2, r.cloth((0.06, 0.16, 0.30)), r.mat(STEEL, 0.3, 1.0))
    r.plant(-1.05, 3.1, 0, 1.4)
    for i, x in enumerate((-1.05, -0.35, 0.35, 1.05)):          # offers hung in the window
        for k in range(3):
            z = 0.85 + k * 0.5
            r.box(x - 0.24, x + 0.24, 0.3, 0.306, z, z + 0.42, r.mat(WHITE, 0.4, glow=0.35))
            r.box(x - 0.21, x + 0.21, 0.297, 0.3, z + 0.13, z + 0.39, r.photo(view(r.rng, r.rng.choice(["sea", "peaks", "house", "street"])), 0.3))
            for q in range(3):
                r.box(x - 0.21, x + r.rng.uniform(0.0, 0.2), 0.297, 0.3, z + 0.03 + q * 0.035, z + 0.045 + q * 0.035, r.mat((0.15, 0.16, 0.18)))
        r.rod((x, 0.3, 0.8), (x, 0.3, HIGH), 0.003, r.mat(STEEL, 0.3, 1.0))


def pharmacy(r):
    r.shell((0.80, 0.83, 0.80), (0.62, 0.64, 0.62), planks=False, light=13, warm=(0.95, 1, 0.95))
    white = r.mat(WHITE, 0.35)
    for x in (-0.98, 0, 0.98):
        r.shelves(x - 0.45, x + 0.45, 3.7, 3.98, 1.1, 2.5, 5, white, r.packs, r.mat((0.10, 0.42, 0.22), 0.5))
    r.side_shelves(-1, 1.2, 3.4, 0.3, 2.1, 5, white, r.packs)
    r.side_shelves(1, 1.2, 3.4, 0.3, 2.1, 5, white, lambda a, b, y, z, h, s: r.bottles(True, [(0.75, 0.74, 0.7), (0.2, 0.45, 0.3), (0.65, 0.35, 0.15), (0.3, 0.45, 0.6)])(a, b, y, z, h, s))
    r.box(-1.1, 1.1, 2.7, 3.1, 0, 1.0, white, 0.02)
    r.box(-0.9, 0.9, 2.68, 2.7, 0.2, 0.8, r.mat((0.08, 0.40, 0.20), 0.4))
    r.box(-1.4, 1.4, 0.3, 0.85, 0, 0.45, white, 0.01)
    for x, h in ((-1.0, 0.3), (-0.4, 0.55), (0.3, 0.2), (0.95, 0.45)):
        c = r.mat(r.rng.choice([(0.2, 0.45, 0.3), (0.3, 0.5, 0.6), (0.7, 0.5, 0.3)]), 0.4)
        r.box(x - 0.25, x + 0.25, 0.4, 0.75, 0.45, 0.45 + h, c, 0.01)
        for k in range(4):
            r.box(x - 0.2 + k * 0.1, x - 0.12 + k * 0.1, 0.5, 0.56, 0.45 + h, 0.65 + h, r.mat(WHITE, 0.4))
            r.box(x - 0.2 + k * 0.1, x - 0.12 + k * 0.1, 0.497, 0.5, 0.5 + h, 0.57 + h, c)
    r.box(-0.02, 0.62, 0.3, 0.31, 1.25, 2.15, r.mat((0.55, 0.68, 0.62), 0.4, glow=0.3))
    r.ball(0.3, 0.3, 1.75, 0.2, r.mat((0.7, 0.45, 0.33), 0.6), 1, 0.04, 1.2)


def grocery(r):
    r.shell((0.74, 0.74, 0.70), (0.50, 0.49, 0.46), planks=False, light=13, warm=(1, 0.95, 0.87))
    grey = r.mat((0.6, 0.6, 0.6), 0.4)
    r.shelves(-1.45, 1.45, 3.6, 3.98, 0.1, 2.3, 6, grey, r.packs)
    r.side_shelves(-1, 1.2, 3.5, 0.1, 2.1, 5, grey, r.packs)
    r.side_shelves(1, 1.2, 3.5, 0.1, 2.1, 5, grey, lambda a, b, y, z, h, s: r.bottles(False)(a, b, y, z, h, s))
    fruit = [(0.6, 0.07, 0.04), (0.72, 0.33, 0.03), (0.65, 0.55, 0.06), (0.22, 0.4, 0.05), (0.25, 0.04, 0.15), (0.62, 0.42, 0.12)]
    for i in range(6):                                          # crates of fruit on a slope
        x = -1.2 + i * 0.48
        r.box(x - 0.22, x + 0.22, 0.3, 0.9, 0.0, 0.62, r.wood(PINE), 0.005)
        for a, b, c, d in ((x - 0.23, x + 0.23, 0.28, 0.3), (x - 0.23, x - 0.21, 0.3, 0.9), (x + 0.21, x + 0.23, 0.3, 0.9)):
            r.box(a, b, c, d, 0.6, 0.74, r.wood(PINE))
        m = [r.mat(tuple(v * k for v in fruit[i]), 0.35) for k in (0.8, 1.0, 1.15)]
        for k in range(30):
            r.ball(x - 0.16 + k % 5 * 0.08, 0.36 + k // 5 * 0.095, 0.69 + 0.012 * (k // 5) + r.rng.uniform(0, 0.02), 0.043, r.rng.choice(m))


def bookshop(r):
    r.shell((0.50, 0.43, 0.33), (0.36, 0.23, 0.13), light=8, warm=(1, 0.8, 0.57))
    oak = r.wood(OAK)
    for x in (-0.98, 0, 0.98):
        r.shelves(x - 0.47, x + 0.47, 3.68, 3.98, 0.1, 2.7, 8, oak, r.books)
    r.side_shelves(-1, 1.2, 3.6, 0.1, 2.5, 7, oak, r.books)
    r.side_shelves(1, 1.2, 3.6, 0.1, 2.5, 7, oak, r.books)

    def piles(x0, x1, y0, y1, z):
        x = x0
        while x < x1:
            y = y0
            while y < y1:
                m = r.mat(r.rng.choice(GOODS + CLOTHS), 0.5)
                for k in range(r.rng.randint(2, 7)):
                    r.box(x, x + 0.15, y, y + 0.22, z + k * 0.024, z + k * 0.024 + 0.022, m)
                y += 0.27
            x += 0.2
    r.table(0, 2.2, 1.2, 0.8, 0.76, oak)
    piles(-0.52, 0.45, 1.85, 2.5, 0.76)
    r.box(-1.4, 1.4, 0.3, 0.9, 0, 0.6, oak, 0.008)
    piles(-1.33, 1.25, 0.55, 0.85, 0.6)
    for i in range(9):                                          # covers standing towards the street
        x, h = -1.22 + i * 0.3, r.rng.uniform(0.21, 0.29)
        a, b = r.rng.sample(GOODS + CLOTHS, 2)
        r.box(x - 0.09, x + 0.09, 0.38, 0.4, 0.6, 0.6 + h, r.mat(a, 0.5))
        r.box(x - 0.06, x + 0.06, 0.378, 0.38, 0.6 + h * 0.35, 0.6 + h * 0.75, r.mat(b, 0.5))
    r.pendant(-0.7, 2.2, 2.2, r.mat((0.05, 0.12, 0.08), 0.3))
    r.pendant(0.7, 2.2, 2.2, r.mat((0.05, 0.12, 0.08), 0.3))


def salon(r):
    r.shell((0.75, 0.73, 0.70), (0.55, 0.53, 0.50), planks=False, light=11, warm=(1, 0.92, 0.82))
    black, chrome = r.mat((0.03, 0.03, 0.03), 0.35), r.mat(STEEL, 0.15, 1.0)
    for x in (-0.95, 0, 0.95):
        r.box(x - 0.34, x + 0.34, 3.93, 3.98, 0.95, 2.3, r.mat((0.55, 0.58, 0.6), 0.04, 1.0))
        r.box(x - 0.37, x - 0.34, 3.92, 3.98, 0.95, 2.3, r.mat((1, 0.9, 0.75), glow=5))
        r.box(x + 0.34, x + 0.37, 3.92, 3.98, 0.95, 2.3, r.mat((1, 0.9, 0.75), glow=5))
        r.box(x - 0.4, x + 0.4, 3.7, 3.98, 0.82, 0.86, r.wood(WALNUT))
        r.bottles(True)(x - 0.35, x + 0.3, 3.85, 0.86, 0.2)
        r.lathe(x, 2.9, [(0, 0.25), (0.03, 0.25), (0.05, 0.04), (0.42, 0.04)], chrome)
        r.box(x - 0.27, x + 0.27, 2.65, 3.15, 0.42, 0.56, black, 0.04)
        r.box(x - 0.25, x + 0.25, 2.6, 2.7, 0.56, 1.12, black, 0.04)
        for s in (-1, 1):
            r.box(x + s * 0.29 - 0.03, x + s * 0.29 + 0.03, 2.7, 3.1, 0.68, 0.73, black, 0.01)
    r.box(-1.3, -0.15, 0.4, 0.8, 0, 0.1, r.mat(BLACK))
    r.box(-1.35, -0.1, 0.35, 0.85, 0.1, 0.42, r.cloth((0.45, 0.17, 0.06)), 0.04)
    r.plant(1.0, 0.6, 0, 1.5)
    r.table(0.35, 0.6, 0.45, 0.45, 0.45, r.wood(OAK), r.mat(BLACK))
    r.bottles(True)(0.18, 0.5, 0.6, 0.45, 0.2)


def home(r):
    r.shell((0.60, 0.55, 0.48), (0.50, 0.37, 0.24), light=6, warm=(1, 0.82, 0.6))
    r.picture(-0.7, 3.99, 1.9, 0.8, 1.0, frame=OAK)
    r.picture(0.45, 3.99, 2.05, 0.5, 0.65, frame=BLACK)
    r.box(-1.0, 0.8, 3.0, 3.7, 0.12, 0.45, r.cloth((0.28, 0.33, 0.30)), 0.06)
    r.box(-1.0, 0.8, 3.6, 3.85, 0.12, 0.85, r.cloth((0.28, 0.33, 0.30)), 0.06)
    for x, c in ((-0.75, (0.45, 0.17, 0.06)), (-0.35, (0.75, 0.72, 0.66)), (0.5, (0.52, 0.40, 0.25))):
        o = r.box(-0.2, 0.2, -0.06, 0.06, -0.2, 0.2, r.cloth(c), 0.05)
        o.location, o.rotation_euler = (x, 3.5, 0.65), (-0.3, 0.1, 0.1)
    r.side_shelves(1, 1.4, 3.4, 0.3, 2.2, 5, r.wood(OAK), lambda a, b, y, z, h, s: r.bottles(True, CLOTHS)(a, b, y, z, h, s))
    r.box(-1.2, 0.9, 1.6, 3.0, 0, 0.012, r.cloth((0.55, 0.48, 0.38)))
    r.lathe(-0.1, 2.3, [(0.02, 0.05), (0.35, 0.04), (0.36, 0.38), (0.4, 0.38)], r.wood(WALNUT), 36)
    r.table(-0.65, 0.6, 1.1, 0.5, 0.75, r.wood(PINE), r.mat(BLACK))
    for x, h, w, c in ((-1.05, 0.3, 0.09, CLOTHS[7]), (-0.75, 0.18, 0.11, WHITE), (-0.3, 0.38, 0.07, CLOTHS[5])):
        r.lathe(x, 0.6, [(0.75, w * 0.6), (0.75 + h * 0.4, w), (0.75 + h * 0.8, w * 0.45), (0.75 + h, w * 0.55)], r.mat(c, 0.5))
    r.lathe(0.55, 0.6, [(0, 0.16), (0.02, 0.16), (0.03, 0.012), (1.5, 0.012)], r.mat(BRASS, 0.3, 1.0))
    r.lathe(0.55, 0.6, [(1.45, 0.24), (1.75, 0.17)], r.mat((1, 0.82, 0.58), glow=2.2))
    r.lamp(0.55, 0.6, 1.4, 8, (1, 0.75, 0.45), 0.2)
    r.chair(1.1, 0.6, 0.4, r.cloth((0.45, 0.17, 0.06)), r.wood(WALNUT))
    r.pendant(-0.65, 0.6, 2.1, r.mat((0.6, 0.5, 0.35), 0.8), 0.22)


def gallery(r):
    r.shell((0.82, 0.82, 0.80), (0.38, 0.37, 0.35), planks=False, light=11, warm=(1, 0.95, 0.88))
    r.picture(-0.65, 3.99, 1.65, 1.0, 1.3)
    r.picture(0.75, 3.99, 1.65, 0.8, 0.8, frame=WHITE)
    for y in (1.7, 2.9):
        r.picture(0, y, 1.65, 0.8, 1.0, side=-1)
        r.picture(0, y, 1.65, 0.7, 0.9, side=1, frame=OAK)
    r.box(-0.5, 0.5, 2.3, 2.6, 0.38, 0.45, r.wood(OAK), 0.01)
    for x in (-0.4, 0.4):
        r.box(x - 0.03, x + 0.03, 2.32, 2.58, 0, 0.38, r.mat(BLACK))
    for x, h in ((-0.85, 0.95), (0.9, 0.7)):
        r.box(x - 0.17, x + 0.17, 0.45, 0.79, 0, h, r.mat(WHITE, 0.5), 0.004)
    r.lathe(-0.85, 0.62, [(0.95, 0.09), (1.05, 0.05), (1.2, 0.13), (1.32, 0.06), (1.42, 0.09), (1.5, 0.02)], r.mat((0.2, 0.12, 0.06), 0.3, 0.9))
    r.ball(0.9, 0.62, 0.88, 0.18, r.mat((0.05, 0.12, 0.25), 0.15))


ROOMS = [clothes, menswear, shoes, jewels, beauty, phones, bakery, cafe, fastfood, agency, pharmacy, grocery, bookshop, salon, home, gallery]


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("out")
    ap.add_argument("--only", default="")
    ap.add_argument("--size", type=int, default=1024)
    ap.add_argument("--samples", type=int, default=96)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    only = set(filter(None, a.only.split(",")))
    for i, build in enumerate(ROOMS):
        if only and build.__name__ not in only:
            continue
        r = Room(build.__name__, 100 + i)
        build(r)
        r.render(os.path.abspath(a.out), a.size, a.samples)


if __name__ == "__main__":
    main()
