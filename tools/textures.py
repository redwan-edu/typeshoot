"""Draws the station's signs, posters and grime textures. Usage: python tools/textures.py"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).resolve().parent.parent / "public" / "assets" / "textures"
rng = np.random.default_rng(11)


def cloud(size: int, slope: float, low: float = 0.0, stretch: tuple[float, float] = (1, 1)) -> np.ndarray:
    """Seamless noise from 0 to 1 with an even spread of values."""
    fy = np.fft.fftfreq(size)[:, None] * size * stretch[1]
    fx = np.fft.fftfreq(size)[None, :] * size * stretch[0]
    f = np.hypot(fx, fy)
    f[0, 0] = 1
    spectrum = np.exp(2j * np.pi * rng.random((size, size))) / f**slope
    spectrum[f < low] = 0
    spectrum[0, 0] = 0
    n = np.fft.ifft2(spectrum).real
    return n.ravel().argsort().argsort().reshape(size, size) / (size * size - 1)


def save_noise() -> None:
    """Red: broad patches. Green: fine speckle. Blue: vertical streaks."""
    size = 1024
    layers = [cloud(size, 1.9, 2), cloud(size, 1.15, 6), cloud(size, 1.5, 3, (0.35, 4))]
    Image.fromarray((np.dstack(layers) * 255).astype(np.uint8)).save(OUT / "noise.png", optimize=True)


W, H = 2048, 2048
FONTS = "C:/Windows/Fonts/"


def font(size: int, name: str = "arialbd.ttf") -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONTS + name, size)


def centred(d: ImageDraw.ImageDraw, box, text: str, size: int, fill, name="arialbd.ttf", spacing=8) -> None:
    x0, y0, x1, y1 = box
    f = font(size, name)
    left, top, right, bottom = d.multiline_textbbox((0, 0), text, font=f, align="center", spacing=spacing)
    d.multiline_text(((x0 + x1 - right - left) / 2, (y0 + y1 - bottom - top) / 2), text, font=f, fill=fill, align="center", spacing=spacing)


def rect(name):
    boxes = {  # must match SIGNS in tools/station.py
        "name": (0.0, 0.0, 0.5, 0.125), "exit": (0.5, 0.0, 0.75, 0.125), "platform": (0.75, 0.0, 1.0, 0.125),
        "destination": (0.0, 0.125, 0.5, 0.1875), "warning": (0.5, 0.125, 0.75, 0.25),
        "poster1": (0.0, 0.25, 0.1875, 0.75), "poster2": (0.1875, 0.25, 0.375, 0.75), "poster3": (0.375, 0.25, 0.5625, 0.75),
        "vending1": (0.5625, 0.25, 0.78125, 1.0), "vending2": (0.78125, 0.25, 1.0, 1.0),
    }
    l, t, r, b = boxes[name]
    return round(l * W), round(t * H), round(r * W), round(b * H)


def vending(d, name, trim) -> None:
    x0, y0, x1, y1 = rect(name)
    d.rectangle((x0, y0, x1, y1), fill=(16, 18, 19))
    d.rectangle((x0 + 14, y0 + 20, x1 - 110, y0 + 1130), fill=(24, 28, 29))
    drinks = [(120, 34, 28), (34, 70, 96), (150, 120, 40), (44, 88, 52), (130, 128, 120)]
    for row in range(6):
        base = y0 + 190 + row * 180
        d.rectangle((x0 + 14, base, x1 - 110, base + 12), fill=(66, 70, 70))
        x = x0 + 26
        colour = drinks[(row * 2 + (name == "vending2")) % 5]
        while x < x1 - 160:
            if rng.random() < 0.52:
                shade = 0.45 + rng.random() * 0.35
                c = tuple(int(v * shade) for v in colour)
                d.rounded_rectangle((x, base - 118, x + 36, base), 9, fill=c)
                d.rectangle((x + 10, base - 136, x + 26, base - 116), fill=c)
                d.rectangle((x + 3, base - 82, x + 33, base - 42), fill=tuple(min(255, v + 34) for v in c))
            x += 46
    d.rectangle((x1 - 96, y0 + 20, x1 - 12, y0 + 1130), fill=trim)
    d.rectangle((x1 - 84, y0 + 220, x1 - 24, y0 + 280), fill=(12, 20, 16))
    for r in range(4):
        for c in range(3):
            d.rectangle((x1 - 84 + c * 21, y0 + 310 + r * 24, x1 - 70 + c * 21, y0 + 326 + r * 24), fill=(140, 140, 132))
    d.rectangle((x1 - 66, y0 + 440, x1 - 40, y0 + 500), fill=(8, 8, 8))
    d.rectangle((x0 + 30, y0 + 1200, x1 - 30, y0 + 1400), fill=(7, 7, 7), outline=(70, 72, 72), width=6)
    centred(d, (x0, y0 + 1420, x1, y1), "COLD DRINKS", 46, (150, 148, 138))
    # Cracked glass.
    cx, cy = x0 + 180, y0 + 520
    for a in np.linspace(0, 2 * np.pi, 13)[:-1] + rng.random(12) * 0.4:
        p = [(cx, cy)]
        for s in np.linspace(60, rng.uniform(170, 420), 5):
            p.append((float(np.clip(cx + np.cos(a) * s + rng.normal(0, 10), x0 + 16, x1 - 112)), float(np.clip(cy + np.sin(a) * s + rng.normal(0, 10), y0 + 22, y0 + 1128))))
        d.line(p, fill=(120, 132, 134), width=2)


def save_signs() -> None:
    im = Image.new("RGB", (W, H), (30, 32, 32))
    d = ImageDraw.Draw(im)
    white, green, black = (206, 204, 192), (14, 52, 46), (20, 21, 21)

    b = rect("name")
    d.rectangle(b, fill=green)
    d.rectangle((b[0] + 12, b[1] + 12, b[2] - 12, b[3] - 12), outline=white, width=5)
    centred(d, b, "HOLLOW STREET", 108, white)
    b = rect("exit")
    d.rectangle(b, fill=black)
    centred(d, (b[0], b[1], b[2] - 150, b[3]), "EXIT", 150, white)
    ax, ay = b[2] - 105, (b[1] + b[3]) // 2
    d.line((ax - 45, ay, ax + 45, ay), fill=white, width=20)
    d.line((ax + 5, ay - 45, ax + 50, ay, ax + 5, ay + 45), fill=white, width=20, joint="curve")
    b = rect("platform")
    d.rectangle(b, fill=black)
    d.ellipse((b[0] + 34, b[1] + 42, b[0] + 206, b[1] + 214), fill=(150, 48, 26))
    centred(d, (b[0] + 34, b[1] + 42, b[0] + 206, b[1] + 214), "2", 128, white)
    centred(d, (b[0] + 206, b[1], b[2], b[3]), "Northbound", 46, white)
    b = rect("destination")
    d.rectangle(b, fill=(6, 6, 5))
    centred(d, b, "NOT IN SERVICE", 92, (232, 142, 34))
    b = rect("warning")
    d.rectangle(b, fill=(176, 136, 24))
    for x in range(b[0] - 60, b[2], 80):
        for y0, y1 in ((b[1], b[1] + 34), (b[3] - 34, b[3])):
            d.polygon([(max(x, b[0]), y1), (min(x + 40, b[2]), y1), (min(x + 74, b[2]), y0), (max(x + 34, b[0]), y0)], fill=black)
    centred(d, b, "DANGER\nNO ENTRY", 74, black)

    b = rect("poster1")
    d.rectangle(b, fill=(186, 176, 150))
    d.rectangle((b[0], b[1], b[2], b[1] + 330), fill=(134, 38, 26))
    centred(d, (b[0], b[1], b[2], b[1] + 330), "STAY\nINDOORS", 84, (224, 214, 190))
    centred(d, (b[0], b[1] + 360, b[2], b[1] + 760), "If someone\nyou know has\nchanged, do not\nopen the door.", 45, (40, 34, 30), "georgiab.ttf", 16)
    centred(d, (b[0], b[3] - 170, b[2], b[3]), "City Health Office", 30, (80, 66, 56))
    b = rect("poster2")
    d.rectangle(b, fill=(26, 46, 64))
    d.ellipse((b[0] + 72, b[1] + 130, b[2] - 72, b[1] + 370), fill=(206, 186, 128))
    d.ellipse((b[0] + 120, b[1] + 104, b[2] - 20, b[1] + 344), fill=(26, 46, 64))
    centred(d, (b[0], b[1] + 430, b[2], b[1] + 720), "THE LAST\nTRAIN\nHOME", 72, (214, 204, 176), "georgiab.ttf", 14)
    centred(d, (b[0], b[3] - 220, b[2], b[3]), "Night service\nruns until 1:15", 36, (158, 166, 164), "georgia.ttf")
    b = rect("poster3")
    d.rectangle(b, fill=(198, 192, 176))
    centred(d, (b[0], b[1] + 30, b[2], b[1] + 170), "MISSING", 80, (30, 28, 28))
    d.rectangle((b[0] + 62, b[1] + 200, b[2] - 62, b[1] + 640), fill=(88, 86, 80))
    d.ellipse((b[0] + 130, b[1] + 270, b[2] - 130, b[1] + 450), fill=(48, 46, 44))
    d.pieslice((b[0] + 92, b[1] + 460, b[2] - 92, b[1] + 820), 180, 360, fill=(48, 46, 44))
    d.rectangle((b[0] + 62, b[1] + 641, b[2] - 62, b[1] + 830), fill=(198, 192, 176))
    centred(d, (b[0], b[1] + 690, b[2], b[3] - 40), "Last seen on\nthis platform", 46, (40, 36, 34))
    vending(d, "vending1", (62, 24, 18))
    vending(d, "vending2", (28, 44, 58))

    # Age everything: faded print, water marks and torn edges on the posters.
    a = np.asarray(im.filter(ImageFilter.GaussianBlur(0.6)), np.float32) / 255
    stain, speck = cloud(W, 1.8, 3), cloud(W, 0.9, 12)
    a *= (0.62 + 0.45 * stain)[..., None]
    a = np.where((speck > 0.975)[..., None], a * 0.4 + 0.12, a)
    for name in ("poster1", "poster2", "poster3"):
        x0, y0, x1, y1 = rect(name)
        ys, xs = np.mgrid[y0:y1, x0:x1]
        edge = np.minimum.reduce([xs - x0, x1 - 1 - xs, ys - y0, y1 - 1 - ys]).astype(np.float32)
        torn = edge < (stain[y0:y1, x0:x1] ** 5) * 150 + speck[y0:y1, x0:x1] * 5
        a[y0:y1, x0:x1][torn] = a[y0:y1, x0:x1][torn] * 0.1 + np.array([0.2, 0.19, 0.17]) * 0.8
    Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(OUT / "signs.webp", quality=88, method=5)


save_noise()
save_signs()
print({p: (OUT / p).stat().st_size for p in ("noise.png", "signs.webp")})
