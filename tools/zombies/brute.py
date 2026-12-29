"""The Brute: 2.5 metres of bare muscle in torn work trousers. Its left arm is a separate piece, so it can be shot off.

Usage: blender -b --factory-startup -P tools/zombies/brute.py [-- shape | nobake]
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cast_kit import *  # noqa: E402,F403

body, skin_pictures, _ = load_body("mutant")
SHOULDER, ELBOW, WRIST = np.array([0.330, 0.070, 1.970]), np.array([0.580, 0.060, 1.740]), np.array([0.880, -0.050, 1.500])


def heavier(p):
    """Bigger arms, fists and shoulders; everything else stays."""
    out = p.copy()
    side = np.sign(p[:, 0])
    q = p.copy()
    q[:, 0] *= side
    for a, b, grow, fade in ((SHOULDER, ELBOW, 0.24, 0.30), (ELBOW, WRIST, 0.30, 0.25)):
        d = (b - a) / np.linalg.norm(b - a)
        t = (q - a) @ d
        on = smooth(-0.02, 0.12, t) * smooth(np.linalg.norm(b - a) + 0.06, np.linalg.norm(b - a) - 0.06, t) * (q[:, 0] > 0.30)
        away = q - (a + t[:, None] * d)
        q = q + away * (grow * on)[:, None]
    fist = smooth(0.84, 0.92, q[:, 0])
    q = q + (q - WRIST) * (0.20 * fist)[:, None]
    # Heaped muscle on top of the shoulders and back.
    hump = np.exp(-(((q[:, 0] - 0.17) / 0.15) ** 2 + ((q[:, 1] - 0.13) / 0.14) ** 2 + ((q[:, 2] - 2.06) / 0.13) ** 2))
    q[:, 2] += 0.065 * hump
    q[:, 1] += 0.045 * hump
    out[:] = q
    out[:, 0] *= side
    return out


move(body, heavier)
body.data.update()
HINGE = (0, 0.010, 2.275)
refine(body, lambda c: 2.150 < c.z < 2.420 and c.y < 0.02 and abs(c.x) < 0.13, 1)
refine(body, lambda c: 2.190 < c.z < 2.275 and c.y < -0.02 and abs(c.x) < 0.09, 1)
cavity, teeth_up, teeth_low = open_mouth(body, 2.232, 0.048, -0.100, HINGE, 2.150, 17, count=(9, 8), long=(0.019, 0.021), seed=3, wide_teeth=0.88, sharp=(0.6, 0.4), arch=0.006, inset=0.009, cut_front=-0.05)
flatten_brow(body, (0, -0.125, 2.405), 0.055, 0.030)
j = joints_of({
    "hips": (0, 0.030, 1.330), "chest": (0, 0.070, 1.720), "neck_1": (0, 0.090, 2.080), "neck_2": (0, 0.060, 2.150), "head": (0, 0.030, 2.225),
    "shoulder_l": (0.080, 0.080, 2.010), "arm_l": tuple(SHOULDER), "forearm_l": tuple(ELBOW), "hand_l": tuple(WRIST), "grip_l": (0.965, -0.090, 1.370),
    "thigh_l": (0.145, 0.010, 1.220), "shin_l": (0.210, -0.010, 0.760), "foot_l": (0.250, 0.095, 0.130), "toes_l": (0.300, -0.090, 0.040), "tip_l": (0.330, -0.185, 0.030),
    "jaw": HINGE, "eye_l": (0.047, -0.100, 2.328), "eye_r": (-0.047, -0.100, 2.328),
})
j["word"] = ray_front(body, 0, 2.405)
for s, x in (("l", 1), ("r", -1)):
    front = ray_front(body, 0.047 * x, 2.326)
    j[f"eye_{s}"] = front + Vector((0, 0.0085, 0))
z = Zombie("brute", j)
z.whole = copy(body, "whole")
eyes = eyeballs(j, 0.0165)
say("mouth")

skin = collider(body, 0.0095)
flat = ellipse_tube(1.12, 1.40, (0.235, 0.165), (0.215, 0.150), 0.010)
trousers = trouser_cut(body, "trousers", j, 1.360, (0.420, 0.620), grow=0.013, loose=(0.150, 0.125, 0.120), voxel=0.0155, extras=[flat])
hang(trousers, [skin], lambda p: np.where(p[:, 2] > 1.315, 1.0, 0.0), 24, grow=0.02, mass=0.06, bend=3.0, stiff=26)
bpy.data.objects.remove(flat)
# A butcher's apron over the front.
apron = covering(body, "apron", 0.030, 0.016, 12)
for point, normal in (((0, 0, 1.95), (0, 0, 1)), ((0, 0, 0.80), (0, 0, -1)), ((0.24, 0, 0), (1, 0, 0)), ((-0.24, 0, 0), (-1, 0, 0)), ((0, 0.02, 0), (0, 1, 0))):
    cut(apron, point, normal)
biggest_piece(apron)
for x in (1, -1):  # the bib is narrower than the skirt
    cut(apron, (0.150 * x, 0, 1.600), (x, 0, 0.45), where=lambda c, x=x: c.x * x > 0 and 1.42 < c.z < 1.70)
    cut(apron, (0.105 * x, 0, 0), (x, 0, 0), where=lambda c, x=x: c.x * x > 0 and c.z >= 1.68)
hang(apron, [skin, trousers], lambda p: np.where(p[:, 2] > 1.90, 1.0, 0.0), 22, grow=-0.005, mass=0.08, bend=6.0, stiff=30)
even_edges(apron, 0.018)
flesh_line = lambda x, y0, z0, x1, z1: [Vector((x + (x1 - x) * t, ray_front(z.whole, x + (x1 - x) * t, z0 + (z1 - z0) * t).y - 0.012, z0 + (z1 - z0) * t)) for t in np.linspace(0, 1, 7)]
straps = [strap(f"strap_{s}", flesh_line(0.088 * x, 0, 1.915, 0.150 * x, 2.115), 0.036, 0.006, [(0, -1, 0.3)] * 7) for s, x in (("l", 1), ("r", -1))]
strap_part = merge("straps", straps)
say("clothes")

# Take the left arm off just below the shoulder, and hide the join in a ring of torn flesh.
axis = Vector(ELBOW - SHOULDER).normalized()
at = Vector(SHOULDER) + axis * 0.105
arm_skin = copy(body, "arm_skin")
outer = lambda c: c.x > 0.27 and c.z > 1.15
cut(body, at, axis, where=outer)
cut(arm_skin, at, -axis, where=lambda c: True)
cut(arm_skin, (0.27, 0, 0), (-1, 0, 0))
biggest_piece(arm_skin)
loop = max(edge_loops(body), key=lambda l: sum((Vector(a) - Vector(b)).length for a, b in zip(l, l[1:])) * (Vector(l[0]).x > 0.27))
arm_loop = max(edge_loops(arm_skin), key=len)
middle = sum((Vector(p) for p in loop), Vector()) / len(loop)
radius = loop_radius(loop, middle)
ring = torn_ring("ring", middle, axis, radius, 4, thick=0.028, ragged=0.050)
arm_ring = torn_ring("arm_ring", middle + axis * 0.012, axis, lambda t, d: radius(t, d) * 0.985, 9, thick=0.024, ragged=0.055)
shoulder_stump, bone_in = stump("shoulder_stump", loop, axis, sink=0.03, bone=0.030, seed=5)
arm_stump, _ = stump("arm_stump", arm_loop, -axis, sink=0.03, seed=6)
arm_flesh = merge("arm_flesh", [arm_ring, arm_stump])
flesh = merge("flesh", [ring, shoulder_stump])
print("ARM", len(loop), len(arm_loop), middle)

z.add("body", body, "skin", "skin", density=1.0, pictures=skin_pictures)
z.add("arm", arm_skin, "skin", "skin", density=1.0, pictures=skin_pictures, piece="arm_l")
z.add("eyes", eyes, "eyes", "eyes", density=1.3, uv="smart")
z.add("cavity", cavity, "mouth", "mouth", density=0.6, uv="smart")
z.add("teeth_up", teeth_up, "teeth", "bone:head", density=0.8, uv="smart")
z.add("teeth_low", teeth_low, "teeth", "bone:jaw", density=0.8, uv="smart")
z.add("flesh", flesh, "flesh", "bone:arm_l", density=0.7, uv="smart")
z.add("arm_flesh", arm_flesh, "flesh", "bone:arm_l", density=0.7, uv="smart", piece="arm_l")
z.add("bone_in", bone_in, "bone", "bone:arm_l", density=0.6, uv="smart")
z.low("trousers", trousers, 6000, "cloth", density=0.85, seams=leg_seams(0.0), group="over", rips=[
    ("ball", ((0.215, -0.10, 0.760), (0.085, 0.10, 0.105))), ("slash", (-0.250, 1.060, -0.120, 0.930, 0.018)), ("ball", ((-0.240, 0.0, 0.620), (0.11, 0.17, 0.070))), ("ball", ((0.250, 0.12, 0.420), (0.12, 0.10, 0.090)))])
z.low("apron", apron, 3000, "vest", density=0.8, seams=lambda c: 0, group="apron", rips=[
    ("slash", (0.040, 1.480, 0.170, 1.330, 0.018)), ("ball", ((-0.230, -0.15, 0.820), (0.10, 0.25, 0.150))), ("ball", ((0.120, -0.15, 0.780), (0.09, 0.25, 0.080)))])
z.add("straps", strap_part, "leather", density=0.6, uv="smart", group="apron")

SKIN = ["body", "arm", "eyes", "cavity", "teeth_up", "teeth_low", "flesh", "arm_flesh", "bone_in"]
OUTFITS = {
    "a": {"parts": SKIN + ["trousers"], "tint": {"trousers": (0.50, 0.175, 0.045), "skin": (1.0, 1.0, 1.0)}},
    "b": {"parts": SKIN + ["trousers", "apron", "straps"], "tint": {"trousers": (0.16, 0.16, 0.17), "apron": (0.62, 0.58, 0.50), "skin": (0.93, 0.98, 0.92)}},
    "c": {"parts": SKIN + ["trousers"], "tint": {"trousers": (0.115, 0.165, 0.270), "skin": (1.03, 0.94, 0.90)}},
}
POSTURE = {"all": {"spine_1": (10, 0, 0), "spine_3": (8, 0, 0), "spine_5": (8, 0, 0), "neck_1": (-12, 0, 0), "head": (-24, 0, 0), "arm_l": (0, 8, 0), "arm_r": (0, -8, 0)}}
if "shape" in sys.argv:
    for key, spec in OUTFITS.items():
        preview(z, spec["parts"], f"_{key}", head=0.46)
    say("previews")
else:
    z.finish(OUTFITS, posture=POSTURE)
