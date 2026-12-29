"""Builds the subway station in Blender, bakes its lighting and exports it for the game.

Usage: blender -b --factory-startup -P tools/station.py -- [draft|final]

Axes: x is left/right, y is distance ahead of the barricade, z is up. One unit is a metre.
Output: public/assets/station/station.glb and station.json, plus raw light maps in
assets-source/station which tools/lightmaps.py turns into game textures.
"""
import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
PROPS = ROOT / "assets-source" / "polyhaven" / "props"
RAW = ROOT / "assets-source" / "station"
OUT = ROOT / "public" / "assets" / "station"
MODE = sys.argv[-1] if sys.argv[-1] in ("draft", "final") else "draft"
SIZE, SAMPLES = (1024, 48) if MODE == "draft" else (2048, 384)

rng = random.Random(7)

# Must match PILLARS in src/config/tuning.ts (checked by tests/station.test.ts).
PILLARS = [(-2.4, 9), (2.4, 9), (-2.4, 18), (2.4, 18)]
# Beams at the ends of the walkway: distance from its middle, and distance ahead of the barricade.
POST = (3.47, -0.85)
# Height of its top above the platform.
POST_TOP = 1.7
LEFT, EDGE, RIGHT, CEILING = -13.1, -4.9, 5.6, 4.4
# Middle of the track next to the platform, which stays free for the train that races through, and of the one behind it,
# where the wreck stands. Must match TRACK in src/config/tuning.ts.
TRACK, WRECK_TRACK = -6.95, -11.05
# Steel columns between the two. None stands in the way from the wreck's open door to the platform.
COLUMN_X, COLUMN_YS = -9.02, (2.25, 6.75, 11.25, 15.75, 20.25, 24.75)
# Lamps on both sides of these columns. Lit only in the baked light.
COLUMN_LAMPS = (6.75, 15.75, 24.75)
WATER = -0.42
BACK, END, TUNNEL_END = -4.0, 27.0, 42.0

FIXTURES = [
    # x, y, state
    (1.5, 2.5, "steady"), (-1.5, 6.75, "steady"), (-1.5, 15.75, "steady"), (1.5, 20.25, "steady"),
    (1.5, 11.25, "flicker"), (-1.5, 24.75, "flicker"),
    (-1.5, 2.5, "dead"), (1.5, 6.75, "dead"), (1.5, 15.75, "dead"), (-1.5, 20.25, "dead"), (1.5, 24.75, "dead"),
]
HANGING = (-1.5, 11.25)
# Lit only in the baked light: a lamp behind the player and tubes on the wall behind the train.
BEHIND_PLAYER = (-0.9, -2.3)
TRACK_WALL_LAMPS = (2.0, 9.5, 17.0, 24.0)
LAMP_Z = 3.8

# name: (metres covered by one texture repeat, colour used for bounced light)
MATERIALS = {
    "floor": (2.0, (0.10, 0.10, 0.09)),
    "water": (2.0, (0.02, 0.025, 0.025)),
    "tiles": (1.27, (0.50, 0.48, 0.42)),
    "plaster": (2.2, (0.36, 0.33, 0.28)),
    "concrete": (2.16, (0.25, 0.24, 0.21)),
    "dark_concrete": (2.16, (0.10, 0.10, 0.09)),
    "yellow": (2.16, (0.40, 0.28, 0.05)),
    "rust": (1.0, (0.22, 0.13, 0.08)),
    "enamel": (2.5, (0.03, 0.07, 0.06)),
    "steel": (2.5, (0.16, 0.16, 0.16)),
    "train": (2.5, (0.10, 0.14, 0.18)),
    "train_dark": (2.5, (0.03, 0.03, 0.03)),
    "seat": (2.5, (0.30, 0.08, 0.04)),
    "wood": (1.8, (0.22, 0.15, 0.10)),
    "rubber": (1.0, (0.02, 0.02, 0.02)),
    "paper": (1.0, (0.45, 0.42, 0.35)),
    "signs": (1.0, (0.25, 0.25, 0.22)),
    "tube_steady": (1.0, (0.0, 0.0, 0.0)),
    "tube_flicker": (1.0, (0.0, 0.0, 0.0)),
    "tube_dead": (1.0, (0.30, 0.30, 0.30)),
    "tube_train": (1.0, (0.0, 0.0, 0.0)),
    "tube_red": (1.0, (0.0, 0.0, 0.0)),
    "glass": (1.0, (0.5, 0.5, 0.5)),
}

# Rectangles inside signs.webp as (left, top, right, bottom), 0 to 1. Must match tools/textures.py.
SIGNS = {
    "name": (0.0, 0.0, 0.5, 0.125),
    "exit": (0.5, 0.0, 0.75, 0.125),
    "platform": (0.75, 0.0, 1.0, 0.125),
    "destination": (0.0, 0.125, 0.5, 0.1875),
    "warning": (0.5, 0.125, 0.75, 0.25),
    "poster1": (0.0, 0.25, 0.1875, 0.75),
    "poster2": (0.1875, 0.25, 0.375, 0.75),
    "poster3": (0.375, 0.25, 0.5625, 0.75),
    "vending1": (0.5625, 0.25, 0.78125, 1.0),
    "vending2": (0.78125, 0.25, 1.0, 1.0),
}


class Builder:
    """Collects faces with material, texture coordinates and smoothing, then makes one mesh."""

    def __init__(self):
        self.verts, self.faces, self.uvs, self.mats, self.smooth = [], [], [], [], []
        self.inside = None  # when set, plain quads are turned to face this point

    def add(self, bm, mat, matrix=Matrix(), smooth=False, uv=None):
        tile = MATERIALS[mat][0]
        shift = (rng.random(), rng.random())
        bm.normal_update()
        base = len(self.verts)
        bm.verts.index_update()
        self.verts += [tuple(matrix @ v.co) for v in bm.verts]
        for f in bm.faces:
            self.faces.append([base + v.index for v in f.verts])
            self.mats.append(mat)
            self.smooth.append(smooth)
            if uv:
                self.uvs += [uv(v.co) for v in f.verts]
                continue
            n = [abs(c) for c in f.normal]
            for v in f.verts:
                x, y, z = v.co
                u, w = (y, z) if n[0] >= max(n[1], n[2]) else (x, z) if n[1] >= n[2] else (x, y)
                self.uvs.append((u / tile + shift[0], w / tile + shift[1]))
        bm.free()

    def quad(self, points, mat, uv=None):
        """Points anticlockwise as seen from the lit side, unless `inside` is set."""
        a, b, c, d = (Vector(p) for p in points)
        if self.inside and not uv and (b - a).cross(d - a).dot(self.inside - (a + b + c + d) / 4) < 0:
            b, d = d, b
        tile = MATERIALS[mat][0]
        base = len(self.verts)
        self.verts += [tuple(p) for p in (a, b, c, d)]
        self.faces.append([base, base + 1, base + 2, base + 3])
        self.mats.append(mat)
        self.smooth.append(False)
        if uv:
            l, t, r, bottom = uv
            self.uvs += [(l, 1 - bottom), (r, 1 - bottom), (r, 1 - t), (l, 1 - t)]
            return
        n = [abs(v) for v in (b - a).cross(d - a)]
        for p in (a, b, c, d):
            u, w = (p.y, p.z) if n[0] >= max(n[1], n[2]) else (p.x, p.z) if n[1] >= n[2] else (p.x, p.y)
            self.uvs.append((u / tile, w / tile))

    def box(self, centre, size, mat, rot=(0, 0, 0), bevel=0.0, parent=Matrix()):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((*size, 1)))
        if bevel:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect="EDGES")
        self.add(bm, mat, parent @ Matrix.LocRotScale(Vector(centre), Euler(rot), None))

    def span(self, low, high, mat, bevel=0.0, parent=Matrix()):
        """Box given by two opposite corners."""
        self.box([(a + b) / 2 for a, b in zip(low, high)], [abs(b - a) for a, b in zip(low, high)], mat, bevel=bevel, parent=parent)

    def tube(self, start, end, radius, mat, segments=12, parent=Matrix()):
        start, end = Vector(start), Vector(end)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=(end - start).length)
        turn = (end - start).to_track_quat("Z", "Y")
        self.add(bm, mat, parent @ Matrix.LocRotScale((start + end) / 2, turn, None), smooth=True)

    def cable(self, points, radius, mat="rubber", steps=5):
        """Smooth cable through the given points."""
        pts = [Vector(p) for p in points]
        path = []
        for i in range(len(pts) - 1):
            p0, p1, p2, p3 = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, len(pts) - 1)]
            for s in range(steps):
                t = s / steps
                path.append(0.5 * ((2 * p1) + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
        path.append(pts[-1])
        for a, b in zip(path, path[1:]):
            if (b - a).length > 1e-4:
                self.tube(a, b, radius, mat, segments=6)

    def rock(self, centre, size, mat):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1 if size < 0.25 else 2, radius=size / 2)
        for v in bm.verts:
            v.co *= rng.uniform(0.65, 1.15)
            v.co.z *= 0.7
        turn = Euler([rng.uniform(0, 6.3) for _ in range(3)])
        self.add(bm, mat, Matrix.LocRotScale(Vector(centre), turn, None))

    def build(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        used = sorted(set(self.mats))
        for m in used:
            mesh.materials.append(material(m))
        slot = {m: i for i, m in enumerate(used)}
        mesh.polygons.foreach_set("material_index", [slot[m] for m in self.mats])
        mesh.polygons.foreach_set("use_smooth", self.smooth)
        mesh.uv_layers.new(name="UVMap").data.foreach_set("uv", [c for uv in self.uvs for c in uv])
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def material(name, colour=None):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    diffuse = nodes.new("ShaderNodeBsdfDiffuse")
    diffuse.inputs["Color"].default_value = (*(colour or MATERIALS[name][1]), 1)
    links.new(diffuse.outputs[0], out.inputs["Surface"])
    m.use_backface_culling = False
    return m


# ---------------------------------------------------------------- the hall


def build_hall(b):
    b.inside = Vector((0, 13, 2))
    b.quad([(EDGE, 0, 0), (RIGHT, 0, 0), (RIGHT, TUNNEL_END, 0), (EDGE, TUNNEL_END, 0)], "floor")
    # Raised walkway the player stands on.
    b.inside = Vector((0, 1, 2.5))
    b.quad([(EDGE, BACK, 0.3), (RIGHT, BACK, 0.3), (RIGHT, -0.3, 0.3), (EDGE, -0.3, 0.3)], "concrete")
    b.quad([(EDGE, 0, 0), (EDGE, -0.3, 0.3), (RIGHT, -0.3, 0.3), (RIGHT, 0, 0)][::-1], "concrete")
    b.inside = Vector((-7, 13, 1))
    b.quad([(EDGE, BACK, -1.3), (EDGE, BACK, 0.3), (EDGE, -0.3, 0.3), (EDGE, 0, -1.3)][::-1], "dark_concrete")
    # Platform edge: tactile strip and the drop to the track.
    b.span((EDGE - 0.06, 0, -0.12), (EDGE + 0.12, END, 0.015), "concrete", bevel=0.01)
    b.span((EDGE + 0.14, 0, -0.02), (EDGE + 0.5, END, 0.012), "yellow")
    b.quad([(EDGE, END, -1.3), (EDGE, 0, -1.3), (EDGE, 0, -0.1), (EDGE, END, -0.1)][::-1], "dark_concrete")
    # Flooded track bed.
    b.quad([(LEFT, BACK, WATER), (EDGE, BACK, WATER), (EDGE, TUNNEL_END, WATER), (LEFT, TUNNEL_END, WATER)], "water")

    # Ceiling and its beams.
    b.inside = Vector((0, 13, 2))
    b.quad([(LEFT, END, CEILING), (RIGHT, END, CEILING), (RIGHT, BACK, CEILING), (LEFT, BACK, CEILING)], "plaster")
    for y in (0, 4.5, 9, 13.5, 18, 22.5, 26.7):
        b.span((LEFT, y - 0.2, 4.02), (RIGHT, y + 0.2, CEILING + 0.02), "concrete", bevel=0.02)
    for x in (-2.4, 2.4):
        b.span((x - 0.16, BACK, 4.12), (x + 0.16, END, CEILING + 0.02), "concrete", bevel=0.02)

    # Left wall across the track.
    b.quad([(LEFT, BACK, -0.6), (LEFT, END, -0.6), (LEFT, END, 2.9), (LEFT, BACK, 2.9)], "tiles")
    b.quad([(LEFT, BACK, 2.9), (LEFT, END, 2.9), (LEFT, END, CEILING), (LEFT, BACK, CEILING)], "plaster")
    b.span((LEFT, BACK, 2.82), (LEFT + 0.05, END, 3.0), "enamel", bevel=0.01)

    # Right wall, open where the stairs were.
    for y0, y1 in ((BACK, 12.0), (15.5, END)):
        b.quad([(RIGHT, y1, 0), (RIGHT, y0, 0), (RIGHT, y0, 2.9), (RIGHT, y1, 2.9)], "tiles")
        b.span((RIGHT - 0.05, y0, 2.82), (RIGHT, y1, 3.0), "enamel", bevel=0.01)
        b.span((RIGHT - 0.03, y0, 0), (RIGHT, y1, 0.16), "dark_concrete", bevel=0.01)
    b.quad([(RIGHT, END, 2.9), (RIGHT, BACK, 2.9), (RIGHT, BACK, CEILING), (RIGHT, END, CEILING)], "plaster")

    # Wall behind the player, open where the track comes in.
    bore_l, bore_r, bore_h = -8.72, EDGE - 0.35, 3.7
    for x0, x1, z0 in ((bore_r, RIGHT, -0.6), (LEFT, bore_l, -0.6), (bore_l, bore_r, bore_h)):
        b.quad([(x1, BACK, z0), (x0, BACK, z0), (x0, BACK, CEILING), (x1, BACK, CEILING)], "tiles")

    # End wall with the zombie tunnel on the platform and the train tunnel on the track.
    gate_l, gate_r, gate_h = -4.55, 4.85, 3.3
    b.quad([(gate_r, END, 0), (RIGHT, END, 0), (RIGHT, END, gate_h), (gate_r, END, gate_h)], "tiles")
    b.quad([(EDGE - 0.35, END, -0.6), (gate_l, END, -0.6), (gate_l, END, gate_h), (EDGE - 0.35, END, gate_h)], "tiles")
    b.quad([(EDGE - 0.35, END, gate_h), (RIGHT, END, gate_h), (RIGHT, END, CEILING), (EDGE - 0.35, END, CEILING)], "plaster")
    # Each track has a tunnel of its own.
    far_r = bore_l - 0.62
    b.quad([(LEFT, END, bore_h), (bore_r, END, bore_h), (bore_r, END, CEILING), (LEFT, END, CEILING)], "plaster")
    b.quad([(far_r, END, -0.6), (bore_l, END, -0.6), (bore_l, END, bore_h), (far_r, END, bore_h)], "tiles")
    for x0, x1 in ((LEFT, far_r), (bore_l, bore_r)):
        b.span((x0, END - 0.1, bore_h - 0.02), (x1, END + 0.04, bore_h + 0.24), "concrete", bevel=0.02)
    b.span((gate_l, END - 0.08, gate_h - 0.02), (gate_r, END + 0.02, gate_h + 0.2), "rust", bevel=0.015)
    for x in (gate_l, gate_r):
        b.span((x - 0.1, END - 0.08, 0), (x + 0.1, END + 0.02, gate_h), "rust", bevel=0.015)
    b.inside = Vector((0, 34, 1.5))
    b.quad([(gate_l, END, 0), (gate_l, TUNNEL_END, 0), (gate_l, TUNNEL_END, gate_h), (gate_l, END, gate_h)], "dark_concrete")
    b.quad([(gate_r, TUNNEL_END, 0), (gate_r, END, 0), (gate_r, END, gate_h), (gate_r, TUNNEL_END, gate_h)], "dark_concrete")
    b.quad([(gate_l, TUNNEL_END, gate_h), (gate_r, TUNNEL_END, gate_h), (gate_r, END, gate_h), (gate_l, END, gate_h)], "dark_concrete")
    b.quad([(gate_l, TUNNEL_END, 0), (gate_r, TUNNEL_END, 0), (gate_r, TUNNEL_END, gate_h), (gate_l, TUNNEL_END, gate_h)], "dark_concrete")
    for y in range(29, 42, 3):
        for x in (gate_l + 0.08, gate_r - 0.08):
            b.span((x - 0.08, y - 0.15, 0), (x + 0.08, y + 0.15, gate_h), "concrete", bevel=0.02)
        b.span((gate_l, y - 0.15, gate_h - 0.18), (gate_r, y + 0.15, gate_h), "concrete", bevel=0.02)
    for x0, x1 in ((LEFT, far_r), (bore_l, bore_r)):
        b.inside = Vector(((x0 + x1) / 2, 34, 1.5))
        b.quad([(x0, END, -0.6), (x0, TUNNEL_END, -0.6), (x0, TUNNEL_END, bore_h), (x0, END, bore_h)], "dark_concrete")
        b.quad([(x1, TUNNEL_END, -0.6), (x1, END, -0.6), (x1, END, bore_h), (x1, TUNNEL_END, bore_h)], "dark_concrete")
        b.quad([(x0, TUNNEL_END, bore_h), (x1, TUNNEL_END, bore_h), (x1, END, bore_h), (x0, END, bore_h)], "dark_concrete")
    # The far one has caved in. The other one leads on into the dark.
    b.quad([(LEFT, TUNNEL_END, -0.6), (far_r, TUNNEL_END, -0.6), (far_r, TUNNEL_END, bore_h), (LEFT, TUNNEL_END, bore_h)], "dark_concrete")
    for y in range(29, 42, 3):
        for x in (bore_l + 0.05, bore_r - 0.05):
            b.span((x - 0.05, y - 0.15, -0.6), (x + 0.05, y + 0.15, bore_h), "concrete", bevel=0.015)
        b.span((bore_l, y - 0.15, bore_h - 0.1), (bore_r, y + 0.15, bore_h), "concrete", bevel=0.015)

    # Pillars.
    for x, y in PILLARS:
        b.box((x, y, 1.45), (0.68, 0.68, 2.4), "tiles", bevel=0.03)
        b.box((x, y, 3.4), (0.62, 0.62, 1.5), "concrete", bevel=0.03)
        b.box((x, y, 0.13), (0.76, 0.76, 0.26), "dark_concrete", bevel=0.02)
        b.box((x, y, 2.68), (0.72, 0.72, 0.1), "enamel", bevel=0.015)
        b.box((x, y, 4.0), (0.9, 0.9, 0.2), "concrete", bevel=0.03)


def build_columns(b):
    """Riveted steel columns between the two tracks, with the girder they carry."""
    x, foot, top = COLUMN_X, -0.08, 3.72
    for z in (3.74, 3.98):
        b.span((x - 0.13, BACK, z - 0.012), (x + 0.13, END, z + 0.012), "rust", bevel=0.003)
    b.span((x - 0.012, BACK, 3.74), (x + 0.012, END, 3.98), "rust")
    for y in COLUMN_YS:
        b.box((x, y, (foot - 0.7) / 2), (0.52, 0.62, abs(foot) + 0.54), "dark_concrete", bevel=0.03)
        b.box((x, y, foot + 0.012), (0.4, 0.46, 0.024), "rust", bevel=0.004)
        middle, tall = (foot + top) / 2, top - foot
        for side in (-1, 1):
            b.box((x, y + side * 0.13, middle), (0.24, 0.018, tall), "enamel", bevel=0.004)
            b.box((x, y + side * 0.146, 1.05), (0.245, 0.014, 0.34), "yellow", bevel=0.003)
            # Brackets that spread out under the girder.
            for z, reach in ((3.62, 0.3), (3.5, 0.22), (3.36, 0.12)):
                b.box((x, y + side * (0.139 + reach / 2), z), (0.016, reach, 0.14), "rust")
            for z in np.arange(0.12, 3.3, 0.32):
                for dx in (-0.08, 0.08):
                    b.tube((x + dx, y + side * 0.138, z), (x + dx, y + side * 0.151, z), 0.014, "enamel", segments=6)
        b.box((x, y, middle), (0.014, 0.25, tall), "enamel")
        for side in (-1, 1):
            b.box((x + side * 0.15, y, 3.2), (0.06, 0.5, 0.12), "steel", bevel=0.008)
            b.tube((x + side * 0.2, y - 0.2, 3.17), (x + side * 0.2, y + 0.2, 3.17), 0.022, "tube_steady" if y in COLUMN_LAMPS else "tube_dead", segments=8)


def build_tracks(b):
    """Rails and sleepers, just above the water. They borrow its light."""
    before = rng.getstate()  # so that everything built after this keeps its places
    for middle in (TRACK, WRECK_TRACK):
        y = BACK + 0.3
        while y < TUNNEL_END:
            low = rng.random() < 0.22
            b.box((middle + rng.uniform(-0.03, 0.03), y, WATER - (0.085 if low else 0.052)), (2.5, 0.25, 0.15), "wood", rot=(0, rng.uniform(-0.008, 0.008), rng.uniform(-0.012, 0.012)), bevel=0.012)
            for side in (-1, 1):
                b.box((middle + side * 0.7525, y, WATER + 0.028), (0.3, 0.16, 0.014), "rust", bevel=0.003)
            y += 0.68
        for side in (-1, 1):
            x = middle + side * 0.7525
            b.box((x, (BACK + TUNNEL_END) / 2, WATER + 0.05), (0.022, TUNNEL_END - BACK, 0.09), "rust")
            b.box((x, (BACK + TUNNEL_END) / 2, WATER + 0.105), (0.07, TUNNEL_END - BACK, 0.036), "steel", bevel=0.008)
    rng.setstate(before)


def build_stairs(b):
    y0, y1, top = 12.0, 15.5, 3.0
    far = 10.2
    b.inside = Vector((7, 13.75, 1.6))
    b.quad([(far, y0, 0), (RIGHT, y0, 0), (RIGHT, y0, top), (far, y0, 5.6)][::-1], "tiles")
    b.quad([(RIGHT, y1, 0), (far, y1, 0), (far, y1, 5.6), (RIGHT, y1, top)][::-1], "tiles")
    b.quad([(RIGHT, y0, top), (far, y0, 5.6), (far, y1, 5.6), (RIGHT, y1, top)][::-1], "concrete")
    b.quad([(far, y1, 0), (far, y0, 0), (far, y0, 5.6), (far, y1, 5.6)], "dark_concrete")
    for i in range(13):
        b.span((RIGHT + 0.1 + i * 0.32, y0, 0), (far, y1, 0.17 * (i + 1)), "concrete", bevel=0.012)
        b.span((RIGHT + 0.1 + i * 0.32, y0, 0.17 * (i + 1) - 0.03), (RIGHT + 0.14 + i * 0.32, y1, 0.17 * (i + 1) + 0.004), "yellow")
    for z0, z1, y in ((0, top, y0 - 0.06), (0, top, y1 + 0.06)):
        b.span((RIGHT - 0.06, y - 0.07, z0), (RIGHT + 0.1, y + 0.07, z1), "enamel", bevel=0.01)
    b.span((RIGHT - 0.06, y0 - 0.12, top), (RIGHT + 0.1, y1 + 0.12, top + 0.14), "enamel", bevel=0.01)
    for y in (y0 + 0.12, y1 - 0.12):
        b.tube((RIGHT + 0.2, y, 1.0), (far - 0.6, y, 3.1), 0.025, "steel")
    # The collapse: broken slabs with bent steel, and rubble spilling out.
    for centre, size, rot in (
        ((7.2, 13.2, 1.5), (2.4, 1.5, 0.22), (0.25, 0.75, 0.2)),
        ((8.1, 14.5, 2.4), (2.2, 1.3, 0.24), (-0.4, 0.55, -0.35)),
        ((6.7, 14.6, 0.75), (1.4, 1.1, 0.2), (0.5, 0.2, 0.9)),
        ((8.6, 13.0, 3.1), (1.9, 1.6, 0.25), (0.1, 1.0, 0.5)),
    ):
        b.box(centre, size, "concrete", rot=rot, bevel=0.02)
        turn = Euler(rot).to_matrix()
        for k in range(4):
            start = Vector(centre) + turn @ Vector((-size[0] / 2, (k - 1.5) * size[1] / 4.5, 0))
            tip = start + turn @ Vector((-rng.uniform(0.15, 0.45), rng.uniform(-0.1, 0.1), rng.uniform(-0.05, 0.12)))
            b.tube(start, tip, 0.008, "rust", segments=5)
    for _ in range(95):
        depth = rng.random() ** 0.8
        x = 5.0 + depth * 4.6
        y = rng.uniform(y0 + 0.1, y1 - 0.1) if x > RIGHT else rng.uniform(y0 - 0.3, y1 + 0.3)
        ground = max(0, (x - RIGHT) * 0.53)
        size = rng.uniform(0.1, 0.28) if x < 5.7 else rng.uniform(0.15, 0.75)
        b.rock((x, y, ground + size * 0.22 + depth * rng.uniform(0, 0.9)), size, rng.choice(["concrete", "concrete", "plaster", "dark_concrete"]))


def build_services(b):
    """Lights, pipes, cables and signs."""
    for x, y, state in FIXTURES:
        b.box((x, y, LAMP_Z + 0.05), (0.2, 1.36, 0.06), "steel", bevel=0.01)
        b.box((x, y, LAMP_Z + 0.1), (0.08, 1.2, 0.05), "steel")
        for dy in (-0.45, 0.45):
            b.tube((x, y + dy, LAMP_Z + 0.1), (x, y + dy, CEILING), 0.008, "steel", segments=5)
        for dx in (-0.055, 0.055):
            b.tube((x + dx, y - 0.6, LAMP_Z), (x + dx, y + 0.6, LAMP_Z), 0.016, f"tube_{state}", segments=8)
    # One fixture has torn loose and hangs by its cable.
    x, y = HANGING
    hang = Matrix.LocRotScale(Vector((x, y - 0.2, 3.3)), Euler((0.95, 0.1, 0.25)), None)
    b.box((0, 0, 0.05), (0.2, 1.36, 0.06), "steel", bevel=0.01, parent=hang)
    b.tube((-0.055, -0.6, 0), (-0.055, 0.6, 0), 0.016, "tube_dead", segments=8, parent=hang)
    b.cable([(x, y + 0.45, CEILING), (x + 0.05, y + 0.42, 4.15), (x + 0.02, y + 0.3, 3.95), tuple(hang @ Vector((0, 0.55, 0.08)))], 0.009)
    b.cable([(x, y - 0.5, CEILING), (x - 0.08, y - 0.52, 4.0), (x + 0.03, y - 0.45, 3.7), (x - 0.05, y - 0.6, 3.45)], 0.007)

    # Pipes along the right wall and left wall.
    for px, pz, r, mat in ((5.38, 4.0, 0.09, "rust"), (5.42, 3.72, 0.055, "steel"), (5.44, 3.55, 0.03, "rust"), (LEFT + 0.2, 3.9, 0.1, "rust")):
        b.tube((px, BACK, pz), (px, END, pz), r, mat, segments=16)
        for y in np.arange(BACK + 1.3, END, 3.1):
            b.tube((px, y - 0.05, pz), (px, y + 0.05, pz), r * 1.35, mat, segments=16)
            b.span((px - 0.015, y + 0.4, pz), (px + 0.015, y + 0.44, CEILING), "steel")
    # The broken pipe that steams.
    b.tube((5.45, 9.6, 3.72), (5.45, 9.6, 2.35), 0.045, "rust", segments=14)
    b.tube((5.45, 9.6, 2.42), (5.45, 9.6, 2.5), 0.062, "rust", segments=14)
    b.tube((5.45, 9.6, 1.55), (5.45, 9.6, 0), 0.045, "rust", segments=14)
    # Cable tray and drooping cables.
    for px in (4.55, 4.85):
        b.span((px - 0.01, BACK, 4.08), (px + 0.01, END, 4.15), "steel")
    for i in range(5):
        y = 0.0
        points = []
        while y < END:
            points.append((4.6 + i * 0.05 + rng.uniform(-0.02, 0.02), y, 4.1 - (rng.uniform(0, 0.16) if rng.random() < 0.3 else 0)))
            y += 1.6
        b.cable(points, 0.012, steps=2)
    for x, y, length, sway in ((3.4, 7.4, 1.3, 0.3), (-3.6, 5.6, 1.0, -0.2), (0.6, 13.6, 0.9, 0.15), (3.7, 17.0, 1.5, -0.35), (-3.4, 14.2, 1.2, 0.3), (-0.4, 22.6, 1.1, 0.2)):
        b.cable([(x, y, CEILING), (x + sway * 0.2, y, CEILING - length * 0.4), (x + sway * 0.7, y + 0.05, CEILING - length * 0.8), (x + sway, y + 0.1, CEILING - length)], 0.011)
        b.cable([(x + 0.9, y + 0.4, CEILING), (x + 0.5, y + 0.25, CEILING - 0.45), (x + 0.05, y, CEILING)], 0.011)

    for y in TRACK_WALL_LAMPS:
        b.box((LEFT + 0.05, y, 3.3), (0.08, 1.3, 0.16), "steel", bevel=0.01)
        b.tube((LEFT + 0.12, y - 0.58, 3.3), (LEFT + 0.12, y + 0.58, 3.3), 0.018, "tube_steady", segments=8)

    # Red emergency lamp just inside the tunnel.
    b.box((0, 30.9, 3.2), (0.5, 0.22, 0.16), "steel", bevel=0.02)
    b.tube((-0.19, 30.9, 3.09), (0.19, 30.9, 3.09), 0.05, "tube_red", segments=12)

    # Signs.
    def hanging_sign(y, name, width, height, x):
        b.box((x, y, 3.32), (width + 0.06, 0.1, height + 0.06), "enamel", bevel=0.01)
        for dx in (-width * 0.4, width * 0.4):
            b.tube((x + dx, y, 3.3), (x + dx, y, CEILING), 0.012, "steel", segments=6)
        w, h = width / 2, height / 2
        b.quad([(x - w, y - 0.055, 3.32 - h), (x + w, y - 0.055, 3.32 - h), (x + w, y - 0.055, 3.32 + h), (x - w, y - 0.055, 3.32 + h)], "signs", SIGNS[name])

    hanging_sign(8.1, "exit", 1.5, 0.375, 3.6)
    hanging_sign(13.9, "platform", 1.5, 0.375, -0.1)

    def wall_sign(y, z, width, height, name, frame="enamel"):
        x = RIGHT - 0.045
        b.box((RIGHT - 0.02, y, z), (0.04, width + 0.08, height + 0.08), frame, bevel=0.006)
        w, h = width / 2, height / 2
        b.quad([(x, y + w, z - h), (x, y - w, z - h), (x, y - w, z + h), (x, y + w, z + h)], "signs", SIGNS[name])

    wall_sign(3.2, 2.25, 2.6, 0.325, "name")
    wall_sign(10.4, 2.25, 2.0, 0.25, "name")
    wall_sign(18.2, 2.25, 2.6, 0.325, "name")
    wall_sign(24.0, 2.25, 2.6, 0.325, "name")
    wall_sign(3.4, 1.35, 0.75, 1.0, "poster1", "steel")
    wall_sign(8.55, 1.35, 0.75, 1.0, "poster2", "steel")
    wall_sign(17.6, 1.35, 0.75, 1.0, "poster3", "steel")
    wall_sign(21.4, 1.35, 0.75, 1.0, "poster1", "steel")
    for y in (3.5, 12.0, 20.5):
        x = LEFT + 0.03
        b.quad([(x, y - 1.5, 2.1), (x, y + 1.5, 2.1), (x, y + 1.5, 2.475), (x, y - 1.5, 2.475)], "signs", SIGNS["name"])
    # Warning plate over the tunnel.
    b.quad([(-0.5, END - 0.03, 3.62), (0.5, END - 0.03, 3.62), (0.5, END - 0.03, 4.0), (-0.5, END - 0.03, 4.0)], "signs", SIGNS["warning"])


# ---------------------------------------------------------------- things in the hall


def build_train(b, glass):
    """The derailed carriage. Built along its own y axis, then tilted into place."""
    place = Matrix.LocRotScale(Vector((WRECK_TRACK - 0.03, 5.2, 0.02)), Euler((0, math.radians(4), math.radians(-1.6))), None)
    half, length, t = 1.35, 16.0, 0.06

    def part(low, high, mat, bevel=0.0):
        b.span(low, high, mat, bevel=bevel, parent=place)

    doors = [(2.2, 3.5), (7.35, 8.65), (12.5, 13.8)]
    windows = [(0.5, 1.9), (3.8, 5.3), (5.5, 7.05), (8.95, 10.4), (10.6, 12.2), (14.1, 15.5)]
    openings = sorted(doors + windows)
    solids, cursor = [], 0.0
    for a, z in openings:
        solids.append((cursor, a))
        cursor = z
    solids.append((cursor, length))

    for side in (-1, 1):
        x0, x1 = (half - t, half) if side > 0 else (-half, -half + t)
        for a, z in solids:
            part((x0, a, 0), (x1, z, 2.5), "train", 0.008)
        for a, z in windows:
            part((x0, a, 0), (x1, z, 0.95), "train")
            part((x0, a, 1.95), (x1, z, 2.5), "train")
            edge = x1 if side > 0 else x0
            for low, high in (((a, 0.93), (z, 0.98)), ((a, 1.92), (z, 1.97)), ((a, 0.93), (a + 0.04, 1.97)), ((z - 0.04, 0.93), (z, 1.97))):
                part((edge - 0.045, low[0], low[1]), (edge + 0.02, high[0], high[1]), "rubber")
            shatter(glass, place, edge - side * 0.03, a + 0.03, z - 0.03, 0.97, 1.93, intact=rng.random() < 0.25)
        for i, (a, z) in enumerate(doors):
            part((x0, a, 2.1), (x1, z, 2.5), "train")
            gap = {0: 0.12, 1: 0.62, 2: 0.0}[i] if side > 0 else 0.0
            middle = (a + z) / 2
            for low, high in ((a - gap, middle - gap), (middle + gap, z + gap)):
                inner = x0 - 0.05 if side > 0 else x1
                outer = inner + 0.05
                part((inner, low, 0.03), (outer, high, 1.0), "steel", 0.006)
                part((inner, low, 1.85), (outer, high, 2.1), "steel", 0.006)
                part((inner, low, 1.0), (outer, low + 0.12, 1.85), "steel", 0.006)
                part((inner, high - 0.12, 1.0), (outer, high, 1.85), "steel", 0.006)
                shatter(glass, place, (inner + outer) / 2, low + 0.12, high - 0.12, 1.0, 1.85, intact=rng.random() < 0.5)
        # Painted stripe and rusted sill.
        for a, z in solids + windows:
            low, high = (half, half + 0.006) if side > 0 else (-half - 0.006, -half)
            part((low, a, 0.6), (high, z, 0.78), "seat")
            part((low - 0.002, a, 0.0), (high + 0.002, z, 0.14), "rust")

    # Ends, with the driver's cab facing the player.
    for y0, y1 in ((0, t), (length - t, length)):
        part((-half, y0, 0), (half, y1, 1.05), "train", 0.008)
        part((-half, y0, 2.0), (half, y1, 2.5), "train", 0.008)
        for low, high in ((-half, -half + 0.12), (-0.42, -0.3), (0.3, 0.42), (half - 0.12, half)):
            part((low, y0, 1.05), (high, y1, 2.0), "train", 0.008)
        for low, high in ((-half + 0.12, -0.42), (-0.3, 0.3), (0.42, half - 0.12)):
            shatter(glass, place, None, low, high, 1.05, 2.0, intact=False, y=(y0 + y1) / 2)
    part((-0.75, -0.02, 2.1), (0.75, 0.02, 2.36), "train_dark", 0.005)
    points = [place @ Vector(p) for p in ((-0.7, -0.025, 2.13), (0.7, -0.025, 2.13), (0.7, -0.025, 2.33), (-0.7, -0.025, 2.33))]
    b.quad([tuple(p) for p in points], "signs", SIGNS["destination"])
    for x in (-0.95, 0.95):
        b.tube((x, 0.02, 0.55), (x, -0.04, 0.55), 0.12, "steel", segments=20, parent=place)
        b.tube((x, -0.03, 0.55), (x, -0.05, 0.55), 0.095, "tube_dead", segments=20, parent=place)
    part((-1.2, -0.1, 0.05), (1.2, 0.02, 0.2), "rust", 0.01)
    part((-0.16, -0.45, -0.25), (0.16, 0.1, 0.0), "rust", 0.02)

    # Curved roof.
    profile = [(half + 0.02, 2.44), (half - 0.02, 2.62), (half - 0.2, 2.8), (half - 0.6, 2.93), (0, 2.98)]
    profile += [(-x, z) for x, z in reversed(profile[:-1])]
    bm = bmesh.new()
    rings = [[bm.verts.new((x, y, z)) for x, z in profile] for y in (-0.03, length + 0.03)]
    for i in range(len(profile) - 1):
        bm.faces.new((rings[0][i], rings[1][i], rings[1][i + 1], rings[0][i + 1]))
    for ring in rings:
        bm.faces.new(ring)
    b.add(bm, "train", place)
    for y in (3, 8, 13):
        part((-0.5, y - 0.8, 2.95), (0.5, y + 0.8, 3.12), "rust", 0.03)

    # Interior.
    part((-half + t, t, -0.02), (half - t, length - t, 0.03), "train_dark")
    part((-half + t, t, 2.42), (half - t, length - t, 2.46), "steel")
    for a, z in windows:
        for side in (-1, 1):
            low, high = (0.82, half - t) if side > 0 else (-half + t, -0.82)
            part((low, a, 0.38), (high, z, 0.46), "seat", 0.015)
            back = (half - t - 0.07, half - t) if side > 0 else (-half + t, -half + t + 0.07)
            part((back[0], a, 0.46), (back[1], z, 0.9), "seat", 0.015)
    for y in (2.2, 3.5, 5.4, 7.35, 8.65, 10.5, 12.5, 13.8):
        for x in (-0.7, 0.7):
            b.tube((x, y, 0.03), (x, y, 2.42), 0.017, "steel", segments=10, parent=place)
    for y0, y1 in ((1.0, 4.6), (6.0, 10.0), (11.4, 15.0)):
        part((-0.09, y0, 2.38), (0.09, y1, 2.42), "tube_train")

    # Running gear, half under water.
    part((-1.1, 0.4, -0.5), (1.1, length - 0.4, -0.05), "train_dark")
    for y in (2.6, 13.4):
        part((-1.25, y - 1.2, -0.75), (1.25, y + 1.2, -0.35), "rust", 0.03)
        for dy in (-0.8, 0.8):
            for x in (-1.0, 1.0):
                b.tube((x - 0.07, y + dy, -0.6), (x + 0.07, y + dy, -0.6), 0.42, "rust", segments=24, parent=place)
    return place


def shatter(glass, place, x, a0, a1, z0, z1, intact, y=None):
    """Window glass: whole, or jagged pieces left around the frame."""

    def point(a, z):
        return tuple(place @ (Vector((x, a, z)) if y is None else Vector((a, y, z))))

    if intact:
        glass.quad([point(a0, z0), point(a1, z0), point(a1, z1), point(a0, z1)], "glass")
        return
    corners = [(a0, z0), (a1, z0), (a1, z1), (a0, z1)]
    for (a, z), (c, d) in zip(corners, corners[1:] + corners[:1]):
        cuts = sorted([0.0, 1.0] + [rng.random() for _ in range(5)])
        for s, e in zip(cuts, cuts[1:]):
            if rng.random() < 0.3:
                continue
            tip = rng.uniform(s, e)
            reach = rng.uniform(0.06, 0.38)
            at = lambda f: (a + (c - a) * f, z + (d - z) * f)
            (px, pz), (qx, qz), (mx, mz) = at(s), at(e), at(tip)
            centre = ((a0 + a1) / 2, (z0 + z1) / 2)
            tx, tz = mx + (centre[0] - mx) * reach, mz + (centre[1] - mz) * reach
            glass.quad([point(px, pz), point(qx, qz), point(tx, tz), point((px + tx) / 2, (pz + tz) / 2)], "glass")


def build_barricade(b):
    """What stands between the player and the zombies. Always on screen, so it gets the most detail."""

    def sheet(x, width, height, tilt, turn, lift=0.0, mat="rust"):
        bm = bmesh.new()
        waves = int(width / 0.076)
        steps = waves * 6
        rows = []
        for z in (0, height):
            rows.append([bm.verts.new((-width / 2 + width * i / steps, 0.011 * math.sin(i / 6 * 2 * math.pi), z)) for i in range(steps + 1)])
        for i in range(steps):
            bm.faces.new((rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]))
        b.add(bm, mat, Matrix.LocRotScale(Vector((x, 0.12, lift)), Euler((tilt, 0, turn)), None), smooth=True)

    sheet(-3.5, 1.5, 1.08, 0.1, 0.05)
    sheet(-0.55, 1.35, 1.12, 0.13, -0.06)
    sheet(2.05, 1.25, 1.0, 0.09, 0.08, 0.06)
    sheet(4.1, 1.2, 1.1, 0.12, -0.05)

    # Two ticket gates dragged into the line.
    for x, turn in ((-2.05, 0.08), (0.75, -0.1)):
        m = Matrix.LocRotScale(Vector((x, -0.05, 0)), Euler((0, 0, turn)), None)
        b.box((0, 0, 0.5), (0.24, 0.85, 1.0), "steel", bevel=0.02, parent=m)
        b.box((0, 0, 1.02), (0.27, 0.9, 0.05), "train_dark", bevel=0.012, parent=m)
        b.box((0, -0.28, 1.055), (0.15, 0.17, 0.03), "yellow", rot=(0.2, 0, 0), bevel=0.006, parent=m)
        b.box((0.3, 0.05, 0.72), (0.42, 0.03, 0.4), "seat", rot=(0, 0.12, 0), bevel=0.01, parent=m)
        b.tube((0, -0.36, 0.9), (0, -0.44, 0.9), 0.03, "steel", parent=m)
    # Boards nailed across the front, uneven on purpose.
    for x, z, width, roll, y in (
        (-3.1, 0.99, 2.3, 0.035, -0.16), (-3.3, 0.7, 2.0, -0.05, -0.17), (-0.7, 1.03, 2.2, -0.045, -0.16),
        (-0.4, 0.62, 2.1, 0.06, -0.18), (1.75, 0.95, 2.3, 0.05, -0.17), (1.9, 0.6, 1.9, -0.03, -0.18), (3.75, 1.0, 1.9, -0.06, -0.16),
    ):
        depth = rng.uniform(0.13, 0.19)
        b.box((x, y, z), (width, 0.032, depth), "wood", rot=(rng.uniform(-0.08, 0.08), roll, rng.uniform(-0.02, 0.02)), bevel=0.004)
        for end in (-0.44, 0.44):
            nail = Vector((x + width * end, y - 0.016, z - math.sin(roll) * width * end))
            b.tube(nail, nail + Vector((0, -0.006, 0)), 0.007, "steel", segments=6)
    # Upright posts holding it together.
    for x in (-4.35, -2.55, -1.3, 1.25, 2.85, 4.75):
        b.box((x, -0.08, 0.57), (0.09, 0.09, 1.2 + rng.uniform(-0.1, 0.06)), "wood", rot=(0.02, rng.uniform(-0.05, 0.05), 0), bevel=0.006)
    b.tube((-4.7, 0.02, 0.86), (4.9, 0.03, 0.93), 0.024, "rust")
    # Barbed wire along the top.
    path = [(-4.4 + i * 0.09, 0.05 + 0.05 * math.cos(i * 0.9), 1.17 + 0.06 * math.sin(i * 0.9)) for i in range(100)]
    for p, q in zip(path, path[1:]):
        b.tube(p, q, 0.0028, "steel", segments=4)
    for p in path[::3]:
        for _ in range(2):
            d = Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized() * 0.018
            b.tube(Vector(p) - d, Vector(p) + d, 0.0018, "steel", segments=3)


def build_posts(b):
    """The stump of a steel beam at each end of the walkway. The player can go no further and leans on it with one hand.
    It stays below the eyes, so it never hides who comes from that side."""
    before = rng.getstate()  # so that everything built after this keeps its places
    foot, top = 0.3, POST_TOP
    middle, tall = (foot + top) / 2, top - foot
    for side in (-1, 1):
        x, y = side * POST[0], POST[1]
        for flange in (-1, 1):
            b.box((x + flange * 0.1, y, middle), (0.018, 0.2, tall), "rust", bevel=0.003)
        b.box((x, y, middle), (0.19, 0.012, tall), "rust")
        b.box((x, y, 0.312), (0.36, 0.34, 0.024), "steel", bevel=0.004)
        # A plate welded on where it was cut off.
        b.box((x, y, top + 0.008), (0.236, 0.216, 0.016), "steel", bevel=0.005)
        for dx in (-0.145, 0.145):
            for dy in (-0.13, 0.13):
                b.tube((x + dx, y + dy, 0.32), (x + dx, y + dy, 0.35), 0.016, "steel", segments=6)
        # Clamps that hold a cable, and a warning band at the height of a hand.
        b.cable([(x - side * 0.03, y - 0.03, 0.34), (x - side * 0.035, y - 0.04, 0.8), (x - side * 0.03, y - 0.035, 1.2), (x + side * 0.02, y - 0.09, 1.46)], 0.011)
        for z in (0.6, 1.15):
            b.box((x, y - 0.035, z), (0.186, 0.05, 0.03), "steel", bevel=0.004)
        b.box((x - side * 0.1, y, top - 0.16), (0.0215, 0.203, 0.12), "yellow", bevel=0.003)
    rng.setstate(before)


def build_furniture(b):
    # Two dead vending machines, one leaning on the wall.
    for y, lean, sign in ((5.3, 0.0, "vending1"), (6.5, 0.13, "vending2")):
        m = Matrix.LocRotScale(Vector((5.12 - lean * 0.6, y, 0.02)), Euler((0, lean, 0.03 if lean else 0)), None)
        b.box((0, 0, 0.95), (0.8, 0.96, 1.88), "seat" if sign == "vending1" else "train", bevel=0.02, parent=m)
        b.box((-0.4, 0, 0.98), (0.03, 0.9, 1.74), "train_dark", bevel=0.008, parent=m)
        front = [m @ Vector(p) for p in ((-0.42, 0.43, 0.14), (-0.42, -0.43, 0.14), (-0.42, -0.43, 1.82), (-0.42, 0.43, 1.82))]
        b.quad([tuple(p) for p in front], "signs", SIGNS[sign])
    # Broken ceiling panels leaning by the wall.
    b.box((5.2, 20.2, 0.6), (0.05, 1.3, 1.25), "plaster", rot=(0, 0.38, 0.1), bevel=0.01)
    b.box((5.05, 20.6, 0.5), (0.05, 0.9, 1.0), "plaster", rot=(0.1, 0.5, -0.15), bevel=0.01)


def build_debris(b):
    """Small litter. Too small for its own light map space, so it borrows the floor's."""
    for _ in range(420):
        x, y = rng.uniform(EDGE + 0.1, RIGHT - 0.1), rng.uniform(0.6, 30)
        near = min(abs(x - px) + abs(y - py) for px, py in PILLARS)
        if near > 1.2 and abs(x) < 4 and rng.random() < 0.55:
            continue
        size = rng.uniform(0.015, 0.07) if rng.random() < 0.9 else rng.uniform(0.07, 0.12)
        b.rock((x, y, size * 0.2), size, rng.choice(["concrete", "plaster", "tiles", "dark_concrete"]))
    for _ in range(46):
        x, y, a = rng.uniform(EDGE + 0.6, RIGHT - 0.2), rng.uniform(1, 26), rng.uniform(0, 6.3)
        w, h = rng.choice([(0.105, 0.148), (0.07, 0.1), (0.15, 0.2)])
        ends = [Vector((sx * w, sy * h, 0.006 + rng.uniform(0, 0.02))) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        turn = Matrix.Rotation(a, 3, "Z")
        b.quad([tuple(turn @ p + Vector((x, y, 0))) for p in ends], "paper")


def load_prop(name):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(PROPS / name / f"{name}.gltf"))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    empties = [o for o in new if o.type != "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.data.transform(o.matrix_world)
        o.parent = None
        o.matrix_world = Matrix()
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    prop = meshes[0]
    for o in empties:
        bpy.data.objects.remove(o)
    for i, slot in enumerate(prop.material_slots):
        slot.material = material("prop_" + slot.material.name.split(".")[0], PROP_COLOURS.get(name, (0.2, 0.18, 0.15)))
    prop.data.uv_layers[0].name = "UVMap"
    while len(prop.data.uv_layers) > 1:
        prop.data.uv_layers.remove(prop.data.uv_layers[-1])
    low = Vector([min(v.co[i] for v in prop.data.vertices) for i in range(3)])
    high = Vector([max(v.co[i] for v in prop.data.vertices) for i in range(3)])
    prop.data.transform(Matrix.Translation(-Vector(((low.x + high.x) / 2, (low.y + high.y) / 2, low.z))))
    return prop


PROP_COLOURS = {
    "painted_wooden_bench": (0.16, 0.05, 0.04), "barrel_03": (0.06, 0.1, 0.18), "trashbag": (0.02, 0.02, 0.02),
    "metal_trash_can": (0.2, 0.17, 0.14), "utility_box_01": (0.18, 0.23, 0.28), "wooden_crate_01": (0.25, 0.14, 0.07),
}
# name: [(position, rotation in degrees, scale)]
PLACED = {
    "painted_wooden_bench": [((5.2, 10.6, 0), (0, 0, -90), 1.1), ((5.2, 22.2, 0), (0, 0, -90), 1.1), ((3.1, -0.02, 0.02), (0, 0, 184), 1.15), ((-1.6, 0.1, 0.55), (180, 0, 6), 1.0)],
    "barrel_03": [((5.1, 24.6, 0), (0, 0, 40), 1.0), ((4.9, 25.4, 0), (0, 0, 10), 1.0), ((3.75, 0.45, 0), (0, 0, 70), 1.0), ((-4.15, 0.45, 0), (0, 0, 200), 1.0)],
    "trashbag": [((5.0, 7.55, 0), (0, 0, 20), 1.1), ((5.15, 8.0, 0), (0, 0, 130), 0.9), ((2.75, 9.55, 0), (0, 0, 60), 0.75), ((5.1, 16.3, 0), (0, 0, 200), 1.1), ((-2.75, 18.6, 0), (0, 0, 10), 0.8)],
    "metal_trash_can": [((5.1, 2.0, 0), (0, 0, 90), 0.95)],
    "utility_box_01": [((5.3, 17.0, 0), (0, 0, -90), 1.15)],
    "wooden_crate_01": [((5.05, 18.9, 0), (0, 0, -80), 1.3), ((5.1, 18.9, 0.455), (0, 0, -100), 1.1), ((1.35, 0.35, 0), (0, 0, 8), 1.3), ((-2.9, 0.4, 0), (0, 0, -10), 1.3)],
}


def place_props():
    placed = []
    for name, spots in PLACED.items():
        prop = load_prop(name)
        for position, rotation, scale in spots:
            copy = prop.copy()
            copy.data = prop.data.copy()
            copy.data.transform(Matrix.LocRotScale(Vector(position), Euler([math.radians(r) for r in rotation]), Vector((scale,) * 3)))
            bpy.context.scene.collection.objects.link(copy)
            placed.append(copy)
        bpy.data.objects.remove(prop)
    return placed


# ---------------------------------------------------------------- light and export


def only(*objects):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def unwrap(obj):
    """Gives the object a second, non-overlapping set of coordinates for its light map."""
    layer = obj.data.uv_layers.new(name="Light")
    obj.data.uv_layers.active = layer
    only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="AXIS_ALIGNED", scale=True, margin_method="ADD", margin=0.0012, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")


def borrow_light(debris, hall, below="floor"):
    """Points each vertex at the light map spot of the floor or the water beneath it."""
    layer = hall.data.uv_layers["Light"].data
    floor = next(p for p in hall.data.polygons if hall.material_slots[p.material_index].name == below)
    corners = [(hall.data.vertices[hall.data.loops[i].vertex_index].co, Vector(layer[i].uv)) for i in floor.loop_indices]
    origin, u0 = corners[0]
    _, u1 = corners[1]
    _, u3 = corners[3]
    width, depth = corners[1][0].x - origin.x, corners[3][0].y - origin.y
    target = debris.data.uv_layers.new(name="Light").data
    for loop in debris.data.loops:
        co = debris.data.vertices[loop.vertex_index].co
        s, t = (co.x - origin.x) / width, (co.y - origin.y) / depth
        s, t = min(1, max(0, s)), min(1, max(0, t))
        target[loop.index].uv = u0 + (u1 - u0) * s + (u3 - u0) * t


def add_lights(train_place):
    groups = {"steady": [], "flicker": [], "train": [], "red": []}

    def area(group, location, size, power, rotation=(0, 0, 0)):
        data = bpy.data.lights.new(group, "AREA")
        data.shape = "RECTANGLE"
        data.size, data.size_y = size
        data.energy = power
        obj = bpy.data.objects.new(group, data)
        obj.matrix_world = Matrix.LocRotScale(Vector(location), Euler(rotation), None)
        bpy.context.scene.collection.objects.link(obj)
        groups[group].append(obj)

    for x, y, state in FIXTURES:
        if state != "dead":
            area(state, (x, y, LAMP_Z - 0.03), (0.16, 1.2), 100)
            # A little light also escapes upwards onto the ceiling.
            area(state, (x, y, LAMP_Z + 0.16), (0.1, 1.1), 6, (math.pi, 0, 0))
    area("steady", (*BEHIND_PLAYER, LAMP_Z), (0.16, 1.2), 55)
    for y in TRACK_WALL_LAMPS:
        area("steady", (LEFT + 0.16, y, 3.28), (0.1, 1.2), 70, (0, math.radians(-68), 0))
    for y in COLUMN_LAMPS:
        area("steady", (COLUMN_X + 0.24, y, 3.13), (0.07, 0.42), 48, (0, math.radians(-38), 0))
        area("steady", (COLUMN_X - 0.24, y, 3.13), (0.07, 0.42), 40, (0, math.radians(42), 0))
    for y in (2.8, 8.0, 13.2):
        spot = train_place @ Vector((0, y, 2.34))
        area("train", spot, (0.18, 3.6), 70, (0, math.radians(4), 0))
    area("red", (0, 30.9, 3.0), (0.4, 0.12), 60)
    area("red", (0, 30.75, 3.09), (0.4, 0.08), 45, (math.radians(-90), 0, 0))
    area("red", (0, 31.05, 3.09), (0.4, 0.08), 45, (math.radians(90), 0, 0))
    return groups


def bake(targets, groups):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    scene.cycles.device = "GPU"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 5
    scene.cycles.sample_clamp_indirect = 4
    scene.world = bpy.data.worlds.new("Dark")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0, 0, 0, 1)
    settings = scene.render.bake
    settings.use_pass_direct = settings.use_pass_indirect = settings.use_pass_diffuse = True
    settings.use_pass_color = settings.use_pass_glossy = settings.use_pass_transmission = settings.use_pass_emit = False
    settings.margin = max(4, SIZE // 256)

    RAW.mkdir(parents=True, exist_ok=True)
    for obj in targets:
        image = bpy.data.images.new(obj.name + "_light", SIZE, SIZE, float_buffer=True, is_data=True)
        for slot in obj.material_slots:
            tree = slot.material.node_tree
            node = tree.nodes.get("Bake") or tree.nodes.new("ShaderNodeTexImage")
            node.name = "Bake"
            node.image = image
            tree.nodes.active = node
        only(obj)
        for name, lights in groups.items():
            for other, members in groups.items():
                for light in members:
                    light.hide_render = other != name
            image.pixels.foreach_set(np.zeros(SIZE * SIZE * 4, np.float32))
            bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=settings.margin)
            pixels = np.empty(SIZE * SIZE * 4, np.float32)
            image.pixels.foreach_get(pixels)
            np.save(RAW / f"{obj.name}_{name}.npy", pixels.reshape(SIZE, SIZE, 4)[::-1, :, 0])
            print("BAKED", obj.name, name, float(pixels.max()), flush=True)


def export(objects, train_place):
    OUT.mkdir(parents=True, exist_ok=True)
    for obj in objects:
        for slot in obj.material_slots:
            node = slot.material.node_tree.nodes.get("Bake")
            if node:
                slot.material.node_tree.nodes.remove(node)
    parts = []
    for obj in objects:
        name = obj.name
        only(obj)
        if len(obj.material_slots) > 1:
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.separate(type="MATERIAL")
            bpy.ops.object.mode_set(mode="OBJECT")
        for piece in list(bpy.context.selected_objects):
            piece.name = f"{name}__{piece.active_material.name}"
            parts.append(piece)
    only(*parts)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "station.glb"), use_selection=True, export_format="GLB", export_yup=True, export_apply=True,
        export_materials="EXPORT", export_animations=False, export_tangents=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=16, export_draco_normal_quantization=10, export_draco_texcoord_quantization=15,
    )

    def game(p):  # Blender axes to the game's axes
        return [round(p[0], 3), round(p[2], 3), round(-p[1], 3)]

    info = {
        "pillars": [{"x": x, "distance": y} for x, y in PILLARS],
        "tracks": {"free": TRACK, "wreck": WRECK_TRACK},
        "lamps": [{"position": game((x, y, LAMP_Z)), "state": s} for x, y, s in FIXTURES if s != "dead"],
        "train": [game(train_place @ Vector((0, y, 2.2))) for y in (2.8, 8.0, 13.2)],
        "red": game((0, 30.9, 3.05)),
        "steam": game((5.42, 9.6, 2.35)),
        "sparks": game((HANGING[0], HANGING[1] - 0.6, 3.4)),
    }
    (OUT / "station.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    triangles = sum(len(p.data.loop_triangles) or sum(len(f.vertices) - 2 for f in p.data.polygons) for p in parts)
    print("EXPORTED", len(parts), "parts", triangles, "triangles", (OUT / "station.glb").stat().st_size, "bytes")


def main():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)

    hall = Builder()
    build_hall(hall)
    build_stairs(hall)
    build_services(hall)
    build_columns(hall)

    things, glass, litter, tracks = Builder(), Builder(), Builder(), Builder()
    train_place = build_train(things, glass)
    build_barricade(things)
    build_furniture(things)
    build_posts(things)
    build_debris(litter)
    build_tracks(tracks)

    hall_obj = hall.build("hall")
    things_obj = things.build("things")
    only(things_obj, *place_props())
    bpy.ops.object.join()
    glass_obj = glass.build("glass")
    litter_obj = litter.build("litter")
    tracks_obj = tracks.build("tracks")

    unwrap(hall_obj)
    unwrap(things_obj)
    borrow_light(litter_obj, hall_obj)
    borrow_light(tracks_obj, hall_obj, "water")
    groups = add_lights(train_place)
    glass_obj.hide_render = True
    # These are lit by what is under them, so they must not leave their own shadow there.
    litter_obj.hide_render = tracks_obj.hide_render = True

    # Look check: a quick picture of the baked scene from the player's position.
    camera = bpy.data.objects.new("Player", bpy.data.cameras.new("Player"))
    camera.matrix_world = Matrix.LocRotScale(Vector((0, -1.5, 2.0)), Euler((math.pi / 2, 0, 0)), None)
    camera.data.sensor_fit = "VERTICAL"
    camera.data.angle = math.radians(70)
    bpy.context.scene.collection.objects.link(camera)
    bpy.context.scene.camera = camera

    bake([hall_obj, things_obj], groups)
    for members in groups.values():
        for light in members:
            light.hide_render = False
    if MODE == "draft":
        scene = bpy.context.scene
        scene.render.resolution_x, scene.render.resolution_y = 1280, 720
        scene.cycles.samples = 64
        scene.cycles.use_denoising = True
        scene.view_settings.exposure = 1.5
        scene.render.filepath = str(RAW / "preview.png")
        bpy.ops.render.render(write_still=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(RAW / "station.blend"))
    export([hall_obj, things_obj, litter_obj, tracks_obj, glass_obj], train_place)


if __name__ == "__main__":
    main()
