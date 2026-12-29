"""The Screamer: pale and eyeless, with its jaw torn wide open.

Usage: blender -b --factory-startup -P tools/zombies/screamer.py [-- shape | nobake]
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cast_kit import *  # noqa: E402,F403

body, skin_pictures, _ = load_body("creature")


j = joints_of({
    "hips": (0, 0.010, 0.996), "chest": (0, 0.045, 1.300), "neck_1": (0, 0.050, 1.520), "neck_2": (0, 0.040, 1.580), "head": (0, 0.027, 1.640),
    "shoulder_l": (0.040, 0.056, 1.497), "arm_l": (0.190, 0.057, 1.435), "forearm_l": (0.344, 0.057, 1.232), "hand_l": (0.488, -0.076, 1.015), "grip_l": (0.520, -0.110, 0.920),
    "thigh_l": (0.098, -0.008, 0.937), "shin_l": (0.134, 0.004, 0.510), "foot_l": (0.169, 0.078, 0.105), "toes_l": (0.189, -0.062, 0.030), "tip_l": (0.199, -0.132, 0.020),
    "jaw": (0, 0.012, 1.700), "eye_l": (0.040, -0.080, 1.752), "eye_r": (-0.040, -0.080, 1.752),
})


def starve(p):
    """Takes the belly off, then narrows the whole body."""
    out = p.copy()
    trunk = smooth(0.83, 0.98, p[:, 2]) * smooth(1.46, 1.32, p[:, 2]) * (np.abs(p[:, 0]) < 0.24)
    out[:, 1] = np.where(p[:, 1] < 0, p[:, 1] * (1 - 0.55 * trunk), p[:, 1])
    out, moved = slimmer(out, 0.19, 0.76, 0.74, 0.70, j)
    for n in ("arm", "forearm", "hand", "grip"):
        j[f"{n}_l"] += moved
        j[f"{n}_r"] -= moved
    return out


move(body, starve)
body.data.update()
# A wide mouth, cut far into the cheeks and torn open.
refine(body, lambda c: 1.585 < c.z < 1.725 and c.y < 0.045 and abs(c.x) < 0.10, 2)
cavity, teeth_up, teeth_low = open_mouth(body, 1.668, 0.052, -0.052, tuple(j["jaw"]), 1.600, 42, count=(14, 13), long=(0.021, 0.019), wide_teeth=0.60, sharp=(0.15, 0.15), arch=0.013, cut_front=-0.01)
flatten_brow(body, (0, -0.085, 1.805), 0.045, 0.024)
j["word"] = ray_front(body, 0, 1.806)
z = Zombie("screamer", j)
say("mouth")

skin = collider(body, 0.0070)
# A hospital gown, hanging to the shins in rags.
skirt = ellipse_tube(0.36, 1.10, (0.250, 0.170), (0.130, 0.100), 0.010)
gown = top_cut(body, "gown", j, 0.400, (0.050, 0.080, 0.084, 1.462), (0.80, 0.60), grow=0.013, voxel=0.0125, extras=[skirt], armhole=0.0, sleeve_radius=0.066)
bpy.data.objects.remove(skirt)
hang(gown, [skin], lambda p: np.where(p[:, 2] > 1.460, 1.0, 0.0), 34, grow=0.03, mass=0.04, bend=1.0, stiff=16)
flat = ellipse_tube(0.88, 1.04, (0.115, 0.085), (0.120, 0.090), 0.010)
under = trouser_cut(body, "under", j, 1.030, 0.780, grow=0.007, loose=(0.074, 0.07, 0.07), voxel=0.012, extras=[flat])
bpy.data.objects.remove(flat)
line = lambda c: c.y > -0.012 + 0.9 * max(0, 1.775 - c.z) * (abs(c.x) < 0.075) or c.z < 1.60 and c.y > 0.03
hair, hair_pictures = borrow_hair("hair", "hair_b", (0, 0.010, 1.868), 0.086, 0.104, long=2.5, straggle=0.10, hairline=line)
p = coords(hair.data)
free = p.copy()
push_out(hair, surface(gown), 0.012)
q = coords(hair.data)
set_coords(hair.data, np.where((p[:, 2] < 1.50)[:, None], q, free))
say("clothes")

z.add("body", body, "skin", "skin", density=1.0, pictures=skin_pictures)
z.add("cavity", cavity, "mouth", "mouth", density=0.8, uv="smart")
z.add("teeth_up", teeth_up, "teeth", "bone:head", density=1.0, uv="smart")
z.add("teeth_low", teeth_low, "teeth", "bone:jaw", density=1.0, uv="smart")
z.add("hair", hair, "hair", "own_hair", density=0.8, pictures=hair_pictures)
z.add("under", under, "cloth", density=0.5, seams=leg_seams(0.01), group="under")
z.low("gown", gown, 8200, "cloth", seams=body_seams(j, 0.05), group="over", rips=[
    ("slash", (0.060, 1.380, 0.140, 1.250, 0.014)), ("slash", (-0.130, 1.180, -0.040, 1.060, 0.012)), ("ball", ((0.200, -0.10, 0.480), (0.075, 0.16, 0.180))), ("ball", ((-0.120, -0.18, 0.400), (0.070, 0.16, 0.110))),
    ("ball", ((-0.210, 0.12, 0.440), (0.080, 0.16, 0.140))), ("ball", ((0.060, 0.20, 0.390), (0.080, 0.16, 0.090))), ("ball", ((0.0, -0.20, 0.36), (0.05, 0.12, 0.07))), ("ball", ((-0.210, 0.03, 1.420), (0.035, 0.05, 0.030)))])

OUTFITS = {
    "a": {"parts": ["body", "cavity", "teeth_up", "teeth_low", "hair", "under", "gown"], "tint": {"gown": (0.80, 0.92, 0.95), "under": (0.5, 0.5, 0.5), "hair": (0.32, 0.30, 0.30), "skin": (1.0, 1.0, 1.0)}},
    "b": {"parts": ["body", "cavity", "teeth_up", "teeth_low", "under", "gown"], "tint": {"gown": (0.46, 0.60, 0.50), "under": (0.4, 0.4, 0.4), "skin": (1.04, 0.98, 0.95)}},
    "c": {"parts": ["body", "cavity", "teeth_up", "teeth_low", "hair", "under", "gown"], "tint": {"gown": (0.88, 0.80, 0.68), "under": (0.5, 0.45, 0.4), "hair": (1.5, 1.35, 1.15), "skin": (0.94, 0.98, 1.05)}},
}


def tweak(name, obj, p, table, col):
    if name == "hair":  # long strands follow the neck and back more the lower they hang
        table[:] = 0
        low = smooth(1.66, 1.45, p[:, 2])
        table[:, col("head")], table[:, col("neck_1")], table[:, col("spine_5")] = 1 - low, low * 0.4, low * 0.6
    return table


POSTURE = {"all": {"spine_1": (-3, 0, 0), "spine_4": (4, 0, 0), "head": (-6, 0, 0)}, "attack": {"spine_4": (-12, 0, 0), "head": (-14, 0, 0)}}
if "shape" in sys.argv:
    for key, spec in OUTFITS.items():
        preview(z, spec["parts"], f"_{key}", head=0.42)
    say("previews")
else:
    z.finish(OUTFITS, posture=POSTURE, tweak=tweak)
