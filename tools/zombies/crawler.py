"""The Crawler: torn off at the waist, dragging itself along by its arms, its spine bare.

Usage: blender -b --factory-startup -P tools/zombies/crawler.py [-- shape | nobake]
It is modelled upright, like the others; its movements lay it on the floor.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cast_kit import *  # noqa: E402,F403

bpy.ops.wm.read_factory_settings(use_empty=True)
got, pictures = walker_parts({2: 0.95, 10: 0.30, 12: 0.4})
body, head, hands, eyes = got["body"], got["head"], got["hands"], got["eyes"]
j = walker_joints()
WAIST = 1.045
z = Zombie("crawler", j)
z.height = 1.8
z.dropped_bones = LEGS
refine(head, lambda c: c.y < 0.01 and c.z > 1.52, 1)  # it is seen from very close
z.whole = merge("whole", [copy(o, f"w_{n}") for n, o in got.items() if n != "eyes"])
solid = join("solid", [z.whole])

cut(body, (0, 0, WAIST), (0, 0.10, -1), where=lambda c: abs(c.x) < 0.30)
low = lambda l: max(p[2] for p in l) < WAIST + 0.05 and abs(sum(p[0] for p in l) / len(l)) < 0.05
welded = copy(body, "welded")
edit(welded, lambda bm: bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4))
loop = max((l for l in edge_loops(welded) if low(l)), key=len)
bpy.data.objects.remove(welded)
middle = sum((Vector(p) for p in loop), Vector()) / len(loop)
stump_, _ = stump("stump", loop, (0, 0, -1), sink=0.05, seed=12)
ring = torn_ring("ring", middle, (0, 0, -1), loop_radius(loop, middle), 21, thick=0.020, ragged=0.085)
flesh = merge("flesh", [stump_, ring])

# The spine: bare along the back, then hanging out of the waist.
back_tree = surface(z.whole)
spine = []
heights = np.arange(1.400, WAIST - 0.01, -0.0285)
for h in heights:
    hit = back_tree.ray_cast(Vector((0, 1, float(h))), Vector((0, -1, 0)))[0]
    spine.append((Vector((0, hit.y - 0.006, h)), Vector((0, 1, 0))))
start = spine[-1][0]
for i in range(1, 9):
    spine.append((start + Vector((0.004 * math.sin(i * 1.1) * i, -0.0045 * i, -0.0275 * i)), Vector((0.1 * math.sin(i), 1, 0))))
bones = [vertebra(c, (spine[max(i - 1, 0)][0] - spine[min(i + 1, len(spine) - 1)][0]), b, 1.16 if i < len(heights) else 1.05 - 0.035 * (i - len(heights))) for i, (c, b) in enumerate(spine)]
spine_part = merge("spine", bones)

# Entrails dragging behind.
rng = np.random.default_rng(8)
guts = []
for i in range(7):
    a = i / 7 * 2 * math.pi + 0.3
    p0 = middle + Vector((math.cos(a) * 0.070, math.sin(a) * 0.045 - 0.01, 0.035))
    long = rng.uniform(0.26, 0.56)
    waves, size = rng.uniform(0, 6.28, 3), rng.uniform(0.010, 0.0185)
    n = 26
    points = [p0 + Vector((0.035 * math.sin(t * 9 + waves[0]) * t + math.cos(a) * 0.05 * t, 0.026 * math.sin(t * 8 + waves[1]) * t, -long * t - 0.012 * math.sin(t * 17 + waves[2]))) for t in np.linspace(0, 1, n)]
    guts.append(tube(f"gut_{i}", points, [size * (1 + 0.22 * math.sin(t * 26 + waves[2])) * (1 - 0.55 * max(0, t - 0.8) / 0.2) for t in np.linspace(0, 1, n)], 12))
guts_part = merge("guts", guts)
say("flesh")

skin = collider(z.whole, 0.0070)
shirt = top_cut(z.whole, "shirt", j, 1.105, (0.062, 0.086, 0.088, 1.370), (0.90, 1.55), grow=0.011, voxel=0.0112, sleeve_radius=0.058)
hang(shirt, [skin], lambda p: np.where(p[:, 2] > 1.425, 1.0, 0.0), 22, grow=0.015, mass=0.03, bend=0.9, stiff=20)
hair_a, hair_a_pictures = borrow_hair("hair_a", "hair_a", (0, 0.005, 1.775), 0.083, 0.098)
hair_b, hair_b_pictures = borrow_hair("hair_b", "hair_b", (0, 0.005, 1.775), 0.083, 0.098, long=1.5, straggle=0.06)
say("clothes")

z.add("body", body, "skin", "skin", density=1.05, pictures=pictures["body"])
z.add("head", head, "skin", "skin", density=2.0, pictures=pictures["head"])
z.add("hands", hands, "skin", "skin", density=1.3, pictures=pictures["hands"])
z.add("eyes", eyes, "eyes", "eyes", density=2.0, uv="smart")
z.add("flesh", flesh, "flesh", "near", density=0.9, uv="smart")
z.add("spine", spine_part, "bone", "near", density=0.9, uv="smart")
z.add("guts", guts_part, "guts", "near", density=0.8, uv="smart")
z.add("hair_a", hair_a, "hair", "bone:head", density=0.8, pictures=hair_a_pictures, group="hair_a")
z.add("hair_b", hair_b, "hair", "bone:head", density=0.7, pictures=hair_b_pictures, group="hair_b")
z.low("shirt", shirt, 5200, "cloth", seams=body_seams(j, 0.06), group="over", rips=[
    ("ball", ((0.0, 0.200, 1.250), (0.062, 0.11, 0.240))), ("ball", ((0.100, 0.10, 1.100), (0.075, 0.10, 0.075))), ("ball", ((-0.120, -0.02, 1.120), (0.070, 0.12, 0.080))),
    ("slash", (-0.070, 1.360, 0.020, 1.250, 0.011)), ("ball", ((-0.390, 0.06, 1.190), (0.045, 0.045, 0.040)))])
SKIN = ["body", "head", "hands", "eyes", "flesh", "spine", "guts"]
OUTFITS = {
    "a": {"parts": SKIN + ["shirt", "hair_a"], "tint": {"shirt": (0.25, 0.085, 0.075), "hair": (0.5, 0.45, 0.42), "skin": (1.0, 1.0, 1.0)}},
    "b": {"parts": SKIN, "tint": {"skin": (0.93, 0.98, 0.92)}},
    "c": {"parts": SKIN + ["shirt", "hair_b"], "tint": {"shirt": (0.62, 0.62, 0.56), "hair": (1.0, 0.85, 0.65), "skin": (1.03, 0.96, 0.92)}},
}
# A tail of bones, so the spine and entrails drag along the floor.
links = [Vector((0, 0.035 - 0.008 * i, WAIST - 0.02 - 0.135 * i)) for i in range(5)]
for i in range(4):
    z.extra_bones[f"tail_{i + 1}"] = (f"tail_{i}" if i else "hips", links[i], links[i + 1])


def tweak(name, obj, p, table, col):
    if name in ("guts", "flesh", "spine"):
        t = np.clip((WAIST - 0.02 - p[:, 2]) / 0.135, -1, 3.999)
        tail = smooth(-0.35, 0.10, t)[:, None]
        chain = np.zeros_like(table)
        k = np.clip(np.floor(t), 0, 3).astype(int)
        f = np.clip(t - k, 0, 1)
        rows = np.arange(len(p))
        first = np.array([col(f"tail_{i + 1}") for i in range(4)])
        chain[rows, first[k]] += 1 - np.maximum(0, f - 0.5)
        chain[rows, first[np.minimum(k + 1, 3)]] += np.maximum(0, f - 0.5)
        table = table * (1 - tail) + chain * tail
    return table


def crawl(z):
    """Hauls itself along: one hand planted and pulling, the other reaching."""
    j = z.joints
    palm = lambda s: Vector((-1 if s == "l" else 1, 0, 0))
    clips = {}
    for clip in ("idle", "walk", "attack"):
        frames = []
        for f in range(53):
            t = f / 52
            w = 2 * math.pi * t
            going = clip == "walk"
            sway = math.sin(w) * (1.0 if going else 0.35)
            strike = max(0.0, math.sin(math.pi * min(1, max(0, (t - 0.15) / 0.55)))) if clip == "attack" else 0.0
            lift = (0.5 + 0.5 * math.sin(2 * w + 0.6)) * (1.0 if going else 0.25)
            turns = {}
            roll, yaw = sway * 7, sway * 9
            for n, lean in (("hips", 90), ("spine_1", 86), ("spine_2", 80), ("spine_3", 72), ("spine_4", 62), ("spine_5", 54)):
                k = {"hips": 0.5}.get(n, 1.0)
                turns[n] = pitch(lean - lift * 5 - strike * 14, roll * k, yaw * (1.0 if n > "spine_2" else -0.6))
            for n, lean in (("neck_1", 30), ("neck_2", 14), ("head", 3)):
                turns[n] = pitch(lean - lift * 2 - strike * 10, roll * 0.3 + math.sin(w + 1.3) * 4, yaw * 0.3 + math.sin(w + 0.4) * 5)
            for i in range(4):
                turns[f"tail_{i + 1}"] = pitch(95 - 3 * i, 0, -yaw * 0.5 + math.sin(w - 0.9 * (i + 1)) * (9 if going else 2) * (1 + 0.4 * i))
            # Lay the waist on the floor, with the head over the spot where the zombie stands.
            hips = Vector((sway * 0.012, 0.330, 0.135 + lift * 0.012))
            at = {"hips": hips}
            for n in SPINE[1:]:
                at[n] = at[BONES[n]] + turns[BONES[n]] @ (j[n] - j[BONES[n]])
            for s, x, phase in (("l", 1, 0.0), ("r", -1, 0.5)):
                shoulder = f"shoulder_{s}"
                back, up = cycle(t + phase) if going else (0.35 if s == "l" else 0.15, 0.0)
                turns[shoulder] = turns["spine_5"] @ pitch(0, 0, (0.5 - back) * 16 * x)
                at[shoulder] = at["spine_5"] + turns["spine_5"] @ (j[shoulder] - j["spine_5"])
                start = at[shoulder] + turns[shoulder] @ (j[f"arm_{s}"] - j[shoulder])
                goal = Vector((x * (0.250 - 0.03 * back), start.y - 0.430 + 0.430 * back, 0.035 + 0.13 * up))
                if s == "r" and strike:
                    goal = goal.lerp(Vector((x * 0.06, start.y - 0.56, 0.42)), strike)
                if not going:
                    goal.z += 0.0
                turns[f"arm_{s}"], turns[f"forearm_{s}"], _, end = reach((j[f"arm_{s}"], j[f"forearm_{s}"], j[f"hand_{s}"]), start, goal, (x * 0.75, 0.55, 0.75))
                flat = max(0.0, 1 - up * 1.4 - (strike if s == "r" else 0))
                along = Vector((x * 0.10, -1, -0.10 - 0.8 * (1 - flat)))
                turns[f"hand_{s}"] = aim(j[f"grip_{s}"] - j[f"hand_{s}"], palm(s), along, Vector((0, 0.15 * (1 - flat), -1)))
            frames.append((turns, {"hips": hips - j["hips"]}))
        clips[clip] = frames
    return clips


if "shape" in sys.argv:
    for key, spec in OUTFITS.items():
        preview(z, spec["parts"], f"_{key}")
    say("previews")
else:
    z.finish(OUTFITS, clips=crawl, tweak=tweak)
