import type { Assets } from '../world/assets';

/**
 * Recorded human movement, made by tools/movement/build.py. A pose holds the turn of each bone in the zombie's own
 * space, away from a person standing straight with the arms out sideways, so it fits every zombie on two legs.
 */
export const POSE_BONES = [
  'hips', 'spine_1', 'spine_2', 'spine_3', 'spine_4', 'spine_5', 'neck_1', 'neck_2', 'head',
  'shoulder_l', 'arm_l', 'forearm_l', 'hand_l', 'thigh_l', 'shin_l', 'foot_l', 'toes_l',
  'shoulder_r', 'arm_r', 'forearm_r', 'hand_r', 'thigh_r', 'shin_r', 'foot_r', 'toes_r',
] as const;
export type PoseBone = (typeof POSE_BONES)[number];
const COUNT = POSE_BONES.length;
/** Each bone's twin on the other side. */
const TWIN = POSE_BONES.map((name) => POSE_BONES.indexOf(name.replace(/_([lr])$/, (_, side: string) => (side === 'l' ? '_r' : '_l')) as PoseBone));

export class Pose {
  /** x, y, z, w for each bone. */
  readonly turns = new Float32Array(COUNT * 4);
  /** How far the hips are from where they are when standing straight, in leg lengths. */
  readonly shift = new Float32Array(3);
  /** How firmly the left and right foot stand on the ground, 0 to 1. */
  readonly planted = new Float32Array(2);

  /** Moves this pose part of the way towards another one. */
  mix(other: Pose, share: number): void {
    if (share <= 0) return;
    const { turns } = this;
    for (let i = 0; i < turns.length; i += 4) mixTurn(turns, i, turns, i, other.turns, i, share);
    for (let i = 0; i < 3; i++) this.shift[i]! += (other.shift[i]! - this.shift[i]!) * share;
    for (let i = 0; i < 2; i++) this.planted[i]! += (other.planted[i]! - this.planted[i]!) * share;
  }
}

/** Writes the turn part of the way from a to b, the short way round. */
function mixTurn(out: Float32Array, o: number, a: Float32Array, i: number, b: Float32Array, j: number, share: number): void {
  const sign = a[i]! * b[j]! + a[i + 1]! * b[j + 1]! + a[i + 2]! * b[j + 2]! + a[i + 3]! * b[j + 3]! < 0 ? -share : share;
  const keep = 1 - share;
  const x = a[i]! * keep + b[j]! * sign;
  const y = a[i + 1]! * keep + b[j + 1]! * sign;
  const z = a[i + 2]! * keep + b[j + 2]! * sign;
  const w = a[i + 3]! * keep + b[j + 3]! * sign;
  const size = 1 / Math.hypot(x, y, z, w);
  out[o] = x * size;
  out[o + 1] = y * size;
  out[o + 2] = z * size;
  out[o + 3] = w * size;
}

interface MoveInfo {
  name: string;
  frames: number;
  /** Length of one round. */
  seconds: number;
  /** Leg lengths per second. 0 for standing. */
  speed: number;
  at: number;
}

/** One movement that repeats without a seam. */
export class Move {
  readonly seconds: number;
  readonly speed: number;
  private readonly turns: Float32Array;
  private readonly shifts: Float32Array;
  private readonly planted: Uint8Array;
  private readonly frames: number;

  constructor(readonly info: MoveInfo, data: Int16Array) {
    this.seconds = info.seconds;
    this.speed = info.speed;
    this.frames = info.frames;
    const row = COUNT * 3 + 4;
    this.turns = new Float32Array(info.frames * COUNT * 4);
    this.shifts = new Float32Array(info.frames * 3);
    this.planted = new Uint8Array(info.frames);
    for (let f = 0; f < info.frames; f++) {
      const from = info.at + f * row;
      for (let b = 0; b < COUNT; b++) {
        const x = data[from + b * 3]! / 32767;
        const y = data[from + b * 3 + 1]! / 32767;
        const z = data[from + b * 3 + 2]! / 32767;
        this.turns.set([x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))], (f * COUNT + b) * 4);
      }
      for (let i = 0; i < 3; i++) this.shifts[f * 3 + i] = data[from + COUNT * 3 + i]! / 16384;
      this.planted[f] = data[from + COUNT * 3 + 3]!;
    }
  }

  /** The pose at a moment. `mirrored` swaps left and right. */
  sample(seconds: number, out: Pose, mirrored = false): void {
    const at = (((seconds / this.seconds) % 1) + 1) % 1 * this.frames;
    const a = Math.floor(at) % this.frames;
    const b = (a + 1) % this.frames;
    const share = at - Math.floor(at);
    const side = mirrored ? -1 : 1;
    for (let i = 0; i < COUNT; i++) {
      const from = mirrored ? TWIN[i]! : i;
      mixTurn(out.turns, i * 4, this.turns, (a * COUNT + from) * 4, this.turns, (b * COUNT + from) * 4, share);
      out.turns[i * 4 + 1]! *= side;
      out.turns[i * 4 + 2]! *= side;
    }
    for (let i = 0; i < 3; i++) out.shift[i] = this.shifts[a * 3 + i]! * (1 - share) + this.shifts[b * 3 + i]! * share;
    out.shift[0]! *= side;
    for (let foot = 0; foot < 2; foot++) {
      const bit = 1 << (mirrored ? 1 - foot : foot);
      out.planted[foot] = (this.planted[a]! & bit ? 1 - share : 0) + (this.planted[b]! & bit ? share : 0);
    }
  }
}

export type Moves = ReadonlyMap<string, Move>;

export async function loadMoves(assets: Pick<Assets, 'json' | 'binary'>): Promise<Moves> {
  const [about, data] = await Promise.all([
    assets.json<{ bones: string[]; clips: MoveInfo[] }>('zombies/moves.json'),
    assets.binary('zombies/moves.bin'),
  ]);
  return unpackMoves(about, data);
}

export function unpackMoves(about: { bones: string[]; clips: MoveInfo[] }, data: ArrayBuffer): Moves {
  if (about.bones.join() !== POSE_BONES.join()) throw new Error('moves.json was made for other bones');
  const numbers = new Int16Array(data);
  return new Map(about.clips.map((info) => [info.name, new Move(info, numbers)]));
}
