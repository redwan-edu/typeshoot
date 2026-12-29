"""Paints the textures of the zombies made with cast_kit.py. Usage: python tools/zombies/paint.py <name> [<name> ...]"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from canvas import *  # noqa: E402,F403


def limbs(c, arms=0.15, knees=0.17):
    """Where cloth creases: elbows, knees, hips."""
    k = c.scale
    points = [(c.joint(f"forearm_{s}"), arms * k) for s in "lr"] + [(c.joint(f"shin_{s}"), knees * k) for s in "lr"]
    return points + [(c.joint("hips") + A(0, -0.05 * k, -0.04 * k), 0.16 * k), *((c.joint(f"foot_{s}"), 0.12 * k) for s in "lr"), *((c.joint(f"arm_{s}"), 0.10 * k) for s in "lr")]


def runner(c):
    body, cloth = c.is_("body"), c.kind("cloth")
    j, k = c.joint, c.scale
    ribs = step(0.23, 0.12, np.abs(c.z - 1.17)) * step(0.17, 0.12, np.abs(c.x)) * step(0.06, 0.02, c.y)
    c.skin(body, gain=2.1, gamma=0.78, grey=0.42, tone=(1.0, 0.95, 0.84), contrast=1.25, thin=0.55)
    # Raw between the ribs.
    raw = ribs[body] * step(0.42, 0.62, c.mid[body])
    c.colour[body] = mix(c.colour[body], c.colour[body] * A(0.85, 0.28, 0.22), raw * 0.75)
    face_parts(c, body, mouth=(0, -0.06, 1.5255), mouth_size=0.040, eye_radius=0.0155)
    c.cloth(cloth, value=0.42, kind="mesh", bends=limbs(c), fold=0.8)
    # A paper race number pinned to the vest.
    bib = c.is_("bib")
    u, v = (c.x[bib] + 0.095) / 0.155, (c.z[bib] - 1.030) / 0.120
    sign = race_number("409")
    ink = sign[np.clip(((1 - v) * (sign.shape[0] - 1)).astype(int), 0, sign.shape[0] - 1), np.clip((u * (sign.shape[1] - 1)).astype(int), 0, sign.shape[1] - 1)]
    c.colour[bib] = mix(np.tile(A(0.52, 0.49, 0.42), (bib.sum(), 1)) * (0.75 + 0.4 * c.mid[bib])[:, None], A(0.02, 0.02, 0.025), 1 - ink)
    c.rough[bib] = 0.7
    c.height[bib] = np.abs(c.cloud(0.03, 141, 3, where=bib) - 0.5) * 0.004
    # Stripes down the sides of the shorts and trousers.
    legs = c.is_("shorts", "sweats")
    out = np.abs(c.x) - np.interp(c.z, [0.1, 0.49, 0.85], [0.19, 0.135, 0.115])
    stripe = legs & (out > 0.045) & (np.abs(c.y - 0.03) < 0.012)
    c.colour[stripe] = A(0.9, 0.9, 0.86)
    shoes(c, c.kind("leather"))
    c.hair(c.is_("wisps"), gain=1.2, thick=2.2, patchy=0.7)
    c.rips()
    c.dirt(1.0)
    wounds = c.rip_distance()
    blood = c.drip_from((0, -0.065, 1.512), 0.032, 0.60) + c.around(wounds) * (cloth | (ribs > 0.1)) + c.splashes(0.5) + hands(c, 0.9)
    c.bleed(blood, protect=np.maximum(c.brow() * body, bib * 0.55))
    c.torn_edges(cloth)


def race_number(text):
    from PIL import ImageDraw, ImageFont
    image = Image.new("L", (440, 310), 255)
    draw = ImageDraw.Draw(image)
    draw.text((220, 172), text, font=ImageFont.truetype("arialbd.ttf", 215), anchor="mm", fill=0)
    draw.rectangle((0, 0, 440, 46), fill=70)
    return np.asarray(image, np.float32) / 255


def shoes(c, mask):
    """Trainers: light, so outfits can colour them, with a pale sole, laces and stripes."""
    c.leather(mask, base=(0.42, 0.42, 0.40), scuffed=(0.20, 0.17, 0.13), rough=0.6)
    sole = mask & (c.z < 0.024)
    c.colour[sole] = A(0.40, 0.38, 0.33) * (0.5 + 0.8 * c.mid[sole])[:, None]
    for s in (1, -1):
        foot = mask & (np.sign(c.x) == s)
        if not foot.any():
            continue
        toe, heel = c.y[foot].min(), c.y[foot].max()
        along = (c.y - toe) / (heel - toe)
        laces = foot & (along > 0.30) & (along < 0.62) & (c.z > 0.055) & (np.sin(c.y * 520) > 0.45)
        c.colour[laces] = A(0.75, 0.73, 0.66)
        bars = foot & (along > 0.40) & (along < 0.72) & (c.z < 0.062) & (c.z > 0.026) & (np.sin((c.y - c.z * 0.8) * 330) > 0.55)
        c.colour[bars] = A(0.05, 0.05, 0.055)


def hands(c, amount, reach=0.16):
    """Stained fingers."""
    k = c.scale
    d = np.minimum(np.linalg.norm(c.P - c.joint("grip_l"), axis=1), np.linalg.norm(c.P - c.joint("grip_r"), axis=1))
    torn = c.mid * 0.55 + c.small * 0.30 + c.fine * 0.15
    return step(reach * k, 0.05 * k, d) * step(0.38, 0.54, torn) * amount


def face_parts(c, body, mouth, mouth_size, eye_radius, iris=(0.42, 0.44, 0.38)):
    """Eyes, gums and teeth that belong to the borrowed head."""
    centres = [c.joint("eye_l"), c.joint("eye_r")]
    eyes = np.zeros(len(c.P), bool)
    for e in centres:
        eyes |= body & (np.linalg.norm(c.P - e, axis=1) < eye_radius)
    c.eyes(eyes, centres=centres, iris=iris)
    m = body & (np.linalg.norm((c.P - np.array(mouth, np.float32)) / A(1.2, 1, 0.8), axis=1) < mouth_size)
    source = c.source[m]
    bright = source @ A(0.3, 0.55, 0.15)
    c.colour[m] = mix(c.colour[m], np.clip(source * A(1.9, 1.5, 1.2), 0, 1), step(0.02, 0.10, bright) * 0.85)
    deep = step(mouth[1] + 0.012, mouth[1] + 0.045, c.y[m])
    c.colour[m] = mix(c.colour[m], c.colour[m] * A(0.35, 0.14, 0.12), deep)
    c.rough[m] = 0.28


def spitter(c):
    body, cloth = c.is_("body"), c.kind("cloth")
    c.skin(body, target=0.20, gamma=0.85, grey=0.45, tone=(0.93, 1.0, 0.74), contrast=1.25, rot=0.8, thin=0.6)
    jaw = c.joint("jaw")
    line = jaw[2] - 0.030
    face_parts(c, body, mouth=(0, jaw[1] - 0.095, line), mouth_size=0.036, eye_radius=0.0150, iris=(0.45, 0.55, 0.25))
    # The throat: thin, stretched skin full of glowing fluid, with dark veins over it.
    sac = c.joint("throat")
    away = np.linalg.norm((c.P - sac) / A(1.0, 1.0, 1.15), axis=1)
    full = body * step(0.105, 0.040, away + (c.mid - 0.5) * 0.030)
    veins = np.minimum(np.abs(c.cloud(0.030, 231, 3) - 0.5), np.abs(c.cloud(0.016, 235, 2) - 0.5) * 1.5)
    dark = step(0.034, 0.008, veins)
    fluid = mix(np.tile(A(0.24, 0.42, 0.035), (len(c.P), 1)), A(0.62, 0.72, 0.13), step(0.45, 0.72, c.mid))
    c.colour = mix(c.colour, fluid * (1 - 0.90 * dark)[:, None], full)
    c.rough = c.rough + (0.22 - c.rough) * full
    c.height += (dark * 0.0016 - np.abs(c.cloud(0.022, 237, 2) - 0.5) * 0.004) * full
    c.thin = np.maximum(c.thin, full)
    reach = body * step(0.30, 0.08, away) * (1 - full)
    c.colour = mix(c.colour, c.colour * A(0.42, 0.62, 0.22), reach * step(0.030, 0.006, veins) * 0.9)
    c.colour = mix(c.colour, c.colour * A(0.85, 1.05, 0.55), reach * 0.7)
    c.cloth(cloth, value=0.40, bends=limbs(c), fold=1.1)
    c.rips()
    c.dirt(1.1)
    c.bleed(c.around(c.rip_distance()) * 0.9 + c.splashes(0.35) + hands(c, 0.7), protect=c.brow() * body)
    # Slime running from the mouth, over the chin and down the clothes.
    slime = np.clip(c.drip_from((0, jaw[1] - 0.105, line - 0.012), 0.022, 0.95) * 1.25, 0, 1) * (1 - full * 0.6) * ~c.keep
    c.colour = mix(c.colour, mix(np.tile(A(0.075, 0.100, 0.012), (len(c.P), 1)), A(0.22, 0.30, 0.04), step(0.5, 0.8, c.mid)), slime * 0.92)
    c.rough = c.rough + (0.16 - c.rough) * slime
    c.height += slime * 0.0012
    c.torn_edges(cloth)


def screamer(c):
    body, cloth = c.is_("body"), c.kind("cloth")
    c.basics()
    c.skin(body, target=0.36, gamma=0.55, grey=0.72, tone=(0.96, 0.98, 1.0), contrast=1.05, bruise=0.75, rot=0.25, veins=0.95, thin=0.8, even=0.35)
    # Empty, wet eye sockets that have been weeping blood.
    tears = np.zeros(len(c.P), np.float32)
    for s in "lr":
        e = c.joint(f"eye_{s}")
        d = np.linalg.norm((c.P - e) / A(1.0, 1.3, 1.1), axis=1)
        hole = body * step(0.030, 0.016, d + (c.small - 0.5) * 0.010)
        c.colour = mix(c.colour, A(0.018, 0.004, 0.004), hole)
        c.colour = mix(c.colour, c.colour * A(0.50, 0.30, 0.34), body * step(0.058, 0.026, d) * (1 - hole) * 0.8)
        c.rough = c.rough + (0.18 - c.rough) * hole
        tears += c.drip_from((e[0], e[1] - 0.012, e[2] - 0.014), 0.010, 0.30, back=0.07) * 0.9
    lips = c.from_lips()
    c.raw(body * step(0.030, 0.004, lips) * 1.0, fibres=(0.35, 1, 1))
    c.cloth(cloth, value=0.46, bends=limbs(c), fold=1.0, worn=0.5)
    gown = c.is_("gown")
    # A small printed pattern, as on hospital gowns.
    u, v = c.x + 0.4 * c.y, c.z
    row = np.floor(v / 0.032)
    dot = np.hypot(((u + (row % 2) * 0.016) % 0.032) - 0.016, (v % 0.032) - 0.016)
    c.colour = mix(c.colour, c.colour * A(0.40, 0.52, 0.66), gown * step(0.0062, 0.0042, dot) * 0.75)
    c.rips(frayed=0.05)
    c.dirt(0.9)
    chin = c.joint("jaw") + A(0, -0.055, -0.105)
    blood = tears + c.drip_from((0, chin[1], chin[2]), 0.052, 0.85) * 1.1 + step(0.045, 0.012, lips) * body * 0.45 * step(0.4, 0.6, c.mid) + c.around(c.rip_distance()) * 0.6 + c.splashes(0.35) + hands(c, 1.0)
    c.bleed(blood, protect=c.brow() * body)
    c.torn_edges(cloth)


def brute(c):
    body, cloth = c.is_("body", "arm"), c.kind("cloth")
    k = c.scale
    c.basics()
    c.skin(body, target=0.17, gamma=0.8, grey=0.35, tone=(1.0, 0.90, 0.78), contrast=1.2, bruise=0.7, veins=0.8, thin=0.4)
    # Skin torn off the shoulders, chest and arms.
    big = c.cloud(0.20 * k, 205, 3)
    high = step(1.45, 1.95, c.z) * 0.20 + step(0.34, 0.62, np.abs(c.x)) * 0.14 + step(0.05, 0.16, c.y) * 0.08
    head = step(2.10, 2.16, c.z) * (np.abs(c.x) < 0.17)
    bare = body * step(0.52, 0.62, big + high) * (1 - head)
    where = c.kind("flesh")
    if where.any():
        from scipy.spatial import cKDTree
        wound = cKDTree(c.P[where][::7]).query(c.P, distance_upper_bound=0.2)[0].clip(0, 0.2)
        bare = np.maximum(bare, body * step(0.11, 0.02, wound))
    c.raw(bare, fibres=(0.30, 0.9, 0.9))
    meat = bare > 0.4
    c.rough[meat] = np.clip(c.rough[meat] + 0.14, 0, 0.8)
    c.colour[meat] = c.colour[meat] * (0.55 + 0.75 * c.mid[meat])[:, None]
    lips = c.from_lips()
    c.raw(body * step(0.022, 0.003, lips), fibres=(0.35, 1, 1))
    c.cloth(cloth, value=0.40, bends=limbs(c), fold=1.2, weave=0.0024)
    # Bands of dull reflective tape round the legs.
    tape = c.is_("trousers") & ((np.abs(c.z - 0.905) < 0.028) | (np.abs(c.z - 0.660) < 0.028))
    c.colour[tape] = A(0.80, 0.80, 0.74) * (0.45 + 0.6 * c.mid[tape])[:, None]
    c.rough[tape] = 0.45
    apron = c.is_("apron")
    c.cloth(apron, value=0.34, fold=0.9, weave=0.0030, worn=0.8, rough=0.7)
    c.rips(frayed=0.05)
    c.dirt(1.1)
    blood = c.drip_from((0, -0.15, 2.19), 0.055, 0.85) + c.around(c.rip_distance()) + c.splashes(0.55) + hands(c, 1.0) + apron * step(0.50, 0.68, c.cloud(0.16, 211)) * 0.9
    c.bleed(blood, protect=c.brow() * body)
    c.rough = np.where(body, np.maximum(c.rough, 0.40 + 0.16 * c.small), c.rough)  # half dry, not varnished
    c.torn_edges(cloth | apron)


def crawler(c):
    skin, cloth = c.kind("skin"), c.kind("cloth")
    c.basics()
    c.skin(skin, target=0.17, gamma=0.9, grey=0.35, tone=(1.0, 0.97, 0.84), contrast=1.15, thin=0.55)
    mouth_of_walker(c)
    # The back is torn open along the spine, and the waist is torn right through.
    back = c.is_("body") * step(0.075, 0.030, np.abs(c.x)) * step(0.03, 0.08, c.y) * step(1.46, 1.38, c.z)
    waist = c.is_("body") * step(1.150, 1.065, c.z)
    c.raw(np.maximum(back, waist), fibres=(1, 1, 0.3))
    c.cloth(cloth, value=0.42, bends=limbs(c), fold=1.0)
    c.rips()
    front = step(0.02, -0.05, c.y) * step(1.35, 1.05, c.z)
    grime = np.clip(front + c.is_("hands") * 0.7, 0, 1) * step(0.30, 0.60, c.mid) * ~c.keep
    c.colour = mix(c.colour, A(0.060, 0.048, 0.034) * (0.7 + 0.6 * c.small)[:, None], grime * 0.7)
    c.dirt(0.8)
    lip = c.joint("jaw") + A(0, -0.085, -0.045)
    blood = c.drip_from(lip, 0.035, 0.35) + step(1.330, 1.080, c.z) * step(0.34, 0.58, c.mid) * (np.abs(c.x) < 0.22) * 0.9 + c.around(c.rip_distance()) + c.splashes(0.55) + hands(c, 0.9)
    c.bleed(blood * ~c.kind("guts", "bone", "flesh"), protect=c.brow() * c.is_("head"))
    c.torn_edges(cloth)


def mouth_of_walker(c, k=1.0, end=""):
    """Teeth and throat of the Walker's own head: they are part of its picture, only brighter and bloodier here."""
    h = c.joint("jaw" + end) + A(0, -0.075, -0.035) * k
    m = c.is_("head" if "head" in c.notes["parts"] else "head" + (end or "_1")) & (np.linalg.norm((c.P - h) / A(1.0, 1.0, 0.95), axis=1) < 0.045 * k)
    c.colour[m] = mix(c.colour[m], c.colour[m] * A(1.0, 0.45, 0.38), step(h[1] - 0.03 * k, h[1] + 0.02 * k, c.y[m]) * 0.8)
    c.rough[m] = np.minimum(c.rough[m], 0.35)


def armoured(c):
    skin, cloth, gear = c.kind("skin"), c.kind("cloth"), c.kind("gear")
    c.basics()
    c.skin(skin, target=0.17, gamma=0.9, grey=0.45, tone=(0.97, 0.98, 0.92), contrast=1.15, thin=0.55)
    mouth_of_walker(c)
    c.cloth(cloth, value=0.52, bends=limbs(c), fold=1.1, weave=0.0020)
    # The borrowed gear keeps its own picture, drained of colour and evenly dark.
    for name, target in (("vest", 0.060), ("helmet", 0.055), ("hood", 0.045)):
        m = c.is_(name)
        if m.any():
            g = np.clip(c.source[m], 0, 1)
            lum = g @ A(0.3, 0.55, 0.15)
            g = mix(g, np.repeat(lum[:, None], 3, 1), 0.65) * (target / max(np.median(lum), 1e-3))
            c.colour[m] = np.clip(g, 0.008, 0.5) * (0.75 + 0.5 * c.mid[m])[:, None]
            c.rough[m] = np.clip(0.35 + 0.5 * c.source_rough[m], 0.35, 0.95)
    vest, helmet = c.is_("vest"), c.is_("helmet")
    for text, m, x0, x1, z0, z1, flip in (("RIOT", vest & (c.y < 0.0), 0.030, 0.135, 1.268, 1.304, 1), ("RIOT", vest & (c.y > 0.08), -0.115, 0.115, 1.270, 1.345, -1), ("RIOT", helmet & (c.y > 0.06), -0.055, 0.055, 1.665, 1.700, -1)):
        x = c.x * flip
        u, v = (x - x0) / (x1 - x0), (c.z - z0) / (z1 - z0)
        inside = m & (u > 0) & (u < 1) & (v > 0) & (v < 1)
        if inside.any():
            sign = lettering(text)
            ink = 1 - sign[((1 - v[inside]) * (sign.shape[0] - 1)).astype(int), (u[inside] * (sign.shape[1] - 1)).astype(int)]
            c.colour[inside] = mix(c.colour[inside], A(0.62, 0.62, 0.58), ink * step(0.22, 0.42, c.small[inside]) * 0.9)
    # Scrapes along the helmet.
    c.colour = mix(c.colour, A(0.17, 0.17, 0.165), helmet * step(0.62, 0.72, c.cloud(0.020, 171, 3, (1, 1, 0.35))) * 0.7)
    glass(c)
    c.rips()
    c.dirt(1.0)
    lip = c.joint("jaw") + A(0, -0.085, -0.045)
    blood = c.drip_from(lip, 0.040, 0.55) + c.around(c.rip_distance()) * (cloth | skin | c.is_("hood")) + c.splashes(0.45) + hands(c, 0.9)
    c.bleed(blood, protect=np.maximum(c.brow() * c.is_("head"), c.brow(0.075, 0.075) * helmet))
    c.torn_edges(cloth | c.is_("hood"))


def lettering(text):
    from PIL import ImageDraw, ImageFont
    font = ImageFont.truetype("arialbd.ttf", 200)
    box = font.getbbox(text)
    image = Image.new("L", (box[2] - box[0] + 20, box[3] - box[1] + 20), 255)
    ImageDraw.Draw(image).text((10 - box[0], 10 - box[1]), text, font=font, fill=0)
    return np.asarray(image, np.float32) / 255


def glass(c):
    """A smashed visor: shards left round the edge, nothing in the middle."""
    from scipy.spatial import cKDTree
    m = c.is_("visor")
    if not m.any():
        return
    rng = np.random.default_rng(31)
    flat = np.stack([np.arctan2(c.x[m], -(c.y[m] + 0.018)) * 0.125, c.z[m]], 1)
    low, high = flat.min(0), flat.max(0)
    hit = np.array([0.012, 1.606])
    spread = rng.normal(0, 1, (260, 2)) * np.array([0.085, 0.060]) + hit  # more, smaller shards near the blow
    seeds = np.vstack([spread, rng.uniform(low, high, (60, 2))])
    d, i = cKDTree(seeds).query(flat, k=2)
    crack = d[:, 1] - d[:, 0]
    centre = np.hypot((seeds[:, 0] - hit[0]) / 1.35, (seeds[:, 1] - hit[1]) / 0.95)
    stays = centre + rng.normal(0, 0.012, len(seeds)) > 0.074
    stays |= seeds[:, 1] > 1.672
    gone = ~stays[i[:, 0]]
    c.solid[m] = np.where(gone, 0.0, 1.0)
    tone = np.tile(A(0.34, 0.39, 0.38), (m.sum(), 1)) * (0.55 + 0.7 * rng.random(len(seeds))[i[:, 0]])[:, None]
    c.colour[m] = mix(tone, A(0.62, 0.66, 0.64), step(0.0016, 0.0004, crack))
    c.rough[m] = np.where(crack < 0.001, 0.7, 0.14)
    c.height[m] = -step(0.0014, 0.0, crack) * 0.0012
    c.thin[m] = 0.3


def bloater(c):
    body, cloth = c.is_("body"), c.kind("cloth")
    c.basics()
    c.skin(body, target=0.165, gamma=0.85, grey=0.42, tone=(1.0, 0.98, 0.74), contrast=1.25, bruise=1.0, rot=1.0, veins=1.0, thin=0.6)
    c.colour = mix(c.colour, c.colour * A(0.50, 0.40, 0.52), body * step(0.52, 0.66, c.cloud(0.14, 261, 3)) * 0.7)
    c.eyes(c.kind("eyes"), white=(0.34, 0.30, 0.19), iris=(0.27, 0.27, 0.21), size=0.42, pupil=0.10, bloodshot=1.0, centres=[c.joint("eye_l"), c.joint("eye_r")])
    for e in ("eye_l", "eye_r"):  # sunken, bruised sockets
        c.colour = mix(c.colour, c.colour * A(0.34, 0.20, 0.22), body * step(0.040, 0.016, np.linalg.norm(c.P - c.joint(e) - A(0, -0.010, 0), axis=1)) * 0.85)
    # The skin has split where it is stretched the most: yellow fat, then meat.
    belly = step(0.44, 0.20, np.linalg.norm((c.P - A(0, -0.10, 1.04)) / A(1.0, 1.2, 1.0), axis=1))
    bulge = np.maximum(belly, step(1.30, 1.42, c.z) * step(0.14, 0.24, np.abs(c.x)) * 0.8) * step(1.56, 1.48, c.z)
    line = np.abs(c.cloud(0.075, 241, 3, (1.0, 1.0, 0.42)) - 0.5)
    where = step(0.40, 0.62, c.cloud(0.20, 245, 2) + 0.22 * belly) * bulge * body
    wide = 0.034 * where
    split = step(1.0, 0.72, line / np.maximum(wide, 1e-5)) * (where > 0.02)
    deep = step(0.62, 0.30, line / np.maximum(wide, 1e-5)) * (where > 0.02)
    red = body * step(2.6, 1.0, line / np.maximum(wide, 1e-5)) * (where > 0.05) * (1 - split)
    c.colour = mix(c.colour, c.colour * A(0.72, 0.34, 0.31), red * 0.8)
    fat = mix(np.tile(A(0.27, 0.185, 0.075), (len(c.P), 1)), A(0.17, 0.065, 0.032), c.small)
    c.colour = mix(c.colour, fat, split * body)
    meat = mix(np.tile(A(0.15, 0.016, 0.012), (len(c.P), 1)), A(0.05, 0.007, 0.006), c.mid)
    c.colour = mix(c.colour, meat, deep * body)
    c.rough = c.rough + (0.20 - c.rough) * split * body
    c.height += body * (red * 0.0012 - split * 0.0030 - deep * 0.0030)
    # Boils: angry red at the foot, yellow at the top.
    for x, y, z_, r in c.notes["boils"]:
        d = np.linalg.norm(c.P - A(x, y, z_), axis=1) / r
        near = body & (d < 2.2)
        c.colour[near] = mix(c.colour[near], c.colour[near] * A(0.80, 0.36, 0.34), step(1.9, 1.0, d[near]) * 0.75)
        c.colour[near] = mix(c.colour[near], A(0.33, 0.27, 0.115), step(0.85, 0.35, d[near]) * 0.8)
        c.rough[near] = c.rough[near] + (0.20 - c.rough[near]) * step(1.2, 0.6, d[near])
    c.cloth(cloth, value=0.44, bends=limbs(c), fold=0.75, worn=0.7)
    straps = c.kind("strap")
    c.cloth(straps, value=0.42, fold=0.2)
    c.rips()
    c.dirt(1.0)
    # Sweat and fluid soaking through the shirt.
    wet = c.is_("vest") * step(0.46, 0.64, c.cloud(0.12, 251))
    c.colour = mix(c.colour, c.colour * A(0.66, 0.58, 0.30), wet * 0.8)
    lip = (0, -0.185, 1.575)
    blood = c.drip_from(lip, 0.040, 0.55) + deep * body * 0.25 + c.around(c.rip_distance()) * 0.8 + c.splashes(0.40) + hands(c, 0.8)
    c.bleed(blood, protect=c.brow() * body)
    c.torn_edges(cloth)


def conductor(c):
    k = c.scale
    coat, trousers, collar, boards = c.is_("coat"), c.is_("trousers"), c.is_("collar"), c.is_("boards")
    crown, band = c.is_("crown"), c.is_("band")
    c.basics()
    c.skin(c.kind("skin"), target=0.155, gamma=0.9, grey=0.55, tone=(0.95, 1.0, 0.86), contrast=1.3, bruise=0.8, rot=0.8, veins=1.0, thin=0.45)
    mouth_of_walker(c, k * 0.87)
    # Heavy navy wool, faded where it is rubbed and black where it is rotten.
    wool = coat | collar | crown | boards
    c.cloth(wool, value=0.060, warm=(0.74, 0.86, 1.32), bends=limbs(c), fold=1.0, weave=0.0024, worn=0.5, rough=0.93)
    c.colour = mix(c.colour, A(0.100, 0.100, 0.098), wool * step(0.56, 0.74, c.cloud(0.10 * k, 301, 4)) * 0.55)
    c.colour = mix(c.colour, A(0.016, 0.017, 0.015), wool * step(0.55, 0.70, c.cloud(0.16 * k, 305, 4)) * 0.75)
    mould = wool * step(0.60, 0.72, c.cloud(0.028 * k, 309, 3)) * step(0.5, 0.64, c.big)
    c.colour = mix(c.colour, A(0.115, 0.130, 0.085) * (0.6 + 0.8 * c.small)[:, None], mould * 0.6)
    c.cloth(trousers, value=0.045, warm=(0.85, 0.90, 1.1), bends=limbs(c), fold=1.2, weave=0.0024)
    c.cloth(band, value=0.085, warm=(1.5, 0.22, 0.17), fold=0.2, weave=0.0024)
    # Gold braid: two rings round each cuff, the edges of the shoulder boards, a line along the coat's opening.
    gold = np.zeros(len(c.P), np.float32)
    for s in "lr":
        a, b = c.joint(f"forearm_{s}"), c.joint(f"hand_{s}")
        d, t = c.segment(a, b)
        long = np.linalg.norm(b - a)
        near = coat & (d < 0.12 * k)
        for at in (0.60, 0.70):
            gold = np.maximum(gold, near * step(0.0085 * k, 0.0060 * k, np.abs(t - at) * long))
    edge = c.x - (0.012 * k + 0.012 * k)
    seam = coat & (c.y < 0.02 * k) & (np.abs(edge) < 0.0022 * k) & (c.z > 0.90 * k) & (c.z < 1.40 * k)
    c.colour[seam] *= 0.30
    c.height[seam] -= 0.002
    if boards.any():
        q = np.abs(np.abs(c.x[boards]) - 0.148 * k)
        gold[boards] = np.maximum(step(0.040 * k, 0.044 * k, q), (np.abs(np.sin(c.x[boards] / k * 260)) < 0.35) * 0.8)
    braid = A(0.33, 0.215, 0.070) * (0.5 + 0.9 * c.small)[:, None]
    c.colour = mix(c.colour, braid, gold * step(0.28, 0.45, c.mid) * 0.95)
    c.rough = c.rough + (0.5 - c.rough) * gold
    # Iron: rusty spikes and chain, and a lamp with its red paint flaking off.
    c.metal(c.is_("spikes"), base=(0.135, 0.120, 0.110), rust=0.75, rough=0.45)
    c.metal(c.is_("cuff_chain", "links"), base=(0.145, 0.140, 0.135), rust=0.55, rough=0.40)
    lamp = c.is_("lamp")
    c.metal(lamp, base=(0.130, 0.125, 0.120), rust=0.65, rough=0.45)
    paint = lamp * step(0.60, 0.52, c.cloud(0.050 * k, 321, 4)) * (c.small * 0.3 + 0.7)
    c.colour = mix(c.colour, A(0.170, 0.018, 0.012) * (0.55 + 0.8 * c.mid)[:, None], paint)
    c.rough = c.rough + (0.38 - c.rough) * paint
    c.height += paint * 0.0010
    # The lens: ribbed red glass, cracked across.
    lens = c.is_("lens")
    middle = c.joint("lens")
    r = np.hypot(c.x - middle[0], c.z - middle[2]) / k
    ring = 0.5 + 0.5 * np.cos(r * 780)
    crack = step(0.020, 0.004, np.abs(c.cloud(0.060 * k, 331, 2) - 0.5))
    glow = mix(np.tile(A(0.62, 0.060, 0.018), (len(c.P), 1)), A(1.0, 0.42, 0.13), step(0.050, 0.0, r)) * (0.45 + 0.55 * ring)[:, None] * (1 - 0.8 * crack)[:, None]
    c.colour = mix(c.colour, glow, lens)
    c.rough = np.where(lens, 0.12, c.rough)
    c.height += lens * ring * 0.0012
    c.keep |= lens
    c.rips(frayed=0.05)
    c.dirt(1.2, colour=(0.085, 0.074, 0.056), legs=0.75)
    wounds = np.full(len(c.P), 1.0)
    for w in c.notes["wounds"]:
        wounds = np.minimum(wounds, np.linalg.norm(c.P - A(*w), axis=1))
    chin = c.joint("jaw") + A(0, -0.085, -0.045) * k * 0.87
    run = np.zeros(len(c.P), np.float32)
    for w in c.notes["wounds"]:
        run = np.maximum(run, c.drip_from(w, 0.018 * k, 0.28 * k, back=0.20) * 0.8)
    blood = c.drip_from(chin, 0.040 * k, 0.55 * k) + c.around(wounds, outer=0.045) + run + c.around(c.rip_distance()) * 0.5 + c.splashes(0.35) + hands(c, 0.8)
    c.bleed(blood * ~lens, protect=np.maximum(c.brow() * c.is_("head"), c.is_("badge", "band") * 0.8))
    c.torn_edges(coat | trousers)


def face_front(c):
    """The bodies of The Hive look in all directions, but paint runs down chins and looks forwards. So each is painted as if
    it stood by itself, looking straight ahead, 10 metres from the next."""
    import re
    turns = np.radians(c.notes["turns"])

    def own(points, i):
        x, y, z = np.moveaxis(np.asarray(points, np.float32), -1, 0)
        a = turns[i]
        return np.stack([np.cos(a) * x + np.sin(a) * y + 10 * (i + 1), np.cos(a) * y - np.sin(a) * x, z], -1).astype(np.float32)

    which = lambda name: int(re.search(r"_(\d+)$", name)[1]) - 1 if re.search(r"_\d+$", name) else None
    for name, part in c.notes["parts"].items():
        i = which(name)
        if i is None:
            continue
        m = c.part == part["id"]
        c.P[m] = own(c.P[m], i)
        part["rips"] = [[kind, [own(v[0], i).tolist(), v[1]]] for kind, v in part["rips"]]
    c.notes["joints"] = {n: own(v, which(n) or 0).tolist() for n, v in c.notes["joints"].items()}
    c.notes["chins"] = [own(v, i).tolist() for i, v in enumerate(c.notes["chins"])]
    c.notes["wounds"] += [[*own(w[:3], i).tolist(), w[3]] for i, w in enumerate(c.notes["wounds"])]
    c.x, c.y, c.z = c.P.T


def hive(c):
    face_front(c)
    mass, cloth = c.kind("mass"), c.kind("cloth")
    c.basics(eyes=False)
    # Ten different deaths: brightness, how grey, tone, bruised, rotten, how wide the pupils are, how bloodshot the eyes, how much blood they have thrown up.
    looks = [(0.175, 0.35, (1.0, 0.97, 0.84), 0.5, 0.5, 0.20, 0.8, 0.45), (0.250, 0.65, (0.96, 0.98, 1.0), 0.9, 0.2, 0.05, 0.4, 0.30), (0.105, 0.45, (1.0, 0.92, 0.70), 0.6, 0.9, 0.12, 1.0, 0.55),
             (0.200, 0.35, (1.0, 0.88, 0.78), 0.7, 0.3, 0.24, 1.0, 0.60), (0.150, 0.55, (0.84, 1.0, 0.78), 0.5, 1.0, 0.02, 0.3, 0.25), (0.085, 0.50, (0.95, 0.95, 0.90), 1.0, 0.7, 0.16, 0.9, 0.50),
             (0.220, 0.40, (1.0, 0.90, 0.80), 0.8, 0.4, 0.04, 0.9, 0.55), (0.120, 0.45, (0.95, 1.0, 0.82), 0.7, 0.9, 0.22, 0.6, 0.35), (0.165, 0.60, (0.94, 0.97, 1.0), 0.9, 0.5, 0.10, 1.0, 0.50), (0.095, 0.40, (1.0, 0.94, 0.76), 0.6, 0.8, 0.03, 0.8, 0.40)]
    ends = [""] + [f"_{i + 1}" for i in range(1, len(looks))]
    brows = np.zeros(len(c.P), np.float32)
    for i, (target, grey, tone, bruise, rot, pupil, bloodshot, _) in enumerate(looks):
        m = c.is_(*(f"{n}_{i + 1}" for n in ("body", "hands", "head", "nape", "throat")))
        c.skin(m, target=target, gamma=0.9, grey=grey, tone=tone, contrast=1.2, bruise=bruise, rot=rot, veins=0.9, thin=0.5)
        mouth_of_walker(c, 1.0, ends[i])
        brows = np.maximum(brows, c.brow(word="word" + ends[i]) * c.is_(f"head_{i + 1}"))
        eyes = [c.joint(e + ends[i]) for e in ("eye_l", "eye_r")]
        c.eyes(c.is_(f"eyes_{i + 1}"), centres=eyes, split=(eyes[0][0] + eyes[1][0]) / 2, pupil=pupil, bloodshot=bloodshot)
    # Two have no skin left on their faces.
    for i in (3, 6):
        w = c.joint(f"word_{i + 1}")
        face = c.is_(f"head_{i + 1}") * step(0.050, 0.075, w[2] - c.z + 0.02 * (c.mid - 0.5) + 0.012) * step(0.02, -0.03, c.y - w[1] - 0.05)
        c.raw(face * 0.9 * (1 - c.brow(word=f"word_{i + 1}")), fibres=(0.6, 1, 0.6))
    # The mass: stretched, blotched skin with blood vessels, torn to the meat where bodies go in.
    n = mass.sum()
    tone = mix(np.tile(A(0.235, 0.150, 0.112), (n, 1)), A(0.150, 0.075, 0.070), step(0.42, 0.62, c.cloud(0.21, 401, 3, where=mass)))
    tone = mix(tone, A(0.220, 0.185, 0.115), step(0.55, 0.70, c.cloud(0.17, 405, 3, where=mass)) * 0.8)
    c.skin(mass, colour=tone, target=0.150, grey=0.25, contrast=1.1, bruise=1.0, rot=0.8, veins=1.0, thin=0.75)
    vein = np.minimum(np.abs(c.cloud(0.085, 411, 3) - 0.5), np.abs(c.cloud(0.045, 415, 3) - 0.5) * 1.6)
    c.colour = mix(c.colour, c.colour * A(0.42, 0.24, 0.34), mass * step(0.024, 0.004, vein) * 0.85)
    c.height += mass * step(0.030, 0.0, vein) * 0.0022
    c.rough = np.where(mass, 0.30 + 0.30 * c.small, c.rough)
    torn = np.zeros(len(c.P), np.float32)
    for x, y, z_, r in c.notes["wounds"]:
        d = np.linalg.norm(c.P - A(x, y, z_), axis=1)
        torn = np.maximum(torn, step(r * 1.65, r * 1.02, d) * mass)
        torn = np.maximum(torn, step(r * 1.22, r * 0.80, d) * c.kind("skin") * 0.9)
    patches = step(0.60, 0.72, c.cloud(0.18, 421, 3)) * mass * 0.95
    c.raw(np.maximum(np.maximum(torn, patches), step(0.26, 0.12, c.z) * mass * 0.7), fibres=(0.7, 0.7, 0.35))
    bends = [(c.joint(f"{b}_{s}_{i}"), 0.13) for i in (2, 4, 7, 9, 10) for b in ("forearm", "arm") for s in "lr"]
    c.cloth(cloth, value=0.46, bends=bends, fold=1.0, worn=0.6)
    c.rips()
    c.dirt(1.1, legs=0.35)
    tips = np.min([np.linalg.norm(c.P - np.array(v, np.float32), axis=1) for n_, v in c.notes["joints"].items() if n_.startswith("grip")], axis=0)
    fingers = step(0.17, 0.05, tips) * step(0.38, 0.54, c.mid * 0.55 + c.small * 0.30 + c.fine * 0.15)
    blood = fingers * 0.9 + c.around(c.rip_distance()) * cloth * 0.8 + c.splashes(0.55) + step(0.30, 0.70, torn) * 0.30
    for chin, look in zip(c.notes["chins"], looks):
        blood = blood + c.drip_from(chin, 0.036, look[7])
    # Three have wept blood.
    for e in ("eye_l_2", "eye_r_2", "eye_l_5", "eye_r_5", "eye_l_9", "eye_r_9"):
        q = c.joint(e)
        blood = blood + c.drip_from((q[0], q[1] - 0.012, q[2] - 0.014), 0.007, 0.20, back=0.05) * 0.9
    c.bleed(blood * ~c.kind("flesh", "guts", "bone"), protect=brows)
    c.torn_edges(cloth)


PAINTERS = {f.__name__: f for f in (runner, spitter, crawler, armoured, bloater, screamer, brute, conductor, hive)}

if __name__ == "__main__":
    for name in sys.argv[1:]:
        canvas = Canvas(name)
        PAINTERS[name](canvas)
        canvas.save()
