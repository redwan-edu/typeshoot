import { CANISTER, POWERS, ZOMBIES, type PowerKind } from '../config/tuning';
import type { Word, Zombie } from './simulation';

/** A power-up waiting to be shot, hanging from the ceiling. */
export interface Canister {
  readonly kind: PowerKind;
  readonly word: Word;
  readonly x: number;
  readonly distance: number;
  /** Seconds since it started to come down. */
  time: number;
  /** Seconds it has been on its way up again, unused. */
  leaving: number;
}

const KINDS: readonly PowerKind[] = ['freeze', 'chain', 'shockwave'];

/** The canister, and the power-ups that are at work. */
export class Powers {
  canister: Canister | null = null;
  /** Seconds the zombies stay frozen. */
  frozen = 0;
  /** Kills that will still jump to the nearest zombie. */
  chains = 0;
  private wait: number;
  private last: PowerKind | null = null;

  constructor(private readonly random: () => number) {
    this.wait = this.pause() / 2;
  }

  /** How fast the zombies' world runs. */
  get pace(): number {
    return this.frozen > 0 ? POWERS.freeze.pace : 1;
  }

  /** False while it is still coming down or already leaving. */
  get canBeShot(): boolean {
    return this.canister !== null && this.canister.time >= CANISTER.lower && this.canister.leaving === 0;
  }

  /** `write` finds a word for a new canister. It stays as long as you are typing its word. */
  update(dt: number, kills: number, zombies: readonly Zombie[], busy: boolean, write: () => Word | null): void {
    this.frozen = Math.max(0, this.frozen - dt);
    const { canister } = this;
    if (canister) {
      canister.time += dt;
      if (canister.leaving > 0 || (canister.time > CANISTER.lower + CANISTER.stays && !busy)) canister.leaving += dt;
      if (canister.leaving > CANISTER.lower) this.canister = null;
      return;
    }
    if (kills < CANISTER.fromKills) return;
    this.wait -= dt;
    if (this.wait > 0 || zombies.length < CANISTER.crowd) return;
    const word = write();
    if (!word) return;
    const kinds = KINDS.filter((kind) => kind !== this.last);
    const kind = kinds[Math.floor(this.random() * kinds.length)]!;
    // Well clear of a master, who is tall enough to stand in front of it.
    const clear = CANISTER.places.filter((x) => zombies.every((z) => !ZOMBIES[z.kind].master || Math.abs(z.x - x) > 1.6));
    const places = clear.length > 0 ? clear : CANISTER.places;
    this.canister = { kind, word, x: places[Math.floor(this.random() * places.length)]!, distance: CANISTER.distance, time: 0, leaving: 0 };
    this.last = kind;
    this.wait = this.pause();
  }

  /** Uses up the canister. The shockwave itself is up to the simulation. */
  use(): PowerKind {
    const { kind } = this.canister!;
    this.canister = null;
    if (kind === 'freeze') this.frozen = POWERS.freeze.lasts;
    if (kind === 'chain') this.chains = POWERS.chain.kills;
    return kind;
  }

  private pause(): number {
    const [short, long] = CANISTER.every;
    return short + this.random() * (long - short);
  }
}
