import { WEAPONS, type WeaponKind } from '../config/weapons';
import { smooth } from './motion';

/** Right, up and back, in metres or radians. */
export type Three = readonly [number, number, number];

/** Places for the left hand: on the gun, on its magazine, at your belt, on the bolt, or a finger on one of two switches. */
export type Station = 'hold' | 'magazine' | 'belt' | 'bolt' | 'eject' | 'reset';

/** What you hear, and what the parts of the gun do at that moment. */
export type Mark =
  /** The catch or switch is pressed, the old magazine is out, the new one is in. */
  | 'release' | 'out' | 'in'
  /** The bolt is at its rear end, and at the front again. */
  | 'back' | 'forward'
  /** The last switch: everything comes back to life. */
  | 'reset';

/** Values at certain moments. In between they change smoothly. */
export type Track = readonly (readonly [time: number, value: number])[];

export interface ReloadScript {
  /** How the gun moves: added to its place, and turned up, to the left, and over to the left. */
  readonly gun: readonly { readonly t: number; readonly at: Three; readonly turn: Three }[];
  /** The left hand sets out at `t` and arrives `takes` seconds later. On the way it swings out by `arc`, seen from your eye. */
  readonly hand: readonly { readonly t: number; readonly takes: number; readonly to: Station; readonly arc?: Three }[];
  /** How far the magazine is out of the gun while the hand guides it, in metres. */
  readonly out: Track;
  /** The old magazine falls from here on, and from `fresh` on a new one is in your hand. `flies` is its speed, `spins` how it turns. */
  readonly drops: number;
  readonly flies: Three;
  readonly spins: Three;
  readonly fresh: number;
  /** The thumb on your right hand lifts, 0 to 1, and presses, below 0. */
  readonly thumb?: Track;
  /** The bolt: turned up (0 to 1) and pulled back (metres). */
  readonly lift?: Track;
  readonly pull?: Track;
  /** The laser rifle: how far the lid is open, the switches are pressed, and the finger is from the switch, in metres. */
  readonly lid?: Track;
  readonly press?: Track;
  readonly tap?: Track;
  readonly away?: Track;
  /** How far the lenses have glided out and back, and the bar of light is full again. */
  readonly lenses?: Track;
  readonly charge?: Track;
  readonly marks: readonly (readonly [time: number, mark: Mark])[];
  /** From here on your eye may go back to the sight. */
  readonly ready: number;
  /** The gun can shoot again. In the game all of it runs faster, until it takes as long as WEAPONS says. */
  readonly ends: number;
}

const HOME = { at: [0, 0, 0], turn: [0, 0, 0] } as const;

/** What you see during a reload, in seconds of its own. Each ends a little before the gun can shoot again. */
export const RELOADS: Record<WeaponKind, ReloadScript> = {
  // The heavy rifle drops from your eye and leans over. A box magazine out, a new one in, then the bolt.
  sniper: {
    gun: [
      { t: 0, ...HOME },
      { t: 0.16, at: [0.005, -0.03, 0.01], turn: [-0.05, 0.02, -0.12] },
      { t: 0.42, at: [-0.035, 0.085, -0.06], turn: [0.2, -0.06, -0.72] },
      { t: 0.56, at: [-0.035, 0.083, -0.06], turn: [0.19, -0.06, -0.74] },
      { t: 0.74, at: [-0.03, 0.1, -0.055], turn: [0.24, -0.05, -0.68] },
      { t: 1.05, at: [-0.03, 0.088, -0.055], turn: [0.21, -0.07, -0.76] },
      { t: 1.4, at: [-0.035, 0.084, -0.06], turn: [0.2, -0.06, -0.74] },
      { t: 1.56, at: [-0.03, 0.105, -0.055], turn: [0.25, -0.05, -0.68] },
      { t: 1.78, at: [-0.03, 0.06, -0.05], turn: [0.13, -0.12, -0.34] },
      { t: 2.0, at: [-0.03, 0.05, -0.05], turn: [0.1, -0.16, -0.22] },
      { t: 2.2, at: [-0.026, 0.044, -0.025], turn: [0.13, -0.17, -0.2] },
      { t: 2.38, at: [-0.03, 0.046, -0.058], turn: [0.08, -0.15, -0.22] },
      { t: 2.62, at: [-0.008, 0.012, -0.015], turn: [0.03, -0.03, -0.04] },
      { t: 2.82, ...HOME },
    ],
    hand: [
      { t: 0.08, takes: 0.36, to: 'magazine', arc: [-0.03, -0.05, 0.02] },
      { t: 0.8, takes: 0.26, to: 'belt' },
      { t: 1.08, takes: 0.32, to: 'magazine', arc: [-0.03, 0, 0] },
      { t: 1.62, takes: 0.32, to: 'bolt', arc: [-0.09, 0.02, 0.03] },
      { t: 2.44, takes: 0.32, to: 'hold', arc: [-0.05, -0.02, 0] },
    ],
    out: [[0.54, 0], [0.62, 0.014], [0.8, 0.15], [1.1, 0.15], [1.4, 0.13], [1.47, 0.092], [1.6, 0]],
    drops: 0.8, flies: [-0.55, -0.5, 0.1], spins: [2.5, 1.2, 4], fresh: 1.05,
    lift: [[1.95, 0], [2.03, 1], [2.36, 1], [2.43, 0]],
    pull: [[2.04, 0], [2.17, 0.056], [2.22, 0.056], [2.34, 0]],
    marks: [[0.53, 'release'], [0.6, 'out'], [1.59, 'in'], [2.17, 'back'], [2.34, 'forward']],
    ready: 2.5, ends: 2.9,
  },
  // A switch throws the cell out and opens the lid over the glowing vents. A new cell, green light, and one tap wakes it up.
  blaster: {
    gun: [
      { t: 0, ...HOME },
      { t: 0.14, at: [0, -0.02, 0.01], turn: [-0.04, 0, 0.06] },
      { t: 0.36, at: [-0.13, 0.05, -0.17], turn: [0.1, -0.6, 0.1] },
      { t: 0.47, at: [-0.125, 0.06, -0.165], turn: [0.13, -0.56, 0.02] },
      { t: 0.85, at: [-0.13, 0.048, -0.17], turn: [0.09, -0.62, 0.1] },
      { t: 1.26, at: [-0.13, 0.05, -0.17], turn: [0.1, -0.6, 0.09] },
      { t: 1.42, at: [-0.11, 0.043, -0.17], turn: [0.09, -0.56, -0.02] },
      { t: 1.66, at: [-0.12, 0.045, -0.15], turn: [0.07, -0.54, 0.08] },
      { t: 1.9, at: [-0.12, 0.043, -0.15], turn: [0.06, -0.52, 0.08] },
      { t: 2.0, at: [-0.114, 0.04, -0.145], turn: [0.05, -0.49, 0.05] },
      { t: 2.25, at: [-0.06, 0.028, -0.05], turn: [0.04, -0.26, 0.03] },
      { t: 2.5, at: [0, -0.006, 0], turn: [-0.015, 0.01, -0.01] },
      { t: 2.62, ...HOME },
    ],
    hand: [
      { t: 0.05, takes: 0.27, to: 'eject', arc: [-0.05, 0.01, 0.02] },
      { t: 0.47, takes: 0.3, to: 'belt', arc: [-0.05, 0, 0] },
      { t: 0.84, takes: 0.36, to: 'magazine', arc: [-0.04, 0.03, 0] },
      { t: 1.46, takes: 0.32, to: 'reset', arc: [-0.05, 0.03, 0.01] },
      { t: 1.98, takes: 0.34, to: 'hold', arc: [-0.04, -0.02, 0] },
    ],
    out: [[0.84, 0.13], [1.22, 0.1], [1.29, 0.075], [1.42, 0]],
    drops: 0.41, flies: [-1.15, 1.2, 0.35], spins: [3, 5, 7], fresh: 0.8,
    lid: [[0.41, 0], [0.55, 1.12], [0.62, 1], [1.93, 1], [2.05, 0]],
    press: [[0.32, 0], [0.38, 1], [0.44, 1], [0.52, 0]],
    tap: [[1.82, 0], [1.89, 1], [1.95, 1], [2.02, 0]],
    away: [[0.3, 0.02], [0.38, 0], [0.45, 0], [0.55, 0.03], [1.74, 0.028], [1.89, 0], [1.96, 0], [2.06, 0.03]],
    lenses: [[1.92, 0], [2.1, 1], [2.28, -0.6], [2.48, 0]],
    charge: [[1.92, 0], [2.02, 0.12], [2.5, 1]],
    marks: [[0.39, 'release'], [0.42, 'out'], [1.41, 'in'], [1.9, 'reset']],
    ready: 2.3, ends: 2.7,
  },
  // Tilted sideways, the magazine drops by itself. A new one goes straight up into the grip, and you are ready again.
  pistol: {
    gun: [
      { t: 0, ...HOME },
      { t: 0.17, at: [-0.07, 0.14, -0.03], turn: [0.45, 0.16, -0.95] },
      { t: 0.3, at: [-0.072, 0.15, -0.025], turn: [0.5, 0.18, -0.9] },
      { t: 0.52, at: [-0.07, 0.14, -0.03], turn: [0.46, 0.16, -0.86] },
      { t: 0.63, at: [-0.066, 0.158, -0.025], turn: [0.52, 0.16, -0.76] },
      { t: 0.74, at: [-0.05, 0.11, -0.02], turn: [0.36, 0.1, -0.52] },
      { t: 0.96, at: [0, -0.006, -0.012], turn: [-0.05, 0, 0.07] },
      { t: 1.12, ...HOME },
    ],
    hand: [
      { t: 0.03, takes: 0.2, to: 'belt' },
      { t: 0.26, takes: 0.26, to: 'magazine' },
      { t: 0.72, takes: 0.26, to: 'hold', arc: [-0.03, -0.01, 0] },
    ],
    out: [[0.26, 0.17], [0.5, 0.13], [0.54, 0.11], [0.64, 0]],
    drops: 0.14, flies: [0, 0, 0], spins: [1, 0.6, 1.6], fresh: 0.24,
    thumb: [[0.03, 0], [0.09, 0.45], [0.13, -0.12], [0.18, -0.12], [0.28, 0]],
    marks: [[0.13, 'release'], [0.15, 'out'], [0.64, 'in']],
    ready: 0.85, ends: 1.3,
  },
};

/** The value of a track at this moment. */
export function along(track: Track | undefined, t: number, otherwise = 0): number {
  if (!track) return otherwise;
  let before = track[0]!;
  if (t <= before[0]) return before[1];
  for (const next of track) {
    if (t < next[0]) return before[1] + (next[1] - before[1]) * smooth(before[0], next[0], t);
    before = next;
  }
  return before[1];
}

type Vec = [number, number, number];

/** Follows a script in time with the magazine in your gun. */
export class Reload {
  /** Where in the script it is, or null while the gun can shoot. */
  time: number | null = null;
  readonly at: Vec = [0, 0, 0];
  readonly turn: Vec = [0, 0, 0];
  /** The left hand is on its way from one place to another, by this share. */
  readonly hand: { from: Station; to: Station; share: number; arc: Three } = { from: 'hold', to: 'hold', share: 1, arc: [0, 0, 0] };
  script: ReloadScript = RELOADS.sniper;

  /** Goes to so many seconds after the reload began, and returns what has happened since the last time. */
  update(kind: WeaponKind, seconds: number | null): Mark[] {
    const time = seconds === null ? null : (seconds / WEAPONS[kind].reload) * RELOADS[kind].ends;
    // A new reload starts from the beginning.
    const before = this.time === null || time === null || time < this.time || this.script !== RELOADS[kind] ? -1 : this.time;
    this.script = RELOADS[kind];
    this.time = time;
    this.moveGun();
    this.moveHand();
    if (time === null) return [];
    return this.script.marks.filter(([at]) => at > before && at <= time).map(([, mark]) => mark);
  }

  /** The gun leaves your eye, or may go back to it. */
  get lowered(): boolean {
    return this.time !== null && this.time < this.script.ready;
  }

  /** Whether the magazine is in the gun, in your hand, or neither. */
  get magazine(): 'gun' | 'hand' | 'gone' {
    const { time, script } = this;
    if (time === null || (time < script.drops && script.hand[0]!.to !== 'magazine')) return 'gun';
    if (time < script.drops) return along(script.out, time) > 0 ? 'hand' : 'gun';
    if (time < script.fresh) return 'gone';
    return along(script.out, time) > 0 ? 'hand' : 'gun';
  }

  /** One of the tracks, now. */
  now(track: Track | undefined, otherwise = 0): number {
    return this.time === null ? otherwise : along(track, this.time, otherwise);
  }

  /** A smooth curve through all keys, so that the gun never stops dead between two of them. */
  private moveGun(): void {
    const { time, at, turn } = this;
    const keys = this.script.gun;
    if (time === null || time >= keys.at(-1)!.t) {
      at.fill(0);
      turn.fill(0);
      return;
    }
    const i = Math.max(0, keys.findIndex((key) => key.t > time) - 1);
    const [a, b] = [keys[i]!, keys[i + 1]!];
    const [zero, last] = [keys[i - 1] ?? a, keys[i + 2] ?? b];
    const span = b.t - a.t;
    const s = (time - a.t) / span;
    const [s2, s3] = [s * s, s * s * s];
    for (const [out, name] of [[at, 'at'], [turn, 'turn']] as const) {
      for (let n = 0; n < 3; n++) {
        const [p, q] = [a[name][n]!, b[name][n]!];
        // How fast it passes a key: as fast as from the one before to the one after.
        const start = zero === a ? 0 : ((q - zero[name][n]!) / (b.t - zero.t)) * span;
        const end = last === b ? 0 : ((last[name][n]! - p) / (last.t - a.t)) * span;
        out[n] = p * (2 * s3 - 3 * s2 + 1) + start * (s3 - 2 * s2 + s) + q * (3 * s2 - 2 * s3) + end * (s3 - s2);
      }
    }
  }

  private moveHand(): void {
    const { time, hand, script } = this;
    let from: Station = 'hold';
    hand.from = hand.to = 'hold';
    hand.share = 1;
    if (time === null) return;
    for (const move of script.hand) {
      if (time < move.t) break;
      hand.from = from;
      hand.to = from = move.to;
      hand.share = smooth(0, 1, (time - move.t) / move.takes);
      hand.arc = move.arc ?? HOME.at;
    }
  }
}
