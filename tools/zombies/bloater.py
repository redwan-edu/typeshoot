"""The Bloater: swollen with gas until its skin splits.

Usage: blender -b --factory-startup -P tools/zombies/bloater.py [-- shape | nobake]
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cast_kit import *  # noqa: E402,F403

body, skin_pictures, _ = load_body("bloated_one")
refine(body, lambda c: 1.56 < c.z < 1.80 and c.y < -0.04 and abs(c.x) < 0.09, 1)
rng = np.random.default_rng(17)
BELLY = np.array([0, -0.060, 1.050])
places = surface(body)
boils = []
while len(boils) < 46:  # blisters, mostly on the belly, back and shoulders
    a, h = rng.uniform(0, 6.28), rng.normal(1.12, 0.22)
    hit = places.ray_cast(Vector((0, -0.03, h)) + Vector((math.cos(a), math.sin(a), 0)) * 1.0, -Vector((math.cos(a), math.sin(a), 0)))[0]
    if hit is not None and 0.80 < h < 1.52:
        boils.append((np.array(hit), rng.uniform(0.012, 0.040)))


def swell(p):
    out = p.copy()
    side = np.sign(p[:, 0])
    trunk = smooth(0.74, 0.92, p[:, 2]) * smooth(1.56, 1.40, p[:, 2]) * smooth(0.36, 0.22, np.abs(p[:, 0]))
    out[:, 0] *= 1 + 0.27 * trunk
    out[:, 1] = -0.02 + (p[:, 1] + 0.02) * (1 + 0.24 * trunk)
    # Arms and legs like filled sausages.
    q = out.copy()
    q[:, 0] *= side
    q[:, 0] += 0.050 * smooth(0.20, 0.32, q[:, 0]) * (q[:, 2] > 1.2)
    for a, b, grow in (((0.24, 0.04, 1.44), (0.47, 0.04, 1.44), 0.42), ((0.47, 0.04, 1.44), (0.70, 0.04, 1.44), 0.38), ((0.12, 0.0, 0.88), (0.13, -0.02, 0.51), 0.26), ((0.13, -0.02, 0.51), (0.15, 0.03, 0.09), 0.34)):
        a, b = np.array(a), np.array(b)
        full = np.linalg.norm(b - a)
        d = (b - a) / full
        t = (q - a) @ d
        away = q - (a + t[:, None] * d)
        near = smooth(-0.02, 0.10, t) * smooth(full + 0.02, full - 0.05, t) * (np.linalg.norm(away, axis=1) < 0.15) * ((q[:, 0] > 0.2) if a[2] > 1 else (q[:, 0] > 0.0))
        q = q + away * (grow * near)[:, None]
    q[:, 0] *= side
    out = q
    # Neck and cheeks swallowed by swelling.
    neck = np.exp(-((out[:, 2] - 1.520) / 0.060) ** 2) * (np.abs(out[:, 0]) < 0.16)
    middle = np.array([0, -0.030])
    out[:, :2] += (out[:, :2] - middle) * (0.24 * neck)[:, None]
    return out


move(body, swell)
body.data.update()
places = surface(body)
boils = [(places.find_nearest(Vector(swell(c[None])[0]))[0], r) for c, r in boils]


def blister(p):
    """Raises every boil out of the skin."""
    out = p.copy()
    normals = np.empty(len(body.data.vertices) * 3, np.float32)
    body.data.vertices.foreach_get("normal", normals)
    normals = normals.reshape(-1, 3)
    for c, r in boils:
        d = np.linalg.norm(p - np.array(c), axis=1)
        out += normals * (np.sqrt(np.clip(1 - (d / r) ** 2, 0, 1)) * r * 0.42)[:, None]
    return out


refine(body, lambda c: any((b - c).length < r * 1.4 for b, r in boils), 1)
body.data.update()
move(body, blister)
HINGE = (0, -0.020, 1.640)
j = joints_of({
    "hips": (0, 0.010, 0.930), "chest": (0, 0.030, 1.220), "neck_1": (0, 0.030, 1.470), "neck_2": (0, 0.010, 1.540), "head": (0, -0.020, 1.600),
    "shoulder_l": (0.070, 0.040, 1.450), "arm_l": (0.255, 0.040, 1.440), "forearm_l": (0.470, 0.040, 1.440), "hand_l": (0.700, 0.040, 1.440), "grip_l": (0.800, 0.030, 1.430),
    "thigh_l": (0.120, 0.000, 0.860), "shin_l": (0.130, -0.020, 0.510), "foot_l": (0.150, 0.030, 0.095), "toes_l": (0.180, -0.110, 0.030), "tip_l": (0.200, -0.180, 0.020),
    "jaw": HINGE, "eye_l": (0.036, -0.105, 1.701), "eye_r": (-0.036, -0.105, 1.701),
})
flatten_brow(body, (0, -0.105, 1.757), 0.040, 0.022)
j["word"] = ray_front(body, 0, 1.757)
z = Zombie("bloater", j)
z.height = 1.8
z.notes["jaw_share"] = dict(line_height=1.603, half_width=0.034, front=-0.150, hinge=HINGE, chin=1.520)
z.notes["boils"] = [[*(round(x, 4) for x in c), round(float(r), 4)] for c, r in boils]
eyes = eyeballs(j, 0.0160)
say("swelling")

skin = collider(body, 0.0075)
# An undershirt stretched to its limit, riding up over the belly.
vest = top_cut(body, "vest", j, 1.060, (-0.010, 0.120, 0.115, 1.395), 0, grow=0.009, voxel=0.0125, armhole=0.018, rounds=8)
hang(vest, [skin], lambda p: np.where(p[:, 2] > 1.43, 1.0, 0.0), 18, grow=0.0, mass=0.03, bend=0.8, stiff=30, space=0.004)
flat = ellipse_tube(0.80, 0.93, (0.180, 0.140), (0.200, 0.160), -0.010)
trousers = trouser_cut(body, "trousers", j, 0.905, (0.130, 0.200), grow=0.013, loose=(0.128, 0.104, 0.100), voxel=0.0130, extras=[flat])
bpy.data.objects.remove(flat)
hang(trousers, [skin], lambda p: np.where(p[:, 2] > 0.870, 1.0, 0.0), 22, grow=0.015, mass=0.05, bend=1.8, stiff=22)
tree = surface(skin)


def brace(x):
    """One strap of a pair of braces, from the front of the trousers over the shoulder to the back."""
    points, normals = [], []
    for t in np.linspace(0, 1, 26):
        a = math.pi * t
        out = Vector((0, -math.cos(a), math.sin(a) * 1.0))
        centre = Vector((x * (1 - 0.35 * t), 0.0, 1.16))
        hit, n, _, _ = tree.ray_cast(centre + out * 1.2, -out)
        points.append(hit + n * 0.004)
        normals.append(n)
    points[0].z, points[-1].z = 0.900, 0.905
    return strap("brace", points, 0.032, 0.003, normals)


braces = merge("braces", [brace(0.130), brace(-0.130)])
shoes = {s: shoe(f"shoe_{s}", body, j, s, high=0.085) for s in "lr"}
say("clothes")

z.add("body", body, "skin", "skin", density=1.0, pictures=skin_pictures)
z.add("eyes", eyes, "eyes", "eyes", density=1.6, uv="smart")
z.low("vest", vest, 5000, "cloth", seams=body_seams(j, 0.03), group="over", rips=[
    ("slash", (0.030, 1.230, 0.120, 1.100, 0.026)), ("slash", (-0.150, 1.190, -0.085, 1.060, 0.020)), ("ball", ((-0.170, 0.14, 1.090), (0.090, 0.12, 0.080))), ("slash", (-0.060, 1.330, 0.015, 1.275, 0.012))])
z.low("trousers", trousers, 5600, "cloth", seams=leg_seams(0.0), group="over", rips=[
    ("ball", ((-0.150, -0.09, 0.520), (0.060, 0.09, 0.070))), ("slash", (0.090, 0.760, 0.190, 0.640, 0.020)), ("ball", ((0.180, 0.09, 0.150), (0.08, 0.08, 0.060)))])
z.add("braces", braces, "strap", "near", density=0.9, uv="smart", group="braces")
for s in "lr":
    z.add(f"shoe_{s}", shoes[s], "leather", density=0.7, uv="smart", group="over")
OUTFITS = {
    "a": {"parts": ["body", "eyes", "vest", "trousers", "shoe_l", "shoe_r"], "tint": {"vest": (0.92, 0.90, 0.80), "trousers": (0.110, 0.120, 0.150), "skin": (1.0, 1.0, 1.0)}},
    "b": {"parts": ["body", "eyes", "trousers", "braces", "shoe_l"], "tint": {"trousers": (0.310, 0.250, 0.165), "braces": (0.26, 0.10, 0.07), "skin": (0.90, 1.02, 0.86)}},
    "c": {"parts": ["body", "eyes", "vest", "trousers", "braces", "shoe_r"], "tint": {"vest": (0.36, 0.42, 0.47), "trousers": (0.17, 0.165, 0.150), "braces": (0.20, 0.20, 0.22), "skin": (1.06, 0.92, 0.96)}},
}
POSTURE = {"all": {"spine_1": (-5, 0, 0), "spine_4": (-4, 0, 0), "head": (6, 0, 0), "arm_l": (0, -16, 0), "arm_r": (0, 16, 0)}}
if "shape" in sys.argv:
    for key, spec in OUTFITS.items():
        preview(z, spec["parts"], f"_{key}", head=0.36)
    say("previews")
else:
    z.finish(OUTFITS, posture=POSTURE)
