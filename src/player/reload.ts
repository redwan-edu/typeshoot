import { smooth } from './motion';

/** Points in time of a reload, as shares of the whole. */
const STEP = { out: 0.1, pouch: 0.32, there: 0.58, in: 0.67, leaves: 0.76 } as const;

/** Where the left hand is: shares that add up to 1. */
export interface LeftHand {
  /** On the gun, where it always is while you shoot. */
  hold: number;
  /** At your belt, out of sight. */
  pouch: number;
  /** At the opening for the power cell. */
  well: number;
}

export type ReloadStep = 'out' | 'in';

/**
 * A simple reload with both hands: the right one tilts the gun, the left one drops the empty power cell, takes a new
 * one from the belt and pushes it in. It is only for show. You can always go on typing: then it is done in a hurry.
 */
export class Reload {
  /** 0 at the start, 1 when the left hand is back on the gun. */
  time = 1;
  private seconds = 1;
  private speed = 1;
  private calm = 1;

  get busy(): boolean {
    return this.time < 1;
  }

  begin(seconds: number): void {
    this.seconds = seconds;
    this.time = 0;
    this.speed = this.calm = 1;
  }

  /** You shoot again. The gun points forwards at once, and the left hand hurries. */
  hurry(): void {
    this.speed = 2.6;
  }

  reset(): void {
    this.time = 1;
  }

  /** Returns what happened in this step, for the sounds. */
  update(dt: number): ReloadStep | null {
    if (!this.busy) return null;
    const before = this.time;
    this.time = Math.min(1, before + (dt / this.seconds) * this.speed);
    if (this.speed > 1) this.calm = Math.max(0, this.calm - dt / 0.08);
    const passes = (moment: number) => before < moment && this.time >= moment;
    // In one long frame both can happen. The second one is what counts.
    return passes(STEP.in) ? 'in' : passes(STEP.out) ? 'out' : null;
  }

  /** How far the gun is tilted, 0 to 1. */
  get tilt(): number {
    return this.busy ? smooth(0, 0.22, this.time) * smooth(1, 0.72, this.time) * this.calm : 0;
  }

  /** How far the new cell is in: 0 outside, 1 all the way. */
  get pushed(): number {
    return smooth(STEP.there, STEP.in, this.time);
  }

  /** The new cell is in your left hand. */
  get carries(): boolean {
    return this.time >= STEP.pouch && this.time < STEP.in;
  }

  leftHand(out: LeftHand): LeftHand {
    const { time } = this;
    const gone = this.busy ? smooth(0.02, STEP.pouch, time) : 0;
    const well = this.busy ? smooth(STEP.pouch, STEP.there, time) * smooth(1, STEP.leaves, time) : 0;
    const back = this.busy ? smooth(STEP.leaves, 1, time) : 1;
    out.well = well;
    out.hold = time < STEP.pouch ? 1 - gone : back;
    out.pouch = Math.max(0, 1 - out.hold - out.well);
    return out;
  }
}
