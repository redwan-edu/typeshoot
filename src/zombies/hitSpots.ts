import * as THREE from 'three';

export type HitPlace = 'head' | 'body' | 'arm' | 'leg';

/** A point on the skin that a laser can hit. It moves with the body. */
export interface HitSpot {
  /** Which part of the outfit it belongs to. */
  readonly piece: string;
  readonly vertex: number;
  readonly place: HitPlace;
  /** Where it is on the resting body, and which way the surface faces there. */
  readonly rest: THREE.Vector3;
  readonly normal: THREE.Vector3;
  /** Index of the bone that moves it most. */
  readonly bone: number;
  /** On The Hive: which of its bodies this is, or -1 for what holds them together. */
  readonly head: number;
}

const PLACES: readonly [RegExp, HitPlace][] = [
  // Hands, feet and faces are too small or too important for the word to burn holes in.
  [/hand|finger|thumb|foot|toe|jaw|eye|word|lamp|index|middle|ring|pinky/, 'leg'],
  [/^head|^neck/, 'head'],
  [/^spine|^hips|^belly|^chest|^body/, 'body'],
  [/^shoulder|^clavicle|^arm|^forearm/, 'arm'],
  [/^thigh|^shin|^leg|^calf/, 'leg'],
];
const SKIP = PLACES[0]![0];

/** Picks points spread over a part of the body. `keepOff` are the foreheads, where the words are. */
export function findHitSpots(geometry: THREE.BufferGeometry, piece: string, bones: readonly string[], keepOff: readonly THREE.Vector3[], most: number): HitSpot[] {
  const { position, normal, skinIndex, skinWeight } = geometry.attributes as Record<string, THREE.BufferAttribute>;
  if (!position || !normal || !skinIndex || !skinWeight) return [];
  const spots: HitSpot[] = [];
  // Steps through the points in a scattered order that is the same every time.
  const step = Math.max(1, Math.floor(position.count * 0.381966) | 1);
  for (let i = 0, at = 0; i < Math.min(position.count, most * 12) && spots.length < most; i++, at = (at + step) % position.count) {
    let bone = 0;
    let share = 0;
    for (let k = 0; k < 4; k++) if (skinWeight.getComponent(at, k) > share) [bone, share] = [skinIndex.getComponent(at, k), skinWeight.getComponent(at, k)];
    const name = bones[bone] ?? '';
    if (SKIP.test(name)) continue;
    const place = PLACES.slice(1).find(([test]) => test.test(name))?.[1];
    if (!place) continue;
    const rest = new THREE.Vector3().fromBufferAttribute(position, at);
    if (keepOff.some((f) => f.distanceTo(rest) < 0.07) || spots.some((s) => s.rest.distanceTo(rest) < 0.03)) continue;
    spots.push({ piece, vertex: at, place, rest, normal: new THREE.Vector3().fromBufferAttribute(normal, at).normalize(), bone, head: keepOff.length > 1 ? (name === 'hips' ? 0 : Number(/_(\d+)$/.exec(name)?.[1] ?? 1)) - 1 : 0 });
  }
  return spots;
}

export interface Hit {
  readonly spot: HitSpot;
  /** In the station's coordinates. */
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
}

/**
 * Chooses a spot that can be seen from `from`: it faces that way and no other part of the body is in front of it.
 * `place` limits it to one part, or to anything but the part named after '!'.
 */
export function chooseHit(
  spots: readonly HitSpot[],
  whereIs: (spot: HitSpot, point: THREE.Vector3, normal: THREE.Vector3) => void,
  from: THREE.Vector3,
  place: HitPlace | null,
  random: () => number,
): Hit | null {
  if (spots.length === 0) return null;
  const seen: Hit[] = [];
  const start = Math.floor(random() * spots.length);
  const tries = Math.min(spots.length, 90);
  const step = Math.max(1, Math.floor(spots.length / tries));
  for (let i = 0; i < tries; i++) {
    const spot = spots[(start + i * step) % spots.length]!;
    const hit: Hit = { spot, point: new THREE.Vector3(), normal: new THREE.Vector3() };
    whereIs(spot, hit.point, hit.normal);
    seen.push(hit);
  }
  let best: Hit | null = null;
  let most = -Infinity;
  for (const hit of seen) {
    const look = hit.point.clone().sub(from);
    const far = look.length();
    look.divideScalar(far);
    const faces = -hit.normal.dot(look);
    if (faces < 0.25) continue;
    const covered = seen.some((o) => {
      if (o === hit) return false;
      const along = o.point.clone().sub(from).dot(look);
      return along < far - 0.13 && o.point.distanceTo(from.clone().addScaledVector(look, along)) < 0.05;
    });
    const score = faces * 0.5 + random() - (covered ? 3 : 0) - (place && hit.spot.place !== place ? 1.5 : 0);
    if (score > most) [best, most] = [hit, score];
  }
  return best;
}
