import { PAINTINGS, type Painting, type PaintingName } from './visorDamage';

export interface Painted {
  readonly name: PaintingName;
  readonly painting: Painting;
}

// Painting takes a third of a second, which would stop the start page several times.
for (const [name, paint] of Object.entries(PAINTINGS)) {
  const painting = paint();
  postMessage({ name: name as PaintingName, painting } satisfies Painted, { transfer: [painting.pixels.buffer] });
}
