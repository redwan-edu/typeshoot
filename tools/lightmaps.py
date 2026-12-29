"""Turns Blender's raw light maps into small game textures. Usage: python tools/lightmaps.py [express]

Each map is stored as a greyscale image holding the square root of the light, scaled so the
brightest useful value is white. The scales go into lightmaps.json.
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "assets-source" / "station"
STATION = {"hall": ("steady", "flicker", "train", "red"), "things": ("steady", "flicker", "train", "red")}
EXPRESS = {"light": ("inside", "outside")}
maps, folder, prefix = (EXPRESS, "express", "express_") if "express" in sys.argv else (STATION, "station", "")
OUT = ROOT / "public" / "assets" / folder
rng = np.random.default_rng(3)

scales = {}
total = 0
for atlas, groups in maps.items():
    scales[atlas] = []
    for group in groups:
        light = np.load(RAW / f"{prefix}{atlas}_{group}.npy").astype(np.float32)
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
