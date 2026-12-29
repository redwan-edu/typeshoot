"""Shapes the Walker, part 2: lapels, collars, tie, buttons, pockets, belt, shoes and hair.

Usage: blender -b --factory-startup -P tools/zombies/walker_details.py   (after walker_shape.py)
"""
import sys
import time
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import *  # noqa: E402,F403

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "assets-source" / "zombies"
BUILD = SOURCE / "build"
UP = Vector((0, 0, 1))
BUTTON_Z = 1.10


def loops(obj):
    """Every open edge of the cloth as an ordered ring of points."""
    use = {}
    for poly in obj.data.polygons:
        for k in poly.edge_keys:
            use[k] = use.get(k, 0) + 1
    nxt = {}
    for (a, b), n in use.items():
        if n == 1:
            nxt.setdefault(a, []).append(b)
            nxt.setdefault(b, []).append(a)
    rings, seen = [], set()
    for start in nxt:
        if start in seen:
            continue
        ring, at, prev = [start], start, None
        seen.add(start)
        while True:
            step = [n for n in nxt[at] if n != prev and n not in seen]
            if not step:
                break
            prev, at = at, step[0]
            seen.add(at)
            ring.append(at)
        rings.append([obj.data.vertices[i].co.copy() for i in ring])
    return sorted(rings, key=len, reverse=True)


def resample(points, count, closed=False, smooth=2):
    p = np.array([tuple(v) for v in points])
    if closed:
        p = np.vstack([p, p[:1]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    t = np.linspace(0, s[-1], count, endpoint=not closed)
    q = np.stack([np.interp(t, s, p[:, k]) for k in range(3)], 1)
    for _ in range(smooth):
        if closed:
            q = (np.roll(q, 1, 0) + 2 * q + np.roll(q, -1, 0)) / 4
        else:
            q[1:-1] = (q[:-2] + 2 * q[1:-1] + q[2:]) / 4
    return [Vector(v) for v in q], s[-1]


def grid(name, rows, closed=False, flip=False):
    """A mesh from rows of points, all the same length."""
    n, m = len(rows), len(rows[0])
    faces = []
    for i in range(n if closed else n - 1):
        for j in range(m - 1):
            a, b = i * m + j, ((i + 1) % n) * m + j
            f = (a, b, b + 1, a + 1)
            faces.append(f[::-1] if flip else f)
    obj = make(name, [v for r in rows for v in r], faces)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def march(tree, start, direction, distances, heights):
    """Walks along a surface from a point, returning points lifted by the given heights."""
    at, d, out, done = start.copy(), direction.normalized(), [], 0.0
    for dist, h in zip(distances, heights):
        while done < dist - 1e-6:
            step = min(0.006, dist - done)
            hit, n, _, _ = tree.find_nearest(at + d * step)
            moved = hit - at
            if moved.length > 1e-5:
                d = (moved - n * moved.dot(n)).normalized()
            at, done = hit, done + step
        hit, n, _, _ = tree.find_nearest(at)
        out.append(hit + n * h)
    return out


def ribbon(name, tree, path, inward, width, heights, flip=False):
    """A strip that starts on a path and lies on the surface beside it."""
    rows = []
    for i, p in enumerate(path):
        w = width(i / (len(path) - 1))
        k = np.linspace(0, 1, len(heights))
        rows.append(march(tree, p, inward[i], k * w, heights))
    return grid(name, rows, flip=flip)


def inwards(tree, path, towards):
    """Direction across the cloth, away from the opening, for each point of a path."""
    out = []
    for i, p in enumerate(path):
        t = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        n = tree.find_nearest(p)[1]
        d = n.cross(t)
        out.append(d if d.dot(towards(p)) > 0 else -d)
    return out


def patch(name, tree, centre, right, up, width, height, lift, nx=6, nz=3):
    """A small flat piece, such as a pocket flap, lying on the cloth. `lift(u, v)` is its height, u and v 0 to 1."""
    rows = []
    for i in range(nx + 1):
        row = []
        for j in range(nz + 1):
            u, v = i / nx, j / nz
            p = centre + right * (u - 0.5) * width + up * (v - 0.5) * height
            hit, n, _, _ = tree.ray_cast(p + Vector((0, -0.5, 0)), Vector((0, 1, 0)))
            if hit is None:
                hit, n, _, _ = tree.find_nearest(p)
            if n.y > 0:
                n = -n
            row.append(hit + n * lift(u, v))
        rows.append(row)
    return grid(name, rows)


def disc(name, tree, x, z, radius, lift, sides=12):
    hit, n, _, _ = tree.ray_cast(Vector((x, -0.6, z)), Vector((0, 1, 0)))
    if n.y > 0:
        n = -n
    side = n.cross(UP).normalized()
    up = side.cross(n)
    ring = lambda r, h: [hit + n * h + (side * math.cos(a) + up * math.sin(a)) * r for a in np.linspace(0, 2 * math.pi, sides, endpoint=False)]
    verts = ring(radius, 0.0) + ring(radius, lift) + ring(radius * 0.72, lift) + [hit + n * (lift * 0.6)]
    faces = []
    for k in range(2):
        faces += [(k * sides + i, k * sides + (i + 1) % sides, (k + 1) * sides + (i + 1) % sides, (k + 1) * sides + i) for i in range(sides)]
    faces += [(2 * sides + i, 2 * sides + (i + 1) % sides, 3 * sides) for i in range(sides)]
    obj = make(name, verts, faces)
    edit(obj, lambda bm: bmesh.ops.recalc_face_normals(bm, faces=bm.faces))
    return obj


def tailor_jacket(jacket):
    tree = surface(jacket)
    # The open edge that runs from the button up around the neck and back down.
    ring = max(loops(jacket), key=lambda r: max(v.z for v in r))
    near = lambda s: min(range(len(ring)), key=lambda i: (ring[i] - Vector((0.004 * s, -0.12, BUTTON_Z))).length + (0.05 if ring[i].x * s < -0.001 else 0))
    a, b = sorted((near(-1), near(1)))
    one, two = ring[a:b + 1], ring[b:] + ring[:a + 1]
    neck = max((one, two), key=lambda r: max(v.z for v in r))
    if neck[len(neck) // 4].x > 0:
        neck = neck[::-1]
    path, length = resample(neck, 121, smooth=5)
    middle = Vector((0, 0.03, 0))
    across = inwards(tree, path, lambda p: Vector((np.sign(p.x) if p.z < 1.42 else p.x * 3, 0.6 * max(0, p.z - 1.42) * 10, -0.2)))
    # Where the collar meets the lapel, on each side.
    side = [i for i in range(len(path)) if path[i].z < 1.405]
    left_end, right_end = max(i for i in side if path[i].x < 0), min(i for i in side if path[i].x > 0)
    heights = [0.001, 0.007, 0.008, 0.006, 0.0055, 0.005, -0.002]
    parts = []
    for name, idx in (("lapel_r", range(left_end, -1, -1)), ("lapel_l", range(right_end, len(path)))):
        idx = list(idx)
        total = sum((path[i] - path[j]).length for i, j in zip(idx, idx[1:]))

        def width(t):
            s = t * total
            rise = min(1, s / 0.022)
            return max(0.004, 0.082 * rise * (1 - max(0, (s - 0.022) / (total - 0.022)) ** 1.5) + 0.004)

        parts.append(ribbon(name, tree, [path[i] for i in idx], [across[i] for i in idx], width, heights, flip=name == "lapel_r"))
    idx = list(range(left_end - 0, right_end + 1))
    high = [0.001, 0.013, 0.015, 0.011, 0.008, 0.007, -0.001]
    parts.append(ribbon("collar", tree, [path[i] for i in idx], [across[i] for i in idx], lambda t: 0.050 + 0.014 * abs(2 * t - 1) ** 3, high))
    flap = lambda u, v: (0.0065 if 0.02 < u < 0.98 and v < 0.98 else -0.001) if v > 0.02 else 0.001
    right = Vector((1, 0, 0))
    for s in (1, -1):
        tilt = Vector((1, 0, -0.10 * s)).normalized()
        parts.append(patch(f"flap_{'l' if s > 0 else 'r'}", tree, Vector((0.118 * s, 0, 0.965)), tilt, UP, 0.135, 0.052, flap, 7, 4))
    tilt = Vector((1, 0, 0.12)).normalized()
    parts.append(patch("welt", tree, Vector((0.132, 0, 1.258)), tilt, UP, 0.088, 0.024, flap, 6, 3))
    parts.append(disc("button_1", tree, 0.012, BUTTON_Z, 0.0105, 0.004))
    parts.append(disc("button_2", tree, 0.040, 0.975, 0.0105, 0.004))
    return parts


def tailor_shirt(shirt, skin):
    tree, body = surface(shirt), surface(skin)
    neck = max(loops(shirt), key=lambda r: np.mean([v.z for v in r]))
    # From the bottom of the open throat, round by the zombie's left. The collar starts higher up.
    first = min(range(len(neck)), key=lambda i: neck[i].z + abs(neck[i].x) * 0.2)
    neck = neck[first:] + neck[:first]
    if neck[len(neck) // 4].x < 0:
        neck = neck[::-1]
    ends = [i for i, v in enumerate(neck) if v.z > 1.392]
    ring, _ = resample(neck[ends[0]:ends[-1] + 1], 73, smooth=4)
    middle = Vector((sum(v.x for v in ring) / 72, sum(v.y for v in ring) / 72, 0))
    rows = []
    for i in range(73):
        p = ring[i]
        out = Vector((p.x - middle.x, p.y - middle.y, 0)).normalized()
        front = abs(i / 36 - 1) ** 6  # 1 at the two ends, 0 at the back
        crooked = 0.006 * math.sin(i * 0.17)
        stand = p + UP * (0.030 - 0.010 * front + crooked) - out * 0.006
        hit, n, _, _ = body.find_nearest(stand)
        if hit and (stand - hit).dot(n) < 0.006:
            stand = hit + n * 0.006
        fold = stand + out * 0.006 + UP * 0.002
        drop = 0.034 + 0.036 * front
        low = p + out * (0.016 + 0.004 * front) + UP * (0.030 - 0.010 * front - drop)
        hit, n, _, _ = tree.find_nearest(low)
        if hit and (low - hit).dot(n) < 0.007:
            low = hit + n * 0.007
        rows.append([p.copy(), stand.lerp(p, 0.5), stand, fold, fold.lerp(low, 0.5) + out * 0.003, low, low - out * 0.004 + UP * 0.002])
    collar = grid("shirt_collar", rows)
    parts = [collar]
    for k, z in enumerate((1.315, 1.235, 1.155, 1.075, 1.0)):
        parts.append(disc(f"shirt_button_{k}", tree, 0.0, z, 0.0058, 0.002, 8))
    return parts


def make_tie(shirt):
    tree = surface(shirt)
    rows = []
    path = [(0.010, 1.318), (0.015, 1.28), (0.022, 1.235), (0.024, 1.18), (0.018, 1.12), (0.010, 1.07), (0.004, 1.03), (0.002, 1.0)]
    zs = np.linspace(path[0][1], path[-1][1], 26)
    xs = np.interp(-zs, [-z for _, z in path], [x for x, _ in path])
    for i, (x, z) in enumerate(zip(xs, zs)):
        t = i / 25
        half = 0.0155 + 0.027 * min(1, t / 0.8)
        if t > 0.86:
            half *= max(0.02, 1 - (t - 0.86) / 0.14)
        turn = 0.16 * math.sin(t * 5)
        row = []
        for u in (-1, -0.6, 0, 0.6, 1):
            p = Vector((x + u * half, -0.6, z + u * half * turn))
            hit, n, _, _ = tree.ray_cast(p, Vector((0, 1, 0)))
            lift = 0.0055 + 0.0035 * (1 - abs(u)) + 0.005 * max(0, 1 - t * 6) + (0.002 * u * math.sin(t * 11))
            row.append(hit + Vector((n.x * 0.5, -abs(n.y), n.z * 0.5)).normalized() * lift)
        rows.append(row)
    blade = grid("tie_blade", rows)
    # Knot: a squashed, tapered lump above the blade.
    top = rows[0][2]
    rings = []
    for z, w, d in ((0.036, 0.006, 0.004), (0.034, 0.019, 0.010), (0.018, 0.018, 0.012), (0.002, 0.014, 0.011), (-0.004, 0.012, 0.008)):
        rings.append([top + Vector((w * math.cos(a) + 0.1 * z, d * math.sin(a) + 0.004, z)) for a in np.linspace(0, 2 * math.pi, 13)])
    knot = grid("tie_knot", rings, flip=True)
    # The two ends that go up under the collar.
    parts = [blade, knot]
    for s in (1, -1):
        rows = []
        for t in np.linspace(0, 1, 9):
            x = 0.013 * s + 0.010 + 0.058 * s * t
            z = 1.338 + 0.098 * t
            row = []
            for v in (-1, 0, 1):
                p = Vector((x - v * 0.006 * s, 0, z + v * 0.012))
                hit, n, _, _ = tree.ray_cast(p + Vector((0, -0.6, 0)), Vector((0, 1, 0)))
                if hit is None:
                    hit, n, _, _ = tree.find_nearest(p + Vector((0, -0.08, 0)))
                if n.y > 0:
                    n = -n
                row.append(hit + n * (0.004 + 0.002 * (1 - abs(v))))
            rows.append(row)
        parts.append(grid(f"tie_band_{'l' if s > 0 else 'r'}", rows, flip=s < 0))
    return parts


def make_belt(trousers):
    tree = surface(trousers)
    top = max(loops(trousers), key=lambda r: np.mean([v.z for v in r]))
    ring, _ = resample(top, 48, closed=True, smooth=3)
    rows = [march(tree, p - UP * 0.004, -UP, [0, 0.003, 0.018, 0.033, 0.036], [0.000, 0.0045, 0.0055, 0.0045, 0.000]) for p in ring]
    clockwise = sum(a.x * b.y - b.x * a.y for a, b in zip(ring, ring[1:] + ring[:1])) > 0
    belt = grid("belt", rows, closed=True, flip=clockwise)
    hit = tree.ray_cast(Vector((0.0, -0.6, 0.977)), Vector((0, 1, 0)))[0]
    frame = []
    for w, h, d in ((0.024, 0.021, 0.004), (0.024, 0.021, 0.0105), (0.017, 0.014, 0.0105), (0.017, 0.014, 0.004)):
        frame.append([hit + Vector((w * x, -d, h * z)) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))])
    buckle = grid("buckle", frame, flip=False)
    edit(buckle, lambda bm: (bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6), bmesh.ops.recalc_face_normals(bm, faces=bm.faces)))
    return [belt, buckle]


def make_shoe(body, side):
    """A worn dress shoe grown out of the foot itself."""
    name = "l" if side > 0 else "r"
    shoe = copy(body, f"shoe_{name}")
    if shoe.data.shape_keys:
        shoe.shape_key_clear()
    shoe.vertex_groups.clear()
    cut(shoe, (0, 0, 0.17), (0, 0, 1))
    cut(shoe, (0, 0, 0), (-side, 0, 0))
    close_holes(shoe)
    shoe = shell(shoe, 0.007, 0.006, 10, close=0.016)
    p = coords(shoe.data)
    p[:, 2] = np.maximum(p[:, 2], 0.004)
    toe = p[:, 1].min()
    front = np.clip((toe + 0.10 - p[:, 1]) / 0.10, 0, 1)
    p[:, 2] = np.where(p[:, 2] > 0.01, np.minimum(p[:, 2], 0.075 - 0.028 * front ** 2 + 0.6 * np.clip(p[:, 1] - toe - 0.09, 0, 1)), p[:, 2])
    set_coords(shoe.data, p)
    relax(shoe, 4)
    cut(shoe, (0, 0, 0.108), (0, 0, 1))
    biggest_piece(shoe)
    # Sole: the outline of the shoe, a little wider, with a heel.
    p = coords(shoe.data)
    low = p[p[:, 2] < 0.03]
    c = low.mean(0)
    angles = np.linspace(-math.pi, math.pi, 41)[:-1]
    a = np.arctan2(low[:, 1] - c[1], (low[:, 0] - c[0]) * 2.2)
    outline = []
    for t in angles:
        near = np.abs((a - t + math.pi) % (2 * math.pi) - math.pi) < 0.12
        pts = low[near] if near.any() else low
        far = pts[np.argmax((pts[:, 0] - c[0]) ** 2 * 4.8 + (pts[:, 1] - c[1]) ** 2)]
        outline.append(far)
    outline = np.array(outline)
    for _ in range(2):
        outline = (np.roll(outline, 1, 0) + 2 * outline + np.roll(outline, -1, 0)) / 4
    out = outline[:, :2] - c[:2]
    out /= np.linalg.norm(out, axis=1)[:, None]
    heel = outline[:, 1] > c[1] + 0.055
    ring = lambda grow, z: [(x + o[0] * grow, y + o[1] * grow, z - (0.012 if h and z < 0.0 else 0)) for (x, y, _), o, h in zip(outline, out, heel)]
    rows = [ring(-0.002, 0.012), ring(0.004, 0.011), ring(0.0045, 0.002), ring(0.003, -0.004)]
    sole = grid(f"sole_{name}", list(map(list, zip(*rows))), closed=True)
    sole.data.materials.clear()

    def cap(bm):
        rim = [e for e in bm.edges if e.is_boundary and max(v.co.z for v in e.verts) < 0]
        bmesh.ops.holes_fill(bm, edges=rim, sides=0)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    edit(sole, cap)
    opening = max(loops(shoe), key=lambda r: np.mean([v.z for v in r]))
    return [shoe, sole]


def fit_hair(file, name, head, squeeze=(1, 1, 1), shift=(0, 0, 0)):
    """Borrows the hair of another model and seats it on this skull."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE / file))
    new = [o for o in bpy.data.objects if o not in before]
    bpy.context.view_layer.update()
    pick = {o.data.materials[0].name.split(".")[0]: o for o in new if o.type == "MESH" and o.data.materials}
    hair, body = pick["Hair"], pick["Body"]
    world = lambda o: np.array([tuple(o.matrix_world @ v.co) for v in o.data.vertices])
    h, b = world(hair), world(body)
    result = hair.copy()
    result.data = hair.data.copy()
    result.parent = None
    result.matrix_world = Matrix()
    result.name = result.data.name = name
    link(result)
    # Match skull to skull: the head above the ears.
    ours = coords(head.data)
    skull = lambda p, top: p[p[:, 2] > top - 0.10 * (top / 1.77)]
    theirs_top, ours_top = b[:, 2].max(), ours[:, 2].max()
    s1, s2 = skull(b, theirs_top), skull(ours, ours_top)
    s1 = s1[np.abs(s1[:, 0]) < theirs_top * 0.06]
    size = (s2.max(0) - s2.min(0)) / (s1.max(0) - s1.min(0)) * np.array(squeeze)
    size[2] = (size[0] + size[1]) / 2 * squeeze[2]
    mid1, mid2 = (s1.max(0) + s1.min(0)) / 2, (s2.max(0) + s2.min(0)) / 2
    mid1[2], mid2[2] = theirs_top, ours_top
    p = (h - mid1) * size + mid2 + np.array(shift)
    set_coords(result.data, p)
    # A receding hairline keeps the forehead clear for the word.
    line = lambda c: c.y > -0.035 + 0.55 * max(0, 0.058 - abs(c.x)) + 0.9 * max(0, 1.735 - c.z) * (abs(c.x) < 0.07)
    edit(result, lambda bm: bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(line(v.co) for v in f.verts) and f.calc_center_median().y < 0.035], context="FACES"))
    for o in new:
        if o != result:
            bpy.data.objects.remove(o)
    return result


def face_outwards(objects):
    """Turns pieces the right way out: their fronts must point away from the middle of the body."""
    for obj in objects:
        total = 0
        for p in obj.data.polygons:
            out = Vector((p.center.x, p.center.y - 0.03, 0))
            total += p.normal.dot(out.normalized()) * p.area
        if total < 0:
            edit(obj, lambda bm: bmesh.ops.reverse_faces(bm, faces=bm.faces))
            print("turned round", obj.name)


def main():
    started = time.time()
    bpy.ops.wm.open_mainfile(filepath=str(BUILD / "walker_1.blend"))
    o = bpy.data.objects
    tint = lambda parts, c: [setattr(p, "color", c) for p in parts]
    tint(tailor_jacket(o["jacket"]), (0.22, 0.24, 0.30, 1))
    print("jacket", round(time.time() - started, 1))
    tint(tailor_shirt(o["shirt"], o["skin"]), (0.85, 0.85, 0.80, 1))
    tint(make_tie(o["shirt"]), (0.5, 0.12, 0.12, 1))
    tint(make_belt(o["trousers"]), (0.16, 0.10, 0.07, 1))
    for s in (1, -1):
        tint(make_shoe(o["body"], s), (0.12, 0.10, 0.09, 1))
    face_outwards([x for x in o if x.name.startswith(("lapel", "collar", "flap", "welt", "tie_blade", "tie_band", "belt", "shirt_collar"))])
    edit(o["tie_knot"], lambda bm: bmesh.ops.recalc_face_normals(bm, faces=bm.faces))
    print("shoes", round(time.time() - started, 1))
    tint([fit_hair("male_1.glb", "hair_a", o["head"], (1.03, 1.03, 1.0))], (0.2, 0.14, 0.1, 1))
    tint([fit_hair("female_1.glb", "hair_b", o["head"], (1.03, 1.03, 1.0))], (0.2, 0.14, 0.1, 1))
    o["hair_b"].hide_render = True
    bpy.ops.wm.save_as_mainfile(filepath=str(BUILD / "walker_2.blend"))
    mid = (0, 0, 0.89)
    clay(str(BUILD), [("w_front", 0, mid, 1.85), ("w_turn", 35, mid, 1.85), ("w_side", 90, mid, 1.85), ("w_back", 180, mid, 1.85)])
    face = (0, -0.03, 1.64)
    clay(str(BUILD), [("f_front", 0, face, 0.36), ("f_turn", 40, face, 0.36), ("f_back", 140, face, 0.36)])
    o["trousers"].hide_render = True
    clay(str(BUILD), [("f_feet", 50, (0, 0, 0.12), 0.5)])
    o["trousers"].hide_render = False
    chest = (0, 0, 1.33)
    clay(str(BUILD), [("c_front", 0, chest, 0.62), ("c_turn", 40, chest, 0.62), ("c_back", 150, chest, 0.62), ("c_feet", 50, (0, 0, 0.2), 0.62)])
    for p in o:
        if p.type == "MESH":
            print(f"{p.name} {len(p.data.polygons)}", end=", ")
    print("\nDONE", round(time.time() - started, 1))


main()
