/** Movement helpers for the gun and camera. They give the same result at any frame rate. */

/** A value that gets knocked and settles back to zero without wobbling. */
export class Kick {
  value = 0;
  private speed = 0;

  /** `stiffness` is how quickly it settles. The peak comes 1 / stiffness seconds after a knock. */
  constructor(private readonly stiffness: number) {}

  /** Knocks it towards a peak of `size`. Repeated knocks blend together and never exceed that peak by much. */
  hit(size = 1): void {
    this.speed = Math.max(this.speed, size * this.stiffness * Math.E - this.value * this.stiffness * 1.7);
  }

  update(dt: number): number {
    const w = this.stiffness;
    const fade = Math.exp(-w * dt);
    const pull = this.speed + w * this.value;
    this.value = (this.value + pull * dt) * fade;
    this.speed = (this.speed - w * pull * dt) * fade;
    return this.value;
  }

  reset(): void {
    this.value = this.speed = 0;
  }
}

/** Glides after a moving goal. */
export class Follow {
  value = 0;
  private speed = 0;

  /** `time` is roughly how many seconds it lags behind. */
  constructor(private readonly time: number) {}

  update(goal: number, dt: number): number {
    const w = 2 / this.time;
    const fade = Math.exp(-w * dt);
    const gap = this.value - goal;
    const pull = this.speed + w * gap;
    this.value = goal + (gap + pull * dt) * fade;
    this.speed = (this.speed - w * pull * dt) * fade;
    return this.value;
  }
}

/** Follows a goal like something heavy on a spring: it lags, swings a little too far, then settles. */
export class Spring {
  value = 0;
  private speed = 0;

  /** `beats` is how often per second it would swing, `calm` how quickly that dies out: 1 never swings past the goal. */
  constructor(private readonly beats: number, private readonly calm: number) {}

  update(goal: number, dt: number): number {
    const w = this.beats * Math.PI * 2;
    const z = Math.min(0.999, this.calm);
    const wd = w * Math.sqrt(1 - z * z);
    const fade = Math.exp(-z * w * dt);
    const [c, s] = [Math.cos(wd * dt), Math.sin(wd * dt)];
    const away = this.value - goal;
    const { speed } = this;
    this.value = goal + fade * (away * (c + ((z * w) / wd) * s) + (speed * s) / wd);
    this.speed = fade * (speed * (c - ((z * w) / wd) * s) - ((away * w * w) / wd) * s);
    return this.value;
  }

  /** Gives it a push. */
  push(speed: number): void {
    this.speed += speed;
  }

  reset(): void {
    this.value = this.speed = 0;
  }
}

/** Turns to a new direction in a fixed time, then stays exactly on it. */
export class AimTurn {
  yaw = 0;
  pitch = 0;
  private fromYaw = 0;
  private fromPitch = 0;
  private elapsed = Infinity;

  constructor(private readonly duration: number) {}

  /** Call when the thing being aimed at changes, not when it moves. */
  begin(): void {
    this.fromYaw = this.yaw;
    this.fromPitch = this.pitch;
    this.elapsed = 0;
  }

  update(yaw: number, pitch: number, dt: number): void {
    this.elapsed += dt;
    const t = Math.min(1, this.elapsed / this.duration);
    const eased = 1 - (1 - t) ** 3;
    this.yaw = this.fromYaw + (yaw - this.fromYaw) * eased;
    this.pitch = this.fromPitch + (pitch - this.fromPitch) * eased;
  }
}

export const smooth = (low: number, high: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
  return t * t * (3 - 2 * t);
};
