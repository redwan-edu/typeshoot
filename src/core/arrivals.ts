import { BREAK, countOf, levelOf, type Level } from '../config/levels';
import { DIFFICULTIES, FIRST_MEETING, MASTERS, SPAWN, WORD_PACE, ZOMBIES, type Difficulty, type MasterKind, type ZombieKind } from '../config/tuning';
import type { Zombie } from './simulation';

const KINDS = Object.keys(ZOMBIES) as ZombieKind[];
const REGULAR = KINDS.filter((kind) => !ZOMBIES[kind].master);

/** Seconds between two words in this level. */
export function intervalIn(level: number, difficulty: Difficulty = DIFFICULTIES[1]): number {
  return levelOf(level).interval / WORD_PACE[difficulty];
}

/** Decides who comes next, and when, and which level it is. */
export class Arrivals {
  /** Counts from 1. */
  level = 0;
  /** Levels in which nobody was left. */
  cleared = 0;
  /** True for one step: from now on it is quiet, because a master comes. */
  hushed = false;
  /** This level has just begun, or everyone in it is dead. */
  private news: 'begins' | 'cleared' | null = null;

  private rules!: Level;
  /** Who is still to come in this level. */
  private toCome = 0;
  private masters: MasterKind[] = [];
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
  private waited = 0;
  /** Seconds until the first master steps out, once the platform is ready for it. */
  private hush: number | null = null;
  /** Seconds since nobody was left. */
  private empty = 0;

  /** `ready` tells whether a type can be drawn yet. */
  constructor(
    private readonly random: () => number,
    private readonly difficulty: Difficulty,
    private readonly ready: (kind: ZombieKind) => boolean,
  ) {
    this.begin(1);
  }

  /** Goes to this level at once. */
  begin(level: number): void {
    this.level = level;
    this.rules = levelOf(level);
    this.toCome = this.rules.zombies;
    this.masters = [...this.rules.masters];
    this.wait = SPAWN.firstDelay;
    this.hush = null;
    this.empty = this.waited = 0;
    this.news = 'begins';
  }

  /** Everyone in this level, and how many of them are dead when so many are on the platform. */
  progress(present: number): { killed: number; total: number } {
    const total = countOf(this.rules);
    return { killed: Math.max(0, total - this.toCome - this.masters.length - present), total };
  }

  /** Who should arrive now, or null. Tell `arrived` or `failed` what came of it. */
  next(dt: number, zombies: readonly Zombie[]): ZombieKind | null {
    this.hushed = false;
    this.paused = Math.max(0, this.paused - dt);
    this.wait -= dt;
    this.since += dt;
    if (this.toCome === 0 && this.masters.length === 0) {
      this.rest(dt, zombies);
      return null;
    }
    if (this.toCome === 0) return this.nextMaster(dt, zombies);
    if (zombies.length === 0) this.wait = Math.min(this.wait, SPAWN.idle);
    if (this.alone) {
      this.alone.left -= dt;
      if (this.alone.left <= 0 || !zombies.some((z) => z.id === this.alone!.id)) this.alone = null;
      else return null;
    }
    if (!this.isTime || zombies.length >= this.rules.crowd) return null;
    const stranger = REGULAR.find((kind) => ZOMBIES[kind].level <= this.level && !this.met.has(kind) && this.ready(kind));
    if (stranger && this.newFrom <= 0) return this.since >= FIRST_MEETING.before || zombies.length === 0 ? stranger : null;
    return this.choose(zombies);
  }

  /** What has happened to the level since the last call. */
  takeNews(): 'begins' | 'cleared' | null {
    const { news } = this;
    this.news = null;
    return news;
  }

  private get isTime(): boolean {
    return this.wait <= 0 && this.paused === 0;
  }

  /** Nobody is left to come. Once nobody is left at all, the level is cleared, and after a moment the next one begins. */
  private rest(dt: number, zombies: readonly Zombie[]): void {
    this.empty = zombies.length > 0 ? 0 : this.empty + dt;
    if (this.cleared < this.level && this.empty >= BREAK.after) {
      this.cleared = this.level;
      this.news = 'cleared';
    }
    if (this.empty >= BREAK.after + BREAK.lasts) this.begin(this.level + 1);
  }

  /** The masters come at the end. Several of them come one after the other, as long as there is room. */
  private nextMaster(dt: number, zombies: readonly Zombie[]): MasterKind | null {
    const kind = this.masters[0]!;
    if (!this.ready(kind)) return null;
    const here = zombies.filter((z) => ZOMBIES[z.kind].master);
    if (here.length > 0) {
      const most = MASTERS.together[kind];
      return this.isTime && here.filter((z) => z.kind === kind).length < most ? kind : null;
    }
    this.waited += dt;
    if (this.hush === null) {
      if ((zombies.length > MASTERS.company && this.waited < MASTERS.patience) || !this.isTime) return null;
      this.hush = MASTERS.hush;
      this.hushed = true;
    }
    this.hush -= dt;
    return this.hush <= 0 && this.isTime ? kind : null;
  }

  arrived({ kind, id }: Zombie): void {
    this.since = 0;
    this.newFrom--;
    if (ZOMBIES[kind].master) {
      this.masters.shift();
      this.waited = 0;
      this.hush = null;
      this.wait = MASTERS.apart;
      return;
    }
    this.toCome--;
    // Every word counts: a Brute with three of them takes three turns.
    this.wait = intervalIn(this.level, this.difficulty) * ZOMBIES[kind].words;
    if (this.met.has(kind)) return;
    this.met.add(kind);
    this.newFrom = FIRST_MEETING.between;
    this.alone = { id, left: FIRST_MEETING.after };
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
