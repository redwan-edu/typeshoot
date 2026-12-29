"""The Spitter: tall, with a stretched neck and a swollen, glowing throat.

Usage: blender -b --factory-startup -P tools/zombies/spitter.py [-- shape | nobake]
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cast_kit import *  # noqa: E402,F403

body, skin_pictures, _ = load_body("mummy_thin")
face, label, main = loose_face_parts(body, 1.6700, 1.7510)

# Pull the head up and a little forward, and give the longer neck enough detail to bend.
LONGER, AHEAD = 0.215, -0.050
on_neck = lambda c: 1.500 < c.z < 1.640 and abs(c.x) < 0.085 and c.y > -0.02
p = coords(body.data)
is_main = label == main
refine(body, lambda c: on_neck(c), 2)
_, label, main = loose_face_parts(body, 1.6700, 1.7510)
SAC = np.array([0, -0.004, 1.700])


def longer(p):
    t = np.clip((p[:, 2] - 1.505) / 0.105, 0, 1)
    # Only the neck itself is stretched; the shoulders stay where they are.
    far = np.hypot(p[:, 0], p[:, 1] - 0.085)
    t *= np.maximum(smooth(0.110, 0.052, far), smooth(1.580, 1.625, p[:, 2]))
    t = np.maximum(t, smooth(1.560, 1.582, p[:, 2]) * smooth(0.030, -0.005, p[:, 1]))  # the chin moves in one piece
    out = p.copy()
    out[:, 2] += LONGER * t
    out[:, 1] += AHEAD * t * t * (3 - 2 * t)
    # The throat: a hanging, lumpy sac on the front of the neck.
    middle = np.stack([np.zeros(len(p)), np.interp(out[:, 2], [1.50, 1.60, 1.80], [0.085, 0.066, 0.030])], 1)
    away = out[:, :2] - middle
    far = np.linalg.norm(away, axis=1)
    direction = away / np.maximum(far, 1e-6)[:, None]
    front = smooth(-0.25, 0.75, -direction[:, 1]) * (far < 0.10)
    tall = np.exp(-((out[:, 2] - SAC[2]) / 0.066) ** 2)
    lumps = 1 + 0.16 * np.sin(out[:, 0] * 95 + 1) * np.sin(out[:, 2] * 80) + 0.10 * np.sin(out[:, 0] * 170 + out[:, 2] * 140)
    push = 0.076 * front * tall * lumps * (label == main)
    out[:, :2] += direction * push[:, None]
    out[:, 2] -= push * 0.30
    return out


move(body, longer)


def soften(bm):
    """Evens out the skin between the chin and the throat."""
    verts = [v for v in bm.verts if 1.640 < v.co.z < 1.815 and v.co.y < 0.045 and abs(v.co.x) < 0.055 and v.co.y > -0.072]
    for _ in range(14):
        bmesh.ops.smooth_vert(bm, verts=verts, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)


edit(body, soften)
up = lambda x, y, z: (x, y + AHEAD, z + LONGER)
flatten_brow(body, up(0, -0.045, 1.800), 0.040, 0.024)
j = joints_of({
    "hips": (0, 0.090, 1.030), "chest": (0, 0.130, 1.33), "neck_1": (0, 0.095, 1.530), "neck_2": (0, 0.060, 1.705), "head": up(0, 0.050, 1.665),
    "shoulder_l": (0.030, 0.080, 1.500), "arm_l": (0.165, 0.110, 1.490), "forearm_l": (0.380, 0.140, 1.270), "hand_l": (0.580, 0.030, 1.080), "grip_l": (0.645, -0.030, 0.985),
    "thigh_l": (0.092, 0.080, 0.950), "shin_l": (0.128, 0.060, 0.550), "foot_l": (0.188, 0.135, 0.090), "toes_l": (0.200, 0.010, 0.030), "tip_l": (0.205, -0.050, 0.020),
    "jaw": up(0, 0.030, 1.700), "eye_l": up(0.0295, -0.032, 1.751), "eye_r": up(-0.0295, -0.032, 1.751),
})
j["word"] = ray_front(body, 0, 1.800 + LONGER)
j["head"].z = max(j["head"].z, 1.87)
z = Zombie("spitter", j)
z.extra_bones["throat"] = ("neck_2", Vector(SAC) + Vector((0, -0.035, 0)), Vector(SAC) + Vector((0, -0.09, 0)))
j["throat"] = Vector(SAC) + Vector((0, -0.035, 0))
z.notes["jaw_share"] = dict(line_height=1.6700 + LONGER, half_width=0.020, front=-0.040 + AHEAD, hinge=tuple(j["jaw"]), chin=1.625 + LONGER)
say("neck")

skin = collider(body, 0.0070)
shirt = top_cut(body, "shirt", j, 0.900, (0.080, 0.094, 0.098, 1.455), (0.95, 1.45), grow=0.013, voxel=0.0115, armhole=0.0, sleeve_radius=0.062)
hang(shirt, [skin], lambda p: np.where(p[:, 2] > 1.490, 1.0, 0.0), 26, grow=0.03, mass=0.035, bend=1.0, stiff=18)
flat = ellipse_tube(0.95, 1.09, (0.128, 0.088), (0.138, 0.098), 0.080)
trousers = trouser_cut(body, "trousers", j, 1.075, (0.150, 0.300), grow=0.014, loose=(0.088, 0.078, 0.080), voxel=0.012, extras=[flat])
bpy.data.objects.remove(flat)
hang(trousers, [skin], lambda p: np.where(p[:, 2] > 1.045, 1.0, 0.0), 26, grow=0.03, mass=0.04, bend=1.5, stiff=20)
over(shirt, [trousers], 1.10)
say("clothes")

z.add("body", body, "skin", "skin", density=1.0, pictures=skin_pictures)
z.low("shirt", shirt, 6400, "cloth", seams=body_seams(j, 0.11), group="over", rips=[
    ("ball", ((-0.075, -0.030, 1.220), (0.062, 0.090, 0.090))), ("slash", (0.030, 1.330, 0.120, 1.215, 0.012)), ("slash", (0.020, 1.120, 0.105, 1.020, 0.010)),
    ("ball", ((0.100, 0.02, 0.900), (0.070, 0.11, 0.085))), ("ball", ((-0.110, 0.13, 0.920), (0.070, 0.10, 0.110))), ("ball", ((0.330, 0.150, 1.330), (0.040, 0.030, 0.045)))])
z.low("trousers", trousers, 6200, "cloth", seams=leg_seams(0.08), group="over", rips=[
    ("ball", ((-0.130, 0.000, 0.550), (0.055, 0.075, 0.075))), ("slash", (0.090, 0.800, 0.165, 0.690, 0.013)), ("ball", ((0.180, 0.10, 0.170), (0.05, 0.10, 0.060))), ("ball", ((-0.180, 0.14, 0.320), (0.07, 0.05, 0.080)))])

OUTFITS = {
    "a": {"parts": ["body", "shirt", "trousers"], "tint": {"shirt": (0.80, 0.78, 0.66), "trousers": (0.095, 0.115, 0.100), "skin": (1.0, 1.0, 1.0)}},
    "b": {"parts": ["body", "trousers"], "tint": {"trousers": (0.300, 0.215, 0.140), "skin": (0.93, 1.04, 0.90)}},
    "c": {"parts": ["body", "shirt", "trousers"], "tint": {"shirt": (0.215, 0.270, 0.350), "trousers": (0.340, 0.320, 0.260), "skin": (1.04, 0.97, 0.94)}},
}
face, label, main = loose_face_parts(body, 1.6700 + LONGER, 1.7510 + LONGER)


def tweak(name, obj, p, table, col):
    return face(table, col) if name == "body" else table


POSTURE = {"all": {"spine_1": (4, 0, 0), "spine_4": (6, 0, 0), "neck_1": (-4, 0, 0), "neck_2": (-10, 0, 0), "head": (-16, 0, 0)}, "attack": {"neck_1": (12, 0, 0), "head": (-28, 0, 0)}}
if "shape" in sys.argv:
    for key, spec in OUTFITS.items():
        preview(z, spec["parts"], f"_{key}", head=0.52)
    say("previews")
else:
    z.finish(OUTFITS, posture=POSTURE, tweak=tweak)
