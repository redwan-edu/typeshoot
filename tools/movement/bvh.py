"""Reads recorded movement (BVH files) into numpy arrays."""
import math
from pathlib import Path

import numpy as np

SOURCE = Path(__file__).resolve().parents[2] / "assets-source" / "movement"


def turn_of(yaw, pitch, roll):
    """Quaternions (x, y, z, w) from the angles in a BVH file: first about y, then x, then z."""
    cy, sy, cx, sx, cz, sz = (f(a / 2) for a in (yaw, pitch, roll) for f in (np.cos, np.sin))
    qy = np.stack([0 * sy, sy, 0 * sy, cy], -1)
    qx = np.stack([sx, 0 * sx, 0 * sx, cx], -1)
    qz = np.stack([0 * sz, 0 * sz, sz, cz], -1)
    return mul(mul(qy, qx), qz)


def mul(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0)
    bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


def turn(q, v):
    """Turns points by quaternions."""
    u, w = q[..., :3], q[..., 3:]
    t = 2 * np.cross(u, v)
    return v + w * t + np.cross(u, t)


def about_y(angle):
    return np.stack([0 * angle, np.sin(angle / 2), 0 * angle, np.cos(angle / 2)], -1)


class Recording:
    """names, parent, offset: the skeleton. turns: [frame, joint, xyzw] in the room. places: [frame, joint, xyz] in metres.
    y is up. The person faces +z when nothing is turned, with the left hand towards +x."""

    def __init__(self, name):
        head, motion = (SOURCE / f"{name}.bvh").read_text().split("MOTION")
        self.name, self.names, self.parent, offsets, stack, ends = name, [], [], [], [], {}
        for line in head.split("\n"):
            word = line.split()
            if not word:
                continue
            if word[0] in ("ROOT", "JOINT"):
                self.parent.append(stack[-1] if stack else -1)
                self.names.append(word[1])
                current = len(self.names) - 1
            elif word[0] == "End":
                current = None
            elif word[0] == "{":
                stack.append(current)
            elif word[0] == "}":
                stack.pop()
            elif word[0] == "OFFSET":
                at = [float(x) / 100 for x in word[1:]]
                if current is None:
                    ends[stack[-2]] = at
                else:
                    offsets.append(at)
            elif word[0] == "CHANNELS":
                assert " ".join(word[-3:]) == "Yrotation Xrotation Zrotation", line
        self.offset, self.ends = np.array(offsets), ends
        lines = motion.strip().split("\n")
        self.fps = round(1 / float(lines[1].split()[-1]))
        data = np.array(" ".join(lines[2:]).split(), np.float64).reshape(len(lines) - 2, -1)
        angles = np.radians(data[:, 3:].reshape(len(data), -1, 3))
        local = turn_of(angles[..., 0], angles[..., 1], angles[..., 2])
        self.turns, self.places = np.empty_like(local), np.empty((*local.shape[:2], 3))
        for j, p in enumerate(self.parent):
            if p < 0:
                self.turns[:, j], self.places[:, j] = local[:, j], data[:, :3] / 100
            else:
                self.turns[:, j] = mul(self.turns[:, p], local[:, j])
                self.places[:, j] = self.places[:, p] + turn(self.turns[:, p], self.offset[j])

    def index(self, name):
        return self.names.index(name)


def blur(x, sigma):
    """Smooths along time. `sigma` is in frames."""
    r = int(3 * sigma)
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    padded = np.concatenate([np.repeat(x[:1], r, 0), x, np.repeat(x[-1:], r, 0)])
    return np.apply_along_axis(lambda c: np.convolve(c, k / k.sum(), "valid"), 0, padded)
