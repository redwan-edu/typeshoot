import { PILLARS, ZOMBIES, type ZombieKind } from '../config/tuning';
import { Simulation, makeZombie, type Zombie } from '../core/simulation';

/** Who stands around behind the title: types that are loaded from the start. */
const CAST: readonly { readonly kind: ZombieKind; readonly x: number; readonly distance: number }[] = [
  { kind: 'walker', x: 1.3, distance: 8.6 },
  { kind: 'spitter', x: -0.9, distance: 11.5 },
  { kind: 'walker', x: 3.6, distance: 13 },
  { kind: 'runner', x: 0.3, distance: 17.5 },
  { kind: 'walker', x: -3.4, distance: 20 },
];
/** Where they stay, in metres from the barricade. Nobody comes close: the fog keeps most of them hidden. */
const NEAREST = 7.8;
const FARTHEST = 21;

interface Wish {
  /** Seconds until it thinks of something else. */
  left: number;
  walks: boolean;
  facing: number;
  pace: number;
}

/** The live station behind the title: a few zombies who haven't noticed you yet, shifting about in the fog. */
export class TitleShow extends Simulation {
  private readonly wishes = new Map<Zombie, Wish>();
  private age = 0;

  constructor(private readonly chance: () => number = Math.random) {
    super(chance);
    this.spawningOff = this.damageOff = true;
    this.zombies = CAST.map((one, i) => makeZombie({ ...one, id: -1 - i, facing: (chance() - 0.5) * 1.6 }));
    for (const z of this.zombies) this.wishes.set(z, { left: chance() * 5, walks: false, facing: z.facing, pace: 0 });
  }

  /** None of them has a word yet. */
  override isVisible(): boolean {
    return false;
  }

  /** Takes the place of `update`. */
  drift(dt: number): void {
    this.age += dt;
    // You shift your weight as well.
    this.player.x = Math.sin(this.age * 0.13) * 0.34;
    for (const z of this.zombies) {
      const wish = this.wishes.get(z)!;
      wish.left -= dt;
      if (wish.left <= 0) this.think(z, wish);
      const turn = Math.atan2(Math.sin(wish.facing - z.facing), Math.cos(wish.facing - z.facing));
      z.facing += Math.max(-0.7, Math.min(0.7, turn * 1.4)) * dt;
      z.speed += ((wish.walks ? wish.pace : 0) - z.speed) * Math.min(1, dt * 2.2);
      z.x += Math.sin(z.facing) * z.speed * dt;
      z.distance -= Math.cos(z.facing) * z.speed * dt;
      this.keepClear(z, dt);
    }
  }

  private think(z: Zombie, wish: Wish): void {
    const { chance } = this;
    wish.walks = !wish.walks && chance() < 0.75;
    wish.left = wish.walks ? 3 + chance() * 5 : 2.5 + chance() * 6;
    wish.pace = 0.3 + chance() * 0.22;
    // Mostly across the platform, and back into the fog when it has come too far.
    const across = z.x > 0.8 ? -1 : z.x < -0.8 ? 1 : chance() < 0.5 ? -1 : 1;
    const away = z.distance < NEAREST + 2.5 ? 2.3 : z.distance > FARTHEST - 2.5 ? 0.6 : 0.9 + chance() * 1.1;
    wish.facing = wish.walks ? across * away : (chance() - 0.5) * 1.5;
  }

  /** Not into the pillars, each other, or out of the fog. */
  private keepClear(z: Zombie, dt: number): void {
    const push = (x: number, distance: number, room: number) => {
      const [dx, dd] = [z.x - x, z.distance - distance];
      const far = Math.hypot(dx, dd) || 0.01;
      if (far >= room) return;
      z.x += (dx / far) * dt * 0.8;
      z.distance += (dd / far) * dt * 0.8;
    };
    for (const p of PILLARS) push(p.x, p.distance, p.halfSize * 1.4 + ZOMBIES[z.kind].radius);
    for (const other of this.zombies) if (other !== z) push(other.x, other.distance, 1.1);
    z.x = Math.max(-4.1, Math.min(4.4, z.x));
    z.distance = Math.max(NEAREST, Math.min(FARTHEST, z.distance));
  }
}
