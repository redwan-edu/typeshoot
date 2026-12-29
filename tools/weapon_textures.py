"""Turns the baked weapon masks into game textures. Usage: python tools/weapon_textures.py

Red is contact shading everywhere. Green and blue mean:
  gun      worn edges, corners that collect dirt
  sleeves  worn edges, corners that collect dirt
  gloves   material (0 leather, 0.5 dark leather, 1 rubber), surface height
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
RAW, OUT = ROOT / "assets-source" / "weapon", ROOT / "public" / "assets" / "weapon"
STRAP = 0.004  # must match tools/weapon.py
JOINTS = json.loads((RAW / "joints.json").read_text(encoding="utf-8"))
FINGERS = ["index", "middle", "ring", "pinky"]


def step(low, high, v):
    t = np.clip((v - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def to_segment(p, a, b):
    """Distance from each point to a line segment, and how far along it (0 to 1) the nearest point is."""
    a, b = np.array(a), np.array(b)
    along = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(p - (a + along[..., None] * (b - a)), axis=-1), along


def glove(side):
    mask = np.load(RAW / f"glove_{side}.npy").astype(np.float32)
    p = np.load(RAW / f"glove_{side}_rest.npy") - 1
    joints = JOINTS[side]
    outward = 1 if side == "right" else -1  # direction of the back of the hand
    rubber, dark, groove = (np.zeros(p.shape[:2]) for _ in range(3))
    flat = p[..., 1:]  # seen from the back of the hand

    for f in FINGERS:
        a, b, c, d = (joints[f"{f}-finger-{n}"] for n in ("phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip"))
        near = np.linalg.norm(p - np.array(a), axis=-1)
        rubber = np.maximum(rubber, step(0.0132, 0.0126, near) * (outward * (p[..., 0] - a[0]) > 0.001))
        for m, n, r in ((a, b, 0.0052), (b, c, 0.0046)):
            distance, at = to_segment(flat, m[1:], n[1:])
            spans = step(0.3, 0.34, at) * step(0.86, 0.82, at)
            reach = np.linalg.norm(p - (np.array(m) + at[..., None] * (np.array(n) - np.array(m))), axis=-1)
            rubber = np.maximum(rubber, step(r + 0.0003, r - 0.0003, distance) * spans * (outward * (p[..., 0] - m[0]) > 0.001) * (reach < 0.02))
        # Seams along both sides of each finger, with stitches.
        for m, n in ((a, b), (b, c), (c, d)):
            m3, n3 = np.array(m), np.array(n)
            reach, at = to_segment(p, m3, n3)
            middle = m3[0] + at * (n3[0] - m3[0])
            on_side = np.abs(p[..., 0] - middle)
            stitches = 0.55 + 0.45 * np.sign(np.sin(p[..., 2] / 0.0032 * 2 * np.pi))
            groove = np.maximum(groove, step(0.0011, 0.0004, on_side) * (reach < 0.0125) * stitches)
        distance, _ = to_segment(p, c, d)
        dark = np.maximum(dark, step(0.0125, 0.012, distance) * (outward * (p[..., 0] - c[0]) < 0.002))

    # Reinforced palm.
    centre = np.array([(joints["index-finger-phalanx-proximal"][1] + joints["pinky-finger-phalanx-proximal"][1]) / 2, 0.002])
    q = np.abs(flat - centre) - np.array([0.026, 0.024])
    box = np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(axis=-1), 0) - 0.008
    palm = outward * p[..., 0] < outward * joints["middle-finger-metacarpal"][0] - 0.006
    dark = np.maximum(dark, step(0.0004, -0.0004, box) * palm)
    groove = np.maximum(groove, step(0.0009, 0.0003, np.abs(box + 0.0025)) * palm * 0.8)

    # Wrist strap with ribbed ends.
    from_strap = p[..., 2] - joints["wrist"][2] - STRAP
    strap = step(0.0098, 0.0092, np.abs(from_strap))
    rubber = np.maximum(rubber, strap)
    ribs = 0.5 + 0.5 * np.sin(p[..., 1] / 0.0024 * 2 * np.pi)

    edge = np.maximum(*(np.hypot(*np.gradient(v)) for v in (rubber, dark)))
    groove = np.maximum(groove, np.clip(edge * 2.2, 0, 1) * 0.7)
    height = 0.45 + 0.35 * rubber - 0.4 * groove + strap * ribs * 0.12
    kind = np.maximum(rubber, dark * 0.5 * (1 - rubber))
    return np.dstack([mask[..., 0], kind, np.clip(height, 0, 1)])


def solid(name):
    mask = np.load(RAW / f"{name}.npy").astype(np.float32)
    worn = np.clip(mask[..., 1] * 5, 0, 1)
    return np.dstack([mask[..., 0], worn, mask[..., 2]])


def labels():
    """Two worn stickers: the maker's plate and the battery warning."""
    image = Image.new("RGB", (512, 512), (184, 172, 138))
    d = ImageDraw.Draw(image)
    bold = lambda size: ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", size)
    d.rectangle((14, 14, 497, 241), outline=(30, 30, 28), width=6)
    d.rectangle((14, 14, 497, 78), fill=(30, 30, 28))
    d.text((30, 24), "RAIL GRINDER RG-7", font=bold(42), fill=(196, 184, 150))
    d.text((30, 96), "TRACK MAINTENANCE", font=bold(33), fill=(30, 30, 28))
    d.text((30, 140), "UNIT 0419   110 V", font=bold(30), fill=(30, 30, 28))
    d.text((30, 188), "WEAR EYE PROTECTION", font=bold(30), fill=(140, 26, 18))
    d.rectangle((0, 256, 512, 512), fill=(196, 150, 26))
    for x in range(-60, 560, 74):
        d.polygon([(x, 296), (x + 34, 256), (x + 71, 256), (x + 37, 296)], fill=(20, 20, 18))
        d.polygon([(x, 512), (x + 34, 472), (x + 71, 472), (x + 37, 512)], fill=(20, 20, 18))
    d.text((34, 312), "DANGER", font=bold(76), fill=(20, 20, 18))
    d.text((34, 404), "HIGH ENERGY CELL", font=bold(46), fill=(20, 20, 18))
    return image


OUT.mkdir(parents=True, exist_ok=True)
total = 0
pictures = {"gun": solid("gun"), "sleeves": solid("sleeves"), "glove_right": glove("right"), "glove_left": glove("left")}
for name, data in pictures.items():
    path = OUT / f"{name}.webp"
    Image.fromarray((np.clip(data, 0, 1) * 255 + 0.5).astype(np.uint8)).save(path, quality=90, method=5)
    total += path.stat().st_size
(OUT / "LICENSE-hands.txt").write_bytes((ROOT / "assets-source" / "webxr-hands" / "LICENSE.md").read_bytes())
labels().save(OUT / "labels.webp", quality=88, method=5)
print(f"{len(pictures) + 1} textures, {(total + (OUT / 'labels.webp').stat().st_size) / 1e6:.2f} MB")
