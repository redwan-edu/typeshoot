import {
  AROUND_YOU, ARRIVED, ATTACKS, ATTACK_FIRST_DELAY, BODIES, BURST_RADIUS, DEATH, KNEELS, LANES, LUNGE_RANGE, MASTERS, PILLARS, PLAYER, SCREAM_BOOST, SLOW, SPAWN, SPREE, STRIKES, STUMBLE, SWING_END, SWIPE, THROWN, TIERS, VANISHED_FOR, ZOMBIES, nearest,
  type AttackKind, type Difficulty, type PowerKind, type ZombieKind,
} from '../config/tuning';
import { movePlayer, type PlayerBody } from '../player/movement';
import { Score } from '../score/score';
import { TypingStats } from '../score/typingStats';
import { WordBag } from '../typing/words';
import { canSee } from '../world/sight';
import { ROUTES, follow, lastsFor, type Entrance, type Place } from '../zombies/entrances';
import { Arrivals } from './arrivals';
import { apart, laneFits, roomAt, separate, shuffle, step, turnAndMeasure, type Walker } from './crowd';
import { Powers, type Canister } from './powers';
import { SlowMotion } from './slowMotion';

interface Spot {
  x: number;
  distance: number;
}

export type Hand = 'l' | 'r';

/** What a zombie is busy with. `time` counts seconds since it began. */
export type Doing =
  | { readonly name: 'walking' }
  | { readonly name: 'entering'; readonly way: Entrance; time: number }
  | { readonly name: 'stumbling'; time: number }
  /** The Brute, down on one knee. */
  | { readonly name: 'kneeling'; time: number }
  /** Warning, then the attack itself. Details are in `Simulation.attack`. */
  | { readonly name: 'attacking'; readonly kind: AttackKind; time: number; readonly from: Spot }
  /** Bouncing off the barricade after a lunge that missed. */
  | { readonly name: 'reeling'; time: number; readonly from: Spot; readonly to: Spot }
  /** At the barricade: raises a hand and strikes at you. */
  | { readonly name: 'striking'; time: number; readonly hand: Hand; landed: boolean }
  /** Thrown back by the shockwave, then getting up. */
  | { readonly name: 'thrown'; time: number; readonly flight: number; readonly lasts: number; readonly from: Spot; readonly to: Spot }
  /** When you die: leaps over the barricade, and then tears at you. `blow` is the time since it last raised a hand. */
  | { readonly name: 'pouncing'; time: number; readonly from: Spot; readonly to: Spot }
  | { readonly name: 'mauling'; time: number; hand: Hand; blow: number };

/** A dead zombie on the floor, where it was when it died. */
export interface Body extends Spot {
  readonly id: number;
  readonly kind: ZombieKind;
}

/** Something to type: on a forehead, or on a canister. Spaces are filled in by themselves. */
export interface Word {
  readonly text: string;
  /** Letters already burned off, spaces included. */
  typed: number;
  /** Which of the zombie's heads it is on. Only The Hive has more than one. */
  readonly head: number;
}

export interface Zombie extends Walker {
  readonly id: number;
  readonly kind: ZombieKind;
  /** What can be typed now: one word, or one for each living head of The Hive. */
  words: Word[];
  /** What comes after that. Null is a word that is chosen when its turn comes. */
  coming: readonly (string | null)[];
  /** Its own share of the usual speed, so a crowd never walks in step. */
  readonly pace: number;
  lane: number;
  /** Height of the floor under it. 0 except while it climbs in. */
  height: number;
  doing: Doing;
  attackIn: number;
  stumbleIn: number;
  /** Seconds until it raises a hand, once it is at the barricade. */
  strikeIn: number;
  /** The body it is climbing over. */
  over: number | null;
}

export interface Attack {
  readonly kind: AttackKind;
  readonly zombieId: number;
  /** Middle of the danger area on the walkway. */
  readonly x: number;
  readonly low: number;
  readonly high: number;
  /** Seconds until it lands. */
  timeLeft: number;
}

/** What the weapon is locked onto. Without a zombie it is the canister. */
export interface Target {
  readonly word: Word;
  readonly zombie: Zombie | null;
}

/** What hurt the player. */
export type Cause = 'claw' | AttackKind;
/** What took a word from a zombie: your gun, a bursting Bloater, or the chain laser. */
export type Blow = 'shot' | 'burst' | 'chain';

export type GameEvent =
  /** `letter` counts from 0. Without a zombie the shot hits the canister. `final` finishes the word. */
  | { type: 'shot'; zombieId: number | null; head: number; letter: number; length: number; final: boolean }
  | { type: 'misfire' }
  /** Everything falls silent: a master is about to appear. */
  | { type: 'hush' }
  /** A master steps out of the tunnel. */
  | { type: 'arrived'; kind: ZombieKind; zombieId: number }
  /** It lost a word but lives. `left` counts the words it still has. */
  | { type: 'wounded'; kind: ZombieKind; zombieId: number; head: number; left: number; by: Blow }
  /** `forward` tells whether it falls on its face or on its back. */
  | { type: 'killed'; kind: ZombieKind; zombieId: number; head: number; by: Blow; forward: boolean }
  /** You shot one that had nearly reached you. */
  | { type: 'closeCall'; zombieId: number }
  /** Several kills in quick succession. */
  | { type: 'spree' }
  | { type: 'chained'; from: number; to: number; head: number }
  | { type: 'canister'; kind: PowerKind }
  | { type: 'power'; kind: PowerKind }
  | { type: 'blackout' }
  | { type: 'warning'; kind: AttackKind; zombieId: number }
  /** An attack comes down, whether or not you were standing there. */
  | { type: 'landed'; kind: AttackKind; x: number }
  /** It raises a hand to strike. */
  | { type: 'raised'; zombieId: number }
  /** A hand comes down, whether or not it reaches you. */
  | { type: 'swipe'; zombieId: number; hand: Hand; hits: boolean }
  | { type: 'strike'; strikes: number; cause: Cause; zombieId: number; hand: Hand }
  /** It has leapt over the barricade, onto you. */
  | { type: 'pounced'; zombieId: number }
  /** One of the blows while you lie on the floor. They cost nothing any more. */
  | { type: 'maul'; zombieId: number; hand: Hand }
  | { type: 'pushback' }
  | { type: 'death'; cause: Cause; zombieId: number };

const REEL_TIME = 2.2;

/** Fills in everything about a zombie that has a usual starting value. */
export function makeZombie({ word, typed = 0, ...about }: Pick<Zombie, 'id' | 'kind'> & Partial<Zombie> & { word?: string; typed?: number }): Zombie {
  const x = about.x ?? 0;
  return {
    x, distance: SPAWN.distance, lane: x, drift: 0, speed: 0, facing: 0, pace: 1, height: 0, doing: { name: 'walking' }, attackIn: ATTACK_FIRST_DELAY, stumbleIn: 3, strikeIn: SWIPE.first, over: null,
    words: word === undefined ? [] : [{ text: word, typed, head: 0 }], coming: [], ...about,
  };
}

const finished = ({ text, typed }: Word): boolean => typed >= text.length;

/** Words it still takes to kill this zombie. */
export const wordsLeft = (z: Zombie): number => z.words.length + z.coming.length;

const lettersIn = (text: string): number => text.replaceAll(' ', '').length;

export interface RunOptions {
  difficulty?: Difficulty;
  /** Whether a type of zombie can be drawn yet. Until then it doesn't arrive. */
  ready?: (kind: ZombieKind) => boolean;
}

/** All gameplay rules. Knows nothing about graphics, so it can be tested on its own. */
export class Simulation {
  readonly player: PlayerBody = { x: 0, velocity: 0, against: 0 };
  readonly score = new Score();
  readonly typing = new TypingStats();
  readonly powers: Powers;
  readonly difficulty: Difficulty;
  zombies: Zombie[] = [];
  /** The dead that still lie around, oldest first. */
  bodies: Body[] = [];
  attack: Attack | null = null;
  /** The word the weapon is locked onto. */
  locked: Word | null = null;
  moveDirection = 0;
  strikes = 0;
  kills = 0;
  time = 0;
  /** Seconds the station stays dark. Only The Conductor's words can be seen then. */
  blackout = 0;
  /** What killed the player, and how many seconds ago. */
  death: { readonly cause: Cause; readonly zombieId: number; time: number } | null = null;
  invulnerableFor = 0;
  /** Developer option: attacks never cost a strike. */
  damageOff = false;
  /** Developer option: added to the tier reached through kills. */
  tierBoost = 0;
  /** Developer option: no new zombies arrive by themselves. */
  spawningOff = false;
  /** False when the dead turn to ash, so nobody has to climb over them. */
  bodiesStay = true;

  private nextId = 1;
  private readonly arrivals: Arrivals;
  private readonly bag: WordBag;
  /** Words that something else took away while you may still be typing them. */
  private vanished: { text: string; typed: number; left: number; following: boolean }[] = [];
  private events: GameEvent[] = [];
  private readonly slow = new SlowMotion();
  /** Seconds of your own time in which nothing can hurt you, because a master is dying. */
  private safeFor = 0;
  /** Seconds of your own time until the next close call may slow everything down. */
  private closeCallIn = 0;
  /** How long ago the last kills were. */
  private lately: number[] = [];

  constructor(private readonly random: () => number = Math.random, { difficulty = 'normal', ready = () => true }: RunOptions = {}) {
    this.difficulty = difficulty;
    this.arrivals = new Arrivals(random, difficulty, ready);
    this.bag = new WordBag(random);
    this.powers = new Powers(random);
  }

  get tier(): number {
    const earned = TIERS.filter((t) => this.kills >= t.fromKills).length - 1;
    return Math.min(earned + this.tierBoost, TIERS.length - 1);
  }

  get target(): Target | null {
    const word = this.locked;
    return word && { word, zombie: this.zombies.find((z) => z.words.includes(word)) ?? null };
  }

  get canister(): Canister | null {
    return this.powers.canister;
  }

  get dead(): boolean {
    return this.death !== null;
  }

  /** How fast the world around you runs now: 1 is normal. Pass `update` that much less time. */
  get pace(): number {
    return this.slow.pace;
  }

  private get untouchable(): boolean {
    return this.invulnerableFor > 0 || this.safeFor > 0;
  }

  /** Whether you can read this zombie's words, and shoot it. */
  isVisible(zombie: Zombie): boolean {
    if (this.blackout > 0 && zombie.kind !== 'conductor') return false;
    if (zombie.distance > (ZOMBIES[zombie.kind].wordsFrom ?? Infinity)) return false;
    if (zombie.doing.name === 'entering' && zombie.doing.time < ROUTES[zombie.doing.way].shownFrom) return false;
    return canSee(this.player.x, zombie.x, zombie.distance);
  }

  /** Everything that can be typed now, nearest first. */
  targets(): Target[] {
    const near = this.zombies.filter((z) => this.isVisible(z)).sort((a, b) => a.distance - b.distance);
    const seen: Target[] = near.flatMap((zombie) => zombie.words.map((word) => ({ word, zombie })));
    const { canister, canBeShot } = this.powers;
    if (canister && canBeShot && this.blackout === 0) seen.push({ word: canister.word, zombie: null });
    return seen;
  }

  /** Returns everything that happened since the last call. */
  takeEvents(): GameEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  /** `real` is the time that passed for you, if everything around you is slowed down. After death only the zombies move on. */
  update(dt: number, real = dt): void {
    if (this.death) {
      this.tearApart(dt, real);
      return;
    }
    this.time += dt;
    this.invulnerableFor = Math.max(0, this.invulnerableFor - dt);
    this.blackout = Math.max(0, this.blackout - dt);
    this.slow.update(real);
    this.safeFor = Math.max(0, this.safeFor - real);
    this.closeCallIn = Math.max(0, this.closeCallIn - real);
    this.lately = this.lately.map((ago) => ago + real).filter((ago) => ago <= SPREE.within);
    // Whatever has to do with your fingers keeps to your own time.
    for (const word of this.vanished) word.left -= real;
    this.vanished = this.vanished.filter((word) => word.left > 0);
    if (this.targets().length > 0) this.typing.time += real;
    movePlayer(this.player, this.moveDirection, dt);

    // Nearest first, so those behind can react to those in front.
    this.zombies.sort((a, b) => a.distance - b.distance);
    // Frozen zombies live through less time than you do.
    const theirs = dt * this.powers.pace;
    for (const z of this.zombies) this.move(z, theirs);
    this.keepApart(theirs);
    this.updateAttacks(theirs);
    if (this.dead) return;
    this.updateSwipes(theirs);
    if (this.dead) return;
    this.updatePowers(dt);
    if (this.spawningOff) return;
    const kind = this.arrivals.next(dt, this);
    if (this.arrivals.hushed) this.events.push({ type: 'hush' });
    if (!kind) return;
    if (this.spawn(kind)) this.arrivals.arrived(this.zombies.at(-1)!, this);
    else this.arrivals.failed();
  }

  typeLetter(letter: string): void {
    if (this.dead) return;
    const expects = ({ text, typed }: { text: string; typed: number }) => text[typed] === letter;
    if (!this.locked) {
      const gone = this.vanished.find(expects);
      if (!gone?.following) this.locked = this.targets().find(({ word }) => expects(word))?.word ?? null;
      if (!this.locked && gone) {
        gone.typed++;
        gone.left = VANISHED_FOR;
        gone.following = true;
        return;
      }
    }
    const { target } = this;
    if (!target || !expects(target.word)) {
      this.typing.miss(target ? target.word.text[target.word.typed]! : null);
      this.score.typo();
      this.events.push({ type: 'misfire' });
      return;
    }
    const { word, zombie } = target;
    const at = word.typed++;
    if (word.text[word.typed] === ' ') word.typed++;
    this.typing.hit();
    this.score.letter();
    const final = finished(word);
    const { length } = word.text;
    this.events.push({ type: 'shot', zombieId: zombie?.id ?? null, head: word.head, letter: at, length, final });
    if (!final) return;
    this.score.word(lettersIn(word.text));
    this.locked = null;
    if (!zombie) this.usePower();
    else if (this.loseWord(zombie, word, 'shot') && this.powers.chains > 0) this.chainFrom(zombie);
  }

  releaseTarget(): void {
    this.locked = null;
  }

  /** Takes a word from a zombie. The last one kills it: then this returns true. */
  private loseWord(z: Zombie, word: Word, by: Blow): boolean {
    z.words = z.words.filter((w) => w !== word);
    if (this.locked === word) this.locked = null;
    if (!finished(word)) this.vanished.push({ text: word.text, typed: word.typed, left: VANISHED_FOR, following: false });
    const { kind, id } = z;
    const { head } = word;
    if (wordsLeft(z) === 0) {
      this.kill(id, by, head);
      return true;
    }
    if (z.words.length === 0) {
      const [next, ...rest] = z.coming;
      z.coming = rest;
      z.words = [{ text: next ?? this.wordFor(kind) ?? 'zero', typed: 0, head }];
    }
    this.events.push({ type: 'wounded', kind, zombieId: id, head, left: wordsLeft(z), by });
    if (kind === 'conductor') {
      this.blackout = MASTERS.blackout;
      this.events.push({ type: 'blackout' });
    } else if (kind === 'hive') {
      if (!flying(z)) z.doing = { name: 'reeling', time: 0, from: { x: z.x, distance: z.distance }, to: { x: z.x, distance: Math.min(SPAWN.distance, z.distance + MASTERS.recoil) } };
    } else if (kind === 'brute' && wordsLeft(z) === 1 && z.doing.name !== 'thrown') {
      // Whatever it was about to do, its leg gives way.
      if (this.attack?.zombieId === id) this.attack = null;
      z.doing = { name: 'kneeling', time: 0 };
      z.strikeIn = SWIPE.first;
    } else if (z.doing.name === 'walking' || (z.doing.name === 'striking' && !z.doing.landed)) {
      z.doing = { name: 'stumbling', time: 0 };
      z.strikeIn = SWIPE.first;
    }
    return false;
  }

  /** The chain laser jumps from a zombie that just died to the one nearest to it. */
  private chainFrom({ id, x, distance }: Zombie): void {
    this.powers.chains--;
    const away = (z: Zombie) => Math.hypot(z.x - x, z.distance - distance);
    const next = this.zombies.reduce<Zombie | null>((best, z) => (best && away(best) <= away(z) ? best : z), null);
    if (!next) return;
    const word = mostTyped(next);
    this.events.push({ type: 'chained', from: id, to: next.id, head: word.head });
    this.loseWord(next, word, 'chain');
  }

  private updatePowers(dt: number): void {
    const { canister } = this;
    this.powers.update(dt, this.kills, this.zombies, canister !== null && this.locked === canister.word, () => {
      const text = this.bag.pick({ tier: this.tier, blocked: this.lettersOnScreen() });
      return text === null ? null : { text, typed: 0, head: 0 };
    });
    if (this.canister && !canister) this.events.push({ type: 'canister', kind: this.canister.kind });
  }

  private usePower(): void {
    const kind = this.powers.use();
    this.events.push({ type: 'power', kind });
    if (kind === 'shockwave') this.shockwave();
  }

  /** Letters that no new word may start with. */
  private lettersOnScreen(): Set<string> {
    const { canister } = this;
    const words = [...this.zombies.flatMap((z) => z.words), ...(canister ? [canister.word] : [])];
    // The rest of The Conductor's sentence is already decided.
    const coming = this.zombies.flatMap((z) => z.coming).filter((text) => text !== null);
    return new Set([...words.flatMap(({ text, typed }) => [text[0]!, text[typed]!]), ...coming.map((text) => text[0]!)]);
  }

  private wordFor(kind: ZombieKind, blocked = this.lettersOnScreen()): string | null {
    return this.bag.pick({ tier: this.tier, blocked, size: ZOMBIES[kind].wordSize ?? 'any', draws: TIERS[this.tier]!.draws });
  }

  /** What a new zombie has to say, or null when nothing fits. */
  private wordsFor(kind: ZombieKind): Pick<Zombie, 'words' | 'coming'> | null {
    const count = ZOMBIES[kind].words;
    const blocked = this.lettersOnScreen();
    if (kind === 'conductor') {
      const sentence = this.bag.sentence(blocked);
      return sentence && { words: [{ text: sentence[0]!, typed: 0, head: 0 }], coming: sentence.slice(1) };
    }
    const words: Word[] = [];
    for (let head = 0; head < (kind === 'hive' ? count : 1); head++) {
      const text = this.wordFor(kind, blocked);
      if (text === null) return null;
      blocked.add(text[0]!);
      words.push({ text, typed: 0, head });
    }
    return { words, coming: Array<null>(count - words.length).fill(null) };
  }

  /** Adds a zombie. Returns false when there is no room or no word that fits. */
  spawn(kind: ZombieKind, way: Entrance | 'tunnel' = this.chooseWay(kind)): boolean {
    if (this.zombies.length >= SPAWN.maxZombies) return false;
    const lane = this.chooseLane(kind);
    if (way === 'tunnel' && lane === null) return false;
    const words = this.wordsFor(kind);
    if (words === null) return false;
    const z = makeZombie({ id: this.nextId++, kind, ...words, x: lane ?? 0, pace: 0.94 + this.random() * 0.12, stumbleIn: this.wait(STUMBLE.every) });
    if (ZOMBIES[kind].master) this.events.push({ type: 'arrived', kind, zombieId: z.id });
    if (way !== 'tunnel') {
      z.doing = { name: 'entering', way, time: 0 };
      Object.assign(z, follow(way, 0, place));
      z.facing = way === 'stairs' ? -1.4 : 1.4;
    }
    this.zombies.push(z);
    return true;
  }

  /** Mostly the tunnel. Other ways in are closer to you, so they are only used while the station is quiet. */
  private chooseWay(kind: ZombieKind): Entrance | 'tunnel' {
    const ways = ENTRANCES[kind].filter((way) => !this.zombies.some((z) => z.doing.name === 'entering' && z.doing.way === way));
    const near = this.zombies.filter((z) => z.distance < SPAWN.sideClear).length;
    if (this.nextId === 1 || ways.length === 0 || near > 1 || this.random() >= SPAWN.sideChance) return 'tunnel';
    return ways[Math.floor(this.random() * ways.length)]!;
  }

  /** Picks a random lane from those least crowded near the tunnel, or null when someone is in the way in every lane. */
  private chooseLane(kind: ZombieKind): number | null {
    const { radius, master } = ZOMBIES[kind];
    const open = LANES.filter((lane) => !master || laneFits(lane, radius)).filter((lane) =>
      this.zombies.every((z) => {
        const need = radius + ZOMBIES[z.kind].radius + 0.15;
        return z.distance + (ZOMBIES[z.kind].tail ?? 0) < SPAWN.distance - need || Math.abs(z.x - lane) > need;
      }),
    );
    if (open.length === 0) return null;
    const recent = this.zombies.slice(-4).map((z) => z.lane);
    const free = open.filter((lane) => recent.every((x) => Math.abs(x - lane) >= 0.7));
    const pool = free.length > 0 ? free : open;
    return pool[Math.floor(this.random() * pool.length)]!;
  }

  private wait([low, high]: readonly [number, number]): number {
    return low + this.random() * (high - low);
  }

  private move(z: Zombie, dt: number): void {
    const { doing } = z;
    const before = { x: z.x, distance: z.distance };
    if (doing.name !== 'walking') doing.time += dt;
    switch (doing.name) {
      case 'entering':
        Object.assign(z, follow(doing.way, doing.time, place));
        turnAndMeasure(z, before, this.player.x, dt);
        if (doing.time < lastsFor(doing.way)) return;
        z.height = 0;
        z.lane = nearestLane(z.x, LANES);
        z.doing = { name: 'walking' };
        return;
      case 'thrown': {
        const t = doing.time / doing.flight;
        const slide = Math.min(1, Math.max(0, doing.time - doing.flight) / 0.35);
        const along = t < 1 ? 0.93 * t : 0.93 + 0.07 * slide * (2 - slide);
        const across = Math.min(1, t * 1.7);
        z.x = doing.from.x + (doing.to.x - doing.from.x) * across * (2 - across);
        z.distance = doing.from.distance + (doing.to.distance - doing.from.distance) * along;
        z.speed = z.drift = 0;
        z.facing *= Math.exp(-dt * 6);
        if (doing.time >= doing.lasts) z.doing = { name: 'walking' };
        return;
      }
      case 'reeling': {
        const t = Math.min(1, doing.time / 0.9);
        z.x = doing.from.x + (doing.to.x - doing.from.x) * t * (2 - t);
        z.distance = doing.from.distance + (doing.to.distance - doing.from.distance) * t * (2 - t);
        z.speed = z.drift = 0;
        if (doing.time >= REEL_TIME) z.doing = { name: 'walking' };
        return;
      }
      case 'attacking':
        this.moveWhileAttacking(z, doing, before, dt);
        return;
      case 'striking':
        z.drift = 0;
        turnAndMeasure(z, before, this.player.x, dt);
        return;
      case 'kneeling':
        z.drift = 0;
        turnAndMeasure(z, before, this.player.x, dt);
        if (doing.time >= KNEELS) z.doing = { name: 'walking' };
        return;
    }
    const speed = this.speedOf(z, dt);
    if (atBarricade(z)) shuffle(z, this.zombies, speed, this.player.x, dt);
    else step(z, this.zombies, speed, this.player.x, dt);
  }

  /** Nobody ever stands inside somebody else. */
  private keepApart(dt: number): void {
    for (const z of this.zombies) if (flying(z)) this.aimLanding(z, dt);
    const standing = this.zombies.filter((z) => !flying(z) && z.distance > 0 && z.doing.name !== 'pouncing');
    const before = standing.map(({ x, distance }) => ({ x, distance }));
    separate(standing, (z) => {
      const { name } = (z as Zombie).doing;
      if (name === 'entering' || name === 'attacking' || name === 'striking' || name === 'kneeling') return 3;
      return ZOMBIES[z.kind].master ? 2 : name === 'thrown' || name === 'reeling' ? 1 : 0;
    });
    standing.forEach((z, i) => {
      // Someone who lands against another body is pushed off it, but never in one jump.
      const from = before[i]!;
      const far = Math.hypot(z.x - from.x, z.distance - from.distance);
      const most = 4 * dt;
      if (far > most) {
        z.x = from.x + ((z.x - from.x) * most) / far;
        z.distance = from.distance + ((z.distance - from.distance) * most) / far;
      }
      if (z.doing.name !== 'thrown' && z.doing.name !== 'reeling') return;
      z.doing.to.x += z.x - before[i]!.x;
      z.doing.to.distance += z.distance - before[i]!.distance;
    });
  }

  /** Moves the landing spot of a thrown zombie away from whoever has walked there meanwhile. */
  private aimLanding(z: Zombie, dt: number): void {
    if (z.doing.name !== 'thrown') return;
    const { to } = z.doing;
    const landing: Walker = { ...z, ...to };
    for (const o of this.zombies) {
      if (o === z) continue;
      const spot = o.doing.name === 'thrown' ? { ...o, ...o.doing.to } : { ...o, distance: o.distance - o.speed * (z.doing.flight - z.doing.time) };
      const overlap = apart(spot, landing);
      if (!overlap) continue;
      const far = Math.hypot(overlap.x, overlap.distance);
      const step = Math.min(1, (5 * dt) / far);
      to.x = clampTo(to.x + overlap.x * step, roomAt(to.distance, ZOMBIES[z.kind].radius));
      to.distance = Math.max(THROWN.to, to.distance + Math.abs(overlap.distance) * step);
    }
  }

  private moveWhileAttacking(z: Zombie, doing: Extract<Doing, { name: 'attacking' }>, before: Spot, dt: number): void {
    const { warning, travel } = ATTACKS[doing.kind];
    if (doing.kind === 'lunge' && doing.time > warning && this.attack) {
      const t = Math.min(1, (doing.time - warning) / travel);
      z.x = doing.from.x + (this.attack.x - doing.from.x) * t;
      z.distance = doing.from.distance + (nearest(z.kind) - doing.from.distance) * t;
      z.speed = 0;
      return;
    }
    turnAndMeasure(z, before, this.player.x, dt);
    // The Spitter and The Conductor need a moment to recover.
    if (doing.time > warning + travel + 0.6) z.doing = { name: 'walking' };
  }

  private speedOf(z: Zombie, dt: number): number {
    const { hurry } = ZOMBIES[z.kind];
    let speed = hurry && z.distance > hurry.until ? hurry.speed : ZOMBIES[z.kind].speed * z.pace;
    if (this.zombies.some((o) => o.kind === 'screamer' && o !== z)) speed *= SCREAM_BOOST;
    if (this.climbs(z)) speed *= BODIES.slow;
    if (z.doing.name === 'stumbling') {
      const t = z.doing.time / STUMBLE.lasts;
      speed *= 1 - (1 - STUMBLE.slowest) * Math.sin(Math.PI * Math.min(1, t));
      if (t >= 1) z.doing = { name: 'walking' };
    } else if (z.kind === 'runner') {
      z.stumbleIn -= dt;
      if (z.stumbleIn <= 0 && z.distance > 4) {
        z.stumbleIn = this.wait(STUMBLE.every) + STUMBLE.lasts;
        z.doing = { name: 'stumbling', time: 0 };
      }
    }
    return speed;
  }

  private updateAttacks(dt: number): void {
    const { attack } = this;
    if (attack) {
      attack.timeLeft -= dt;
      if (attack.timeLeft > 0) return;
      const { x } = this.player;
      const hit = x > attack.low && x < attack.high;
      this.attack = null;
      this.events.push({ type: 'landed', kind: attack.kind, x: attack.x });
      if (hit && !this.untouchable) this.takeHit(attack.kind, attack.zombieId);
      else if (attack.kind === 'lunge') this.reel(attack.zombieId);
      return;
    }
    for (const z of this.zombies) {
      const { attack: kind, stopAt } = ZOMBIES[z.kind];
      if (!kind || z.doing.name !== 'walking') continue;
      if (kind === 'lunge' ? z.distance < LUNGE_RANGE[0] || z.distance > LUNGE_RANGE[1] : z.distance > stopAt + 0.02) continue;
      z.attackIn -= dt;
      if (z.attackIn <= 0 && !this.attack && this.isVisible(z) && (kind !== 'lunge' || this.leapIsClear(z))) this.startAttack(z, kind);
    }
  }

  private startAttack(z: Zombie, kind: AttackKind): void {
    const { warning, travel, width, cooldown } = ATTACKS[kind];
    const { x } = this.player;
    // The lamp sweeps your half of the walkway. Other attacks aim at the spot you stand on.
    const middle = kind === 'swing' ? (x >= 0 ? 1 : -1) * (SWING_END - width / 2) : x;
    z.attackIn = cooldown;
    z.doing = { name: 'attacking', kind, time: 0, from: { x: z.x, distance: z.distance } };
    this.attack = { kind, zombieId: z.id, x: middle, low: middle - width / 2, high: middle + width / 2, timeLeft: warning + travel };
    this.events.push({ type: 'warning', kind, zombieId: z.id });
  }

  /** True when nothing stands between the Brute and the spot it wants to jump to. */
  private leapIsClear(z: Zombie): boolean {
    const { radius } = ZOMBIES[z.kind];
    const lineAt = (distance: number) => this.player.x + ((z.x - this.player.x) * (distance - ARRIVED)) / (z.distance - ARRIVED);
    const inWay = (x: number, distance: number, need: number) => distance < z.distance && Math.abs(lineAt(distance) - x) < need;
    return (
      !this.zombies.some((o) => o !== z && inWay(o.x, o.distance, radius + ZOMBIES[o.kind].radius + 0.1)) &&
      !PILLARS.some((p) => inWay(p.x, p.distance, radius + p.halfSize + 0.05))
    );
  }

  private reel(id: number): void {
    const z = this.zombies.find((o) => o.id === id);
    if (z) z.doing = { name: 'reeling', time: 0, from: { x: z.x, distance: z.distance }, to: { x: z.x, distance: z.distance + 1.6 } };
  }

  /** Whether it is climbing over a body. Now and then someone trips. */
  private climbs(z: Zombie): boolean {
    const body = this.bodies.find((b) => Math.hypot(b.x - z.x, b.distance - z.distance) < BODIES.near + ZOMBIES[z.kind].radius * 0.5);
    if (!body) {
      z.over = null;
      return false;
    }
    if (z.over === null && z.doing.name === 'walking' && !ZOMBIES[z.kind].master && z.kind !== 'crawler' && z.kind !== 'brute' && !atBarricade(z) && this.random() < BODIES.trip) {
      z.doing = { name: 'stumbling', time: 0 };
    }
    z.over = body.id;
    return true;
  }

  /** Zombies at the barricade stay there and strike at you, one after the other, until they are shot. */
  private updateSwipes(dt: number): void {
    let raised = this.zombies.some((z) => z.doing.name === 'striking' && !z.doing.landed);
    for (const z of this.zombies) {
      const { doing } = z;
      const reaches = Math.abs(z.x - this.player.x) <= armOf(z);
      if (doing.name === 'striking') {
        if (!doing.landed && doing.time >= SWIPE.lands) {
          doing.landed = true;
          const hits = reaches && !this.untouchable;
          this.events.push({ type: 'swipe', zombieId: z.id, hand: doing.hand, hits });
          if (hits) this.takeHit('claw', z.id, doing.hand);
          if (this.dead) return;
        } else if (doing.time >= SWIPE.lasts) {
          z.doing = { name: 'walking' };
          z.strikeIn = this.wait(SWIPE.rest);
        }
        continue;
      }
      if ((doing.name !== 'walking' && doing.name !== 'stumbling') || !atBarricade(z) || !reaches) continue;
      z.strikeIn -= dt;
      // Every hand that comes down hurts, so nobody strikes while you can't be hurt.
      if (z.strikeIn > 0 || raised || this.safeFor > 0 || this.invulnerableFor > SWIPE.lands) continue;
      z.doing = { name: 'striking', time: 0, hand: handOf(z) ?? (this.random() < 0.5 ? 'l' : 'r'), landed: false };
      raised = true;
      this.events.push({ type: 'raised', zombieId: z.id });
    }
  }

  private takeHit(cause: Cause, zombieId: number, hand: Hand = 'r'): void {
    this.invulnerableFor = STRIKES.invulnerable;
    this.arrivals.pause(STRIKES.spawnPause);
    if (this.damageOff) return;
    this.strikes++;
    this.events.push({ type: 'strike', strikes: this.strikes, cause, zombieId, hand });
    if (this.strikes < STRIKES.max) return;
    this.death = { cause, zombieId, time: 0 };
    this.attack = null;
    this.locked = null;
    this.events.push({ type: 'death', cause, zombieId });
  }

  /** Who jumps on you, and to which place around you. */
  private mob: { readonly z: Zombie; readonly to: Spot; readonly from: number }[] = [];
  private blows = 0;

  /** The last strike has knocked you down. They leap over the barricade and tear at you together. */
  private tearApart(dt: number, real: number): void {
    const death = this.death!;
    death.time += real;
    const { time } = death;
    const x = restsAt(this.player.x);
    if (this.mob.length === 0) this.gather(x);
    for (const z of this.zombies) {
      if (z.doing.name !== 'walking') z.doing.time += dt;
      const member = this.mob.find((m) => m.z === z);
      if (member) {
        this.pounce(member, x, time, dt);
        continue;
      }
      const { name } = z.doing;
      if (name === 'entering' || name === 'thrown' || name === 'reeling') {
        z.doing.time -= dt;
        this.move(z, dt);
        continue;
      }
      if (name !== 'walking') z.doing = { name: 'walking' };
      const speed = Math.max(ZOMBIES[z.kind].speed, 1.7) * z.pace;
      if (atBarricade(z)) shuffle(z, this.zombies, speed, x, dt);
      else step(z, this.zombies, speed, x, dt);
    }
    this.keepApart(dt);
    this.strikeTogether(time);
  }

  /** Picks the nearest zombies that can jump. When there are too few, more come running out of the dark. */
  private gather(x: number): void {
    const able = this.zombies.filter((z) => JUMPS[z.kind] && z.doing.name !== 'entering' && z.distance < 13).sort((a, b) => a.distance - b.distance).slice(0, DEATH.mob);
    for (let i = able.length; i < DEATH.mob; i++) {
      const lane = LANES[(this.nextId * 4) % LANES.length]!;
      const z = makeZombie({ id: this.nextId++, kind: i % 3 === 1 ? 'runner' : 'walker', x: clampTo(lane, [-3, 3.3]), distance: 4.2 + (i % 3) * 1.1, pace: 0.94 + this.random() * 0.12 });
      this.zombies.push(z);
      able.push(z);
    }
    this.mob = AROUND_YOU.map((place, i) => {
      const spot = { x: x + place.x, distance: -place.behind };
      // The first places are the closest ones. Each goes to whoever has the shortest way.
      const z = able.reduce((best, o) => (Math.hypot(o.x - spot.x, o.distance) + o.distance < Math.hypot(best.x - spot.x, best.distance) + best.distance ? o : best));
      able.splice(able.indexOf(z), 1);
      if (z.doing.name !== 'striking') z.doing = { name: 'walking' };
      return { z, to: spot, from: place.from + (i % 2) * 0.03 };
    });
  }

  private pounce({ z, to, from }: { z: Zombie; to: Spot; from: number }, x: number, time: number, dt: number): void {
    const before = { x: z.x, distance: z.distance };
    const { doing } = z;
    if (doing.name === 'mauling') {
      doing.blow += dt;
      turnAndMeasure(z, before, x, dt * 2, -DEATH.lies);
      return;
    }
    if (doing.name === 'pouncing') {
      const t = Math.min(1, doing.time / DEATH.leap);
      z.x = doing.from.x + (doing.to.x - doing.from.x) * t;
      z.distance = doing.from.distance + (doing.to.distance - doing.from.distance) * t;
      z.height = PLAYER.walkwayHeight * clampTo(-z.distance / 0.4 + 0.5, [0, 1]);
      turnAndMeasure(z, before, x, dt, -DEATH.lies, 0);
      if (t < 1) return;
      z.doing = { name: 'mauling', time: 0, hand: handOf(z) ?? (z.id % 2 ? 'l' : 'r'), blow: 9 };
      this.events.push({ type: 'pounced', zombieId: z.id });
      return;
    }
    // Its hand comes down first. Then it runs up and jumps.
    if (doing.name === 'striking' && doing.time < SWIPE.lasts * 0.7) return;
    z.doing = { name: 'walking' };
    if (z.distance > 1.5) {
      const far = Math.hypot(to.x - z.x, z.distance - 1);
      const go = Math.min(1, (DEATH.hurry * z.pace * dt) / far);
      z.x += (to.x - z.x) * go;
      z.distance += (1 - z.distance) * go;
      turnAndMeasure(z, before, x, dt * 2);
    } else if (time >= from) {
      z.doing = { name: 'pouncing', time: 0, from: { x: z.x, distance: z.distance }, to };
    }
  }

  /** The blows come at fixed moments, each from another zombie. */
  private strikeTogether(time: number): void {
    const next = DEATH.blows[this.blows];
    if (next === undefined || time < next - DEATH.windUp) return;
    const there = this.mob.filter(({ z }) => z.doing.name === 'mauling');
    const z = there.length > 0 ? there[(this.blows * 2 + (this.blows > 2 ? 1 : 0)) % there.length]!.z : null;
    if (z?.doing.name === 'mauling' && z.doing.blow > DEATH.windUp * 3) Object.assign(z.doing, { blow: 0, hand: handOf(z) ?? (z.doing.hand === 'l' ? 'r' : 'l') });
    if (time < next) return;
    this.blows++;
    this.events.push({ type: 'maul', zombieId: z?.id ?? -1, hand: z?.doing.name === 'mauling' ? z.doing.hand : 'r' });
  }

  /** The shockwave of a canister: everyone near is thrown far back. Word progress is kept, and masters stay where they are. */
  shockwave(): void {
    const attacker = this.zombies.find((z) => z.id === this.attack?.zombieId);
    if (!attacker || !ZOMBIES[attacker.kind].master) this.attack = null;
    let nearest: number = THROWN.to;
    let before: Zombie | null = null;
    for (const z of [...this.zombies].sort((a, b) => a.distance - b.distance)) {
      const rules = ZOMBIES[z.kind];
      if (z.doing.name === 'entering' || rules.master) continue;
      const gap = before ? Math.max(THROWN.spacing, rules.radius + ZOMBIES[before.kind].radius + (ZOMBIES[before.kind].tail ?? 0) + 0.1) : 0;
      const to = Math.max(z.distance, nearest + gap);
      nearest = to;
      before = z;
      if (to < z.distance + 0.05) {
        if (z.doing.name === 'attacking') z.doing = { name: 'walking' };
        continue;
      }
      // Land in the nearest lane that keeps clear of the pillars.
      const lane = nearestLane(z.x, LANES.filter((l) => laneFits(l, rules.radius)));
      z.lane = lane;
      z.strikeIn = SWIPE.first;
      this.throwBack(z, lane, Math.min(to, SPAWN.distance), THROWN.rise * (0.9 + this.random() * 0.3));
    }
    this.events.push({ type: 'pushback' });
  }

  private throwBack(z: Zombie, x: number, distance: number, rise: number): void {
    const [short, long] = THROWN.flight;
    const flight = Math.min(long, short + (distance - z.distance) * 0.045);
    z.doing = { name: 'thrown', time: 0, flight, lasts: flight + rise, from: { x: z.x, distance: z.distance }, to: { x, distance } };
  }

  /** Some kills are worth a moment of slow motion, or a pulse of the lights. */
  private celebrate(z: Zombie, by: Blow): void {
    if (ZOMBIES[z.kind].master) {
      this.slow.start(SLOW.master);
      this.safeFor = SLOW.master.safe;
    } else if (by === 'shot' && z.distance <= SLOW.close.within && this.closeCallIn === 0) {
      this.closeCallIn = SLOW.close.rest;
      this.slow.start(SLOW.close);
      this.events.push({ type: 'closeCall', zombieId: z.id });
    }
    this.lately.push(0);
    if (this.lately.length < SPREE.kills) return;
    this.lately = [];
    this.events.push({ type: 'spree' });
  }

  /** Removes a zombie, whatever killed it. A lock on it is released. */
  kill(id: number, by: Blow = 'shot', head = 0): void {
    const z = this.zombies.find((o) => o.id === id);
    if (!z) return;
    this.zombies = this.zombies.filter((o) => o !== z);
    if (this.attack?.zombieId === id) this.attack = null;
    if (this.locked && z.words.includes(this.locked)) this.locked = null;
    this.kills++;
    this.score.kill(z.kind);
    const forward = this.random() < FORWARD[z.kind];
    this.events.push({ type: 'killed', kind: z.kind, zombieId: id, head, by, forward });
    this.celebrate(z, by);
    // Those that die in the water sink, and so does The Conductor. The others lie a step ahead of where they stood, or a step behind.
    if (this.bodiesStay && z.height > -0.3 && z.kind !== 'conductor') this.bodies.push({ id, kind: z.kind, x: z.x, distance: Math.max(ARRIVED, z.distance + (forward ? -0.7 : 0.45)) });
    if (this.bodies.length > BODIES.most) this.bodies.shift();
    if (z.kind !== 'bloater') return;
    // One Bloater can set off the next, so those hit first may be gone when their turn comes.
    for (const o of this.zombies.filter((o) => Math.hypot(o.x - z.x, o.distance - z.distance) < BURST_RADIUS)) {
      if (this.zombies.includes(o)) this.loseWord(o, mostTyped(o), 'burst');
    }
  }
}

/** The only hand it can still strike with, once an arm is gone. */
const handOf = (z: Zombie): Hand | null => (z.kind === 'brute' && wordsLeft(z) < ZOMBIES.brute.words ? 'r' : null);

/** How often each kind falls on its face. The others fall on their back. */
const FORWARD: Record<ZombieKind, number> = { walker: 0.5, runner: 1, spitter: 0.45, crawler: 1, armoured: 0.45, bloater: 0, screamer: 0, brute: 1, conductor: 1, hive: 1 };

/** The word on a zombie that you are furthest into. */
const mostTyped = (z: Zombie): Word => z.words.reduce((best, word) => (word.typed > best.typed ? word : best));

const clampTo = (x: number, [low, high]: readonly [number, number]): number => Math.min(high, Math.max(low, x));

const nearestLane = (x: number, lanes: readonly number[]): number => lanes.reduce((best, lane) => (Math.abs(lane - x) < Math.abs(best - x) ? lane : best));

/** How far to the side it can reach you, and you can reach it. */
const armOf = (z: Zombie): number => SWIPE.reach + ZOMBIES[z.kind].radius - ZOMBIES.walker.radius;

/** At the barricade, close enough to strike over it. */
const atBarricade = (z: Zombie): boolean => ZOMBIES[z.kind].stopAt === 0 && z.distance <= nearest(z.kind) + 0.02;

/** Where your head comes to rest, for someone who stood at x. Never against a wall. */
export const restsAt = (x: number): number => clampTo(x, [-2.3, 2.3]);

/** Who can leap over the barricade. The others only reach over it. */
const JUMPS: Partial<Record<ZombieKind, true>> = { walker: true, runner: true, spitter: true, armoured: true, screamer: true, bloater: true, brute: true };

/** The ways in that suit each kind. */
const ENTRANCES: Record<ZombieKind, readonly Entrance[]> = {
  walker: ['train', 'stairs', 'water'],
  runner: ['train', 'stairs'],
  spitter: ['water'],
  crawler: [],
  armoured: ['train', 'stairs'],
  bloater: ['water'],
  screamer: ['train', 'stairs', 'water'],
  brute: [],
  conductor: [],
  hive: [],
};

export const flying = (z: Walker): boolean => {
  const { doing } = z as Zombie;
  return doing.name === 'thrown' && doing.time < doing.flight;
};

const place: Place = { x: 0, distance: 0, height: 0 };
