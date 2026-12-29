"""Draws the row of weapon pictures for the on-screen list: white shapes, seen from the left.

Usage: blender -b --factory-startup -P tools/weapon_icons.py. Run it after tools/build_arsenal.sh.
Output: public/assets/weapon/icons.webp, one cell for each gun.
"""
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

OUT = Path(__file__).resolve().parent.parent / "public" / "assets" / "weapon"
NAMES = ["sniper", "blaster", "pistol"]
WIDE, HIGH = 256, 128
# How much of the cell each gun fills: a pistol is smaller than a rifle.
FILLS = {"sniper": 0.98, "blaster": 0.9, "pistol": 0.52}


def draw(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(OUT / f"{name}.glb"))
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "FLAT"
    scene.display.shading.color_type = "SINGLE"
    scene.display.shading.single_color = (1, 1, 1)
    scene.view_settings.view_transform = "Standard"
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = WIDE, HIGH
    points = [o.matrix_world @ Vector(c) for o in scene.objects if o.type == "MESH" for c in o.bound_box]
    low, high = (Vector([f(p[i] for p in points) for i in range(3)]) for f in (min, max))
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.type = "ORTHO"
    camera.location = (low + high) / 2 + Vector((-5, 0, 0))
    camera.rotation_euler = Vector((-1, 0, 0)).to_track_quat("Z", "Y").to_euler()
    camera.data.ortho_scale = max(high.y - low.y, (high.z - low.z) * WIDE / HIGH) / FILLS[name]
    file = OUT / f"icon_{name}.png"
    scene.render.filepath = str(file)
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(str(file))
    pixels = np.array(image.pixels[:], np.float32).reshape(HIGH, WIDE, 4)
    file.unlink()
    return pixels


row = np.concatenate([draw(name) for name in NAMES], axis=1)
row[..., :3] = 1
image = bpy.data.images.new("icons", WIDE * len(NAMES), HIGH, alpha=True)
image.pixels.foreach_set(row.ravel())
image.file_format = "WEBP"
image.filepath_raw = str(OUT / "icons.webp")
image.save()
print("EXPORTED icons.webp")
