"""Where the Walker's clothes are ripped. Used both when shaping (to keep the skin underneath) and when painting.

Each rip is (always open?, kind, numbers). Rips that are not always open only show on outfits that ask for them.
  ball   centre, radii            a round hole
  slash  x0, z0, x1, z1, half width   a cut across the front
  end    point, direction, 0      everything past a point is ripped away
"""
import numpy as np

RIPS = {
    "jacket": [
        (True, "ball", ((-0.262, 0.035, 1.300), (0.050, 0.075, 0.062))),
        (True, "ball", ((0.330, 0.140, 1.185), (0.045, 0.050, 0.055))),
        (True, "slash", (-0.205, 1.262, -0.075, 1.175, 0.0065)),
        (True, "slash", (-0.200, 1.228, -0.085, 1.145, 0.0085)),
        (True, "slash", (-0.185, 1.196, -0.095, 1.122, 0.0055)),
        (True, "ball", ((-0.135, 0.160, 0.840), (0.050, 0.090, 0.060))),
        (True, "ball", ((0.175, -0.080, 0.840), (0.040, 0.090, 0.035))),
        (True, "ball", ((0.500, 0.100, 0.955), (0.055, 0.090, 0.040))),
    ],
    "shirt": [
        (True, "ball", ((-0.262, 0.035, 1.295), (0.026, 0.060, 0.034))),
        (True, "slash", (-0.170, 1.204, -0.115, 1.166, 0.0030)),
        (False, "ball", ((0.045, -0.110, 1.150), (0.095, 0.110, 0.105))),
        (False, "end", ((-0.335, 0.060, 1.165), (-0.55, 0.0, -0.83))),
    ],
    "trousers": [
        (True, "ball", ((-0.128, -0.075, 0.485), (0.050, 0.070, 0.052))),
        (True, "slash", (0.095, 0.690, 0.175, 0.640, 0.0070)),
        (False, "end", ((0.120, 0.030, 0.300), (0.30, 0.0, -1.0))),
    ],
}


def distance(layer, p, always):
    """Metres from each point to the nearest rip of the Walker's `layer`: below 0 is inside the hole."""
    return gap([(kind, v) for open_, kind, v in RIPS.get(layer, []) if open_ == always], p)


def gap(rips, p):
    """Metres from each point to the nearest of these rips, each written as (kind, numbers)."""
    best = np.full(p.shape[:-1], 1.0)
    for kind, v in rips:
        if kind == "ball":
            c, r = np.array(v[0]), np.array(v[1])
            d = (np.linalg.norm((p - c) / r, axis=-1) - 1) * r.min()
        elif kind == "slash":
            a, b = np.array(v[0:2]), np.array(v[2:4])
            q = p[..., [0, 2]]
            t = np.clip(((q - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
            thin = v[4] * (0.25 + 0.75 * np.sin(np.pi * np.clip(t, 0.02, 0.98)))
            d = np.linalg.norm(q - (a + t[..., None] * (b - a)), axis=-1) - thin
            d = np.where(p[..., 1] < 0.03, d, 1.0)
        else:
            c, n = np.array(v[0]), np.array(v[1])
            d = -((p - c) @ (n / np.linalg.norm(n)))
            d = np.where(np.sign(p[..., 0]) == np.sign(c[0]), d, 1.0)
        best = np.minimum(best, d)
    return best
