"""Makes the two worn textures of the display and the menus. Both repeat without a seam.

Usage: python tools/build_hud.py
Output: public/assets/ui/wear.webp   paint that has chipped and been scratched off, for lettering (a mask)
        public/assets/ui/grime.webp  faint scratches and dirt on dark plates
"""
from pathlib import Path

import numpy as np
from PIL import Image

SIZE = 512
OUT = Path(__file__).resolve().parent.parent / "public/assets/ui"
random = np.random.default_rng(7)


def noise(roughness: float, stretch: float = 1.0) -> np.ndarray:
    """Cloudy noise from 0 to 1 that repeats. A larger `roughness` gives larger, softer clouds."""
    fy, fx = np.meshgrid(np.fft.fftfreq(SIZE), np.fft.fftfreq(SIZE), indexing="ij")
    strength = np.maximum(np.hypot(fx * stretch, fy), 1 / SIZE) ** -roughness
    cloud = np.fft.ifft2(np.fft.fft2(random.standard_normal((SIZE, SIZE))) * strength).real
    order = cloud.ravel().argsort().argsort().reshape(cloud.shape)
    return order / order.max()


def scratches(count: int, longest: int, lean: float) -> np.ndarray:
    """Thin lines that mostly run the same way and fade at both ends."""
    marks = np.zeros((SIZE, SIZE))
    for _ in range(count):
        length = int(random.integers(longest // 6, longest))
        angle = lean + random.normal(0, 0.22)
        x, y = random.integers(0, SIZE, 2)
        along = np.arange(length * 2) / 2
        bend = np.cumsum(random.normal(0, 0.004, along.size))
        px = (x + np.cumsum(np.cos(angle + bend)) / 2).round().astype(int) % SIZE
        py = (y + np.cumsum(np.sin(angle + bend)) / 2).round().astype(int) % SIZE
        fade = np.sin(np.pi * (along / along[-1])) ** 0.5 * random.uniform(0.3, 1)
        np.maximum.at(marks, (py, px), fade)
    return marks


def save(name: str, colour: np.ndarray, alpha: np.ndarray) -> None:
    pixels = np.dstack([np.broadcast_to(colour, (SIZE, SIZE, 3)), np.clip(alpha, 0, 1) * 255]).astype(np.uint8)
    Image.fromarray(pixels, "RGBA").save(OUT / name, quality=70, alpha_quality=80, method=6)
    print(name, (OUT / name).stat().st_size // 1024, "KB")


OUT.mkdir(parents=True, exist_ok=True)

# Paint: whole flakes are missing where two kinds of noise meet, and scratches run through the rest.
flakes = noise(1.5) * 0.62 + noise(0.7) * 0.38
missing = np.clip((flakes - 0.735) * 16, 0, 1)
missing = np.maximum(missing, scratches(130, 170, 0.35) * 0.9)
missing = np.maximum(missing, (noise(0.25) > 0.985) * 0.8)
save("wear.webp", np.array([255, 255, 255]), 1 - missing)

# Plates: pale scratches, and rust-brown dirt in soft patches.
pale = scratches(210, 240, -0.25) * 0.17
dirt = np.clip((noise(1.7, 0.6) - 0.55) * 2.2, 0, 1) * (0.45 + 0.55 * noise(0.6)) * 0.2
share = (pale / np.maximum(pale + dirt, 1e-6))[..., None]
save("grime.webp", share * np.array([228, 218, 196]) + (1 - share) * np.array([122, 66, 28]), np.maximum(pale, dirt))
