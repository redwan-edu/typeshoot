"""Builds the train that races through: one lit carriage with its light, and the zombies that are locked up in it.

Usage: blender -b --factory-startup -P tools/express.py -- [draft|final]

One carriage is enough, because the game draws it several times. It stands on its own origin: x is left/right with the
platform on the right, y runs from its rear end to its front, z is up from the floor. The zombies are cut off below the
windows, face the pane in front of them, and come in three poses that the game blends: pressed against the glass, one arm
raised to strike it, and sliding down it.
Output: public/assets/express/express.glb and express.json, and the light of its own lamps and of the station around it, which
tools/lightmaps.py turns into pictures. Normally run by tools/build_express.sh.
"""
import json
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import station  # noqa: E402
from station import Builder, SIGNS, only  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "assets" / "express"
SIZE, SAMPLES = (512, 64) if sys.argv[-1] == "draft" else (1024, 512)
station.MATERIALS["interior"] = (2.5, (0.62, 0.58, 0.48))

# Must match EXPRESS in src/config/tuning.ts.
HALF, LENGTH = 1.35, 16.0
WALL = 0.06
DOORS = [(2.2, 3.5), (7.35, 8.65), (12.5, 13.8)]
WINDOWS = [(0.45, 1.95), (3.75, 5.35), (5.5, 7.1), (8.9, 10.5), (10.65, 12.25), (14.05, 15.55)]
LOW, HIGH = 0.84, 2.04
rng = random.Random(11)


# ---------------------------------------------------------------- the carriage


def build_carriage(b, glass):
    def part(low, high, mat, bevel=0.0):
        b.span(low, high, mat, bevel=bevel)

    openings = sorted(DOORS + WINDOWS)
    solids, cursor = [], 0.0
    for a, z in openings:
        solids.append((cursor, a))
        cursor = z
    solids.append((cursor, LENGTH))
    panes = []

    for side in (-1, 1):
        x0, x1 = (HALF - WALL, HALF) if side > 0 else (-HALF, -HALF + WALL)
        lining = (HALF - WALL - 0.012, HALF - WALL) if side > 0 else (-HALF + WALL, -HALF + WALL + 0.012)
        for a, z in solids:
            part((x0, a, 0), (x1, z, 2.5), "train", 0.008)
            part((lining[0], a, 0), (lining[1], z, 2.42), "interior")
        for a, z in WINDOWS:
            for low, high in ((0, LOW), (HIGH, 2.5)):
                part((x0, a, low), (x1, z, high), "train")
                part((lining[0], a, low), (lining[1], z, min(high, 2.42)), "interior")
            edge = x1 if side > 0 else x0
            for low, high in (((a, LOW - 0.025), (z, LOW + 0.03)), ((a, HIGH - 0.03), (z, HIGH + 0.025)), ((a - 0.02, LOW), (a + 0.035, HIGH)), ((z - 0.035, LOW), (z + 0.02, HIGH))):
                part((edge - 0.045, low[0], low[1]), (edge + 0.016, high[0], high[1]), "rubber", 0.004)
            panes.append((side, a + 0.035, z - 0.035, LOW + 0.03, HIGH - 0.03, edge - side * 0.022))
        for a, z in DOORS:
            part((x0, a, 2.12), (x1, z, 2.5), "train")
            part((lining[0], a, 2.12), (lining[1], z, 2.42), "interior")
            middle = (a + z) / 2
            inner = x0 + 0.012 if side > 0 else x1 - 0.042
            outer = inner + 0.03
            for low, high in ((a, middle - 0.006), (middle + 0.006, z)):
                part((inner, low, 0.03), (outer, high, 0.9), "steel", 0.006)
                part((inner, low, 1.94), (outer, high, 2.12), "steel", 0.006)
                part((inner, low, 0.9), (outer, low + 0.09, 1.94), "steel", 0.006)
                part((inner, high - 0.09, 0.9), (outer, high, 1.94), "steel", 0.006)
                panes.append((side, low + 0.09, high - 0.09, 0.9, 1.94, (inner + outer) / 2))
            part((inner - 0.004, middle - 0.012, 0.03), (outer + 0.004, middle + 0.012, 2.12), "rubber")
        # A painted stripe, a sill, and a gutter under the roof.
        for a, z in solids + WINDOWS:
            low, high = (HALF, HALF + 0.006) if side > 0 else (-HALF - 0.006, -HALF)
            part((low, a, 0.5), (high, z, 0.68), "seat")
            part((low, a, 2.2), (high, z, 2.27), "seat")
            part((low - 0.004, a, 0.0), (high + 0.004, z, 0.12), "train_dark")
        part((side * HALF - 0.02, 0, 2.43), (side * HALF + 0.02, LENGTH, 2.47), "steel", 0.006)
        # Handrails beside the doors.
        for a, z in DOORS:
            for y in (a - 0.09, z + 0.09):
                b.tube((side * (HALF + 0.035), y, 0.75), (side * (HALF + 0.035), y, 1.75), 0.012, "steel", segments=8)

    # Both ends, with a door in the middle and a lamp housing on either side of it.
    for y, out in ((0.0, -1), (LENGTH, 1)):
        y0, y1 = sorted((y, y - out * WALL))
        part((-HALF, y0, 0), (HALF, y1, 1.02), "train", 0.008)
        part((-HALF, y0, 1.98), (HALF, y1, 2.5), "train", 0.008)
        for low, high in ((-HALF, -HALF + 0.12), (-0.45, -0.33), (0.33, 0.45), (HALF - 0.12, HALF)):
            part((low, y0, 1.02), (high, y1, 1.98), "train", 0.008)
        for low, high in ((-HALF + 0.12, -0.45), (-0.33, 0.33), (0.45, HALF - 0.12)):
            middle = (y0 + y1) / 2
            glass.quad([(low, middle, 1.02), (high, middle, 1.02), (high, middle, 1.98), (low, middle, 1.98)], "glass")
        for x in (-0.98, 0.98):
            b.tube((x, y, 0.62), (x, y + out * 0.05, 0.62), 0.13, "steel", segments=20)
        part((-1.24, min(y, y + out * 0.1), 0.05), (1.24, max(y, y + out * 0.1), 0.24), "rust", 0.01)
        part((-0.16, min(y - out * 0.1, y + out * 0.3), -0.3), (0.16, max(y - out * 0.1, y + out * 0.3), -0.05), "train_dark", 0.02)
    # The bellows to the next carriage.
    part((-0.62, LENGTH, 0.12), (0.62, LENGTH + 0.6, 2.2), "rubber", 0.02)

    # Curved roof with its vents.
    profile = [(HALF + 0.02, 2.44), (HALF - 0.02, 2.62), (HALF - 0.2, 2.8), (HALF - 0.6, 2.93), (0, 2.98)]
    profile += [(-x, z) for x, z in reversed(profile[:-1])]
    bm = bmesh.new()
    rings = [[bm.verts.new((x, y, z)) for x, z in profile] for y in (-0.03, LENGTH + 0.03)]
    for i in range(len(profile) - 1):
        bm.faces.new((rings[0][i], rings[1][i], rings[1][i + 1], rings[0][i + 1]))
    for ring in rings:
        bm.faces.new(ring)
    b.add(bm, "train", smooth=True)
    for y in (3, 8, 13):
        part((-0.5, y - 0.8, 2.95), (0.5, y + 0.8, 3.12), "train_dark", 0.03)

    # Inside: floor, ceiling with two rows of tubes, and poles.
    part((-HALF + WALL, WALL, -0.02), (HALF - WALL, LENGTH - WALL, 0.03), "train_dark")
    part((-HALF + WALL, WALL, 2.42), (HALF - WALL, LENGTH - WALL, 2.46), "interior")
    for x in (-0.62, 0.62):
        for y0 in (0.6, 5.7, 10.8):
            part((x - 0.075, y0, 2.385), (x + 0.075, y0 + 4.6, 2.42), "tube_train")
    for y in (2.2, 3.5, 7.35, 8.65, 12.5, 13.8):
        for x in (-0.55, 0.55):
            b.tube((x, y, 0.03), (x, y, 2.42), 0.018, "yellow", segments=8)

    # Running gear.
    part((-1.1, 0.4, -0.3), (1.1, LENGTH - 0.4, -0.02), "train_dark")
    for y in (2.6, 13.4):
        for dy in (-0.85, 0.85):
            for x in (-0.7525, 0.7525):
                b.tube((x - 0.065, y + dy, 0.03), (x + 0.065, y + dy, 0.03), 0.36, "rust", segments=20)
        for x in (-0.95, 0.95):
            part((x - 0.06, y - 1.25, -0.16), (x + 0.06, y + 1.25, 0.0), "train_dark", 0.02)

    # The name of the line on the side, above a window.
    a, z = WINDOWS[2]
    b.quad([(HALF + 0.008, a + 0.25, 2.09), (HALF + 0.008, z - 0.25, 2.09), (HALF + 0.008, z - 0.25, 2.23), (HALF + 0.008, a + 0.25, 2.23)], "signs", SIGNS["destination"])

    for side, a, z, low, high, x in panes:
        corners = [(x, a, low), (x, z, low), (x, z, high), (x, a, high)]
        glass.quad(corners, "glass", (a / LENGTH, 1 - high / 3, z / LENGTH, 1 - low / 3))


def bake(obj):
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
    scene.world = bpy.data.worlds.new("Around")
    scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes["Background"].inputs[0]
    lamps = []
    for x in (-0.62, 0.62):
        for y0 in (0.6, 5.7, 10.8):
            data = bpy.data.lights.new("inside", "AREA")
            data.shape = "RECTANGLE"
            data.size, data.size_y, data.energy = 0.15, 4.6, 70
            lamp = bpy.data.objects.new("inside", data)
            lamp.location = (x, y0 + 2.3, 2.375)
            scene.collection.objects.link(lamp)
            lamps.append(lamp)
    # The crowd keeps the light off the lower half of the walls and the floor.
    data = bpy.data.meshes.new("crowd")
    data.from_pydata([(-1.1, 0.3, 1.25), (1.1, 0.3, 1.25), (1.1, 15.7, 1.25), (-1.1, 15.7, 1.25)], [], [(0, 1, 2, 3)])
    data.materials.append(station.material("tube_dead", (0.12, 0.09, 0.07)))
    crowd = bpy.data.objects.new("crowd", data)
    scene.collection.objects.link(crowd)

    image = bpy.data.images.new("light", SIZE, SIZE, float_buffer=True, is_data=True)
    for slot in obj.material_slots:
        tree = slot.material.node_tree
        node = tree.nodes.new("ShaderNodeTexImage")
        node.name, node.image = "Bake", image
        tree.nodes.active = node
    settings = scene.render.bake
    settings.use_pass_color = False
    only(obj)
    for sky_light, lit in ((0, True), (1, False)):
        sky.default_value = (sky_light, sky_light, sky_light, 1)
        for lamp in lamps:
            lamp.hide_render = not lit
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=True, margin=6)
        pixels = np.empty(SIZE * SIZE * 4, np.float32)
        image.pixels.foreach_get(pixels)
        light = pixels.reshape(SIZE, SIZE, 4)[::-1, :, 0]
        np.save(ROOT / "assets-source" / "station" / f"express_light_{'inside' if lit else 'outside'}.npy", light)
        print("BAKED", "inside" if lit else "outside", flush=True)
    for slot in obj.material_slots:
        nodes = slot.material.node_tree.nodes
        nodes.remove(nodes["Bake"])
    for o in [*lamps, crowd]:
        bpy.data.objects.remove(o)


# ---------------------------------------------------------------- those who are locked up in it

UP, AHEAD = Vector((0, 0, 1)), Vector((0, -1, 0))
# The pane, in front of someone who stands at the origin.
PANE = -0.33


def turn_bone(rig, name, axis, degrees):
    """Turns a bone and everything on it, around an axis of the room."""
    bone = rig.pose.bones[name]
    at = bone.matrix.translation.copy()
    bone.matrix = Matrix.Translation(at) @ Matrix.Rotation(math.radians(degrees), 4, axis) @ Matrix.Translation(-at) @ bone.matrix
    bpy.context.view_layer.update()


def reach(rig, s, wrist, palm, fingers, elbow):
    """Bends an arm until its wrist is at this place, and turns the hand."""
    forearm = rig.pose.bones[f"forearm_{s}"]
    goal = bpy.data.objects.new("goal", None)
    pole = bpy.data.objects.new("pole", None)
    for o, at in ((goal, wrist), (pole, elbow)):
        o.location = at
        bpy.context.scene.collection.objects.link(o)
    ik = forearm.constraints.new("IK")
    ik.target, ik.chain_count, ik.iterations = goal, 2, 200
    ik.use_tail = True
    # Tries which way round the pole has to be, because every arm was modelled differently.
    ik.pole_target = pole
    best = None
    for angle in range(-180, 180, 15):
        ik.pole_angle = math.radians(angle)
        bpy.context.view_layer.update()
        away = (forearm.matrix.translation - Vector(elbow)).length + 4 * (forearm.tail - Vector(wrist)).length
        if best is None or away < best[0]:
            best = (away, angle)
    ik.pole_angle = math.radians(best[1])
    bpy.context.view_layer.update()
    solved = {n: rig.pose.bones[n].matrix.copy() for n in (f"arm_{s}", f"forearm_{s}")}
    forearm.constraints.remove(ik)
    for n, m in solved.items():
        rig.pose.bones[n].matrix = m
        bpy.context.view_layer.update()
    for o in (goal, pole):
        bpy.data.objects.remove(o)
    # In the resting pose the arms hang down and out, with the palms towards the body.
    hand = rig.pose.bones[f"hand_{s}"]
    rest = rig.data.bones[f"hand_{s}"]
    down = (rest.tail_local - rest.head_local).normalized()
    side = 1 if s == "l" else -1
    inward = Vector((-side, 0, 0))
    inward = (inward - down * inward.dot(down)).normalized()
    fingers = Vector(fingers).normalized()
    palm = Vector(palm)
    palm = (palm - fingers * palm.dot(fingers)).normalized()
    frame = lambda a, b: Matrix((a, b, a.cross(b))).transposed()
    turn = frame(fingers, palm) @ frame(down, inward).transposed()
    at = hand.matrix.translation.copy()
    hand.matrix = Matrix.Translation(at) @ (turn @ rest.matrix_local.to_3x3()).to_4x4()
    bpy.context.view_layer.update()


def clear(rig):
    for bone in rig.pose.bones:
        bone.matrix_basis = Matrix()
    bpy.context.view_layer.update()


def poses(any_):
    """Three poses of one zombie. The wrists are a palm's thickness away from the pane."""
    flat = PANE + 0.028
    high_l, high_r = any_(1.5, 1.78), any_(1.42, 1.74)
    wide_l, wide_r = any_(0.2, 0.36), any_(0.2, 0.36)
    lean, tilt = any_(9, 14), any_(-14, 14)

    def spine(rig, bend, roll, yaw):
        for name in ("spine_1", "spine_2", "spine_3", "spine_4"):
            turn_bone(rig, name, "X", bend / 4)
            turn_bone(rig, name, "Y", roll / 4)
            turn_bone(rig, name, "Z", yaw / 4)

    def pressed(rig):
        spine(rig, lean, 0, 0)
        turn_bone(rig, "head", "Y", tilt)
        turn_bone(rig, "head", "X", -lean * 0.8)
        turn_bone(rig, "jaw", "X", any_(14, 26))
        reach(rig, "l", (wide_l, flat, high_l), (0, -1, 0), (0.12, 0, 1), (0.5, -0.05, 1.05))
        reach(rig, "r", (-wide_r, flat, high_r), (0, -1, 0), (-0.12, 0, 1), (-0.5, -0.05, 1.05))

    def raised(rig):
        spine(rig, -4, -5, 14)
        turn_bone(rig, "head", "X", -16)
        turn_bone(rig, "head", "Z", -10)
        turn_bone(rig, "jaw", "X", 34)
        reach(rig, "l", (wide_l + 0.03, flat, high_l - 0.06), (0, -1, 0), (0.3, 0, 1), (0.5, -0.05, 1.05))
        reach(rig, "r", (-wide_r - 0.02, flat + 0.3, min(1.84, high_r + 0.16)), (0, -1, -0.1), (-0.1, 0.25, 1), (-0.6, 0.15, 1.35))

    def sliding(rig):
        spine(rig, lean + 5, 7, -8)
        turn_bone(rig, "head", "Y", -tilt - 12)
        turn_bone(rig, "head", "Z", 24)
        turn_bone(rig, "head", "X", -lean)
        turn_bone(rig, "jaw", "X", 30)
        reach(rig, "l", (wide_l - 0.05, flat, high_l - 0.42), (0, -1, 0), (0.05, 0, 1), (0.5, 0.05, 0.85))
        reach(rig, "r", (-wide_r + 0.06, flat, high_r + 0.05), (0, -1, 0), (0.2, 0, 1), (-0.5, -0.05, 1.05))

    return pressed, raised, sliding


def build_crowd(kinds, triangles):
    made = []
    for kind in kinds:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(ROOT / "public" / "assets" / "zombies" / f"{kind}.glb"))
        new = [o for o in bpy.data.objects if o not in before]
        rig = next(o for o in new if o.type == "ARMATURE")
        rig.animation_data_clear()
        for outfit in "abc":
            obj = next(o for o in new if o.name.split(".")[0] == f"{kind}_{outfit}_1")
            shape = obj.copy()
            shape.data = obj.data.copy()
            shape.name = f"crowd_{kind}_{outfit}"
            bpy.context.scene.collection.objects.link(shape)
            shape.animation_data_clear()
            clear(rig)
            bm = bmesh.new()
            bm.from_mesh(shape.data)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, 0.62), plane_no=(0, 0, 1), clear_inner=True)
            bm.to_mesh(shape.data)
            bm.free()
            shape.data.attributes.remove(shape.data.attributes["custom_normal"]) if "custom_normal" in shape.data.attributes else None
            # Hands and faces keep more of their detail than clothes.
            fine = {g.index for g in shape.vertex_groups if g.name.startswith(("hand", "forearm", "head", "jaw", "eye", "word"))}
            melts = shape.vertex_groups.new(name="melts")
            for v in shape.data.vertices:
                share = sum(g.weight for g in v.groups if g.group in fine)
                melts.add([v.index], 1 - 0.86 * min(1, share), "REPLACE")
            shape.modifiers.clear()
            thin = shape.modifiers.new("thin", "DECIMATE")
            thin.ratio = min(1, triangles / sum(len(p.vertices) - 2 for p in shape.data.polygons))
            thin.vertex_group = "melts"
            only(shape)
            bpy.ops.object.modifier_apply(modifier="thin")
            shape.vertex_groups.remove(shape.vertex_groups["melts"])
            follow = shape.modifiers.new("rig", "ARMATURE")
            follow.object = rig
            shape.parent = None
            shape.matrix_world = Matrix()
            seed = random.Random(f"{kind}{outfit}")
            places = []
            for pose in poses(lambda a, z: seed.uniform(a, z)):
                clear(rig)
                pose(rig)
                posed = shape.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
                places.append(np.array([tuple(v.co) for v in posed.vertices], np.float32))
            shape.modifiers.clear()
            shape.vertex_groups.clear()
            shape.data.materials.clear()
            shape.data.vertices.foreach_set("co", places[0].ravel())
            shape.data.polygons.foreach_set("use_smooth", [True] * len(shape.data.polygons))
            shape.data.update()
            shape.shape_key_add(name="pressed")
            for name, place in zip(("raised", "sliding"), places[1:]):
                shape.shape_key_add(name=name).data.foreach_set("co", place.ravel())
            print("CROWD", shape.name, sum(len(p.vertices) - 2 for p in shape.data.polygons), "triangles", "front at", [round(float(p[:, 1].min()), 3) for p in places], "top", [round(float(p[:, 2].max()), 2) for p in places], flush=True)
            made.append(shape)
        for o in new:
            bpy.data.objects.remove(o)
    return made


def main():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    body, glass = Builder(), Builder()
    build_carriage(body, glass)
    carriage, panes = body.build("carriage"), glass.build("panes")
    station.unwrap(carriage)
    panes.hide_render = True
    bake(carriage)
    crowd = build_crowd(("walker", "runner"), 1900)

    only(carriage)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")
    parts = list(bpy.context.selected_objects)
    for piece in parts:
        piece.name = f"carriage__{piece.active_material.name}"
    only(*parts, panes, *crowd)
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / "express.glb"), use_selection=True, export_format="GLB", export_yup=True, export_apply=False,
        export_materials="EXPORT", export_animations=False, export_tangents=False, export_morph=True, export_morph_normal=True,
        export_skins=False, export_draco_mesh_compression_enable=False,
    )
    info = {"length": LENGTH, "half": HALF, "windows": WINDOWS, "doors": DOORS, "pane": -PANE, "crowd": [o.name for o in crowd]}
    (OUT / "express.json").write_text(json.dumps(info), encoding="utf-8")
    print("EXPORTED", (OUT / "express.glb").stat().st_size, "bytes", sum(len(p.data.polygons) for p in parts), "faces")
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "assets-source" / "station" / "express.blend"))


if __name__ == "__main__":
    main()
