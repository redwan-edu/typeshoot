"""The builder shared by every zombie after the Walker: mouths, outfits, texture layout, bakes, skeleton, movements, export.

A zombie's own script makes a `Zombie`, adds its parts and calls `finish`. Bodies come from sources.py.
"""
import hashlib
import json
import sys
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import *  # noqa: E402,F403
from walker_tears import gap  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "assets-source" / "zombies"
BUILD = SOURCE / "build"
OUT = ROOT / "public" / "assets" / "zombies"
STARTED = time.time()

# Every human-shaped zombie has the same bones as the Walker, so movements can be shared.
SPINE = ["hips", "spine_1", "spine_2", "spine_3", "spine_4", "spine_5", "neck_1", "neck_2", "head"]
BONES = {**{b: (SPINE[i - 1] if i else None) for i, b in enumerate(SPINE)}}
for _s in "lr":
    BONES.update({f"shoulder_{_s}": "spine_5", f"arm_{_s}": f"shoulder_{_s}", f"forearm_{_s}": f"arm_{_s}", f"hand_{_s}": f"forearm_{_s}",
                  f"thigh_{_s}": "hips", f"shin_{_s}": f"thigh_{_s}", f"foot_{_s}": f"shin_{_s}", f"toes_{_s}": f"foot_{_s}"})
HARD = ("metal", "plastic", "brass", "glass")  # things with real edges
FACE = {"jaw": "head", "eye_l": "head", "eye_r": "head", "word": "head"}


def say(*words):
    print("STEP", *words, round(time.time() - STARTED, 1), flush=True)


def smooth(low, high, v):
    t = np.clip((np.asarray(v, float) - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def bring(file, *names):
    """Copies objects out of another Blender file."""
    with bpy.data.libraries.load(str(BUILD / file)) as (inside, wanted):
        wanted.objects = [n for n in inside.objects if n in names]
    got = {}
    for n, o in zip([n for n in inside.objects if n in names], wanted.objects):
        o.parent = None
        o.modifiers.clear()
        o.animation_data_clear()
        o.matrix_world = Matrix()
        o.hide_render = False
        got[n] = link(o)
    missing = set(names) - set(got)
    if missing:
        raise KeyError(f"{file} has no {missing}")
    return got


def joints_of(points):
    """Fills in a full set of joints from the ones that matter. Left is +x; the right side is mirrored unless given."""
    j = {k: Vector(v) for k, v in points.items()}
    for k in [k for k in j if k.endswith("_l")]:
        j.setdefault(k[:-2] + "_r", Vector((-j[k].x, j[k].y, j[k].z)))
    low, high = j["hips"], j["neck_1"]
    for i in range(1, 6):
        t = (i - 0.45) / 5.2
        bow = j.get("chest", low.lerp(high, 0.6)) - low.lerp(high, 0.6)
        j.setdefault(f"spine_{i}", low.lerp(high, t) + bow * (1 - (2 * t - 1.1) ** 2) * 0.8)
    return j


def make_bones(j, height):
    """Bone name -> (parent, start, end)."""
    k = height / 1.8
    ends = {**{SPINE[i]: j[SPINE[i + 1]] for i in range(8)}, "head": j["head"] + Vector((0, 0, 0.13 * k))}
    for s in "lr":
        ends.update({f"shoulder_{s}": j[f"arm_{s}"], f"arm_{s}": j[f"forearm_{s}"], f"forearm_{s}": j[f"hand_{s}"], f"hand_{s}": j[f"grip_{s}"],
                     f"thigh_{s}": j[f"shin_{s}"], f"shin_{s}": j[f"foot_{s}"], f"foot_{s}": j[f"toes_{s}"], f"toes_{s}": j[f"tip_{s}"]})
    bones = {b: (parent, j[b], ends[b]) for b, parent in BONES.items()}
    bones["jaw"] = ("head", j["jaw"], j["jaw"] + Vector((0, -0.09 * k, -0.05 * k)))
    for s in "lr":
        bones[f"eye_{s}"] = ("head", j[f"eye_{s}"], j[f"eye_{s}"] + Vector((0, -0.03 * k, 0)))
    bones["word"] = ("head", j["word"], j["word"] + Vector((0, -0.05 * k, 0)))
    return bones


def move(obj, change):
    """Reshapes an object: `change` gets all its points and returns where they go."""
    set_coords(obj.data, change(coords(obj.data).astype(np.float64)))


def stretch_limb(p, a, b, factor, near, far=None):
    """Lengthens everything past `a` along the line a-b, for points where near(p) is true."""
    a, b = np.array(a), np.array(b)
    d = (b - a) / np.linalg.norm(b - a)
    t = (p - a) @ d
    full = np.linalg.norm(b - a)
    extra = np.clip(t, 0, full) * (factor - 1)
    return p + d * (extra * near(p))[:, None]


def flatten_brow(obj, centre, across, up):
    """Smooths the forehead into one clean curve, so a word sits flat on it."""
    def change(p):
        c = np.array(centre)
        q = (p - c) / np.array([across, 1, up])
        far = np.hypot(q[:, 0], q[:, 2])
        use = (far < 1.5) & (np.abs(p[:, 1] - c[1]) < 0.05)
        x, z = p[use, 0] - c[0], p[use, 2] - c[2]
        table = np.stack([np.ones_like(x), x, x * x, z, z * z], 1)
        fit, *_ = np.linalg.lstsq(table, p[use, 1], rcond=None)
        out = p.copy()
        out[use, 1] += (table @ fit - p[use, 1]) * (1 - smooth(0.7, 1.5, far[use]))
        return out
    move(obj, change)


def ray_front(obj, x, z):
    """The point of the surface seen from straight ahead."""
    hit = surface(obj).ray_cast(Vector((x, -3, z)), Vector((0, 1, 0)))[0]
    return hit


# ---- Mouths -----------------------------------------------------------------

def slit_mouth(obj, half_width, height, front):
    """Cuts the lips apart along a level line. Returns the upper and lower lip as lists of points, from right to left."""
    def change(bm):
        near = [f for f in bm.faces if (c := f.calc_center_median()).y < front + 0.02 and abs(c.z - height) < 0.05 and abs(c.x) < half_width + 0.03]
        geom = near + list({e for f in near for e in f.edges}) + list({v for f in near for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, height), plane_no=(0, 0, 1), dist=1e-5)
        on = lambda v: abs(v.co.z - height) < 2e-5 and abs(v.co.x) < half_width and v.co.y < front
        line = [e for e in bm.edges if all(on(v) for v in e.verts)]
        # Keep only the outermost line, in case the plane also passed through something inside.
        bmesh.ops.split_edges(bm, edges=line)
        bm.verts.ensure_lookup_table()
        upper, lower = {}, {}
        for v in bm.verts:
            if on(v) and v.is_boundary:
                middle = sum((f.calc_center_median().z for f in v.link_faces), 0) / max(1, len(v.link_faces))
                (upper if middle > height else lower)[v.index] = v.co.x
        for v in upper:
            bm.verts[v].co.z += 0.0004
        for v in lower:
            bm.verts[v].co.z -= 0.0004
        order = lambda side: [tuple(bm.verts[i].co) for i, _ in sorted(side.items(), key=lambda kv: kv[1])]
        return order(upper), order(lower)
    return edit(obj, change)


def mouth_cavity(name, upper, lower, depth, tall, throat):
    """The wet inside of a mouth, sewn to the lips. Upper half follows the head, lower half the jaw."""
    n = 22
    even = lambda line: np.stack([np.interp(np.linspace(0, 1, n), np.linspace(0, 1, len(line)), [q[k] for q in line]) for k in range(3)], 1)
    up, down = even(upper), even(lower)
    middle = (up.mean(0) + down.mean(0)) / 2
    rings, weights = [], []
    bulge = np.sin(np.linspace(0.12, 1, n) * np.pi * 0.5) * np.sin(np.linspace(1, 0.12, n) * np.pi * 0.5)
    bulge /= bulge.max()
    for t in np.linspace(0, 1, 8):
        open_ = np.sin(min(t * 1.35, 1) * np.pi * 0.62) * tall
        wide = 1 - 0.75 * t ** 2.2
        for line, sign in ((up, 1), (down, -1)):
            q = line.copy()
            q[:, 0] = middle[0] + (q[:, 0] - middle[0]) * wide
            q[:, 1] = q[:, 1] * (1 - t) + (np.maximum(q[:, 1], middle[1]) * 0.25 + throat[1] * 0.75) * t
            q[:, 1] = np.maximum(q[:, 1], line[:, 1] + min(t * depth, 0.004))
            q[:, 2] = q[:, 2] * (1 - t) + throat[2] * t + sign * open_ * bulge
            rings.append(q)
            weights.append(np.full(n, 0.5 - 0.5 * sign * (1 - 0.6 * t)))
    verts = np.vstack(rings)
    faces = []
    for k in range(7):
        for row, flip in ((0, False), (1, True)):
            a, b = (k * 2 + row) * n, ((k + 1) * 2 + row) * n
            for i in range(n - 1):
                f = (a + i, a + i + 1, b + i + 1, b + i)
                faces.append(f[::-1] if flip else f)
    last = 14 * n
    faces += [(last + i, last + i + 1, last + n + i + 1, last + n + i) for i in range(n - 1)]
    obj = make(name, verts, faces)
    obj["jaw"] = json.dumps(np.concatenate(weights).round(3).tolist())
    return obj


def teeth_row(name, line, count, length, upper, seed, inset=0.006, wide=0.8, missing=0.12, sharp=0.35):
    """A row of uneven teeth just behind a lip."""
    rng = np.random.default_rng(seed)
    line = np.array(line)
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    at = lambda s: np.array([np.interp(s, along, line[:, k]) for k in range(3)])
    verts, faces = [], []
    size = along[-1] / count
    down = -1 if upper else 1
    for i in range(count):
        if rng.random() < missing:
            continue
        s = (i + 0.5) * size
        c, d = at(s), at(min(s + 0.002, along[-1])) - at(max(s - 0.002, 0))
        d[2] = 0
        d /= max(np.linalg.norm(d), 1e-6)
        back = np.array([-d[1], d[0], 0])
        back = back if back[1] > 0 else -back
        middle = 1 - abs(i + 0.5 - count / 2) / (count / 2)
        long = length * (0.75 + 0.35 * rng.random()) * (0.8 + 0.3 * middle)
        w = size * wide * (0.85 + 0.25 * rng.random())
        lean = d * rng.normal(0, 0.10) + back * rng.normal(0.02, 0.10)
        c = c + back * inset
        base = len(verts)
        for t, k in ((-0.45, 0.85), (0.0, 1.0), (0.55, 0.94), (0.88, 0.70), (1.0, sharp)):
            mid = c + np.array([0, 0, down * t * long]) + lean * t * long
            for a in np.linspace(0, 2 * np.pi, 8, endpoint=False):
                verts.append(mid + d * np.cos(a) * w * 0.5 * k + back * np.sin(a) * w * 0.34 * k)
        for r in range(4):
            for q in range(8):
                f = (base + r * 8 + q, base + r * 8 + (q + 1) % 8, base + (r + 1) * 8 + (q + 1) % 8, base + (r + 1) * 8 + q)
                faces.append(f if upper else f[::-1])
        faces.append(tuple(base + 32 + q for q in range(8)))
    obj = make(name, verts, faces)
    edit(obj, lambda bm: bmesh.ops.recalc_face_normals(bm, faces=bm.faces))
    return obj


def jaw_share(p, line_height, half_width, front, hinge, chin, round_=0.0):
    """How much each point of the skin follows the jaw, 0 to 1. Sharp between the lips, soft across the cheeks.
    `round_` holds the corners of the lower lip back, so a wide open mouth is oval and not a slot."""
    beside = np.maximum(np.abs(p[:, 0]) - half_width, 0)
    behind = np.maximum(p[:, 1] - front, 0)
    soft = 0.0003 + 0.55 * np.hypot(beside, behind)
    slope = line_height + (hinge[2] - line_height) * np.clip((p[:, 1] - front) / max(hinge[1] - front, 1e-4), 0, 1)
    below = smooth(-1, 1, (slope - p[:, 2]) / soft)
    ahead = 1 - smooth(hinge[1] - 0.045, hinge[1] + 0.005, p[:, 1])
    under = smooth(chin - 0.055, chin - 0.012, p[:, 2])
    corner = round_ * smooth(0.25, 1.0, np.abs(p[:, 0]) / half_width) * np.exp(-np.maximum(line_height - p[:, 2], 0) / 0.022)
    return below * ahead * under * (1 - corner)


def open_mouth(body, line, wide, front, hinge, chin, degrees, count=(10, 10), long=(0.02, 0.02), seed=5, wide_teeth=0.7, sharp=(0.3, 0.3), arch=0.0, inset=0.007, depth=0.05, throat=None, round_=0.8, missing=0.1, cut_front=-0.02):
    """Cuts a mouth in a closed face and opens it. Returns the lining and both rows of teeth.
    How much each point follows the jaw is kept on the mesh as "jaw_share"."""
    upper, lower = (np.array(l) for l in slit_mouth(body, wide, line, cut_front))
    share_of = lambda p: jaw_share(np.asarray(p, float), line, wide, front, hinge, chin, round_)
    teeth_up = teeth_row("teeth_up", upper, count[0], long[0], True, seed, inset=inset, wide=wide_teeth, missing=missing, sharp=sharp[0])
    teeth_low = teeth_row("teeth_low", lower, count[1], long[1], False, seed + 3, inset=inset, wide=wide_teeth, missing=missing, sharp=sharp[1])
    move(teeth_low, lambda p: bend(p, np.ones(len(p)), hinge, degrees))

    def raised(p, above):
        out = np.array(p, float)
        out[:, 2] += arch * above * np.clip(1 - (p[:, 0] / wide) ** 2, 0, 1) * np.exp(-np.abs(p[:, 2] - line) / 0.018) * (p[:, 1] < front + 0.04)
        return out
    share = share_of(coords(body.data)).astype(np.float32)
    body.data.attributes.new("jaw_share", "FLOAT", "POINT").data.foreach_set("value", share)
    move(body, lambda p: raised(bend(p, share, hinge, degrees), p[:, 2] > line))
    move(teeth_up, lambda p: raised(p, 1.0))
    body["lips"] = json.dumps(np.vstack([raised(upper, 1.0), bend(lower, share_of(lower), hinge, degrees)]).round(4).tolist())
    cavity = mouth_cavity("cavity", raised(upper, 1.0), bend(lower, share_of(lower), hinge, degrees), depth, 0.006, throat or (0, hinge[1] + 0.02, line - 0.01))
    return cavity, teeth_up, teeth_low


# ---- Eyes ---------------------------------------------------------------------

def eyeballs(joints, radius):
    made = []
    for s in "lr":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=radius, location=joints[f"eye_{s}"], rotation=(math.pi / 2, 0, 0))
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        made.append(bpy.context.object)
    eyes = join("eyes", made)
    for o in made:
        bpy.data.objects.remove(o)
    return eyes


# ---- The zombie ------------------------------------------------------------------

class Zombie:
    def __init__(self, name, joints, size=2048):
        self.name, self.size = name, size
        self.joints = joints
        self.height = joints["head"].z / 0.9
        self.folder = BUILD / name
        self.folder.mkdir(parents=True, exist_ok=True)
        self.parts, self.notes = {}, {}
        self.names = list(BONES) + list(FACE)
        self.extra_bones = {}
        self.dropped_bones = set()  # for bodies without legs
        self.whole = None  # the body before parts were cut off, for working out weights

    def add(self, name, obj, kind, weights="near", density=1.0, group="common", high=None, rips=(), pictures=None, piece=None, uv=None, seams=None, finished=False):
        """Adds one part.
        weights   "skin": worked out from the skeleton. "near": copied from the skin. "bone:x": all one bone.
                  "mouth": the lining made by mouth_cavity. "own": the object already has them.
        group     parts in the same place that are never worn together need different groups
        piece     name of a separate piece that can come off, such as a helmet
        uv        "own" keeps the object's layout, "smart" makes one for loose shapes, otherwise it is cut along `seams`
        finished  True for parts whose pictures are already painted in our own format
        """
        obj.name = obj.data.name = name
        if uv is None:
            uv = "own" if pictures else "panels"
        if uv == "smart":
            activate(obj)
            while obj.data.uv_layers:
                obj.data.uv_layers.remove(obj.data.uv_layers[0])
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
            bpy.ops.object.mode_set(mode="OBJECT")
        if seams:
            regions_to_seams(obj, seams)
        self.parts[name] = dict(obj=obj, kind=kind, weights=weights, density=density, group=group, high=high, rips=[list(r) for r in rips], pictures=pictures or {}, piece=piece, uv=uv, finished=finished)
        return obj

    def low(self, name, obj, count, *args, **kwargs):
        """Adds a lighter copy of a detailed part and remembers the original, so its folds can be baked."""
        obj.name = obj.data.name = f"{name}_high"
        light = copy(obj, name)
        reduce_to(light, count)
        return self.add(name, light, *args, high=obj, **kwargs)

    def enlarge(self, k):
        """Makes everything `k` times as big. Clothes are fitted at normal size first, because the cloth settings suit that."""
        seen = [o for p in self.parts.values() for o in (p["obj"], p["high"]) if o is not None] + ([self.whole] if self.whole else [])
        for o in seen:
            set_coords(o.data, coords(o.data) * k)
        self.joints = {n: v * k for n, v in self.joints.items()}
        self.extra_bones = {n: (parent, a * k, b * k) for n, (parent, a, b) in self.extra_bones.items()}
        for p in self.parts.values():
            p["rips"] = [["ball", [[x * k for x in r[1][0]], [x * k for x in r[1][1]]]] if r[0] == "ball" else ["slash", [x * k for x in r[1]]] for r in p["rips"]]
        self.height *= k

    # -- weights --

    def skeleton(self):
        bones = {n: b for n, b in make_bones(self.joints, self.height).items() if n not in self.dropped_bones}
        bones.update(self.extra_bones)
        return make_skeleton(self.name, bones)

    def skin_weights(self, arm, body):
        """Lets Blender work out the weights on a closed shell, then copies them to the real skin."""
        shape = shell(close_holes(copy(body, "weight_shell")), 0.0, 0.0085 * self.height / 1.8, 1)
        biggest_piece(shape)
        reduce_to(shape, 16000)
        shape.vertex_groups.clear()
        for b in arm.data.bones:
            b.use_deform = b.name in BONES
        activate(shape, arm)
        bpy.context.view_layer.objects.active = arm
        bpy.ops.object.parent_set(type="ARMATURE_AUTO")
        table = weights_of(shape, self.names)
        bare = table.sum(1) < 0.5
        if bare.mean() > 0.2:
            raise RuntimeError(f"{bare.mean():.0%} of the skin got no weights")
        out = nearest_weights(coords(body.data), coords(shape.data)[~bare], table[~bare], 5)
        bpy.data.objects.remove(shape)
        for b in arm.data.bones:
            b.use_deform = True
        return smooth_table(body, out, 2)

    def give_weights(self, arm, tweak=None):
        col = self.names.index
        skins = [n for n, p in self.parts.items() if p["weights"] == "skin"]
        tables = {}
        shared = self.skin_weights(arm, self.whole) if self.whole else None
        for n in skins:
            obj = self.parts[n]["obj"]
            t = self.skin_weights(arm, obj) if shared is None else nearest_weights(coords(obj.data), coords(self.whole.data), shared, 3)
            stored = obj.data.attributes.get("jaw_share")
            if stored or "jaw_share" in self.notes:
                if stored:
                    share = np.empty(len(obj.data.vertices), np.float32)
                    stored.data.foreach_get("value", share)
                else:
                    share = jaw_share(coords(obj.data), **self.notes["jaw_share"])
                t[:, col("jaw")] = t[:, col("head")] * share + (t[:, col("neck_1")] + t[:, col("neck_2")]) * share * 0.8
                rest = t[:, :len(BONES)]
                rest[:] *= ((1 - t[:, col("jaw")]) / np.maximum(rest.sum(1), 1e-6))[:, None]
            if tweak:
                t = tweak(n, obj, coords(obj.data), t, col)
            tables[n] = t
        for n, p in self.parts.items():
            if p["weights"] == "own":
                tables[n] = weights_of(p["obj"], self.names)
        base = skins or [n for n, p in self.parts.items() if p["weights"] == "own"]
        skin_p = np.vstack([coords(self.parts[n]["obj"].data) for n in base]) if base else None
        skin_w = np.vstack([tables[n] for n in base]) if base else None
        for n, p in self.parts.items():
            obj, how = p["obj"], p["weights"]
            if n not in tables:
                q = coords(obj.data)
                t = np.zeros((len(q), len(self.names)), np.float32)
                if how.startswith("bone:"):
                    t[:, col(how[5:])] = 1
                elif how == "eyes":
                    t[:, col("eye_l")] = q[:, 0] > 0
                    t[:, col("eye_r")] = q[:, 0] <= 0
                elif how == "mouth":
                    share = np.array(json.loads(obj["jaw"]))
                    t[:, col("jaw")], t[:, col("head")] = share, 1 - share
                elif how.startswith("like:"):
                    host = how[5:]
                    t = nearest_weights(q, coords(self.parts[host]["obj"].data), tables[host])
                else:
                    free = skin_w.copy()
                    free[:, col("head")] += free[:, col("jaw")]
                    free[:, col("jaw")] = 0
                    t = smooth_table(obj, nearest_weights(q, skin_p, free), 6)
                if tweak:
                    t = tweak(n, obj, q, t, col)
                tables[n] = t
            set_weights(obj, self.names, tables[n])

    # -- textures --

    def lay_out(self, margin=0.004):
        objects = [p["obj"] for p in self.parts.values()]
        own = {n for n, p in self.parts.items() if p["uv"] in ("own", "smart")}
        for n in own:
            uvs = self.parts[n]["obj"].data.uv_layers
            keep = uvs.active.name
            for other in [u.name for u in uvs if u.name != keep]:
                uvs.remove(uvs[other])
        layout(objects, lambda n: self.parts[n]["density"], own, margin)

    def bake(self):
        parts = {n: p["obj"] for n, p in self.parts.items()}
        ids = {n: i + 1 for i, n in enumerate(parts)}
        lows = {n: copy(parts[n], f"{n}_low") for n, p in self.parts.items() if p["high"] is not None}
        for n, o in parts.items():
            o.data.materials.clear()
            o.data.materials.append(bpy.data.materials.new(f"slot_{n}"))
        groups = {}
        for n, p in self.parts.items():
            groups.setdefault(p["group"], []).append(parts[n])
        merged = {g: join(f"merged_{g}", objects) for g, objects in groups.items()}
        show = lambda *seen: [setattr(x, "hide_render", x not in seen) for x in bpy.data.objects if x.type == "MESH"]
        baker = Baker(list(merged.values()), self.size, self.folder)

        def save(name, channels=3, kind=np.float16):
            pixels = np.empty(self.size * self.size * 4, np.float32)
            baker.image.pixels.foreach_get(pixels)
            pixels = pixels.reshape(self.size, self.size, 4)[::-1, :, :channels]
            np.save(self.folder / f"{name}.npy", pixels.astype(kind))
        baker.save = save

        def position(nodes, links, part, socket):
            g = nodes.new("ShaderNodeNewGeometry")
            add = nodes.new("ShaderNodeVectorMath")
            add.inputs[1].default_value = (5, 5, 5)
            links.new(g.outputs["Position"], add.inputs[0])
            links.new(add.outputs[0], socket)

        def identity(nodes, links, part, socket):
            v = ids[part] / 128
            socket.default_value = (v, v, v, 1)

        def sample(nodes, links, part, which):
            image = self.parts[part]["pictures"].get(which)
            if image is None:
                return None
            uv = nodes.new("ShaderNodeUVMap")
            uv.uv_map = "src"
            t = nodes.new("ShaderNodeTexImage")
            t.image = bpy.data.images[image] if isinstance(image, str) else image
            links.new(uv.outputs[0], t.inputs[0])
            return t

        def picture(which):
            def source(nodes, links, part, socket):
                t = sample(nodes, links, part, "colour" if which == "alpha" and "alpha" not in self.parts[part]["pictures"] else which)
                if t is None or (which == "alpha" and "alpha" not in self.parts[part]["pictures"]):
                    socket.default_value = (1, 1, 1, 1) if which == "alpha" else (0, 0, 0, 1)
                else:
                    links.new(t.outputs["Alpha" if which == "alpha" else "Color"], socket)
            return source

        def skin_normal(nodes, links, part):
            s = nodes.new("ShaderNodeBsdfDiffuse")
            t = sample(nodes, links, part, "normal")
            if t is not None:
                n = nodes.new("ShaderNodeNormalMap")
                n.uv_map = "src"
                if self.parts[part]["finished"]:  # our own pictures keep something else in blue, so work blue out
                    split = nodes.new("ShaderNodeSeparateColor")
                    links.new(t.outputs[0], split.inputs[0])
                    square = []
                    for k in (0, 1):
                        m = nodes.new("ShaderNodeMath")
                        m.operation = "MULTIPLY_ADD"
                        links.new(split.outputs[k], m.inputs[0])
                        m.inputs[1].default_value, m.inputs[2].default_value = 2, -1
                        q = nodes.new("ShaderNodeMath")
                        q.operation = "MULTIPLY"
                        links.new(m.outputs[0], q.inputs[0]), links.new(m.outputs[0], q.inputs[1])
                        square.append(q)
                    total = nodes.new("ShaderNodeMath")
                    links.new(square[0].outputs[0], total.inputs[0]), links.new(square[1].outputs[0], total.inputs[1])
                    left = nodes.new("ShaderNodeMath")
                    left.operation, left.use_clamp = "SUBTRACT", True
                    left.inputs[0].default_value = 1
                    links.new(total.outputs[0], left.inputs[1])
                    root = nodes.new("ShaderNodeMath")
                    root.operation = "SQRT"
                    links.new(left.outputs[0], root.inputs[0])
                    back = nodes.new("ShaderNodeMath")
                    back.operation = "MULTIPLY_ADD"
                    links.new(root.outputs[0], back.inputs[0])
                    back.inputs[1].default_value = back.inputs[2].default_value = 0.5
                    whole = nodes.new("ShaderNodeCombineColor")
                    links.new(split.outputs[0], whole.inputs[0]), links.new(split.outputs[1], whole.inputs[1]), links.new(back.outputs[0], whole.inputs[2])
                    links.new(whole.outputs[0], n.inputs["Color"])
                else:
                    links.new(t.outputs[0], n.inputs["Color"])
                links.new(n.outputs[0], s.inputs["Normal"])
            return s.outputs[0]

        for p in self.parts.values():
            for which, image in p["pictures"].items():
                image = bpy.data.images[image] if isinstance(image, str) else image
                if which not in ("colour", "alpha"):
                    image.colorspace_settings.name = "Non-Color"
        show(*merged.values())
        passes = [("position", emit(position), "EMIT", 3, np.float32), ("part", emit(identity), "EMIT", 1, np.float16), ("colour", emit(picture("colour")), "EMIT", 3, np.float16),
                  ("rough", emit(picture("rough")), "EMIT", 3, np.float16), ("alpha", emit(picture("alpha")), "EMIT", 1, np.float16), ("normal", skin_normal, "NORMAL", 3, np.float16)]
        if any(p["finished"] for p in self.parts.values()):
            passes.append(("solid", emit(picture("normal")), "EMIT", 3, np.float16))
        for name, build, kind, channels, dtype in passes:
            for n, o in parts.items():
                baker.fill(o.data.materials[0], build, n)
            bpy.context.scene.cycles.samples = 1
            baker.clear()
            activate(*merged.values())
            bpy.ops.object.bake(type=kind, margin=0, use_clear=False)
            save(name, channels, dtype)
        say("baked colours")
        plain = lambda nodes, links, part: nodes.new("ShaderNodeBsdfDiffuse").outputs[0]
        for n, low in lows.items():
            high = self.parts[n]["high"]
            show(low, high)
            low.data.materials.clear()
            low.data.materials.append(bpy.data.materials.new("low"))
            baker.fill(low.data.materials[0], plain, "low")
            baker.clear()
            activate(low, high)
            high.select_set(True)
            bpy.ops.object.bake(type="NORMAL", use_selected_to_active=True, cage_extrusion=0.012, max_ray_distance=0.03, margin=0, use_clear=False)
            save(f"folds_{n}")
        scene = bpy.context.scene
        scene.world = scene.world or bpy.data.worlds.new("w")
        scene.world.light_settings.distance = 0.12 * self.height
        scene.cycles.samples = 40
        baker.clear()
        for g, target in merged.items():
            show(*{merged.get("common", target), target})
            activate(target)
            bpy.ops.object.bake(type="AO", margin=0, use_clear=False)
        save("shade", 1)
        for x in list(merged.values()) + list(lows.values()):
            bpy.data.objects.remove(x)
        show(*bpy.data.objects)
        say("baked shading")
        return ids

    # -- outfits --

    def covered(self, skin, garments):
        """Faces of the skin that no one can ever see, because cloth lies over them in every direction."""
        trees = []
        for n in garments:
            o = self.parts[n]["obj"]
            trees.append((surface(o), self.parts[n]["rips"]))
        gone = np.zeros(len(skin.data.polygons), bool)
        reach = 0.05 * self.height
        for i, poly in enumerate(skin.data.polygons):
            c, normal = Vector(poly.center), Vector(poly.normal)
            side = normal.orthogonal().normalized()
            other = normal.cross(side)
            hidden = True
            for ray in (normal, normal + side * 1.2, normal - side * 1.2, normal + other * 1.2, normal - other * 1.2):
                ray = ray.normalized()
                found = False
                for tree, rips in trees:
                    hit = tree.ray_cast(c + normal * 1e-4, ray, reach)[0]
                    if hit is not None and (not rips or gap(rips, np.array([hit]))[0] > 0.018):
                        found = True
                        break
                if not found:
                    hidden = False
                    break
            gone[i] = hidden
        return gone

    def assemble(self, key, spec, targets=(9000, 2600), blend="zombie", limit=39000):
        """Joins the parts of one outfit, separate pieces apart, and makes the lighter versions."""
        chosen = spec["parts"]
        garments = [n for n in chosen if self.parts[n]["kind"] in ("cloth", "leather", "vest") and self.parts[n].get("weights") != "bone:head"]
        by_piece, made = {}, []
        for n in chosen:
            p = self.parts[n]
            new = copy(p["obj"], f"tmp_{n}")
            if p["kind"] == "skin" and garments:
                gone = self.covered(new, garments)
                edit(new, lambda bm: (bm.faces.ensure_lookup_table(), bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(gone)[0]], context="FACES")))
            if p["rips"]:
                c = np.array([tuple(f.center) for f in new.data.polygons])
                inside = gap(p["rips"], c) < -0.018
                edit(new, lambda bm: (bm.faces.ensure_lookup_table(), bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(inside)[0]], context="FACES")))
            tint = spec.get("tint", {}).get(n, spec.get("tint", {}).get(p["kind"], (1, 1, 1)))
            colours = new.data.color_attributes
            if p["finished"] and colours:
                attr = colours[0]
                attr.name = "Color"
                data = np.empty(len(attr.data) * 4, np.float32)
                attr.data.foreach_get("color", data)
                attr.data.foreach_set("color", (data.reshape(-1, 4) * np.array([*tint, 1], np.float32)).ravel())
            else:
                while colours:
                    colours.remove(colours[0])
                attr = colours.new("Color", "FLOAT_COLOR", "CORNER")
                attr.data.foreach_set("color", np.tile(np.array([*tint, 0.5], np.float32), len(new.data.loops)))
            for uv in [u.name for u in new.data.uv_layers if u.name != "atlas"]:
                new.data.uv_layers.remove(new.data.uv_layers[uv])
            new.data.materials.clear()
            new.data.materials.append(bpy.data.materials.get(blend) or bpy.data.materials.new(blend))
            for poly in new.data.polygons:
                poly.use_smooth = True
            if p["kind"] in HARD:
                new.data.set_sharp_from_angle(angle=math.radians(38))
            by_piece.setdefault(p["piece"], []).append(new)
        counts = []
        total = sum(triangles(o) for objects in by_piece.values() for o in objects)
        for piece, objects in by_piece.items():
            activate(*objects)
            if len(objects) > 1:
                bpy.ops.object.join()
            full = objects[0]
            if total > limit:
                reduce_to(full, int(limit * triangles(full) / total))
            full.data.color_attributes.active_color_name = "Color"
            full.data.color_attributes.render_color_index = full.data.color_attributes.find("Color")
            tail = f"_{piece}" if piece else ""
            full.name = full.data.name = f"{self.name}_{key}_0{tail}"
            made.append(full)
            for level, target in enumerate(targets, 1):
                low = copy(full, f"{self.name}_{key}_{level}{tail}")
                reduce_to(low, max(60, int(target * triangles(full) / total)))
                made.append(low)
        for level in range(len(targets) + 1):
            counts.append(sum(triangles(o) for o in made if f"_{key}_{level}" in o.name))
        say(f"outfit {key}: {counts} triangles")
        return made

    # -- movements --

    def add_moves(self, arm, clips):
        """Writes movements as one track each. A clip is a list of frames: (turn of each bone, shift of the hips)."""
        rest = {b.name: b.matrix_local.copy() for b in arm.data.bones}
        order = [b.name for b in arm.data.bones]
        parent = {b.name: b.parent.name if b.parent else None for b in arm.data.bones}
        order.sort(key=lambda n: sum(1 for _ in iter_parents(parent, n)))
        arm.animation_data_create()
        bpy.context.scene.render.fps = 24
        for b in arm.pose.bones:
            b.rotation_mode = "QUATERNION"
        for name, frames in clips.items():
            action = bpy.data.actions.new(name)
            arm.animation_data.action = action
            last = {}
            for f, (turns, shifts) in enumerate(frames):
                for n in order:
                    if n not in turns:
                        continue
                    up = parent[n]
                    while up and up not in turns:
                        up = parent[up]
                    # From a turn in the room to a turn relative to the parent bone.
                    change = (turns[up].inverted() @ turns[n]) if up else turns[n]
                    r = rest[n].to_quaternion()
                    q = r.inverted() @ change @ r
                    if n in last and q.dot(last[n]) < 0:
                        q.negate()
                    last[n] = q
                    b = arm.pose.bones[n]
                    b.rotation_quaternion = q
                    b.keyframe_insert("rotation_quaternion", frame=f)
                for n, shift in shifts.items():
                    b = arm.pose.bones[n]
                    b.location = rest[n].to_quaternion().inverted() @ Vector(shift)
                    b.keyframe_insert("location", frame=f)
            arm.animation_data.action = None
            track = arm.animation_data.nla_tracks.new()
            track.name = name
            strip = track.strips.new(name, 0, action)
            strip.name = name
            track.mute = True
        for b in arm.pose.bones:
            b.rotation_quaternion, b.location = (1, 0, 0, 0), (0, 0, 0)

    def borrowed_moves(self, posture=None, speed=None):
        """The Walker's movements, turned to fit this body's joints, with its own posture on top.
        posture: bone -> (x, y, z) degrees; everything beyond that bone turns with it. A clip's own entry wins over "all"."""
        saved = np.load(BUILD / "moves.npz")
        names = [str(n) for n in saved["names"]]
        head = {n: Vector(saved["heads"][i]) for i, n in enumerate(names)}
        ends = {n: Vector(saved["tails"][i]) for i, n in enumerate(names)}
        mine = make_bones(self.joints, self.height)
        # First lay our limbs the way the Walker's lie at rest.
        lay = {}
        for n in BONES:
            lay[n] = Quaternion()
            if n.split("_")[0] in ("arm", "forearm", "hand", "thigh", "shin", "foot", "toes"):
                lay[n] = (mine[n][2] - mine[n][1]).rotation_difference(ends[n] - head[n])
        legs = lambda j: (j["thigh_l"] - j["shin_l"]).length + (j["shin_l"] - j["foot_l"]).length
        scale = legs(self.joints) / legs(head)
        clips = {}
        for clip in ("idle", "walk", "attack"):
            extra = {**(posture or {}).get("all", {}), **(posture or {}).get(clip, {})}
            lean = {n: Quaternion() for n in BONES}
            for n, parent in BONES.items():
                own = Quaternion()
                if n in extra:
                    own = Matrix.Rotation(math.radians(extra[n][2]), 3, "Z").to_quaternion() @ Matrix.Rotation(math.radians(extra[n][1]), 3, "Y").to_quaternion() @ Matrix.Rotation(math.radians(extra[n][0]), 3, "X").to_quaternion()
                lean[n] = (lean[parent] if parent and not n.startswith("thigh") else Quaternion()) @ own
            frames = []
            for f in range(len(saved[f"{clip}_hips"])):
                turns = {n: lean[n] @ Quaternion(saved[f"{clip}_turns"][f][names.index(n)]) @ lay[n] for n in BONES}
                shift = Vector(saved[f"{clip}_hips"][f]) * scale
                shift.z -= self.lowest(turns, shift)
                frames.append((turns, {"hips": shift}))
            clips[clip] = frames
        return clips

    def place(self, turns, shift):
        """Where every joint ends up."""
        j, at = self.joints, {}
        for n, parent in BONES.items():
            at[n] = j[n] + Vector(shift) if parent is None else at[parent] + turns[parent] @ (j[n] - j[parent])
        return at

    def lowest(self, turns, shift):
        """Height of the lowest point of the feet."""
        at, j = self.place(turns, shift), self.joints
        low = []
        for s in "lr":
            foot, toes = f"foot_{s}", f"toes_{s}"
            heel = Vector((j[foot].x, j[foot].y + 0.03 * self.height / 1.8, 0))
            low.append((at[foot] + turns[foot] @ (heel - j[foot])).z)
            low.append((at[foot] + turns[foot] @ (Vector((j[toes].x, j[toes].y, 0)) - j[foot])).z)
            low.append((at[toes] + turns[toes] @ (Vector((j[f"tip_{s}"].x, j[f"tip_{s}"].y, 0)) - j[toes])).z)
        return min(low)

    # -- all together --

    def finish(self, outfits, clips=None, posture=None, bake=True, tweak=None, targets=(9000, 2600), margin=0.004, limit=39000):
        """Everything after shaping. Leaves the bakes and notes for paint.py, and writes the game model."""
        bake = bake and "nobake" not in sys.argv
        self.lay_out(margin)
        used = sum(uv_area(p["obj"]) for p in self.parts.values())
        say(f"layout: {used:.0%} of the texture used, {len(self.parts)} parts")
        ids = self.bake() if bake else {n: i + 1 for i, n in enumerate(self.parts)}
        arm = self.skeleton()
        self.names = [b.name for b in arm.data.bones]
        self.give_weights(arm, tweak)
        say("weights")
        made = []
        for key, spec in outfits.items():
            made += self.assemble(key, spec, targets, limit=limit)
        for m in made:
            m.parent = arm
            m.modifiers.clear()
            m.modifiers.new("skeleton", "ARMATURE").object = arm
        self.add_moves(arm, clips(self) if callable(clips) else clips or self.borrowed_moves(posture))
        notes = {
            "size": self.size, "height": self.height,
            "parts": {n: {"id": ids[n], "kind": p["kind"], "rips": p["rips"], "folds": p["high"] is not None, "finished": p["finished"]} for n, p in self.parts.items()},
            "joints": {n: [round(x, 5) for x in v] for n, v in self.joints.items()},
            "lips": [q for p in self.parts.values() if "lips" in p["obj"] for q in json.loads(p["obj"]["lips"])],
            **self.notes,
        }
        (self.folder / "notes.json").write_text(json.dumps(notes, default=lambda v: list(v)))
        bpy.ops.wm.save_as_mainfile(filepath=str(self.folder / "built.blend"), compress=True)
        OUT.mkdir(parents=True, exist_ok=True)
        activate(arm, *made)
        file = OUT / f"{self.name}.glb"
        bpy.ops.export_scene.gltf(
            filepath=str(file), export_format="GLB", use_selection=True, export_apply=False, export_yup=True,
            export_materials="PLACEHOLDER", export_vertex_color="ACTIVE", export_normals=True, export_tangents=False, export_skins=True, export_def_bones=False,
            export_animations=True, export_animation_mode="NLA_TRACKS", export_force_sampling=False, export_optimize_animation_size=True,
            export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, export_draco_position_quantization=13, export_draco_normal_quantization=9, export_draco_texcoord_quantization=12, export_draco_color_quantization=10,
        )
        say(f"EXPORTED {self.name} {file.stat().st_size / 1e6:.2f} MB")


def iter_parents(parent, n):
    while parent[n]:
        n = parent[n]
        yield n


def uv_area(obj):
    uv = np.empty(len(obj.data.loops) * 2, np.float32)
    obj.data.uv_layers["atlas"].data.foreach_get("uv", uv)
    uv = uv.reshape(-1, 2)
    start = np.array([p.loop_start for p in obj.data.polygons])
    count = np.array([p.loop_total for p in obj.data.polygons])
    total = 0.0
    for n in np.unique(count):
        q = uv[start[count == n][:, None] + np.arange(n)]
        x, y = q[..., 0], q[..., 1]
        total += np.abs((x * np.roll(y, -1, 1) - y * np.roll(x, -1, 1)).sum(1)).sum() / 2
    return total


def pieces_of(obj):
    """Splits a mesh into its loose pieces. Returns the piece number of each point, and each piece's box."""
    n = len(obj.data.vertices)
    root = np.arange(n)
    edges = np.empty(len(obj.data.edges) * 2, np.int32)
    obj.data.edges.foreach_get("vertices", edges)
    a, b = edges.reshape(-1, 2).T
    while True:
        low = np.minimum(root[a], root[b])
        new = root.copy()
        np.minimum.at(new, a, low)
        np.minimum.at(new, b, low)
        new = new[new]
        if (new == root).all():
            break
        root = new
    _, label = np.unique(root, return_inverse=True)
    p = coords(obj.data)
    boxes = []
    for k in range(label.max() + 1):
        q = p[label == k]
        boxes.append((q.min(0), q.max(0), len(q)))
    return label, boxes


# ---- Clothes ----------------------------------------------------------------------

def collider(body, voxel):
    """A closed, simple copy of the body for cloth to rest on. Open mouths must be closed first, or it becomes a hollow double wall."""
    return shell(close_holes(copy(body, "collide")), 0.001, voxel, 1)


def covering(body, name, grow, voxel, rounds, extras=(), close=0.0):
    """A loose layer over the body, before it is cut to shape."""
    whole = join(name, [body, *extras])
    whole.vertex_groups.clear()
    close_holes(whole)
    return shell(whole, grow, voxel, rounds, close)


def trouser_cut(body, name, j, top, bottom, grow=0.014, loose=(0.085, 0.078, 0.082), voxel=0.012, rounds=14, extras=()):
    """Trousers or shorts: from the waist at height `top` down to `bottom` (a height, or one per side)."""
    o = covering(body, name, grow, voxel, rounds, extras)
    cut(o, (0, 0, top), (0, 0, 1))
    k = (j["arm_l"].x - 0.02)
    low = bottom if isinstance(bottom, tuple) else (bottom, bottom)
    for s, side in ((1, "l"), (-1, "r")):
        # Arms and hands away from the hips.
        reach = max(abs(j[f"shin_{side}"].x), abs(j[f"foot_{side}"].x), abs(j[f"thigh_{side}"].x)) + loose[0] * 2.0
        cut(o, (reach * s, 0, 0), (s, 0, 0))
        cut(o, (0, 0, low[0 if s > 0 else 1]), (0, 0, -1), where=lambda c, s=s: c.x * s >= 0)
    biggest_piece(o)
    for s, side in ((1, "l"), (-1, "r")):
        a, b, c = j[f"thigh_{side}"], j[f"shin_{side}"], j[f"foot_{side}"]
        widen(o, a, b, loose[0], loose[1], lambda p, s=s: p[:, 0] * s > 0, start_at=0)
        widen(o, b, c, loose[1], loose[2], lambda p, s=s: p[:, 0] * s > 0)
    relax(o, 6)
    even_edges(o, voxel)
    return o


def top_cut(body, name, j, bottom, neck, sleeve, grow=0.012, voxel=0.012, rounds=10, extras=(), sleeve_radius=None, close=0.01, armhole=0.0):
    """A vest, shirt or coat. `sleeve` is how much of the arm it covers: 0 cuts it at the shoulder, 1 upper arm, 2 to the wrist.
    `neck` is (centre y, radius x, radius y, height above which it opens)."""
    o = covering(body, name, grow, voxel, rounds, extras, close)
    cut(o, (0, 0, bottom), (0, 0, -1))
    neck_hole(o, (0, neck[0]), (neck[1], neck[2]), neck[3])
    cut(o, (0, 0, neck[3] + 0.11), (0, 0, 1), where=lambda c: abs(c.x) < 0.14)
    for s, side in ((1, "l"), (-1, "r")):
        a, b, c = j[f"arm_{side}"], j[f"forearm_{side}"], j[f"hand_{side}"]
        amount = sleeve[0 if s > 0 else 1] if isinstance(sleeve, tuple) else sleeve
        if amount <= 0:
            normal = Vector(((b - a).x, 0, (b - a).z)).normalized()
            normal = (normal + Vector((s * 0.9, 0, 0.25))).normalized()
            cut(o, a - Vector((s * armhole, 0, 0)), normal, where=lambda q, s=s, a=a: q.x * s > a.x * s - 0.14 and q.z > bottom + 0.1)
        else:
            start, end, t = (a, b, amount) if amount <= 1 else (b, c, amount - 1)
            along = (end - start).normalized()
            near = 0.17 * j["head"].z / 1.62
            cut(o, start.lerp(end, t), along, where=lambda q, s=s, st=start, al=along: q.x * s > a.x * s - 0.02 and (q - st).dot(al) > 0 and (q - st - al * (q - st).dot(al)).length < near)
    biggest_piece(o)
    if sleeve_radius:
        for s, side in ((1, "l"), (-1, "r")):
            a, b, c = j[f"arm_{side}"], j[f"forearm_{side}"], j[f"hand_{side}"]
            far = lambda p, s=s: p[:, 0] * s > a.x * s * 1.15
            widen(o, a, b, sleeve_radius, sleeve_radius, far, start_at=0.35)
            widen(o, b, c, sleeve_radius, sleeve_radius * 0.92, far)
    relax(o, 5)
    even_edges(o, voxel)
    return o


def hang(obj, bodies, pin, frames, space=0.005, **cloth):
    """Drapes a garment, making sure it starts and ends outside the body.
    The result is kept, so building again with the same garment, body and settings is quick."""
    faces = np.empty(len(obj.data.loops), np.int32)
    obj.data.loops.foreach_get("vertex_index", faces)
    key = hashlib.sha1(b"1")
    for part in (coords(obj.data).round(6), faces, np.asarray(pin(coords(obj.data))).round(5), *(coords(b.data).round(6) for b in bodies)):
        key.update(np.ascontiguousarray(part).tobytes())
    key.update(json.dumps([frames, space, sorted(cloth.items())]).encode())
    kept = BUILD / "cloth" / f"{key.hexdigest()[:20]}.npy"
    if kept.exists():
        set_coords(obj.data, np.load(kept))
        return obj
    trees = [surface(b) for b in bodies]
    for tree in trees:
        for _ in range(2):
            push_out(obj, tree, space * 1.6)
            relax(obj, 1)
        push_out(obj, tree, space * 1.6)
    drape(obj, bodies, pin, frames, gap=space * 0.8, **cloth)
    relax(obj, 2)
    for tree in trees:
        push_out(obj, tree, space * 0.7)
    kept.parent.mkdir(parents=True, exist_ok=True)
    np.save(kept, coords(obj.data))
    return obj


def slimmer(p, chest, f, legs, arms, j):
    """Starves a body: narrows the trunk to `f` of its width out to `chest` metres, brings the arms in with it, and thins the limbs."""
    out = p.copy()
    side = np.where(p[:, 0] < 0, -1.0, 1.0)
    x = np.abs(p[:, 0])
    k = j["neck_1"].z
    hip = j["thigh_l"].z
    arm = smooth(chest * 1.35, chest * 1.7, x)
    on = np.maximum(smooth(hip - 0.16, hip, p[:, 2]) * smooth(k + 0.06, k - 0.03, p[:, 2]), arm)
    lost = np.minimum(x, chest) * (1 - f)
    x = x - lost * on
    trunk = on * (1 - arm)
    out[:, 1] = p[:, 1] + (0.04 - p[:, 1]) * (1 - f) * 1.1 * trunk
    q = np.stack([x, out[:, 1], out[:, 2]], 1)
    moved = Vector((-chest * (1 - f), 0, 0))
    for a, b, grow in ((j["arm_l"] + moved, j["forearm_l"] + moved, arms), (j["forearm_l"] + moved, j["hand_l"] + moved, arms), (j["thigh_l"], j["shin_l"], legs), (j["shin_l"], j["foot_l"], legs)):
        a, b = np.array(a), np.array(b)
        full = np.linalg.norm(b - a)
        d = (b - a) / full
        t = (q - a) @ d
        near = smooth(0.0, 0.10, t) * smooth(full + 0.03, full - 0.05, t) * (np.linalg.norm(q - (a + np.clip(t, 0, full)[:, None] * d), axis=1) < 0.16)
        away = q - (a + t[:, None] * d)
        q = q + away * ((grow - 1) * near)[:, None]
    q[:, 0] *= side
    return q, moved


def body_seams(j, waist):
    """Where a garment is sewn: front from back, and sleeves from the body."""
    def region(c):
        s = "l" if c.x > 0 else "r"
        a, b, d = j[f"arm_{s}"], j[f"forearm_{s}"], j[f"hand_{s}"]
        along = (b - a).normalized()
        if (c - a).dot(along) > 0.03 and abs(c.x) > abs(a.x) * 0.95:
            start, line = (b, (d - b).normalized()) if (c - b).dot((d - b).normalized()) > 0 else (a, along)
            middle = start + line * (c - start).dot(line)
            return (s, "front" if c.y < middle.y else "back")
        return ("body", "back" if c.y > waist else s)
    return region


def leg_seams(y):
    return lambda c: (c.x > 0, c.y > y)


def strap(name, points, width, thick, normals):
    """A flat band through the given points, lying along the given directions."""
    verts, faces = [], []
    points = [Vector(p) for p in points]
    for i, (p, n) in enumerate(zip(points, normals)):
        along = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
        n = Vector(n).normalized()
        side = along.cross(n).normalized() * width / 2
        for a, b in ((side, 0), (side, thick), (-side, thick), (-side, 0)):
            verts.append(p + a + n * b)
    for i in range(len(points) - 1):
        for k in range(4):
            faces.append((i * 4 + k, i * 4 + (k + 1) % 4, i * 4 + 4 + (k + 1) % 4, i * 4 + 4 + k))
    faces += [(0, 1, 2, 3), tuple(len(verts) - 1 - k for k in range(4))]
    o = make(name, verts, faces)
    edit(o, lambda bm: bmesh.ops.recalc_face_normals(bm, faces=bm.faces))
    return o


def tube(name, points, radii, sides=10, caps=True):
    """A round shape through a list of points."""
    points = [Vector(p) for p in points]
    verts, faces = [], []
    side = None
    for i, (p, r) in enumerate(zip(points, radii)):
        along = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
        side = along.orthogonal().normalized() if side is None else (side - along * side.dot(along)).normalized()
        other = along.cross(side)
        for a in np.linspace(0, 2 * math.pi, sides, endpoint=False):
            verts.append(p + side * math.cos(a) * r + other * math.sin(a) * r)
    for i in range(len(points) - 1):
        for k in range(sides):
            faces.append((i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k))
    if caps:
        faces += [tuple(range(sides))[::-1], tuple(len(verts) - sides + k for k in range(sides))]
    o = make(name, verts, faces)
    edit(o, lambda bm: bmesh.ops.recalc_face_normals(bm, faces=bm.faces))
    return o


def lathe(name, profile, place=None, sides=28):
    """A round shape turned from an outline of (radius, height) points."""
    verts = [(r * math.cos(a), r * math.sin(a), h) for r, h in profile for a in np.linspace(0, 2 * math.pi, sides, endpoint=False)]
    faces = [(i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k) for i in range(len(profile) - 1) for k in range(sides)]
    faces += [tuple(range(sides))[::-1], tuple(len(verts) - sides + k for k in range(sides))]
    o = make(name, verts, faces)
    edit(o, lambda bm: (bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5), bmesh.ops.recalc_face_normals(bm, faces=bm.faces)))
    if place is not None:
        o.data.transform(place)
    return o


def chain(name, points, wire=0.0055, long=0.042, wide=0.024):
    """Links of a chain along a line of points."""
    points = [Vector(p) for p in points]
    far = [0.0]
    for a, b in zip(points, points[1:]):
        far.append(far[-1] + (b - a).length)
    at = lambda d: Vector([float(np.interp(d, far, [p[k] for p in points])) for k in range(3)])
    pitch_ = long - wire * 2.6
    links = []
    for i in range(max(1, int(far[-1] / pitch_))):
        c, along = at((i + 0.5) * pitch_), (at((i + 1) * pitch_) - at(i * pitch_)).normalized()
        side = along.orthogonal().normalized()
        side = Matrix.Rotation(math.radians(90 * (i % 2) + 12 * math.sin(i * 2.1)), 3, along) @ side
        ring = [c + along * math.cos(t) * (long / 2 - wire) + side * math.sin(t) * (wide / 2 - wire * 0.5) for t in np.linspace(0, 2 * math.pi, 9)]
        links.append(tube(f"link{i}", ring, [wire] * 9, 5, caps=False))
    return merge(name, links)


def box(name, size, bevel=0.0, place=None):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = bpy.context.object
    o.name = o.data.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        m = o.modifiers.new("bevel", "BEVEL")
        m.width, m.segments = bevel, 2
        freeze(o)
    if place is not None:
        o.data.transform(place)
    return o


def merge(name, objects):
    """Joins and removes the originals."""
    o = join(name, objects)
    for x in objects:
        bpy.data.objects.remove(x)
    return o


# ---- Things several zombies share ------------------------------------------------

CLAY = {"skin": (0.62, 0.55, 0.5, 1), "cloth": (0.35, 0.4, 0.5, 1), "leather": (0.2, 0.15, 0.12, 1), "hair": (0.1, 0.1, 0.1, 1), "eyes": (0.95, 0.95, 0.9, 1),
        "mouth": (0.4, 0.05, 0.05, 1), "teeth": (0.9, 0.85, 0.6, 1), "flesh": (0.55, 0.1, 0.1, 1), "bone": (0.85, 0.8, 0.65, 1), "metal": (0.5, 0.5, 0.55, 1), "vest": (0.2, 0.22, 0.25, 1)}


def preview(z, names, tag="", head=0.30):
    """Clay pictures of one outfit, for checking shapes quickly."""
    for o in bpy.data.objects:
        if o.type == "MESH":
            o.hide_render = o.name not in names
    for n in names:
        z.parts[n]["obj"].color = CLAY.get(z.parts[n]["kind"], (0.5, 0.5, 0.5, 1))
    h = max(float(coords(z.parts[n]["obj"].data)[:, 2].max()) for n in names)
    middle, face = (0, 0, h / 2), (0, 0, z.joints["head"].z + 0.03 * z.height)
    clay(str(z.folder), [(f"p{tag}_front", 0, middle, h * 1.06), (f"p{tag}_turn", 40, middle, h * 1.06), (f"p{tag}_back", 180, middle, h * 1.06),
                         (f"p{tag}_face", 0, face, head), (f"p{tag}_side", 90, face, head)], (620, 760))
    for o in bpy.data.objects:
        o.hide_render = False


def load_body(name):
    """The prepared body and the pictures of its skin."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with bpy.data.libraries.load(str(BUILD / f"body_{name}.blend")) as (inside, wanted):
        wanted.objects = [n for n in inside.objects if n == "body" or n.startswith("extra")]
    got = {o.name: link(o) for o in wanted.objects}
    body = got.pop("body")
    return body, json.loads(body["pictures"]), got


def shoe(name, body, j, side, grow=0.007, high=0.075, sole=0.018):
    """A trainer or boot made to fit the foot, with a flat sole."""
    s = 1 if side == "l" else -1
    a = j[f"foot_{side}"]
    fit = covering(body, "tmp_fit", grow, 0.0065, 7, close=0.012)  # closes the gaps between the toes
    cut(fit, (0, 0, high), (0, 0.18, 1))
    cut(fit, (0, 0, 0), (-s, 0, 0))
    biggest_piece(fit)
    sole_obj = copy(fit, "tmp_sole")
    p = coords(fit.data)
    p[:, 2] = np.maximum(p[:, 2], sole * 0.75)
    set_coords(fit.data, p)
    # The sole: the outline of the foot, straight up and down, a little wider.
    cut(sole_obj, (0, 0, sole * 1.3), (0, 0, 1))
    close_holes(sole_obj)
    q = coords(sole_obj.data)
    middle = (q.min(0) + q.max(0)) / 2
    up = q[:, 2] > sole * 0.55
    q[:, 2] = np.where(up, sole, 0.0)
    q[:, :2] = middle[:2] + (q[:, :2] - middle[:2]) * 1.05
    set_coords(sole_obj.data, q)
    edit(sole_obj, lambda bm: (bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002), bmesh.ops.recalc_face_normals(bm, faces=bm.faces)))
    o = merge(name, [fit, sole_obj])
    reduce_to(o, 2200)
    return o


def loose_face_parts(body, mouth_height, eye_height, near=0.03):
    """For heads whose eyeballs, gums, teeth and tongue are loose pieces: which bone each piece belongs to."""
    label, boxes = pieces_of(body)
    main = max(range(len(boxes)), key=lambda k: boxes[k][2])
    owner = {}
    for k, (low, high, _) in enumerate(boxes):
        if k == main:
            continue
        c = (low + high) / 2
        if abs(c[2] - eye_height) < near and abs(c[0]) > 0.01:
            owner[k] = "eye_l" if c[0] > 0 else "eye_r"
        elif abs(c[2] - mouth_height) < 0.05:
            owner[k] = "head" if c[2] > mouth_height else "jaw"

    def apply(table, col):
        for k, bone in owner.items():
            m = label == k
            table[m] = 0
            table[m, col(bone)] = 1
        return table
    return apply, label, main


# ---- Shaping tools -------------------------------------------------------------------

def refine(obj, where, cuts=1):
    """Adds detail to the faces where `where(centre)` is true, so they can be bent smoothly."""
    def change(bm):
        faces = [f for f in bm.faces if where(f.calc_center_median())]
        edges = list({e for f in faces for e in f.edges})
        bmesh.ops.subdivide_edges(bm, edges=edges, cuts=cuts, use_grid_fill=True, smooth=0.6)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    edit(obj, change)
    return obj


def over(obj, others, below, space=0.005):
    """Lifts the lower part of a garment outside the one it hangs over."""
    p = coords(obj.data)
    tree = surface(*others)
    for i in np.nonzero(p[:, 2] < below)[0]:
        v = Vector(p[i])
        hit, normal, _, _ = tree.find_nearest(v, 0.08)
        if hit is None:
            continue
        d = (v - hit).dot(normal)
        if d < space:
            p[i] = v + normal * (space - d)
    set_coords(obj.data, p)
    relax(obj, 1)


def patch(garment, name, low, high, lift=0.003):
    """A piece of paper or cloth lying on the front of a garment, between two corners (x, z)."""
    o = copy(garment, name)
    for point, normal in (((low[0], 0, 0), (-1, 0, 0)), ((high[0], 0, 0), (1, 0, 0)), ((0, 0, low[1]), (0, 0, -1)), ((0, 0, high[1]), (0, 0, 1)), ((0, 0.04, 0), (0, 1, 0))):
        cut(o, point, normal)
    biggest_piece(o)
    normals = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get("normal", normals)
    set_coords(o.data, coords(o.data) + normals.reshape(-1, 3) * lift)
    return o


def pictures_of(obj):
    """Which picture of a borrowed model is its colour, direction, roughness and cut-out."""
    got = {}
    for n in obj.data.materials[0].node_tree.nodes:
        if n.type != "TEX_IMAGE" or n.image is None:
            continue
        for out in n.outputs:
            for l in out.links:
                kind = l.to_node.type
                if kind == "BSDF_PRINCIPLED" and l.to_socket.name == "Base Color" or kind == "MIX":
                    got.setdefault("colour", n.image)
                elif kind == "NORMAL_MAP":
                    got["normal"] = n.image
                elif kind in ("SEPARATE_COLOR", "SEPRGB"):
                    got.setdefault("rough", n.image)
                if out.name == "Alpha":
                    got["alpha"] = n.image
    return got


def borrow_hair(name, which, crown, half_width, half_depth, long=1.0, straggle=0.0, seed=1, hairline=None):
    """Hair made for the Walker (hair_a short, hair_b long), moved to another skull. `long` stretches what hangs below the ears."""
    hair = bring("walker_2.blend", which)[which]
    pictures = pictures_of(hair)
    hair.name = hair.data.name = name
    p = coords(hair.data).astype(np.float64)
    walker_crown, wide, deep = np.array([0, 0.005, 1.775]), 0.083, 0.098
    q = (p - walker_crown) * np.array([half_width / wide, half_depth / deep, (half_width / wide + half_depth / deep) / 2])
    if long != 1.0:
        start = -0.10
        hang = np.maximum(start - q[:, 2], 0)
        q[:, 2] -= hang * (long - 1)
        if straggle:
            rng = np.random.default_rng(seed)
            waves = rng.uniform(0, 6.28, 4)
            drift = hang * long
            q[:, 0] += np.sin(q[:, 2] * 21 + waves[0] + q[:, 1] * 50) * drift * straggle
            q[:, 1] += np.sin(q[:, 2] * 17 + waves[1] + q[:, 0] * 50) * drift * straggle
    set_coords(hair.data, q + np.array(crown))
    if hairline:
        edit(hair, lambda bm: bmesh.ops.delete(bm, geom=[f for f in bm.faces if not all(hairline(v.co) for v in f.verts)], context="FACES"))
    return hair, pictures


def torn_ring(name, centre, axis, radius, seed, thick=0.022, ragged=0.030, flat=None):
    """A ring of torn flesh with strips hanging off it, to hide the join of a part that can come off."""
    rng = np.random.default_rng(seed)
    c, a = Vector(centre), Vector(axis).normalized()
    u = a.orthogonal().normalized()
    w = a.cross(u)
    n, m = 40, 7
    lumps = rng.uniform(0.6, 1.4, n)
    lumps = (lumps + np.roll(lumps, 1) + np.roll(lumps, -1)) / 3
    slide = rng.normal(0, 1, n)
    slide = (slide + np.roll(slide, 1)) / 2
    verts, faces = [], []
    for i in range(n):
        t = i / n * 2 * math.pi
        d = u * math.cos(t) + w * math.sin(t)
        r = radius(t, d) if callable(radius) else radius
        for k in range(m):
            f = k / m * 2 * math.pi
            stretch = ragged * max(0, slide[i]) if math.sin(f) > 0.3 else 0
            verts.append(c + d * (r + math.cos(f) * thick * 0.55 * lumps[i]) + a * (math.sin(f) * (thick * lumps[i] + stretch) + slide[i] * 0.004))
    for i in range(n):
        for k in range(m):
            faces.append((i * m + k, ((i + 1) % n) * m + k, ((i + 1) % n) * m + (k + 1) % m, i * m + (k + 1) % m))
    o = make(name, verts, faces)
    edit(o, lambda bm: bmesh.ops.recalc_face_normals(bm, faces=bm.faces))
    return o


def loop_radius(loop, middle):
    """How far out a ring of points lies in a given direction."""
    out = [(Vector(p) - middle) for p in loop]
    return lambda t, d: max(out, key=lambda v: v.normalized().dot(d)).length


def edge_loops(obj):
    """The open edges of a mesh, as ordered lists of points."""
    def change(bm):
        left = {e for e in bm.edges if e.is_boundary}
        loops = []
        while left:
            e = left.pop()
            loop, end = [e.verts[0], e.verts[1]], e.verts[1]
            while True:
                nxt = next((x for x in end.link_edges if x in left), None)
                if nxt is None:
                    break
                left.discard(nxt)
                end = nxt.other_vert(end)
                loop.append(end)
            loops.append([tuple(v.co) for v in loop])
        return loops
    return edit(obj, change)


def stump(name, loop, direction, sink=0.02, bone=0.0, seed=3):
    """Closes the open end of a severed part with ragged meat, and a broken bone if `bone` is its radius."""
    pts = np.array(loop[:-1] if loop[0] == loop[-1] else loop)
    c, d = pts.mean(0), np.array(Vector(direction).normalized())
    rng = np.random.default_rng(seed)
    rings, n = [pts], len(pts)
    for t in (0.75, 0.5, 0.25):
        rings.append(c + (pts - c) * t + d * (rng.normal(0, sink * 0.45, (n, 1)) - sink * (1 - t)))
    verts = list(np.vstack(rings)) + [c - d * sink * 0.5]
    faces = []
    for r in range(3):
        for i in range(n):
            faces.append((r * n + i, r * n + (i + 1) % n, (r + 1) * n + (i + 1) % n, (r + 1) * n + i))
    faces += [(3 * n + i, 3 * n + (i + 1) % n, 4 * n) for i in range(n)]
    o = make(name, verts, faces)
    normal = sum((p.normal * p.area for p in o.data.polygons), Vector())
    if normal.dot(Vector(d)) < 0:
        edit(o, lambda bm: bmesh.ops.reverse_faces(bm, faces=bm.faces))
    if not bone:
        return o, None
    spike = tube(f"{name}_bone", [c - d * 0.05, c, c + d * 0.045, c + d * 0.07], [bone, bone * 1.05, bone * 0.8, bone * 0.25], 9)
    return o, spike


def bend(points, share, hinge, degrees):
    """Turns points about a level line through `hinge` (front goes down), each by its own share."""
    p = np.asarray(points, float)
    a = np.radians(degrees) * np.asarray(share)
    y, z = p[:, 1] - hinge[1], p[:, 2] - hinge[2]
    return np.stack([p[:, 0], hinge[1] + y * np.cos(a) - z * np.sin(a), hinge[2] + y * np.sin(a) + z * np.cos(a)], 1)


# ---- The Walker's body, for zombies that borrow it ---------------------------------------

LEGS = {f"{b}_{s}" for b in ("thigh", "shin", "foot", "toes") for s in "lr"}


def walker_joints():
    """The Walker's joints, by the names used here."""
    saved = np.load(BUILD / "moves.npz")
    names = [str(n) for n in saved["names"]]
    j = {n: Vector(saved["heads"][i]) for i, n in enumerate(names)}
    for s in "lr":
        j[f"grip_{s}"] = Vector(saved["tails"][names.index(f"hand_{s}")])
        j[f"tip_{s}"] = Vector(saved["tails"][names.index(f"toes_{s}")])
    return j


def walker_parts(face, suffix=""):
    """The Walker's bare body, hands, head and eyes, with their pictures. `face` mixes the head's own expressions."""
    from walker_build import jaw_weights
    got = bring("walker_1.blend", "body", "head", "hands", "eye_a", "eye_b")
    pictures = {n: pictures_of(o) for n, o in got.items()}
    for n, o in got.items():
        if n != "head" and o.data.shape_keys:
            rest = np.array([tuple(d.co) for d in o.data.shape_keys.key_blocks[0].data])
            o.shape_key_clear()
            set_coords(o.data, rest)
    head = got["head"]
    follow, hinge = jaw_weights(head)
    keys = head.data.shape_keys.key_blocks
    at = lambda k: np.array([tuple(d.co) for d in keys[k].data])
    base = at(0)
    p = base + sum(((at(k + 1) - base) * v for k, v in face.items()), np.zeros_like(base))
    head.shape_key_clear()
    set_coords(head.data, p)
    head.data.attributes.new("jaw_share", "FLOAT", "POINT").data.foreach_set("value", np.asarray(follow, np.float32))
    # Clean eyeballs in the same place: one of the originals is shaded inside out.
    for n in ("eye_a", "eye_b"):
        bpy.data.objects.remove(got.pop(n))
    eyes = eyeballs(walker_joints(), 0.0155)
    got["eyes"], pictures["eyes"] = eyes, {}
    if suffix:
        got = {n: o for n, o in got.items()}
        for n, o in got.items():
            o.name = n + suffix
    return got, pictures


# ---- Crawling ------------------------------------------------------------------------------

def aim(rest_along, rest_side, along, side):
    """The turn that takes one pair of directions to another."""
    def frame(a, s):
        a = Vector(a).normalized()
        s = Vector(s)
        s = (s - a * s.dot(a)).normalized()
        return Matrix((a, s, a.cross(s))).transposed()
    return (frame(along, side) @ frame(rest_along, rest_side).inverted()).to_quaternion()


def reach(rest, start, goal, bend):
    """Bends a limb of three joints from `start` so that its end reaches `goal`. `bend` is where the middle joint points.
    Returns the turns of both bones, and where the middle and end come to lie."""
    a, b, c = (Vector(x) for x in rest)
    upper, lower = (b - a).length, (c - b).length
    line = Vector(goal) - Vector(start)
    far = max(abs(upper - lower) * 1.05, min(line.length, (upper + lower) * 0.99))
    line.normalize()
    bend = Vector(bend)
    side = (bend - line * bend.dot(line)).normalized()
    along = (upper * upper - lower * lower + far * far) / (2 * far)
    middle = Vector(start) + line * along + side * math.sqrt(max(0, upper * upper - along * along))
    end = Vector(start) + line * far
    hinge_rest = (b - a).cross(c - b)
    hinge = (middle - Vector(start)).cross(end - middle)
    return aim(b - a, hinge_rest, middle - Vector(start), hinge), aim(c - b, hinge_rest, end - middle, hinge), middle, end


def pitch(degrees, roll=0.0, yaw=0.0):
    """Leaning forward by `degrees` (90 is face down), then rolling and turning."""
    r = math.radians
    return (Matrix.Rotation(r(yaw), 3, "Z") @ Matrix.Rotation(r(roll), 3, "Y") @ Matrix.Rotation(r(degrees), 3, "X")).to_quaternion()


def cycle(phase, planted=0.6):
    """One hand of a crawl. Returns how far back it is (0 in front, 1 behind) and how high it is lifted (0 to 1)."""
    phase %= 1
    if phase < planted:
        return phase / planted, 0.0
    t = (phase - planted) / (1 - planted)
    return 1 - t * t * (3 - 2 * t), math.sin(math.pi * t)


def even_rim(obj, rounds=14):
    """Smooths the outline of an open piece, which otherwise looks like a staircase."""
    def change(bm):
        rim = [(v, [e.other_vert(v) for e in v.link_edges if e.is_boundary]) for v in bm.verts if v.is_boundary]
        for _ in range(rounds):
            new = [(v, v.co.lerp(sum((o.co for o in near), Vector()) / len(near), 0.6)) for v, near in rim if near]
            for v, co in new:
                v.co = co
    edit(obj, change)


def tuck(obj, skin, where, space=0.004):
    """Pulls the part of a garment that lies under another one close to the body."""
    p = coords(obj.data)
    tree = surface(skin)
    for i in np.nonzero(where(p))[0]:
        hit, normal, _, _ = tree.find_nearest(Vector(p[i]), 0.1)
        if hit is not None and (Vector(p[i]) - hit).dot(normal) > space:
            p[i] = hit + normal * space
    set_coords(obj.data, p)


def plate(name, over_, keep, thick, voxel=0.012):
    """A stiff piece of armour cut from a layer over the body: only faces where `keep(centre)` is true."""
    o = copy(over_, name)
    edit(o, lambda bm: bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(f.calc_center_median())], context="FACES"))
    biggest_piece(o)
    even_rim(o)
    relax(o, 2)
    m = o.modifiers.new("thick", "SOLIDIFY")
    m.thickness, m.offset = thick, 1
    freeze(o)
    return o


def vertebra(centre, up, back, size=1.0):
    """One bone of a spine: a drum with a spike to the back and one to each side."""
    up, back = Vector(up).normalized(), Vector(back)
    back = (back - up * back.dot(up)).normalized()
    side = up.cross(back)
    c = Vector(centre)
    k = 0.024 * size
    drum = tube("v1", [c - up * k * 0.52, c - up * k * 0.40, c, c + up * k * 0.40, c + up * k * 0.52], [k * 0.78, k * 0.98, k * 0.80, k * 0.98, k * 0.78], 9)
    spike = tube("v2", [c + back * k * 0.6, c + back * k * 1.5 - up * k * 0.25, c + back * k * 2.35 - up * k * 0.65], [k * 0.42, k * 0.30, k * 0.20], 6)
    wings = [tube(f"v{i}", [c + side * x * k * 0.5 + back * k * 0.4, c + side * x * k * 1.35 + back * k * 0.75, c + side * x * k * 1.8 + back * k * 0.85], [k * 0.34, k * 0.24, k * 0.17], 5) for i, x in ((3, 1), (4, -1))]
    return merge("vertebra", [drum, spike, *wings])
