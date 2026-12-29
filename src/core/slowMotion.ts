import { SLOW } from '../config/tuning';

/** Everything around you runs slower for a moment. Your hands and your typing never do. */
export class SlowMotion {
  /** Seconds of your own time until it is over. */
  private left = 0;
  private slowest = 1;

  /** Speed of the world: 1 is normal. */
  get pace(): number {
    const t = Math.min(1, this.left / SLOW.eases);
    return 1 - (1 - this.slowest) * t * t * (3 - 2 * t);
  }

  /** A short one never cuts a longer one off. */
  start({ slowest, lasts }: { readonly slowest: number; readonly lasts: number }): void {
    if (lasts <= this.left) return;
    this.left = lasts;
    this.slowest = slowest;
  }

  /** `real` is the time that passed for you. */
  update(real: number): void {
    this.left = Math.max(0, this.left - real);
  }
}
