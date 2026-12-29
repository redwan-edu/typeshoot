"""The score: composed here, played by real instruments.

Every note is a recording from two public domain libraries by Versilian Studios, VSCO 2 CE and VCSL (see CREDITS.md).
They are tuned, stretched, placed in a hall and mixed into loops that run side by side: the game turns them up and down.

    python -I tools/score/compose.py [name ...]

reads assets-source/score and writes public/assets/score.
"""
import sys
from fractions import Fraction
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, resample_poly, sosfilt, sosfiltfilt

ROOT = Path(__file__).resolve().parents[2]
SOURCE, OUT = ROOT / 'assets-source/score', ROOT / 'public/assets/score'
RATE = 32000
# 76 beats per minute, on a whole number of samples: a loop never drifts away from its neighbours.
BEAT = 25264
BAR = BEAT * 4
# Every file goes on a little past both ends of the loop, because MP3 shifts the sound by a fraction of a second.
MARGIN = RATE // 2
LUFS = {'menu': -23, 'bed': -25, 'tension': -24, 'danger': -19.5, 'sniper': -24, 'blaster': -22, 'pistol': -20.5, 'conductor': -19.5, 'hive': -19.5, 'arrives': -17}
rng = np.random.default_rng(76)
files = {p.stem: p for p in SOURCE.rglob('*.wav')}

# Keys of the piano: 60 is the middle C, 38 the D that everything stands on.
TUNED = {
    'BKCtbss_SusNV_A1_v1_rr1': 45, 'BKCtbss_SusNV_D1_v1_rr1': 38, 'BKCtbss_SusNV_D1_v3_rr1': 38, 'BKCtbss_SusNV_G0_v1_rr1': 31,
    'BKCtbss_Trem_C1_v2_rr1': 36, 'BKCtbss_Trem_E1_v2_rr1': 40,
    'Tuba3_sus_A#0_v2_rr1_Mid': 34, 'Tuba3_sus_D#1_v1_rr1_Mid': 39, 'Tuba3_sus_D2_v2_rr1_Mid': 50,
    'tenortbn_sus_D2_v2_1': 50, 'tenortbn_sus_D2_v3_1': 50, 'tenortbn_sus_F1_v2_1': 41,
    'UR1_C1_pp_RR1': 24, 'UR1_C2_mf_RR1': 36, 'UR1_C2_pp_RR1': 36, 'UR1_G1_mf_RR1': 31, 'UR1_G1_pp_RR1': 31,
    'Violas_trem_A3_v1_rr1': 69, 'Violas_trem_D3_v1_rr1': 62, 'Violas_trem_F3_v1_rr1': 65,
    'VlnEns_Trem_A3_v1': 69, 'VlnEns_Trem_D5_v1': 86, 'VlnEns_Trem_D5_v2': 86, 'VlnEns_Trem_E4_v1': 76, 'VlnEns_Trem_G4_v1': 79,
    'VlnEns_susVib_D3_v1': 62, 'VlnEns_susVib_D5_v1': 86,
    'spic_A2_v2_RR1': 57, 'spic_D2_v1_RR1': 50, 'spic_D2_v1_RR2': 50, 'spic_D2_v2_RR1': 50, 'spic_D2_v2_RR2': 50, 'spic_F2_v2_RR1': 53,
    'susvib_A2_v1_1': 57, 'susvib_D2_v1_1': 50, 'susvib_D4_v1_1': 74, 'susvib_F2_v1_1': 53, 'susvib_G1_v1_1': 43,
    'trem_A2_v1_1': 57, 'trem_D2_v1_1': 50, 'trem_D2_v2_1': 50, 'trem_F2_v1_1': 53,
    'BowedPsaltery_C5_Main_LongBow_rr1': 84, 'BowedPsaltery_D4_Main_LongBow_rr1': 74, 'BowedPsaltery_D5_Main_LongBow_rr2': 86,
    'chimes_A#3_pp_rr1': 70, 'chimes_D3_pp_rr3': 62, 'chimes_D4_p_rr1': 74,
    'glass1_D#4_Slow_1_Main': 75, 'glass2_F#4_Slow_1_Main': 78, 'glass3_A#4_Slow_1_Main': 82, 'glass4_D5_Slow_2_Main': 86,
}

# Drums and gongs have a pitch as well, if a rough one. Their strongest tone, in Hertz.
RINGS = {
    'BDrumNew_hit_v3_rr1_Sum': 83.9, 'BDrumNew_hit_v3_rr2_Sum': 83.8, 'BDrumNew_hit_v5_rr1_Sum': 86.4, 'BDrumNew_hit_v7_rr1_Sum': 87.4,
    'Timpani1_Hit_v3_rr3_Sum': 89.9, 'Timpani1_Hit_v3_rr4_Sum': 90.0, 'Timpani3_Roll_v3_rr1_Sum': 133.0,
    'BrakeDrum1_Bowed_rr2_Mid': 1047.5, 'BrakeDrum2_Bowed_rr1_Mid': 1053.3, 'gong_f': 141.0, 'gong_mf': 140.2, 'gong_p': 143.6,
}


def level(x, seconds):
    """How loud it is around each moment."""
    n = int(seconds * RATE)
    total = np.concatenate([[0], np.cumsum((x ** 2).mean(1))])
    at = np.arange(len(x))
    return np.sqrt((total[np.minimum(at + n // 2, len(x))] - total[np.maximum(at - n // 2, 0)]) / n)


def hz(key):
    return 440 * 2 ** ((key - 69) / 12)


def in_tune(x, rate, key):
    """How many semitones a recording is off its key. Looks up to a semitone to each side of it."""
    m = x.mean(1)
    n = min(len(m), rate * 3)
    start = min(int(np.argmax(level(x, 0.25))), len(m) - n)
    spectrum = np.abs(np.fft.rfft(m[start:start + n] * np.hanning(n), n * 4))
    steps = np.linspace(-1, 1, 401)
    freqs = np.arange(len(spectrum)) * rate / (n * 4)
    found = sum(np.interp(hz(key + steps) * k, freqs, spectrum) / k for k in (1, 2, 3, 4))
    return float(steps[np.argmax(found)])


cache = {}


def play(name, key=None, slow=1.0):
    """A recording at another pitch, as if the tape ran faster. All of them are equally loud."""
    code = (name, key, slow)
    if code in cache:
        return cache[code]
    if (name, 'raw') not in cache:
        x, rate = sf.read(files[name], always_2d=True)
        x = x[:, :2] if x.shape[1] > 1 else np.repeat(x, 2, 1)
        x = sosfilt(butter(2, 24, 'high', fs=rate, output='sos'), x, axis=0)
        off = in_tune(x, rate, TUNED[name]) if name in TUNED else 0.0
        cache[name, 'raw'] = (x, rate, off)
    x, rate, off = cache[name, 'raw']
    pitch = slow if key is None else hz(key) / RINGS[name] if name in RINGS else 2 ** ((key - TUNED[name] - off) / 12)
    ratio = Fraction(RATE / rate / pitch).limit_denominator(600)
    y = resample_poly(x, ratio.numerator, ratio.denominator, axis=0)
    y = y / (level(y, 0.2).max() + 1e-9) * 0.2
    cache[code] = y
    return y


def fade(n):
    return 0.5 - 0.5 * np.cos(np.pi * np.arange(n) / max(1, n))


def held(name, key, beats, attack=0.4, release=1.2, swell=None):
    """A long note: the recording is laid over itself until it lasts long enough. `swell` are loudnesses spread over the note."""
    x = play(name, key)
    m = level(x, 0.25)
    good = np.flatnonzero(m > m.max() * 0.45)
    a, b = good[0], good[-1]
    x = x[a:b]
    need = int(beats * BEAT + release * RATE)
    over = min(int(1.1 * RATE), len(x) // 3)
    out = np.zeros((need + len(x), 2))
    at, first = 0, True
    while at < need:
        part = x.copy()
        # Equal power where two takes meet.
        part[-over:] *= np.sqrt(1 - fade(over))[:, None]
        if not first:
            part[:over] *= np.sqrt(fade(over))[:, None]
        out[at:at + len(part)] += part
        at += len(part) - over
        first = False
    out = out[:need]
    n = int(attack * RATE)
    out[:n] *= fade(n)[:, None]
    n = int(release * RATE)
    out[-n:] *= (1 - fade(n))[:, None]
    if swell:
        out *= np.interp(np.arange(need), np.linspace(0, need, len(swell)), swell)[:, None]
    return out


def hit(name, key=None, long=None, slow=1.0):
    x = play(name, key, slow).copy()
    if long is not None:
        n = min(len(x), int(long * RATE))
        x = x[:n]
        x[-n // 2:] *= (1 - fade(len(x[-n // 2:])))[:, None]
    return x


def slide(x, semitones):
    """Lets the pitch slide by so many semitones from beginning to end."""
    speed = 2 ** (np.linspace(0, semitones, len(x)) / 12)
    where = np.cumsum(speed) - 1
    where = where[where < len(x) - 1]
    return np.stack([np.interp(where, np.arange(len(x)), x[:, i]) for i in (0, 1)], 1)


def cut(x, kind, freq):
    return sosfiltfilt(butter(2, freq, kind, fs=RATE, output='sos'), x, axis=0)


def hall(seconds, dark):
    """The echo of a long tiled tunnel: noise that dies away, the high tones first."""
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    noise = np.random.default_rng(5).normal(size=(n, 2))
    low = cut(noise, 'low', dark) * np.exp(-6.2 * t / seconds)[:, None]
    high = cut(noise, 'high', dark) * np.exp(-6.2 * t / (seconds * 0.38))[:, None] * 0.5
    x = np.concatenate([np.zeros((int(0.028 * RATE), 2)), low + high])
    x[:int(0.05 * RATE)] *= 0.4
    return x / np.sqrt((x ** 2).sum(0).mean())


HALL = hall(4.2, 1800)


class Piece:
    """A loop. What rings on past its end is heard at its beginning, so it has no seam."""

    def __init__(self, bars):
        self.n = bars * BAR
        self.dry, self.wet = np.zeros((self.n, 2)), np.zeros((self.n, 2))

    def add(self, sound, beat, gain=1.0, pan=0.0, far=0.35):
        left, right = np.cos((pan + 1) * np.pi / 4) * 1.414, np.sin((pan + 1) * np.pi / 4) * 1.414
        sound = sound * [gain * left, gain * right]
        start = int(round(beat * BEAT)) % self.n
        for bus, share in ((self.dry, 1 - far * 0.6), (self.wet, far)):
            at, rest = start, sound * share
            while len(rest):
                part = rest[:self.n - at]
                bus[at:at + len(part)] += part
                rest, at = rest[len(part):], 0

    def mix(self):
        spectrum = np.fft.rfft(self.wet, axis=0) * np.fft.rfft(HALL[:self.n], self.n, axis=0)
        x = self.dry + np.fft.irfft(spectrum, self.n, axis=0)
        # The lowest tones belong in the middle, or small speakers lose them.
        ring = np.concatenate([x[-RATE:], x, x[:RATE]])
        side = (ring[:, 0] - ring[:, 1]) / 2
        side = cut(side[:, None], 'high', 110)[:, 0]
        mid = ring.mean(1)
        x = np.stack([mid + side, mid - side], 1)
        return cut(x, 'high', 30)[RATE:-RATE]


# --- The pieces. All in D minor over a D that never moves. Two bars each: D minor, B flat, E flat, and back by way of A.

def bed():
    """Always there: basses you feel more than hear, cellos that never quite agree, glass, and iron far away."""
    p = Piece(16)
    for bar in range(0, 16, 4):
        p.add(held('BKCtbss_SusNV_D1_v3_rr1', 38, 16.5, 2.2, 3, [0.6, 1, 0.7, 0.9]), bar * 4, 0.75, 0, 0.3)
        p.add(cut(held('BKCtbss_SusNV_D1_v1_rr1', 26, 16.5, 2.5, 3), 'low', 160), bar * 4, 0.55, 0, 0.15)
    for start in (0, 32):
        late = start > 0
        chords = [((50, 57), 0), ((46, 53), 8), ((51, 58 if late else 55), 16), ((50, 53), 24), ((45, 49 if late else 52), 28)]
        for keys, beat in chords:
            long = 8.5 if beat < 24 else 4.4
            for i, key in enumerate(keys):
                name = 'susvib_G1_v1_1' if key < 48 else 'susvib_D2_v1_1' if key < 52 else 'susvib_F2_v1_1' if key < 55 else 'susvib_A2_v1_1'
                p.add(held(name, key, long, 1.8, 2.4, [0.25, 0.9, 0.5]), start + beat, 0.4, -0.35 + 0.7 * i, 0.55)
    for beat, name, key, pan in ((6, 'glass4_D5_Slow_2_Main', 86, 0.6), (18, 'glass1_D#4_Slow_1_Main', 75, -0.6), (27, 'glass3_A#4_Slow_1_Main', 81, 0.4), (38, 'glass2_F#4_Slow_1_Main', 77, -0.5), (49, 'glass1_D#4_Slow_1_Main', 75, 0.6), (58, 'glass3_A#4_Slow_1_Main', 82, -0.3)):
        p.add(held(name, key, 6, 1.6, 3.2, [0.2, 1, 0.3]), beat, 0.15, pan, 0.9)
    p.add(hit('gong_p', 50), 0, 0.55, 0.1, 0.5)
    p.add(hit('gong_p', 45), 32, 0.45, -0.2, 0.5)
    p.add(hit('gong_scrape_mf', slow=0.7), 21, 0.3, -0.7, 0.8)
    p.add(hit('BrakeDrum1_Bowed_rr2_Mid', 69), 11, 0.13, 0.8, 1)
    p.add(hit('BrakeDrum2_Bowed_rr1_Mid', 70), 45, 0.12, -0.8, 1)
    p.add(hit('susCymb1_bow_13', slow=0.8), 28, 0.16, 0.5, 0.8)
    p.add(hit('susCymb1_bow_20', slow=0.7), 59, 0.14, -0.5, 0.8)
    for beat, name, key in ((0, 'UR1_C1_pp_RR1', 26), (16, 'UR1_G1_pp_RR1', 27), (32, 'UR1_C1_pp_RR1', 26), (48, 'UR1_G1_pp_RR1', 27), (60, 'UR1_G1_pp_RR1', 33)):
        p.add(hit(name, key), beat, 0.55, 0, 0.6)
    p.add(hit('chimes_A#3_pp_rr1', 69), 52, 0.2, 0.7, 1)
    return p


def tension():
    """They come closer: bows that tremble, chord by chord, and lean forward every two bars."""
    p = Piece(8)
    chords = [(0, 8, (65, 69, 74)), (8, 8, (65, 70, 74)), (16, 8, (63, 70, 75)), (24, 4, (65, 69, 74)), (28, 4, (64, 67, 73))]
    for beat, long, keys in chords:
        for i, key in enumerate(keys):
            name = 'Violas_trem_D3_v1_rr1' if key < 65 else 'Violas_trem_F3_v1_rr1' if key < 68 else 'Violas_trem_A3_v1_rr1' if key < 71 else 'VlnEns_Trem_E4_v1'
            p.add(held(name, key, long + 0.2, 0.7, 0.8, [0.35, 0.7, 1.15]), beat, 0.5 if i < 2 else 0.34, (-0.45, 0.35, -0.15)[i], 0.45)
    for beat, key in ((0, 50), (8, 50), (16, 51), (24, 50), (28, 49)):
        p.add(held('trem_D2_v1_1', key, 8.2 if beat < 24 else 4.2, 0.5, 0.8, [0.5, 1.1]), beat, 0.55, 0.3, 0.35)
    # High above, one tone that is always wrong.
    p.add(held('VlnEns_susVib_D5_v1', 87, 7, 2.5, 1.5, [0.1, 0.6, 1]), 17, 0.17, -0.4, 0.7)
    p.add(held('VlnEns_susVib_D5_v1', 85, 4, 1.2, 1, [0.4, 1]), 28, 0.15, 0.4, 0.7)
    p.add(hit('susCymb1_cresc_4s'), 26.6, 0.28, 0.2, 0.5)
    for beat in range(0, 32, 2):
        p.add(hit(('spic_D2_v1_RR1', 'spic_D2_v1_RR2')[beat // 2 % 2], (50, 50, 46, 46, 51, 51, 50, 45)[beat // 4]), beat + 1.5, 0.3, 0.35, 0.35)
    return p


def drum(p, beat, gain, hard=False, pan=0.0, key=38):
    p.add(hit('BDrumNew_hit_v7_rr1_Sum' if hard else 'BDrumNew_hit_v5_rr1_Sum', key), beat, gain, pan, 0.3)


def danger():
    """Surrounded: big drums, low brass, and violins at the top of their voice."""
    p = Piece(8)
    for bar in range(8):
        for i, at in enumerate((0, 1.5, 3)):
            drum(p, bar * 4 + at, (0.95, 0.6, 0.7)[i], i == 0)
        if bar % 2:
            for i, at in enumerate((2.25, 2.5, 3.5, 3.75)):
                drum(p, bar * 4 + at, 0.28 + 0.08 * i, False, 0.4 - 0.25 * i, (45, 45, 43, 41)[i])
        p.add(hit('Timpani1_Hit_v3_rr3_Sum', (38, 38, 41, 41, 39, 39, 38, 33)[bar]), bar * 4, 0.45, -0.3, 0.4)
    brass = [(0, 38, 50, 53), (8, 34, 50, 53), (16, 39, 51, 55), (24, 38, 50, 53), (28, 33, 49, 52)]
    for beat, low, mid, high in brass:
        long = 5 if beat < 24 else 3
        p.add(held('Tuba3_sus_A#0_v2_rr1_Mid' if low < 37 else 'Tuba3_sus_D#1_v1_rr1_Mid', low, long, 0.08, 1.4, [1.2, 0.8, 1, 0.5]), beat, 0.7, -0.1, 0.4)
        p.add(held('tenortbn_sus_D2_v3_1', mid, long, 0.1, 1.4, [1, 0.7, 1, 0.5]), beat, 0.5, -0.4, 0.45)
        p.add(held('tenortbn_sus_D2_v2_1', high, long, 0.14, 1.4, [0.9, 0.7, 1, 0.5]), beat, 0.4, 0.4, 0.45)
    for beat, key in ((0, 86), (8, 86), (16, 87), (24, 86), (28, 85)):
        long = 8 if beat < 24 else 4
        p.add(held('VlnEns_Trem_D5_v2', key, long, 0.6, 0.6, [0.3, 0.7, 1]), beat, 0.3, 0.45, 0.5)
        p.add(held('VlnEns_Trem_G4_v1', key - 5 if key != 85 else 82, long, 0.6, 0.6, [0.3, 0.7, 1]), beat, 0.26, -0.45, 0.5)
    for beat, key in ((0, 38), (8, 38), (16, 39), (24, 38), (28, 37)):
        p.add(held('BKCtbss_Trem_C1_v2_rr1', key, 8.1 if beat < 24 else 4.1, 0.2, 0.6), beat, 0.4, 0, 0.25)
    roll = hit('Timpani3_Roll_v3_rr1_Sum', 45, 4.7)
    p.add(roll * np.linspace(0.1, 1.2, len(roll))[:, None], 26, 0.4, 0.2, 0.4)
    p.add(hit('susCymb1_cresc_7.5s'), 22.6, 0.42, -0.2, 0.4)
    return p


def tick(p, beat, gain, pan):
    """A clock: only the wood of the bow on the string."""
    x = cut(hit('spic_D2_v1_RR1', 74, 0.05), 'high', 1400)
    p.add(x, beat, gain, pan, 0.5)


def sniper():
    """Hold your breath: a heart, a clock, and a tune with too few notes."""
    p = Piece(8)
    for beat in range(0, 32, 2):
        p.add(cut(hit('BDrumNew_hit_v3_rr1_Sum', 38), 'low', 750), beat, 0.85, 0, 0.2)
        p.add(cut(hit('BDrumNew_hit_v3_rr2_Sum', 38), 'low', 750), beat + 0.42, 0.55, 0, 0.2)
    for i in range(32):
        tick(p, i + 0.5, 0.5 if i % 2 else 0.36, 0.5 if i % 2 else -0.5)
    tune = [(2, 81, 2), (5, 77, 3), (11, 76, 1.5), (12.5, 74, 3), (18, 79, 2), (20.5, 75, 3), (26, 74, 1.5), (28, 73, 3)]
    for i, (beat, key, long) in enumerate(tune):
        p.add(held('BowedPsaltery_D4_Main_LongBow_rr1' if key < 80 else 'BowedPsaltery_C5_Main_LongBow_rr1', key, long, 0.12, 1.6, [0.7, 1, 0.4]), beat, 0.3, -0.3 if i % 2 else 0.3, 0.9)
    for beat, key in ((0, 38), (7, 45), (8, 34), (15, 41), (16, 39), (23, 46), (24, 38), (28, 33)):
        p.add(hit('UR1_C2_mf_RR1' if key > 33 else 'UR1_G1_mf_RR1', key), beat, 0.5 if beat % 8 == 0 else 0.3, -0.1, 0.55)
    return p


ROOTS = (50, 50, 46, 46, 51, 51, 50, 45)
THIRDS = (3, 3, 4, 4, 4, 4, 3, 4)


def bow(p, beat, key, gain, pan, far, step):
    name = 'spic_A2_v2_RR1' if key > 55 else 'spic_F2_v2_RR1' if key == 53 else ('spic_D2_v2_RR1', 'spic_D2_v2_RR2')[step % 2]
    p.add(hit(name, key, 0.5), beat, gain, pan, far)


def blaster():
    """The machine: cellos that saw sixteenths without a rest, thrown back and forth by the walls."""
    p = Piece(8)
    figure = (0, 12, 0, 7, 12, 0, 'third', 0, 12, 0, 7, 0, 'high', 0, 7, 12)
    for bar in range(8):
        for s, up in enumerate(figure):
            key = ROOTS[bar] + (THIRDS[bar] if up == 'third' else 12 + THIRDS[bar] if up == 'high' else up)
            beat = bar * 4 + s / 4
            loud = (0.62 if s % 4 == 0 else 0.4 if s % 4 == 2 else 0.3) * (1 + 0.12 * rng.normal())
            bow(p, beat, key, loud, -0.35 if s % 2 else 0.35, 0.3, s)
            if s % 4 == 0 or up == 'high':
                for echo in (1, 2):
                    bow(p, beat + 0.75 * echo, key, loud * 0.34 ** echo * 1.4, (-0.8, 0.8)[echo - 1], 0.6, s)
        for s in (0, 2, 3, 5, 6):
            p.add(hit('BKCtbss_Trem_C1_v2_rr1', ROOTS[bar] - 12, 0.28), bar * 4 + s / 2 + 0.25, 0.42, 0, 0.15)
        drum(p, bar * 4, 0.55)
        drum(p, bar * 4 + 2.75, 0.32)
        for s in range(8):
            tick(p, bar * 4 + s / 2 + 0.25, 0.4, 0.6 if s % 2 else -0.6)
    p.add(hit('susCymb1_cresc_4s'), 27.2, 0.24, 0.3, 0.5)
    return p


def pistol():
    """Run: drums at twice the speed, and basses that push."""
    p = Piece(8)
    for bar in range(8):
        for s, gain in ((0, 0.8), (3, 0.45), (5, 0.5), (8, 0.7), (11, 0.42), (13, 0.55)):
            drum(p, bar * 4 + s / 4, gain, s == 0)
        # In place of a snare: a drum an octave higher, with bows on top.
        for s in (2, 6, 10, 14):
            drum(p, bar * 4 + s / 4, 0.42, True, 0.15, 50)
            p.add(cut(hit('spic_A2_v2_RR1', 69, 0.12), 'high', 700), bar * 4 + s / 4, 0.3, 0.15, 0.4)
        fill = bar % 4 == 3
        riff = (0, 0, 12, 0, 3, 0, 1, 0, 0, 0, 12, 0, 6 if fill else 3, 5 if fill else 0, 3 if fill else 1, 1 if fill else 0)
        for s, up in enumerate(riff):
            bow(p, bar * 4 + s / 4, ROOTS[bar] - 12 + up + 12 * (s % 2 == 0 and up == 0), 0.55 if s % 4 == 0 else 0.36, 0.3 if s % 2 else -0.3, 0.2, s)
        for s in range(8):
            p.add(hit('BKCtbss_Trem_E1_v2_rr1', ROOTS[bar] - 12, 0.22), bar * 4 + s / 2, 0.45, 0, 0.12)
        if fill:
            for i in range(6):
                drum(p, bar * 4 + 2.5 + i / 4, 0.3 + 0.06 * i, False, 0.6 - 0.24 * i, (50, 50, 46, 46, 45, 41)[i])
    p.add(hit('susCymb1_scrape_1'), 0, 0.3, 0.5, 0.5)
    p.add(hit('susCymb1_cresc_4s'), 27.2, 0.32, -0.3, 0.4)
    return p


def conductor():
    """The train that can't be stopped: axles over the joints, brakes that scream, two notes of brass, and a bell."""
    p = Piece(8)
    for bar in range(8):
        for start in (0, 2):
            for at, gain in ((0, 0.75), (0.5, 0.5)):
                drum(p, bar * 4 + start + at, gain * (1 if start == 0 else 0.8), start + at == 0)
                p.add(hit('Timpani1_Hit_v3_rr4_Sum', 38 if start == 0 else 45), bar * 4 + start + at, gain * 0.4, -0.3, 0.3)
        for s in range(16):
            if s % 4 != 3:
                bow(p, bar * 4 + s / 4, 38 + (1 if bar in (2, 3, 5, 7) else 0) + (12 if s % 4 == 1 else 0), 0.42 if s % 4 == 0 else 0.28, 0.35 if s % 2 else -0.35, 0.25, s)
    # D, E flat: it comes closer.
    motif = [(0, 38, 3), (4, 38, 1), (5.5, 39, 2), (8, 39, 3.5), (12, 39, 1), (13.5, 41, 2), (16, 38, 3), (20, 39, 1), (21.5, 42, 2), (24, 41, 3.5), (28, 39, 3.5)]
    for beat, key, long in motif:
        p.add(held('Tuba3_sus_D#1_v1_rr1_Mid', key, long, 0.06, 0.6, [1.2, 0.9, 0.7]), beat, 0.75, -0.15, 0.35)
        p.add(held('tenortbn_sus_F1_v2_1', key, long, 0.06, 0.6, [1.2, 0.9, 0.7]), beat, 0.5, 0.35, 0.4)
        p.add(held('tenortbn_sus_D2_v3_1', key + 13, long, 0.1, 0.6, [0.6, 1, 0.6]), beat, 0.26, -0.45, 0.45)
    for beat, name, key in ((3, 'chimes_D4_p_rr1', 74), (11, 'chimes_A#3_pp_rr1', 68), (19, 'chimes_D4_p_rr1', 74), (27, 'chimes_A#3_pp_rr1', 68)):
        p.add(hit(name, key), beat, 0.42, 0.5, 0.7)
    for beat, name, key, pan in ((6, 'BrakeDrum1_Bowed_rr2_Mid', 81, -0.7), (14.5, 'BrakeDrum2_Bowed_rr1_Mid', 82, 0.7), (22, 'BrakeDrum1_Bowed_rr2_Mid', 77, 0.6), (29, 'BrakeDrum2_Bowed_rr1_Mid', 86, -0.6)):
        p.add(hit(name, key), beat, 0.17, pan, 0.8)
    p.add(hit('gong_mf', 45), 0, 0.4, 0, 0.4)
    return p


def hive():
    """Six throats and no agreement: neighbouring tones that swell one after another, slides, and drums out of step."""
    p = Piece(8)
    voices = [('VlnEns_Trem_A3_v1', 68, -0.9), ('VlnEns_Trem_A3_v1', 69, 0.9), ('VlnEns_Trem_E4_v1', 74, -0.5), ('VlnEns_Trem_E4_v1', 75, 0.5), ('Violas_trem_D3_v1_rr1', 62, -0.2), ('Violas_trem_D3_v1_rr1', 63, 0.2)]
    for i, (name, key, pan) in enumerate(voices):
        for start in range(0, 32, 8):
            step = (0, 1, -1, 2)[start // 8]
            p.add(held(name, key + step, 6, 1.1, 1.2, [0.15, 1.1, 0.2]), start + i * 1.33, 0.42, pan, 0.45)
    for beat, key, by, pan in ((2, 57, 5, -0.6), (10, 62, -8, 0.6), (18, 57, 7, 0.4), (25, 65, -12, -0.4)):
        p.add(slide(held('susvib_A2_v1_1', key, 5, 0.6, 1.4, [0.3, 1, 0.8]), by), beat, 0.4, pan, 0.6)
    # Threes against fours.
    for bar in range(8):
        for i, at in enumerate((0, 0.75, 1.5, 2.25, 3, 3.5)):
            drum(p, bar * 4 + at, 0.85 if i == 0 else 0.42 + 0.1 * (i % 2), i == 0, (-0.35, 0.35)[i % 2])
        for s in range(16):
            if (s * 5 + bar) % 3:
                bow(p, bar * 4 + s / 4, 38 + (s % 3 == 1) + 6 * (s % 8 == 7), 0.34, (-0.6, 0, 0.6)[s % 3], 0.3, s)
        low = (38, 38, 37, 37, 38, 38, 41, 40)[bar]
        p.add(held('Tuba3_sus_D#1_v1_rr1_Mid', low, 2.4, 0.05, 0.7, [1.2, 0.8, 1]), bar * 4, 0.6, 0, 0.35)
        p.add(held('tenortbn_sus_D2_v3_1', low + (18 if bar % 2 else 13), 1.6, 0.05, 0.7, [1.2, 0.8]), bar * 4 + 2.25, 0.38, 0.4 if bar % 2 else -0.4, 0.45)
    p.add(hit('gong_scrape_mf'), 15, 0.5, 0.5, 0.6)
    p.add(hit('gong_scrape_mf', slow=0.75), 30, 0.45, -0.5, 0.6)
    p.add(hit('gong_mf', 50), 0, 0.5, 0, 0.4)
    p.add(hit('susCymb1_cresc_7.5s'), 22.6, 0.4, 0.3, 0.4)
    return p


def menu():
    """The empty station at night: one long tone, and a tune that somebody once whistled here."""
    p = Piece(16)
    for bar, low in ((0, 38), (4, 34), (8, 31), (12, 33)):
        p.add(held('BKCtbss_SusNV_D1_v1_rr1' if low > 33 else 'BKCtbss_SusNV_G0_v1_rr1', low, 16.5, 2.5, 3, [0.5, 1, 0.6]), bar * 4, 0.65 if low > 33 else 0.42, 0, 0.35)
        for i, up in enumerate(((12, 19), (12, 19), (12, 15), (12, 16))[bar // 4]):
            p.add(held('susvib_G1_v1_1' if low + up < 48 else 'susvib_D2_v1_1', low + up, 15, 3, 3.5, [0.2, 0.9, 0.7, 0.2]), bar * 4 + i * 1.5, 0.36, -0.4 + 0.8 * i, 0.6)
        p.add(hit('UR1_C2_pp_RR1' if low > 33 else 'UR1_G1_pp_RR1', low), bar * 4, 0.5, 0, 0.7)
    tune = [(2, 74, 1.5), (3.5, 77, 1), (4.5, 76, 1.5), (6, 69, 4), (18, 74, 1.5), (19.5, 72, 1), (20.5, 70, 5), (34, 67, 1.5), (35.5, 70, 1), (36.5, 69, 1.5), (38, 62, 5), (50, 64, 1.5), (51.5, 67, 1), (52.5, 69, 1.5), (54, 73, 5)]
    for i, (beat, key, long) in enumerate(tune):
        p.add(held('BowedPsaltery_D4_Main_LongBow_rr1', key, long, 0.18, 1.8, [0.6, 1, 0.5]), beat, 0.27, 0.25, 0.95)
    for beat, key, name, pan in ((10, 81, 'glass3_A#4_Slow_1_Main', -0.6), (26, 77, 'glass2_F#4_Slow_1_Main', 0.6), (43, 79, 'glass2_F#4_Slow_1_Main', -0.5), (59, 76, 'glass1_D#4_Slow_1_Main', 0.5)):
        p.add(held(name, key, 5, 1.8, 3.4, [0.2, 1, 0.3]), beat, 0.14, pan, 0.95)
    p.add(hit('gong_p', 50), 0, 0.35, 0, 0.6)
    p.add(hit('chimes_D3_pp_rr3', 62), 30, 0.2, -0.6, 1)
    p.add(hit('BrakeDrum2_Bowed_rr1_Mid', 69), 46, 0.08, 0.7, 1)
    return p


def arrives():
    """A master comes: once, and not a loop."""
    p = Piece(4)
    drum(p, 0, 1.1, True)
    p.add(hit('gong_f', 45), 0, 0.7, 0, 0.35)
    p.add(hit('gong_mf', 38), 0, 0.5, 0, 0.35)
    for name, key, pan in (('Tuba3_sus_A#0_v2_rr1_Mid', 26, 0), ('Tuba3_sus_D#1_v1_rr1_Mid', 38, -0.3), ('tenortbn_sus_F1_v2_1', 44, 0.4), ('tenortbn_sus_D2_v3_1', 51, -0.5)):
        p.add(held(name, key, 3.4, 0.03, 2, [1.3, 0.7, 0.9, 0.3]), 0, 0.55, pan, 0.45)
    p.add(held('trem_D2_v2_1', 50, 4, 0.05, 2, [1, 0.4]), 0, 0.4, 0.3, 0.4)
    p.add(slide(held('VlnEns_Trem_D5_v2', 86, 4, 0.05, 2.4, [1, 0.5]), -7), 0, 0.32, -0.3, 0.6)
    drum(p, 0.42, 0.6, True)
    return p


# --- Loudness, as radio stations measure it (ITU-R BS.1770).

def loudness(x):
    from scipy.signal import bilinear, lfilter
    f0, gain, q = 1681.974, 3.99984, 0.7071752
    k, vh = np.tan(np.pi * f0 / RATE), 10 ** (gain / 20)
    vb = vh ** 0.4996667
    a0 = 1 + k / q + k * k
    x = lfilter([(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0], [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0], x, axis=0)
    k = np.tan(np.pi * 38.13547 / RATE)
    q = 0.5003270
    a0 = 1 + k / q + k * k
    x = lfilter([1, -2, 1], [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0], x, axis=0)
    size, step = int(0.4 * RATE), int(0.1 * RATE)
    power = np.array([(x[i:i + size] ** 2).mean(0).sum() for i in range(0, len(x) - size, step)])
    level = -0.691 + 10 * np.log10(power + 1e-12)
    loud = power[level > -70]
    loud = loud[-0.691 + 10 * np.log10(loud) > -0.691 + 10 * np.log10(loud.mean()) - 10]
    return float(-0.691 + 10 * np.log10(loud.mean()))


def soften(x, most=0.82):
    """Rounds off the peaks that would be cut."""
    knee = most * 0.7
    over = np.abs(x) > knee
    y = x.copy()
    y[over] = np.sign(x[over]) * (knee + (most - knee) * np.tanh((np.abs(x[over]) - knee) / (most - knee)))
    return y


PIECES = {f.__name__: f for f in (menu, bed, tension, danger, sniper, blaster, pistol, conductor, hive, arrives)}


def main(names, keep=None):
    OUT.mkdir(parents=True, exist_ok=True)
    for name in names or PIECES:
        x = PIECES[name]().mix()
        x = soften(x * 10 ** ((LUFS[name] - loudness(x)) / 20))
        if keep:
            sf.write(Path(keep) / f'{name}.wav', x, RATE, subtype='FLOAT')
        if name == 'arrives':
            n = int(1.5 * RATE)
            x[-n:] *= (1 - fade(n))[:, None]
        else:
            x = np.concatenate([x[-MARGIN:], x, x[:MARGIN]])
        path = OUT / f'{name}.mp3'
        sf.write(path, x, RATE, format='MP3', subtype='MPEG_LAYER_III', bitrate_mode='VARIABLE', compression_level=0.45)
        print(f'{name:10s} {len(x) / RATE:5.1f} s  {path.stat().st_size / 1024:5.0f} KB  {loudness(x):6.1f} LUFS  peak {np.abs(x).max():.2f}', flush=True)


if __name__ == '__main__':
    args = sys.argv[1:]
    keep = args.pop(0)[7:] if args and args[0].startswith('--keep=') else None
    main(args, keep)
