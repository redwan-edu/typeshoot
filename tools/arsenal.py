"""Turns three downloaded models into the player's guns, and closes gloved hands around each of them.

Usage: tools/build_arsenal.sh, or for one weapon: blender -b --factory-startup -P tools/arsenal.py -- <weapon> [preview]
`arms` makes the arms and puts arsenal.json together, so it comes last. `preview` only takes pictures of the hands, in
assets-source/arsenal/build.

The originals are in assets-source/arsenal (see CREDITS.md). The arms come from a model of a knife and hold every gun.
Axes while building: x is right, y is forward along the barrel, z is up, in metres. The origin of a weapon is the
middle of the fist that holds it. Output: public/assets/weapon/<name>.glb, arms.glb and arsenal.json.
"""
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "assets-source" / "arsenal"
WORK = RAW / "build"
OUT = ROOT / "public" / "assets" / "weapon"
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
PREVIEW = "preview" in ARGS
NAMES = ["sniper", "blaster", "pistol", "arms"]
WANTED = [n for n in NAMES if n in ARGS] or NAMES

Z_UP = Vector((0, 0, 1))
FORWARD = Vector((0, 1, 0))


# ---------------------------------------------------------------- importing and shaping

def load(name):
    """Imports a model. Returns its meshes with everything about their place baked into the points."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(RAW / name / f"{name}.glb"))
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    meshes = []
    for o in [o for o in new if o.type == "MESH" and not o.name.startswith("Icosphere")]:
        world = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = Matrix()
        o.data = o.data.copy()
        o.data.transform(world)
        meshes.append(o)
    for o in new:
        if o not in meshes:
            bpy.data.objects.remove(o)
    return meshes


def only(*objects):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def join(objects, name):
    only(*objects)
    if len(objects) > 1:
        bpy.ops.object.join()
    objects[0].name = objects[0].data.name = name
    return objects[0]


def loose_parts(obj):
    """Lists the separate pieces of a mesh as sets of vertex numbers. Points in the same place belong together."""
    me = obj.data
    owner = list(range(len(me.vertices)))

    def root(i):
        while owner[i] != i:
            owner[i] = owner[owner[i]]
            i = owner[i]
        return i

    places = {}
    for v in me.vertices:
        key = tuple(round(c, 4) for c in v.co)
        if key in places:
            owner[root(v.index)] = root(places[key])
        else:
            places[key] = v.index
    for p in me.polygons:
        for v in p.vertices[1:]:
            owner[root(v)] = root(p.vertices[0])
    groups = {}
    for v in me.vertices:
        groups.setdefault(root(v.index), []).append(v.index)
    return list(groups.values())


def drop_points(obj, doomed):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.verts[i] for i in doomed], context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()


def simplify(obj, triangles):
    count = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    if count <= triangles:
        return
    m = obj.modifiers.new("less", "DECIMATE")
    m.ratio = triangles / count
    only(obj)
    bpy.ops.object.modifier_apply(modifier=m.name)


def points_of(obj):
    out = np.empty(len(obj.data.vertices) * 3)
    obj.data.vertices.foreach_get("co", out)
    return out.reshape(-1, 3)


def plain(name, colour, metallic, roughness, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    s = m.node_tree.nodes["Principled BSDF"].inputs
    s["Base Color"].default_value = (*colour, 1)
    s["Metallic"].default_value = metallic
    s["Roughness"].default_value = roughness
    s["Alpha"].default_value = alpha
    if alpha < 1:
        m.surface_render_method = "BLENDED"
    return m


def opaque(obj):
    """Some models are marked see-through as a whole."""
    for m in obj.data.materials:
        s = m.node_tree.nodes["Principled BSDF"].inputs
        for name in ("Alpha", "Transmission Weight"):
            for link in list(s[name].links):
                m.node_tree.links.remove(link)
        s["Alpha"].default_value, s["Transmission Weight"].default_value = 1, 0
        m.surface_render_method = "DITHERED"


def shrink_pictures(obj, size):
    for m in obj.data.materials:
        for n in m.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image and max(n.image.size) > size:
                w, h = n.image.size
                n.image.scale(size * w // max(w, h), size * h // max(w, h))


# ---------------------------------------------------------------- one picture for many materials

def bake_together(obj, size, name):
    """Gives a model with many materials one material with one set of pictures."""
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "OPTIX"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = d.type == "OPTIX"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 8
    me = obj.data
    old = me.uv_layers.active.name
    for layer in me.uv_layers:
        layer.active_render = layer.name == old
    me.uv_layers.new(name="together")
    me.uv_layers.active = me.uv_layers["together"]
    only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.003, area_weight=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")

    def bake(kind, colour, prepare=None):
        image = bpy.data.images.new(f"{name}_{kind}", size, size, alpha=False, is_data=not colour)
        undo = []
        for m in me.materials:
            nodes, links = m.node_tree.nodes, m.node_tree.links
            target = nodes.new("ShaderNodeTexImage")
            target.image = image
            nodes.active = target
            undo.append((nodes, target))
            if prepare:
                shader = nodes["Principled BSDF"]
                out = next(n for n in nodes if n.type == "OUTPUT_MATERIAL")
                light = nodes.new("ShaderNodeEmission")
                source = shader.inputs[prepare]
                if source.links:
                    links.new(source.links[0].from_socket, light.inputs["Color"])
                else:
                    v = source.default_value
                    light.inputs["Color"].default_value = tuple(v) if hasattr(v, "__len__") else (v, v, v, 1)
                links.new(light.outputs[0], out.inputs["Surface"])
                undo.append((nodes, light, shader, out, links))
        bpy.ops.object.bake(type="EMIT" if prepare else "NORMAL", margin=6, use_clear=True)
        for entry in undo:
            if len(entry) == 5:
                nodes, light, shader, out, links = entry
                links.new(shader.outputs[0], out.inputs["Surface"])
            entry[0].remove(entry[1])
        return image

    colour, rough, metal, normal = bake("colour", True, "Base Color"), bake("rough", False, "Roughness"), bake("metal", False, "Metallic"), bake("normal", False)
    r, m = (np.array(i.pixels[:], np.float32).reshape(-1, 4) for i in (rough, metal))
    both = np.ones_like(r)
    both[:, 1], both[:, 2] = r[:, 0], m[:, 0]
    packed = bpy.data.images.new(f"{name}_orm", size, size, alpha=False, is_data=True)
    packed.pixels.foreach_set(both.ravel())
    packed.update()

    made = bpy.data.materials.new(name)
    made.use_nodes = True
    nodes, links = made.node_tree.nodes, made.node_tree.links
    shader = nodes["Principled BSDF"]

    def picture(image):
        n = nodes.new("ShaderNodeTexImage")
        n.image = image
        return n

    links.new(picture(colour).outputs[0], shader.inputs["Base Color"])
    split = nodes.new("ShaderNodeSeparateColor")
    links.new(picture(packed).outputs[0], split.inputs[0])
    links.new(split.outputs["Green"], shader.inputs["Roughness"])
    links.new(split.outputs["Blue"], shader.inputs["Metallic"])
    bumps = nodes.new("ShaderNodeNormalMap")
    bumps.uv_map = "together"
    links.new(picture(normal).outputs[0], bumps.inputs["Color"])
    links.new(bumps.outputs[0], shader.inputs["Normal"])
    me.materials.clear()
    me.materials.append(made)
    me.polygons.foreach_set("material_index", [0] * len(me.polygons))
    for layer in [l.name for l in me.uv_layers if l.name != "together"]:
        me.uv_layers.remove(me.uv_layers[layer])
    me.uv_layers["together"].active_render = True


# ---------------------------------------------------------------- the scope

class Shapes:
    """Collects simple round and square shapes in one mesh with a few materials."""

    def __init__(self):
        self.bm = bmesh.new()
        self.materials = []

    def slot(self, material):
        if material not in self.materials:
            self.materials.append(material)
        return self.materials.index(material)

    def lathe(self, profile, material, at, segments=48, closed=True, smooth=True):
        """Turns (radius, distance) points around the y axis, starting at `at`."""
        rings = [[self.bm.verts.new((at[0] + r * math.cos(a), at[1] + y, at[2] + r * math.sin(a))) for a in np.linspace(0, 2 * math.pi, segments, endpoint=False)] for r, y in profile]
        faces = []
        for low, high in zip(rings, rings[1:]):
            for i in range(segments):
                j = (i + 1) % segments
                faces.append(self.bm.faces.new((low[i], high[i], high[j], low[j])))
        if closed:
            faces.append(self.bm.faces.new(rings[0]))
            faces.append(self.bm.faces.new(list(reversed(rings[-1]))))
        for f in faces:
            f.material_index, f.smooth = self.slot(material), smooth
        return faces

    def knob(self, at, direction, profile, material, segments=32):
        """The same, along any direction."""
        faces = self.lathe(profile, material, (0, 0, 0), segments)
        turn = FORWARD.rotation_difference(Vector(direction)).to_matrix().to_4x4()
        verts = {v for f in faces for v in f.verts}
        bmesh.ops.transform(self.bm, matrix=Matrix.Translation(at) @ turn, verts=list(verts))

    def box(self, at, size, material, bevel=0.001, turn=(0, 0, 0)):
        made = bmesh.ops.create_cube(self.bm, size=1, matrix=Matrix.LocRotScale(Vector(at), Euler(turn), Vector(size)))
        faces = {f for v in made["verts"] for f in v.link_faces}
        for f in faces:
            f.material_index = self.slot(material)
        if bevel:
            edges = list({e for f in faces for e in f.edges})
            bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=2, affect="EDGES", profile=0.5, material=self.slot(material))

    def plate(self, corners, material):
        """A flat picture. Corners run from bottom left, against the clock."""
        uv = self.bm.loops.layers.uv.verify()
        f = self.bm.faces.new([self.bm.verts.new(c) for c in corners])
        f.material_index = self.slot(material)
        for loop, at in zip(f.loops, ((0, 1), (1, 1), (1, 0), (0, 0))):
            loop[uv].uv = at

    def build(self, name, origin=None):
        """With an origin, the part turns and moves around that point in the game."""
        if origin is not None:
            bmesh.ops.translate(self.bm, verts=self.bm.verts, vec=-Vector(origin))
        bmesh.ops.recalc_face_normals(self.bm, faces=[f for f in self.bm.faces if len(f.verts) != 4 or f.calc_area() > 0])
        me = bpy.data.meshes.new(name)
        self.bm.to_mesh(me)
        self.bm.free()
        for m in self.materials:
            me.materials.append(m)
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        only(o)
        bpy.ops.object.shade_auto_smooth(angle=math.radians(35))
        if origin is not None:
            o.location = origin
        return o


# The sniper's scope, in metres: height of its axis above the rail, inner radius at the eye and at the front, and length.
SCOPE = {"rise": 0.047, "eye": 0.0185, "front": 0.0262, "long": 0.335}


def build_scope(rail, back, x=0.0):
    """A long scope on two rings. `rail` is the height of the rail, `back` where the eyepiece begins."""
    metal = plain("scope_metal", (0.028, 0.03, 0.033), 0.85, 0.42)
    rubber = plain("scope_rubber", (0.012, 0.012, 0.013), 0.0, 0.8)
    steel = plain("scope_steel", (0.32, 0.32, 0.33), 1.0, 0.35)
    glass = plain("scope_glass", (0.25, 0.5, 0.6), 0.0, 0.05, 0.12)
    mark = plain("reticle", (0.9, 0.05, 0.03), 0.0, 0.5, 0.99)
    z, e, f, n = rail + SCOPE["rise"], SCOPE["eye"], SCOPE["front"], SCOPE["long"]
    s = Shapes()
    at = (x, back, z)
    # One tube, outside and inside: eyepiece, zoom ring, tube, turret block, tube, bell and sunshade.
    outside = [(e + 0.0006, 0), (e + 0.0042, 0.0012), (e + 0.0042, 0.030), (e + 0.0032, 0.033), (e + 0.0032, 0.047), (e + 0.0046, 0.049), (e + 0.0046, 0.064), (e + 0.003, 0.066), (0.0172, 0.078),
               (0.0172, 0.232), (0.0185, 0.240), (f + 0.0028, 0.268), (f + 0.0036, 0.272), (f + 0.0036, 0.300), (f + 0.0026, 0.302), (f + 0.0026, n - 0.001), (f + 0.0014, n)]
    inside = [(f, n), (f, 0.292), (f - 0.0008, 0.291), (0.0155, 0.232), (0.0155, 0.078), (e, 0.040), (e, 0.0015), (e + 0.0006, 0)]
    s.lathe(outside + inside, metal, at, 56, closed=False)
    s.lathe([(e + 0.0044, 0.0022), (e + 0.0058, 0.0032), (e + 0.0058, 0.0105), (e + 0.0044, 0.0115)], rubber, at, 56, closed=False)
    s.lathe([(e + 0.0010, -0.0062), (e + 0.0058, -0.0052), (e + 0.0060, 0.0030), (e + 0.0042, 0.0034), (e + 0.0006, 0.0006), (e + 0.0010, -0.0062)], rubber, at, 56, closed=False)
    for i in range(24):  # ribs on the zoom ring
        a = i / 24 * 2 * math.pi
        r = e + 0.0048
        s.box((x + r * math.cos(a), back + 0.0565, z + r * math.sin(a)), (0.0014, 0.012, 0.0022), rubber, 0.0003, (0, -a, 0))
    # A thicker ring with three drums. It must stay open inside: you look through it.
    s.lathe([(0.0168, 0.128), (0.0192, 0.1325), (0.0206, 0.137), (0.0208, 0.152), (0.0206, 0.167), (0.0192, 0.1715), (0.0168, 0.176)], metal, at, 56, closed=False)
    drum = [(0.0118, 0), (0.0118, 0.003), (0.0108, 0.0036), (0.0128, 0.0046), (0.0128, 0.0172), (0.0118, 0.0186), (0.0062, 0.0188)]
    for where, way in (((x, back + 0.152, z + 0.0185), (0, 0, 1)), ((x + 0.0185, back + 0.152, z), (1, 0, 0)), ((x - 0.0185, back + 0.152, z), (-1, 0, 0))):
        s.knob(where, way, drum, metal)
        s.knob(Vector(where) + Vector(way) * 0.0186, way, [(0.0042, 0), (0.0042, 0.0012), (0.0030, 0.0018)], steel, 20)
    # Rings and the feet that clamp them to the rail.
    for y in (0.098, 0.212):
        s.lathe([(0.0174, y - 0.009), (0.0214, y - 0.0082), (0.0214, y + 0.0082), (0.0174, y + 0.009)], metal, at, 48, closed=False)
        foot = z - rail - 0.017
        s.box((x, back + y, rail + foot / 2), (0.022, 0.0165, foot + 0.004), metal, 0.002)
        s.box((x, back + y, rail + 0.002), (0.033, 0.021, 0.010), metal, 0.002)
        for side in (-1, 1):
            s.box((x + side * 0.0222, back + y, z), (0.0055, 0.0145, 0.0125), metal, 0.0012)
            s.knob((x + side * 0.0222, back + y, z + 0.006), (0, 0, 1), [(0.0024, 0), (0.0024, 0.0014), (0.0016, 0.0018)], steel, 12)
        s.knob((x + 0.0165, back + y, rail + 0.002), (1, 0, 0), [(0.0046, 0), (0.0046, 0.0052), (0.0036, 0.006)], steel, 6)
    # Glass at both ends. The lines float in the middle.
    s.lathe([(f, 0.294), (f * 0.7, 0.2958), (f * 0.35, 0.2968), (0.0004, 0.2972)], glass, at, 40, closed=False)
    s.lathe([(e, 0.0085), (e * 0.6, 0.0072), (0.0004, 0.0066)], glass, at, 40, closed=False)
    r = 0.0152
    s.plate([(x - r, back + 0.1, z - r), (x + r, back + 0.1, z - r), (x + r, back + 0.1, z + r), (x - r, back + 0.1, z + r)], mark)
    return s.build("scope"), z


# ---------------------------------------------------------------- the arms

R_FINGERS = {
    "index": ["R_point1_032", "R_point2_033", "R_point3_034"],
    "middle": ["R_middle1_036", "R_middle2_037", "R_middle3_038"],
    "ring": ["R_ring1_041", "R_ring2_042", "R_ring3_043"],
    "pinky": ["R_pink1_045", "R_pink2_046", "R_pink3_047"],
    "thumb": ["R_thumb1_028", "R_thumb2_029", "R_thumb3_030"],
}
WRIST, PALM = "R_wrist_027", "R_palm_040"
ARM_BONES = ["L_arm_02", "L_elbow_03", "L_wrist_04", "R_arm_025", "R_elbow_026", "R_wrist_027"]
# From the model's centimetres, facing backwards, to metres facing forwards.
TURN = Matrix.Scale(0.01, 4) @ Matrix.Rotation(math.pi, 4, "Z")


def rigid(m):
    """The same place and direction, without size."""
    loc, rot, _ = m.decompose()
    return Matrix.LocRotScale(loc, rot, None)


class Arms:
    """Both gloved arms with their skeleton. The knife that came with them only shows how the fist closes."""

    def __init__(self):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(RAW / "knife" / "knife.glb"))
        new = [o for o in bpy.data.objects if o not in before]
        self.rig = next(o for o in new if o.type == "ARMATURE")
        self.skin = next(o for o in new if o.type == "MESH" and o.vertex_groups)
        knife = next(o for o in new if o.type == "MESH" and "knife" in o.name)
        scene = bpy.context.scene
        scene.frame_set(0)
        bpy.context.view_layer.update()
        world = TURN @ self.rig.matrix_world
        bones = self.rig.data.bones
        self.names = [b.name for b in bones]
        self.parent = {b.name: b.parent.name if b.parent else None for b in bones}
        self.rest = {b.name: rigid(world @ b.matrix_local) for b in bones}
        self.grip = {b.name: rigid(world @ self.rig.pose.bones[b.name].matrix) for b in bones}
        # The knife, seen from the wrist that holds it.
        self.knife = knife
        self.knife_place = self.grip[WRIST].inverted() @ TURN @ knife.matrix_world
        knife.parent = None
        knife.matrix_world = Matrix()

        me = self.skin.data
        self.skin_place = TURN @ self.skin.matrix_world
        pts = points_of(self.skin)
        m = np.array(self.skin_place)
        self.points = pts @ m[:3, :3].T + m[:3, 3]
        groups = {g.index: g.name for g in self.skin.vertex_groups}
        index = {n: i for i, n in enumerate(self.names)}
        self.weights = np.zeros((len(pts), len(self.names)))
        for v in me.vertices:
            for g in v.groups:
                if groups[g.group] in index:
                    self.weights[v.index, index[groups[g.group]]] = g.weight
        self.weights /= np.maximum(self.weights.sum(axis=1, keepdims=True), 1e-6)
        self.index = index
        self.main = self.weights.argmax(axis=1)
        self.hand = np.nonzero(np.isin(self.main, [index[n] for f in R_FINGERS.values() for n in f] + [index[WRIST], index[PALM]]))[0]
        # How far each finger joint turns from open to closed around the knife.
        self.open = {n: self.local(self.rest, n).to_quaternion() for n in self.names if self.parent[n]}
        self.shut = {n: self.local(self.grip, n).to_quaternion() for n in self.names if self.parent[n]}

    def local(self, pose, name):
        return pose[self.parent[name]].inverted() @ pose[name]

    def bend(self, name, t):
        """0 is an open hand, 1 the grip around the knife. Beyond 1 it closes further."""
        axis, angle = (self.open[name].inverted() @ self.shut[name]).to_axis_angle()
        if angle > math.pi:
            axis, angle = -axis, 2 * math.pi - angle
        return self.open[name] @ Quaternion(axis, angle * t)

    def posed(self, wrist, turns):
        """All right hand bones for a place of the wrist and turns of the fingers."""
        pose = {WRIST: wrist}
        for name in [PALM] + [n for f in R_FINGERS.values() for n in f]:
            joint = self.local(self.rest, name)
            pose[name] = pose[self.parent[name]] @ Matrix.LocRotScale(joint.to_translation(), turns.get(name, self.shut[name]), None)
        return pose

    def shape(self, pose, which):
        """Where points of the glove end up."""
        out = np.zeros((len(which), 3))
        total = np.zeros((len(which), 1))
        for name, m in pose.items():
            w = self.weights[which, self.index[name]][:, None]
            if not w.any():
                continue
            t = np.array(m @ self.rest[name].inverted())
            out += w * (self.points[which] @ t[:3, :3].T + t[:3, 3])
            total += w
        return out / np.maximum(total, 1e-6)

    def of(self, *names):
        """Points that mostly follow these bones."""
        return self.hand[np.isin(self.main[self.hand], [self.index[n] for n in names])]


class Lump:
    """A closed, bulging shape around some points of a weapon, so "inside" always has a clear meaning."""

    def __init__(self, points):
        bm = bmesh.new()
        for p in points:
            bm.verts.new(p)
        bmesh.ops.convex_hull(bm, input=bm.verts)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bm.normal_update()
        middle = points.mean(axis=0)
        planes = []
        for f in bm.faces:
            n = np.array(f.normal)
            d = n @ np.array(f.verts[0].co)
            planes.append((*n, d) if n @ middle < d else (*-n, -d))
        self.planes = np.array(planes)
        bm.free()

    def mirrored(self):
        other = object.__new__(Lump)
        other.planes = self.planes * (-1, 1, 1, 1)
        return other

    def depth(self, points):
        """How deep each point is inside. Negative outside."""
        return (self.planes[:, 3][None] - points @ self.planes[:, :3].T).min(axis=1)


def deepest(lumps, points):
    return max(l.depth(points).max() for l in lumps)


def close_finger(arms, wrist, turns, finger, lumps, most=1.45, skin=0.0012, start=0.0, step=0.03):
    """Bends a finger until it lies against the weapon, joint by joint from the palm outwards."""
    names = R_FINGERS[finger]
    bends = [start] * 3
    free = {0, 1, 2}
    for n, t in zip(names, bends):
        turns[n] = arms.bend(n, t)
    while free:
        for j in sorted(free):
            bends[j] += step
            turns[names[j]] = arms.bend(names[j], bends[j])
            pts = arms.shape(arms.posed(wrist, turns), arms.of(*names[j:]))
            if deepest(lumps, pts) > skin or bends[j] > most:
                bends[j] -= step
                turns[names[j]] = arms.bend(names[j], bends[j])
                own = arms.shape(arms.posed(wrist, turns), arms.of(names[j]))
                # This joint is done. So are those before it, once a part of the finger rests on the weapon.
                free -= {j} if deepest(lumps, own) < -0.002 and bends[j] < most else set(range(j + 1))
    return [round(b, 2) for b in bends]


def find_wrist(arms, wrist, weapon, seed=2, tries=260):
    """
    Looks for the place of the wrist where the palm lies on the grip, three fingers close around it and the index finger
    is level with the trigger. Starts from a rough guess.
    """
    rng = np.random.default_rng(seed)
    grip, lumps = weapon["lumps"][:1], weapon["lumps"]
    palm = arms.of(WRIST, PALM, R_FINGERS["thumb"][0])[::2]
    left = weapon["left"]
    knuckle = R_FINGERS["index"][0]
    straight = {n: arms.bend(n, 0.35) for f in R_FINGERS.values() for n in f}

    def placed(v):
        return Matrix.Translation(Vector(v[:3]) * 0.001) @ wrist @ Euler([math.radians(a) for a in v[3:]]).to_matrix().to_4x4()

    def cost(v, step=0.09):
        w = placed(v)
        pose = arms.posed(w, straight)
        pts = arms.shape(pose, palm)
        d = np.maximum.reduce([l.depth(pts) for l in lumps]) * 1000
        near = np.sort(-grip[0].depth(pts) * 1000)[: len(pts) // 5]
        c = 5 * max(0, d.max() - 2.5) + 0.8 * np.clip(near, 0, None).mean()
        base = pose[knuckle].to_translation()
        c += 0.7 * max(0, abs(base.z - weapon["trigger"].z) * 1000 - 9)
        c += 0.12 * np.abs(v[3:]).sum() + 0.02 * np.abs(v[:3]).sum()
        if c > best[1]:
            return c
        turns = {}
        for finger in ("middle", "ring", "pinky"):
            names = R_FINGERS[finger]
            bends = close_finger(arms, w, turns, finger, lumps, start=-0.15, step=step)
            posed = arms.posed(w, turns)
            whole, tip = (arms.shape(posed, arms.of(*n)) for n in (names, names[2:]))
            c += 4 * max(0, deepest(lumps, whole) * 1000 - 2.5) + 0.5 * max(0, -deepest(grip, tip) * 1000 - 0.5)
            # The end of the finger comes round to the left side.
            c += 0.45 * max(0, (tip[:, 0].mean() - left) * 1000 + 2)
            c += 5 * (max(bends) > 1.35)
        return c

    best = (np.zeros(6), 1e9)
    best = (best[0], cost(best[0]))
    size = np.array([10, 14, 16, 10, 10, 14.0])
    for i in range(tries):
        v = best[0] + rng.normal(0, 1, 6) * size * (1.0 if i < tries * 0.4 else 0.35 if i < tries * 0.75 else 0.12)
        v[3:] = np.clip(v[3:], -28, 28)
        c = cost(v)
        if c < best[1]:
            best = (v, c)
    return placed(best[0]), [round(float(x), 1) for x in (*best[0], best[1])]


def reach(arms, wrist, turns, finger, target, lumps, seed=1, spread=0.25, pull=None):
    """Finds the turns that bring the end of a finger to `target` without going through the weapon."""
    names = R_FINGERS[finger]
    rng = np.random.default_rng(seed)
    tip, all_of = arms.of(names[2]), arms.of(*names)
    side = Vector((0, 0, 1))

    def cost(v):
        for n, t in zip(names, v[:3]):
            turns[n] = arms.bend(n, t)
        turns[names[0]] = turns[names[0]] @ Quaternion(side, v[3])
        pose = arms.posed(wrist, turns)
        pts = arms.shape(pose, all_of)
        ends = arms.shape(pose, tip)
        far = np.linalg.norm(ends.mean(axis=0) - np.array(target))
        inside = max(0.0, deepest(lumps, pts) - 0.0015)
        return far + inside * 6 + 0.002 * abs(v[3]) + 0.0025 * np.abs(np.diff(v[:3])).sum() + 0.02 * np.clip(-v[:3] - 0.25, 0, None).sum() + 0.02 * np.clip(v[:3] - 1.3, 0, None).sum()

    best, least = None, 9
    for _ in range(160):
        v = np.array([*rng.uniform(-0.2, 1.1, 3), rng.uniform(-spread, spread)])
        c = cost(v)
        if c < least:
            best, least = v, c
    step = 0.2
    for i in range(260):
        v = best + rng.normal(0, step, 4) * (1, 1, 1, spread)
        v[3] = np.clip(v[3], -spread, spread)
        c = cost(v)
        if c < least:
            best, least = v, c
        elif i % 40 == 39:
            step *= 0.6
    cost(best)
    return [round(float(x), 2) for x in best], round(float(least) * 1000, 1)


# ---------------------------------------------------------------- the left hand

def flip(m):
    """The mirror image of a place, left for right. The left arm is an exact mirror image of the right one."""
    s = Matrix.Diagonal((-1, 1, 1, 1))
    return s @ m @ s


def left_name(arms, name):
    """`R_point1_032` is called `L_point1_00` on the other side."""
    stem = "L" + name[1:name.rindex("_") + 1]
    return next(n for n in arms.names if n.startswith(stem))


def check_mirror(arms):
    worst = 0
    for name in [WRIST, PALM] + [n for f in R_FINGERS.values() for n in f]:
        a, b = flip(arms.rest[name]), arms.rest[left_name(arms, name)]
        worst = max(worst, (a.to_translation() - b.to_translation()).length * 1000, math.degrees(a.to_quaternion().rotation_difference(b.to_quaternion()).angle) % 360)
    print("HELD mirror: the left hand differs by at most", round(worst, 2), "mm or degrees")
    assert worst < 3


def support(arms, weapon, held, wrist, turns):
    """
    Lays the left hand on a gun. All of it happens in a mirror: there the left hand is a right one, and everything that
    works for the right hand works here too. Returns the wrist and fingers of the mirrored hand.
    """
    way = weapon["support"]
    lumps = [l.mirrored() for l in way["lumps"]]
    if way.get("over"):
        # It closes over the fingers of the right hand.
        pose = arms.posed(wrist, turns)
        for finger, names in R_FINGERS.items():
            for joints in (names[:2], names[2:]):
                pts = arms.shape(pose, arms.of(*joints))
                if len(pts) > 8:
                    lumps.append(Lump(pts * (-1, 1, 1)))
    grip = lumps if way.get("over") else lumps[:1]
    mirror = lambda v: Vector((-v[0], v[1], v[2]))
    middle, up, palm_to = mirror(way["at"]), mirror(way["thumb_side"]).normalized(), mirror(way["palm"]).normalized()
    palm_to = (palm_to - up * palm_to.dot(up)).normalized()
    elbow = mirror(way["elbow"])
    # The fist, seen from its own wrist, as in `hold`.
    axis = held["axis"].normalized()
    knuckles = (arms.rest[WRIST].inverted() @ arms.rest[R_FINGERS["middle"][0]]).to_translation()
    ahead = (knuckles - axis * knuckles.dot(axis)).normalized()
    fist = Matrix((ahead.cross(axis), ahead, axis)).transposed().to_4x4()
    fist.translation = held["held"]
    want = Matrix((-palm_to, up.cross(-palm_to), up)).transposed().to_4x4()
    want = Matrix.Rotation(math.radians(way["yaw"]), 4, palm_to) @ want
    want.translation = middle - palm_to * 0.05
    start = want @ fist.inverted()
    palm = arms.of(WRIST, PALM, R_FINGERS["thumb"][0])[::2]
    for _ in range(120):
        moved = Matrix.Translation(palm_to * 0.001) @ start
        if deepest(lumps, arms.shape(arms.posed(moved, {}), palm)) > 0.002:
            break
        start = moved
    forearm = (arms.rest[WRIST].inverted() @ arms.rest["R_elbow_026"]).to_translation().normalized()
    straight = {n: arms.bend(n, 0.3) for f in R_FINGERS.values() for n in f}

    def placed(v):
        turn = Matrix.Translation(middle) @ Euler([math.radians(a) for a in v[3:]]).to_matrix().to_4x4() @ Matrix.Translation(-middle)
        return Matrix.Translation(Vector(v[:3]) * 0.001) @ turn @ start

    def cost(v, step=0.09):
        w = placed(v)
        pts = arms.shape(arms.posed(w, straight), palm)
        d = np.maximum.reduce([l.depth(pts) for l in lumps]) * 1000
        near = np.sort(-np.maximum.reduce([l.depth(pts) for l in grip]) * 1000)[: len(pts) // 4]
        c = 5 * max(0, d.max() - 2.5) + 1.1 * np.clip(near, 0, None).mean()
        # The palm stays at the chosen part of the gun, and the forearm comes from where your elbow is.
        c += 0.12 * abs((Vector(pts.mean(axis=0)) - middle).dot(up)) * 1000
        to_elbow = (elbow - w.to_translation()).normalized()
        c += 0.35 * max(0, math.degrees((w.to_3x3() @ forearm).angle(to_elbow)) - 32)
        c += 0.05 * np.abs(v[3:]).sum() + 0.02 * np.abs(v[:3]).sum()
        if c > best[1]:
            return c
        bent = {}
        for finger in way["wraps"]:
            names = R_FINGERS[finger]
            bends = close_finger(arms, w, bent, finger, lumps, start=-0.15, step=step)
            posed = arms.posed(w, bent)
            whole, tip = (arms.shape(posed, arms.of(*n)) for n in (names, names[2:]))
            c += 4 * max(0, deepest(lumps, whole) * 1000 - 2.5) + 0.5 * max(0, -deepest(lumps, tip) * 1000 - 0.5)
            # The end of the finger comes round to the far side.
            c += 0.25 * max(0, (tip.mean(axis=0)[0] - way["round"]) * 1000)
            c += 4 * (max(bends) > 1.35)
        return c

    rng = np.random.default_rng(4)
    best = (np.zeros(6), 1e9)
    best = (best[0], cost(best[0]))
    size = np.array([14, 14, 14, 14, 14, 14.0])
    tries = 110 if way.get("over") else 320
    for i in range(tries):
        v = best[0] + rng.normal(0, 1, 6) * size * (1.0 if i < tries * 0.4 else 0.35 if i < tries * 0.75 else 0.12)
        v[3:] = np.clip(v[3:], -40, 40)
        c = cost(v)
        if c < best[1]:
            best = (v, c)
    left_wrist, bent = placed(best[0]), {}
    report = {"search": [round(float(x), 1) for x in (*best[0], best[1])]}
    for finger in ("index", "middle", "ring", "pinky"):
        report[finger] = close_finger(arms, left_wrist, bent, finger, lumps, start=-0.15)
    report["thumb"] = reach(arms, left_wrist, bent, "thumb", mirror(way["thumb"]), lumps, 5, 0.5)
    to_elbow = (elbow - left_wrist.to_translation()).normalized()
    report["wrist bends"] = round(math.degrees((left_wrist.to_3x3() @ forearm).angle(to_elbow)))
    return left_wrist, bent, report


# ---------------------------------------------------------------- the three guns

def pick(points, x=None, y=None, z=None):
    keep = np.ones(len(points), bool)
    for i, r in enumerate((x, y, z)):
        if r:
            keep &= (points[:, i] >= r[0]) & (points[:, i] <= r[1])
    return points[keep]


def place(objects, origin, scale, turn=Matrix()):
    """Puts the middle of the grip at the origin, facing forwards, in metres."""
    m = Matrix.Scale(scale, 4) @ turn.to_4x4() @ Matrix.Translation(-Vector(origin))
    for o in objects:
        o.data.transform(m)
    return m


def cartridge(s, at, long, radius, brass, copper):
    """One round, pointing forwards. `at` is the middle of its back end."""
    r = radius
    case = [(r * 0.8, 0), (r, 0.0012), (r, 0.0028), (r * 0.86, 0.0036), (r * 0.86, 0.0052), (r, 0.0064), (r * 0.94, long * 0.56), (r * 0.66, long * 0.64), (r * 0.64, long * 0.72)]
    s.lathe(case, brass, at, 24)
    s.lathe([(r * 0.62, long * 0.70), (r * 0.62, long * 0.76), (r * 0.52, long * 0.86), (r * 0.30, long * 0.95), (0.0004, long)], copper, at, 24)


def build_sniper_parts(gun):
    """The big rifle gets a well with a box magazine that comes out, and a bolt on the left that you can pull."""
    steel = plain("part_steel", (0.040, 0.042, 0.045), 0.9, 0.40)
    tin = plain("part_tin", (0.17, 0.175, 0.165), 0.75, 0.42)
    band = plain("part_band", (0.55, 0.27, 0.03), 0.1, 0.5)
    dark = plain("part_dark", (0.006, 0.006, 0.007), 0.2, 0.7)
    bright = plain("part_bright", (0.36, 0.36, 0.37), 1.0, 0.28)
    brass = plain("part_brass", (0.60, 0.36, 0.11), 1.0, 0.28)
    copper = plain("part_copper", (0.42, 0.17, 0.08), 1.0, 0.30)
    # The curved guard in front of the trigger makes room for the magazine.
    pts = points_of(gun)
    doomed = []
    for part in loose_parts(gun):
        low, high = pts[part].min(axis=0), pts[part].max(axis=0)
        if 0.14 < low[1] < 0.17 and high[1] > 0.6:
            doomed += [i for i in part if pts[i][1] < 0.334 and pts[i][2] < -0.012]
    drop_points(gun, doomed)
    y, wide, long = 0.222, 0.040, 0.130
    s = Shapes()
    s.box((0, 0.3335, -0.0165), (0.029, 0.008, 0.021), steel, 0.0015)
    for side in (-1, 1):
        s.box((side * (wide / 2 - 0.0025), y, -0.012), (0.005, long, 0.030), steel, 0.0014)
        s.box((side * (wide / 2 - 0.0012), y, -0.0255), (0.0062, long + 0.004, 0.0052), steel, 0.0016)
        for dy in (-0.045, 0.045):
            s.knob((side * wide / 2, y + dy, -0.008), (side, 0, 0), [(0.0034, 0), (0.0034, 0.0012), (0.0024, 0.0018)], bright, 6)
    for end in (-1, 1):
        s.box((0, y + end * (long / 2 - 0.003), -0.012), (wide, 0.006, 0.030), steel, 0.0014)
        s.box((0, y + end * (long / 2 - 0.0015), -0.0255), (wide + 0.001, 0.007, 0.0052), steel, 0.0016)
    s.box((0, y, -0.0165), (0.031, long - 0.010, 0.003), dark, 0)
    # The slot in which the bolt runs.
    s.box((-0.0252, 0.131, 0.074), (0.0024, 0.082, 0.0170), dark, 0.0008)
    for dz in (-0.0092, 0.0092):
        s.box((-0.0258, 0.131, 0.074 + dz), (0.0040, 0.088, 0.0026), steel, 0.0008)
    for dy in (-0.0425, 0.0425):
        s.box((-0.0258, 0.131 + dy, 0.074), (0.0040, 0.0030, 0.0200), steel, 0.0008)
    well = s.build("well")

    s = Shapes()
    s.box((0, y, -0.056), (0.0285, 0.112, 0.092), tin, 0.0026)
    s.box((0, y, -0.0785), (0.0290, 0.1125, 0.0090), band, 0.0012)
    s.box((0, y, -0.1055), (0.0350, 0.121, 0.0075), steel, 0.0022)
    s.box((0, y - 0.052, -0.098), (0.0315, 0.012, 0.010), steel, 0.0016)
    for side in (-1, 1):
        for z in (-0.041, -0.090):
            s.box((side * 0.0143, y, z), (0.0030, 0.100, 0.0034), tin, 0.0010)
        # Through these you see how many are left.
        for i in range(5):
            s.knob((side * 0.0136, y - 0.030, -0.0440 - i * 0.0072), (side, 0, 0), [(0.0032, 0), (0.0032, 0.0018), (0.0024, 0.0019), (0.0023, 0.0004)], bright, 16)
            s.knob((side * 0.0132, y - 0.030, -0.0440 - i * 0.0072), (side, 0, 0), [(0.0023, 0), (0.0023, 0.0015), (0.0001, 0.0018)], brass, 16)
        s.box((side * 0.0110, y - 0.012, -0.0085), (0.0040, 0.076, 0.0075), tin, 0.0012)
    cartridge(s, (0.0012, y - 0.054, -0.0050), 0.107, 0.0088, brass, copper)
    magazine = s.build("magazine", (0, y, -0.060))

    s = Shapes()
    axis = Vector((-0.0245, 0.160, 0.074))
    s.knob(axis + Vector((0, -0.030, 0)), (0, 1, 0), [(0.0040, 0), (0.0062, 0.0015), (0.0062, 0.0330), (0.0050, 0.0345)], bright, 28)
    way = Vector((-1, 0, -0.62)).normalized()
    s.knob(axis, way, [(0.0046, 0), (0.0040, 0.008), (0.0036, 0.026), (0.0046, 0.029)], steel, 20)
    ball = [(0.0088 * math.sin(a), 0.0088 - 0.0088 * math.cos(a)) for a in np.linspace(0.45, math.pi - 0.05, 12)]
    s.knob(axis + way * 0.027, way, ball, steel, 28)
    bolt = s.build("bolt", axis)

    s = Shapes()
    s.box((0, 0.1535, -0.0290), (0.018, 0.0045, 0.020), bright, 0.0014, (0.25, 0, 0))
    catch = s.build("catch", (0, 0.1535, -0.020))
    return [well, magazine, bolt, catch]


def make_sniper():
    parts = {o.name.split("_")[0]: o for o in load("peacemaker")}
    # The file holds two guns. This is the one with the long silencer. Its sights make room for the scope.
    for name in ("sayac.002", "Cube.064", "Cube.065", "Cube.063", "nisangah.001"):
        bpy.data.objects.remove(parts.pop(name))
    counter = parts.pop("sayac.001")
    scale, origin = 0.118, (-0.8905, -1.93, -0.36)
    for o in (*parts.values(), counter):
        opaque(o)
    m = place([*parts.values(), counter], origin, scale)
    gun = join(list(parts.values()), "gun")
    simplify(gun, 30000)
    shrink_pictures(gun, 2048)
    at = lambda y, z: m @ Vector((-0.8905, y, z))
    rail = at(0, 0.60).z
    scope, height = build_scope(rail, at(-1.98, 0).y)
    # The counter moves to the left, where you can see it. Its face becomes a display.
    pts = points_of(counter)
    low, high = pts.min(axis=0), pts.max(axis=0)
    bpy.data.objects.remove(counter)
    s = Shapes()
    dark = scope.data.materials[0]
    middle = Vector((-0.047, at(-1.55, 0).y, at(0, 0.36).z))
    turn = Matrix.LocRotScale(middle, Euler((math.radians(-16), 0, math.radians(-14))), None)
    s.box((0, 0.007, 0), (0.052, 0.014, 0.031), dark, 0.003)
    s.box((0.024, 0.012, 0), (0.018, 0.012, 0.016), dark, 0.002)
    w, h = 0.0225, 0.01125
    s.plate([(-w, -0.0006, -h), (w, -0.0006, -h), (w, -0.0006, h), (-w, -0.0006, h)], plain("screen", (0.05, 0.22, 0.12), 0, 0.2))
    bmesh.ops.transform(s.bm, matrix=turn, verts=s.bm.verts)
    screen = s.build("display")
    pts = points_of(gun)
    y0, z0 = at(-2.35, -0.72), at(-1.62, -0.06)
    lumps = [Lump(pick(pts, x=(-0.03, 0.03), y=(y0.y + 0.012, z0.y - 0.004), z=(y0.z + 0.01, z0.z))), Lump(pick(pts, y=(at(-2.2, 0).y, at(-1.0, 0).y), z=(at(0, 0.0).z, at(0, 0.45).z)))]
    front = [Lump(pick(pts, y=(0.27, 0.50), z=(-0.03, 0.12))), Lump(pick(pts, y=(0.18, 0.29), z=(-0.09, 0.12)))]
    left = {"lumps": front, "at": (-0.018, 0.375, 0.004), "thumb_side": (0, 1, 0), "palm": (0.62, 0, 0.78), "yaw": -34, "elbow": (-0.36, 0.0, -0.33),
            "thumb": (-0.026, 0.435, 0.064), "wraps": ("index", "middle", "ring", "pinky"), "round": -0.012}
    return {
        "support": left, "pull": (0, 0, -1), "objects": [gun, scope, screen, *build_sniper_parts(gun)], "lumps": lumps, "rake": -13, "trigger": at(-1.32, -0.13), "thumb": at(-1.60, -0.02) + Vector((-0.034, 0, 0)),
        "muzzle": at(5.97, 0.25), "sight": {"height": height, "back": at(-1.98, 0).y - 0.0062}, "vents": at(1.6, 0.45),
    }


def cloud(rng, size, cells, octaves=4):
    """Soft random patches from 0 to 1, the finest `octaves` times smaller than the coarsest."""
    out, total = np.zeros((size, size), np.float32), 0
    for o in range(octaves):
        n = min(size, cells * 2 ** o)
        grid = rng.random((n + 1, n + 1), np.float32)
        t = np.linspace(0, n, size, endpoint=False)
        i, f = t.astype(int), t - np.floor(t)
        f = (f * f * (3 - 2 * f)).astype(np.float32)
        rows = grid[i] * (1 - f)[:, None] + grid[i + 1] * f[:, None]
        out += (rows[:, i] * (1 - f) + rows[:, i + 1] * f) * 0.5 ** o
        total += 0.5 ** o
    return out / total


def age_laser(gun):
    """The laser rifle comes factory new, in light grey and yellow. This gives it dark steel, worn paint and a black cable."""
    nodes = gun.data.materials[0].node_tree.nodes
    shader = nodes["Principled BSDF"]
    colour = shader.inputs["Base Color"].links[0].from_node.image
    split = shader.inputs["Metallic"].links[0].from_node
    surface = split.inputs[0].links[0].from_node.image
    size = colour.size[0]
    read = lambda image: np.array(image.pixels[:], np.float32).reshape(size, size, 4)
    c, s = read(colour), read(surface)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    light = (r + g + b) / 3
    green = (g > r * 1.05) & (g > b * 1.15)
    yellow = (r - b > 0.33) & (g > 0.25)
    red = (r > 0.6) & (g < 0.25)
    wood = (r > g) & (g > b) & (r < 0.45) & (r - b > 0.05)
    # The cable has a strip of its own. Pictures start at the bottom here.
    up, along = np.mgrid[0:size, 0:size] / size
    cable = (along > 0.768) & (along < 0.812) & (up > 0.505) & ~wood
    steel = ~(green | yellow | red | wood | cable)

    rng = np.random.default_rng(7)
    broad, fine = cloud(rng, size, 9), cloud(rng, size, 70, 3)
    scratch = np.zeros((size, size), np.float32)
    for _ in range(2600):
        x, y, a, n = rng.integers(size), rng.integers(size), rng.uniform(0, math.pi), int(rng.exponential(22)) + 4
        t = np.arange(n)
        scratch[(y + t * math.sin(a)).astype(int) % size, (x + t * math.cos(a)).astype(int) % size] = rng.uniform(0.25, 1)
    # Paint chips off where it is touched, in patches with hard edges.
    chips = np.clip((broad * 0.55 + fine * 0.45 - 0.605) / 0.012, 0, 1)

    grey = np.clip(0.225 + (light - 0.53) * 1.25 + (broad - 0.5) * 0.10 + (fine - 0.5) * 0.05 + scratch * 0.10, 0.06, 0.55)
    bare = np.stack([grey * 0.97, grey, grey * 1.035], -1)
    out = bare.copy()
    rough = 0.40 + (broad - 0.5) * 0.35 + (fine - 0.5) * 0.18 - scratch * 0.08
    metal = np.full_like(rough, 0.92)

    def paint(where, tint, shine, chipped=1.0):
        worn = (chips * chipped + scratch * 0.5 * chipped).clip(0, 1)[where][:, None]
        shade = (0.78 + (broad[where] - 0.5) * 0.7 + (fine[where] - 0.5) * 0.35)[:, None]
        out[where] = np.array(tint) * shade * (1 - worn) + (bare[where] + 0.10) * worn
        rough[where] = (shine + (fine[where] - 0.5) * 0.25) * (1 - worn[:, 0]) + 0.38 * worn[:, 0]
        metal[where] = 0.9 * worn[:, 0]

    paint(green, (0.235, 0.255, 0.175), 0.58)
    paint(yellow, (0.56, 0.40, 0.13), 0.55)
    paint(red, (0.42, 0.07, 0.045), 0.5)
    paint(wood, (0.20, 0.125, 0.08), 0.52, 0.0)
    paint(cable, (0.062, 0.06, 0.06), 0.62, 0.0)
    # Dirt gathers in patches.
    dirt = np.clip((cloud(rng, size, 6) - 0.52) * 3.2, 0, 0.55)[..., None]
    out = out * (1 - dirt) + np.array((0.085, 0.07, 0.05)) * dirt
    c[..., :3] = out.clip(0, 1)
    s[..., 1], s[..., 2] = (rough + dirt[..., 0] * 0.35).clip(0.2, 1), metal * (1 - dirt[..., 0])
    for image, data in ((colour, c), (surface, s)):
        image.pixels.foreach_set(data.astype(np.float32).ravel())
        image.update()
        image.pack()


def build_laser_parts(at, scale, pts):
    """
    What the laser rifle gets on top: an energy cell you can look into and take out, vents under a lid that glow when it
    is hot, switches, rings that focus the lens, a bar of light that shows the charge, a reflex sight and a closed rear.
    """
    steel = plain("laser_steel", (0.045, 0.047, 0.05), 0.9, 0.36)
    black = plain("laser_black", (0.012, 0.012, 0.013), 0.3, 0.5)
    bright = plain("laser_bright", (0.30, 0.30, 0.31), 1.0, 0.32)
    drab = plain("laser_drab", (0.04, 0.047, 0.022), 0.0, 0.55)
    core = plain("laser_core", (0.9, 0.05, 0.02), 0.0, 0.5)
    hot = plain("laser_heat", (0.9, 0.2, 0.02), 0.0, 0.5)
    glass = plain("sight_glass", (0.6, 0.8, 0.85), 0, 0.05, 0.12)
    mark = plain("sight_mark", (0.9, 0.05, 0.03), 0, 0.5, 0.99)
    red = plain("laser_red", (0.42, 0.018, 0.010), 0.1, 0.42)
    amber = plain("laser_amber", (0.62, 0.27, 0.03), 0.1, 0.42)
    status = plain("status", (0.1, 0.9, 0.2), 0, 0.5)
    charge = plain("charge", (0.1, 0.8, 0.9), 0, 0.5, 0.99)
    moving = []

    # The energy cell, on the left at the top. Between two steel collars you look at what glows inside.
    s = Shapes()
    y0, z = at(-2.74, 0).y, at(0, 6.03).z
    x, r = -0.495 * scale, 0.42 * scale
    where = (x, y0, z)
    f = scale / 0.06
    # Its rear end, which you see most: a knob in a ring of light, and a thick rim.
    s.knob(where, (0, 1, 0), [(0.0002, 0.0015), (0.0078, 0.0022), (0.0092, 0.0040), (0.0092, 0.0150)], steel, 32)
    s.knob(where, (0, 1, 0), [(0.0092, 0.0105), (0.0182, 0.0105)], core, 40)
    s.knob(where, (0, 1, 0), [(0.0180, 0.0120), (0.0180, 0.0060), (0.0215, 0.0068), (r - 0.001, 0.0120), (r, 0.0180), (r, 0.0360)], steel, 40)
    for i in range(3):
        a = i / 3 * 2 * math.pi + 0.5
        s.box((x + 0.0136 * math.cos(a), y0 + 0.0090, z + 0.0136 * math.sin(a)), (0.0095, 0.0030, 0.0030), bright, 0.0006, (0, -a, 0))
    s.knob(where, (0, 1, 0), [(r - 0.0012, 0.036), (r - 0.0012, 0.044)], drab, 40)
    for y in (0.036, 0.044, 0.100):
        s.knob(where, (0, 1, 0), [(r - 0.002, y - 0.0005), (r + 0.0012, y + 0.0006), (r + 0.0012, y + 0.0036), (r - 0.002, y + 0.0047)], steel, 40)
    s.knob(where, (0, 1, 0), [(r - 0.005, 0.0470), (r - 0.005, 0.1005)], core, 40)
    for i in range(6):
        a = i / 6 * 2 * math.pi + 0.3
        s.box((x + (r - 0.0022) * math.cos(a), y0 + 0.074, z + (r - 0.0022) * math.sin(a)), (0.0034, 0.055, 0.0034), bright, 0.0008, (0, -a, 0))
    s.knob(where, (0, 1, 0), [(r - 0.001, 0.104), (r - 0.0025, 0.112), (0.0165, 0.1155), (0.0165, 0.1185), (0.0125, 0.1195)], steel, 40)
    s.knob(where, (0, 1, 0), [(0.0085, 0.119), (0.0085, 0.1215), (0.0070, 0.1225)], bright, 24)
    moving.append(s.build("cell", (x, y0 + 0.075, z)))

    # What it lies in: a socket in front, a clamp, and a dark bed with two contacts.
    s = Shapes()
    s.knob(where, (0, 1, 0), [(0.0150, 0.1195), (0.0178, 0.1205), (0.0178, 0.1265), (0.0135, 0.1285), (0.0135, 0.138), (0.0095, 0.1405)], steel, 40)
    s.knob(where, (0, 1, 0), [(0.0100, 0.1192), (0.0100, 0.1199)], core, 24)
    s.box((x * 0.62, y0 + 0.049, at(0, 5.98).z), (0.020, 0.011, 0.020), steel, 0.0015)
    s.box((x * 0.52, y0 + 0.066, z - 0.004), (0.024, 0.098, 0.030), black, 0.003)
    for dy in (0.030, 0.092):
        s.box((x * 0.52 - 0.0122, y0 + dy, z - 0.002), (0.0014, 0.0090, 0.0170), bright, 0.0005)
    s.box((x * 0.52 - 0.0121, y0 + 0.061, z - 0.002), (0.0012, 0.040, 0.0030), core, 0)
    # The light that tells whether it is locked: on the socket, and at the rear where you look.
    s.knob((x, y0 + 0.124, z + 0.0165), (0, 0, 1), [(0.0062, 0), (0.0062, 0.0026), (0.0050, 0.0034)], steel, 24)
    s.knob((x, y0 + 0.124, z + 0.0190), (0, 0, 1), [(0.0044, 0), (0.0040, 0.0022), (0.0024, 0.0036), (0.0003, 0.0041)], status, 24)

    # Vents along the top, right of the cable, under a lid on a hinge.
    top = at(0, 6.09).z
    ys = [at(0.35 + i * 0.46, 0).y for i in range(7)]
    middle, whole, step = (ys[0] + ys[-1]) / 2, ys[-1] - ys[0] + 0.024, ys[1] - ys[0]
    s.box((0.011, middle, top + 0.0002), (0.030, whole, 0.0022), black, 0.0006)
    for y in ys:
        s.box((0.011, y, top + 0.0015), (0.0235, 0.0125, 0.0008), hot, 0)
    for end in (-1, 1):
        s.knob((0.0275, middle + end * (whole / 2 - 0.004), top + 0.0030), (0, 1, 0), [(0.0026, -0.004), (0.0026, 0.004)], bright, 14)
    lid = Shapes()
    for lx, w in ((0.0245, 0.0040), (-0.0020, 0.0050)):
        lid.box((lx, middle, top + 0.0032), (w, whole, 0.0032), steel, 0.0008)
    for i in range(8):
        lid.box((0.011, ys[0] + (i - 0.5) * step, top + 0.0032), (0.027, step - 0.0085, 0.0030), steel, 0.0008)
    lid.box((-0.0046, middle, top + 0.0034), (0.0036, 0.020, 0.0026), bright, 0.0008)
    moving.append(lid.build("lid", (0.0275, middle, top + 0.0030)))

    # The switch that throws the cell out, on the side below it, and the one that cools everything down.
    side = pick(pts, y=(y0 - 0.01, y0 + 0.07), z=(z - 0.060, z - 0.030))[:, 0].min()
    b = Shapes()
    b.box((side - 0.0030, y0 + 0.030, z - 0.044), (0.0060, 0.024, 0.0120), red, 0.0018)
    for i in range(3):
        b.box((side - 0.0062, y0 + 0.024 + i * 0.006, z - 0.044), (0.0010, 0.0016, 0.0090), black, 0.0003)
    moving.append(b.build("eject", (side, y0 + 0.030, z - 0.044)))
    s.box((side - 0.0008, y0 + 0.030, z - 0.044), (0.0022, 0.031, 0.0180), steel, 0.0009)
    front_side = pick(pts, y=(0.195, 0.235), z=(at(0, 5.2).z, at(0, 5.9).z))[:, 0].min()
    button = Vector((front_side, 0.215, at(0, 5.62).z))
    s.knob(button, (-1, 0, 0), [(0.0125, 0), (0.0125, 0.0024), (0.0112, 0.0034), (0.0098, 0.0034)], steel, 32)
    b = Shapes()
    b.knob(button, (-1, 0, 0), [(0.0092, 0), (0.0092, 0.0070), (0.0080, 0.0084), (0.0002, 0.0088)], amber, 32)
    moving.append(b.build("reset", button))

    # Beside the cable lies a glass tube with the lenses that focus the beam. They glide along it.
    tube = Vector((front_side + 0.0125, 0.226, at(0, 6.12).z + 0.0085))
    long = 0.082
    for dy in (0, long):
        s.knob(tube + Vector((0, dy - 0.004, 0)), (0, 1, 0), [(0.0085, 0), (0.0122, 0.0008), (0.0122, 0.0072), (0.0085, 0.0080)], steel, 32)
        s.box(tube + Vector((0, dy, -0.0095)), (0.015, 0.007, 0.010), steel, 0.0012)
    for a in (-0.3, math.pi / 2 + 0.6, math.pi + 0.3):
        s.box(tube + Vector((0.0112 * math.cos(a), long / 2, 0.0112 * math.sin(a))), (0.0016, long, 0.0016), bright, 0.0004)
    for name, places in (("focus", (0.040,)), ("focus2", (0.016, 0.064))):
        b = Shapes()
        for dy in places:
            b.lathe([(0.0078, dy - 0.0022), (0.0102, dy - 0.0016), (0.0102, dy + 0.0016), (0.0078, dy + 0.0022)], bright, tube, 28, closed=False)
            b.lathe([(0.0001, dy + 0.0018), (0.0040, dy + 0.0014), (0.0079, dy), (0.0040, dy - 0.0014), (0.0001, dy - 0.0018)], core, tube, 28, closed=False)
        moving.append(b.build(name, tube))
    print("LASER side", side, front_side, "top", top, "cell", where, "tube", tube)

    # The bar of light floats beside the sight, over a small projector.
    b = Shapes()
    low_z = z + r + 0.0115
    b.plate([(x - 0.030, y0 + 0.040, low_z), (x + 0.014, y0 + 0.040, low_z), (x + 0.014, y0 + 0.040, low_z + 0.0125), (x - 0.030, y0 + 0.040, low_z + 0.0125)], charge)
    moving.append(b.build("charge"))

    # The rear was an empty box.
    rear, mid = at(-3.02, 0).y, at(0, 5.65).z
    s.box((0, rear, mid), (1.16 * scale, 0.006, 0.92 * scale), steel, 0.002)
    s.box((0, rear - 0.0035, mid - 0.002), (0.72 * scale, 0.004, 0.46 * scale), black, 0.0012)
    for sx in (-1, 1):
        for sz in (-1, 1):
            s.knob((sx * 0.46 * scale, rear - 0.0025, mid + sz * 0.34 * scale), (0, -1, 0), [(0.0031, 0), (0.0031, 0.0016), (0.0022, 0.0022)], bright, 6)
    s.box((0, rear - 0.0056, mid + 0.004), (0.022, 0.0010, 0.0042), status, 0)

    # The lens it fires from, in the middle of the front.
    front, bore = at(5.20, 0).y, at(0, 5.45).z
    s.lathe([(0.0100, 0), (0.0155, 0.0004), (0.0165, 0.004), (0.0165, 0.013), (0.0145, 0.016), (0.0112, 0.016), (0.0100, 0.006), (0.0100, 0)], steel, (0, front - 0.004, bore), 40, closed=False)
    s.lathe([(0.0102, 0.005), (0.0070, 0.0072), (0.0036, 0.0083), (0.0003, 0.0087)], core, (0, front - 0.004, bore), 32, closed=False)

    # A small open sight on the receiver: a window with a red dot in it.
    base, y = at(0, 6.16).z, at(-1.95, 0).y
    s.box((0, y, base + 0.0035), (0.028, 0.050, 0.009), black, 0.0016)
    # A riser, so that you look over the receiver instead of into it.
    rise = 0.016
    s.box((0, y + 0.008, base + 0.007 + rise / 2), (0.019, 0.026, rise + 0.003), black, 0.0016)
    s.box((0, y - 0.002, base + 0.0095 + rise), (0.022, 0.042, 0.005), black, 0.0016)
    s.box((0, y - 0.016, base + 0.0125 + rise), (0.016, 0.012, 0.005), black, 0.0016)
    w, h, low = 0.0400, 0.0335, base + 0.009 + rise
    for side in (-1, 1):
        s.box((side * (w / 2 - 0.0014), y + 0.012, low + h / 2), (0.0028, 0.015, h), black, 0.0010)
        s.knob((side * (w / 2), y + 0.012, low + 0.006), (side, 0, 0), [(0.0034, 0), (0.0034, 0.0022), (0.0025, 0.0028)], steel, 16)
    s.box((0, y + 0.012, low + h - 0.0014), (w, 0.015, 0.0028), black, 0.0010)
    s.box((0, y + 0.012, low + 0.0012), (w, 0.015, 0.0030), black, 0.0008)
    g, eye = w / 2 - 0.0028, low + h * 0.52
    s.plate([(-g, y + 0.014, low + 0.0025), (g, y + 0.014, low + 0.0025), (g, y + 0.014, low + h - 0.0028), (-g, y + 0.014, low + h - 0.0028)], glass)
    s.lathe([(0.00062, 0), (0.0001, 0.00001)], mark, (0, y + 0.0136, eye), 16, closed=False)
    s.lathe([(0.0050, 0), (0.00465, 0.00001)], mark, (0, y + 0.0136, eye), 40, closed=False)
    for a in (0, math.pi / 2, math.pi):
        s.box((0.0062 * math.cos(a), y + 0.0136, eye - 0.0062 * math.sin(a)), (0.0024, 0.00002, 0.0003), mark, 0, (0, a, 0))
    return [s.build("fittings"), *moving], eye, y - 0.0235


def make_blaster():
    gun = join(load("laser_rifle"), "gun")
    age_laser(gun)
    pts = points_of(gun)
    scale = 0.060
    # The bar behind the trigger is the grip. It gets steeper, longer and thicker: it has to fill a fist. The stock moves along.
    stock, handle, bracket, doomed = [], [], [], []
    for part in loose_parts(gun):
        low, high = pts[part].min(axis=0), pts[part].max(axis=0)
        if high[0] < -3.7:
            stock += part
        elif low[0] < -4.2:
            handle += part
        elif high[2] < 4.0 or (low[0] > 4.5 and low[2] < 3.6):
            doomed += part  # the rod below the barrel: it is in the way of the left hand
        elif low[1] > 0.06 and low[2] > 5.4 and high[1] > 0.7 and high[0] < -0.4:
            doomed += part  # the painted cell makes room for one that glows
        elif low[0] < -3.7 and high[0] > -0.8:
            bracket += part
    print("BLASTER stock", len(stock), "grip", len(handle), "off", len(doomed), "of", len(pts))
    top, foot = Vector((-2.94, 0, 4.67)), Vector((-3.95, 0, 3.59))
    down = (foot - top).normalized()
    fat = Matrix.Identity(4)
    for i in range(3):
        for j in range(3):
            fat[i][j] = ((1.42 if i == 1 else 1.08) if i == j else 0) + (1.16 - 1.08) * down[i] * down[j]
    turn = Matrix.Translation(top) @ Matrix.Rotation(math.radians(-17), 4, "Y") @ fat @ Matrix.Translation(-top)
    for i in handle:
        gun.data.vertices[i].co = turn @ gun.data.vertices[i].co
    # The first ring of the stock goes to the foot of the grip, so that the hand has room above it. The rest points up to your shoulder.
    ring, heel = Vector((-4.0, 0, 4.39)), turn @ foot
    hang = Matrix.Translation(heel + Vector((-0.42, 0, -0.10))) @ Matrix.Rotation(math.radians(13), 4, "Y") @ Matrix.Translation(-ring)
    for i in stock:
        gun.data.vertices[i].co = hang @ gun.data.vertices[i].co
    # What is left of the bracket for that rod.
    for i in bracket:
        z = gun.data.vertices[i].co.z
        if gun.data.vertices[i].co.x > -1.62 and z < 4.5:
            gun.data.vertices[i].co.z = 4.5 - (4.5 - z) * 0.22
    handle_points = [gun.data.vertices[i].co.copy() for i in handle]
    drop_points(gun, doomed)
    middle = turn @ top.lerp(foot, 0.50)
    m = place([gun], middle, scale, Matrix.Rotation(math.pi / 2, 3, "Z"))
    at = lambda x, z, side=0.0: m @ Vector((x, side, z))
    pts = points_of(gun)
    fittings, eye, back = build_laser_parts(at, scale, pts)
    receiver = pick(pts, y=(at(-3.0, 0).y, at(-0.9, 0).y), z=(at(0, 4.95).z, at(0, 6.0).z))
    lumps = [Lump(np.array([m @ p for p in handle_points])), Lump(receiver)]
    fore = pick(pts, y=(at(0.95, 0).y, at(3.35, 0).y), z=(at(0, 4.4).z, at(0, 5.12).z))
    barrel = pick(pts, y=(at(0.6, 0).y, at(3.8, 0).y), z=(at(0, 5.05).z, at(0, 6.12).z))
    left = {"lumps": [Lump(fore), Lump(barrel)], "at": (-0.014, at(2.1, 0).y, at(0, 4.62).z), "thumb_side": (0, 1, 0), "palm": (0.50, 0, 0.86), "yaw": -34, "elbow": (-0.36, 0.0, -0.33),
            "thumb": (-0.034, at(2.9, 0).y, at(0, 5.12).z), "wraps": ("index", "middle", "ring", "pinky"), "round": 0.0}
    return {
        "support": left, "pull": (-0.86, 0, 0.51), "objects": [gun, *fittings], "lumps": lumps, "rake": -26, "trigger": at(-2.32, 4.1), "thumb": at(-2.75, 4.85) + Vector((-0.024, 0, 0)),
        "muzzle": at(5.42, 5.45), "sight": {"height": eye, "back": back}, "vents": at(1.8, 6.15),
    }


def make_pistol():
    parts = {o.data.materials[0].name.split(".")[0]: o for o in load("pistol")}
    clear = [parts.pop(n) for n in ("Glass", "Reticle")]
    moving = {"Slide": "slide", "RearSight": "slide", "Trigger": "trigger", "Mag_Metal": "magazine", "Mag_Follower": "magazine", "Mag_Polymer": "magazine"}
    counts = {"gun": 16000, "slide": 6000, "trigger": 700, "magazine": 1800}
    groups = {}
    for name, o in parts.items():
        groups.setdefault(moving.get(name, "gun"), []).append(o)
    made = []
    for i, (name, objects) in enumerate(groups.items()):
        o = join(objects, name)
        simplify(o, counts[name])
        tag = o.data.attributes.new("part", "INT", "FACE")
        tag.data.foreach_set("value", [i] * len(o.data.polygons))
        made.append(o)
    names = list(groups)
    whole = join(made, "gun")
    if not PREVIEW:
        bake_together(whole, 2048, "pistol")
    pieces = []
    for i, name in enumerate(names):
        o = whole.copy()
        o.data = whole.data.copy()
        bpy.context.scene.collection.objects.link(o)
        o.name = o.data.name = f"{name}"
        tags = [d.value for d in o.data.attributes["part"].data]
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[k] for k, t in enumerate(tags) if t != i], context="FACES")
        bm.to_mesh(o.data)
        bm.free()
        pieces.append(o)
    bpy.data.objects.remove(whole)
    for o, name in zip(pieces, names):
        o.name = name
    for o, name, look in zip(clear, ("sight_glass", "sight_mark"), (plain("sight_glass", (0.6, 0.8, 0.85), 0, 0.05, 0.12), plain("sight_mark", (0.9, 0.05, 0.03), 0, 0.5, 0.99))):
        o.name = name
        o.data.materials.clear()
        o.data.materials.append(look)
    m = place([*pieces, *clear], (0, 0.0655, 0.052), 1.04, Matrix.Rotation(math.pi, 3, "Z"))
    at = lambda y, z: m @ Vector((0, y, z))
    pts = np.concatenate([points_of(o) for o in pieces])
    trigger = pieces[names.index("trigger")]
    trigger.data.transform(Matrix.Translation(-at(0.018, 0.1)))
    trigger.location = at(0.018, 0.1)
    # The magazine slides along the grip, which leans back this far. On top of it lies the next round.
    pull = Vector((0, -0.42, -1)).normalized()
    magazine = pieces[names.index("magazine")]
    mp = points_of(magazine)[sorted({v for p in magazine.data.polygons for v in p.vertices})]
    top = mp[(mp @ np.array(pull)) < (mp @ np.array(pull)).min() + 0.004].mean(axis=0)
    # Bare steel above its black base plate, so that you see it in your hand.
    magazine.data.materials.append(plain("part_tin", (0.17, 0.175, 0.165), 0.75, 0.42))
    base = (mp @ np.array(pull)).max() - 0.017
    for p in magazine.data.polygons:
        if p.center.dot(pull) < base:
            p.material_index = len(magazine.data.materials) - 1
    # Holes along both sides show the rounds inside, and a stripe marks it as yours.
    s = Shapes()
    lean = math.atan2(pull.y, -pull.z)
    brass, dark, band = plain("part_brass", (0.60, 0.36, 0.11), 1.0, 0.28), plain("part_dark", (0.006, 0.006, 0.007), 0.2, 0.7), plain("part_band", (0.55, 0.27, 0.03), 0.1, 0.5)
    along = mp @ np.array(pull)
    across = np.array((0, -pull.z, pull.y))
    low = along.min()
    for i in range(7):
        far = low + 0.030 + i * 0.0105 if i < 6 else base - 0.0065
        near = mp[abs(along - far) < 0.012]
        near = near if len(near) > 3 else mp
        centre = ((near @ across).min() + (near @ across).max()) / 2
        width = min(abs(near[:, 0].min()), abs(near[:, 0].max()))
        middle = Vector(np.array(pull) * far + across * centre)
        for side in (-1, 1):
            spot = middle + Vector((side * width, 0, 0))
            if i == 6:
                s.box(spot, (0.0008, (near @ across).max() - centre + 0.004, 0.0060), band, 0.0002, (lean, 0, 0))
            else:
                s.knob(spot, (side, 0, 0), [(0.0034, -0.0006), (0.0034, 0.0003)], dark, 20)
                s.knob(spot, (side, 0, 0), [(0.0025, 0.0002), (0.0021, 0.0007), (0.0002, 0.0008)], brass, 20)
    marks = s.build("marks")
    s = Shapes()
    cartridge(s, (0, 0, 0), 0.029, 0.0047, plain("part_brass", (0.60, 0.36, 0.11), 1.0, 0.28), plain("part_copper", (0.42, 0.17, 0.08), 1.0, 0.30))
    round_ = s.build("round")
    round_.data.transform(Matrix.Translation(Vector((0, top[1] - 0.0245, top[2] + 0.0012))))
    only(magazine, round_, marks)
    bpy.ops.object.join()
    seat = Vector((mp.min(axis=0) + mp.max(axis=0)) / 2)
    magazine.data.transform(Matrix.Translation(-seat))
    magazine.location = seat
    print("PISTOL pull", pull, "seat", seat, "size", mp.min(axis=0), mp.max(axis=0))
    lumps = [Lump(pick(pts, y=(at(0.107, 0).y, at(0.034, 0).y), z=(at(0, 0.018).z, at(0, 0.088).z))), Lump(pick(pts, y=(at(0.09, 0).y, at(-0.03, 0).y), z=(at(0, 0.104).z, at(0, 0.14).z)))]
    guard = Lump(pick(pts, y=(0.03, 0.10), z=(0.0, 0.10)))
    left = {"lumps": [lumps[0], lumps[1], guard], "over": True, "at": (-0.024, 0.012, -0.02), "thumb_side": (0, 0.42, 1), "palm": (1, 0.1, 0), "yaw": -20, "elbow": (-0.38, -0.2, -0.24),
            "thumb": (-0.028, 0.075, 0.062), "wraps": ("middle", "ring", "pinky"), "round": 0.004}
    return {
        "support": left, "pull": tuple(pull), "objects": [*pieces, *clear], "lumps": lumps, "rake": -17, "trigger": at(-0.002, 0.09), "thumb": at(0.016, 0.106) + Vector((-0.026, 0, 0)),
        "muzzle": at(-0.12, 0.128), "sight": {"height": at(0, 0.1512).z, "back": at(0.0615, 0).y}, "vents": at(-0.06, 0.145),
    }


def fist_of(arms):
    """How the fist holds a handle, seen from its wrist: along the handle to the thumb's side, and the middle of it."""
    pts = points_of(arms.knife) @ np.array(arms.knife_place)[:3, :3].T + np.array(arms.knife_place)[:3, 3]
    # The handle is the half that lies in the palm.
    axis, middle = long_way(pts)
    along = (pts - middle) @ axis
    hand = np.array(arms.local(arms.rest, PALM).to_translation())
    if (hand - middle) @ axis > 0:
        axis, along = -axis, -along
    low, high = along.min(), along.max()
    held = pts[along < low + (high - low) * 0.40]
    return {"axis": Vector(axis), "held": Vector((held.min(axis=0) + held.max(axis=0)) / 2)}


def long_way(points):
    middle = points.mean(axis=0)
    return np.linalg.svd(points - middle, full_matrices=False)[2][0], middle


# ---------------------------------------------------------------- holding them

def hold(arms, name, weapon, held):
    """Finds the wrist and fingers for a weapon. Everything is seen from the weapon."""
    # The fist, seen from the wrist: `up` runs along the handle to the thumb's side, `ahead` along the knuckles.
    up = held["axis"].normalized()
    knuckles = (arms.rest[WRIST].inverted() @ arms.rest[R_FINGERS["middle"][0]]).to_translation()
    ahead = (knuckles - up * knuckles.dot(up)).normalized()
    fist = Matrix((ahead.cross(up), ahead, up)).transposed().to_4x4()
    fist.translation = held["held"]
    turns = {}
    weapon["left"] = 0.0
    lean = Matrix.Rotation(math.radians(weapon["rake"]), 4, "X")
    wrist = lean @ fist.inverted()
    # The palm comes in from behind until it touches.
    palm = arms.of(WRIST, PALM, R_FINGERS["thumb"][0])
    back = (lean @ Vector((0, -1, 0))).normalized()
    wrist = Matrix.Translation(back * 0.03 + Vector((0.006, 0, 0))) @ wrist
    for _ in range(80):
        moved = Matrix.Translation(-back * 0.001) @ wrist
        if deepest(weapon["lumps"], arms.shape(arms.posed(moved, turns), palm)) > 0.003:
            break
        wrist = moved
    report = {}
    wrist, report["search"] = find_wrist(arms, wrist, weapon)
    turns.clear()
    for finger in ("middle", "ring", "pinky"):
        report[finger] = close_finger(arms, wrist, turns, finger, weapon["lumps"], start=-0.15)
    report["index"] = reach(arms, wrist, turns, "index", weapon["trigger"], weapon["lumps"], 3)
    report["thumb"] = reach(arms, wrist, turns, "thumb", weapon["thumb"], weapon["lumps"], 5, 0.5)
    return wrist, turns, report


# ---------------------------------------------------------------- pictures and export

def take_pictures(arms, name, weapon, wrist, turns, left):
    """The hands on the weapon from four sides."""
    keep = set(arms.hand.tolist())
    me = arms.skin.data
    faces = [list(p.vertices) for p in me.polygons if all(v in keep for v in p.vertices)]
    used = sorted({v for f in faces for v in f})
    index = {v: i for i, v in enumerate(used)}
    places, shapes = [], []
    for side, (w, t) in ((1, (wrist, turns)), (-1, left)):
        pts = np.zeros((len(me.vertices), 3))
        pts[arms.hand] = arms.shape(arms.posed(w, t), arms.hand) * (side, 1, 1)
        shapes += [[index[v] + len(places) for v in f][::side] for f in faces]
        places += [Vector(pts[v]) for v in used]
    glove = bpy.data.meshes.new("glove")
    glove.from_pydata(places, [], shapes)
    glove.materials.append(plain("glove", (0.35, 0.22, 0.12), 0, 0.7))
    glove.shade_smooth()
    hand = bpy.data.objects.new("glove", glove)
    scene = bpy.context.scene
    scene.collection.objects.link(hand)
    scene.render.engine = "BLENDER_EEVEE"
    world = scene.world or bpy.data.worlds.new("w")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.75, 0.78, 0.82, 1)
    light = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    light.data.energy = 3
    light.rotation_euler = Vector((-0.6, -0.7, 1.4)).to_track_quat("Z", "Y").to_euler()
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(light)
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.clip_start = 0.005
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 0.32 if name == "pistol" else 0.62
    scene.render.resolution_x, scene.render.resolution_y = 520, 420
    hidden = [o for o in scene.objects if o.type == "MESH" and o not in weapon["objects"] and o is not hand and not o.hide_render]
    for o in hidden:
        o.hide_render = True
    if "bare" in ARGS:
        hand.hide_render = True
    for view, d in (("left", (-1, 0, 0)), ("right", (1, 0, 0)), ("eye", (-0.55, -1, 0.75)), ("below", (-0.7, 0.8, -0.6))):
        d = Vector(d).normalized()
        camera.location = d * 1.5 + Vector((0, 0.02 if name == "pistol" else 0.18, 0.0))
        camera.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
        scene.render.filepath = str(WORK / f"{name}_{view}.png")
        bpy.ops.render.render(write_still=True)
    camera.data.ortho_scale = 1.5
    camera.location = Vector((-1.5, 0.35, 0.05))
    camera.rotation_euler = Vector((-1, 0, 0)).to_track_quat("Z", "Y").to_euler()
    scene.render.filepath = str(WORK / f"{name}_whole.png")
    bpy.ops.render.render(write_still=True)
    for o in hidden:
        o.hide_render = False
    for o in (hand, light, camera):
        bpy.data.objects.remove(o)


def export(objects, file, skins=False):
    only(*objects)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / file), use_selection=True, export_format="GLB", export_yup=True, export_apply=not skins,
        export_materials="EXPORT", export_animations=False, export_skins=skins, export_rest_position_armature=True,
        export_image_format="WEBP", export_image_quality=86, export_attributes=False, export_extras=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14, export_draco_normal_quantization=10, export_draco_texcoord_quantization=13,
    )
    print("EXPORTED", file, (OUT / file).stat().st_size, "bytes")


def export_arms(arms):
    """The arms in metres, facing forwards, in their resting pose."""
    rig, skin = arms.rig, arms.skin
    shrink_pictures(skin, 1024)
    world = {n: arms.rest[n] for n in arms.names}
    length = {b.name: b.length for b in rig.data.bones}
    skin.parent = None
    skin.data.transform(arms.skin_place)
    skin.matrix_world = Matrix()
    for m in list(skin.modifiers):
        skin.modifiers.remove(m)
    data = bpy.data.armatures.new("arms_rig")
    fresh = bpy.data.objects.new("arms_rig", data)
    bpy.context.scene.collection.objects.link(fresh)
    only(fresh)
    bpy.ops.object.mode_set(mode="EDIT")
    for name in arms.names:
        b = data.edit_bones.new(name)
        b.head, b.tail = (0, 0, 0), (0, max(0.004, length[name] * 0.01), 0)
        b.matrix = world[name]
        if arms.parent[name]:
            b.parent = data.edit_bones[arms.parent[name]]
    bpy.ops.object.mode_set(mode="OBJECT")
    skin.name = skin.data.name = "arms"
    skin.parent = fresh
    skin.modifiers.new("rig", "ARMATURE").object = fresh
    export([fresh, skin], "arms.glb", skins=True)


def to_game(v):
    return [round(v[0], 5), round(v[2], 5), round(-v[1], 5)]


def bone_to_game(m):
    """A bone in the game's axes: position and quaternion (x, y, z, w). The exporter keeps the axes of the bone itself."""
    loc, rot, _ = (Matrix.Rotation(-math.pi / 2, 4, "X") @ m).decompose()
    return {"at": [round(x, 5) for x in loc], "turn": [round(x, 5) for x in (rot.x, rot.y, rot.z, rot.w)]}


def main():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    WORK.mkdir(parents=True, exist_ok=True)
    arms = Arms()
    check_mirror(arms)
    fist = fist_of(arms)
    makers = {"sniper": make_sniper, "blaster": make_blaster, "pistol": make_pistol}
    for name in WANTED:
        if name == "arms":
            weapons = {n: json.loads((WORK / f"{n}.json").read_text(encoding="utf-8")) for n in NAMES[:-1]}
            (OUT / "arsenal.json").write_text(json.dumps({"rest": {n: bone_to_game(m) for n, m in arms.rest.items() if n in ARM_BONES}, "weapons": weapons}, separators=(",", ":")), encoding="utf-8")
            export_arms(arms)
            continue
        weapon = makers[name]()
        wrist, turns, report = hold(arms, name, weapon, fist)
        print("HELD", name, report, flush=True)
        *left, report = support(arms, weapon, fist, wrist, turns)
        print("HELD", name, "left", report, flush=True)
        if PREVIEW:
            take_pictures(arms, name, weapon, wrist, turns, left)
            continue
        quat = lambda q: [round(x, 5) for x in (q if isinstance(q, tuple) else (q.x, q.y, q.z, q.w))]
        sight = weapon["sight"]
        entry = {
            "wrist": bone_to_game(wrist), "fingers": {n: quat(q) for n, q in turns.items()},
            "left": {"wrist": bone_to_game(flip(left[0])), "fingers": {left_name(arms, n): quat((q.x, -q.y, -q.z, q.w)) for n, q in left[1].items()}},
            "pull": to_game(weapon["pull"]), "muzzle": to_game(weapon["muzzle"]), "vents": to_game(weapon["vents"]),
            "sight": {"height": round(sight["height"], 5), "back": round(-sight["back"], 5)},
        }
        (WORK / f"{name}.json").write_text(json.dumps(entry), encoding="utf-8")
        export(weapon["objects"], f"{name}.glb")


main()
