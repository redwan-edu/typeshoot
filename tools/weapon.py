"""Builds the laser gun with its scope and the gloved hands, and exports them for the game.

The gun is held with the right hand alone. The left hand is shaped around a grip that is not there, and kept out of
sight until it leans on something.

Usage: blender -b --factory-startup -P tools/weapon.py -- [preview]

Axes: x is right, y is forward along the barrel, z is up. The origin is where the grip meets the
body. Output: public/assets/weapon/weapon.glb and the wear masks in assets-source/weapon.
"""
import json
import math
import random
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

import station as kit

ROOT = kit.ROOT
RAW = ROOT / "assets-source" / "weapon"
OUT = ROOT / "public" / "assets" / "weapon"
HANDS = ROOT / "assets-source" / "webxr-hands"
PREVIEW = "preview" in sys.argv
VIEWS = sys.argv[sys.argv.index("preview") + 1:] if PREVIEW else []  # which pictures to make, all when empty
rng = random.Random(4)

# Where the player's eye is, seen from the gun. Must match REST in src/player/weapon.ts.
EYE = Vector((-0.29, -0.60, 0.29))

# name: (metres per texture repeat, preview colour, metallic, roughness)
LOOKS = {
    "paint": (0.35, (0.55, 0.30, 0.03), 0.0, 0.5),
    "steel": (0.30, (0.33, 0.33, 0.33), 1.0, 0.42),
    "dark": (0.30, (0.045, 0.045, 0.048), 0.6, 0.5),
    "tape": (0.12, (0.018, 0.018, 0.02), 0.0, 0.72),
    "copper": (0.10, (0.60, 0.25, 0.12), 1.0, 0.35),
    "wire_red": (0.05, (0.35, 0.02, 0.015), 0.0, 0.45),
    "wire_black": (0.05, (0.015, 0.015, 0.015), 0.0, 0.45),
    "wire_yellow": (0.05, (0.45, 0.30, 0.02), 0.0, 0.45),
    "label": (1.0, (0.5, 0.45, 0.3), 0.0, 0.6),
    "glass": (1.0, (0.6, 0.8, 0.8), 0.0, 0.05),
    "core": (1.0, (0.3, 0.95, 1.0), 0.0, 0.3),
    "lens": (1.0, (0.3, 0.95, 1.0), 0.0, 0.1),
    "screen": (1.0, (0.05, 0.22, 0.12), 0.0, 0.2),
    "scope_glass": (1.0, (0.5, 0.7, 0.75), 0.0, 0.05),
    "reticle": (1.0, (0.9, 0.05, 0.03), 0.0, 0.5),
    "leather": (0.16, (0.075, 0.062, 0.05), 0.0, 0.6),
    "leather_dark": (0.22, (0.06, 0.04, 0.03), 0.0, 0.6),
    "sleeve": (0.28, (0.05, 0.065, 0.09), 0.0, 0.9),
    "reflective": (0.10, (0.45, 0.46, 0.45), 0.2, 0.4),
    "hivis": (0.28, (0.62, 0.17, 0.02), 0.0, 0.85),
}
kit.MATERIALS.update({n: (tile, colour) for n, (tile, colour, _, _) in LOOKS.items()})

AXIS_Y = Matrix.Rotation(-math.pi / 2, 4, "X")  # turns a shape made along z to run along y


def lathe(b, profile, mat, matrix=Matrix(), segments=28, smooth=True, squash=1.0, hollow=False):
    """Turns a list of (radius, distance along) points into a round part. Runs along z before `matrix`. Closed at both ends unless `hollow`."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        rings.append([bm.verts.new((r * math.cos(a), r * squash * math.sin(a), z)) for a in np.linspace(0, 2 * math.pi, segments, endpoint=False)])
    for low, high in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((low[i], low[j], high[j], high[i]))
    if profile[0][0] > 1e-5 and not hollow:
        bm.faces.new(list(reversed(rings[0])))
    if profile[-1][0] > 1e-5 and not hollow:
        bm.faces.new(rings[-1])
    b.add(bm, mat, matrix, smooth=smooth)


def along(y, x=0.0, z=0.0):
    """Places a turned part so it runs forward from `y`."""
    return Matrix.Translation((x, y, z)) @ AXIS_Y


def pipe(b, y0, y1, r, mat, x=0.0, z=0.0, chamfer=0.0015, segments=28):
    n = y1 - y0
    lathe(b, [(r - chamfer, 0), (r, chamfer), (r, n - chamfer), (r - chamfer, n)], mat, along(y0, x, z), segments)


def bolt(b, at, direction, size=0.0045, mat="steel"):
    turn = Vector(direction).to_track_quat("Z", "Y").to_matrix().to_4x4()
    m = Matrix.Translation(at) @ turn @ Matrix.Rotation(rng.uniform(0, 1), 4, "Z")
    lathe(b, [(size * 1.35, 0), (size * 1.35, size * 0.25)], mat, m, segments=16)
    lathe(b, [(size, size * 0.2), (size, size * 0.75), (size * 0.85, size * 0.95)], mat, m, segments=6, smooth=False)


def taped(b, length, r, matrix, squash=1.0, wraps=9):
    """A grip wound with cloth tape: overlapping turns, each a little uneven."""
    profile = [(r * 0.9, 0)]
    step = length / wraps
    for i in range(wraps):
        bump = r * rng.uniform(0.0, 0.05)
        profile += [(r * 1.045 + bump, i * step + step * 0.06), (r * 1.015 + bump, i * step + step * 0.92), (r + bump * 0.4, i * step + step * 0.98)]
    profile.append((r * 0.9, length))
    lathe(b, profile, "tape", matrix, segments=30, squash=squash)


GRIP = Matrix.Translation((0, -0.036, 0.004)) @ Matrix.Rotation(math.radians(-14), 4, "X")
BARREL_Z = 0.044
FORE_START, FORE_END = 0.335, 0.455
# The barrel is this much shorter than one that is held with two hands.
SHORT = 0.115
CORE_Z = 0.090
# The scope: height of its axis, where it starts, and the size of its hole at the eye and at the front.
SCOPE_Z, SCOPE_BACK, SCOPE_LONG, SCOPE_EYE, SCOPE_FRONT = 0.165, -0.078, 0.07, 0.0175, 0.0285
METER = Matrix.LocRotScale(Vector((0, -0.112, 0.058)), Euler((math.radians(-34), 0, 0)), None)


def build_gun(b, grips):
    # Body: a yellow rail-grinder housing.
    b.box((0, 0.045, 0.034), (0.064, 0.29, 0.066), "paint", bevel=0.006)
    b.box((0, -0.034, 0.066), (0.058, 0.12, 0.034), "paint", bevel=0.007)
    b.box((0, -0.092, 0.036), (0.056, 0.02, 0.064), "dark", bevel=0.005)
    for side in (-1, 1):
        x = side * 0.0325
        b.box((x, 0.055, 0.05), (0.004, 0.2, 0.046), "steel", bevel=0.0015)
        for y in (-0.035, 0.055, 0.145):
            for z in (0.034, 0.066):
                bolt(b, (x + side * 0.002, y, z), (side, 0, 0))
        for i in range(5):  # cooling slots
            b.box((x + side * 0.0012, 0.0 + i * 0.013, 0.05), (0.004, 0.005, 0.024), "dark", bevel=0.001)
        b.box((x, 0.045, 0.012), (0.003, 0.27, 0.007), "dark", bevel=0.001)
    b.box((0, -0.036, 0.0845), (0.034, 0.105, 0.005), "steel", bevel=0.0015)
    b.box((0, 0.105, 0.0675), (0.03, 0.15, 0.004), "steel", bevel=0.0012)
    b.quad([(-0.0349, 0.142, 0.034), (-0.0349, 0.078, 0.034), (-0.0349, 0.078, 0.066), (-0.0349, 0.142, 0.066)], "label", (0.0, 0.0, 1.0, 0.5))

    # Grip, trigger guard and battery.
    taped(grips, 0.112, 0.0185, GRIP @ Matrix.Rotation(math.pi, 4, "X"), squash=1.28, wraps=8)
    lathe(b, [(0.021, 0), (0.0215, 0.003), (0.0215, 0.01), (0.019, 0.013)], "dark", GRIP @ Matrix.Translation((0, 0, -0.121)), squash=1.25)
    guard = [(0, 0.062, 0.002), (0, 0.064, -0.018), (0, 0.055, -0.033), (0, 0.025, -0.0375), (0, -0.012, -0.0345)]
    for p, q in zip(guard, guard[1:]):
        b.tube(p, q, 0.0028, "steel", segments=8)
        b.tube(Vector(q) - Vector((0, 0.0005, 0)), Vector(q) + Vector((0, 0.0005, 0)), 0.0028, "steel", segments=8)
    b.box((0, 0.128, -0.026), (0.058, 0.095, 0.052), "dark", bevel=0.005)
    b.box((0, 0.128, -0.006), (0.062, 0.1, 0.008), "steel", bevel=0.002)
    b.quad([(-0.0292, 0.165, -0.045), (-0.0292, 0.09, -0.045), (-0.0292, 0.09, -0.0125), (-0.0292, 0.165, -0.0125)], "label", (0.0, 0.5, 1.0, 1.0))
    for y in (0.1, 0.156):  # straps holding the battery on
        for side in (-1, 1):
            b.box((side * 0.0305, y, -0.026), (0.002, 0.008, 0.054), "steel", bevel=0.0006)
        b.box((0, y, -0.0535), (0.062, 0.008, 0.002), "steel", bevel=0.0006)

    # Vented shroud. Its moving flaps are separate parts.
    b.box((0, 0.262, BARREL_Z), (0.05, 0.15, 0.05), "dark", bevel=0.006)
    for y in (0.19, 0.334):
        b.box((0, y, BARREL_Z), (0.06, 0.012, 0.06), "steel", bevel=0.004)
        for x, z in ((-1, -1), (-1, 1), (1, -1), (1, 1)):
            bolt(b, (x * 0.023, y - 0.006, BARREL_Z + z * 0.023), (0, -1, 0), 0.0035)
    for i in range(4):
        b.box((0, 0.214 + i * 0.03, BARREL_Z + 0.0246), (0.034, 0.021, 0.002), "wire_black")
        b.box((-0.0246, 0.214 + i * 0.03, BARREL_Z), (0.002, 0.021, 0.034), "wire_black")

    # A short barrel that ends in the emitter head.
    d = -SHORT
    pipe(b, 0.33, 0.55 + d, 0.0165, "steel", z=BARREL_Z)
    for y in (0.348, 0.360):  # hose clamps
        pipe(b, y, y + 0.008, 0.0195, "steel", z=BARREL_Z, chamfer=0.0008)
        b.box((0.0, y + 0.004, BARREL_Z + 0.0215), (0.012, 0.01, 0.007), "steel", bevel=0.001)
    # Copper windings and the emitter head.
    turns = []
    for i in range(23):
        turns += [(0.0185, i * 0.00175), (0.0197, i * 0.00175 + 0.0009)]
    lathe(b, turns, "copper", along(0.488 + d, z=BARREL_Z), segments=24)
    for i in range(5):
        r = 0.031 - 0.0011 * i
        pipe(b, 0.532 + d + i * 0.0085, 0.536 + d + i * 0.0085, r, "steel", z=BARREL_Z, chamfer=0.001)
    pipe(b, 0.53 + d, 0.575 + d, 0.0215, "dark", z=BARREL_Z)
    lathe(b, [(0.0265, 0), (0.0275, 0.002), (0.0275, 0.016), (0.0225, 0.019), (0.0185, 0.019), (0.0185, 0.008)], "dark", along(0.573 + d, z=BARREL_Z))
    for i in range(3):  # prongs around the lens
        a = math.radians(90 + i * 120)
        c, s = math.cos(a), math.sin(a)
        b.box((c * 0.026, 0.594 + d, BARREL_Z + s * 0.026), (0.006, 0.03, 0.006), "steel", rot=(0, -a, 0), bevel=0.0012)
        b.tube((c * 0.026, 0.606 + d, BARREL_Z + s * 0.026), (c * 0.017, 0.62 + d, BARREL_Z + s * 0.017), 0.0022, "copper", segments=8)

    # Energy core on top, inside a small cage.
    cz = CORE_Z
    for y in (0.028, 0.158):
        lathe(b, [(0.0225, 0), (0.024, 0.0015), (0.024, 0.0105), (0.0225, 0.012)], "steel", along(y, z=cz), segments=30)
        b.box((0, y + 0.006, cz - 0.019), (0.026, 0.012, 0.012), "steel", bevel=0.002)
        lathe(b, [(0.0165, 0), (0.0165, 0.016)], "copper", along(y - 0.002, z=cz), segments=24)
    for a in (35, 145, 215, 325):
        c, s = math.cos(math.radians(a)) * 0.0212, math.sin(math.radians(a)) * 0.0212
        b.tube((c, 0.035, cz + s), (c, 0.165, cz + s), 0.0017, "steel", segments=8)
    coil = [(0.0118 * math.cos(t), 0.046 + 0.106 * t / 50.3, cz + 0.0118 * math.sin(t)) for t in np.linspace(0, 50.3, 120)]
    for p, q in zip(coil, coil[1:]):
        b.tube(p, q, 0.0009, "copper", segments=5)

    # A small meter on the back of the housing, as a display.
    b.box((0, 0.007, 0), (0.060, 0.014, 0.040), "dark", bevel=0.004, parent=METER)
    b.box((0, -0.0005, 0.002), (0.054, 0.003, 0.031), "steel", bevel=0.0012, parent=METER)
    b.box((0, 0.0085, -0.0135), (0.0625, 0.0155, 0.009), "tape", bevel=0.0018, parent=METER)

    # The scope: the eyepiece of a surveyor's level, bolted onto a bracket made of scrap.
    for y in (-0.066, -0.026):
        for side in (-1, 1):
            b.box((side * 0.0115, y, 0.114), (0.005, 0.011, 0.062), "steel", bevel=0.0012)
        b.box((0, y, 0.139), (0.028, 0.012, 0.010), "dark", bevel=0.002)
        bolt(b, (-0.0142, y, 0.0955), (-1, 0, 0), 0.0036)
        bolt(b, (0.0142, y, 0.0955), (1, 0, 0), 0.0036)
    b.box((0, -0.046, 0.0885), (0.030, 0.062, 0.006), "dark", bevel=0.0015)
    n, e, f = SCOPE_LONG, SCOPE_EYE, SCOPE_FRONT
    at = along(SCOPE_BACK, z=SCOPE_Z)
    outside = [(e + 0.0008, 0), (e + 0.0030, 0.0010), (e + 0.0030, 0.012), (e + 0.0024, 0.0135), (e + 0.0024, 0.030), (f + 0.0012, 0.046), (f + 0.0042, 0.048), (f + 0.0042, n - 0.0012), (f + 0.0030, n)]
    inside = [(f, n), (f, n - 0.009), (f - 0.002, n - 0.010), (e + 0.0010, 0.031), (e, 0.0015), (e + 0.0008, 0)]
    lathe(b, outside + inside, "dark", at, segments=44, hollow=True)
    for i in range(3):  # grooves in the rubber around the eyepiece
        lathe(b, [(e + 0.0029, 0), (e + 0.0036, 0.0006), (e + 0.0036, 0.0015), (e + 0.0029, 0.0021)], "wire_black", along(SCOPE_BACK + 0.0025 + i * 0.0031, z=SCOPE_Z), segments=44, hollow=True)
    # Turrets for height and side, with their caps.
    lathe(b, [(0.0072, 0), (0.0072, 0.010), (0.0062, 0.0115)], "steel", Matrix.Translation((0, SCOPE_BACK + 0.0225, SCOPE_Z + 0.0196)), segments=20)
    lathe(b, [(0.0064, 0), (0.0064, 0.009), (0.0055, 0.0102)], "steel", Matrix.Translation((0.0196, SCOPE_BACK + 0.0225, SCOPE_Z)) @ Matrix.Rotation(math.pi / 2, 4, "Y"), segments=20)
    # Held down with tape as well, to be sure.
    lathe(b, [(e + 0.0024, 0), (e + 0.0031, 0.001), (e + 0.0031, 0.0065), (e + 0.0024, 0.0075)], "tape", along(SCOPE_BACK + 0.0142, z=SCOPE_Z), segments=36, hollow=True)

    # Loose wiring.
    b.cable([(0.024, -0.098, 0.062), (0.040, -0.06, 0.080), (0.037, -0.01, 0.088), (0.016, 0.026, 0.086)], 0.0021, "wire_red", steps=7)
    b.cable([(-0.024, -0.098, 0.060), (-0.039, -0.06, 0.074), (-0.036, -0.01, 0.080), (-0.013, 0.026, 0.083)], 0.0021, "wire_black", steps=7)
    b.cable([(-0.027, 0.12, -0.004), (-0.041, 0.15, 0.008), (-0.041, 0.2, 0.02), (-0.036, 0.26, 0.012), (-0.033, 0.325, 0.018)], 0.0027, "wire_yellow", steps=8)
    b.cable([(-0.027, 0.135, -0.004), (-0.046, 0.17, -0.002), (-0.043, 0.23, 0.006), (-0.037, 0.29, 0.007), (-0.03, 0.33, 0.014)], 0.0027, "wire_black", steps=8)
    b.cable([(0.012, 0.172, cz), (0.024, 0.2, 0.094), (0.02, 0.25, 0.082), (0.012, 0.3, 0.081), (0.006, 0.34, 0.075)], 0.0028, "wire_red", steps=8)
    b.cable([(-0.004, 0.172, cz + 0.004), (-0.014, 0.2, 0.098), (-0.02, 0.25, 0.083), (-0.012, 0.3, 0.081), (-0.004, 0.34, 0.075)], 0.0028, "wire_black", steps=8)
    b.cable([(-0.018, 0.34, BARREL_Z + 0.012), (-0.026, 0.365, BARREL_Z + 0.016), (-0.03, 0.395, BARREL_Z + 0.012), (-0.024, 0.42, BARREL_Z + 0.006)], 0.0024, "wire_yellow", steps=6)
    for y in (0.205, 0.31):  # cable ties
        b.box((-0.034, y, 0.012), (0.017, 0.003, 0.02), "wire_black", bevel=0.0008)


def simple(name, make, origin=(0, 0, 0)):
    """A separate moving or glowing part, with its own turning point."""
    b = kit.Builder()
    make(b)
    obj = b.build(name)
    obj.data.transform(Matrix.Translation(-Vector(origin)))
    obj.location = origin
    return obj


def build_parts():
    parts = []
    cz = CORE_Z
    parts.append(simple("core", lambda b: lathe(b, [(0.004, 0), (0.0075, 0.004), (0.0075, 0.108), (0.004, 0.112)], "core", along(0.043, z=cz), segments=20)))
    parts.append(simple("glass", lambda b: lathe(b, [(0.0155, 0), (0.0155, 0.12)], "glass", along(0.039, z=cz), segments=30)))
    parts.append(simple("lens", lambda b: lathe(b, [(0.0185, 0), (0.014, 0.004), (0.0001, 0.006)], "lens", along(0.581 - SHORT, z=BARREL_Z), segments=30)))
    corners = [tuple(METER @ Vector((x, -0.0024, z))) for x, z in ((-0.0255, -0.0085), (0.0255, -0.0085), (0.0255, 0.0165), (-0.0255, 0.0165))]
    parts.append(simple("screen", lambda b: b.quad(corners, "screen", (0, 0, 1, 1))))
    front, r = SCOPE_BACK + SCOPE_LONG - 0.009, SCOPE_FRONT
    parts.append(simple("scope_glass", lambda b: lathe(b, [(0.0001, 0.0016), (r * 0.6, 0.0010), (r, 0)], "scope_glass", along(front, z=SCOPE_Z), segments=44, hollow=True)))
    sight = [(x * r, front - 0.0015, SCOPE_Z + z * r) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    parts.append(simple("reticle", lambda b: b.quad(sight, "reticle", (0, 0, 1, 1))))

    def trigger(b):
        b.box((0, 0.0205, -0.0155), (0.0075, 0.007, 0.03), "steel", rot=(math.radians(16), 0, 0), bevel=0.0018)

    parts.append(simple("trigger", trigger, (0, 0.018, 0.0)))
    for i in range(4):
        y = 0.214 + i * 0.03
        top = lambda b, y=y: b.box((0, y, BARREL_Z + 0.0275), (0.04, 0.026, 0.0022), "steel", bevel=0.0007)
        left = lambda b, y=y: b.box((-0.0275, y, BARREL_Z), (0.0022, 0.026, 0.04), "steel", bevel=0.0007)
        parts.append(simple(f"vent_top_{i}", top, (0, y - 0.013, BARREL_Z + 0.0265)))
        parts.append(simple(f"vent_left_{i}", left, (-0.0265, y - 0.013, BARREL_Z)))
    return parts


class Solid:
    """The gun as separate closed pieces, so "inside" always has a clear meaning."""

    def __init__(self, *builders):
        self.pieces = []
        for b in builders:
            owner = list(range(len(b.verts)))

            def root(i):
                while owner[i] != i:
                    owner[i] = owner[owner[i]]
                    i = owner[i]
                return i

            for f in b.faces:
                for v in f[1:]:
                    owner[root(v)] = root(f[0])
            groups = {}
            for f in b.faces:
                if len(f) > 0:
                    groups.setdefault(root(f[0]), []).append(f)
            for faces in groups.values():
                if len(faces) < 5:  # flat stickers have no inside
                    continue
                used = sorted({v for f in faces for v in f})
                index = {v: i for i, v in enumerate(used)}
                points = np.array([b.verts[v] for v in used])
                tree = BVHTree.FromPolygons([Vector(q) for q in points], [[index[v] for v in f] for f in faces])
                self.pieces.append((points.min(axis=0), points.max(axis=0), tree))
        self.lows, self.highs = (np.array([piece[i] for piece in self.pieces]) for i in (0, 1))

    def depths(self, points):
        """How far each point is inside the gun, in metres. 0 means outside."""
        depth = np.zeros(len(points))
        near = ((self.lows < points.max(axis=0)) & (self.highs > points.min(axis=0))).all(axis=1)
        for piece in np.nonzero(near)[0]:
            low, high, tree = self.pieces[piece]
            for i in np.nonzero(((points > low) & (points < high)).all(axis=1))[0]:
                p = Vector(points[i])
                hit, normal, _, distance = tree.find_nearest(p)
                if hit is not None and (p - hit).dot(normal) < 0:
                    depth[i] = max(depth[i], distance)
        return depth


# ---------------------------------------------------------------- hands

FINGERS = ["index", "middle", "ring", "pinky"]
STRAP = 0.004  # wrist strap, metres above the wrist joint
CHAINS = {f: [f"{f}-finger-{p}" for p in ("metacarpal", "phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip")] for f in FINGERS}
CHAINS["thumb"] = ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"]


class Hand:
    """One gloved hand. Poses the bones itself, then saves the pose as the resting shape."""

    def __init__(self, side):
        self.side = side
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(HANDS / f"{side}.glb"))
        new = [o for o in bpy.data.objects if o not in before]
        rig = next(o for o in new if o.type == "ARMATURE")
        source = next(o for o in new if o.type == "MESH" and "hand" in o.name.lower())
        self.joints = {b.name: (rig.matrix_world @ b.head_local).copy() for b in rig.data.bones}
        source.modifiers.clear()
        source.parent = None
        bm = bmesh.new()
        bm.from_mesh(source.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00005)
        # Open the wrist, where the sleeve takes over.
        top = max(v.co.z for v in bm.verts)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v.co.z > top - 0.004 for v in f.verts) and abs(f.normal.z) > 0.7], context="FACES")
        bm.to_mesh(source.data)
        bm.free()
        smooth = source.modifiers.new("Smooth", "SUBSURF")
        smooth.levels = 1
        kit.only(source)
        bpy.ops.object.modifier_apply(modifier="Smooth")
        self.names = [g.name for g in source.vertex_groups]
        self.points = np.array([source.matrix_world @ v.co for v in source.data.vertices])
        self.normals = np.array([source.matrix_world.to_3x3() @ v.normal for v in source.data.vertices])
        self.faces = [list(p.vertices) for p in source.data.polygons]
        self.weights = np.zeros((len(self.points), len(self.names)))
        for v in source.data.vertices:
            for g in v.groups:
                self.weights[v.index, g.group] = g.weight
        self.weights /= self.weights.sum(axis=1, keepdims=True)
        for o in new:
            bpy.data.objects.remove(o)
        self.parents = {"wrist": None}
        for chain in CHAINS.values():
            for parent, child in zip(["wrist"] + chain, chain):
                self.parents[child] = parent
        self.turn = {n: Quaternion() for n in self.names}
        self.place = Matrix()
        self.make_glove()

    def make_glove(self):
        """Leather is thicker than skin, looser at the wrist and creased where fingers bend."""
        p, n = self.points, self.normals
        thickness = np.full(len(p), 0.0013)
        z_wrist = self.joints["wrist"].z
        thickness += np.clip((p[:, 2] - z_wrist + 0.012) / 0.05, 0, 1) ** 1.5 * 0.006
        for finger in FINGERS + ["thumb"]:
            chain = CHAINS[finger]
            for joint in chain[1:-1]:
                j = np.array(self.joints[joint])
                d = np.linalg.norm(p - j, axis=1)
                axis = np.array((self.joints[chain[chain.index(joint) + 1]] - self.joints[joint]).normalized())
                s = (p - j) @ axis
                thickness += np.where(d < 0.018, np.cos(s / 0.0033 * 2 * np.pi) * 0.00035 * np.exp(-(s / 0.0065) ** 2), 0)
        back = self.palm_sign() * n[:, 0]
        for finger in FINGERS:  # rubber guards on the knuckles
            d = np.linalg.norm(p - np.array(self.joints[f"{finger}-finger-phalanx-proximal"]), axis=1)
            thickness += np.clip((0.0145 - d) / 0.004, 0, 1) * np.clip(back * 3 - 0.6, 0, 1) * 0.0022
        strap = np.clip(1 - np.abs(p[:, 2] - z_wrist - STRAP) / 0.011, 0, 1)
        thickness += np.clip(strap * 4, 0, 1) * 0.0018
        self.rest = p.copy()
        self.points = p + n * thickness[:, None]

    def palm_sign(self):
        """+1 when the back of the hand faces +x in the hand's own axes."""
        return 1 if self.side == "right" else -1

    def curl_axis(self, name):
        """Direction to turn a joint about so that the finger closes towards the palm."""
        chain = next(c for c in CHAINS.values() if name in c)
        i = chain.index(name)
        nxt = chain[min(i + 1, len(chain) - 1)]
        along_finger = (self.joints[nxt] - self.joints[name]).normalized() if nxt != name else Vector((0, 0, -1))
        palm = Vector((-1, 0, 0)) if self.side == "right" else Vector((1, 0, 0))
        return along_finger.cross(palm).normalized()

    def matrices(self):
        """World matrix of every bone, relative to its resting place."""
        done = {}
        for name in ["wrist"] + [j for c in CHAINS.values() for j in c]:
            parent = self.parents[name]
            j = self.joints[name]
            local = Matrix.Translation(j) @ self.turn[name].to_matrix().to_4x4() @ Matrix.Translation(-j)
            done[name] = (done[parent] if parent else self.place) @ local
        return done

    def posed(self):
        m = self.matrices()
        stack = np.array([np.array(m[n]) for n in self.names])
        h = np.hstack([self.points, np.ones((len(self.points), 1))])
        return np.einsum("vb,bij,vj->vi", self.weights, stack, h)[:, :3]

    def posed_joint(self, name):
        parent = self.parents[name]
        m = self.matrices()
        return (m[parent] if parent else self.place) @ self.joints[name]

    def close(self, solid, finger, limits, press=0.0008):
        """Bends one finger joint by joint until its leather touches the solid."""
        for name, limit in zip(CHAINS[finger][1:4], limits):
            axis = self.curl_axis(name)
            following = CHAINS[finger][CHAINS[finger].index(name):]
            mask = self.weights[:, [self.names.index(n) for n in following[:2 if name != CHAINS[finger][3] else 4]]].sum(axis=1) > 0.5
            low, high = 0.0, math.radians(limit)
            for _ in range(11):
                middle = (low + high) / 2
                self.turn[name] = Quaternion(axis, middle)
                if self.depth(solid, mask) > press:
                    high = middle
                else:
                    low = middle
            self.turn[name] = Quaternion(axis, low)

    def depth(self, solid, mask=None):
        """How far the glove sinks into the gun, in metres."""
        points = self.posed()
        return float(solid.depths(points if mask is None else points[mask]).max(initial=0.0))

    def part(self, *words):
        """Selects the points mostly moved by bones whose name contains one of the words."""
        columns = [i for i, n in enumerate(self.names) if any(w in n for w in words)]
        return self.weights[:, columns].sum(axis=1) > 0.5

    def rest_palm(self, solid, away, press=0.0012):
        """Slides the open hand out of the gun until the palm only just presses on it."""
        palm = self.part("wrist", "finger-metacarpal")
        away = Vector(away).normalized()
        start = self.place.copy()
        for step in range(0, 90):
            self.place = Matrix.Translation(away * step * 0.0005) @ start
            if self.depth(solid, palm) <= press:
                print("PALM", self.side, "moved", step * 0.5, "mm")
                return
        raise RuntimeError(f"The {self.side} palm does not come free of the gun")

    def reach(self, solid, finger, target, ranges, seed, tries=700, press=0.0007):
        """Finds a natural pose that puts a fingertip on `target` without going into the gun.

        `ranges` gives, for each joint, how far it may swing (x, y, z) or curl, in degrees.
        """
        noise = np.random.default_rng(seed)
        chain = CHAINS[finger]
        columns = [i for i, n in enumerate(self.names) if finger in n]
        mask = np.nonzero(self.weights[:, columns].sum(axis=1) > 0.12)[0]
        points, weights = np.hstack([self.points[mask], np.ones((len(mask), 1))]), self.weights[mask]
        low = np.array([v for r in ranges for v in r[0]], float)
        high = np.array([v for r in ranges for v in r[1]], float)
        tip_column = self.names.index(chain[-1])
        tips = np.argsort(-weights[:, tip_column])[:40]
        target = np.array(target)

        def pose(values):
            i = 0
            for name, (a, _) in zip(chain if finger == "thumb" else chain[1:], ranges):
                if len(a) == 1:
                    self.turn[name] = Quaternion(self.curl_axis(name), math.radians(values[i]))
                else:  # curl, spread
                    side = self.curl_axis(name).cross(Vector((0, 0, -1))).normalized()
                    self.turn[name] = Quaternion(side, math.radians(values[i + 1])) @ Quaternion(self.curl_axis(name), math.radians(values[i]))
                    if len(a) == 3:
                        self.turn[name] = Quaternion(Vector((0, 0, 1)), math.radians(values[i + 2])) @ self.turn[name]
                i += len(a)

        def cost(values):
            pose(values)
            m = self.matrices()
            stack = np.array([np.array(m[n]) for n in self.names])
            where = np.einsum("vb,bij,vj->vi", weights, stack, points)[:, :3]
            depth = solid.depths(where).max(initial=0.0)
            strain = np.abs(values / np.maximum(np.abs(low), np.abs(high)))
            return np.linalg.norm(where[tips].mean(axis=0) - target) + max(0.0, depth - press) * 12 + 0.0016 * float((strain ** 2).sum())

        # Starts from the best of many random poses, so it can get to the far side of the grip.
        starts = [(low + high) / 2] + [noise.uniform(low, high) for _ in range(250)]
        score, best = min(((cost(v), tuple(v)) for v in starts))
        best = np.array(best)
        for i in range(tries):
            spread = 0.35 * (1 - i / tries) + 0.02
            trial = np.clip(best + noise.normal(size=len(best)) * (high - low) * spread * (noise.random(len(best)) < 0.6), low, high)
            value = cost(trial)
            if value < score:
                best, score = trial, value
        pose(best)
        print("REACH", self.side, finger, np.round(best).astype(int).tolist(), "cost", round(score * 1000, 1), "mm")

    def report(self, solid):
        words = {f: (f + "-finger-phalanx", f + "-finger-tip") for f in FINGERS}
        words |= {"thumb": ("thumb-phalanx", "thumb-tip"), "palm": ("wrist", "metacarpal"), "all": ("",)}
        print("CONTACT", self.side, {k: round(self.depth(solid, self.part(*w)) * 1000, 1) for k, w in words.items()}, "mm")

    def build(self):
        """Makes the mesh and a clean rig whose resting shape is the current pose."""
        points = self.posed()
        mesh = bpy.data.meshes.new(f"glove_{self.side}")
        mesh.from_pydata([tuple(p) for p in points], [], self.faces)
        mesh.materials.append(kit.material("leather"))
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
        uv = mesh.uv_layers.new(name="UVMap").data
        tile = LOOKS["leather"][0]
        for poly in mesh.polygons:
            normal = np.abs(self.normals[list(poly.vertices)].mean(axis=0))
            a, c = ((1, 2), (0, 2), (0, 1))[int(np.argmax(normal))]
            for i, v in zip(poly.loop_indices, poly.vertices):
                uv[i].uv = (self.points[v][a] / tile, self.points[v][c] / tile)
        # Where each point sits on the open hand. The glove's pattern is drawn from this.
        rest = mesh.attributes.new("rest", "FLOAT_VECTOR", "POINT")
        rest.data.foreach_set("vector", self.rest.ravel())
        obj = bpy.data.objects.new(mesh.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        for i, name in enumerate(self.names):
            group = obj.vertex_groups.new(name=self.short(name))
            for v in np.nonzero(self.weights[:, i] > 0.004)[0]:
                group.add([int(v)], float(self.weights[v, i]), "REPLACE")

        data = bpy.data.armatures.new(f"rig_{self.side}")
        rig = bpy.data.objects.new(data.name, data)
        bpy.context.scene.collection.objects.link(rig)
        kit.only(rig)
        bpy.ops.object.mode_set(mode="EDIT")
        bones = {}
        for name in ["wrist"] + [j for c in CHAINS.values() for j in c]:
            bone = data.edit_bones.new(self.short(name))
            bone.head = self.posed_joint(name)
            bone.tail = bone.head + Vector((0, 0.01, 0))
            bones[name] = bone
            if self.parents[name]:
                bone.parent = bones[self.parents[name]]
        bpy.ops.object.mode_set(mode="OBJECT")
        obj.parent = rig
        obj.modifiers.new("Rig", "ARMATURE").object = rig
        # The game bends fingers about these directions, in the gun's axes.
        m = self.matrices()
        self.axes = {self.short(n): list((m[n].to_3x3() @ self.curl_axis(n)).normalized()) for c in CHAINS.values() for n in c}
        return obj, rig

    def short(self, name):
        return f"{self.side[0]}_{name.replace('-finger', '').replace('-phalanx', '')}"


def aim(fingers, palm):
    """Turns a hand so its fingers and palm point the given ways."""
    f = Vector(fingers).normalized()
    p = Vector(palm)
    p = (p - f * p.dot(f)).normalized()
    return f, p


def place_hand(hand, fingers, palm, grip_point, inside):
    """`inside` is the spot in the hand, in its own axes, that sits on `grip_point`."""
    f, p = aim(fingers, palm)
    mirror = 1 if hand.side == "right" else -1
    x = -p * mirror
    z = -f
    y = z.cross(x)
    turn = Matrix((x, y, z)).transposed().to_4x4()
    hand.place = Matrix.Translation(Vector(grip_point)) @ turn @ Matrix.Translation(-Vector(inside))


def build_sleeve(b, hand, elbow, seed):
    """Jacket sleeve from the wrist to beyond the edge of the screen, with a safety stripe."""
    noise = np.random.default_rng(seed)
    wrist = hand.posed_joint("wrist")
    back = (hand.place.to_3x3() @ Vector((0, 0, 1))).normalized()
    start = wrist + back * 0.014
    elbow = Vector(elbow)
    reach = (elbow - start).length
    control = start + back * reach * 0.3
    across = (hand.place.to_3x3() @ Vector((0, 1, 0))).normalized()
    count, around = 170, 52
    waves = [(noise.uniform(18, 46), noise.uniform(0, 6.3), noise.integers(1, 4), noise.uniform(0, 6.3)) for _ in range(7)]
    rings, uvs = [], []
    for i in range(count + 1):
        t = i / count
        centre = start.lerp(control, t).lerp(control.lerp(elbow, t), t)
        ahead = (start.lerp(control, min(t + 0.01, 1)).lerp(control.lerp(elbow, min(t + 0.01, 1)), min(t + 0.01, 1)) - centre).normalized() if t < 1 else (elbow - control).normalized()
        side = (across - ahead * across.dot(ahead)).normalized()
        other = ahead.cross(side)
        distance = t * reach
        wide, thin = 0.0415 + distance * 0.062, 0.0345 + distance * 0.075
        ring = []
        for k in range(around):
            a = 2 * math.pi * k / around
            fold = sum(math.sin(distance * f + phase + n * a + math.sin(a * 2 + p2)) ** 3 for f, phase, n, p2 in waves) / len(waves)
            crease = -abs(math.sin(distance * 38 + 1.4 * math.sin(a + seed) + 0.6 * math.sin(3 * a))) ** 6
            soft = min(1.0, distance / 0.03)
            swell = 1 + soft * (0.16 * fold + 0.05 * crease)
            if distance < 0.02:  # stitched hem
                swell += 0.045 - 0.03 * math.exp(-((distance - 0.017) / 0.0015) ** 2)
            ring.append(centre + side * math.cos(a) * wide * swell + other * math.sin(a) * thin * swell)
        rings.append(ring)
    # A turned-in edge, so the cuff has thickness.
    inner = [start + back * 0.006 + (p - start) * 0.9 for p in rings[0]]
    rings.insert(0, inner)

    def mat_at(d):
        if 0.085 < d < 0.112:
            return "reflective"
        if 0.076 < d <= 0.085 or 0.112 <= d < 0.121:
            return "hivis"
        return "sleeve"

    groups = {}
    for i in range(len(rings) - 1):
        groups.setdefault(mat_at((i - 1) / count * reach), []).append(i)
    for mat, rows in groups.items():
        bm = bmesh.new()
        layer = bm.loops.layers.uv.new("UVMap")
        cache = {}

        def vert(i, k):
            if (i, k) not in cache:
                cache[(i, k)] = bm.verts.new(rings[i][k % around] if k < around else rings[i][0])
            return cache[(i, k)]

        tile = LOOKS[mat][0]
        base = len(b.verts)
        order, faces, face_uvs = [], [], []
        for i in rows:
            for k in range(around):
                quad = [(i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k)]
                faces.append(quad)
        index = {}
        for quad in faces:
            for key in quad:
                if key not in index:
                    index[key] = base + len(order)
                    order.append(key)
        b.verts += [tuple(rings[i][k % around]) for i, k in order]
        for quad in faces:
            b.faces.append([index[key] for key in quad])
            b.mats.append(mat)
            b.smooth.append(True)
            b.uvs += [(k / around * 0.27 / tile, i / count * reach / tile) for i, k in quad]
        bm.free()


# ---------------------------------------------------------------- masks and export


def use_gpu(scene):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    scene.cycles.device = "GPU"


def bake_masks(targets, size):
    """Bakes contact shading (red), worn edges (green) and dirt-catching corners (blue)."""
    scene = bpy.context.scene
    use_gpu(scene)
    scene.cycles.samples = 128
    RAW.mkdir(parents=True, exist_ok=True)
    for obj in targets:
        image = bpy.data.images.new(obj.name + "_mask", size, size, float_buffer=True, is_data=True)
        m = bpy.data.materials.new("mask")
        m.use_nodes = True
        nodes, links = m.node_tree.nodes, m.node_tree.links
        nodes.clear()
        out, emit, combine = nodes.new("ShaderNodeOutputMaterial"), nodes.new("ShaderNodeEmission"), nodes.new("ShaderNodeCombineColor")
        ao = nodes.new("ShaderNodeAmbientOcclusion")
        ao.inputs["Distance"].default_value = 0.07
        ao.samples = 4
        near = nodes.new("ShaderNodeAmbientOcclusion")
        near.inputs["Distance"].default_value = 0.008
        near.samples = 4
        bevel, geometry, dot = nodes.new("ShaderNodeBevel"), nodes.new("ShaderNodeNewGeometry"), nodes.new("ShaderNodeVectorMath")
        bevel.inputs["Radius"].default_value = 0.0022
        bevel.samples = 8
        dot.operation = "DOT_PRODUCT"
        flip = nodes.new("ShaderNodeMath")
        flip.operation = "SUBTRACT"
        flip.inputs[0].default_value = 1.0
        links.new(bevel.outputs[0], dot.inputs[0])
        links.new(geometry.outputs["Normal"], dot.inputs[1])
        links.new(dot.outputs["Value"], flip.inputs[1])
        links.new(ao.outputs["AO"], combine.inputs[0])
        links.new(flip.outputs[0], combine.inputs[1])
        links.new(near.outputs["AO"], combine.inputs[2])
        links.new(combine.outputs[0], emit.inputs[0])
        links.new(emit.outputs[0], out.inputs["Surface"])
        node = nodes.new("ShaderNodeTexImage")
        node.image = image
        nodes.active = node
        kept = [s.material for s in obj.material_slots]
        for s in obj.material_slots:
            s.material = m
        kit.only(obj)
        obj.data.uv_layers.active = obj.data.uv_layers["Light"]
        bpy.ops.object.bake(type="EMIT", margin=6)
        for s, old in zip(obj.material_slots, kept):
            s.material = old
        save_pixels(image, size, obj.name)
        if "rest" not in obj.data.attributes:
            continue
        place = nodes.new("ShaderNodeAttribute")
        place.attribute_name = "rest"
        shift = nodes.new("ShaderNodeVectorMath")  # keeps every value positive
        shift.inputs[1].default_value = (1, 1, 1)
        links.new(place.outputs["Vector"], shift.inputs[0])
        links.new(shift.outputs[0], emit.inputs[0])
        scene.cycles.samples = 1
        for s in obj.material_slots:
            s.material = m
        bpy.ops.object.bake(type="EMIT", margin=6)
        for s, old in zip(obj.material_slots, kept):
            s.material = old
        save_pixels(image, size, obj.name + "_rest", np.float32)
        scene.cycles.samples = 128


def save_pixels(image, size, name, kind=np.float16):
    pixels = np.empty(size * size * 4, np.float32)
    image.pixels.foreach_get(pixels)
    np.save(RAW / f"{name}.npy", pixels.reshape(size, size, 4)[::-1, :, :3].astype(kind))
    print("BAKED", name, flush=True)


def preview():
    """Pictures from the player's eye and from the side, for checking the shape."""
    scene = bpy.context.scene
    for name, (_, colour, metal, rough) in LOOKS.items():
        m = bpy.data.materials.get(name)
        if not m:
            continue
        nodes, links = m.node_tree.nodes, m.node_tree.links
        nodes.clear()
        out, p = nodes.new("ShaderNodeOutputMaterial"), nodes.new("ShaderNodeBsdfPrincipled")
        p.inputs["Base Color"].default_value = (*colour, 1)
        p.inputs["Metallic"].default_value = metal
        p.inputs["Roughness"].default_value = rough
        if name in ("core", "lens", "screen", "reticle"):
            p.inputs["Emission Color"].default_value = (*colour, 1)
            p.inputs["Emission Strength"].default_value = 4 if name != "screen" else 1
        if name in ("glass", "scope_glass"):
            p.inputs["Alpha"].default_value = 0.15
        links.new(p.outputs[0], out.inputs["Surface"])
    scene.world = bpy.data.worlds.new("w")
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs[0].default_value = (0.12, 0.14, 0.16, 1)
    for at, power, size in (((-0.6, 0.6, 1.4), 22, 0.5), ((1.2, -0.6, 0.9), 9, 0.4), ((-0.9, -0.5, 0.2), 4, 0.5)):
        light = bpy.data.lights.new("l", "AREA")
        light.energy, light.size = power, size
        o = bpy.data.objects.new("l", light)
        o.location = at
        o.rotation_euler = (Vector(at) - Vector((0, 0.2, 0))).to_track_quat("Z", "Y").to_euler()
        scene.collection.objects.link(o)
    camera = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.clip_start = 0.01
    camera.data.sensor_fit = "VERTICAL"
    use_gpu(scene)
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1000, 562
    aim_turn = Euler((math.radians(90 + 1.5), 0, math.radians(-3.5)))
    views = {
        "eye": (EYE, aim_turn, 70),
        "left": (Vector((-0.75, 0.05, 0.25)), None, 45),
        "right": (Vector((0.6, -0.15, 0.3)), None, 45),
        "back": (Vector((-0.10, -0.34, 0.30)), Vector((0, -0.03, 0.09)), 40),
        "scope": (Vector((0, SCOPE_BACK - 0.1, SCOPE_Z)), Vector((0, 1, SCOPE_Z)), 45),
        "grip_left": (Vector((-0.28, -0.12, -0.03)), Vector((0, -0.02, -0.03)), 40),
        "grip_right": (Vector((0.26, 0.06, -0.12)), Vector((0, -0.02, -0.04)), 40),
        "fore": (Vector((-0.2, 0.2, 0.2)), Vector((0, 0.39, 0.03)), 45),
    }
    scene.render.use_persistent_data = True
    scene.cycles.denoiser = "OPTIX"
    for name, (at, turn, angle) in views.items():
        if VIEWS and name not in VIEWS:
            continue
        camera.location = at
        look_at = turn if isinstance(turn, Vector) else Vector((0, 0.17, 0.02))
        camera.rotation_euler = turn if isinstance(turn, Euler) else (Vector(at) - look_at).to_track_quat("Z", "Y").to_euler()
        camera.data.angle = math.radians(angle)
        scene.render.filepath = str(RAW / f"preview_{name}.png")
        bpy.ops.render.render(write_still=True)


def main():
    began = time.time()
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)

    body, grips = kit.Builder(), kit.Builder()
    build_gun(body, grips)
    solid = Solid(body, grips)
    absent = kit.Builder()
    taped(absent, FORE_END - FORE_START - 0.01, 0.0215, along(FORE_START + 0.012, z=BARREL_Z), wraps=8)
    held = Solid(absent)

    right, left = Hand("right"), Hand("left")
    place_hand(right, (0.22, 0.97, 0.0), (-0.97, 0.22, 0.0), tuple(GRIP @ Vector((0.0, 0.0, -0.054))), (-0.004, -0.012, -0.036))
    right.rest_palm(solid, (0.75, -0.65, 0))
    for finger in ("middle", "ring", "pinky"):
        right.close(solid, finger, (95, 105, 70))
    thumb = [((-50, -50, -60), (50, 50, 60)), ((-15,), (55,)), ((-10,), (60,))]
    right.reach(solid, "index", (0.003, 0.034, -0.022), [((0, -14), (70, 14)), ((0,), (85,)), ((0,), (50,))], 1)
    right.reach(solid, "thumb", tuple(GRIP @ Vector((-0.029, 0.006, -0.022))), thumb, 2)

    place_hand(left, (0.86, 0.30, 0.16), (-0.18, 0.02, 0.98), (0, 0.392, BARREL_Z), (0.0055, -0.012, -0.022))
    left.rest_palm(held, (-0.25, 0, -1))
    for finger in FINGERS:
        left.close(held, finger, (95, 105, 70))
    left.reach(held, "thumb", (-0.029, 0.43, BARREL_Z + 0.016), thumb, 3)
    print("REACH took", round(time.time() - began, 1), "s")
    right.report(solid)
    left.report(held)

    sleeves = kit.Builder()
    build_sleeve(sleeves, right, (0.2, -0.62, -0.5), 3)
    build_sleeve(sleeves, left, (-0.36, -0.36, -0.56), 8)

    gun = body.build("gun")
    grip_obj = grips.build("grips")
    kit.only(gun, grip_obj)
    bpy.ops.object.join()
    sleeve_obj = sleeves.build("sleeves")
    gloves, rigs = zip(right.build(), left.build())
    parts = build_parts()

    if PREVIEW:
        RAW.mkdir(parents=True, exist_ok=True)
        preview()
        return

    skins = [gun, sleeve_obj, *gloves]
    for obj in skins:
        kit.unwrap(obj)
    bake_masks(skins, 1024)
    OUT.mkdir(parents=True, exist_ok=True)
    kit.only(gun, sleeve_obj, *gloves, *rigs, *parts)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "weapon.glb"), use_selection=True, export_format="GLB", export_yup=True,
        export_materials="EXPORT", export_animations=False, export_skins=True,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=15, export_draco_normal_quantization=10, export_draco_texcoord_quantization=14,
    )
    to_game = lambda v: [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]
    joints = {hand.side: {n: list(j) for n, j in hand.joints.items()} for hand in (right, left)}
    (RAW / "joints.json").write_text(json.dumps(joints), encoding="utf-8")
    axes = {name: to_game(axis) for hand in (right, left) for name, axis in hand.axes.items()}
    (OUT / "weapon.json").write_text(json.dumps({"curl": axes}, indent=1), encoding="utf-8")
    count = sum(len(f.vertices) - 2 for o in (gun, sleeve_obj, *gloves, *parts) for f in o.data.polygons)
    print("EXPORTED", count, "triangles", (OUT / "weapon.glb").stat().st_size, "bytes")


main()
