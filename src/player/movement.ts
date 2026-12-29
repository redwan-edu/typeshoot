import { PLAYER } from '../config/tuning';

export interface PlayerBody {
  x: number;
  velocity: number;
  /** -1 or 1 while pressed against the wall at that end of the walkway. */
  against: -1 | 0 | 1;
}

/** Moves the player along the walkway. `direction` is -1, 0 or 1. */
export function movePlayer(body: PlayerBody, direction: number, dt: number): void {
  const push = PLAYER.maxSpeed / PLAYER.accelTime;
  const target = direction * PLAYER.maxSpeed;
  const gap = target - body.velocity;
  body.velocity += Math.sign(gap) * Math.min(Math.abs(gap), push * dt);
  // Slows down for the wall in time, as a person would.
  const room = PLAYER.halfWidth - Math.sign(body.velocity) * body.x;
  const most = Math.sqrt(2 * push * Math.max(0, room));
  if (Math.abs(body.velocity) > most) body.velocity = Math.sign(body.velocity) * most;
  body.x += body.velocity * dt;
  if (Math.abs(body.x) > PLAYER.halfWidth - 0.002) {
    body.x = Math.sign(body.x) * PLAYER.halfWidth;
    if (Math.sign(body.velocity) === Math.sign(body.x)) body.velocity = 0;
  }
  const side = Math.sign(body.x) as -1 | 0 | 1;
  body.against = Math.abs(body.x) >= PLAYER.halfWidth - 0.25 && Math.sign(direction) === side ? side : 0;
}
