"""Painting tools for the zombies made with cast_kit.py. Works on a list of painted pixels, each with its place on the body.

The three pictures it writes have the same meaning as the Walker's: see walker_paint.py.
"""
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
from walker_tears import gap  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
BUILD, OUT = ROOT / "assets-source" / "zombies" / "build", ROOT / "public" / "assets" / "zombies"
VOLUME = np.random.default_rng(11).random((64, 64, 64), np.float32)
THREADS = ThreadPoolExecutor(4)
A = lambda *v: np.array(v, np.float32)


def step(low, high, v):
    t = np.clip((v - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t, np.float32)
    return a + (np.asarray(b, np.float32) - a) * (t[:, None] if t.ndim else t)


class Canvas:
    def __init__(self, name):
        self.name, self.folder, self.started = name, BUILD / name, time.time()
        self.notes = json.loads((self.folder / "notes.json").read_text())
        self.size = self.notes["size"]
        part = np.rint(self.load("part")[..., 0].astype(np.float32) * 128).astype(int)
        self.covered = part > 0
        self.number = part
        self.part = part[self.covered]
        self.P = (self.load("position")[self.covered] - 5).astype(np.float32)
        self.x, self.y, self.z = self.P.T
        n = len(self.P)
        self.scale = self.notes["height"] / 1.8  # makes stains and folds fit bigger bodies
        self.colour = np.full((n, 3), 0.5, np.float32)
        self.rough = np.full(n, 0.85, np.float32)
        self.height = np.zeros(n, np.float32)
        self.solid = np.ones(n, np.float32)
        self.thin = np.zeros(n, np.float32)
        self.keep = np.zeros(n, bool)  # pixels that no longer take dirt or blood
        self.source = self.at("colour")
        self.source_rough = self.at("rough")[:, 1]
        k = self.scale
        self.big, self.mid, self.small = self.cloud(0.16 * k, 1), self.cloud(0.05 * k, 2), self.cloud(0.012 * k, 3, 3)
        self.fine = self.noise(0.0045 * k, 14)
        self.say("loaded")

    # -- reading --

    def load(self, name):
        return np.load(self.folder / f"{name}.npy", mmap_mode="r")

    def at(self, name):
        return np.asarray(self.load(name)[self.covered], np.float32)

    def is_(self, *names):
        return np.isin(self.part, [self.notes["parts"][n]["id"] for n in names if n in self.notes["parts"]])

    def kind(self, *kinds):
        return np.isin(self.part, [p["id"] for p in self.notes["parts"].values() if p["kind"] in kinds and not p["finished"]])

    def finished(self):
        return np.isin(self.part, [p["id"] for p in self.notes["parts"].values() if p["finished"]])

    def joint(self, name):
        return np.array(self.notes["joints"][name], np.float32)

    def say(self, *w):
        print("PAINT", self.name, *w, round(time.time() - self.started, 1), flush=True)

    # -- patterns --

    def noise(self, scale, seed=0, stretch=(1, 1, 1), where=None):
        """Smooth random values, 0 to 1, with blobs about `scale` metres wide."""
        P = self.P if where is None else self.P[where]

        def part(P):
            q = P / scale * A(*stretch) + A(seed * 7.3, seed * 3.1, seed * 5.7) + 100
            i = np.floor(q)
            f = q - i
            f = f * f * (3 - 2 * f)
            return ndimage.map_coordinates(VOLUME, (i + f).T, order=1, mode="grid-wrap", prefilter=False)
        if len(P) < 200_000:
            return part(P)
        return np.concatenate(list(THREADS.map(part, np.array_split(P, 16))))

    def cloud(self, scale, seed=0, layers=4, stretch=(1, 1, 1), where=None):
        total, weight = 0, 0
        for k in range(layers):
            w = 0.55 ** k
            total = total + self.noise(scale / 2 ** k, seed + k * 1.7, stretch, where) * w
            weight += w
        return total / weight

    def near(self, point, radius, soft=0.6):
        """1 close to a point, fading to 0 at `radius` metres."""
        return step(radius, radius * (1 - soft), np.linalg.norm(self.P - np.asarray(point, np.float32), axis=1))

    def segment(self, a, b):
        a, b = np.asarray(a, np.float32), np.asarray(b, np.float32)
        t = np.clip(((self.P - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
        return np.linalg.norm(self.P - (a + t[:, None] * (b - a)), axis=1), t

    # -- materials --

    def skin(self, mask, gain=1.0, target=None, gamma=1.0, grey=0.3, tone=(1.0, 0.98, 0.84), bruise=0.5, rot=0.45, veins=0.5, damp=0.0, thin=0.55, contrast=1.0, colour=None, even=0.0):
        """Regrades borrowed skin so all zombies look like they came from the same place.
        gain and gamma lighten it (or `target` sets the middle brightness), `grey` drains it, `even` flattens the original's shading."""
        c = np.clip(self.source[mask], 0, 1) if colour is None else colour
        c = np.power(c, gamma)
        c = c * (target / max(np.median(c @ A(0.3, 0.55, 0.15)), 1e-3) if target else gain)
        lum = c @ A(0.3, 0.55, 0.15)
        if even:
            level = np.median(lum)
            c = c * ((np.maximum(lum, 1e-4) / level) ** -even)[:, None]
            lum = c @ A(0.3, 0.55, 0.15)
        if contrast != 1:
            level = np.median(lum)
            c = c * ((np.maximum(lum, 1e-4) / level) ** (contrast - 1))[:, None]
            lum = c @ A(0.3, 0.55, 0.15)
        c = mix(c, lum[:, None] * A(*tone), np.float32(grey))
        k = self.scale
        c = mix(c, c * A(0.72, 0.60, 0.78), step(0.52, 0.72, self.cloud(0.09 * k, 21, where=mask)) * bruise)
        c = mix(c, c * A(0.70, 0.82, 0.55), step(0.55, 0.75, self.cloud(0.11 * k, 25, where=mask)) * rot)
        vein = np.abs(self.cloud(0.035 * k, 31, 3, where=mask) - 0.5)
        c = mix(c, c * A(0.55, 0.60, 0.66), step(0.016, 0.003, vein) * veins * step(0.45, 0.6, self.big[mask]))
        c *= (0.82 + 0.36 * self.small[mask])[:, None]
        self.colour[mask] = c
        self.rough[mask] = np.clip(0.30 + 0.40 * self.source_rough[mask] + 0.18 * (self.small[mask] - 0.5) - damp, 0.18, 0.88)
        self.thin[mask] = thin

    def cloth(self, mask, value=0.40, fold=1.0, weave=0.0016, kind="plain", warm=(1.0, 0.98, 0.93), rough=0.88, worn=0.35, bends=()):
        """Light cloth that each outfit tints. `bends` are points where it creases across the limb: (point, radius)."""
        k = self.scale
        P = self.P
        thread = self.noise(weave, 50, (1, 1, 0.25)) * 0.5 + self.noise(weave, 51, (0.25, 1, 1)) * 0.5
        self.thread = thread
        bend = np.zeros(len(P), np.float32)
        for point, radius in bends:
            bend = np.maximum(bend, self.near(point, radius, 0.75))
        ridge = lambda v: 1 - np.minimum(np.abs(v - 0.5) * 4.5, 1) ** 0.8
        warp = (self.cloud(0.14 * k, 57, 2) - 0.5) * 0.10 * k
        self.P = P + np.stack([warp, warp, -warp], 1)
        across = ridge(self.noise(0.050 * k, 60, (0.30, 0.30, 1.0)))
        hanging = ridge(self.noise(0.060 * k, 64, (1.0, 1.0, 0.16)))
        crumple = ridge(self.cloud(0.045 * k, 67, 3))
        self.P = P
        folds = (across * bend * 0.0062 + hanging * (1 - bend) * 0.0036 + crumple * 0.0022) * fold * k
        level = np.clip(folds / (0.006 * fold * k + 1e-6), 0, 1)
        m = mask
        detail = (thread - 0.5) * 0.0005
        c = (value * (0.88 + 0.24 * thread))[:, None] * A(*warm)
        if kind == "denim":
            twill = np.sin((P[:, 0] + P[:, 2]) * 2600)
            c = c * (0.90 + 0.12 * twill)[:, None]
            fade = step(0.45, 0.85, level * 0.6 + self.mid * 0.5)
            c = mix(c, np.full_like(c, value * 1.9), fade * 0.35)
        elif kind == "knit":
            rib = np.abs(np.sin(P[:, 0] * 900) * np.sin(P[:, 2] * 700))
            c = c * (0.85 + 0.25 * rib)[:, None]
            detail = detail + (rib - 0.5) * 0.0006
        elif kind == "mesh":
            holes = step(0.55, 0.85, np.sin(P[:, 0] * 1500) * np.sin(P[:, 2] * 1500))
            c = c * (1 - 0.45 * holes)[:, None]
            detail = detail - holes * 0.0004
        c = c * (0.70 + 0.45 * level)[:, None]
        c = mix(c, c * A(0.72, 0.66, 0.54), step(0.42, 0.78, self.big) * worn)
        self.colour[m], self.rough[m] = c[m], rough
        self.height[m] = folds[m] + detail[m]

    def rips(self, frayed=0.034):
        """Cuts the holes and ragged hems of every torn part into the picture."""
        for name, part in self.notes["parts"].items():
            if not part["rips"] or part["finished"]:
                continue
            m = self.part == part["id"]
            if not m.any():
                continue
            fray = self.noise(0.0030 * self.scale, 53, (1, 1, 0.18), m) * 0.5 + self.mid[m] * 0.5
            rag = ((fray - 0.5) * frayed + (self.mid[m] - 0.5) * 0.030) * self.scale
            d = gap(part["rips"], self.P[m].astype(np.float64)) + rag
            self.solid[m] = np.clip(0.5 + d / (0.030 * self.scale), 0, 1)

    def torn_edges(self, mask):
        """Dirty, stringy edges around the holes."""
        edge = step(0.012, 0.0, np.where(mask, np.abs(self.solid - 0.5) * 0.030, 1))
        self.colour = mix(self.colour, self.colour * 0.45, edge * 0.8)
        strings = mask & (self.solid > 0.47) & (self.solid < 0.66)
        thread = self.noise(0.0016, 50, (1, 1, 0.25), strings)
        self.colour[strings] = mix(self.colour[strings], self.colour[strings] * 1.7 + 0.02, step(0.45, 0.7, thread) * 0.7)

    def leather(self, mask, base=(0.050, 0.031, 0.022), scuffed=(0.16, 0.13, 0.10), rough=0.42, amount=0.7):
        k = self.scale
        self.colour[mask] = A(*base) * (0.6 + 0.8 * self.mid[mask])[:, None]
        scuff = step(0.60, 0.78, self.cloud(0.022 * k, 81, 3, where=mask))
        self.colour[mask] = mix(self.colour[mask], A(*scuffed), scuff * amount)
        self.rough[mask] = np.clip(rough + 0.4 * (self.mid[mask] - 0.3) + 0.3 * scuff, 0.25, 0.95)
        self.height[mask] = np.abs(self.cloud(0.018 * k, 83, 3, where=mask) - 0.5) * -0.0016

    def metal(self, mask, base=(0.20, 0.20, 0.21), rust=0.5, rough=0.38):
        """Painted as a dull, dark, shiny surface, because the shared material has no metal setting."""
        k = self.scale
        c = A(*base) * (0.7 + 0.6 * self.mid[mask])[:, None]
        eaten = step(0.62 - 0.3 * rust, 0.80 - 0.3 * rust, self.cloud(0.030 * k, 101, 4, where=mask))
        rusty = mix(np.tile(A(0.20, 0.075, 0.025), (mask.sum(), 1)), A(0.075, 0.030, 0.016), self.small[mask])
        self.colour[mask] = mix(c, rusty, eaten)
        self.rough[mask] = rough + (0.9 - rough) * eaten
        self.height[mask] = eaten * (self.small[mask] - 0.3) * 0.0018 * k

    def bone(self, mask, base=(0.46, 0.38, 0.25)):
        k = self.scale
        c = A(*base) * (0.65 + 0.6 * self.mid[mask])[:, None]
        c = mix(c, A(0.13, 0.045, 0.025), step(0.42, 0.66, self.cloud(0.028 * k, 111, 3, where=mask)) * 0.8)
        self.colour[mask], self.rough[mask], self.thin[mask] = c, 0.42 + 0.25 * self.small[mask], 0.15
        self.height[mask] = (self.cloud(0.010 * k, 113, 3, where=mask) - 0.5) * 0.0016 * k

    def flesh(self, mask, base=(0.135, 0.018, 0.013), pale=(0.34, 0.135, 0.095), stringy=(1, 1, 0.25)):
        """Raw, wet meat."""
        if not mask.any():
            return
        k = self.scale
        strings = self.cloud(0.020 * k, 121, 3, stringy, mask)
        c = mix(np.tile(A(*base), (mask.sum(), 1)), A(*pale), step(0.55, 0.75, strings) * 0.6)
        grain = np.abs(self.cloud(0.011 * k, 127, 2, stringy, mask) - 0.5)  # the lines between bundles of muscle
        c = mix(c, A(0.030, 0.006, 0.005), step(0.085, 0.015, grain) * 0.75)
        c = mix(c, A(0.045, 0.008, 0.007), step(0.50, 0.28, self.cloud(0.035 * k, 123, 3, where=mask)) * 0.85)
        self.colour[mask], self.rough[mask], self.thin[mask] = c, 0.27 + 0.27 * self.small[mask], 0.6
        self.height[mask] = ((strings - 0.5) * 0.006 + np.minimum(grain, 0.1) * 0.016) * k

    def teeth(self, mask, base=(0.42, 0.34, 0.17)):
        if not mask.any():
            return
        c = A(*base) * (0.55 + 0.8 * self.small[mask])[:, None]
        c = mix(c, A(0.09, 0.035, 0.02), step(0.45, 0.70, self.mid[mask]) * 0.7)
        self.colour[mask], self.rough[mask], self.thin[mask] = c, 0.30, 0.2

    def mouth(self, mask, front):
        """Dark and wet, darker towards the throat (y grows backwards)."""
        c = mix(np.tile(A(0.16, 0.020, 0.018), (mask.sum(), 1)), A(0.010, 0.003, 0.003), step(front + 0.004, front + 0.045 * self.scale, self.y[mask]))
        self.colour[mask] = c * (0.6 + 0.7 * self.small[mask])[:, None]
        self.rough[mask], self.thin[mask] = 0.24, 0.3

    def hair(self, mask, gain=1.5, thick=1.75, patchy=0.42, tone=(1, 1, 1)):
        self.colour[mask] = np.clip(self.source[mask] * gain + 0.02, 0, 1) * (0.7 + 0.6 * self.noise(0.004, 91, (1, 1, 0.3), mask))[:, None] * A(*tone)
        self.rough[mask] = 0.48
        gone = step(0.30, 0.52, self.cloud(0.045 * self.scale, 95, 3, where=mask))
        self.solid[mask] = np.clip(self.at("alpha")[mask, 0] * thick * (patchy + (1.14 - patchy) * gone), 0, 1)
        self.keep |= mask

    def eyes(self, mask, white=(0.50, 0.46, 0.36), iris=(0.40, 0.45, 0.42), size=0.47, pupil=0.20, bloodshot=0.8, look=(-0.03, -1.0, -0.03), centres=None, split=0.0):
        """Clouded eyeballs."""
        for s in (1, -1):
            m = mask & (np.sign(self.x - split) == s)
            if not m.any():
                continue
            q = self.P[m]
            centre = (q.min(0) + q.max(0)) / 2 if centres is None else np.asarray(centres[0 if s > 0 else 1], np.float32)
            d = A(*look)
            d /= np.linalg.norm(d)
            r = q - centre
            away = np.arccos(np.clip((r / np.maximum(np.linalg.norm(r, axis=1), 1e-6)[:, None]) @ d, -1, 1))
            ball = np.tile(A(*white), (m.sum(), 1)) * (0.75 + 0.5 * self.mid[m])[:, None]
            red = np.abs(self.cloud(0.010 * self.scale, 40 + s, 3, where=m) - 0.5)
            ball = mix(ball, A(0.30, 0.035, 0.02), step(0.05, 0.008, red) * bloodshot * step(size - 0.12, size + 0.33, away))
            ball = mix(ball, A(0.16, 0.03, 0.02), step(size + 0.28, size + 0.88, away) * 0.85)
            ring = A(*iris) * (0.8 + 0.4 * self.noise(0.0012, 44, where=m))[:, None]
            ball = mix(ball, ring, step(size + 0.03, size - 0.03, away))
            ball = mix(ball, A(0.06, 0.07, 0.07), step(0.10, 0.03, np.abs(away - size)) * 0.75)
            ball = mix(ball, A(0.025, 0.028, 0.03), step(pupil + 0.03, pupil - 0.03, away) * (0.92 if s > 0 else 0.6))
            self.colour[m] = ball
        self.rough[mask], self.thin[mask], self.height[mask] = 0.12, 0.25, 0
        self.keep |= mask

    def guts(self, mask):
        """Entrails: pale, veined and slimy."""
        if not mask.any():
            return
        k = self.scale
        c = mix(np.tile(A(0.30, 0.115, 0.090), (mask.sum(), 1)), A(0.40, 0.24, 0.17), self.mid[mask])
        vein = np.abs(self.cloud(0.016 * k, 131, 3, where=mask) - 0.5)
        c = mix(c, A(0.13, 0.012, 0.018), step(0.040, 0.008, vein) * 0.8)
        c = mix(c, A(0.05, 0.007, 0.006), step(0.46, 0.64, self.cloud(0.05 * k, 133, 3, where=mask)) * 0.85)
        self.colour[mask], self.rough[mask], self.thin[mask] = c, 0.16 + 0.16 * self.small[mask], 0.7
        self.height[mask] = (self.small[mask] - 0.5) * 0.002 * k

    def plastic(self, mask, base=(0.040, 0.042, 0.046)):
        """Black riot plastic, scratched down to grey."""
        if not mask.any():
            return
        k = self.scale
        self.colour[mask] = A(*base) * (0.75 + 0.5 * self.mid[mask])[:, None]
        scratch = np.zeros(mask.sum(), np.float32)
        for i, stretch in enumerate(((1, 1, 0.06), (0.06, 1, 1), (0.10, 1, 0.10))):
            line = np.abs(self.noise(0.010 * k, 150 + i, stretch, mask) - 0.5)
            scratch = np.maximum(scratch, step(0.030, 0.006, line) * step(0.50, 0.66, self.noise(0.05 * k, 155 + i, where=mask)))
        self.colour[mask] = mix(self.colour[mask], A(0.24, 0.24, 0.24), scratch * 0.75)
        self.rough[mask] = 0.42 + 0.22 * self.mid[mask] + 0.2 * scratch
        self.height[mask] = -scratch * 0.0005 + (self.fine[mask] - 0.5) * 0.0002

    def brass(self, mask):
        """Tarnished brass, green in the corners."""
        if not mask.any():
            return
        k = self.scale
        c = A(0.42, 0.26, 0.075) * (0.55 + 0.8 * self.small[mask])[:, None]
        c = mix(c, A(0.075, 0.045, 0.022), step(0.42, 0.66, self.mid[mask]) * 0.75)
        c = mix(c, A(0.095, 0.20, 0.135), step(0.60, 0.74, self.cloud(0.014 * k, 161, 3, where=mask)) * 0.7)
        self.colour[mask], self.rough[mask] = c, 0.28 + 0.35 * self.mid[mask]

    def basics(self, front=None, eyes=True):
        """The parts that look the same on every zombie: teeth, mouth lining, meat, bone, eyeballs, hair and leather."""
        self.teeth(self.kind("teeth"))
        if self.kind("mouth").any():
            m = self.kind("mouth")
            self.mouth(m, np.percentile(self.y[m], 3) if front is None else front)
        self.flesh(self.kind("flesh"))
        self.bone(self.kind("bone"))
        if eyes and self.kind("eyes").any():
            self.eyes(self.kind("eyes"), centres=[self.joint("eye_l"), self.joint("eye_r")])
        if self.kind("hair").any():
            self.hair(self.kind("hair"))
        self.leather(self.kind("leather"))
        self.guts(self.kind("guts"))
        self.plastic(self.kind("plastic"))
        self.brass(self.kind("brass"))

    def from_lips(self):
        """Distance to the edge of a cut mouth."""
        from scipy.spatial import cKDTree
        return cKDTree(np.array(self.notes["lips"])).query(self.P, distance_upper_bound=0.12)[0].clip(0, 0.12).astype(np.float32)

    def raw(self, amount, fibres=(1, 1, 0.2)):
        """Skin torn away to the meat. `amount` 0 to 1 per pixel; the edge is ragged with a pale rim."""
        k = self.scale
        edge = amount + (self.mid - 0.5) * 0.55 + (self.small - 0.5) * 0.35
        m = (edge > 0.36) & (amount > 0.01)
        if not m.any():
            return
        skin, rough, thin, height = self.colour[m].copy(), self.rough[m].copy(), self.thin[m].copy(), self.height[m].copy()
        self.flesh(m, stringy=fibres)
        inside = step(0.48, 0.56, edge[m])
        rim = step(0.36, 0.44, edge[m]) * (1 - inside)
        self.colour[m] = mix(mix(skin, skin * A(0.75, 0.42, 0.36), rim), self.colour[m], inside)
        self.rough[m] = rough + (self.rough[m] - rough) * inside
        self.thin[m] = thin + (self.thin[m] - thin) * inside
        self.height[m] = height + (self.height[m] - 0.0035 * k - height) * inside

    # -- mess --

    def splashes(self, amount=0.5):
        k = self.scale
        return (step(0.66, 0.74, self.cloud(0.07 * k, 9) * 0.75 + self.small * 0.25) * step(0.46, 0.62, self.big)
                + step(0.74, 0.80, self.cloud(0.018 * k, 12, 2)) * step(0.5, 0.65, self.mid)) * amount

    def drip_from(self, point, width, length, back=0.10):
        """Blood that ran down from a point, such as the mouth."""
        k = self.scale
        px, py, pz = point
        run = self.noise(0.011 * k, 5, (1, 1, 0.09)) * 0.6 + self.noise(0.028 * k, 6, (1, 1, 0.12)) * 0.4
        down = np.clip((pz - self.z) / length, 0, 1)
        m = step(width * 2.6, 0.0, np.abs(self.x - px) - width * 0.5 - width * (1 - down)) * step(py + back, py + back * 0.4, self.y) * step(pz + 0.012 * k, pz - 0.02 * k, self.z)
        return m * step(0.18 + 0.62 * down, 0.42 + 0.66 * down, run * 0.75 + self.mid * 0.45) * (0.75 + 0.5 * self.small)

    def around(self, distance, inner=0.004, outer=0.050):
        """Blood around a wound, given each pixel's distance to it."""
        torn = self.mid * 0.55 + self.small * 0.30 + self.fine * 0.15
        k = self.scale
        return step(outer * k, inner * k, distance - 0.05 * k * (self.mid - 0.5)) * step(0.40, 0.58, torn) * 0.9

    def rip_distance(self):
        """How close each pixel, of any part, is to a rip in the clothes."""
        best = np.full(len(self.P), 1.0)
        for p in self.notes["parts"].values():
            if p["rips"] and not p["finished"]:
                best = np.minimum(best, gap(p["rips"], self.P.astype(np.float64)))
        return best

    def dirt(self, amount=1.0, colour=(0.105, 0.088, 0.064), legs=0.55):
        low = step(legs * self.scale, 0.0, self.z)
        dust = np.clip(step(0.40, 0.72, self.big) * 0.30 + low * step(0.25, 0.6, self.mid) * 0.75, 0, 1) * amount
        self.colour = mix(self.colour, A(*colour) * (0.7 + 0.6 * self.small)[:, None], dust * np.where(self.kind("skin"), 0.35, 0.62) * ~self.keep)

    def bleed(self, blood, skin_amount=0.82, protect=None):
        blood = np.clip(blood, 0, 1)
        fresh = step(0.66, 0.95, blood * (0.55 + 0.8 * self.mid))
        ink = mix(np.tile(A(0.032, 0.0085, 0.0065), (len(self.P), 1)), A(0.078, 0.0055, 0.0045), fresh)
        stain = np.where(self.kind("skin", "eyes"), skin_amount, 0.94) * step(0.12, 0.55, blood) * ~self.keep
        if protect is not None:
            stain = stain * (1 - protect)
        self.colour = mix(self.colour, ink, stain)
        self.rough = self.rough + (np.where(fresh > 0.4, 0.26, 0.62) - self.rough) * stain
        self.thin *= 1 - 0.6 * stain

    def brow(self, wide=0.055, tall=0.035, word="word"):
        """The forehead, which must stay clean for the word."""
        w = self.joint(word)
        return step(1.5, 0.8, np.hypot((self.x - w[0]) / (wide * self.scale), (self.z - w[2]) / (tall * self.scale))) * (self.y < w[1] + 0.06 * self.scale)

    # -- pictures --

    def save(self, quality=(88, 90, 86), size=None):
        covered = self.covered

        def picture(values, fill=0.0):
            values = np.asarray(values, np.float32)
            out = np.full((self.size, self.size) + values.shape[1:], fill, np.float32)
            out[covered] = values
            return out

        h, pos = picture(self.height), picture(self.P)

        def slope(axis):
            ok = np.roll(covered, 1, axis) & np.roll(covered, -1, axis) & covered
            space = np.linalg.norm(np.roll(pos, -1, axis) - np.roll(pos, 1, axis), axis=-1)
            ok &= (space > 1e-5) & (space < 0.02 * self.scale)
            return np.where(ok, (np.roll(h, -1, axis) - np.roll(h, 1, axis)) / np.maximum(space, 1e-5), 0)

        right, up = slope(1), -slope(0)
        normal = np.asarray(self.load("normal"), np.float32) * 2 - 1
        for n, part in self.notes["parts"].items():
            if part["folds"]:
                folds = np.asarray(self.load(f"folds_{n}"), np.float32)
                m = (self.number == part["id"]) & (folds[..., 2] > 0.3)
                normal[m] = folds[m] * 2 - 1
        normal[~covered] = (0, 0, 1)
        normal[..., 0] -= np.clip(right, -1.2, 1.2) * normal[..., 2]
        normal[..., 1] -= np.clip(up, -1.2, 1.2) * normal[..., 2]
        normal /= np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-5)
        shade = np.asarray(self.load("shade")[..., 0], np.float32)
        blur = lambda v: ndimage.gaussian_filter(v, 1.2)
        shade = blur(np.where(covered, shade, 0)) / np.maximum(blur(covered.astype(np.float32)), 1e-3)
        nearest = ndimage.distance_transform_edt(~covered, return_distances=False, return_indices=True)
        spread = lambda image: image[tuple(nearest)]
        srgb = lambda v: np.where(v <= 0.0031308, v * 12.92, 1.055 * np.maximum(v, 0.0031308) ** (1 / 2.4) - 0.055)
        to_bytes = lambda v: np.clip(v * 255 + 0.5, 0, 255).astype(np.uint8)
        total = 0
        for name, data, q in (
            ("colour", srgb(spread(picture(np.clip(self.colour, 0, 1)))), quality[0]),
            ("normal", spread(np.dstack([normal[..., 0] * 0.5 + 0.5, normal[..., 1] * 0.5 + 0.5, picture(self.solid, 1)])), quality[1]),
            ("surface", spread(np.dstack([np.clip(shade, 0, 1), picture(np.clip(self.rough, 0, 1)), picture(np.clip(self.thin, 0, 1))])), quality[2]),
        ):
            file = OUT / f"{self.name}_{name}.webp"
            image = Image.fromarray(to_bytes(data))
            if size and size != self.size:
                image = image.resize((size, size), Image.LANCZOS)
            image.save(file, quality=q, method=4)
            total += file.stat().st_size
        self.say(f"3 textures, {total / 1e6:.2f} MB")
