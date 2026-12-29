import * as THREE from 'three';
import { Ribbons } from './ribbons';

const PARTS = 9;
/** Seconds an arc lasts, and how often it finds a new way through the air. */
const LASTS = 0.34;
const CHANGES = 0.05;

interface Arc {
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  left: number;
  next: number;
  readonly path: THREE.Vector3[];
}

/** The chain laser jumping from one zombie to the next, like lightning between two poles. */
export class Arcs {
  readonly ribbons = new Ribbons(PARTS * 4 * 2, { glowing: true, halo: 0.7 });
  /** Less bright, for players who can't bear flashing. */
  gentle = false;
  private readonly live: Arc[] = [];

  strike(from: THREE.Vector3, to: THREE.Vector3): void {
    if (this.live.length >= 4) this.live.shift();
    this.live.push({ from: from.clone(), to: to.clone(), left: LASTS, next: 0, path: Array.from({ length: PARTS + 1 }, () => new THREE.Vector3()) });
  }

  update(dt: number): void {
    const { ribbons, live } = this;
    ribbons.begin();
    for (const arc of live) {
      arc.next -= dt;
      if (arc.next <= 0) {
        arc.next = CHANGES;
        const wild = 0.1 + arc.from.distanceTo(arc.to) * 0.045;
        arc.path.forEach((at, i) => {
          const t = i / PARTS;
          const free = Math.sin(Math.PI * t) * wild;
          at.lerpVectors(arc.from, arc.to, t);
          at.x += (Math.random() * 2 - 1) * free;
          at.y += (Math.random() * 2 - 1) * free + Math.sin(Math.PI * t) * 0.18;
          at.z += (Math.random() * 2 - 1) * free;
        });
      }
      const bright = (arc.left / LASTS) ** 0.6 * (this.gentle ? 0.25 : 1);
      for (let i = 0; i < PARTS; i++) {
        ribbons.add(arc.path[i]!, arc.path[i + 1]!, 5.5 * bright, 2.6 * bright, 10 * bright, 0.05);
        // The thin white-hot middle.
        ribbons.add(arc.path[i]!, arc.path[i + 1]!, 4 * bright, 4 * bright, 5 * bright, 0.012);
      }
      arc.left -= dt;
    }
    ribbons.end();
    while (live[0] && live[0].left <= 0) live.shift();
  }

  clear(): void {
    this.live.length = 0;
  }
}
