import { CAMERA, PLAYER } from '../config/tuning';
import { Footsteps } from './footsteps';
import { Follow, Spring } from './motion';

export interface CameraInput {
  /** Direction of the current target from straight ahead, in radians, or null without a target. */
  target: { yaw: number; pitch: number } | null;
  strikes: number;
  /** Sideways speed of the player. */
  velocity: number;
  calm: boolean;
}

/** Breathing, steps, leaning, and glances towards the target. All angles are in radians. */
export class CameraMotion {
  yaw = 0;
  pitch = 0;
  /** Lean to the left. */
  roll = 0;
  readonly steps = new Footsteps();
  /** Height added by breathing and steps, in metres. */
  lift = 0;
  /** -1 breathed out, 1 breathed in. The gun moves with it too. */
  breath = 0;
  private phase = 0;
  private readonly lookYaw = new Follow(CAMERA.lookTime);
  private readonly lookPitch = new Follow(CAMERA.lookTime);
  private readonly effort = new Follow(2);
  private readonly lean = new Spring(2.3, 0.6);

  update(input: CameraInput, dt: number): void {
    const calm = input.calm ? CAMERA.calm : 1;
    const effort = this.effort.update(input.strikes, dt);
    this.phase += dt * (CAMERA.breathRate + effort * CAMERA.breathRatePerStrike) * Math.PI * 2;
    // Breathing in is quicker than breathing out.
    this.breath = Math.sin(this.phase + 0.35 * Math.sin(this.phase));
    const depth = (1 + effort * CAMERA.breathPerStrike) * calm;
    this.steps.update(input.velocity, dt);
    this.lift = this.breath * CAMERA.breathLift * depth + this.steps.lift * calm;
    this.roll = (this.lean.update((-input.velocity / PLAYER.maxSpeed) * CAMERA.lean, dt) + this.steps.rock) * calm;

    const limit = (angle: number, most: number) => Math.min(most, Math.max(-most, angle * CAMERA.lookShare)) * (input.calm ? 0 : 1);
    this.yaw = this.lookYaw.update(limit(input.target?.yaw ?? 0, CAMERA.lookYaw), dt);
    this.pitch = this.lookPitch.update(limit(input.target?.pitch ?? 0, CAMERA.lookPitch), dt) + this.breath * CAMERA.breathTilt * depth;
  }

  /** Start of a run: standing still. */
  reset(): void {
    this.steps.reset();
    this.lean.reset();
  }
}
