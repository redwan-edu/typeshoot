import { STRIKES } from '../config/tuning';
import type { Cause } from '../core/simulation';
import { Spring } from './motion';

/** How each attack throws your head around. Angles in radians, `push` in metres towards the zombies. */
const JOLTS: Record<Cause, { pitch: number; yaw: number; roll: number; push: number }> = {
  /** Your head is torn to the side. */
  claw: { pitch: -0.05, yaw: 0.17, roll: 0.13, push: -0.1 },
  /** Your head snaps back. */
  spit: { pitch: 0.15, yaw: 0.07, roll: 0.07, push: -0.12 },
  poison: { pitch: 0.17, yaw: 0.09, roll: 0.1, push: -0.16 },
  breach: { pitch: 0.2, yaw: 0.05, roll: 0.2, push: -0.5 },
  blow: { pitch: -0.3, yaw: 0.1, roll: 0.3, push: -0.3 },
  /** Hit by something the weight of a car. */
  lunge: { pitch: 0.13, yaw: 0.04, roll: 0.17, push: -0.42 },
  /** Knocked sideways. */
  swing: { pitch: -0.05, yaw: 0.22, roll: 0.2, push: -0.08 },
};

/** The jolt of being hit: thrown out of place, then finding your balance again. */
export class Knock {
  private readonly parts = { pitch: new Spring(1.5, 0.34), yaw: new Spring(1.3, 0.4), roll: new Spring(1.2, 0.32), push: new Spring(1.1, 0.42) };

  get pitch(): number { return this.parts.pitch.value; }
  get yaw(): number { return this.parts.yaw.value; }
  get roll(): number { return this.parts.roll.value; }
  get push(): number { return this.parts.push.value; }

  /** `from` is the side it came from: -1 left, 1 right. The more you are hurt, the harder it hits. */
  hit(cause: Cause, from: number, strikes: number): void {
    const hard = 1 + 0.45 * Math.min(1, (strikes - 1) / (STRIKES.max - 2));
    for (const [name, part] of Object.entries(this.parts) as [keyof typeof this.parts, Spring][]) {
      const side = name === 'yaw' || name === 'roll' ? from || 1 : 1;
      // The speed that carries a spring about this far.
      part.push(JOLTS[cause][name] * hard * side * 13);
    }
  }

  update(dt: number): void {
    for (const part of Object.values(this.parts)) part.update(0, dt);
  }

  reset(): void {
    for (const part of Object.values(this.parts)) part.reset();
  }
}
