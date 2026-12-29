"""Paints the Walker's textures from the baked maps. Usage: python tools/zombies/walker_paint.py   (after walker_build.py)

Writes three pictures that every outfit shares:
  walker_colour   colour. Cloth is painted light so each outfit can tint it.
  walker_normal   red, green: surface direction. Blue: how solid the cloth is (0.5 is the edge of a rip).
  walker_surface  red: contact shading. Green: roughness. Blue: how much light passes through (skin only).
"""
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
from walker_tears import distance  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RAW, OUT = ROOT / "assets-source" / "zombies" / "build", ROOT / "public" / "assets" / "zombies"
SIZE = 2048
STARTED = time.time()

# Same order as `names` in walker_build.py.
PARTS = ["head", "eyes", "neck", "hands", "leg_l", "ribs", "knee_r", "arm_patch", "forearm_r",
         "jacket", "lapel_l", "lapel_r", "collar", "flap_l", "flap_r", "welt", "button_1", "button_2",
         "shirt_whole", "shirt_collar", *[f"shirt_button_{i}" for i in range(5)],
         "tie_blade", "tie_knot", "tie_band_l", "tie_band_r", "trousers", "belt", "buckle",
         "shoe_l", "sole_l", "shoe_r", "sole_r", "hair_a", "hair_b"]

load = lambda name: np.load(RAW / f"{name}.npy")
part = np.rint(load("part")[..., 0] * 64).astype(int)
covered = part > 0
P = load("position")[covered][:, :3] - 1  # only the painted pixels, as a list
part = part[covered]
at = lambda name, channels=3: load(name)[covered][:, :channels]


def is_(*names):
    out = np.zeros(len(part), bool)
    for n in names:
        out |= part == PARTS.index(n) + 1
    return out


def like(prefix):
    return is_(*[n for n in PARTS if n.startswith(prefix)])


rng = np.random.default_rng(11)
VOLUME = rng.random((64, 64, 64), np.float32)


def noise(scale, seed=0, stretch=(1, 1, 1)):
    """Smooth random values, 0 to 1, with blobs about `scale` metres wide."""
    q = P / scale * np.array(stretch, np.float32) + np.array([seed * 7.3, seed * 3.1, seed * 5.7], np.float32) + 100
    i = np.floor(q)
    f = q - i
    f = f * f * (3 - 2 * f)
    return ndimage.map_coordinates(VOLUME, (i + f).T, order=1, mode="grid-wrap", prefilter=False)


def cloud(scale, seed=0, layers=4, stretch=(1, 1, 1)):
    total, weight = 0, 0
    for k in range(layers):
        w = 0.55 ** k
        total = total + noise(scale / 2 ** k, seed + k * 1.7, stretch) * w
        weight += w
    return total / weight


def step(low, high, v):
    t = np.clip((v - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (np.asarray(b, np.float32) - a) * np.asarray(t, np.float32)[:, None]


def to_segment(a, b):
    a, b = np.array(a, np.float32), np.array(b, np.float32)
    t = np.clip(((P - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * (b - a)), axis=1), t


def say(*w):
    print(*w, round(time.time() - STARTED, 1), flush=True)


x, y, z = P.T
colour = np.full((len(P), 3), 0.5, np.float32)
rough = np.full(len(P), 0.85, np.float32)
height = np.zeros(len(P), np.float32)  # small surface detail, in metres
solid = np.ones(len(P), np.float32)
thin = np.zeros(len(P), np.float32)

skin = is_("head", "neck", "hands", "leg_l", "ribs", "knee_r", "arm_patch", "forearm_r")
jacket = is_("jacket", "lapel_l", "lapel_r", "collar", "flap_l", "flap_r", "welt")
shirt = is_("shirt_whole", "shirt_collar")
trousers = is_("trousers")
tie = like("tie_")
leather = like("shoe") | is_("belt")
sole = like("sole")
hair = like("hair")
button = like("button")
big, mid, small = cloud(0.16, 1), cloud(0.05, 2), cloud(0.012, 3, 3)

# Where blood ran and splashed: down from the mouth, and out of the wounds.
run = noise(0.011, 5, (1, 1, 0.09)) * 0.6 + noise(0.028, 6, (1, 1, 0.12)) * 0.4
down = np.clip((1.56 - z) / 0.62, 0, 1)
bib = step(0.12, 0.0, np.abs(x + 0.012) - 0.02 - 0.035 * (1 - down)) * step(0.02, -0.04, y) * step(1.57, 1.50, z)
bib *= step(0.18 + 0.62 * down, 0.42 + 0.66 * down, run * 0.75 + mid * 0.45)
wound = np.zeros(len(P), np.float32)
for layer, mask in (("jacket", jacket), ("shirt", shirt), ("trousers", trousers)):
    d = np.minimum(distance(layer, P, True), distance(layer, P, False) + 0.012)
    wound = np.maximum(wound, mask * step(0.050, 0.004, d - 0.05 * (mid - 0.5)))
d_any = np.minimum.reduce([distance("jacket", P, True), distance("trousers", P, True), distance("shirt", P, False)])
splash = step(0.70, 0.76, cloud(0.07, 9)) * step(0.42, 0.62, big) + step(0.80, 0.84, cloud(0.02, 12, 2)) * step(0.5, 0.65, mid)
fingers = is_("hands") * step(0.88, 0.80, z + 0.05 * (mid - 0.5))
torn = mid * 0.55 + small * 0.30 + noise(0.006, 14) * 0.15
splash = step(0.66, 0.74, cloud(0.07, 9) * 0.75 + small * 0.25) * step(0.46, 0.62, big) + step(0.74, 0.80, cloud(0.018, 12, 2)) * step(0.5, 0.65, mid)
blood = np.clip(bib * (0.75 + 0.5 * small) + wound * step(0.40, 0.58, torn) * 0.9 + splash * 0.5 + fingers * step(0.38, 0.54, torn) * 0.9, 0, 1)
say("noise")

# ---- Skin -------------------------------------------------------------------
source, source_rough = at("colour"), at("rough")[:, 1]
c = source[skin]
lum = c @ np.array([0.3, 0.55, 0.15], np.float32)
# The three original pictures differ in tone, so bring them together: grey-green, drained of colour.
for n, gain in (("head", 1.0), ("hands", 0.92)):
    m = is_(n)[skin]
    c[m] *= gain
c = mix(c, (lum[:, None] * np.array([1.0, 0.98, 0.84])).astype(np.float32), np.full(len(c), 0.30))
sub = lambda v: v[skin]
bruise = step(0.52, 0.72, sub(cloud(0.09, 21)))
c = mix(c, c * np.array([0.72, 0.60, 0.78]), bruise * 0.55)  # purple patches
c = mix(c, c * np.array([0.70, 0.82, 0.55]), step(0.55, 0.75, sub(cloud(0.11, 25))) * 0.5)  # green rot
veins = np.abs(sub(cloud(0.035, 31, 3)) - 0.5)
c = mix(c, c * np.array([0.55, 0.60, 0.66]), step(0.016, 0.003, veins) * 0.55 * step(0.45, 0.6, sub(big)))
c *= (0.66 + 0.36 * sub(small))[:, None]
# Flesh showing where the body is torn open.
raw = step(0.012, -0.012, sub(d_any) + 0.025 * (sub(mid) - 0.5)) * sub(is_("ribs", "knee_r", "arm_patch", "leg_l"))
c = mix(c, np.array([0.13, 0.016, 0.010]) * (0.5 + sub(small))[:, None], raw * 0.6 * step(0.40, 0.6, sub(mid)))
colour[skin] = c
rough[skin] = np.clip(0.28 + 0.42 * source_rough[skin] + 0.18 * (sub(small) - 0.5), 0.22, 0.85)
thin[skin] = 0.55
ears = is_("head") & (np.abs(x) > 0.078)
thin[ears] = 1.0
thin[is_("hands")] = 0.8
# Dark, wet inside of the mouth.
mouth = is_("head") & (np.linalg.norm(P - np.array([0, -0.055, 1.572]), axis=1) < 0.042)
colour[mouth] = mix(colour[mouth], colour[mouth] * np.array([0.40, 0.22, 0.18]), step(-0.098, -0.060, y[mouth]))
rough[mouth] = 0.25

# ---- Eyes: clouded over, with a faint pupil -----------------------------------
eyes = is_("eyes")
for s in (1, -1):
    m = eyes & (np.sign(x) == s)
    q = P[m]
    centre = (q.min(0) + q.max(0)) / 2
    look = np.array([0.10 * s - 0.06, -1.0, -0.03])
    look /= np.linalg.norm(look)
    away = np.arccos(np.clip(((q - centre) / np.linalg.norm(q - centre, axis=1)[:, None]) @ look, -1, 1))
    ball = np.tile(np.array([0.50, 0.46, 0.36], np.float32), (m.sum(), 1)) * (0.75 + 0.5 * mid[m])[:, None]
    red = np.abs(cloud(0.010, 40 + s, 3)[m] - 0.5)
    ball = mix(ball, (0.30, 0.035, 0.02), step(0.05, 0.008, red) * 0.8 * step(0.35, 0.8, away))
    ball = mix(ball, (0.16, 0.03, 0.02), step(0.75, 1.35, away) * 0.85)
    fibres = 0.8 + 0.4 * noise(0.0012, 44)[m]
    iris = np.array([0.40, 0.45, 0.42], np.float32) * fibres[:, None]
    ball = mix(ball, iris, step(0.50, 0.44, away))
    ball = mix(ball, (0.06, 0.07, 0.07), step(0.10, 0.03, np.abs(away - 0.47)) * 0.75)
    ball = mix(ball, (0.025, 0.028, 0.03), step(0.21, 0.15, away) * (0.92 if s > 0 else 0.45))
    colour[m] = ball
rough[eyes] = 0.12
thin[eyes] = 0.25
say("skin")

# ---- Cloth ------------------------------------------------------------------
thread = noise(0.0016, 50, (1, 1, 0.25)) * 0.5 + noise(0.0016, 51, (0.25, 1, 1)) * 0.5
fray = noise(0.0030, 53, (1, 1, 0.18)) * 0.5 + mid * 0.5


def rips(layer, mask):
    """How solid the cloth is: 0.5 at the edge of each rip, less inside it. Optional rips only reach 0.72 at their edge."""
    rag = (fray[mask] - 0.5) * 0.034 + (mid[mask] - 0.5) * 0.030
    q = P[mask]
    always = 0.5 + (distance(layer, q, True) + rag) / 0.030
    maybe = np.maximum(0.72 + (distance(layer, q, False) + rag) / 0.030 * 0.6, 0.57)
    return np.clip(np.minimum(always, maybe), 0, 1)


for layer, mask in (("jacket", is_("jacket")), ("shirt", is_("shirt_whole")), ("trousers", trousers)):
    solid[mask] = rips(layer, mask)

bends = np.zeros(len(P), np.float32)
for p, r in (((-0.322, 0.03, 1.19), 0.15), ((0.324, 0.06, 1.20), 0.15), ((-0.12, -0.03, 0.49), 0.17), ((0.12, -0.03, 0.49), 0.17), ((0, -0.05, 0.88), 0.16), ((-0.13, 0, 0.09), 0.12), ((0.13, 0, 0.09), 0.12), ((-0.20, 0.05, 1.34), 0.10), ((0.20, 0.05, 1.34), 0.10)):
    bends = np.maximum(bends, step(r, r * 0.25, np.linalg.norm(P - np.array(p, np.float32), axis=1)))
ridge = lambda v: 1 - np.minimum(np.abs(v - 0.5) * 4.5, 1) ** 0.8  # sharp folds with soft valleys
warp = (cloud(0.14, 57, 2) - 0.5) * 0.10
steady_P = P
P = P + np.stack([warp, warp, -warp], 1)
across = ridge(noise(0.050, 60, (0.30, 0.30, 1.0)))  # folds around a bent limb
hanging = ridge(noise(0.060, 64, (1.0, 1.0, 0.16)))  # folds that run down
crumple = ridge(cloud(0.045, 67, 3))
P = steady_P
cloth = jacket | shirt | trousers
folds = across * bends * 0.0062 + hanging * (1 - bends) * 0.0036 + crumple * 0.0022
folds = np.where(is_("lapel_l", "lapel_r", "collar", "flap_l", "flap_r", "welt", "shirt_collar"), crumple * 0.0010, folds)
height[cloth] = folds[cloth]
height[jacket | trousers] += (thread[jacket | trousers] - 0.5) * 0.00055
height[shirt] += (thread[shirt] - 0.5) * 0.0003

suit = jacket | trousers
speck = 0.80 + 0.40 * thread + 0.25 * (small - 0.5)
colour[suit] = (0.17 * speck[suit])[:, None] * np.array([1.0, 1.0, 1.0])
stripe = np.abs(((x + 0.004) / 0.019) % 1 - 0.5)
worn = step(0.60, 0.80, cloud(0.10, 71)) * 0.35
colour[suit] = mix(colour[suit], (0.24, 0.23, 0.21), worn[suit])
colour[suit] *= (0.72 + 0.45 * np.clip(folds[suit] / 0.006, 0, 1))[:, None]  # rubbed on the ridges, dirty in the valleys
rough[suit] = 0.88
colour[shirt] = np.array([0.40, 0.39, 0.355], np.float32) * (0.90 + 0.2 * thread[shirt])[:, None]
sweat = np.clip(step(0.16, 0.05, np.linalg.norm(P - np.array([0, 0, 1.44], np.float32), axis=1)) + step(0.14, 0.05, np.linalg.norm(np.abs(P) - np.array([0.17, 0.05, 1.30], np.float32), axis=1)), 0, 1)
colour[shirt] = mix(colour[shirt], colour[shirt] * np.array([0.74, 0.62, 0.36]), (sweat * step(0.3, 0.6, mid))[shirt])
colour[shirt] = mix(colour[shirt], colour[shirt] * np.array([0.66, 0.60, 0.48]), step(0.40, 0.75, big)[shirt])
colour[shirt] *= (0.80 + 0.3 * np.clip(folds[shirt] / 0.006, 0, 1))[:, None]
rough[shirt] = 0.88

# Tie: narrow slanted stripes on silk.
slant = ((x * 0.8 + z) / 0.026) % 1
band = step(0.42, 0.46, slant) * step(0.62, 0.58, slant)
colour[tie] = mix(np.full((tie.sum(), 3), 0.26, np.float32) * (0.85 + 0.3 * thread[tie])[:, None], (0.42, 0.38, 0.30), band[tie] * 0.8)
rough[tie] = 0.52

# Leather, soles, buttons, buckle.
colour[leather] = np.array([0.050, 0.031, 0.022], np.float32) * (0.6 + 0.8 * mid[leather])[:, None]
scuff = step(0.60, 0.78, cloud(0.022, 81, 3)) * step(0.05, 0.02, z - 0.02)
colour[leather] = mix(colour[leather], (0.16, 0.13, 0.10), scuff[leather] * 0.7)
rough[leather] = np.clip(0.42 + 0.4 * (mid[leather] - 0.3) + 0.3 * scuff[leather], 0.3, 0.9)
height[leather] = (np.abs(cloud(0.018, 83, 3) - 0.5) * -0.0016)[leather]
# Laces and seams on the shoes.
shoe = like("shoe_")
colour[sole], rough[sole] = np.array([0.028, 0.024, 0.020], np.float32) * (0.7 + 0.6 * mid[sole])[:, None], 0.85
colour[button | like("shirt_button")] = (0.035, 0.028, 0.024)
colour[like("shirt_button")] = (0.40, 0.38, 0.34)
rough[button | like("shirt_button")] = 0.35
colour[is_("buckle")], rough[is_("buckle")] = (0.30, 0.27, 0.20), 0.38

# ---- Hair: greasy, thin, coming out in patches ----------------------------------
colour[hair] = np.clip(source[hair] * 1.5 + 0.02, 0, 1) * (0.7 + 0.6 * noise(0.004, 91, (1, 1, 0.3))[hair])[:, None]
rough[hair] = 0.48
patchy = step(0.30, 0.52, cloud(0.045, 95, 3)[hair])
solid[hair] = np.clip(at("alpha", 1)[hair, 0] * 1.75 * (0.42 + 0.72 * patchy), 0, 1)
say("cloth")

# ---- Dirt and blood on top of everything -----------------------------------------
low = step(0.55, 0.0, z)
dust = np.clip(step(0.40, 0.72, big) * 0.30 + low * step(0.25, 0.6, mid) * 0.75, 0, 1) * ~eyes
colour = mix(colour, np.array([0.105, 0.088, 0.064]) * (0.7 + 0.6 * small)[:, None], dust * np.where(skin, 0.35, 0.62) * ~hair)
grime = step(0.012, 0.0, np.where(cloth, np.abs(solid - 0.5) * 0.030, 1))  # dirty torn edges
colour = mix(colour, colour * 0.45, grime * 0.8)
threads = cloth & (solid > 0.47) & (solid < 0.66)
colour[threads] = mix(colour[threads], colour[threads] * 1.7 + 0.02, (step(0.45, 0.7, thread) * 0.7)[threads])
fresh = step(0.66, 0.95, blood * (0.55 + 0.8 * mid))
ink = mix(np.tile(np.array([0.032, 0.0085, 0.0065], np.float32), (len(P), 1)), (0.078, 0.0055, 0.0045), fresh)
stain = np.where(skin | eyes | tie, 0.82, 0.94) * step(0.12, 0.55, blood) * ~hair * ~mouth * np.where(eyes, 0, 1)
stain = stain * np.where(is_("head"), 0.55 * step(1.60, 1.55, z), 1)
colour = mix(colour, ink, stain)
rough = rough + (np.where(fresh > 0.4, 0.26, 0.62) - rough) * stain
thin *= 1 - 0.6 * stain
say("dirt and blood")

# ---- Back into pictures ------------------------------------------------------------


def picture(values, fill=0.0):
    values = np.asarray(values, np.float32)
    out = np.full((SIZE, SIZE) + values.shape[1:], fill, np.float32)
    out[covered] = values
    return out


# Small details become surface direction: compare each pixel's height with its neighbours'.
h, pos = picture(height), picture(P)
valid = covered


def slope(axis):
    near, far = np.roll(h, 1, axis), np.roll(h, -1, axis)
    ok = np.roll(valid, 1, axis) & np.roll(valid, -1, axis) & valid
    gap = np.linalg.norm(np.roll(pos, -1, axis) - np.roll(pos, 1, axis), axis=-1)
    ok &= (gap > 1e-5) & (gap < 0.02)
    return np.where(ok, (far - near) / np.maximum(gap, 1e-5), 0)


right, up = slope(1), -slope(0)
normal = load("normal_skin")[..., :3] * 2 - 1
number = picture(part).astype(int)
for n, low_name in (("jacket", "jacket"), ("shirt_whole", "shirt_whole"), ("trousers", "trousers")):
    folds = load(f"normal_{low_name}")[..., :3]
    m = (number == PARTS.index(n) + 1) & (folds[..., 2] > 0.3)
    normal[m] = folds[m] * 2 - 1
normal[~covered] = (0, 0, 1)
normal[..., 0] -= np.clip(right, -1.2, 1.2) * normal[..., 2]
normal[..., 1] -= np.clip(up, -1.2, 1.2) * normal[..., 2]
normal /= np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-5)
shade = np.maximum.reduce([load(f"ao_{n}")[..., 0] for n in ("common", "over", "rare")])
shade = ndimage.gaussian_filter(np.where(covered, shade, 0), 1.2) / np.maximum(ndimage.gaussian_filter(covered.astype(np.float32), 1.2), 1e-3)
say("directions")


def spread(image):
    """Fills the gaps between pieces with the nearest colour, so edges never show a seam."""
    return image[tuple(NEAREST)]


NEAREST = ndimage.distance_transform_edt(~covered, return_distances=False, return_indices=True)
srgb = lambda v: np.where(v <= 0.0031308, v * 12.92, 1.055 * np.maximum(v, 0.0031308) ** (1 / 2.4) - 0.055)
to_bytes = lambda v: np.clip(v * 255 + 0.5, 0, 255).astype(np.uint8)
OUT.mkdir(parents=True, exist_ok=True)
total = 0
for name, data, quality in (
    ("colour", srgb(spread(picture(np.clip(colour, 0, 1)))), 88),
    ("normal", spread(np.dstack([normal[..., 0] * 0.5 + 0.5, normal[..., 1] * 0.5 + 0.5, picture(solid, 1)])), 90),
    ("surface", spread(np.dstack([np.clip(shade, 0, 1), picture(np.clip(rough, 0, 1)), picture(thin)])), 86),
):
    file = OUT / f"walker_{name}.webp"
    Image.fromarray(to_bytes(data)).save(file, quality=quality, method=4)
    total += file.stat().st_size
say(f"3 textures, {total / 1e6:.2f} MB")
