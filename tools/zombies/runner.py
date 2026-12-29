"""The Runner: thin, in ripped running gear, ribs showing.

Usage: blender -b --factory-startup -P tools/zombies/runner.py [-- shape | nobake]
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cast_kit import *  # noqa: E402,F403

body, skin_pictures, extra = load_body("mummy_ribs")
j = joints_of({
    "hips": (0, 0.045, 0.930), "chest": (0, 0.095, 1.22), "neck_1": (0, 0.085, 1.415), "neck_2": (0, 0.070, 1.470), "head": (0, 0.045, 1.530),
    "shoulder_l": (0.030, 0.070, 1.385), "arm_l": (0.182, 0.115, 1.345), "forearm_l": (0.398, 0.138, 1.135), "hand_l": (0.588, 0.018, 0.970), "grip_l": (0.655, -0.040, 0.880),
    "thigh_l": (0.092, 0.035, 0.850), "shin_l": (0.127, 0.010, 0.485), "foot_l": (0.183, 0.080, 0.085), "toes_l": (0.198, -0.055, 0.030), "tip_l": (0.205, -0.125, 0.020),
    "shin_r": (-0.140, 0.010, 0.485), "foot_r": (-0.190, 0.080, 0.085), "toes_r": (-0.200, -0.055, 0.030), "tip_r": (-0.203, -0.125, 0.020),
    "jaw": (0, 0.025, 1.560), "eye_l": (0.0345, -0.030, 1.6165), "eye_r": (-0.0345, -0.030, 1.6165),
})
flatten_brow(body, (0, -0.045, 1.672), 0.045, 0.024)
j["word"] = ray_front(body, 0, 1.672)
z = Zombie("runner", j)
face, label, main = loose_face_parts(body, 1.5255, 1.6165)
z.notes["jaw_share"] = dict(line_height=1.5255, half_width=0.024, front=-0.040, hinge=tuple(j["jaw"]), chin=1.485)

skin = collider(body, 0.0065)

# A running vest, torn open down one side.
vest = top_cut(body, "vest", j, 0.945, (0.070, 0.074, 0.078, 1.355), 0, grow=0.010, voxel=0.0105, armhole=0.022)
hang(vest, [skin], lambda p: np.where((p[:, 2] > 1.385), 1.0, 0.0), 22, grow=0.008, mass=0.03, bend=0.8, stiff=22)
vest_rips = [("ball", ((0.125, -0.050, 1.165), (0.062, 0.095, 0.080))), ("slash", (-0.120, 1.300, -0.035, 1.225, 0.010)), ("ball", ((-0.060, 0.150, 1.030), (0.060, 0.080, 0.075))), ("ball", ((-0.120, -0.03, 0.945), (0.050, 0.080, 0.050))), ("ball", ((0.085, -0.05, 0.940), (0.045, 0.07, 0.035)))]

# Short, loose running shorts, and tracksuit trousers for the others.
flat = [ellipse_tube(0.80, 1.00, (0.150, 0.105), (0.140, 0.100), 0.030)]
shorts = trouser_cut(body, "shorts", j, 0.985, 0.640, grow=0.016, loose=(0.092, 0.098, 0.090), voxel=0.0115, extras=flat)
hang(shorts, [skin], lambda p: np.where(p[:, 2] > 0.955, 1.0, 0.0), 22, grow=0.02, mass=0.03, bend=1.0, stiff=18)
sweats = trouser_cut(body, "sweats", j, 0.985, (0.235, 0.120), grow=0.013, loose=(0.084, 0.070, 0.058), voxel=0.0115, extras=flat)
bpy.data.objects.remove(flat[0])
hang(sweats, [skin], lambda p: np.where(p[:, 2] > 0.955, 1.0, 0.0), 26, grow=0.03, mass=0.035, bend=1.4, stiff=20)
over(vest, [shorts, sweats], 1.02)
bib = patch(vest, "bib", (-0.095, 1.030), (0.060, 1.150))
say("clothes")

shoes = {s: shoe(f"shoe_{s}", body, j, s) for s in "lr"}
z.add("body", body, "skin", "skin", density=1.0, pictures=skin_pictures)
wisps = extra["extra_1"]
z.add("wisps", wisps, "hair", "bone:head", density=0.5, pictures=json.loads(wisps["pictures"]))
z.low("vest", vest, 5200, "cloth", rips=vest_rips, seams=body_seams(j, 0.09), group="over")
z.low("shorts", shorts, 3800, "cloth", rips=[("slash", (0.075, 0.800, 0.150, 0.700, 0.012))], seams=leg_seams(0.03), group="over")
z.low("sweats", sweats, 5600, "cloth", rips=[("ball", ((0.135, -0.055, 0.490), (0.055, 0.075, 0.060))), ("slash", (-0.170, 0.640, -0.085, 0.580, 0.010))], seams=leg_seams(0.03), group="other")
z.add("bib", bib, "paper", density=1.6, group="paper", seams=lambda c: 0)
for s in "lr":
    z.add(f"shoe_{s}", shoes[s], "leather", density=0.8, uv="smart", group="over")

OUTFITS = {
    "a": {"parts": ["body", "wisps", "vest", "bib", "shorts", "shoe_r"], "tint": {"vest": (0.62, 0.075, 0.055), "shorts": (0.055, 0.058, 0.070), "shoe_r": (0.85, 0.88, 0.30), "skin": (1.0, 0.98, 0.95)}},
    "b": {"parts": ["body", "sweats", "shoe_l", "shoe_r"], "tint": {"sweats": (0.30, 0.31, 0.33), "leather": (0.75, 0.75, 0.78), "skin": (1.08, 0.97, 0.90)}},
    "c": {"parts": ["body", "wisps", "vest", "bib", "sweats", "shoe_l"], "tint": {"vest": (0.10, 0.42, 0.44), "sweats": (0.060, 0.075, 0.130), "shoe_l": (0.95, 0.42, 0.14), "skin": (0.90, 1.0, 0.92)}},
}


def tweak(name, obj, p, table, col):
    return face(table, col) if name == "body" else table


POSTURE = {"all": {"spine_1": (13, 0, 0), "spine_4": (9, 0, 0), "neck_1": (-8, 0, 0), "head": (-10, 0, 0)}, "walk": {"spine_1": (22, 0, 0), "head": (-18, 0, 0)}}
if "shape" in sys.argv:
    for key, spec in OUTFITS.items():
        preview(z, spec["parts"], f"_{key}")
    say("previews")
else:
    z.finish(OUTFITS, posture=POSTURE, tweak=tweak)
