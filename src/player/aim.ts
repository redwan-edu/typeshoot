import { AIM, CAMERA } from '../config/tuning';
import { Follow, Kick, smooth } from './motion';

/** A direction from straight ahead, in radians: `yaw` to the left, `pitch` upwards. */
export interface Direction {
  yaw: number;
  pitch: number;
}

export interface AimInput {
  /** Half the width and height of what you see one metre ahead, without the scope. */
  halfWidth: number;
  halfHeight: number;
  /** The zombie that is being typed. */
  target: Direction | null;
  calm: boolean;
}

const limit = (value: number, most: number): number => Math.min(most, Math.max(-most, value));

/**
 * Where you point the gun. The crosshair sits on the mouse, the view turns along a little, and every shot throws both
 * upwards. With the scope up the view turns all the way, so the crosshair becomes the middle of the picture.
 */
export class Aim {
  /** The crosshair on screen, from the middle (0) to the edge (1). y runs upwards. */
  readonly at = { x: 0, y: 0 };
  /** What aiming and recoil add to the direction of the view. */
  readonly view: Direction = { yaw: 0, pitch: 0 };
  scoped = false;
  /** The gun has to leave your eye for a moment. It comes back by itself. */
  lowered = false;
  /** What the weapon in your hand does to your view: how hard it kicks, and the height of what you see through its sight. */
  readonly handling = { kick: 1, focus: AIM.scopeFov as number };
  /** 0 gun at the hip, 1 eye at the scope. */
  scope = 0;
  private raising = 0;
  private focus: number = AIM.scopeFov;
  private readonly mouse = { x: 0, y: 0 };
  private readonly held = { x: 0, y: 0 };
  private readonly pan = { x: new Follow(AIM.panTime), y: new Follow(AIM.panTime) };
  /** The scope stays on the zombie you type while the mouse lies still. */
  private readonly drawn: Direction = { yaw: 0, pitch: 0 };
  private still = 1;
  private readonly punch = new Kick(20);
  private readonly climb = { yaw: 0, pitch: 0 };
  private readonly climbed = { yaw: new Follow(0.05), pitch: new Follow(0.05) };
  private readonly spread = new Kick(14);

  /** The mouse has moved to a spot in the window, from -1 to 1. y runs upwards. */
  point(x: number, y: number): void {
    const far = Math.hypot(x - this.mouse.x, y - this.mouse.y);
    this.mouse.x = limit(x, 1);
    this.mouse.y = limit(y, 1);
    if (far < 0.002) return;
    this.still = 0;
    const keep = Math.max(0, 1 - far * 1.2);
    this.drawn.yaw *= keep;
    this.drawn.pitch *= keep;
  }

  /** The gun kicks. Shots in quick succession climb, as they do with a real one. */
  fire(final: boolean, random: () => number = Math.random): void {
    const force = (final ? AIM.finalKick : 1) * this.handling.kick;
    this.punch.hit(force);
    this.spread.hit(force);
    this.climb.pitch = Math.min(AIM.mostClimb, this.climb.pitch + AIM.climb * force);
    this.climb.yaw = limit(this.climb.yaw + (random() - 0.5) * 2 * AIM.climbAside * force, AIM.mostClimb * 0.6);
  }

  /** How far the marks around the crosshair stand apart, from 0 at rest to about 1.7. */
  get loose(): number {
    return this.spread.value;
  }

  update({ halfWidth, halfHeight, target, calm }: AimInput, dt: number): void {
    this.raising = limit(this.raising + (this.scoped && !this.lowered ? dt : -dt) / AIM.scopeTime, 1);
    if (this.raising < 0) this.raising = 0;
    this.scope = smooth(0, 1, this.raising);
    // Another weapon has another sight. The picture glides from one to the other.
    if (this.scope === 0) this.focus = this.handling.focus;
    else this.focus += (this.handling.focus - this.focus) * (1 - Math.exp(-dt * 12));
    const catchUp = 1 - Math.exp(-dt * 40);
    this.held.x += (this.mouse.x - this.held.x) * catchUp;
    this.held.y += (this.mouse.y - this.held.y) * catchUp;
    this.still += dt;

    const { x, y } = this.held;
    const pan = { yaw: this.pan.x.update(-x * AIM.pan[0], dt), pitch: this.pan.y.update(y * AIM.pan[1], dt) };
    // The direction of the crosshair, seen through a view that has turned this far.
    const [up, ahead] = [Math.cos(pan.pitch) * y * halfHeight + Math.sin(pan.pitch), Math.cos(pan.pitch) - Math.sin(pan.pitch) * y * halfHeight];
    const mouse = { yaw: pan.yaw + Math.atan2(-x * halfWidth, ahead), pitch: Math.atan2(up, Math.hypot(ahead, x * halfWidth)) };

    const { drawn } = this;
    const through = { yaw: limit(mouse.yaw + drawn.yaw, AIM.most[0]), pitch: limit(mouse.pitch + drawn.pitch, AIM.most[1]) };
    if (this.scoped && target && this.still > 0.25) {
      const pull = 1 - Math.exp(-dt * 7);
      drawn.yaw += (limit(target.yaw, AIM.most[0]) - through.yaw) * pull;
      drawn.pitch += (limit(target.pitch, AIM.most[1]) - through.pitch) * pull;
    } else if (!this.scoped) {
      drawn.yaw *= Math.exp(-dt * 9);
      drawn.pitch *= Math.exp(-dt * 9);
    }

    const ease = calm ? CAMERA.calm : 1;
    const fade = Math.exp(-dt * AIM.settle);
    this.climb.yaw *= fade;
    this.climb.pitch *= fade;
    this.spread.update(dt);
    const kick = {
      yaw: this.climbed.yaw.update(this.climb.yaw, dt) * ease,
      pitch: (this.climbed.pitch.update(this.climb.pitch, dt) + this.punch.update(dt) * AIM.punch) * ease,
    };
    // At the hip the crosshair climbs further than the view; through the scope they are one.
    const share = 0.45 + 0.55 * this.scope;
    this.view.yaw = pan.yaw + (through.yaw - pan.yaw) * this.scope + kick.yaw * share;
    this.view.pitch = pan.pitch + (through.pitch - pan.pitch) * this.scope + kick.pitch * share;
    const away = 1 - this.scope;
    this.at.x = (x - (kick.yaw * 0.55) / halfWidth) * away;
    this.at.y = (y + (kick.pitch * 0.55) / halfHeight) * away;
  }

  /** The height of the picture through the scope compared to the normal one: 1 at the hip, less when zoomed in. */
  zoom(halfHeight: number): number {
    return Math.exp(this.scope * Math.log(Math.tan((this.focus * Math.PI) / 360) / halfHeight));
  }

  /** Start of a run. The mouse stays where it is. */
  reset(): void {
    this.scoped = this.lowered = false;
    this.scope = this.raising = this.still = 0;
    this.climb.yaw = this.climb.pitch = this.drawn.yaw = this.drawn.pitch = 0;
    this.punch.reset();
    this.spread.reset();
  }
}
