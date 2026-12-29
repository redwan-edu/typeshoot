/** Right, up and back, seen from your eye. Metres, or radians for turns. */
type Three = readonly [number, number, number];

export const WEAPON_KINDS = ['sniper', 'blaster', 'pistol'] as const;
export type WeaponKind = (typeof WEAPON_KINDS)[number];

export interface WeaponSpec {
  name: string;
  size: number;
  /** Where the fist that holds it rests, and how the weapon is turned there. */
  hip: Three;
  turn: Three;
  /** Where it comes from when you draw it: added to the place and turn above. */
  from: { at: Three; turn: Three };
  /** Seconds to draw it. */
  draw: number;
  /** How hard a shot throws your view about. 1 is normal. */
  kick: number;
  /** Height of what you see with Ctrl and Alt, in degrees. */
  focus: number;
  /** How far a shot throws it back, how fast the muzzle climbs, twists aside, swings and calms down. `final` is for the last letter. */
  recoil: { back: number; rise: number; twist: number; beats: number; calm: number; final: number };
  /**
   * What leaves the muzzle with every letter: one heavy slug of light, a burst of short laser bolts, or a bullet.
   * Red, green and blue, thickness and length in metres, metres per second, how many pieces, the seconds between them,
   * and how far apart they land.
   */
  shot: { kind: 'slug' | 'bolts' | 'bullet'; colour: Three; width: number; length: number; speed: number; burst: number; every: number; spread: number };
  /** With Ctrl and Alt: distance from your eye to the sight, and how much larger than life the gun is drawn. */
  sight: { distance: number; enlarge: number };
  /** How far it turns towards the crosshair, as a share of GUN.maxYaw and GUN.maxPitch. Beyond that only the beam bends. */
  turns: number;
  /** Loaded with a magazine full of cartridges instead of a power cell. */
  magazine: boolean;
  /** Has a real scope: you look through a lens. */
  lens: boolean;
  /** Heat added by a shot. */
  heat: number;
  /** The point it turns around, seen from the fist: your shoulder for a rifle, your wrists for a pistol. */
  pivot: Three;
  /**
   * After this many shots, and a finished word, both hands reload it. `palm` and `fingers` are the ways the left hand
   * faces while it pushes the new power cell or magazine in, `tilt` is how the right hand turns the gun for it.
   */
  reload: { shots: number; seconds: number; palm: Three; fingers: Three; at: Three; tilt: Three };
}

/** All three kill in the same way: a finished word is a dead zombie. */
export const WEAPONS: Record<WeaponKind, WeaponSpec> = {
  sniper: {
    name: 'Sniper rifle', size: 0.92, hip: [0.15, -0.225, -0.1], turn: [0, 0, 0], from: { at: [0.05, -0.5, 0.12], turn: [-0.9, 0.2, 0.3] }, draw: 0.5, kick: 1.5, focus: 22,
    recoil: { back: 0.075, rise: 0.85, twist: 0.8, beats: 2.7, calm: 0.52, final: 3 },
    shot: { kind: 'slug', colour: [4.6, 3.4, 12], width: 0.075, length: 1.5, speed: 150, burst: 1, every: 0, spread: 0 }, sight: { distance: 0.1, enlarge: 3.1 }, magazine: false, lens: true, turns: 0.62, heat: 0.14,
    pivot: [0, 0.03, 0.24], reload: { shots: 14, seconds: 1.3, palm: [1, 0.15, 0], fingers: [0.1, 0.35, -1], at: [-0.03, 0.03, -0.05], tilt: [0.16, -0.14, -0.42] },
  },
  blaster: {
    name: 'Laser rifle', size: 0.92, hip: [0.155, -0.262, -0.11], turn: [0, 0, 0], from: { at: [0.06, -0.5, 0.12], turn: [-0.85, 0.2, 0.3] }, draw: 0.42, kick: 1.1, focus: 46,
    recoil: { back: 0.062, rise: 0.95, twist: 0.9, beats: 3.1, calm: 0.5, final: 2.6 },
    shot: { kind: 'bolts', colour: [13, 2, 0.9], width: 0.042, length: 0.9, speed: 95, burst: 3, every: 0.042, spread: 0.05 }, sight: { distance: 0.21, enlarge: 1.3 }, magazine: false, lens: false, turns: 0.68, heat: 0.07,
    pivot: [0, 0.03, 0.22], reload: { shots: 18, seconds: 1.2, palm: [1, 0.1, 0], fingers: [0.1, 0.4, -1], at: [-0.03, 0.04, -0.03], tilt: [0.16, -0.16, -0.42] },
  },
  pistol: {
    name: 'Pistol', size: 1, hip: [0.12, -0.215, -0.26], turn: [0, 0, 0], from: { at: [0.12, -0.38, 0.12], turn: [-1.1, 0, 0.4] }, draw: 0.28, kick: 0.8, focus: 46,
    recoil: { back: 0.042, rise: 1.75, twist: 1.35, beats: 4.4, calm: 0.42, final: 2.4 },
    shot: { kind: 'bullet', colour: [9, 5.4, 2], width: 0.016, length: 0.6, speed: 260, burst: 1, every: 0, spread: 0 }, sight: { distance: 0.48, enlarge: 2.4 }, magazine: true, lens: false, turns: 1, heat: 0.08,
    pivot: [0, 0, 0], reload: { shots: 22, seconds: 1, palm: [0.1, 1, 0], fingers: [0.55, 0.1, -1], at: [-0.01, 0.07, 0.04], tilt: [0.42, 0.12, -0.35] },
  },
};

/** The hole in the eyepiece of the scope, in metres: its radius, and how far it lies behind the rubber. Must match tools/arsenal.py. */
const EYEPIECE = { radius: 0.0185, deep: 0.0077 };
const { size, sight } = WEAPONS.sniper;
/** Radius of the lens on screen, as a share of the height of the window. */
export const LENS = ((EYEPIECE.radius * size) / (sight.distance + EYEPIECE.deep * size)) * sight.enlarge * (0.5 / Math.tan((35 * Math.PI) / 180));
