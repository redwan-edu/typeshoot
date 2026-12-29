"""Samples the station's light at points in the air, so moving things can be lit like the scenery around them.

Usage: blender -b --factory-startup -P tools/light_probes.py   (after tools/build_station.sh)

At each point it stores the light arriving from six directions, for each of the four light groups. Ceiling lamps
that the game also has as live lights only add their bounced light here; everything else adds all of its light.
"""
import base64
import json
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
XS = np.arange(-9.5, 4.76, 0.95)  # from the wreck's door to the right wall
YS = np.arange(-0.5, 27.1, 1.25)  # distance ahead of the barricade
ZS = np.array([0.35, 1.65])
HALF = 0.012
TEXELS = 2
FACES = [  # direction in the game's axes order: +x -x +y(up) -y +z(towards the player) -z, with corners in Blender's axes
    ((1, 0, 0), (0, 1, 0), (0, 0, 1)), ((-1, 0, 0), (0, -1, 0), (0, 0, 1)),
    ((0, 0, 1), (1, 0, 0), (0, 1, 0)), ((0, 0, -1), (1, 0, 0), (0, -1, 0)),
    ((0, -1, 0), (1, 0, 0), (0, 0, 1)), ((0, 1, 0), (-1, 0, 0), (0, 0, 1)),
]

bpy.ops.wm.open_mainfile(filepath=str(ROOT / "assets-source" / "station" / "station.blend"))
scene = bpy.context.scene
points = np.array([(x, y, z) for z in ZS for y in YS for x in XS])
count = len(points) * 6
across = int(np.ceil(np.sqrt(count)))
verts, faces, uvs = [], [], []
for i, p in enumerate(points):
    for f, (n, u, v) in enumerate(FACES):
        n, u, v = (np.array(a, float) for a in (n, u, v))
        k = i * 6 + f
        cx, cy = k % across, k // across
        base = len(verts)
        for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            verts.append(tuple(p + (n + u * a + v * b) * HALF))
            uvs.append(((cx + (a + 1) / 2) / across, (cy + (b + 1) / 2) / across))
        faces.append((base, base + 1, base + 2, base + 3))
mesh = bpy.data.meshes.new("probes")
mesh.from_pydata(verts, [], faces)
layer = mesh.uv_layers.new(name="uv")
layer.data.foreach_set("uv", np.array(uvs, np.float32)[[v for f in faces for v in f]].ravel())
probes = bpy.data.objects.new("probes", mesh)
scene.collection.objects.link(probes)
size = across * TEXELS
image = bpy.data.images.new("probes", size, size, float_buffer=True, is_data=True)
mat = bpy.data.materials.new("probes")
mat.use_nodes = True
node = mat.node_tree.nodes.new("ShaderNodeTexImage")
node.image = image
mat.node_tree.nodes.active = node
mesh.materials.append(mat)
normals = np.array([tuple(p.normal) for p in mesh.polygons])
assert np.allclose(normals, np.tile([f[0] for f in FACES], (len(points), 1)), atol=1e-3), "a face points the wrong way"

prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "OPTIX"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "OPTIX"
scene.render.engine = "CYCLES"
scene.cycles.device = "GPU"
scene.cycles.samples = 512
scene.cycles.use_adaptive_sampling = False
scene.render.bake.margin = 0
for o in bpy.data.objects:
    o.select_set(o is probes)
bpy.context.view_layer.objects.active = probes

lamps = [o for o in bpy.data.objects if o.type == "LIGHT"]
group_of = lambda o: o.name.split(".")[0]
# Steady lamps the game has no live copy of: behind the player and on the wall behind the train.
unseen = lambda o: group_of(o) == "steady" and (o.location.y < 0 or o.location.x < -5)
passes = [
    ("steady", lambda o: group_of(o) == "steady" and not unseen(o), {"INDIRECT"}), ("steady", unseen, {"DIRECT", "INDIRECT"}),
    ("flicker", lambda o: group_of(o) == "flicker", {"INDIRECT"}), ("train", lambda o: group_of(o) == "train", {"DIRECT", "INDIRECT"}),
    ("red", lambda o: group_of(o) == "red", {"DIRECT", "INDIRECT"}),
]
settings = scene.render.bake
settings.use_pass_color = False
total = {g: np.zeros((len(points), 6)) for g in ("steady", "flicker", "train", "red")}
for group, chosen, kinds in passes:
    for lamp in lamps:
        lamp.hide_render = not chosen(lamp)
    bpy.ops.object.bake(type="DIFFUSE", pass_filter=kinds, use_clear=True, margin=0)
    pixels = np.empty(size * size * 4, np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(across, TEXELS, across, TEXELS, 4)[..., 0].mean((1, 3)).ravel()
    total[group] += pixels[:count].reshape(-1, 6)
    print("BAKED", group, sorted(kinds), float(pixels.max()), flush=True)

# Points inside a pillar are black: borrow from the neighbours that can see light.
shape = (len(ZS), len(YS), len(XS), 6)
data = np.stack([total[g].reshape(shape) for g in total], -1)
dead = data.sum((-1, -2)) < 1e-3
while dead.any():
    fixed = dead.copy()
    for z, y, x in np.argwhere(dead):
        near = [(z, b, a) for a, b in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)) if 0 <= a < len(XS) and 0 <= b < len(YS) and not dead[z, b, a]]
        if near:
            data[z, y, x] = np.mean([data[n] for n in near], axis=0)
            fixed[z, y, x] = False
    if (fixed == dead).all():
        break
    dead = fixed
scale = data.reshape(-1, 4).max(0)
packed = np.clip(np.sqrt(data / scale) * 255 + 0.5, 0, 255).astype(np.uint8)
info = {
    "x": [float(XS[0]), float(XS[1] - XS[0]), len(XS)], "distance": [float(YS[0]), float(YS[1] - YS[0]), len(YS)], "heights": ZS.tolist(),
    "scale": [round(float(s), 4) for s in scale], "light": base64.b64encode(packed.tobytes()).decode(),
}
out = ROOT / "public" / "assets" / "station" / "probes.json"
out.write_text(json.dumps(info), encoding="utf-8")
print("EXPORTED", data.shape, "scale", info["scale"], out.stat().st_size, "bytes")
