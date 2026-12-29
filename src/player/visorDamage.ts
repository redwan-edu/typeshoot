// Everything here works without the page, so that it can be painted in the background: see visorWorker.ts.
const SIZE = 1024;

/** A finished picture: red, green, blue and alpha of every pixel. */
export interface Painting {
  readonly size: number;
  readonly pixels: Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer>;
}

/** The same row of random numbers every time, so the visor always breaks the same way. */
function dice(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function canvas(): OffscreenCanvasRenderingContext2D {
  return new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true })!;
}

type Point = readonly [number, number];

/**
 * Broken glass: rays from the point of impact, joined by rings. Red and green hold how much each splinter is tilted
 * (half is not at all), blue holds the cracks between them.
 */
export function crackedGlass(): Painting {
  const random = dice(41);
  const centre: Point = [SIZE * 0.79, SIZE * 0.385];
  const rays = 15;
  const rings = [0, 0.018, 0.045, 0.085, 0.15, 0.25, 0.42, 0.75, 1.3];
  const angles = Array.from({ length: rays }, (_, i) => ((i + (random() - 0.5) * 0.75) / rays) * Math.PI * 2);
  const at = angles.map((angle) => {
    let turn = angle;
    return rings.map((r, j): Point => {
      turn += (random() - 0.5) * 0.09;
      const far = r * SIZE * (j < 2 ? 1 : 0.8 + random() * 0.4);
      return [centre[0] + Math.cos(turn) * far, centre[1] + Math.sin(turn) * far];
    });
  });

  const paint = canvas();
  paint.fillStyle = 'rgb(128 128 0)';
  paint.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < rays; i++) {
    for (let j = 0; j < rings.length - 1; j++) {
      // Splinters near the hole are loose; further out the glass is still whole.
      const loose = [1, 1, 0.9, 0.75, 0.5, 0.26, 0.1, 0.04][j]!;
      const tilt = () => Math.round(128 + (random() * 2 - 1) * 120 * loose);
      const next = (i + 1) % rays;
      paint.fillStyle = `rgb(${tilt()} ${tilt()} 0)`;
      paint.beginPath();
      for (const [x, y] of [at[i]![j]!, at[next]![j]!, at[next]![j + 1]!, at[i]![j + 1]!]) paint.lineTo(x, y);
      paint.fill();
    }
  }

  const draw = canvas();
  draw.fillStyle = '#000';
  draw.fillRect(0, 0, SIZE, SIZE);
  draw.lineCap = 'round';
  const line = (a: Point, b: Point, strength: number, width: number) => {
    draw.strokeStyle = `rgb(255 255 255 / ${strength})`;
    draw.lineWidth = width;
    draw.beginPath();
    draw.moveTo(...a);
    // Cracks are never quite straight.
    draw.quadraticCurveTo((a[0] + b[0]) / 2 + (random() - 0.5) * 9, (a[1] + b[1]) / 2 + (random() - 0.5) * 9, ...b);
    draw.stroke();
  };
  for (let i = 0; i < rays; i++) {
    const length = 4 + Math.floor(random() * 5);
    for (let j = 0; j < Math.min(length, rings.length - 1); j++) line(at[i]![j]!, at[i]![j + 1]!, Math.max(0.16, 0.95 - j * 0.12), Math.max(0.9, 3.1 - j * 0.38));
    for (let j = 1; j < 6; j++) if (random() > 0.18 + j * 0.13) line(at[i]![j]!, at[(i + 1) % rays]![j]!, 0.8 - j * 0.1, 2 - j * 0.2);
  }
  // Crushed glass around the hole.
  for (let i = 0; i < 190; i++) {
    const angle = random() * Math.PI * 2;
    const far = random() ** 2 * SIZE * 0.05;
    draw.fillStyle = `rgb(255 255 255 / ${0.25 + random() * 0.6})`;
    draw.beginPath();
    for (let k = 0; k < 3; k++) draw.lineTo(centre[0] + Math.cos(angle) * far + (random() - 0.5) * 11, centre[1] + Math.sin(angle) * far + (random() - 0.5) * 11);
    draw.fill();
  }
  const both = paint.getImageData(0, 0, SIZE, SIZE);
  const { data } = draw.getImageData(0, 0, SIZE, SIZE);
  for (let i = 0; i < data.length; i += 4) both.data[i + 2] = data[i]!;
  return painting(both);
}

/**
 * Blood on glass, stored as height: a higher number means it is there sooner. Raising the level makes drops grow,
 * join and run together, as the real thing does.
 */
export function bloodOnGlass(): Painting {
  const random = dice(977);
  const draw = canvas();
  draw.fillStyle = '#000';
  draw.fillRect(0, 0, SIZE, SIZE);
  draw.globalCompositeOperation = 'lighter';
  const drop = (x: number, y: number, radius: number, strength: number, tall = 1) => {
    const soft = draw.createRadialGradient(0, 0, 0, 0, 0, radius);
    soft.addColorStop(0, `rgb(255 255 255 / ${strength})`);
    soft.addColorStop(0.55, `rgb(255 255 255 / ${strength * 0.55})`);
    soft.addColorStop(1, 'rgb(255 255 255 / 0)');
    draw.setTransform(1, 0, 0, tall, x, y);
    draw.fillStyle = soft;
    draw.fillRect(-radius, -radius, radius * 2, radius * 2);
  };
  /** Share of the way from the middle to the edge, 0 to 1 and more in the corners. */
  const edge = (x: number, y: number) => Math.hypot((x / SIZE - 0.5) * 2, (y / SIZE - 0.5) * 2);
  for (let i = 0; i < 900; i++) {
    const [x, y] = [random() * SIZE, random() * SIZE];
    const far = edge(x, y);
    if (far < 0.72 + random() * 0.45) continue;
    const big = random() ** 3;
    drop(x, y, 8 + big * 74, 0.2 + 0.34 * random() + 0.2 * Math.max(0, far - 1), 0.8 + random() * 0.4);
  }
  // Runs that start near the top and at the sides.
  for (let i = 0; i < 24; i++) {
    let x = random() < 0.5 ? random() * SIZE * 0.24 : SIZE * (0.76 + random() * 0.24);
    if (i > 15) x = random() * SIZE;
    let y = i > 15 ? 0 : random() * SIZE * 0.5;
    const long = (i > 15 ? 0.05 + random() * 0.09 : 0.1 + random() * 0.34) * SIZE;
    const wide = 5 + random() * 8;
    draw.setTransform(1, 0, 0, 1, 0, 0);
    draw.beginPath();
    draw.moveTo(x, y);
    for (const end = y + long; y < end; y += 14) draw.lineTo((x += (random() - 0.5) * 5), y);
    // Several strokes on top of each other: thick in the middle, thin at the sides.
    draw.strokeStyle = 'rgb(255 255 255 / 0.13)';
    for (let layer = 1; layer <= 6; layer++) {
      draw.lineWidth = (wide * layer) / 4;
      draw.stroke();
    }
    drop(x, y, wide * 1.5, 0.6, 1.5);
  }
  // Fine spray.
  for (let i = 0; i < 420; i++) {
    const [x, y] = [random() * SIZE, random() * SIZE];
    if (edge(x, y) > 0.5 + random() * 0.4) drop(x, y, 2 + random() * 5, 0.9);
  }
  draw.setTransform(1, 0, 0, 1, 0, 0);
  return painting(draw.getImageData(0, 0, SIZE, SIZE));
}

/** Direction of the claws across the texture, and how far from its middle they start and end. */
export const CLAWS = { along: [-0.84, 0.54], reach: 0.5 } as const;

/**
 * Four claws torn across the glass, from the upper right to the lower left, with blood that runs down from them.
 * Red holds the height of the blood, like the other maps. Green tells for each run how late it gets there.
 */
export function clawsOnGlass(): Painting {
  const random = dice(1409);
  const blood = new Float32Array(SIZE * SIZE);
  const late = new Uint8Array(SIZE * SIZE);
  /** A round, soft drop. Its height adds up with what is there already. */
  const blob = (cx: number, cy: number, radius: number, height: number) => {
    for (let y = Math.max(0, Math.ceil(cy - radius)); y < Math.min(SIZE, cy + radius); y++) {
      for (let x = Math.max(0, Math.ceil(cx - radius)); x < Math.min(SIZE, cx + radius); x++) {
        const far = ((x - cx) ** 2 + (y - cy) ** 2) / (radius * radius);
        if (far < 1) blood[y * SIZE + x]! += height * (1 - far) ** 2;
      }
    }
  };
  const [ax, ay] = CLAWS.along;
  /** A point along a claw, 0 to 1, and to its side in pixels. They are not quite straight and spread a little. */
  const on = (claw: number, t: number, off = 0): Point => {
    const s = (t - 0.5) * 2 * CLAWS.reach * SIZE;
    const across = (claw - 1.5) * SIZE * (0.105 + 0.02 * t) + Math.sin(t * 2.6 + claw) * 13 + 34 * (t - 0.5) ** 2 * 4 + off;
    return [SIZE * 0.5 + ax * s - ay * across, SIZE * 0.46 + ay * s + ax * across];
  };
  const claws = [{ from: 0.13, to: 0.8, wide: 19 }, { from: 0.02, to: 0.95, wide: 30 }, { from: 0.05, to: 1, wide: 27 }, { from: 0.22, to: 0.86, wide: 15 }];
  claws.forEach(({ from, to, wide }, claw) => {
    // Each claw drags the blood into streaks that run beside each other, start late and break off early.
    const streaks = Array.from({ length: 26 }, () => ({ off: (random() - 0.5) * 2.5, from: random() ** 2 * 0.35, to: 1 - random() ** 1.3 * 0.7, high: 0.07 + random() ** 2 * 0.32, thin: 1.6 + random() ** 2 * 7.5, wave: 9 + random() * 60, phase: random() * 7 }));
    for (let t = from; t < to; t += 0.0022) {
      const u = (t - from) / (to - from);
      // Digs in quickly, thins out slowly.
      const w = wide * Math.min(1, u * 8) ** 0.7 * (1 - u) ** 0.5;
      // A thin film over the whole width, torn here and there.
      if (random() < 0.8) blob(...on(claw, t, (random() - 0.5) * w * 1.5), w * (0.45 + random() * 0.4) + 1, 0.075);
      for (const streak of streaks) {
        if (u < streak.from || u > streak.to) continue;
        const end = Math.min(1, (streak.to - u) * 7, (u - streak.from) * 14 + 0.3);
        // The hand jumps over the glass, so every streak is thick and thin by turns.
        const jumps = 0.55 + 0.45 * Math.sin(u * streak.wave + streak.phase) * Math.sin(u * streak.wave * 0.37 + streak.phase * 2);
        blob(...on(claw, t, streak.off * w + (random() - 0.5) * 1.2), Math.max(1.3, streak.thin * end * (0.55 + 0.45 * jumps) * (w / wide + 0.25)), streak.high * jumps * (0.6 + random() * 0.8));
      }
      // Pushed aside, it piles up in beads along the rim.
      if (random() < 0.16) blob(...on(claw, t, (random() < 0.5 ? -1 : 1) * w * (1.0 + random() * 0.9)), 1.4 + random() ** 3 * 6, 0.4 + random() * 0.6);
    }
  });
  const torn = blood.slice();
  claws.forEach(({ from, to }, claw) => {
    // Blood that runs down.
    const many = 5 + Math.floor(random() * 4);
    for (let i = 0; i < many; i++) {
      const [x0, y0] = on(claw, from + (0.08 + 0.8 * ((i + random()) / many)) * (to - from));
      const long = SIZE * (0.05 + random() ** 1.6 * 0.34);
      const thick = 2.4 + random() * 3.6;
      let x = x0;
      for (let y = 0; y < long; y += 2) {
        x += (random() - 0.5) * 0.9;
        const u = y / long;
        // Thin where it has run down already, with a heavy drop at its end.
        blob(x, y0 + y, thick * (1.5 - 0.6 * Math.min(1, u * 5)), 0.13 + 0.1 * u);
        const value = Math.round(18 + 237 * u);
        // Where another claw has torn already, there is nothing to wait for.
        for (let row = Math.round(y0 + y + thick); row < Math.min(SIZE, y0 + y + thick * 3); row++) {
          for (let column = Math.max(0, Math.round(x - thick * 1.9)); column < Math.min(SIZE, x + thick * 1.9); column++) if (torn[row * SIZE + column]! < 0.05) late[row * SIZE + column] = Math.max(late[row * SIZE + column]!, value);
        }
      }
      for (let k = 0; k < 5; k++) blob(x, y0 + long - k * thick * 0.55, thick * (1.75 - k * 0.2), 0.42);
    }
  });
  // Drops thrown off along the way, most of them where the hand went.
  for (let i = 0; i < 520; i++) {
    const t = random() ** 0.6 * 1.25;
    const [x, y] = on(random() * 3, t, (random() + random() - 1) * SIZE * 0.24);
    const size = 1.3 + random() ** 5 * 11;
    // Stretched in the direction of the blow.
    for (let k = 0; k < 4; k++) blob(x + ax * size * k * 0.5, y + ay * size * k * 0.5, size * (1 - k * 0.2), 0.55);
  }
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  // However much there is, the height keeps rising a little, so thick blood never turns flat.
  blood.forEach((height, i) => data.set([255 * (1 - Math.exp(-height * 0.95)), late[i]!, 0, 255], i * 4));
  return painting(new ImageData(data, SIZE, SIZE));
}

/** Acid that burst on the glass right in front of your eyes and runs down. A height map, like the blood. */
export function acidOnGlass(): Painting {
  const random = dice(2311);
  const draw = canvas();
  draw.fillStyle = '#000';
  draw.fillRect(0, 0, SIZE, SIZE);
  draw.globalCompositeOperation = 'lighter';
  const blob = (x: number, y: number, radius: number, strength: number) => {
    const soft = draw.createRadialGradient(x, y, 0, x, y, radius);
    soft.addColorStop(0, `rgb(255 255 255 / ${strength})`);
    soft.addColorStop(0.5, `rgb(255 255 255 / ${strength * 0.6})`);
    soft.addColorStop(1, 'rgb(255 255 255 / 0)');
    draw.fillStyle = soft;
    draw.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  };
  const [cx, cy] = [SIZE * 0.47, SIZE * 0.45];
  for (let i = 0; i < 70; i++) {
    const angle = random() * Math.PI * 2;
    const far = random() ** 0.8 * SIZE * 0.3;
    blob(cx + Math.cos(angle) * far, cy + Math.sin(angle) * far * 0.8, 30 + random() * 95, 0.1 + random() * 0.14);
  }
  // Fingers thrown outwards, thinning into drops.
  for (let i = 0; i < 46; i++) {
    const angle = random() * Math.PI * 2;
    const long = SIZE * (0.24 + random() * 0.34);
    const wide = 10 + random() * 26;
    for (let at = SIZE * 0.12; at < long; at += wide * 0.3) blob(cx + Math.cos(angle) * at, cy + Math.sin(angle) * at, wide * (1.25 - at / long), 0.13);
    blob(cx + Math.cos(angle) * long * 1.12, cy + Math.sin(angle) * long * 1.12, wide * 0.9, 0.7);
  }
  // Runs.
  draw.lineCap = 'round';
  draw.lineJoin = 'round';
  draw.strokeStyle = 'rgb(255 255 255 / 0.1)';
  for (let i = 0; i < 26; i++) {
    // From everywhere in the splash, most of them from its middle.
    const across = random() + random() - 1;
    let x = cx + across * SIZE * 0.36;
    const top = cy + (random() * 0.3 - 0.06 - Math.abs(across) * 0.12) * SIZE;
    const wide = 8 + random() * 14;
    draw.beginPath();
    draw.moveTo(x, top);
    const end = top + SIZE * (0.14 + random() * 0.4);
    for (let y = top; y < end; y += 16) draw.lineTo((x += (random() - 0.5) * 5), y);
    for (let layer = 1; layer <= 7; layer++) {
      draw.lineWidth = (wide * layer) / 4;
      draw.stroke();
    }
    blob(x, end, wide * 1.5, 0.6);
  }
  return painting(draw.getImageData(0, 0, SIZE, SIZE));
}

/** Drops of water. Red and green hold the way the surface faces, blue how thick the water is there. */
export function dropsOnGlass(): Painting {
  const random = dice(5);
  const image = new ImageData(SIZE, SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) image.data.set([128, 128, 0, 255], i * 4);
  for (let i = 0; i < 520; i++) {
    const radius = 3 + random() ** 4 * 34;
    const [cx, cy] = [random() * SIZE, random() * SIZE];
    const tall = 1 + random() * 0.35;
    const [wave, turn] = [0.05 + random() * 0.1, random() * 6];
    // Small ones dry first.
    const lasting = 0.35 + 0.65 * Math.min(1, radius / 16) * (0.6 + 0.4 * random());
    for (let y = Math.max(0, Math.floor(cy - radius * 1.6)); y < Math.min(SIZE, cy + radius * 1.6); y++) {
      for (let x = Math.max(0, Math.floor(cx - radius * 1.2)); x < Math.min(SIZE, cx + radius * 1.2); x++) {
        const [dx, dy] = [(x - cx) / radius, (y - cy) / (radius * tall)];
        const far = Math.hypot(dx, dy) * (1 + wave * Math.sin(3 * Math.atan2(dy, dx) + turn));
        const at = (y * SIZE + x) * 4;
        const thick = (1 - far * far) * lasting;
        if (far >= 1 || thick * 255 <= image.data[at + 2]!) continue;
        image.data[at] = 128 + 127 * dx;
        image.data[at + 1] = 128 + 127 * dy;
        image.data[at + 2] = 255 * thick;
      }
    }
  }
  return painting(image);
}

/**
 * Thick poison, as height from 0 to 1. Red holds long tongues, green round lumps. It repeats without a seam in both
 * directions, so it can keep running down for as long as it likes.
 */
export function poisonOnGlass(): Painting {
  const size = 256;
  const random = dice(3119);
  const pixels = new Float32Array(size * size * 4);
  const pile = (channel: number, amount: number, wide: readonly [number, number], tall: readonly [number, number]) => {
    for (let n = 0; n < amount; n++) {
      const [x, y] = [random() * size, random() * size];
      const a = size * (wide[0] + (wide[1] - wide[0]) * random());
      const b = size * (tall[0] + (tall[1] - tall[0]) * random());
      const [reachX, reachY] = [Math.ceil(Math.min(size / 2 - 1, a * 2.8)), Math.ceil(Math.min(size / 2 - 1, b * 2.8))];
      const high = 0.4 + 0.6 * random();
      for (let j = -reachY; j <= reachY; j++) for (let i = -reachX; i <= reachX; i++) {
        const [px, py] = [(Math.floor(x) + i + size) % size, (Math.floor(y) + j + size) % size];
        // Heavier at the lower end, as drops are.
        const narrow = 1 + 0.55 * (j / (b * 2.8));
        pixels[(py * size + px) * 4 + channel]! += high * Math.exp(-0.5 * ((i * narrow) / a) ** 2 - 0.5 * (j / b) ** 2);
      }
    }
    // Spread evenly from 0 to 1, whatever came out.
    let [sum, squares] = [0, 0];
    for (let i = channel; i < pixels.length; i += 4) [sum, squares] = [sum + pixels[i]!, squares + pixels[i]! ** 2];
    const middle = sum / (size * size);
    const wideness = Math.sqrt(squares / (size * size) - middle * middle);
    for (let i = channel; i < pixels.length; i += 4) pixels[i] = 1 / (1 + Math.exp((-1.55 * (pixels[i]! - middle)) / wideness));
  };
  pile(0, 95, [0.018, 0.042], [0.09, 0.19]);
  pile(1, 210, [0.018, 0.04], [0.018, 0.045]);
  return { size, pixels };
}

const painting = ({ data }: ImageData): Painting => ({ size: SIZE, pixels: new Uint8Array(data.buffer as ArrayBuffer) });

/** Everything that can be on the glass. */
export const PAINTINGS = { uCracks: crackedGlass, uBloodMap: bloodOnGlass, uDrops: dropsOnGlass, uAcidMap: acidOnGlass, uClaws: clawsOnGlass, uPoison: poisonOnGlass } as const;
export type PaintingName = keyof typeof PAINTINGS;
