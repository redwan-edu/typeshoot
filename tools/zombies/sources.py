"""Brings each downloaded body into the same space: metres, upright, facing -Y, feet at z = 0, one mesh.

Usage: blender -b --factory-startup -P tools/zombies/sources.py -- <name> [<name> ...]
Writes assets-source/zombies/build/body_<name>.blend, plus front and side pictures with a grid for finding joints.
"""
import json
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import *  # noqa: E402,F403

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "assets-source" / "zombies"
BUILD = SOURCE / "build"

# Height in metres, how far to turn it to face -Y, how many triangles to keep.
BODIES = {
    "mummy_ribs": (1.72, 0, None),
    "mummy_thin": (1.86, 0, None),
    "bloated_one": (1.80, -90, 30000),
    "creature": (1.86, 0, 30000),
    "mutant": (2.50, 0, None),
}


def pictures(material):
    """Which picture does what in an imported material."""
    got = {}
    for n in material.node_tree.nodes:
        if n.type != "TEX_IMAGE" or n.image is None:
            continue
        for out in n.outputs:
            for l in out.links:
                kind = l.to_node.type
                if kind == "NORMAL_MAP":
                    got["normal"] = n.image.name
                elif kind in ("SEPARATE_COLOR", "SEPRGB"):
                    got.setdefault("rough", n.image.name)
                elif kind == "MIX" or (kind == "BSDF_PRINCIPLED" and l.to_socket.name == "Base Color"):
                    got.setdefault("colour", n.image.name)
                if out.name == "Alpha":
                    got["alpha"] = n.image.name
    return got


def load(name):
    height, turn, keep = BODIES[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE / f"{name}.glb"))
    scene = bpy.context.scene
    joints = {}
    for a in [o for o in scene.objects if o.type == "ARMATURE"]:
        a.data.pose_position = "REST"
        bpy.context.view_layer.update()
        joints = {b.name: tuple(a.matrix_world @ b.head_local) for b in a.data.bones}
    graph = bpy.context.evaluated_depsgraph_get()
    pieces = []
    for o in list(scene.objects):
        if o.type != "MESH" or o.name.startswith("Icosphere"):
            continue
        shape = o.evaluated_get(graph)
        mesh = bpy.data.meshes.new_from_object(shape)
        mesh.transform(shape.matrix_world)
        pieces.append(link(bpy.data.objects.new(f"piece_{len(pieces)}", mesh)))
    for o in list(bpy.data.objects):
        if o not in pieces:
            bpy.data.objects.remove(o)
    by_material = {}
    for p in pieces:
        by_material.setdefault(p.data.materials[0].name, []).append(p)
    parts = []
    for i, (material, group) in enumerate(by_material.items()):
        activate(*group)
        if len(group) > 1:
            bpy.ops.object.join()
        o = group[0]
        o.vertex_groups.clear()
        o.name = o.data.name = "body" if i == 0 else f"extra_{i}"
        o["pictures"] = json.dumps(pictures(bpy.data.materials[material]))
        parts.append(o)
    every = np.vstack([coords(o.data) for o in parts])
    a = math.radians(turn)
    spin = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])
    every = every @ spin.T
    low, high = every.min(0), every.max(0)
    size = height / (high[2] - low[2])
    middle = np.array([(low[0] + high[0]) / 2, np.median(every[:, 1]), low[2]])
    fit = lambda p: (np.asarray(p, np.float64) @ spin.T - middle) * size
    for o in parts:
        set_coords(o.data, fit(coords(o.data)))
        edit(o, lambda bm: bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5))
        for poly in o.data.polygons:
            poly.use_smooth = True
    if keep:
        reduce_to(parts[0], keep)
    if joints:
        parts[0]["joints"] = json.dumps({k: [round(float(x), 4) for x in fit([v])[0]] for k, v in joints.items()})
    for o in parts:
        loose = len([1 for e in edges_open(o)])
        print("SOURCE", name, o.name, triangles(o), "triangles, open edges", loose, "pictures", o["pictures"])
    return parts


def edges_open(o):
    count = {}
    for p in o.data.polygons:
        for k in p.edge_keys:
            count[k] = count.get(k, 0) + 1
    return [k for k, n in count.items() if n == 1]


if __name__ == "__main__":
    for name in sys.argv[sys.argv.index("--") + 1:]:
        parts = load(name)
        bpy.ops.wm.save_as_mainfile(filepath=str(BUILD / f"body_{name}.blend"))
        h = BODIES[name][0]
        look = [(f"b_{name}_front", 0, (0, 0, h / 2), h * 1.05), (f"b_{name}_side", 90, (0, 0, h / 2), h * 1.05)]
        clay(str(BUILD), look, (1000, 1000))
