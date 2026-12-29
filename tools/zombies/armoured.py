"""The Armoured: riot police in a vest, pads and a helmet with a smashed visor. The helmet is a separate piece.

Usage: blender -b --factory-startup -P tools/zombies/armoured.py [-- shape | nobake]
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cast_kit import *  # noqa: E402,F403

bpy.ops.wm.read_factory_settings(use_empty=True)
got, pictures = walker_parts({10: 0.15, 2: 0.5, 9: 0.3})
body, head, hands, eyes = got["body"], got["head"], got["hands"], got["eyes"]
j = walker_joints()
z = Zombie("armoured", j)
z.height = 1.8
z.whole = merge("whole", [copy(o, f"w_{n}") for n, o in got.items() if n != "eyes"])

# Borrowed riot gear. Only the vest, helmet and balaclava of that model are used.
before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=str(SOURCE / "tactical_gear.glb"))
bpy.context.view_layer.update()
gear, gear_pictures = {}, {}
for o in [o for o in bpy.data.objects if o not in before]:
    kind = o.data.materials[0].name if o.type == "MESH" and o.data.materials else ""
    if kind in ("Vest", "Helmet", "Baclava"):
        p = np.array([tuple(o.matrix_world @ v.co) for v in o.data.vertices])
        q = copy(o, kind.lower())
        q.parent = None
        q.matrix_world = Matrix()
        set_coords(q.data, p)
        gear[kind], gear_pictures[kind] = q, pictures_of(o)
for o in [o for o in bpy.data.objects if o not in before and o not in gear.values()]:
    bpy.data.objects.remove(o)


def fit(obj, low, high, size, shift):
    """Sizes a piece about its middle, then moves it."""
    p = coords(obj.data)
    middle = (p.min(0) + p.max(0)) / 2
    set_coords(obj.data, middle + (p - middle) * np.array(size) + np.array(shift))


fit(gear["Helmet"], 0, 0, (0.98, 1.00, 0.98), (0, -0.012, 0.985))
fit(gear["Baclava"], 0, 0, (1.02, 1.02, 1.0), (0, -0.004, 0.978))
fit(gear["Vest"], 0, 0, (1.03, 1.00, 1.0), (0, 0.030, 0.965))
skin = collider(z.whole, 0.0070)


def forward(p):
    """Brings the top of the vest out over the collarbones."""
    out = p.copy()
    out[:, 1] -= 0.046 * smooth(1.270, 1.400, p[:, 2]) * smooth(0.090, 0.020, p[:, 1])
    return out


move(gear["Vest"], forward)
shirt = top_cut(z.whole, "shirt", j, 0.930, (0.062, 0.074, 0.078, 1.370), 1.93, grow=0.010, voxel=0.0112, sleeve_radius=0.056)
hang(shirt, [skin], lambda p: np.where((p[:, 2] > 1.430) | (p[:, 2] < 0.96), 1.0, 0.0), 22, grow=0.02, mass=0.035, bend=1.2, stiff=22, space=0.004)
flat = ellipse_tube(0.86, 1.00, (0.120, 0.085), (0.140, 0.100), 0.035)
trousers = trouser_cut(z.whole, "trousers", j, 0.995, 0.110, grow=0.014, loose=(0.090, 0.084, 0.080), voxel=0.0120, extras=[flat])
bpy.data.objects.remove(flat)
hang(trousers, [skin], lambda p: np.where((p[:, 2] > 0.965) | (p[:, 2] < 0.13), 1.0, 0.0), 24, grow=0.02, mass=0.045, bend=1.8, stiff=24)
boots = {s: shoe(f"boot_{s}", z.whole, j, s, grow=0.010, high=0.215, sole=0.024) for s in "lr"}
inside = lambda p: (np.abs(p[:, 0]) < 0.175) & (p[:, 2] > 1.010) & (p[:, 2] < 1.480)
tuck(shirt, skin, inside, 0.003)
say("clothes")

# Pads: stiff plates over shoulders, forearms, knees and shins.
layer = covering(z.whole, "layer", 0.013, 0.010, 8, extras=[shirt, trousers])
pads = []
for s, x in (("l", 1), ("r", -1)):
    a, e, w = j[f"arm_{s}"], j[f"forearm_{s}"], j[f"hand_{s}"]
    k, f = j[f"shin_{s}"], j[f"foot_{s}"]
    out = Vector((x, 0, 0.35)).normalized()
    along = (e - a).normalized()
    pads.append(plate(f"shoulder_{s}", layer, lambda c, a=a, along=along, out=out: -0.075 < (c - a).dot(along) < 0.125 and (c - a - along * (c - a).dot(along)).normalized().dot(out) > 0.05 and (c - a).length < 0.18, 0.010))
    down = (w - e).normalized()
    pads.append(plate(f"forearm_{s}", layer, lambda c, e=e, w=w, down=down, x=x: -0.055 < (c - e).dot(down) < 0.165 and (c - e - down * (c - e).dot(down)).length < 0.10 and (c - e - down * (c - e).dot(down)).normalized().dot(Vector((x * 0.6, 0.7, 0.4)).normalized()) > 0.1, 0.008))
    for low, high, n in ((-0.075, 0.075, "knee"), (-0.330, -0.092, "shin")):
        pads.append(plate(f"{n}_{s}", layer, lambda c, k=k, f=f, low=low, high=high: low < c.z - k.z < high and (c.x > 0) == (k.x > 0) and c.y < np.interp(c.z, [f.z, k.z], [f.y, k.y]) - 0.018 and abs(c.x) < 0.30, 0.012 if n == "knee" else 0.008))
bpy.data.objects.remove(layer)
for o in pads:  # raised ridges, so the plates catch the light
    reduce_to(o, 620)
pad_names = [o.name for o in pads]
belt = covering(z.whole, "belt", 0.024, 0.011, 8)
cut(belt, (0, 0, 0.985), (0, 0, 1))
cut(belt, (0, 0, 0.935), (0, 0, -1))
cut(belt, (0.24, 0, 0), (1, 0, 0))
cut(belt, (-0.24, 0, 0), (-1, 0, 0))
biggest_piece(belt)
reduce_to(belt, 700)
bags = [box(f"bag{i}", size, 0.006, Matrix.Translation(ray + Vector(away) * 0.016)) for i, (size, ray, away) in enumerate((
    ((0.034, 0.075, 0.110), Vector((0.165, 0.030, 0.930)), (1, 0, 0)), ((0.030, 0.060, 0.085), Vector((-0.165, 0.020, 0.935)), (-1, 0, 0)), ((0.080, 0.034, 0.075), Vector((0.070, 0.135, 0.955)), (0, 1, 0))))]
belt = merge("belt", [belt, *bags])

# The visor: a curved shield, most of it smashed out.
n, m = 34, 22
verts = []
for r in range(m):
    for q in range(n):
        a = math.radians(-82 + 164 * q / (n - 1))
        t = r / (m - 1)
        wide = 0.108 - 0.010 * t
        verts.append((math.sin(a) * wide, -0.018 - math.cos(a) * (0.122 + 0.016 * math.sin(t * math.pi * 0.8)), 1.683 - 0.168 * t))
visor = make("visor", verts, [(r * n + q, r * n + q + 1, (r + 1) * n + q + 1, (r + 1) * n + q) for r in range(m - 1) for q in range(n - 1)])
# The hole itself is cut out, so light reaches the face; the painter breaks its edge into shards.
edit(visor, lambda bm: bmesh.ops.delete(bm, geom=[f for f in bm.faces if math.hypot((math.atan2((c := f.calc_center_median()).x, -(c.y + 0.018)) * 0.125 - 0.012) / 1.35, (c.z - 1.606) / 0.95) < 0.050], context="FACES"))
rim = [Vector(verts[q]) + Vector((0, -0.002, 0)) for q in range(n)]
frame = strap("frame", rim, 0.020, 0.008, [Vector((p.x, p.y + 0.018, 0)) for p in rim])
hinges = [tube(f"hinge{x}", [Vector((x * 0.100, -0.020, 1.683)), Vector((x * 0.124, -0.022, 1.683))], [0.021, 0.019], 14) for x in (1, -1)]
frame = merge("frame", [frame, *hinges])
say("armour")

z.add("body", body, "skin", "skin", density=0.55, pictures=pictures["body"])
z.add("head", head, "skin", "skin", density=2.0, pictures=pictures["head"])
z.add("hands", hands, "skin", "skin", density=1.3, pictures=pictures["hands"])
z.add("eyes", eyes, "eyes", "eyes", density=2.0, uv="smart")
z.low("shirt", shirt, 4200, "cloth", density=0.85, seams=body_seams(j, 0.06), group="over", rips=[("ball", ((-0.360, 0.05, 1.200), (0.050, 0.045, 0.050))), ("ball", ((0.250, 0.0, 1.330), (0.035, 0.04, 0.035)))])
z.low("trousers", trousers, 4600, "cloth", density=0.85, seams=leg_seams(0.03), group="over", rips=[("ball", ((-0.120, -0.06, 0.730), (0.050, 0.06, 0.075))), ("ball", ((0.150, 0.10, 0.330), (0.055, 0.06, 0.070)))])
reduce_to(gear["Vest"], 8800)
reduce_to(gear["Helmet"], 5200)
z.add("vest", gear["Vest"], "gear", "near", density=0.95, pictures=gear_pictures["Vest"], group="vest")
z.add("hood", gear["Baclava"], "gear", "bone:head", density=0.9, pictures=gear_pictures["Baclava"], group="hood", rips=[("ball", ((0.0, -0.10, 1.690), (0.088, 0.10, 0.052))), ("ball", ((0.045, -0.10, 1.560), (0.050, 0.08, 0.036)))])
z.add("helmet", gear["Helmet"], "gear", "bone:head", density=1.1, pictures=gear_pictures["Helmet"], group="helmet", piece="helmet")
z.add("visor", visor, "glass", "bone:head", density=1.2, uv="smart", group="helmet", piece="helmet")
z.add("frame", frame, "plastic", "bone:head", density=0.9, uv="smart", group="helmet", piece="helmet")
for o in pads:
    s = o.name[-1]
    bone = {"shoulder": f"arm_{s}", "forearm": f"forearm_{s}", "knee": "near", "shin": f"shin_{s}"}[o.name[:-2]]
    z.add(o.name, o, "plastic", "near" if bone == "near" else f"bone:{bone}", density=0.75, uv="smart", group="vest")
z.add("belt", belt, "plastic", "near", density=0.8, uv="smart", group="vest")
for s in "lr":
    z.add(f"boot_{s}", boots[s], "leather", density=0.75, uv="smart", group="over")

SKIN = ["body", "head", "hands", "eyes", "shirt", "trousers", "vest", "belt", "boot_l", "boot_r", "helmet", "visor", "frame"]
PADS = lambda *names: [f"{n}_{s}" for n in names for s in "lr"]
NAVY, BLACK, GREY = (0.085, 0.105, 0.165), (0.060, 0.062, 0.068), (0.150, 0.160, 0.150)
OUTFITS = {
    "a": {"parts": SKIN + PADS("shoulder", "forearm", "knee", "shin"), "tint": {"cloth": NAVY, "gear": (0.90, 0.95, 1.10), "skin": (1.0, 1.0, 1.0)}},
    "b": {"parts": SKIN + ["hood"] + PADS("knee", "shoulder"), "tint": {"cloth": BLACK, "gear": (0.62, 0.62, 0.64), "skin": (0.92, 0.98, 0.92)}},
    "c": {"parts": SKIN + PADS("knee", "shin") + ["shoulder_r", "forearm_l"], "tint": {"cloth": GREY, "gear": (1.25, 1.30, 1.10), "skin": (1.04, 0.95, 0.92)}},
}
POSTURE = {"all": {"spine_1": (3, 0, 0), "arm_l": (0, 9, 0), "arm_r": (0, -9, 0), "head": (-4, 0, 0)}}
if "shape" in sys.argv:
    for key, spec in OUTFITS.items():
        preview(z, spec["parts"], f"_{key}", head=0.42)
    preview(z, [n for n in OUTFITS["b"]["parts"] if n not in ("helmet", "visor", "frame")], "_off", head=0.42)
    say("previews")
else:
    z.finish(OUTFITS, posture=POSTURE)
