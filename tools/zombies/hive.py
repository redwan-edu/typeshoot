"""The Hive: six bodies fused into one crawling mass. Their arms are its legs, and each head has its own word.

Usage: blender -b --factory-startup -P tools/zombies/hive.py [-- shape | nobake]
Each body is posed first and fused to the mass in that pose, so the resting shape is already the crawling shape.
Every body is a separate piece (body_1 to body_6) that can be torn off; the mass has a wound under each.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cast_kit import *  # noqa: E402,F403

bpy.ops.wm.read_factory_settings(use_empty=True)
WAIST = Vector((0, 0.034, 1.090))
j0 = walker_joints()
# anchor: where the waist sits in the mass. up: where the spine points. face: how far the head turns (yaw, nod). hands: where each hand goes, and which way its elbow points.
FLOOR = 0.045
BODIES = [
    dict(skull=(0.95, 1.05, 6, 0.012), anchor=(0.02, -0.02, 0.50), up=(0.02, -0.86, 0.50), size=1.04, face=(4, 6), look={9: 0.9, 10: 0.5}, hair=None, shirt=False,
         hands={"l": ((0.40, -0.66, FLOOR), (0.9, 0.2, 0.8)), "r": ((-0.38, -0.60, FLOOR), (-0.9, 0.2, 0.8))}),
    dict(skull=(0.92, 1.02, -9, 0.0), anchor=(0.50, 0.12, 0.50), up=(0.62, -0.62, 0.50), size=1.00, face=(16, 4), look={2: 0.95, 12: 0.4}, hair="hair_b", shirt=True,
         hands={"l": ((1.24, -0.10, FLOOR), (0.7, 0.6, 0.9)), "r": ((0.62, -0.66, FLOOR), (0.1, 0.3, 1.0))}),
    dict(skull=(1.10, 0.95, -5, -0.004), anchor=(-0.50, 0.12, 0.48), up=(-0.66, -0.60, 0.46), size=1.05, face=(-14, 8), look={10: 0.85, 4: 0.6}, hair="hair_a", shirt=False,
         hands={"l": ((-0.66, -0.64, FLOOR), (-0.1, 0.3, 1.0)), "r": ((-1.28, -0.02, FLOOR), (-0.7, 0.6, 0.9))}),
    dict(skull=(0.90, 1.10, -12, 0.016), anchor=(0.30, 0.22, 0.86), up=(0.40, -0.40, 0.82), size=0.97, face=(8, 10), look={9: 0.4, 12: 0.8, 2: 0.3}, hair=None, shirt=True,
         hands={"l": ((0.98, -0.30, 1.08), (0.8, 0.3, -0.6)), "r": ((0.24, -0.52, 1.02), (-0.2, 0.1, -1.0))}),
    dict(skull=(1.02, 0.97, 9, 0.006), anchor=(-0.32, 0.22, 0.84), up=(-0.44, -0.44, 0.78), size=1.02, face=(-10, 6), look={2: 0.6, 10: 0.6, 9: 0.3}, hair="hair_b", shirt=False,
         hands={"l": ((-0.22, -0.46, 0.92), (0.2, 0.1, -1.0)), "r": ((-1.02, -0.22, 1.18), (-0.8, 0.3, -0.6))}),
    dict(skull=(1.05, 1.06, 2, 0.010), anchor=(0.00, 0.40, 1.10), up=(0.04, -0.22, 0.98), size=1.06, face=(-3, 12), look={9: 0.8, 2: 0.7}, hair="hair_a", shirt=True,
         hands={"l": ((0.62, -0.05, 1.74), (0.9, 0.2, -0.4)), "r": ((-0.56, -0.18, 1.50), (-0.9, 0.3, -0.4))}),
]
END = lambda i: "" if i == 0 else f"_{i + 1}"  # as in the game: head, head_2, ... head_6

# The weights of one plain body, and a shirt fitted to it, are used for all six.
got, pictures = walker_parts({})
plain = Zombie("hive_plain", j0)
plain.height = 1.8
whole = merge("whole", [copy(o, f"w_{n}") for n, o in got.items() if n != "eyes"])
arm0 = plain.skeleton()
plain.names = [b.name for b in arm0.data.bones]
table = plain.skin_weights(arm0, whole)
bpy.data.objects.remove(arm0)
col = plain.names.index
torso = merge("torso", [copy(got["body"], "t1"), copy(got["hands"], "t2")])
shirt0 = top_cut(torso, "shirt0", j0, 1.060, (0.062, 0.086, 0.088, 1.370), (1.45, 0.85), grow=0.011, voxel=0.0125, sleeve_radius=0.058)
hang(shirt0, [collider(whole, 0.0070)], lambda p: np.where(p[:, 2] > 1.425, 1.0, 0.0), 20, grow=0.015, mass=0.03, bend=0.9, stiff=20)
for o in got.values():
    bpy.data.objects.remove(o)
SPINE_ALL = SPINE[:6]
say("plain body")

joints, parts, wounds, RIPS = {}, [], [], []


def pose_of(b):
    """Where every bone of one body goes, as turns and places of its joints."""
    up = Vector(b["up"]).normalized()
    spine = Vector((0, 0, 1)).rotation_difference(up)
    turns = {n: spine for n in SPINE_ALL}
    straight = pitch(b["face"][1], 0, b["face"][0])
    for n, t in (("neck_1", 0.35), ("neck_2", 0.65), ("head", 1.0)):
        turns[n] = spine.slerp(straight, t)
    k = b["size"]
    at = {"hips": Vector(b["anchor"]) + (spine @ (j0["hips"] - WAIST)) * k}
    for n in SPINE[1:]:
        at[n] = at[BONES[n]] + turns[BONES[n]] @ (j0[n] - j0[BONES[n]]) * k
    for s, (goal, elbow) in b["hands"].items():
        n = f"shoulder_{s}"
        turns[n] = spine
        at[n] = at["spine_5"] + spine @ (j0[n] - j0["spine_5"]) * k
        start = at[n] + spine @ (j0[f"arm_{s}"] - j0[n]) * k
        rest = [j0[f"{x}_{s}"] * k for x in ("arm", "forearm", "hand")]
        turns[f"arm_{s}"], turns[f"forearm_{s}"], middle, end = reach(rest, start, goal, elbow)
        at[f"arm_{s}"], at[f"forearm_{s}"], at[f"hand_{s}"] = start, middle, end
        out = -1 if s == "l" else 1
        if goal[2] < 0.2:  # flat on the floor, fingers forward
            along, palm = Vector((0.35 * np.sign(goal[0]), -1, -0.12)), Vector((0, 0.05, -1))
        else:  # reaching for the player
            along, palm = Vector((0.15 * np.sign(goal[0]), -1, 0.15)), Vector((0.2 * out, -0.15, -1))
        turns[f"hand_{s}"] = aim(j0[f"grip_{s}"] - j0[f"hand_{s}"], Vector((out, 0, 0)), along, palm)
    return turns, at


def bend_to(obj, weights, turns, at, k):
    """Moves a mesh into the pose, the same way the game's skeleton would."""
    p = coords(obj.data).astype(np.float64)
    out = np.zeros_like(p)
    total = np.zeros(len(p))
    for n in turns:
        w = weights[:, col(n)]
        if w.max() < 1e-4:
            continue
        m = np.array(turns[n].to_matrix())
        out += w[:, None] * (((p - np.array(j0[n])) * k) @ m.T + np.array(at[n]))
        total += w
    set_coords(obj.data, out / np.maximum(total, 1e-6)[:, None])


legs = [col(n) for n in LEGS]
rng = np.random.default_rng(4)
core = []
for i, b in enumerate(BODIES):
    e = END(i)
    got, pic = walker_parts(b["look"])
    # No two skulls alike: each has its own width, length and jaw.
    wide, long, jaw_open, chin = b["skull"]
    follow = np.empty(len(got["head"].data.vertices), np.float32)
    got["head"].data.attributes["jaw_share"].data.foreach_get("value", follow)
    move(got["head"], lambda p: bend(p, follow, j0["jaw"], jaw_open))
    move(got["head"], lambda p: p - np.array([0, 0.25, 1.0]) * (chin * smooth(1.600, 1.535, p[:, 2]) * smooth(0.0, -0.05, p[:, 1]))[:, None])
    move(got["head"], lambda p: np.array([0, 0.02, 1.56]) + (p - np.array([0, 0.02, 1.56])) * (1 + (np.array([wide, 1, long]) - 1) * smooth(1.52, 1.60, p[:, 2])[:, None]))
    turns, at = pose_of(b)
    k = b["size"]
    extras = {}
    if b["shirt"]:
        extras["shirt"] = copy(shirt0, "shirt")
    if b["hair"]:
        extras["hair"], pic["hair"] = borrow_hair("hair", b["hair"], (0, 0.005, 1.775), 0.083 * wide, 0.098, long=1.7 if b["hair"] == "hair_b" else 1.0, straggle=0.07, seed=i)
    cut(got["body"], (0, 0, 1.000), (0, 0, -1), where=lambda c: abs(c.x) < 0.30)
    edit(got["body"], lambda bm: bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().z < 0.95 and abs(f.calc_center_median().x) < 0.32], context="FACES"))
    body_table = None
    for n, o in {**got, **extras}.items():
        if n in ("hair", "eyes"):
            t = np.zeros((len(o.data.vertices), len(plain.names)), np.float32)
            t[:, col("head")] = 1
        else:
            t = nearest_weights(coords(o.data), coords(whole.data), table, 3)
            t[:, col("hips")] += t[:, legs].sum(1)
            t[:, legs] = 0
            t[:, col("head")] += t[:, col("jaw")]
            t[:, col("jaw")] = 0
            if n == "shirt":
                t = smooth_table(o, t, 6)
        bend_to(o, t, turns, at, k)
        stored = o.data.attributes.get("jaw_share")
        share = np.zeros(len(t), np.float32)
        if stored:
            stored.data.foreach_get("value", share)
            o.data.attributes.remove(stored)
        parts.append([n, i, o, t, share, pic.get(n, {})])
    here = lambda n, p: at[n] + turns[n] @ (p - j0[n]) * k
    for n in ("jaw", "eye_l", "eye_r", "word"):
        joints[n + e] = here("head", j0[n])
    joints.update({"head" + e: at["head"], "neck" + e: at["neck_1"], "chest" + e: at["spine_3"]})
    for s in "lr":
        for n in ("arm", "forearm", "hand"):
            joints[f"{n}_{s}{e}"] = at[f"{n}_{s}"]
        joints[f"grip_{s}{e}"] = here(f"hand_{s}", j0[f"grip_{s}"])
    # What the mass closes over: the lower half of the trunk.
    lower = copy(next(o for n, q, o, *_ in parts if n == "body" and q == i), f"core{i}")
    line = here("spine_3", Vector((0, 0.03, 1.215)))
    normal = turns["spine_3"] @ Vector((0, 0, 1))
    cut(lower, line, normal)
    edit(lower, lambda bm: bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.calc_center_median() - line).length > 0.30], context="FACES"))
    close_holes(lower)
    core.append(lower)
    up = turns["spine_3"] @ Vector((0, 0, 1))
    frame = Matrix.Translation(here("spine_3", Vector((0, 0.030, 1.200)))) @ (turns["spine_3"].to_matrix().to_4x4()) @ Matrix.Diagonal((1.22, 0.84, 1, 1))
    core.append(lathe(f"skirt{i}", [(0.0001, -0.36), (0.27, -0.34), (0.265, -0.24), (0.215, -0.13), (0.172, -0.03), (0.146, 0.045), (0.118, 0.085), (0.0001, 0.09)], frame, 28))
    middle = here("spine_3", Vector((0, 0.03, 1.190)))
    wounds.append([*middle, 0.165 * k])
    if b["shirt"]:
        for c, r in (((0.10, -0.08, 1.150), 0.075), ((-0.09, 0.14, 1.250), 0.085), ((-0.30, 0.06, 1.250), 0.050)):
            RIPS.append((i, here("spine_4" if abs(c[0]) < 0.2 else "arm_r", Vector(c)), r * k))
say("six bodies posed")

# Two more arms at the back, pushing.
SPARE = []
for i, (source, goal, elbow, start) in enumerate(((2, (1.06, 0.86, FLOOR), (0.8, 0.5, 0.9), (0.58, 0.58, 0.58)), (3, (-1.02, 0.92, FLOOR), (-0.8, 0.5, 0.9), (-0.56, 0.62, 0.56)))):
    s = "l" if goal[0] > 0 else "r"
    got, pic = walker_parts({})
    a = j0[f"arm_{s}"]
    along = (j0[f"forearm_{s}"] - a).normalized()
    rest = [j0[f"{x}_{s}"] for x in ("arm", "forearm", "hand")]
    turn_a, turn_f, middle, end = reach(rest, start, goal, elbow)
    out = -1 if s == "l" else 1
    turn_h = aim(j0[f"grip_{s}"] - j0[f"hand_{s}"], Vector((out, 0, 0)), (0.5 * np.sign(goal[0]), 0.4, -0.1), (0, 0, -1))
    turns = {f"arm_{s}": turn_a, f"forearm_{s}": turn_f, f"hand_{s}": turn_h}
    at = {f"arm_{s}": Vector(start), f"forearm_{s}": middle, f"hand_{s}": end}
    for n in ("body", "hands"):
        o = got[n]
        sign = 1 if s == "l" else -1
        edit(o, lambda bm: bmesh.ops.delete(bm, geom=[f for f in bm.faces if (c := f.calc_center_median()).x * sign < 0.17 or (c - a).dot(along) < -0.02 or c.z < 0.70], context="FACES"))
        t = nearest_weights(coords(o.data), coords(whole.data), table, 3)
        keep = np.zeros_like(t)
        for m in turns:
            keep[:, col(m)] = t[:, col(m)]
        keep[:, col(f"arm_{s}")] += 1 - keep.sum(1)
        bend_to(o, keep, turns, at, 1.0)
        parts.append([n, 6 + i, o, keep, np.zeros(len(t), np.float32), pic[n]])
    for n in ("head", "eyes"):
        bpy.data.objects.remove(got[n])
    for n in ("arm", "forearm", "hand"):
        joints[f"{n}_back_{s}"] = at[f"{n}_{s}"]
    joints[f"grip_back_{s}"] = end + turn_h @ (j0[f"grip_{s}"] - j0[f"hand_{s}"])
    root = lathe(f"root{i}", [(0.0001, -0.10), (0.085, -0.08), (0.080, 0.02), (0.058, 0.10), (0.0001, 0.12)], Matrix.Translation(start) @ (middle - Vector(start)).to_track_quat("Z", "Y").to_matrix().to_4x4(), 16)
    core.append(root)
    SPARE.append(s)

# The mass itself: lumps of flesh around all the waists, melted into one skin.
lumps = [((0.0, 0.34, 0.48), (0.60, 0.48, 0.38)), ((0.0, 0.64, 0.42), (0.52, 0.44, 0.33)), ((0.42, 0.42, 0.45), (0.34, 0.36, 0.30)), ((-0.42, 0.44, 0.44), (0.34, 0.36, 0.30)), ((0.0, 0.44, 0.92), (0.30, 0.27, 0.30)),
         ((0.24, 0.36, 0.76), (0.25, 0.25, 0.26)), ((-0.26, 0.38, 0.74), (0.25, 0.25, 0.26)), ((0.08, 1.02, 0.26), (0.30, 0.32, 0.20)), ((-0.05, 0.10, 0.36), (0.36, 0.28, 0.24)), ((0.0, 0.50, 0.24), (0.62, 0.50, 0.17))]
for i in range(16):  # bulges
    a, h = rng.uniform(0, 6.28), rng.uniform(0.24, 0.80)
    lumps.append(((math.cos(a) * 0.52, 0.44 + math.sin(a) * 0.44, h), (rng.uniform(0.07, 0.15),) * 3))
for i, (c, r) in enumerate(lumps):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, radius=1)
    o = bpy.context.object
    o.data.transform(Matrix.Translation(c) @ Matrix.Diagonal((*r, 1)))
    core.append(o)
# Faces of others, long swallowed, pushing out from under the skin.
for c, turn, nod, size in (((0.27, -0.215, 0.36), 24, -12, 1.25), ((-0.24, -0.02, 0.795), -20, -30, 1.15), ((0.66, 0.42, 0.62), 82, -14, 1.3), ((-0.72, 0.50, 0.52), -96, -8, 1.3), ((0.16, 0.86, 0.66), 170, -22, 1.35), ((-0.30, 0.98, 0.42), 200, -10, 1.25)):
    got, _ = walker_parts({9: 0.8, 10: 0.7})
    face = got["head"]
    for n in ("body", "hands", "eyes"):
        bpy.data.objects.remove(got[n])
    close_holes(face)
    face.data.transform(Matrix.Translation(c) @ pitch(nod, 0, turn).to_matrix().to_4x4() @ Matrix.Diagonal((size, size, size, 1)) @ Matrix.Translation((0, 0.045, -1.645)))
    core.append(face)
mass_high = shell(merge("mass_raw", core), 0.007, 0.0115, 7)
biggest_piece(mass_high)
# Folds and stretched sinews.
from mathutils import noise as pattern  # noqa: E402


def wrinkle(p):
    normals = np.empty(len(mass_high.data.vertices) * 3, np.float32)
    mass_high.data.vertices.foreach_get("normal", normals)
    normals = normals.reshape(-1, 3)
    deep = np.array([0.013 * (1 - min(1, abs(pattern.noise(Vector(q) * 4.5)) * 5)) + 0.004 * (1 - min(1, abs(pattern.noise(Vector(q) * 15 + Vector((9, 0, 0)))) * 4)) for q in p])
    return p - normals * deep[:, None]


mass_high.data.update()
move(mass_high, wrinkle)
relax(mass_high, 1)
mass_tree = surface(mass_high)
say("mass", len(mass_high.data.polygons))

# Cords of flesh from the mass to the bodies, and entrails hanging under it.
cords, guts = [], []
for i, (*c, r) in enumerate(wounds):
    axis = Vector(BODIES[i]["up"]).normalized()
    u = axis.orthogonal().normalized()
    w = axis.cross(u)
    skin_tree = surface(next(o for n, q, o, *_ in parts if n == "body" and q == i))
    for q in range(9):
        a = q / 9 * 2 * math.pi + rng.uniform(-0.25, 0.25)
        d = u * math.cos(a) + w * math.sin(a)
        high = skin_tree.find_nearest(Vector(c) + d * 0.30 + axis * rng.uniform(0.09, 0.20))[0]
        low = mass_tree.find_nearest(Vector(c) + d * 0.26 - axis * rng.uniform(0.0, 0.10))[0]
        if not 0.05 < (high - low).length < 0.24:
            continue
        size = rng.uniform(0.0045, 0.0095)
        bow = d * rng.uniform(0.015, 0.045)
        cords.append(tube(f"cord{i}{q}", [low.lerp(high, t) + bow * math.sin(math.pi * t) for t in np.linspace(-0.05, 1.05, 9)], [size * (1.9 - 1.2 * math.sin(math.pi * min(1, max(0, t)))) for t in np.linspace(0, 1, 9)], 7))
for q in range(11):  # they spill out from under it and trail behind
    a = rng.uniform(0, 2 * math.pi)
    p0 = Vector((math.cos(a) * 0.46, 0.46 + math.sin(a) * 0.40, 0.20))
    away = Vector((math.cos(a) * 0.55, math.sin(a) * 0.35 + 0.45, 0)).normalized()
    waves, size, long = rng.uniform(0, 6.28, 2), rng.uniform(0.013, 0.023), rng.uniform(0.35, 0.65)
    side = Vector((-away.y, away.x, 0))
    points = [p0 + away * (long * t) + side * (0.055 * math.sin(t * 11 + waves[0]) * min(1, t * 3)) + Vector((0, 0, -0.20 * smooth(0, 0.5, t))) for t in np.linspace(0, 1, 26)]
    guts.append(tube(f"gut{q}", [Vector((x.x, x.y, max(x.z, size))) for x in points], [size * (1 + 0.2 * math.sin(t * 34 + waves[0])) for t in np.linspace(0, 1, 26)], 9))
cords, guts = merge("cords", cords), merge("guts", guts)
# Bare spines along three of the backs, sinking into the mass.
spines = []
for i in (0, 2, 5):
    tree = surface(next(o for n, q, o, *_ in parts if n == "body" and q == i))
    b = BODIES[i]
    turns, at = pose_of(b)
    for h in np.arange(1.400, 1.080, -0.0300):
        away = turns["spine_4"] @ Vector((0, 1, 0))
        c = at["spine_4"] + turns["spine_4"] @ (Vector((0, 0.03, h)) - j0["spine_4"]) * b["size"]
        hit = tree.ray_cast(c + away * 0.5, -away)[0]
        if hit is not None:
            spines.append([i, vertebra(hit - away * 0.004, turns["spine_4"] @ Vector((0, 0, 1)), away, 1.22)])

z = Zombie("hive", {**joints, "head": joints["head"]}, size=4096)
z.height = 1.8
z.names = []
# Bones: one heavy root, then for each body a chest, neck, head with a face, and two arms.
bones = {"hips": (None, Vector((0, 0.45, 0.60)), Vector((0, 0.45, 0.80)))}
for i in range(6):
    e = END(i)
    q = lambda n: joints[n + e]
    bones[f"chest{e}"] = ("hips", q("chest"), q("neck"))
    bones[f"neck{e}"] = (f"chest{e}", q("neck"), q("head"))
    bones[f"head{e}"] = (f"neck{e}", q("head"), q("head") + Vector((0, 0, 0.13)))
    bones[f"jaw{e}"] = (f"head{e}", q("jaw"), q("jaw") + Vector((0, -0.09, -0.05)))
    for n in ("eye_l", "eye_r", "word"):
        bones[n + e] = (f"head{e}", q(n), q(n) + Vector((0, -0.04, 0)))
    for s in "lr":
        for n, parent, end in (("arm", "chest", "forearm"), ("forearm", f"arm_{s}", "hand"), ("hand", f"forearm_{s}", "grip")):
            bones[f"{n}_{s}{e}"] = (f"{parent}{e}", joints[f"{n}_{s}{e}"], joints[f"{end}_{s}{e}"])
for s in SPARE:
    for n, parent, end in (("arm", "hips", "forearm"), ("forearm", f"arm_back_{s}", "hand"), ("hand", f"forearm_back_{s}", "grip")):
        bones[f"{n}_back_{s}"] = (parent, joints[f"{n}_back_{s}"], joints[f"{end}_back_{s}"])
z.skeleton = lambda: make_skeleton("hive", bones)
ORDER = list(bones)
MASS = {"hips", "spine_1", "spine_2"}


def give_weights(arm, tweak=None):
    """Each point's weights were worked out while posing; here they are given their new bone names."""
    index = {n: i for i, n in enumerate(z.names)}
    near_mass = {}
    for name, part in z.parts.items():
        obj = part["obj"]
        t = np.zeros((len(obj.data.vertices), len(z.names)), np.float32)
        if name in own_weights:
            i, old, share = own_weights[name]
            for n in plain.names:
                w = old[:, col(n)]
                if w.max() < 1e-4:
                    continue
                if i >= 6:
                    target = f"{n[:-2]}_back_{n[-1]}"
                elif n in MASS:
                    target = "hips"
                elif n.startswith(("spine", "shoulder")):
                    target = f"chest{END(i)}"
                elif n.startswith("neck"):
                    target = f"neck{END(i)}"
                else:
                    target = n + END(i)
                t[:, index[target]] += w
            if share.max() > 0:
                h, jaw = index[f"head{END(i)}"], index[f"jaw{END(i)}"]
                t[:, jaw] = t[:, h] * share
                t[:, h] *= 1 - share
            if part["kind"] == "eyes":
                e = END(i)
                p = coords(obj.data)
                left = np.linalg.norm(p - np.array(joints[f"eye_l{e}"]), axis=1) < np.linalg.norm(p - np.array(joints[f"eye_r{e}"]), axis=1)
                t[:] = 0
                t[:, index[f"eye_l{e}"]], t[:, index[f"eye_r{e}"]] = left, ~left
            near_mass[name] = (coords(obj.data), t)
        elif name == "mass":
            t[:, index["hips"]] = 1
            p = coords(obj.data)
            for i, (*c, r) in enumerate(wounds):  # the skin of the mass stretches after the bodies
                d = np.linalg.norm(p - np.array(c), axis=1)
                pull = 0.75 * smooth(r * 2.3, r * 0.8, d) * (1 - t[:, [index[f"chest{END(q)}"] for q in range(6)]].sum(1))
                t[:, index[f"chest{END(i)}"]] += pull
            t[:, index["hips"]] = 1 - t[:, [index[f"chest{END(q)}"] for q in range(6)]].sum(1)
            near_mass[name] = (p, t)
        set_weights(obj, z.names, t) if name in near_mass else None
    points, tables = np.vstack([p for p, _ in near_mass.values()]), np.vstack([t for _, t in near_mass.values()])
    for name, part in z.parts.items():
        if name not in near_mass:
            set_weights(part["obj"], z.names, nearest_weights(coords(part["obj"].data), points, tables, 5))


z.give_weights = give_weights
own_weights = {}
COUNT = {"body": 5200, "hands": 1148, "head": 3470, "eyes": 480}
for n, i, o, t, share, pic in parts:
    # Nothing is needed deep inside the mass.
    if n in ("body", "shirt"):
        inside = np.zeros(len(o.data.vertices), bool)
        for v, p in enumerate(coords(o.data)):
            hit, normal, *_ = mass_tree.find_nearest(Vector(p))
            inside[v] = (Vector(p) - hit).dot(normal) < -0.030
        o.data.attributes.new("row", "INT", "POINT").data.foreach_set("value", np.arange(len(t), dtype=np.int32))
        edit(o, lambda bm: (bm.verts.ensure_lookup_table(), bmesh.ops.delete(bm, geom=[bm.verts[v] for v in np.nonzero(inside)[0]], context="VERTS")))
        row = np.empty(len(o.data.vertices), np.int32)
        o.data.attributes["row"].data.foreach_get("value", row)
        o.data.attributes.remove(o.data.attributes["row"])
        t, share = t[row], share[row]
    name = f"{n}_{i + 1}"
    own_weights[name] = (i, t, share)
    piece = f"body_{i + 1}" if i < 6 else None
    kind = {"shirt": "cloth", "hair": "hair", "eyes": "eyes"}.get(n, "skin")
    density = {"body": 0.95, "hands": 1.15, "head": 2.0, "eyes": 1.6, "shirt": 0.85, "hair": 0.65}[n]
    rips = [("ball", (tuple(c), (r, r, r))) for q, c, r in RIPS if q == i] if n == "shirt" else ()
    z.add(name, o, kind, "own", density=density, pictures=pic, piece=piece, uv="smart" if n in ("eyes", "shirt") else None, rips=rips, group="shirts" if n == "shirt" else "hairs" if n == "hair" else "common")
z.low("mass", mass_high, 14000, "mass", "own", density=0.62, uv="smart")
z.add("cords", cords, "flesh", "near", density=0.55, uv="smart")
z.add("guts", guts, "guts", "near", density=0.50, uv="smart")
for i in (0, 2, 5):
    z.add(f"spine_{i + 1}", merge(f"spine_{i + 1}", [o for q, o in spines if q == i]), "bone", "near", density=0.6, uv="smart", piece=f"body_{i + 1}")
z.notes["wounds"] = wounds
z.notes["chins"] = [[*(joints[f"jaw{END(i)}"] + Vector((0, -0.080, -0.050)))] for i in range(6)]
say("parts", sum(triangles(p["obj"]) for p in z.parts.values()), "triangles")
TINT = {"skin": (1, 1, 1)}
for i, c in enumerate(((1.0, 1.0, 1.0), (0.98, 0.93, 0.95), (0.88, 0.92, 0.84), (1.06, 1.0, 0.92), (0.92, 0.97, 1.02), (0.96, 0.92, 0.82), (0.9, 0.9, 0.85), (1.0, 0.95, 0.9))):
    for n in ("body", "hands", "head"):
        TINT[f"{n}_{i + 1}"] = c
TINT.update({"shirt_2": (0.42, 0.40, 0.36), "shirt_4": (0.16, 0.20, 0.27), "shirt_6": (0.34, 0.22, 0.13), "hair_2": (1.0, 0.8, 0.6), "hair_3": (0.5, 0.45, 0.42), "hair_5": (0.35, 0.33, 0.32), "hair_6": (0.9, 0.85, 0.8)})
OUTFITS = {"a": {"parts": list(z.parts), "tint": TINT}}


def heave(z):
    """Crawls on eight arms: they step in turn while the mass rolls and every body pulls its own way."""
    root = bones["hips"][1]
    order = {"l": 0.0, "r": 0.5, "l_2": 0.62, "r_2": 0.18, "l_3": 0.80, "r_3": 0.34}
    clips = {}
    for clip in ("idle", "walk", "attack"):
        frames = []
        for f in range(53):
            t = f / 52
            w = 2 * math.pi * t
            going, strike = clip == "walk", max(0.0, math.sin(math.pi * min(1, max(0, (t - 0.1) / 0.7)))) if clip == "attack" else 0.0
            force = 1.0 if going else 0.45
            lift = Vector((0.030 * math.sin(w) * force, -0.05 * strike, (0.022 * math.sin(2 * w + 0.5) - 0.010) * force + 0.05 * strike))
            turns = {"hips": pitch(1.6 * math.sin(2 * w) * force - 5 * strike, 3.0 * math.sin(w + 0.6) * force, 3.0 * math.sin(w) * force)}
            at = {"hips": root + lift}
            for i, b in enumerate(BODIES):
                e = END(i)
                own = 2 * math.pi * (i * 0.37)
                live = 1.0 + (0.6 if i > 2 else 0)
                turns[f"chest{e}"] = turns["hips"] @ pitch(3.2 * live * math.sin(w + own) + 9 * strike * (i > 2), 2.6 * live * math.sin(w + own * 1.7 + 1), 3.4 * live * math.sin(w + own * 0.6 + 2))
                turns[f"neck{e}"] = pitch(2.5 * math.sin(w + own + 0.8), 0, 3 * math.sin(w + own))
                turns[f"head{e}"] = pitch(3.5 * math.sin(w + own + 1.4) - 5 * strike, 5 * math.sin(w + own * 1.3), 5 * math.sin(w + own + 0.6))
                at[f"chest{e}"] = at["hips"] + turns["hips"] @ (joints[f"chest{e}"] - root)
                for s in "lr":
                    names = [f"{n}_{s}{e}" for n in ("arm", "forearm", "hand")]
                    rest = [joints[n] for n in names]
                    start = at[f"chest{e}"] + turns[f"chest{e}"] @ (rest[0] - joints[f"chest{e}"])
                    goal = rest[2].copy()
                    if goal.z < 0.25:
                        back, up = cycle(t + order[s + e], 0.68) if going else (0.5, 0.0)
                        goal += Vector((0, (back - 0.5) * 0.24, 0.11 * up))
                        turns[names[2]] = pitch(-38 * up, 0, 0)
                    else:
                        goal += Vector((0.035 * math.sin(w + own), -0.030 * math.sin(2 * w + own) - 0.16 * strike, 0.045 * math.sin(w + own + 1.2)))
                        turns[names[2]] = pitch(12 * math.sin(2 * w + own), 0, 9 * math.sin(w + own))
                    elbow = rest[1] - (rest[0] + rest[2]) / 2
                    turns[names[0]], turns[names[1]], *_ = reach(rest, start, goal, elbow)
            for s in SPARE:
                names = [f"{n}_back_{s}" for n in ("arm", "forearm", "hand")]
                rest = [joints[n] for n in names]
                start = at["hips"] + turns["hips"] @ (rest[0] - root)
                back, up = cycle(t + (0.25 if s == "l" else 0.75), 0.68) if going else (0.5, 0.0)
                turns[names[0]], turns[names[1]], *_ = reach(rest, start, rest[2] + Vector((0, (back - 0.5) * 0.24, 0.11 * up)), rest[1] - (rest[0] + rest[2]) / 2)
                turns[names[2]] = pitch(-30 * up, 0, 0)
            frames.append((turns, {"hips": lift}))
        clips[clip] = frames
    return clips


if "shape" in sys.argv:
    CLAY["mass"], CLAY["guts"] = (0.52, 0.30, 0.27, 1), (0.6, 0.35, 0.32, 1)
    z.joints["head"] = Vector((0, 0, 1.0))
    preview(z, OUTFITS["a"]["parts"], "_a", head=1.5)
    say("previews")
else:
    z.finish(OUTFITS, clips=heave, targets=(20000,), limit=78000, margin=0.0025)
