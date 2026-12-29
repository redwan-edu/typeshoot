"""Cuts seamless loops out of the recorded movement and packs them for the game.

Usage: python tools/movement/build.py          (after fetch.py; about half a minute)
Output: public/assets/zombies/moves.bin and moves.json, read by src/zombies/moves.ts

Every pose is stored as turns in the room, away from a person standing straight with arms out sideways, so the same
movement fits all zombies that stand on two legs. Walks are straightened out and stay on the spot: `speed` tells how fast
they really went, and the game moves the zombie by as much.
"""
import csv
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from bvh import SOURCE, Recording, about_y, blur, mul, turn  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / "public" / "assets" / "zombies"
FPS = 30
# Our bones, and where each finds its turn. Two names: halfway between them.
BONES = {
    "hips": "Hips", "spine_1": "Chest", "spine_2": ("Chest", "Chest2"), "spine_3": "Chest2", "spine_4": "Chest3", "spine_5": "Chest4",
    "neck_1": ("Chest4", "Neck"), "neck_2": "Neck", "head": "Head",
    **{f"{ours}_{s}": f"{side}{theirs}" for s, side in (("l", "Left"), ("r", "Right")) for ours, theirs in (
        ("shoulder", "Collar"), ("arm", "Shoulder"), ("forearm", "Elbow"), ("hand", "Wrist"), ("thigh", "Hip"), ("shin", "Knee"), ("foot", "Ankle"), ("toes", "Toe"))},
}
# Name in the game: (recording, shortest loop, longest loop in seconds, how many different ones, wanted speed or None for the straightest)
WALKS = {
    "zombie": ("Zombie_FW", 2.4, 6.0, 2, None),
    "drag_l": ("DragLeftLeg_FW", 2.4, 6.0, 1, None),
    "drag_r": ("DragRightLeg_FW", 2.4, 6.0, 1, None),
    "limp_l": ("LimpLeft_FW", 2.4, 6.0, 1, None),
    "limp_r": ("LimpRight_FW", 2.4, 6.0, 1, None),
    "drunk": ("Drunk_FW", 2.2, 5.0, 2, 0.95),
    "bent": ("BentForward_FW", 2.0, 5.0, 1, 0.95),
    "pendulum": ("PendulumHands_FW", 2.4, 6.0, 1, None),
    "swat": ("Swat_FW", 1.8, 5.0, 1, 1.05),
    "march": ("March_FW", 1.8, 5.0, 1, 0.85),
    "stiff": ("Stiff_FW", 2.0, 5.0, 1, None),
    "heavy": ("Heavyset_FW", 1.8, 5.0, 1, 0.95),
    "wide": ("WideLegs_FW", 2.2, 6.0, 1, None),
    "back": ("LeanBack_FW", 2.0, 5.0, 1, None),
    "big": ("BigSteps_FW", 1.6, 5.0, 1, 1.2),
    "swagger": ("SwingShoulders_FW", 1.8, 5.0, 1, 0.8),
    "robot": ("Robot_FW", 1.6, 5.0, 1, None),
    "old": ("Old_FW", 2.0, 6.0, 1, None),
    "rush": ("Rushed_FR", 0.6, 2.6, 1, 2.1),
    "wild": ("WildArms_FR", 0.7, 2.6, 1, 1.8),
    "reel": ("Drunk_FR", 0.8, 2.8, 1, 1.7),
    "wild_legs": ("WildLegs_FR", 0.8, 2.8, 1, 1.25),
    "zombie_run": ("Zombie_FR", 0.9, 3.0, 1, 1.4),
}
STANDS = {
    "zombie_stand": "Zombie_ID", "drunk_stand": "Drunk_ID", "bent_stand": "BentForward_ID", "pendulum_stand": "PendulumHands_ID", "swat_stand": "Swat_ID",
    "stiff_stand": "Stiff_ID", "heavy_stand": "Heavyset_ID", "wide_stand": "WideLegs_ID", "big_stand": "BigSteps_ID", "swagger_stand": "SwingShoulders_ID", "old_stand": "Old_ID",
}
MELT = 0.32  # seconds over which the end of a loop turns into its start


def cuts():
    with open(SOURCE / "Frame_Cuts.csv", newline="") as f:
        return {row["STYLE_NAME"]: row for row in csv.DictReader(f)}


def usable(r, cut):
    """First and last frame of the part that shows the style, without the calibration poses around it."""
    style, kind = r.name.rsplit("_", 1)
    row = cut.get(style, {})
    a, z = row.get(f"{kind}_START"), row.get(f"{kind}_STOP")
    return (int(a), int(z)) if a and z and a.isdigit() and z.isdigit() else (60, len(r.turns) - 60)


def between(a, b, t):
    """Turns part of the way from a to b."""
    b = np.where((a * b).sum(-1, keepdims=True) < 0, -b, b)
    q = a * (1 - t) + b * t
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def straighten(r):
    """The recording as if the person walked straight ahead along +z. Returns turns, places on the spot, and speed."""
    fps, hip = r.fps, r.places[:, 0]
    path = blur(hip[:, [0, 2]], fps * 0.40)
    step = np.gradient(path, axis=0) * fps
    way = np.unwrap(np.arctan2(step[:, 0], step[:, 1]))
    way = blur(way[:, None], fps * 0.30)[:, 0]
    speed = np.linalg.norm(step, axis=1)
    back = about_y(-way)[:, None]
    turns = mul(np.broadcast_to(back, r.turns.shape), r.turns)
    places = turn(back, r.places - np.stack([path[:, 0], 0 * way, path[:, 1]], -1)[:, None])
    return turns, places, speed, np.gradient(way) * fps


def find_loops(r, turns, places, speed, bend, low, high, short, long, count, wanted):
    """The stretches that end most like they began. Curves and changes of pace count against them."""
    fps = r.fps
    limbs = [r.index(n) for n in ("LeftToe", "RightToe", "LeftAnkle", "RightAnkle", "LeftKnee", "RightKnee", "LeftWrist", "RightWrist", "LeftElbow", "RightElbow", "Head", "Chest4", "Hips")]
    weight = np.array([1.6, 1.6, 1.6, 1.6, 1.2, 1.2, 0.7, 0.7, 0.7, 0.7, 1, 1, 1])[:, None]
    shape = (places[:, limbs] * weight).reshape(len(places), -1)
    going = np.gradient(shape, axis=0) * fps * 0.12
    look = np.concatenate([shape, going], 1).astype(np.float32)
    melt = int(MELT * fps)
    sums = {k: np.concatenate([[0], np.cumsum(v)]) for k, v in (("bend", np.abs(bend)), ("speed", speed), ("square", speed ** 2))}
    found = []
    for length in range(int(short * fps), int(long * fps) + 1, 2):
        a = np.arange(low + melt, high - length - 1, 2)
        if len(a) == 0:
            continue
        gap = np.sqrt(((look[a] - look[a + length]) ** 2).sum(1))
        mean = lambda k: (sums[k][a + length] - sums[k][a]) / length
        pace = mean("speed")
        uneven = np.sqrt(np.maximum(0, mean("square") - pace ** 2)) / np.maximum(pace, 0.2)
        cost = gap + 0.55 * mean("bend") + 0.5 * uneven - 0.05 * np.minimum(length / fps, 4)
        cost += 1.6 * np.abs(pace - wanted) / wanted if wanted else 0.4 * np.maximum(0, 0.45 - pace) / 0.45
        k = np.argsort(cost)[:40]
        found += [(cost[i], a[i], length, gap[i], pace[i], np.degrees(mean("bend")[i])) for i in k]
    found.sort()
    chosen = []
    for f in found:
        if all(f[1] + f[2] < g[1] or f[1] > g[1] + g[2] for g in chosen):
            chosen.append(f)
        if len(chosen) == count:
            break
    return chosen


def cut_loop(turns, hips, a, length, melt):
    """One round of a loop. Its last moments turn into what came just before its start."""
    t = np.zeros(length)
    t[length - melt:] = (np.arange(melt) + 1) / (melt + 1)
    t = (t * t * (3 - 2 * t))
    index = np.arange(a, a + length)
    before = np.maximum(index - length, 0)
    return between(turns[index], turns[before], t[:, None, None]), hips[index] * (1 - t)[:, None] + hips[before] * t[:, None]


def pack(name, r, turns, hips, speed):
    """Resamples a loop to the game's rate and finds when each foot carries weight."""
    length = len(turns)
    frames = max(2, round(length / r.fps * FPS))
    at = np.arange(frames) * length / frames
    i, t = np.floor(at).astype(int), (at % 1)
    turns = between(turns[i], turns[(i + 1) % length], t[:, None, None])
    hips = hips[i] * (1 - t)[:, None] + hips[(i + 1) % length] * t[:, None]
    # Where the feet are while the body moves on at a steady pace.
    seconds = length / r.fps
    places = np.zeros((frames, len(r.names), 3))
    for j, p in enumerate(r.parent):
        places[:, j] = hips if p < 0 else places[:, p] + turn(turns[:, p], r.offset[j])
    planted = []
    for side in ("Left", "Right"):
        ankle, ball = r.index(f"{side}Ankle"), r.index(f"{side}Toe")
        heel = places[:, ankle] + turn(turns[:, ankle], np.array([0, -0.10, -0.045]))
        lowest = np.where((heel[:, 1] < places[:, ball, 1])[:, None], heel, places[:, ball])
        points = np.stack([heel, places[:, ball]])
        moved = (np.roll(points, -1, 1) - np.roll(points, 1, 1)) * frames / seconds / 2
        pace = np.where(heel[:, 1] < places[:, ball, 1], np.hypot(moved[0, :, 0], moved[0, :, 2] + speed), np.hypot(moved[1, :, 0], moved[1, :, 2] + speed))
        floor = np.percentile(lowest[:, 1], 12)
        down = (lowest[:, 1] < floor + 0.030) & (pace < max(0.30, 0.42 * speed))
        # No single-frame gaps or touches.
        for _ in range(2):
            down = (down & (np.roll(down, 1) | np.roll(down, -1))) | (np.roll(down, 1) & np.roll(down, -1))
        planted.append(down)
    bones = []
    for source in BONES.values():
        if isinstance(source, tuple):
            bones.append(between(turns[:, r.index(source[0])], turns[:, r.index(source[1])], 0.5))
        else:
            bones.append(turns[:, r.index(source)])
    bones = np.stack(bones, 1)
    for f in range(1, frames):
        flip = (bones[f] * bones[f - 1]).sum(-1) < 0
        bones[f][flip] *= -1
    leg = -r.offset[r.index("LeftKnee")][1] - r.offset[r.index("LeftAnkle")][1]
    stand = leg + 0.0970 + 0.0129 - 0.0  # height of the hips when standing straight
    shift = hips - np.array([0, stand, 0])
    return {"name": name, "frames": frames, "seconds": round(seconds, 4), "speed": round(float(speed) / leg, 4)}, bones, shift / leg, np.stack(planted, 1)


def walk(job):
    name, (file, short, long, count, wanted) = job
    r = Recording(file)
    turns, places, speed, bend = straighten(r)
    low, high = usable(r, cuts())
    made = []
    for i, (cost, a, length, gap, pace, curve) in enumerate(find_loops(r, turns, places, speed, bend, low, high, short, long, count, wanted)):
        hips = places[:, 0].copy()
        ahead = np.cumsum(speed - pace) / r.fps  # going faster or slower than on average
        hips[:, 2] += ahead - np.interp(np.arange(len(ahead)), [a, a + length], [ahead[a], ahead[a + length]])
        loop, shift = cut_loop(turns, hips, a, length, int(MELT * r.fps))
        shift[:, [0, 2]] -= shift[:, [0, 2]].mean(0)
        key = name if count == 1 else f"{name}_{i + 1}"
        made.append(pack(key, r, loop, shift, pace))
        print(f"{key:12s} {file:18s} at {a / r.fps:6.1f} s, {length / r.fps:4.1f} s long, {pace:4.2f} m/s, bends {curve:4.1f} deg/s, seam {gap:4.2f}, planted {made[-1][3].mean(0).round(2)}", flush=True)
    return made


def stand(job):
    """The calmest stretch of standing about."""
    name, file = job
    r = Recording(file)
    low, high = usable(r, cuts())
    hip = r.places[:, 0]
    pace = np.linalg.norm(np.gradient(blur(hip[:, [0, 2]], r.fps * 0.3), axis=0), axis=1) * r.fps
    facing = turn(r.turns[:, 0], np.array([0, 0, 1.0]))
    way = blur(np.unwrap(np.arctan2(facing[:, 0], facing[:, 2]))[:, None], r.fps * 1.0)[:, 0]
    back = about_y(-way)[:, None]
    turns = mul(np.broadcast_to(back, r.turns.shape), r.turns)
    spot = blur(hip[:, [0, 2]], r.fps * 3.0)
    places = turn(back, r.places - np.stack([spot[:, 0], 0 * way, spot[:, 1]], -1)[:, None])
    calm = np.where(pace > 0.12, 5.0, pace)
    (cost, a, length, gap, *_), = find_loops(r, turns, places, calm, np.gradient(way) * r.fps, low, high, 4.0, 8.0, 1, None)
    loop, shift = cut_loop(turns, places[:, 0], a, length, int(MELT * 2 * r.fps))
    shift[:, [0, 2]] -= shift[:, [0, 2]].mean(0)
    made = pack(name, r, loop, shift, 0.0)
    made[3][:] = True
    print(f"{name:14s} {file:18s} at {a / r.fps:6.1f} s, {length / r.fps:4.1f} s long, seam {gap:4.2f}, moves {pace[a:a + length].max():.2f} m/s", flush=True)
    return [made]


def main():
    with ProcessPoolExecutor(6) as pool:
        made = [m for group in list(pool.map(walk, WALKS.items())) + list(pool.map(stand, STANDS.items())) for m in group]
    # Turns as three numbers: the fourth follows, because their squares add up to 1.
    chunks, about = [], []
    at = 0
    for info, bones, shift, planted in made:
        q = np.where(bones[..., 3:] < 0, -bones, bones)[..., :3]
        rows = np.concatenate([np.round(q.reshape(len(q), -1) * 32767), np.round(shift * 16384), planted @ np.array([[1], [2]])], 1).astype("<i2")
        about.append({**info, "at": at})
        chunks.append(rows.tobytes())
        at += rows.size
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "moves.bin").write_bytes(b"".join(chunks))
    (OUT / "moves.json").write_text(json.dumps({"fps": FPS, "bones": list(BONES), "clips": about}))
    print(f"{len(about)} movements, {at * 2 / 1e3:.0f} KB")


if __name__ == "__main__":
    main()
