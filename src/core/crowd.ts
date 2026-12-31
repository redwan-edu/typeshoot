import { PILLARS, PLATFORM, PLAYER, SWIPE, WALL_CLUTTER, ZOMBIES, nearest, type ZombieKind } from '../config/tuning';

/** The part of a zombie that matters for finding its way. */
export interface Walker {
  readonly kind: ZombieKind;
  x: number;
  /** Distance from the barricade. */
  distance: number;
  /** The line it likes to walk along. */
  readonly lane: number;
  /** Sideways speed. */
  drift: number;
  /** Speed over the floor. */
  speed: number;
  /** Where it faces. 0 is straight at the barricade, positive is turned towards +x. */
  facing: number;
}

/** From this far behind it, The Hive makes others step aside, in metres. */
const MAKE_WAY = 4.5;

const between = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** How far left and right a body of this size fits at a distance. */
export function roomAt(distance: number, radius: number): [left: number, right: number] {
  let right: number = PLATFORM.right;
  for (const c of WALL_CLUTTER) if (distance > c.from - radius && distance < c.to + radius) right = Math.min(right, c.right);
  return [PLATFORM.left + radius, right - radius];
}

/** True when a body of this size can walk a lane from end to end without touching anything. */
export function laneFits(lane: number, radius: number): boolean {
  return lane - radius >= PLATFORM.left && lane + radius <= Math.min(...WALL_CLUTTER.map((c) => c.right)) && PILLARS.every((p) => Math.abs(p.x - lane) >= p.halfSize + radius);
}

/** Whether somebody stands right next to it on that side. */
const hemmedIn = (z: Walker, others: readonly Walker[], side: number): boolean => {
  const { radius } = ZOMBIES[z.kind];
  return others.some((o) => o !== z && Math.abs(o.distance - z.distance) < radius && (o.x - z.x) * side > 0 && Math.abs(o.x - z.x) < radius + ZOMBIES[o.kind].radius + 0.03);
};

/** Whether it has come as far as it can, at the barricade or right behind those who are there. */
export const planted = ({ kind, distance, speed }: Walker): boolean => ZOMBIES[kind].stopAt === 0 && speed < 0.3 && distance <= nearest(kind) + SWIPE.over;

/** Whether somebody who can't get any further stands right in front of it. */
export const blocked = (z: Walker, others: readonly Walker[]): boolean =>
  others.some((o) => {
    // A little more than the gap at which it stops behind them.
    const need = ZOMBIES[z.kind].radius + ZOMBIES[o.kind].radius + 0.3;
    return o !== z && planted(o) && o.distance < z.distance && z.distance - o.distance - (ZOMBIES[o.kind].tail ?? 0) < need && Math.abs(o.x - z.x) < need;
  });

/** At the barricade a zombie shuffles sideways to stay in front of you, as far as the others let it. */
export function shuffle(z: Walker, others: readonly Walker[], speed: number, playerX: number, dt: number): void {
  const { radius } = ZOMBIES[z.kind];
  const before = { x: z.x, distance: z.distance };
  const away = between(playerX, ...roomAt(z.distance, radius)) - z.x;
  const side = Math.sign(away);
  const wanted = Math.abs(away) < 0.3 || hemmedIn(z, others, side) ? 0 : side * Math.min(SWIPE.shuffle, speed);
  z.drift += (wanted - z.drift) * Math.min(1, dt * 5);
  z.x += z.drift * dt;
  turnAndMeasure(z, before, playerX, dt, -PLAYER.standBack, 0.5);
}

/** Moves one zombie towards the barricade, around pillars and past slower ones. */
export function step(z: Walker, others: readonly Walker[], speed: number, playerX: number, dt: number): void {
  const { radius, stopAt } = ZOMBIES[z.kind];
  const goal = nearest(z.kind);
  let pace = z.distance > goal ? speed : 0;
  // They come for you: the closer they are, the more they leave their lane. The Conductor comes for nobody else.
  const tall = z.kind === 'conductor';
  const pull = between((7 - z.distance) / 5.5, 0, 1) * (tall ? 1 : 0.7);
  let aimX = z.lane + (between(playerX, -3, 3) - z.lane) * (stopAt > 0 ? 0 : pull);

  for (const o of others) {
    // The Hive waits for nobody. It pushes through. So does The Conductor, but not where they stand packed at the barricade.
    if (o === z || z.kind === 'hive' || (tall && !ZOMBIES[o.kind].master && !planted(o))) continue;
    const gap = z.distance - o.distance;
    const need = radius + ZOMBIES[o.kind].radius + 0.1;
    const tail = ZOMBIES[o.kind].tail ?? 0;
    if (gap <= 0 || gap - tail > need + pace * 0.9 || Math.abs(o.x - z.x) > need) continue;
    if (o.speed >= pace) continue;
    // Pass on the side with more room, or wait behind.
    const [left, right] = roomAt(o.distance, radius);
    // A little further than needed, or it would never quite get past.
    const sides = [o.x - need - 0.05, o.x + need + 0.05].filter((x) => x > left && x < right && others.every((p) => p === z || p === o || Math.abs(p.distance - o.distance) > 1 || Math.abs(p.x - x) > radius + ZOMBIES[p.kind].radius));
    if (sides.length > 0) aimX = sides.reduce((a, b) => (Math.abs(b - z.x) < Math.abs(a - z.x) ? b : a));
    if (gap - tail < need + 0.12) pace = Math.min(pace, o.speed);
  }
  // Whoever has already stopped makes way for The Hive that comes rolling from behind, and so does The Conductor, who is slower.
  const hive = (pace > 0 && !tall) || z.kind === 'hive' ? undefined : others.find((o) => o.kind === 'hive' && o.distance > z.distance - 1 && o.distance < z.distance + MAKE_WAY);
  if (hive) {
    const need = radius + ZOMBIES.hive.radius + 0.15;
    const [left, right] = roomAt(z.distance, radius);
    const sides = [hive.x - need, hive.x + need].filter((x) => x >= left && x <= right);
    if (Math.abs(hive.x - z.x) < need && sides.length > 0) aimX = sides.reduce((a, b) => (Math.abs(b - z.x) < Math.abs(a - z.x) ? b : a));
    else aimX = z.x;
  }
  for (const p of PILLARS) {
    const clear = p.halfSize + radius + 0.1;
    const ahead = z.distance - p.distance;
    if (ahead < -clear || ahead > 3.5 + pace || Math.abs(aimX - p.x) > clear) continue;
    aimX = p.x + (z.x === p.x ? Math.sign(aimX - p.x) || 1 : Math.sign(z.x - p.x)) * (clear + 0.02);
  }
  // Things along the wall ahead count already, so wide bodies move over in time.
  for (const ahead of [2.4, 1.2, 0]) aimX = between(aimX, ...roomAt(z.distance - ahead, radius));
  // Whoever has to wait behind another still steps aside, or two of them could block each other for ever.
  const aside = Math.min(SWIPE.shuffle, speed);
  const waits = z.distance > goal && pace < aside;
  const sideways = waits || hive ? aside : pace * 0.75;
  let wanted = between((aimX - z.x) * 1.5, -sideways, sideways);
  if (waits && hemmedIn(z, others, Math.sign(wanted))) wanted = 0;
  z.drift += (wanted - z.drift) * Math.min(1, dt * 4);
  const forwards = Math.sqrt(Math.max(0, pace * pace - Math.min(pace, Math.abs(z.drift)) ** 2));
  const before = { x: z.x, distance: z.distance };
  z.x += z.drift * dt;
  z.distance = pace > 0 ? Math.max(goal, z.distance - forwards * dt) : z.distance;
  avoidPillars(z);
  turnAndMeasure(z, before, playerX, dt, undefined, waits || hive ? 0.5 : 1);
}

/** Keeps the direction and speed in line with how it really moved. `ahead` below 1 keeps it looking at you while it steps aside. */
export function turnAndMeasure(z: Walker, before: { x: number; distance: number }, playerX: number, dt: number, playerDistance = -PLAYER.standBack, ahead = 1): void {
  const dx = z.x - before.x;
  const dz = before.distance - z.distance;
  const speed = Math.hypot(dx, dz) / dt;
  z.speed += (speed - z.speed) * Math.min(1, dt * 12);
  const towards = Math.atan2(playerX - z.x, z.distance - playerDistance);
  const wanted = speed <= 0.08 ? towards : ahead === 1 ? Math.atan2(dx, dz) : towards + (Math.atan2(dx, dz) - towards) * ahead;
  let turn = wanted - z.facing;
  turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
  z.facing += between(turn * Math.min(1, dt * 6), -3 * dt, 3 * dt);
}

function avoidPillars(z: Walker): void {
  const { radius } = ZOMBIES[z.kind];
  for (const p of PILLARS) {
    const dx = z.x - p.x;
    const dd = z.distance - p.distance;
    const nearX = between(dx, -p.halfSize, p.halfSize);
    const nearD = between(dd, -p.halfSize, p.halfSize);
    const away = Math.hypot(dx - nearX, dd - nearD);
    if (away >= radius) continue;
    if (away > 1e-6) {
      z.x += ((dx - nearX) / away) * (radius - away);
      z.distance += ((dd - nearD) / away) * (radius - away);
    } else {
      z.x = p.x + (Math.sign(dx) || 1) * (p.halfSize + radius);
    }
  }
}

/** Pushes overlapping zombies apart. The heavier one stays where it is. */
export function separate(zombies: readonly Walker[], weight: (z: Walker) => number): void {
  for (let round = 0; round < 6; round++) {
    let moved = false;
    for (let i = 0; i < zombies.length; i++) {
      for (let j = i + 1; j < zombies.length; j++) {
        const [a, b] = [zombies[i]!, zombies[j]!];
        const [wa, wb] = [weight(a), weight(b)];
        const share = wa === wb ? 0.5 : wa > wb ? 0 : 1;
        const overlap = apart(a, b);
        if (!overlap) continue;
        moved = true;
        a.x -= overlap.x * share;
        a.distance -= overlap.distance * share;
        b.x += overlap.x * (1 - share);
        b.distance += overlap.distance * (1 - share);
        for (const [z, moves] of [[a, share > 0], [b, share < 1]] as const) {
          if (!moves) continue;
          const [left, right] = roomAt(z.distance, ZOMBIES[z.kind].radius);
          z.x = between(z.x, left, right);
          z.distance = Math.max(z.distance, nearest(z.kind));
          avoidPillars(z);
        }
      }
    }
    if (!moved) return;
  }
}

/** How far b must move to stand clear of a, or null. Bodies that lie behind a crawler's head count too. */
export function apart(a: Walker, b: Walker): { x: number; distance: number } | null {
  const [ra, rb] = [ZOMBIES[a.kind], ZOMBIES[b.kind]];
  const need = ra.radius + rb.radius;
  let worst: { x: number; distance: number } | null = null;
  let deepest = 0;
  for (const ta of ra.tail ? [0, ra.tail] : [0]) {
    for (const tb of rb.tail ? [0, rb.tail] : [0]) {
      const dx = b.x - a.x;
      const dd = b.distance + tb - (a.distance + ta);
      const gap = Math.hypot(dx, dd);
      const depth = need - gap;
      if (depth <= deepest) continue;
      deepest = depth;
      worst = gap > 1e-6 ? { x: (dx / gap) * depth, distance: (dd / gap) * depth } : { x: 0, distance: depth };
    }
  }
  return worst;
}
