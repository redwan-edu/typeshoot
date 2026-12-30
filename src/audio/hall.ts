/** Metres per second. */
const SOUND = 343;
/** The station as a box, in metres: across, up and along. You stand near one end of it, `at`. */
const ROOM = { size: [13, 4.2, 66], at: [7.6, 2.5, 4.5] } as const;
/** Share of the sound that each pair of walls throws back: tiles left and right, concrete above and water below, and the ends of the hall. */
const BACK = [[0.9, 0.93], [0.88, 0.9], [0.86, 0.78]] as const;
/** From the muzzle of the gun to your ears. */
const NEAR = 0.8;
/** Up to here every echo is worked out one by one. After that there are too many to tell apart. */
const CLEAR = 0.24;
const HALL_SECONDS = 2.7;
/** Seconds of it that are left for everything but the guns. What comes after is 35 decibels quieter than the beginning. */
const SHORT = 1.5;
/** Browsers make a shorter echo quieter, by the root of its length. This makes up for it. */
export const AS_LOUD = Math.sqrt(HALL_SECONDS / SHORT);
/** Seconds until the far end of the tunnel answers, once more and from far away. */
const ANSWER = 0.37;

/** A one pole filter that takes the high notes off `data`. */
function darken(data: Float32Array, rate: number, freq: number): void {
  const open = 1 - Math.exp((-2 * Math.PI * freq) / rate);
  let v = 0;
  for (let i = 0; i < data.length; i++) data[i] = v += (data[i]! - v) * open;
}

/**
 * What a closed station does with a bang: left and right ear, starting at the bang itself, which is left out.
 * The first echoes come from floor, ceiling and walls as if from mirror images of the gun behind them. They follow each
 * other faster and faster, get darker with every wall they hit, and melt into a long low roar.
 */
export function makeHall(rate: number, random: () => number): [Float32Array, Float32Array] {
  const long = Math.floor(rate * HALL_SECONDS);
  const out: [Float32Array, Float32Array] = [new Float32Array(long), new Float32Array(long)];
  // Echoes that hit about as many walls share one filter: how many at most, and the highest notes left.
  const groups = ([[1, 11000], [3, 7600], [6, 5200], [10, 3500], [99, 2300]] as const).map(([most, freq]) => ({ most, freq, ears: [new Float32Array(Math.floor(rate * CLEAR)), new Float32Array(Math.floor(rate * CLEAR))] as const }));
  const farthest = CLEAR * SOUND + NEAR;
  const reach = ROOM.size.map((s) => Math.ceil(farthest / s) + 1);
  /** Where a mirror image lies on one axis, how often it was mirrored, and what that left of it. */
  const mirrors = ROOM.size.map((size, axis) => {
    const at = ROOM.at[axis]!;
    const list: { far: number; walls: number; left: number }[] = [];
    for (let n = -reach[axis]!; n <= reach[axis]!; n++) {
      const walls = Math.abs(n);
      const image = n % 2 === 0 ? n * size + at : n * size + size - at;
      const [low, high] = BACK[axis]!;
      // It alternates between the two walls, beginning with the one on its own side.
      const first = Math.ceil(walls / 2);
      const left = n < 0 ? low ** first * high ** (walls - first) : high ** first * low ** (walls - first);
      list.push({ far: image - at, walls, left });
    }
    return list;
  });
  for (const x of mirrors[0]!) for (const y of mirrors[1]!) for (const z of mirrors[2]!) {
    const walls = x.walls + y.walls + z.walls;
    if (walls === 0) continue;
    const far = Math.hypot(x.far, y.far, z.far, NEAR);
    if (far > farthest) continue;
    const side = x.far / far;
    // Pillars, pipes and trains scatter it a little.
    const time = (far - NEAR) / SOUND + random() * 0.00035 * walls;
    const loud = (NEAR / far) * x.left * y.left * z.left * (random() < 0.5 && walls > 4 ? -1 : 1);
    const { ears } = groups.find(({ most }) => walls <= most)!;
    for (const ear of [0, 1] as const) {
      const turned = ear ? side : -side;
      const at = (time - turned * 0.0003) * rate;
      const i = Math.floor(at);
      if (i < 0 || i + 1 >= ears[ear].length) continue;
      const share = loud * (0.78 + 0.42 * turned);
      ears[ear][i]! += share * (1 - at + i);
      ears[ear][i + 1]! += share * (at - i);
    }
  }
  for (const { freq, ears } of groups) for (const ear of [0, 1] as const) {
    darken(ears[ear], rate, freq);
    for (let i = 0; i < ears[ear].length; i++) out[ear][i]! += ears[ear][i]!;
  }

  // The roar: three bands that die away at their own speed. It takes over where the clear echoes end, just as loud.
  const from = Math.floor(rate * 0.1);
  const joined = Math.floor(rate * CLEAR);
  for (const data of out) {
    let energy = 0;
    const window = Math.floor(rate * 0.07);
    for (let i = joined - window; i < joined; i++) energy += data[i]! ** 2;
    const level = Math.sqrt(energy / window);
    let [low, mid, high] = [0, 0, 0];
    const open = (freq: number) => 1 - Math.exp((-2 * Math.PI * freq) / rate);
    const [a, b, c] = [open(240), open(1300), open(5200)];
    for (let i = from; i < long; i++) {
      const t = i / rate - CLEAR;
      const noise = random() * 2 - 1;
      low += (noise - low) * a;
      mid += (noise - mid) * b;
      high += (noise - high) * c;
      // Scaled so that each band alone is about as loud as plain noise.
      const roar = low * 8.2 * Math.exp(-t * 2.5) * 0.75 + (mid - low) * 4.2 * Math.exp(-t * 3.1) * 0.8 + (high - mid) * 2.4 * Math.exp(-t * 6.4) * 0.35;
      const late = i / rate - ANSWER;
      const answer = late < 0 ? 0 : low * 8.2 * Math.min(1, late / 0.018) * Math.exp(-late / 0.075) * 1.5 + (mid - low) * 3 * Math.min(1, late / 0.012) * Math.exp(-late / 0.05);
      const comes = Math.min(1, (i - from) / (joined - from));
      const ends = Math.min(1, (long - i) / (rate * 0.3));
      data[i] = data[i]! * (i < joined ? Math.min(1, (joined - i) / (rate * 0.03)) : 0) + (roar * 1.2 * comes * comes + answer) * level * ends;
    }
  }
  return out;
}

/** The same hall without the end of its echo, which fades out instead. */
export function cutShort(ears: readonly Float32Array[], rate: number): Float32Array[] {
  const long = Math.floor(rate * SHORT);
  const fades = Math.floor(rate * 0.4);
  return ears.map((ear) => ear.slice(0, long).map((v, i) => v * Math.min(1, (long - i) / fades)));
}
