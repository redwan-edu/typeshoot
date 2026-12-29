"""Shapes the Walker: a rotting commuter in a torn suit. Part 1: clean body and draped clothes.

Usage: blender -b --factory-startup -P tools/zombies/walker_shape.py
"""
import sys
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import *  # noqa: E402,F403

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "assets-source" / "zombies"
BUILD = SOURCE / "build"
SCALE = 1.77 / 139.79  # the original is 139.79 units tall
PARTS = {"Body.001": "body", "hands.001": "hands", "head_1.001": "head", "Sphere.001": "eye_a", "Sphere_1.001": "eye_b"}


def import_body():
    """Loads the original and keeps only clean meshes: metres, standing, no wrapper objects."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE / "zombie_rigged.glb"))
    parts = {}
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH" or o.name.startswith("Icosphere"):
            continue
        name = PARTS[o.data.materials[0].name]
        new = o.copy()
        new.data = o.data.copy()
        new.animation_data_clear()
        new.parent = None
        new.modifiers.clear()
        new.matrix_world = Matrix()
        new.name = new.data.name = name
        if new.data.shape_keys:
            new.data.shape_keys.animation_data_clear()
            for block in new.data.shape_keys.key_blocks:
                block.value = 0
                p = np.empty(len(new.data.vertices) * 3, np.float32)
                block.data.foreach_get("co", p)
                block.data.foreach_set("co", p * SCALE)
        set_coords(new.data, coords(new.data) * SCALE)
        parts[name] = link(new)
    for o in list(bpy.data.objects):
        if o not in parts.values():
            bpy.data.objects.remove(o)
    for name, obj in parts.items():
        obj.name = obj.data.name = name
    return parts


def plain(obj, name):
    new = copy(obj, name)
    if new.data.shape_keys:
        new.shape_key_clear()
    new.vertex_groups.clear()
    return new


ARM = {}  # shoulder, elbow, wrist per side, filled in from the skeleton's joints (in original units)
for side, points in {
    1: ((13.6, 111.6), (25.6, 94.8), (37.6, 78.0)),
    -1: ((-13.6, 111.6), (-25.4, 94.3), (-37.1, 77.0)),
}.items():
    ARM[side] = [Vector((x * SCALE, 0, z * SCALE)) for x, z in points]


LEG = {s: [Vector((x * s * SCALE, y, z * SCALE)) for x, y, z in ((9.0, 0.025, 58), (9.0, 0.02, 38), (10.6, 0.05, 8))] for s in (1, -1)}
NECK = 0.028  # how far back the neck stands
BUTTON = Vector((0, 0, 1.10))


def cut_sleeve(obj, side, before_wrist):
    _, elbow, wrist = ARM[side]
    along = (wrist - elbow).normalized()
    cut(obj, wrist - along * before_wrist, along, where=lambda c: c.x * side > 0.2 and (c - elbow).dot(along) > 0)


def main():
    out = str(BUILD)
    started = time.time()
    parts = import_body()
    whole = join("whole", [close_holes(plain(parts[n], n + "_c")) for n in ("body", "hands", "head")])
    for o in list(bpy.data.objects):
        if o.name.endswith("_c"):
            bpy.data.objects.remove(o)
    skin = shell(plain(whole, "skin"), 0.001, 0.006, 2)  # what the clothes lie on
    grey = (0.55, 0.55, 0.5, 1)
    for o in list(parts.values()) + [whole, skin]:
        o.color = grey

    # Shirt: close to the skin, tucked in, open at the throat.
    shirt = shell(plain(whole, "shirt"), 0.010, 0.011, 10, close=0.01)
    cut(shirt, (0, 0, 0.93), (0, 0, -1))
    neck_hole(shirt, (0, NECK), (0.066, 0.070), 1.39)
    cut(shirt, (0, 0, 1.52), (0, 0, 1))
    # The top buttons are undone.
    for s in (1, -1):
        cut(shirt, (0.0, 0, 1.335), Vector((-0.095 * s, 0, 0.050)), where=lambda c, s=s: c.x * s >= 0 and c.y < 0 and c.z > 1.33 and abs(c.x) < 0.07)
    for s in (1, -1):
        cut_sleeve(shirt, s, 0.0)
        widen(shirt, ARM[s][1], ARM[s][2], 0.036, 0.040)
    biggest_piece(shirt)
    even_edges(shirt, 0.011)

    def shirt_pin(p):
        return np.where((p[:, 2] < 0.955) | ((p[:, 2] > 1.42) & (np.abs(p[:, 0]) < 0.12)), 1.0, 0.0)

    drape(shirt, [skin], shirt_pin, 26, grow=0.035, mass=0.03, bend=1.0, stiff=20)
    relax(shirt, 2)
    print("DRAPED shirt", len(shirt.data.vertices), round(time.time() - started, 1))

    # Trousers: a straight suit cut that rests on the shoes.
    trousers = shell(plain(whole, "trousers"), 0.015, 0.012, 16)
    cut(trousers, (0, 0, 1.0), (0, 0, 1))
    cut(trousers, (0, 0, 0.066), (0, 0.10, -1))
    for s in (1, -1):
        cut(trousers, (0.3 * s, 0, 0), (s, 0, 0))
    biggest_piece(trousers)
    for s in (1, -1):
        widen(trousers, LEG[s][0], LEG[s][1], 0.088, 0.080, lambda p, s=s: p[:, 0] * s > 0, start_at=0)
        widen(trousers, LEG[s][1], LEG[s][2], 0.080, 0.084, lambda p, s=s: p[:, 0] * s > 0)
    relax(trousers, 8)
    even_edges(trousers, 0.012)

    # The waistband sits snugly on the shirt.
    p, belt = coords(trousers.data), surface(shirt)
    for i in np.nonzero(p[:, 2] > 0.90)[0]:
        v = Vector(p[i])
        hit, n, _, _ = belt.find_nearest(Vector((v.x, v.y, max(v.z, 0.935))))
        n = Vector((n.x, n.y, 0)).normalized()
        snug = Vector((hit.x + n.x * 0.006, hit.y + n.y * 0.006, v.z))
        p[i] = v.lerp(snug, min(1, (v.z - 0.90) / 0.055))
    set_coords(trousers.data, p)

    def trousers_pin(p):
        return np.where(p[:, 2] > 0.965, 1.0, 0.0)

    drape(trousers, [skin, shirt], trousers_pin, 32, grow=0.035, mass=0.045, bend=3)
    relax(trousers, 2)
    print("DRAPED trousers", len(trousers.data.vertices), round(time.time() - started, 1))

    # Jacket: padded shoulders, hangs to below the hips, held by one button.
    extras = [ellipse_tube(0.76, 1.08, (0.205, 0.145), (0.165, 0.122), 0.012)]
    for s in (1, -1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=1, location=(0.155 * s, 0.03, 1.405))
        pad = bpy.context.object
        pad.scale, pad.rotation_euler = (0.075, 0.062, 0.030), (0, math.radians(14 * s), 0)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        extras.append(pad)
    jacket = join("jacket", [whole] + extras)
    for o in extras:
        bpy.data.objects.remove(o)
    jacket.vertex_groups.clear()
    jacket = shell(jacket, 0.021, 0.012, 14, close=0.02)
    cut(jacket, (0, 0, 0.838), (0, -0.10, -1))
    neck_hole(jacket, (0, NECK), (0.080, 0.082), 1.36)
    cut(jacket, (0, 0, 1.53), (0, 0, 1))
    for s in (1, -1):
        cut_sleeve(jacket, s, 0.020)
        widen(jacket, ARM[s][0], ARM[s][1], 0.064, 0.062, lambda p, s=s: p[:, 0] * s > 0.24, start_at=0.35)
        widen(jacket, ARM[s][1], ARM[s][2], 0.062, 0.056)
    relax(jacket, 8)
    # The front opening: a V down to the button, then slightly cut away below it.
    front = lambda c: c.y < 0.0 and abs(c.x) < 0.2 and c.z > 0.7
    for s in (1, -1):
        top, low = Vector((0.072 * s, 0, 1.47)), Vector((0.060 * s, 0, 0.80))
        for a, b, keep in ((BUTTON, top, lambda c: c.z > BUTTON.z), (low, BUTTON, lambda c: c.z <= BUTTON.z)):
            d = b - a
            normal = Vector((-d.z, 0, d.x)) * s
            if normal.x * s > 0:
                normal = -normal
            side = lambda c, s=s, keep=keep: front(c) and keep(c) and c.x * s >= 0
            cut(jacket, a + Vector((0.004 * s, 0, 0)), normal, where=side)
    biggest_piece(jacket)
    even_edges(jacket, 0.012)

    def jacket_pin(p):
        held = (p[:, 2] > 1.40) & (np.abs(p[:, 0]) < 0.17)
        near = (np.abs(p[:, 0]) < 0.022) & (np.abs(p[:, 2] - BUTTON.z) < 0.02) & (p[:, 1] < 0)
        return np.where(held | near, 1.0, 0.0)

    drape(jacket, [skin, shirt, trousers], jacket_pin, 34, grow=0.03, mass=0.05, bend=4, stiff=35)
    relax(jacket, 2)
    print("DRAPED jacket", len(jacket.data.vertices), round(time.time() - started, 1))

    for o in (shirt, trousers, jacket):
        for poly in o.data.polygons:
            poly.use_smooth = True
    shirt.color, trousers.color, jacket.color = (0.75, 0.75, 0.72, 1), (0.25, 0.26, 0.3, 1), (0.3, 0.32, 0.38, 1)
    skin.hide_render = whole.hide_render = True
    bpy.ops.wm.save_as_mainfile(filepath=str(BUILD / "walker_1.blend"))
    mid = (0, 0, 0.89)
    clay(out, [("w_front", 0, mid, 1.85), ("w_side", 90, mid, 1.85), ("w_back", 180, mid, 1.85), ("w_turn", 35, mid, 1.85)])
    print("DONE", round(time.time() - started, 1))


main()
