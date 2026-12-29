import { DIFFICULTIES, FIRST_MEETING, LAST_TIER, MASTERS, SPAWN, TIERS, WORD_PACE, ZOMBIES, type Difficulty, type ZombieKind } from '../config/tuning';
import type { Zombie } from './simulation';

const KINDS = Object.keys(ZOMBIES) as ZombieKind[];
const REGULAR = KINDS.filter((kind) => !ZOMBIES[kind].master);

/** Seconds between two words, after this many kills. */
export function intervalAt(kills: number, tier: number, difficulty: Difficulty = DIFFICULTIES[1]): number {
  let { interval } = TIERS[tier]!;
  const last = TIERS.length - 1;
  if (tier === last) interval = Math.max(LAST_TIER.least, interval * LAST_TIER.by ** (Math.max(0, kills - TIERS[last]!.fromKills) / 10));
  return interval / WORD_PACE[difficulty];
}

/** The kills at which master number `i` comes, and which one it is. */
export function masterAt(i: number): { kills: number; kind: ZombieKind } {
  const { first, thenFrom, every } = MASTERS;
  return { kills: first[i] ?? thenFrom + (i - first.length) * every, kind: i % 2 === 0 ? 'conductor' : 'hive' };
}

export interface Now {
  readonly kills: number;
  readonly tier: number;
  readonly zombies: readonly Zombie[];
}

/** Decides who comes next, and when. */
export class Arrivals {
  private wait: number = SPAWN.firstDelay;
  /** Nobody comes at all for this long, not even to an empty platform. */
  private paused = 0;
  /** Types that have been introduced. */
  private readonly met = new Set<ZombieKind>(['walker']);
  private newFrom = 0;
  /** The newcomer that has the platform to itself. */
  private alone: { id: number; left: number } | null = null;
  /** Seconds since the last arrival. */
  private since = 0;
  private masters = 0;
  private waited = 0;
  /** Seconds until the master that is due steps out, once the platform is ready for it. */
  private hush: number | null = null;
  /** True for one step: from now on it is quiet, because a master comes. */
  hushed = false;

  /** `ready` tells whether a type can be drawn yet. */
  constructor(
    private readonly random: () => number,
    private readonly difficulty: Difficulty,
    private readonly ready: (kind: ZombieKind) => boolean,
  ) {}

  /** Who should arrive now, or null. Tell `arrived` or `failed` what came of it. */
  next(dt: number, now: Now): ZombieKind | null {
    const { kills, tier, zombies } = now;
    this.hushed = false;
    this.paused = Math.max(0, this.paused - dt);
    this.wait -= dt;
    this.since += dt;
    if (zombies.some((z) => ZOMBIES[z.kind].master)) {
      this.wait = MASTERS.rest;
      return null;
    }
    if (zombies.length === 0) this.wait = Math.min(this.wait, SPAWN.idle);
    if (this.alone) {
      this.alone.left -= dt;
      if (this.alone.left <= 0 || !zombies.some((z) => z.id === this.alone!.id)) this.alone = null;
      else return null;
    }
    const master = masterAt(this.masters);
    if (kills >= master.kills && this.ready(master.kind)) {
      this.waited += dt;
      const come = zombies.length <= MASTERS.company || this.waited > MASTERS.patience;
      if (this.hush === null) {
        if (!come || !this.isTime) return null;
        this.hush = MASTERS.hush;
        this.hushed = true;
      }
      this.hush -= dt;
      return this.hush <= 0 && this.isTime ? master.kind : null;
    }
    const stranger = REGULAR.find((kind) => ZOMBIES[kind].tier <= tier && !this.met.has(kind) && this.ready(kind));
    if (stranger && kills >= this.newFrom) return this.isTime && (this.since >= FIRST_MEETING.before || zombies.length === 0) ? stranger : null;
    return this.isTime ? this.choose(zombies) : null;
  }

  private get isTime(): boolean {
    return this.wait <= 0 && this.paused === 0;
  }

  arrived(zombie: Zombie, { kills, tier }: Now): void {
    this.since = 0;
    const { kind, id } = zombie;
    const { words, master } = ZOMBIES[kind];
    // Every word counts: a Brute with three of them takes three turns.
    this.wait = intervalAt(kills, tier, this.difficulty) * words;
    if (master) {
      this.masters++;
      this.waited = 0;
      this.hush = null;
    } else if (!this.met.has(kind)) {
      this.met.add(kind);
      this.newFrom = kills + FIRST_MEETING.killsBetween;
      this.alone = { id, left: FIRST_MEETING.after };
    }
  }

  /** There was no room or no word. Tries again in a moment. */
  failed(): void {
    this.wait = SPAWN.retry;
  }

  pause(seconds: number): void {
    this.paused = Math.max(this.paused, seconds);
  }

  private choose(zombies: readonly Zombie[]): ZombieKind {
    const free = REGULAR.filter((kind) => {
      const { most = Infinity } = ZOMBIES[kind];
      return this.met.has(kind) && this.ready(kind) && zombies.filter((z) => z.kind === kind).length < most;
    });
    let at = this.random() * free.reduce((sum, kind) => sum + ZOMBIES[kind].share, 0);
    return free.find((kind) => (at -= ZOMBIES[kind].share) < 0) ?? 'walker';
  }
}
