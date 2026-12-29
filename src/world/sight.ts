import { PILLARS, PLAYER } from '../config/tuning';

/** True when no pillar stands between the player and a point in the station (seen from above). */
export function canSee(playerX: number, x: number, distance: number): boolean {
  return !PILLARS.some((p) =>
    segmentHitsBox(
      playerX, -PLAYER.standBack, x, distance,
      p.x - p.halfSize, p.distance - p.halfSize, p.x + p.halfSize, p.distance + p.halfSize,
    ),
  );
}

function segmentHitsBox(
  x0: number, y0: number, x1: number, y1: number,
  minX: number, minY: number, maxX: number, maxY: number,
): boolean {
  let near = 0;
  let far = 1;
  for (const [start, delta, min, max] of [
    [x0, x1 - x0, minX, maxX],
    [y0, y1 - y0, minY, maxY],
  ] as const) {
    if (delta === 0) {
      if (start < min || start > max) return false;
      continue;
    }
    const a = (min - start) / delta;
    const b = (max - start) / delta;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return false;
  }
  return true;
}
