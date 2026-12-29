"""The Conductor: a three metre train driver in a rotted greatcoat, dragging a signal lamp on a chain, railway spikes through his shoulders.

Usage: blender -b --factory-startup -P tools/zombies/conductor.py [-- shape | nobake]
Fitted at the size of a normal man, then enlarged at the end.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cast_kit import *  # noqa: E402,F403

SIZE = 3.0 / 1.8
bpy.ops.wm.read_factory_settings(use_empty=True)
got, pictures = walker_parts({9: 0.75, 10: 0.20, 2: 0.15})
j = walker_joints()


def giant(p):
    """Wide shoulders and a small, long head make him look as big as he is."""
    out = p.copy()
    out[:, 2] += 0.20 * np.maximum(p[:, 2] - 1.665, 0)
    out[:, 2] -= 0.10 * np.maximum(1.590 - p[:, 2], 0) * smooth(1.49, 1.55, p[:, 2]) * smooth(0.03, -0.02, p[:, 1])
    small = 1 - 0.13 * smooth(1.44, 1.53, p[:, 2])
    middle = np.array([0, 0.035, 1.450])
    out = middle + (out - middle) * small[:, None]
    wide = smooth(0.07, 0.18, np.abs(p[:, 0])) * np.maximum(smooth(1.02, 1.26, p[:, 2]), smooth(0.24, 0.30, np.abs(p[:, 0])))
    out[:, 0] += np.sign(p[:, 0]) * 0.032 * wide
    return out


for o in got.values():
    move(o, giant)
j = {n: Vector(giant(np.array([tuple(v)]))[0]) for n, v in j.items()}
body, head, hands, eyes = got["body"], got["head"], got["hands"], got["eyes"]
z = Zombie("conductor", j, size=4096)
z.height = 1.8
z.whole = merge("whole", [copy(o, f"w_{n}") for n, o in got.items() if n != "eyes"])
skin = collider(z.whole, 0.0070)

# Trousers and boots, then the coat over both.
flat = ellipse_tube(0.86, 1.00, (0.120, 0.085), (0.140, 0.100), 0.035)
trousers = trouser_cut(z.whole, "trousers", j, 1.000, 0.105, grow=0.014, loose=(0.092, 0.086, 0.084), voxel=0.0120, extras=[flat])
bpy.data.objects.remove(flat)
hang(trousers, [skin], lambda p: np.where((p[:, 2] > 0.970) | (p[:, 2] < 0.12), 1.0, 0.0), 22, grow=0.02, mass=0.045, bend=1.8, stiff=24)
boots = {s: shoe(f"boot_{s}", z.whole, j, s, grow=0.011, high=0.235, sole=0.028) for s in "lr"}
skirt = ellipse_tube(0.33, 1.12, (0.265, 0.205), (0.158, 0.120), 0.030)
torso = merge("torso", [copy(body, "t1"), copy(hands, "t2")])  # without the head, or the coat would close over the chin
coat = top_cut(torso, "coat", j, 0.360, (0.050, 0.090, 0.092, 1.390), 1.90, grow=0.018, voxel=0.0125, extras=[skirt], sleeve_radius=0.070)
bpy.data.objects.remove(skirt)
edit(coat, lambda bm: bmesh.ops.delete(bm, geom=[f for f in bm.faces if (c := f.calc_center_median()).y < 0.02 and c.z < 0.900 and abs(c.x - 0.012) < 0.004 + (0.900 - c.z) * 0.16], context="FACES"))
even_rim(coat, 6)
under = collider(merge("under", [copy(z.whole, "u1"), copy(trousers, "u2")]), 0.0085)
hang(coat, [under], lambda p: np.where(p[:, 2] > 1.412, 1.0, 0.0), 36, grow=0.02, mass=0.07, bend=2.2, stiff=26, space=0.006)
say("clothes")

# A stiff collar, standing open at the throat.
verts, n, m = [], 44, 6
for r in range(m):
    t = r / (m - 1)
    for q in range(n):
        a = math.radians(24 + 312 * q / (n - 1))
        front = 0.5 + 0.5 * math.cos(a)
        verts.append((math.sin(a) * (0.080 + 0.020 * t), 0.036 - math.cos(a) * (0.080 + 0.018 * t) + 0.008 * t, 1.474 - 0.040 * front + (0.078 - 0.026 * front) * t))
collar = make("collar", verts, [(r * n + q, r * n + q + 1, (r + 1) * n + q + 1, (r + 1) * n + q) for r in range(m - 1) for q in range(n - 1)])
o = collar.modifiers.new("thick", "SOLIDIFY")
o.thickness, o.offset = 0.007, 1
freeze(collar)

# Brass: two rows of buttons, shoulder boards with crowns, cuffs.
brass = []
tree = surface(coat)
for i in range(6):
    for x in (-0.052, 0.064):
        h = 1.330 - 0.078 * i
        hit, normal, *_ = tree.ray_cast(Vector((x * (1.25 - 0.06 * i), -1, h)), Vector((0, 1, 0)))
        if (i, x) != (3, 0.064) and hit is not None:  # one is missing
            place = Matrix.Translation(hit) @ normal.to_track_quat("Z", "Y").to_matrix().to_4x4()
            brass.append(lathe(f"button{i}{x}", [(0.0001, -0.002), (0.0125, -0.002), (0.0135, 0.001), (0.0115, 0.0042), (0.006, 0.0062), (0.0001, 0.0068)], place, 14))
boards = []
for s in (1, -1):
    line, ups = [], []
    for t in np.linspace(0, 1, 9):
        x = s * (0.092 + 0.112 * t)
        hit, normal, *_ = tree.ray_cast(Vector((x, 0.056, 2.0)), Vector((0, 0, -1)))
        if hit is None:
            continue
        line.append(hit + normal * 0.002)
        ups.append(normal)
    boards.append(strap(f"board{s}", line, 0.056, 0.008, ups))
    hit, normal = line[1], ups[1]
    brass.append(lathe(f"stud{s}", [(0.0001, 0), (0.011, 0), (0.012, 0.004), (0.006, 0.0075), (0.0001, 0.008)], Matrix.Translation(hit + normal * 0.008) @ normal.to_track_quat("Z", "Y").to_matrix().to_4x4(), 12))
boards = merge("boards", boards)

# The cap: only the shape is borrowed; its police badge and picture are not used.
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=str(SOURCE / "police.glb"))
bpy.context.view_layer.update()
new = [o for o in bpy.data.objects if o not in before]
man = next(o for o in new if o.type == "MESH")
cap_all = copy(man, "cap_all")
set_coords(cap_all.data, np.array([tuple(man.matrix_world @ v.co) for v in man.data.vertices]))
cap_all.parent = None
cap_all.matrix_world = Matrix()
cap_all.modifiers.clear()
cap_all.vertex_groups.clear()
for o in new:
    bpy.data.objects.remove(o)
label, boxes = pieces_of(cap_all)
cap_parts = {"crown": [], "band": [], "peak": []}
for i, (low, high, count) in enumerate(boxes):
    if low[2] > 16.7 and high[2] > 17.05:
        cap_parts["peak" if low[1] < -1.6 else "crown" if high[2] > 18 else "band"].append(i)
tilt = Matrix.Translation((0, 0.018, 1.7060)) @ Matrix.Rotation(math.radians(-15), 4, "X") @ Matrix.Rotation(math.radians(4), 4, "Y") @ Matrix.Diagonal((0.0870, 0.0875, 0.0850, 1)) @ Matrix.Translation((0, 0.19, -16.76))
cap = {}
for n, numbers in cap_parts.items():
    part = copy(cap_all, n)
    chosen = np.isin(label, numbers)
    edit(part, lambda bm: (bm.verts.ensure_lookup_table(), bmesh.ops.delete(bm, geom=[bm.verts[i] for i in np.nonzero(~chosen)[0]], context="VERTS"), bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.004)))
    part.data.transform(tilt)
    smoother = part.modifiers.new("smooth", "SUBSURF")
    smoother.levels = smoother.render_levels = 2 if n != "peak" else 1
    freeze(part)
    cap[n] = part
bpy.data.objects.remove(cap_all)
dent = np.array(tilt @ Vector((0.9, 0.1, 18.1)))
move(cap["crown"], lambda p: p - np.array([0.25, 0, 1.0]) * (0.020 * smooth(0.075, 0.0, np.linalg.norm(p - dent, axis=1)))[:, None])
band = surface(cap["band"])
cord = []
for t in np.linspace(-62, 62, 25):
    out = Vector((math.sin(math.radians(t)), -math.cos(math.radians(t)), 0))
    for h in np.arange(16.90, 17.60, 0.03):  # just above where the peak meets the band
        start, middle_ = tilt @ (Vector((0, -0.19, h)) + out * 4), tilt @ Vector((0, -0.19, h))
        hit = band.ray_cast(start, (middle_ - start).normalized(), (middle_ - start).length)[0]
        if hit is not None:
            cord.append(hit + (start - middle_).normalized() * 0.0035 + Vector((0, 0, 0.007)))
            break
brass.append(tube("cord", cord, [0.0042] * len(cord), 7))
front = band.ray_cast(tilt @ Vector((0, -5, 17.42)), (tilt @ Vector((0, 0, 17.42)) - tilt @ Vector((0, -5, 17.42))).normalized())
face = Matrix.Translation(front[0]) @ front[1].to_track_quat("Z", "Y").to_matrix().to_4x4()
brass.append(lathe("badge", [(0.0001, 0), (0.0165, 0), (0.0175, 0.0030), (0.0140, 0.0040), (0.0125, 0.0022), (0.0060, 0.0024), (0.0050, 0.0055), (0.0001, 0.0060)], face, 20))
for a in range(6):  # the spokes of a wheel
    brass.append(box(f"spoke{a}", (0.0024, 0.0230, 0.0030), 0, face @ Matrix.Rotation(math.radians(30 * a), 4, "Z") @ Matrix.Translation((0, 0, 0.0032))))
for s in (1, -1):  # wings
    for i in range(3):
        brass.append(box(f"wing{s}{i}", (0.026 - 0.005 * i, 0.0050, 0.0024), 0.0008, face @ Matrix.Rotation(math.radians(s * (8 + 9 * i)), 4, "Z") @ Matrix.Translation((s * (0.031 - 0.002 * i), 0.004 - 0.0062 * i, 0.0018))))
say("cap")

# Railway spikes hammered through both shoulders.
spikes, wounds = [], []
for x, y, h, lean, turn, out in ((0.190, 0.055, 1.420, 28, 25, 0.155), (0.135, 0.085, 1.425, -8, 62, 0.170), (0.232, 0.050, 1.385, 58, -20, 0.125), (-0.175, 0.060, 1.425, -20, 40, 0.175), (-0.225, 0.045, 1.395, -52, 10, 0.135), (-0.120, 0.090, 1.420, 12, 66, 0.140)):
    d = (Matrix.Rotation(math.radians(lean), 3, "Y") @ Matrix.Rotation(math.radians(-turn), 3, "X") @ Vector((0, 0, 1))).normalized()
    c = Vector((x, y, h))
    top, tip = c + d * out, c - d * 0.215
    side = d.orthogonal().normalized()
    spikes.append(tube("shaft", [top, c - d * 0.090, c - d * 0.165, tip], [0.0125, 0.0125, 0.0110, 0.0030], 4))
    frame = Matrix.Translation(top + d * 0.004) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()
    spikes.append(box("cap_", (0.040, 0.032, 0.013), 0.004, frame @ Matrix.Translation((0.005, 0, 0))))
    for start, way in ((top, -d), (tip, d)):
        hit = tree.ray_cast(start, way, 0.3)[0]
        if hit is not None:
            wounds.append([*(hit * SIZE)])
spikes = merge("spikes", spikes)
z.notes["wounds"] = wounds

# The signal lamp, hanging from his right hand by a chain that is wound round the wrist.
grip = j["hand_r"].lerp(j["grip_r"], 0.62)
CHAIN, TALL, ROUND = 0.440, 0.395, 0.105
hang_from = grip + Vector((0, 0, -0.012))
top = hang_from - Vector((0, 0, CHAIN))
base = top - Vector((0, 0, TALL))
at = Matrix.Translation(base)
case = [lathe("case", [(0.0001, 0), (ROUND * 1.10, 0), (ROUND * 1.12, 0.012), (ROUND * 1.02, 0.022), (ROUND, 0.030), (ROUND, 0.215), (ROUND * 1.05, 0.222), (ROUND * 1.05, 0.232), (ROUND * 0.74, 0.250), (ROUND * 0.62, 0.254), (ROUND * 0.62, 0.285), (ROUND * 0.86, 0.290), (ROUND * 0.84, 0.298), (ROUND * 0.45, 0.322), (0.0001, 0.326)], at, 32)]
LENS = base + Vector((0, -ROUND - 0.040, 0.122))
to_front = Matrix.Translation(LENS) @ Matrix.Rotation(math.radians(90), 4, "X")
case.append(lathe("hood", [(0.066, -0.075), (0.082, -0.075), (0.082, 0.014), (0.088, 0.017), (0.088, 0.026), (0.070, 0.026), (0.070, 0.004), (0.066, -0.010), (0.066, -0.075)], to_front, 32))
for x in (-1, 1):  # side lenses, dark
    case.append(lathe(f"side{x}", [(0.0001, 0), (0.052, 0), (0.054, 0.020), (0.040, 0.024), (0.0001, 0.034)], Matrix.Translation(base + Vector((x * (ROUND - 0.008), 0, 0.122))) @ Matrix.Rotation(math.radians(90 * x), 4, "Y"), 20))
for x in (-0.026, 0.026):
    case.append(tube(f"bar{x}", [LENS + Vector((x, -0.022, -0.078)), LENS + Vector((x, -0.034, 0)), LENS + Vector((x, -0.022, 0.078))], [0.0042] * 3, 6))
bail = [base + Vector((math.cos(a) * ROUND * 1.10, 0, 0.225 + math.sin(a) * (TALL - 0.232))) for a in np.linspace(0, math.pi, 17)]
case.append(tube("bail", bail, [0.0068] * 17, 7))
for i in range(8):  # vents round the chimney
    a = i / 8 * 2 * math.pi
    case.append(box(f"vent{i}", (0.010, 0.026, 0.024), 0.002, at @ Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((ROUND * 0.63, 0, 0.270))))
case = merge("lamp", case)
lens = lathe("lens", [(0.066, -0.020), (0.066, -0.004), (0.058, 0.007), (0.044, 0.014), (0.026, 0.018), (0.0001, 0.0195)], to_front, 32)
links = chain("links", [hang_from + Vector((0, 0, 0.03)), top + Vector((0, 0, -0.004))])
axis = (j["hand_r"] - j["forearm_r"]).normalized()
u = axis.orthogonal().normalized()
w = axis.cross(u)
wrist = j["forearm_r"].lerp(j["hand_r"], 0.80)
wound = [wrist + axis * (0.020 * t / (2 * math.pi) * 1.15) + (u * math.cos(t) + w * math.sin(t)) * (0.060 + 0.004 * math.sin(3 * t)) for t in np.linspace(0, 2 * math.pi * 3.0, 70)]
wound += [wound[-1].lerp(hang_from + Vector((0, 0, 0.03)), t) + axis.cross(w) * 0.012 * math.sin(math.pi * t) for t in (0.25, 0.5, 0.75, 1.0)]
cuff_chain = chain("cuff_chain", wound)
z.extra_bones.update({
    "chain": ("hand_r", hang_from, top), "lamp": ("chain", top, base), "lens": ("lamp", LENS, LENS + Vector((0, -0.05, 0))),
})
z.joints["lens"] = LENS
say("iron")

z.add("body", body, "skin", "skin", density=0.40, pictures=pictures["body"])
z.add("head", head, "skin", "skin", density=2.1, pictures=pictures["head"])
z.add("hands", hands, "skin", "skin", density=1.5, pictures=pictures["hands"])
z.add("eyes", eyes, "eyes", "eyes", density=2.0, uv="smart")
z.low("coat", coat, 20000, "cloth", density=1.0, seams=body_seams(j, 0.050), group="over", rips=[
    ("ball", ((0.235, 0.02, 0.420), (0.055, 0.20, 0.150))), ("ball", ((-0.170, -0.17, 0.400), (0.060, 0.14, 0.120))), ("ball", ((0.090, -0.20, 0.350), (0.060, 0.12, 0.060))), ("ball", ((-0.060, 0.24, 0.380), (0.085, 0.14, 0.130))),
    ("ball", ((0.130, 0.22, 0.350), (0.050, 0.14, 0.085))), ("ball", ((-0.250, 0.06, 0.350), (0.060, 0.12, 0.080))), ("slash", (0.110, 1.215, 0.170, 1.060, 0.013)), ("slash", (-0.150, 1.080, -0.095, 0.960, 0.012)), ("ball", ((0.375, 0.07, 1.200), (0.040, 0.045, 0.045)))])
z.low("trousers", trousers, 6000, "cloth", density=0.75, seams=leg_seams(0.03), group="under", rips=[("ball", ((0.135, -0.05, 0.520), (0.050, 0.06, 0.070)))])
for s in "lr":
    z.add(f"boot_{s}", boots[s], "leather", density=0.8, uv="smart", group="under")
z.add("collar", collar, "cloth", "near", density=1.0, uv="smart", group="top")
z.add("boards", boards, "cloth", "like:coat", density=1.1, uv="smart", group="top")
z.add("crown", cap["crown"], "cloth", "bone:head", density=1.0, uv="smart", group="top")
z.add("band", cap["band"], "cloth", "bone:head", density=1.2, uv="smart", group="top")
z.add("peak", cap["peak"], "leather", "bone:head", density=1.2, uv="smart", group="top")
buttons = merge("buttons", [o for o in brass if o.name.split(".")[0].startswith(("button", "stud"))])
badge = merge("badge_", [o for o in bpy.data.objects if o.name.split(".")[0].rstrip("-0123456789") in ("cord", "badge", "spoke", "wing")])
z.add("buttons", buttons, "brass", "like:coat", density=1.0, uv="smart", group="top")
z.add("badge", badge, "brass", "bone:head", density=1.3, uv="smart", group="top")
z.add("spikes", spikes, "metal", "bone:spine_5", density=0.9, uv="smart", group="top")
z.add("cuff_chain", cuff_chain, "metal", "bone:forearm_r", density=0.6, uv="smart", group="top")
z.add("links", links, "metal", "bone:chain", density=0.6, uv="smart", group="top", piece="lamp")
z.add("lamp", case, "metal", "bone:lamp", density=0.9, uv="smart", group="top", piece="lamp")
z.add("lens", lens, "lens", "bone:lens", density=1.6, uv="smart", group="top", piece="lamp")
z.enlarge(SIZE)
OUTFITS = {"a": {"parts": list(z.parts), "tint": {}}}
POSTURE = {"all": {"spine_1": (2, 0, 0), "spine_3": (4, 4, 0), "arm_l": (0, 8, 0), "arm_r": (0, -4, 0), "neck_1": (3, 0, 0), "head": (-2, 0, 0)}}


def drag(z):
    """The Walker's movements, with the lamp scraping along the floor behind him."""
    clips = z.borrowed_moves(POSTURE)
    j, bones = z.joints, z.extra_bones
    start, end = bones["chain"][1], bones["chain"][2]
    long, tall = (end - start).length, bones["lamp"][1].z - bones["lamp"][2].z
    for clip, frames in clips.items():
        for f, (turns, shifts) in enumerate(frames):
            w = 2 * math.pi * f / (len(frames) - 1)
            # The lamp is heavy: that arm hangs straight down and hardly swings.
            swing = 0.05 * math.sin(w) * (1.0 if clip == "walk" else 0.3)
            for n, end_, line in (("arm_r", "forearm_r", (-0.34, 0.10 + swing, -1)), ("forearm_r", "hand_r", (-0.16, -0.10 + swing, -1)), ("hand_r", "grip_r", (-0.04, 0.10 + swing, -1))):
                turns[n] = turns["spine_5"].slerp(Quaternion(), 0.7) @ aim(j[end_] - j[n], Vector((0, -1, 0)), line, Vector((0.25, -1, 0)))
            at = z.place(turns, shifts["hips"])
            hand = at["hand_r"] + turns["hand_r"] @ (start - j["hand_r"])
            shake = 1.0 if clip == "walk" else 0.15
            lean = -7 - 3 * shake * math.sin(w)
            lift = tall + abs(math.sin(math.radians(lean))) * ROUND * SIZE * 1.1
            drop = hand.z - lift
            if drop < long:
                away = math.sqrt(long * long - drop * drop)
                line = Vector((-0.12 * away, 0.99 * away, -drop))
            else:
                line = Vector((0.02 * math.sin(w), 0.02 * math.cos(w), -1))
            turns["chain"] = Vector((0, 0, -1)).rotation_difference(line.normalized())
            turns["lamp"] = turns["lens"] = pitch(lean, 2.5 * shake * math.sin(2 * w + 0.7), 5 * shake * math.sin(w + 0.4))
    return clips


if "shape" in sys.argv:
    preview(z, OUTFITS["a"]["parts"], "_a", head=0.62)
    say("previews", sum(triangles(p["obj"]) for p in z.parts.values()))
else:
    z.finish(OUTFITS, clips=drag, targets=(20000,), limit=78000, margin=0.003)
