"""The Hive: ten bodies grown together in a ring. Six walk on their hands, four reach out above them, and each head has its own word.

Usage: blender -b --factory-startup -P tools/zombies/hive.py [-- shape | nobake]
Each body is posed first and fused to the mass in that pose, so the resting shape is already the crawling shape.
Every body is described as if it looked straight ahead, and is then turned to its place in the ring.
Two things can come off each of them: the head (head_1 to head_10), and the half body it sits on (body_1 to body_10). The mass has a wound under each.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cast_kit import *  # noqa: E402,F403

bpy.ops.wm.read_factory_settings(use_empty=True)
WAIST = Vector((0, 0.034, 1.090))
j0 = walker_joints()
# turn: its place in the ring, in degrees. anchor: where the waist sits in the mass. up: where the spine points. face: how far the head turns (yaw, nod).
# hands: where each hand goes, and which way its elbow points.
FLOOR = 0.045


def low(turn, x=0.0, lift=0.0, **more):
    """One of those that carry the mass on their hands."""
    return dict(turn=turn, anchor=(0.02 * x, -0.34, 0.31 + lift), up=(0.07 * x, -0.90, 0.30 + lift), hands={
        "l": ((0.33 + 0.05 * x, -0.93, FLOOR), (0.9, 0.2, 0.8)), "r": ((-0.33 + 0.05 * x, -0.89, FLOOR), (-0.9, 0.2, 0.8))}, **more)


def high(turn, left, right, **more):
    """One of those on top, clawing at the air."""
    return dict(turn=turn, anchor=(0, -0.17, 0.70), up=(0.03, -0.54, 0.80), hands={"l": (left, (0.9, 0.2, -0.6)), "r": (right, (-0.9, 0.2, -0.6))}, **more)


BODIES = [
    low(0, 0.2, skull=(0.95, 1.05, 6, 0.012), size=1.04, face=(4, -6), look={9: 0.9, 10: 0.5}, hair=None, shirt=False),
    low(61, -0.6, 0.02, skull=(0.92, 1.02, -9, 0.0), size=1.00, face=(10, -4), look={2: 0.95, 12: 0.4}, hair="hair_b", shirt=True),
    low(119, 0.5, skull=(1.10, 0.95, -5, -0.004), size=1.05, face=(-8, -2), look={10: 0.85, 4: 0.6}, hair="hair_a", shirt=False),
    low(181, -0.3, 0.02, skull=(0.94, 1.08, 4, 0.010), size=0.99, face=(6, -8), look={9: 0.5, 4: 0.7}, hair=None, shirt=True),
    low(242, 0.7, skull=(1.04, 0.98, 8, 0.004), size=1.03, face=(-12, -3), look={2: 0.5, 9: 0.6}, hair="hair_a", shirt=False),
    low(300, -0.1, 0.01, skull=(1.00, 1.04, -3, 0.012), size=1.01, face=(8, -5), look={12: 0.8, 10: 0.5}, hair=None, shirt=False),
    high(31, (0.42, -0.86, 1.14), (-0.26, -0.72, 1.44), skull=(0.90, 1.10, -12, 0.016), size=0.97, face=(8, 4), look={9: 0.4, 12: 0.8, 2: 0.3}, hair=None, shirt=True),
    high(118, (0.30, -0.64, 1.52), (-0.44, -0.80, 1.06), skull=(1.02, 0.97, 9, 0.006), size=1.02, face=(-10, 2), look={2: 0.6, 10: 0.6, 9: 0.3}, hair="hair_b", shirt=False),
    high(212, (0.46, -0.78, 1.22), (-0.38, -0.90, 1.18), skull=(1.05, 1.06, 2, 0.010), size=1.06, face=(-3, 6), look={9: 0.8, 2: 0.7}, hair="hair_a", shirt=True),
    high(301, (0.34, -0.88, 1.04), (-0.30, -0.60, 1.56), skull=(0.97, 1.00, 6, 0.008), size=1.00, face=(9, 0), look={10: 0.7, 12: 0.5}, hair=None, shirt=True),
]
HEADS = len(BODIES)
END = lambda i: "" if i == 0 else f"_{i + 1}"  # as in the game: head, head_2, ... head_10
TURN = [Matrix.Rotation(math.radians(b["turn"]), 3, "Z") for b in BODIES]

# The weights of one plain body, and a shirt fitted to it, are used for all of them.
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
    # Everything so far looks straight ahead. Now to its place in the ring.
    around = Matrix.Rotation(math.radians(b["turn"]), 3, "Z")
    return {n: around.to_quaternion() @ t for n, t in turns.items()}, {n: around @ Vector(v) for n, v in at.items()}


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


# Where the neck breaks: from just under the chin up to the nape.
NECK, ACROSS = Vector((0, 0.020, 1.540)), Vector((0, -0.30, 1.0)).normalized()
CHIN = -0.066  # everything in front of this is chin, and stays with the head


def behead(got):
    """Cuts one body in two at the neck, and closes both ends with torn meat. The parts of the neck keep the pictures of what they were cut from."""
    # First the outline of the neck, so the meat fits inside it.
    tree = surface(got["body"]), surface(got["head"])
    side = ACROSS.orthogonal().normalized()
    other = ACROSS.cross(side)
    loop = []
    for q in range(26):
        a = q / 26 * 2 * math.pi
        d = side * math.cos(a) + other * math.sin(a)
        found = [(hit - NECK).length for hit in (t.ray_cast(NECK + d * 0.12, -d)[0] for t in tree) if hit is not None and (hit - NECK).dot(d) > 0.02]
        loop.append(NECK + d * min(0.070, max(found, default=0.055)) * 0.955)
    got["nape"], got["throat"] = copy(got["body"], "nape"), copy(got["head"], "throat")
    cut(got["body"], NECK, ACROSS)
    cut(got["nape"], NECK, -ACROSS)
    behind = lambda c: c.y > CHIN
    cut(got["head"], NECK, -ACROSS, where=behind)
    cut(got["throat"], NECK, ACROSS)
    edit(got["throat"], lambda bm: bmesh.ops.delete(bm, geom=[f for f in bm.faces if not behind(f.calc_center_median())], context="FACES"))
    for n, d, seed in (("neckstump", ACROSS, 3), ("headstump", -ACROSS, 8)):
        meat, spike = stump(n, [tuple(p) for p in loop], d, sink=0.016, bone=0.013, seed=seed)
        ring = torn_ring(f"{n}_ring", NECK - d * 0.012, d, lambda t, v: 0.80 * loop_radius(loop, NECK)(t, v), seed, thick=0.011, ragged=0.030)
        got[n] = merge(n, [meat, spike, ring])
    for n in ("nape", "throat"):
        if len(got[n].data.polygons) < 3:
            bpy.data.objects.remove(got.pop(n))
    say("neck", {n: len(o.data.polygons) for n, o in got.items()}, [round((p - NECK).length, 3) for p in loop[::5]])
    return got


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
    behead(got)
    pic["nape"], pic["throat"] = pic["body"], pic["head"]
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
say("bodies posed")

# The mass itself: lumps of flesh around all the waists, melted into one skin.
lumps = [((0, 0, 0.36), (0.50, 0.50, 0.27)), ((0, 0, 0.60), (0.37, 0.37, 0.30)), ((0, 0, 0.84), (0.22, 0.22, 0.20)), ((0, 0, 0.18), (0.50, 0.50, 0.12))]
for i in range(18):  # bulges
    a, h = i / 18 * 2 * math.pi + rng.uniform(-0.2, 0.2), rng.uniform(0.16, 0.66)
    out = 0.47 - 0.30 * max(0, h - 0.34)
    lumps.append(((math.cos(a) * out, math.sin(a) * out, h), (rng.uniform(0.07, 0.14),) * 3))
for i, (c, r) in enumerate(lumps):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, radius=1)
    o = bpy.context.object
    o.data.transform(Matrix.Translation(c) @ Matrix.Diagonal((*r, 1)))
    core.append(o)
# Faces of others, long swallowed, pushing out from under the skin.
for turn, out, h, nod, size in ((30, 0.50, 0.40, -14, 1.30), (91, 0.49, 0.36, -10, 1.25), (151, 0.50, 0.44, -18, 1.30), (211, 0.49, 0.38, -8, 1.25), (271, 0.50, 0.42, -14, 1.35), (331, 0.49, 0.37, -12, 1.25), (74, 0.24, 0.84, -40, 1.15), (256, 0.24, 0.84, -44, 1.15)):
    c = Matrix.Rotation(math.radians(turn), 3, "Z") @ Vector((0, -out, h))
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
move(mass_high, lambda p: np.stack([p[:, 0], p[:, 1], np.maximum(p[:, 2], 0.075 + 0.25 * np.minimum(0, p[:, 2] - 0.075))], 1))  # it clears the floor
relax(mass_high, 1)
mass_tree = surface(mass_high)
say("mass", len(mass_high.data.polygons))

# Cords of flesh from the mass to the bodies, and entrails hanging under it.
cords, guts = [], []
for i, (*c, r) in enumerate(wounds):
    axis = (TURN[i] @ Vector(BODIES[i]["up"])).normalized()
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
for q in range(12):  # they spill out from under it and drag along
    a = q / 12 * 2 * math.pi + rng.uniform(-0.2, 0.2)
    away = Vector((math.cos(a), math.sin(a), 0))
    p0 = away * 0.36 + Vector((0, 0, 0.16))
    waves, size, long = rng.uniform(0, 6.28, 2), rng.uniform(0.012, 0.021), rng.uniform(0.28, 0.52)
    side = Vector((-away.y, away.x, 0))
    points = [p0 + away * (long * t) + side * (0.055 * math.sin(t * 9 + waves[0]) * min(1, t * 3)) + Vector((0, 0, -0.16 * smooth(0, 0.5, t))) for t in np.linspace(0, 1, 22)]
    guts.append(tube(f"gut{q}", [Vector((x.x, x.y, max(x.z, size))) for x in points], [size * (1 + 0.2 * math.sin(t * 34 + waves[0])) for t in np.linspace(0, 1, 22)], 8))
cords, guts = merge("cords", cords), merge("guts", guts)
# Bare spines along three of the backs, sinking into the mass.
spines = []
BARE = (0, 5, 7)
for i in BARE:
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
bones = {"hips": (None, Vector((0, 0, 0.45)), Vector((0, 0, 0.65)))}
for i in range(HEADS):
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
                if n in MASS:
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
                pull = 0.75 * smooth(r * 2.3, r * 0.8, d) * (1 - t[:, [index[f"chest{END(q)}"] for q in range(HEADS)]].sum(1))
                t[:, index[f"chest{END(i)}"]] += pull
            t[:, index["hips"]] = 1 - t[:, [index[f"chest{END(q)}"] for q in range(HEADS)]].sum(1)
            near_mass[name] = (p, t)
        set_weights(obj, z.names, t) if name in near_mass else None
    points, tables = np.vstack([p for p, _ in near_mass.values()]), np.vstack([t for _, t in near_mass.values()])
    for name, part in z.parts.items():
        if name not in near_mass:
            set_weights(part["obj"], z.names, nearest_weights(coords(part["obj"].data), points, tables, 5))


z.give_weights = give_weights
own_weights = {}
OFF = ("head", "nape", "eyes", "hair", "headstump")  # what comes off with the head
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
    piece = f"{'head' if n in OFF else 'body'}_{i + 1}"
    kind = {"shirt": "cloth", "hair": "hair", "eyes": "eyes", "neckstump": "flesh", "headstump": "flesh"}.get(n, "skin")
    density = {"body": 0.95, "hands": 1.10, "head": 2.0, "nape": 1.2, "throat": 1.2, "eyes": 1.6, "shirt": 0.85, "hair": 0.62, "neckstump": 0.9, "headstump": 0.9}[n]
    rips = [("ball", (tuple(c), (r, r, r))) for q, c, r in RIPS if q == i] if n == "shirt" else ()
    z.add(name, o, kind, "own", density=density, pictures=pic, piece=piece, uv="smart" if n in ("eyes", "shirt", "neckstump", "headstump") else None, rips=rips, group="shirts" if n == "shirt" else "hairs" if n == "hair" else "common")
z.low("mass", mass_high, 13000, "mass", "own", density=0.62, uv="smart")
z.add("cords", cords, "flesh", "near", density=0.55, uv="smart")
z.add("guts", guts, "guts", "near", density=0.50, uv="smart")
for i in BARE:
    z.add(f"spine_{i + 1}", merge(f"spine_{i + 1}", [o for q, o in spines if q == i]), "bone", "near", density=0.6, uv="smart", piece=f"body_{i + 1}")
z.notes["wounds"] = wounds
z.notes["chins"] = [[*(joints[f"jaw{END(i)}"] + Vector((0, -0.080, -0.050)))] for i in range(HEADS)]
z.notes["turns"] = [b["turn"] for b in BODIES]
say("parts", sum(triangles(p["obj"]) for p in z.parts.values()), "triangles")
TINT = {"skin": (1, 1, 1)}
for i, c in enumerate(((1.0, 1.0, 1.0), (0.98, 0.93, 0.95), (0.88, 0.92, 0.84), (1.04, 0.97, 0.90), (0.92, 0.97, 1.02), (0.96, 0.92, 0.82), (1.06, 1.0, 0.92), (0.90, 0.90, 0.85), (1.0, 0.95, 0.9), (0.93, 0.98, 0.92))):
    for n in ("body", "hands", "head", "nape", "throat"):
        TINT[f"{n}_{i + 1}"] = c
TINT.update({"shirt_2": (0.42, 0.40, 0.36), "shirt_4": (0.30, 0.09, 0.07), "shirt_7": (0.16, 0.20, 0.27), "shirt_9": (0.34, 0.22, 0.13), "shirt_10": (0.13, 0.17, 0.12),
             "hair_2": (1.0, 0.8, 0.6), "hair_3": (0.5, 0.45, 0.42), "hair_5": (0.9, 0.85, 0.8), "hair_8": (0.35, 0.33, 0.32), "hair_9": (0.8, 0.6, 0.45)})
OUTFITS = {"a": {"parts": list(z.parts), "tint": TINT}}


def heave(z):
    """A sample of how it hangs together. The game moves it by itself: see src/zombies/hive.ts."""
    root = bones["hips"][1]
    clips = {}
    for clip in ("idle", "walk", "attack"):
        frames = []
        for f in range(5):
            w = f / 4 * 2 * math.pi
            force = {"idle": 1, "walk": 2, "attack": 3}[clip]
            turns = {"hips": pitch(force * math.sin(w), force * math.cos(w), 0)}
            for i in range(HEADS):
                turns[f"head{END(i)}"] = pitch(3 * math.sin(w + i), 0, 4 * math.sin(w + i * 2))
            frames.append((turns, {"hips": Vector((0, 0, 0.01 * force * math.sin(w)))}))
        clips[clip] = frames
    return clips


if "shape" in sys.argv:
    CLAY["mass"], CLAY["guts"] = (0.52, 0.30, 0.27, 1), (0.6, 0.35, 0.32, 1)
    z.joints["head"] = Vector((0, 0, 1.0))
    preview(z, OUTFITS["a"]["parts"], "_a", head=1.9)
    say("previews")
else:
    z.finish(OUTFITS, clips=heave, targets=(30000,), limit=105000, margin=0.0020)
