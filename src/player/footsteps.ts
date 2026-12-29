import { CAMERA, PLAYER } from '../config/tuning';
import { Spring, smooth } from './motion';

/** Turns the player's sliding into steps: when each foot comes down, and how the view moves with it. */
export class Footsteps {
  /** Called when a foot comes down. `force` is 0 to 1. */
  onStep: ((force: number) => void) | null = null;
  /** Height added to the view, in metres. */
  lift = 0;
  /** Rocking from side to side, in radians. */
  rock = 0;
  /** Counts steps: whole numbers are the moments a foot comes down. */
  private phase = 0.5;
  private readonly weight = new Spring(4.5, 0.5);
  private moving = false;

  update(velocity: number, dt: number): void {
    const speed = Math.abs(velocity);
    const share = Math.min(1, speed / PLAYER.maxSpeed);
    const [short, long] = CAMERA.step;
    const before = Math.floor(this.phase);
    this.phase += (speed * dt) / (short + (long - short) * share);
    if (Math.floor(this.phase) > before) this.land(0.45 + 0.55 * share);
    if (speed > 0.1) this.moving = true;
    else if (this.moving) {
      // Standing still again: the other foot is put down beside the first.
      this.moving = false;
      if (this.phase % 1 > 0.25) this.land(0.35);
      this.phase = Math.ceil(this.phase) + 0.5;
    }
    // Up on the way over the standing foot, down as the next one lands.
    const over = Math.sin((this.phase % 1) * Math.PI);
    this.lift = share * CAMERA.stepDip * (0.55 * over - 0.3) + this.weight.update(0, dt);
    this.rock = share * CAMERA.stepRock * Math.cos(this.phase * Math.PI) * smooth(0, 0.3, share);
  }

  private land(force: number): void {
    this.weight.push(-CAMERA.stepDip * 11 * force);
    this.onStep?.(force);
  }

  reset(): void {
    this.phase = 0.5;
    this.moving = false;
    this.weight.reset();
  }
}
