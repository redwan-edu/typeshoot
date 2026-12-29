"""Turns Blender's raw light maps into small game textures. Usage: python tools/lightmaps.py

Each map is stored as a greyscale image holding the square root of the light, scaled so the
brightest useful value is white. The scales go into lightmaps.json.
"""
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RAW, OUT = ROOT / "assets-source" / "station", ROOT / "public" / "assets" / "station"
rng = np.random.default_rng(3)

scales = {}
total = 0
for atlas in ("hall", "things"):
    scales[atlas] = []
    for group in ("steady", "flicker", "train", "red"):
        light = np.load(RAW / f"{atlas}_{group}.npy").astype(np.float32)
        scale = float(np.percentile(light, 99.9))
        root = np.sqrt(np.clip(light / scale, 0, 1))
        # Smooths leftover grain but keeps shadow edges.
        root = cv2.bilateralFilter(root, 5, 0.05, 1.6)
        grey = np.clip(root * 255 + rng.random(root.shape), 0, 255).astype(np.uint8)
        path = OUT / f"{atlas}_{group}.webp"
        Image.fromarray(grey).convert("RGB").save(path, quality=90, method=5)
        total += path.stat().st_size
        scales[atlas].append(round(scale, 4))
(OUT / "lightmaps.json").write_text(json.dumps(scales, indent=2), encoding="utf-8")
print(scales, f"{total / 1e6:.2f} MB")
