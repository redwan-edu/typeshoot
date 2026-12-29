"""Shared Blender helpers for shaping zombies: clean bodies, simulated clothes, checks.

Every zombie is shaped standing up, facing -Y, in metres, with its feet at z = 0.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree


def coords(mesh):
    out = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get("co", out)
    return out.reshape(-1, 3)


def set_coords(mesh, points):
    mesh.vertices.foreach_set("co", np.asarray(points, np.float32).ravel())
    mesh.update()


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def make(name, verts, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    mesh.update()
    return link(bpy.data.objects.new(name, mesh))


def copy(obj, name):
    new = obj.copy()
    new.data = obj.data.copy()
    new.name = new.data.name = name
    return link(new)


def activate(*objects):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def join(name, objects):
    parts = [copy(o, name) for o in objects]
    if len(parts) > 1:
        activate(*parts)
        bpy.ops.object.join()
    parts[0].name = name
    return parts[0]


def freeze(obj):
    """Turns modifiers into real geometry."""
    graph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph))
    old = obj.data
    obj.modifiers.clear()
    obj.data = mesh
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return obj


def edit(obj, change):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    result = change(bm)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return result


def close_holes(obj):
    def change(bm):
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    edit(obj, change)
    return obj


def shell(obj, grow, voxel, smooth, close=0.0):
    """One closed skin around the object, `grow` metres outside it. `close` bridges gaps narrower than twice its size."""
    def push(distance):
        m = obj.modifiers.new("push", "DISPLACE")
        m.strength, m.mid_level = distance, 0
        r = obj.modifiers.new("remesh", "REMESH")
        r.mode, r.voxel_size = "VOXEL", voxel
    push(grow + close)
    if close:
        push(-close)
    if smooth:
        s = obj.modifiers.new("smooth", "SMOOTH")
        s.factor, s.iterations = 0.5, smooth
    return freeze(obj)


def cut(obj, point, normal, where=None):
    """Removes everything on the side the normal points to, only touching faces where `where(centre)` is true."""
    def change(bm):
        faces = [f for f in bm.faces if where is None or where(f.calc_center_median())]
        geom = list({v for f in faces for v in f.verts} | {e for f in faces for e in f.edges}) + faces
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=point, plane_no=normal, dist=1e-5)
        n, p = Vector(normal).normalized(), Vector(point)
        gone = [f for f in bm.faces if (where is None or where(f.calc_center_median())) and (f.calc_center_median() - p).dot(n) > 0]
        bmesh.ops.delete(bm, geom=gone, context="FACES")
    edit(obj, change)


def biggest_piece(obj):
    def change(bm):
        left, pieces = set(bm.faces), []
        while left:
            stack, piece = [left.pop()], []
            while stack:
                f = stack.pop()
                piece.append(f)
                for e in f.edges:
                    for g in e.link_faces:
                        if g in left:
                            left.discard(g)
                            stack.append(g)
            pieces.append(piece)
        pieces.sort(key=len)
        bmesh.ops.delete(bm, geom=[f for p in pieces[:-1] for f in p], context="FACES")
    edit(obj, change)


def neck_hole(obj, centre, radii, above):
    """Opens a clean oval hole around the neck."""
    def change(bm):
        far = lambda v: ((v.co.x - centre[0]) / radii[0]) ** 2 + ((v.co.y - centre[1]) / radii[1]) ** 2
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(v.co.z > above and far(v) < 1 for v in f.verts)], context="FACES")
        for v in bm.verts:
            if v.is_boundary and v.co.z > above and 0 < far(v) < 1.6:
                k = far(v) ** -0.5
                v.co.x, v.co.y = centre[0] + (v.co.x - centre[0]) * k, centre[1] + (v.co.y - centre[1]) * k
    edit(obj, change)


def relax(obj, rounds, factor=0.5):
    """Smooths out noise smaller than a fold, leaving open edges in place."""
    mesh = obj.data
    edges = np.empty(len(mesh.edges) * 2, np.int32)
    mesh.edges.foreach_get("vertices", edges)
    edges = edges.reshape(-1, 2)
    n = len(mesh.vertices)
    count = np.bincount(edges.ravel(), minlength=n)[:, None]
    use = np.zeros(len(mesh.edges), int)
    keys = {tuple(sorted(e)): i for i, e in enumerate(edges.tolist())}
    for poly in mesh.polygons:
        for k in poly.edge_keys:
            use[keys[tuple(sorted(k))]] += 1
    rim = np.zeros(n, bool)
    rim[edges[use == 1].ravel()] = True
    p = coords(mesh).astype(np.float64)
    for _ in range(rounds):
        total = np.zeros_like(p)
        np.add.at(total, edges[:, 0], p[edges[:, 1]])
        np.add.at(total, edges[:, 1], p[edges[:, 0]])
        p = np.where(rim[:, None], p, p + (total / np.maximum(count, 1) - p) * factor)
    set_coords(mesh, p)


def even_edges(obj, size):
    """Tidies the slivers that cutting leaves behind."""
    def change(bm):
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        bmesh.ops.dissolve_degenerate(bm, dist=size * 0.25, edges=bm.edges)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=size * 0.25)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    edit(obj, change)


def surface(*objects):
    verts, faces = [], []
    for o in objects:
        base = len(verts)
        verts += [o.matrix_world @ v.co for v in o.data.vertices]
        faces += [[base + i for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(verts, faces)


def drape(obj, bodies, pin, frames, grow=0.02, mass=0.04, stiff=30.0, bend=4.0, gap=0.004, quality=5, own=False):
    """Lets the cloth fall over the bodies. `pin(points)` gives how firmly each point is held, 0 to 1."""
    scene = bpy.context.scene
    group = obj.vertex_groups.new(name="pin")
    for i, w in enumerate(np.clip(pin(coords(obj.data)), 0, 1)):
        if w > 0:
            group.add([i], float(w), "REPLACE")
    for b in bodies:
        if not any(m.type == "COLLISION" for m in b.modifiers):
            b.modifiers.new("collision", "COLLISION")
        b.collision.thickness_outer = gap
        b.collision.cloth_friction = 12
    m = obj.modifiers.new("cloth", "CLOTH")
    s = m.settings
    s.quality, s.mass, s.air_damping = quality, mass, 2
    s.tension_stiffness = s.compression_stiffness = stiff
    s.shear_stiffness, s.bending_stiffness = stiff * 0.4, bend
    s.tension_damping = s.compression_damping = 10
    s.vertex_group_mass = "pin"
    s.pin_stiffness = 2
    s.shrink_min = -grow
    c = m.collision_settings
    c.collision_quality, c.distance_min = 3, gap
    c.use_self_collision = own
    c.self_distance_min = 0.003
    m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    scene.frame_start, scene.frame_end = 1, frames
    for f in range(1, frames + 1):
        scene.frame_set(f)
    freeze(obj)
    scene.frame_set(1)
    obj.vertex_groups.clear()
    return obj


def push_out(obj, tree, gap):
    """Moves points that ended up inside (or too close to) a surface back out."""
    p = coords(obj.data)
    moved = 0
    for i, v in enumerate(p):
        v = Vector(v)
        hit, normal, _, _ = tree.find_nearest(v, 0.06)
        if hit is None:
            continue
        d = (v - hit).dot(normal)
        if d < gap:
            p[i] = v + normal * (gap - d)
            moved += 1
    set_coords(obj.data, p)
    return moved


def clay(path, shots, size=(700, 1000)):
    """Quick grey pictures for checking shapes. `shots` is a list of (name, turn in degrees, focus, height shown)."""
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    shade = scene.display.shading
    shade.light, shade.color_type, shade.show_cavity = "STUDIO", "OBJECT", True
    shade.cavity_type = "BOTH"
    scene.display.render_aa = "8"
    scene.render.resolution_x, scene.render.resolution_y = size
    cam = bpy.data.objects.new("check", bpy.data.cameras.new("check"))
    link(cam)
    scene.camera = cam
    cam.data.type = "ORTHO"
    for name, turn, focus, height in shots:
        a = math.radians(turn)
        cam.data.ortho_scale = height * max(1, size[0] / size[1])
        cam.location = Vector(focus) + Vector((math.sin(a), -math.cos(a), 0)) * 5
        cam.rotation_euler = (math.pi / 2, 0, a)
        scene.render.filepath = f"{path}/{name}.png"
        bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam)


# ---- Tailoring ----

def ellipse_tube(z0, z1, r0, r1, y, n=40):
    ring = lambda z, r: [(r[0] * math.cos(t), y + r[1] * math.sin(t), z) for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]
    verts = ring(z0, r0) + ring(z1, r1)
    faces = [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)] + [tuple(range(n))[::-1], tuple(range(n, 2 * n))]
    return make("tube", verts, faces)


def widen(obj, start, end, r0, r1, where=None, start_at=-0.3):
    """Gives a sleeve or trouser leg at least the given radius, blending from r0 to r1 along its length."""
    p = coords(obj.data).astype(np.float64)
    a, d = np.array(start), np.array(end - start)
    if where is None:
        where = lambda q: q[:, 0] * np.sign(start.x) > 0.2
    t = ((p - a) @ d) / (d @ d)
    use = where(p) & (t > -0.05) & (t < 1.35)
    # The limb is not straight in depth, so measure from the middle of the cloth around each point.
    side = np.cross(d / np.linalg.norm(d), [0, 1, 0])
    line = lambda t: a + np.clip(t, 0, 1.35)[:, None] * d
    at, deep, off = [], [], []
    for c in np.arange(0, 1.4, 0.08):
        m = use & (np.abs(t - c) < 0.06)
        if m.sum() > 6:
            q = p[m] - line(t[m])
            at.append(c), deep.append((q[:, 1].min() + q[:, 1].max()) / 2), off.append(((q @ side).min() + (q @ side).max()) / 2)
    if not at:
        return  # the cloth does not reach this far
    axis = line(t) + np.interp(t, at, deep)[:, None] * np.array([0, 1, 0]) + np.interp(t, at, off)[:, None] * side
    away = p - axis
    away -= np.outer(away @ d / (d @ d), d)
    r = np.linalg.norm(away, axis=1)
    want = r0 + (r1 - r0) * np.clip(t, 0, 1)
    k = np.where(use & (r > 1e-4), np.maximum(want / np.maximum(r, 1e-4), 1), 1)
    fade = np.clip((t - start_at) / 0.3, 0, 1)
    set_coords(obj.data, p + away * ((k - 1) * fade)[:, None])


# ---- Texture layout, baking, skeleton and export ----

def regions_to_seams(obj, region):
    """Cuts the cloth into flat panels where the region of neighbouring faces differs."""
    def change(bm):
        bm.faces.ensure_lookup_table()
        kind = {f: region(f.calc_center_median()) for f in bm.faces}
        for e in bm.edges:
            e.seam = len(e.link_faces) == 2 and kind[e.link_faces[0]] != kind[e.link_faces[1]]
    edit(obj, change)


def layout(objects, density, source_uv, margin=0.004):
    """Packs every object into one shared texture. `density` says how much detail each deserves."""
    scene = bpy.context.scene
    scene.tool_settings.use_uv_select_sync = True
    for o in objects:
        uvs = o.data.uv_layers
        if o.name in source_uv:
            uvs[0].name = "src"
            uvs.new(name="atlas")
            data = np.empty(len(o.data.loops) * 2, np.float32)
            uvs["src"].data.foreach_get("uv", data)
            uvs["atlas"].data.foreach_set("uv", data)
        else:
            while uvs:
                uvs.remove(uvs[0])
            uvs.new(name="atlas")
        uvs.active = uvs["atlas"]
        uvs["atlas"].active_render = True
        activate(o)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        if o.name not in source_uv:
            bpy.ops.uv.unwrap(method="ANGLE_BASED", margin=0.002)
        bpy.ops.object.mode_set(mode="OBJECT")
    activate(*objects)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode="OBJECT")
    for o in objects:
        data = np.empty(len(o.data.loops) * 2, np.float32)
        o.data.uv_layers["atlas"].data.foreach_get("uv", data)
        o.data.uv_layers["atlas"].data.foreach_set("uv", data * density(o.name))
    activate(*objects)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=margin, shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")


def use_gpu():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            for d in prefs.devices:
                d.use = d.type != "CPU"
            scene.cycles.device = "GPU"
            return kind
        except TypeError:
            continue
    return "CPU"


class Baker:
    """Bakes values of many objects into one shared image, one pass at a time."""

    def __init__(self, objects, size, folder):
        self.objects, self.size, self.folder = objects, size, folder
        self.image = bpy.data.images.new("bake", size, size, alpha=True, float_buffer=True)
        self.image.colorspace_settings.name = "Non-Color"
        use_gpu()

    def fill(self, mat, build, part):
        """Sets up a material for the next pass. `build` returns the surface to bake for that part."""
        mat.use_nodes = True
        nodes, links = mat.node_tree.nodes, mat.node_tree.links
        nodes.clear()
        out = nodes.new("ShaderNodeOutputMaterial")
        links.new(build(nodes, links, part), out.inputs["Surface"])
        target = nodes.new("ShaderNodeTexImage")
        target.image = self.image
        nodes.active = target

    def clear(self):
        self.image.pixels.foreach_set(np.zeros(self.size * self.size * 4, np.float32))

    def run(self, name, kind, objects=None, samples=1, **settings):
        objects = objects or self.objects
        self.clear()
        bpy.context.scene.cycles.samples = samples
        activate(*objects)
        bpy.ops.object.bake(type=kind, margin=0, use_clear=False, **settings)
        return self.save(name)

    def save(self, name):
        pixels = np.empty(self.size * self.size * 4, np.float32)
        self.image.pixels.foreach_get(pixels)
        pixels = pixels.reshape(self.size, self.size, 4)[::-1]
        np.save(self.folder / f"{name}.npy", pixels.astype(np.float32))
        return pixels


def emit(source):
    def build(nodes, links, part):
        e = nodes.new("ShaderNodeEmission")
        source(nodes, links, part, e.inputs["Color"])
        return e.outputs[0]
    return build


def weights_of(obj, names):
    """Bone weights as a table: one row per point, one column per name."""
    index = {g.index: names.index(g.name) for g in obj.vertex_groups if g.name in names}
    out = np.zeros((len(obj.data.vertices), len(names)), np.float32)
    for v in obj.data.vertices:
        for g in v.groups:
            if g.group in index:
                out[v.index, index[g.group]] = g.weight
    return out / np.maximum(out.sum(1, keepdims=True), 1e-6)


def set_weights(obj, names, table):
    obj.vertex_groups.clear()
    keep = np.argsort(-table, axis=1)[:, :4]
    top = np.take_along_axis(table, keep, 1)
    top /= np.maximum(top.sum(1, keepdims=True), 1e-6)
    groups = {}
    for v, (cols, ws) in enumerate(zip(keep, top)):
        for c, w in zip(cols, ws):
            if w > 0.003:
                if c not in groups:
                    groups[c] = obj.vertex_groups.new(name=names[c])
                groups[c].add([v], float(w), "REPLACE")


def nearest_weights(points, from_points, from_table, count=6):
    tree = KDTree(len(from_points))
    for i, p in enumerate(from_points):
        tree.insert(Vector(p), i)
    tree.balance()
    out = np.zeros((len(points), from_table.shape[1]), np.float32)
    for k, p in enumerate(points):
        for _, i, d in tree.find_n(Vector(p), count):
            out[k] += from_table[i] / max(d, 1e-5) ** 2
    return out / out.sum(1, keepdims=True)


def smooth_table(obj, table, rounds):
    edges = np.empty(len(obj.data.edges) * 2, np.int32)
    obj.data.edges.foreach_get("vertices", edges)
    a, b = edges.reshape(-1, 2).T
    count = np.maximum(np.bincount(edges, minlength=len(table)), 1)[:, None]
    for _ in range(rounds):
        total = np.zeros_like(table)
        np.add.at(total, a, table[b])
        np.add.at(total, b, table[a])
        table = table * 0.4 + total / count * 0.6
    return table


def make_skeleton(name, bones):
    """`bones` maps a name to (parent, head, tail), in metres."""
    arm = link(bpy.data.objects.new(name, bpy.data.armatures.new(name)))
    activate(arm)
    bpy.ops.object.mode_set(mode="EDIT")
    for bone, (parent, head, tail) in bones.items():
        b = arm.data.edit_bones.new(bone)
        b.head, b.tail = head, tail
        b.parent = arm.data.edit_bones[parent] if parent else None
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def triangles(obj):
    return sum(len(p.vertices) - 2 for p in obj.data.polygons)


def reduce_to(obj, count):
    now = triangles(obj)
    if now > count:
        m = obj.modifiers.new("fewer", "DECIMATE")
        m.ratio = count / now
        m.use_collapse_triangulate = True
        activate(obj)
        bpy.ops.object.modifier_apply(modifier=m.name)
    return obj
