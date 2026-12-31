import {
  AROUND_YOU, ARRIVED, ATTACKS, ATTACK_FIRST_DELAY, BLOW, BODIES, BREACH, BURST_RADIUS, CONDUCTOR, DEATH, HIVE, KNEELS, LANES, LUNGE_RANGE, MASTERS, PILLARS, PLAYER, POISON, SCREAM_BOOST, SHIELD, SLOW, SPAWN, SPREE, STRIKES, STUMBLE, SWING_END, SWING_RANGE, SWIPE, THROWN, VANISHED_FOR, ZOMBIES, nearest,
  WORD_PACE, type AttackKind, type Difficulty, type PowerKind, type ZombieKind,
} from '../config/tuning';
import { levelOf } from '../config/levels';
import { RELOADS_AT, type WeaponKind } from '../config/weapons';
import { movePlayer, type PlayerBody } from '../player/movement';
import { Score } from '../score/score';
import { TypingStats } from '../score/typingStats';
import { WordBag } from '../typing/words';
import { canSee } from '../world/sight';
import { ROUTES, follow, lastsFor, type Entrance, type Place } from '../zombies/entrances';
import { Arrivals } from './arrivals';
import { apart, blocked, laneFits, roomAt, separate, shuffle, step, turnAndMeasure, type Walker } from './crowd';
import { Express } from './express';
import { Magazines } from './magazines';
import { Powers, type Canister } from './powers';
import { joined, type Area, type Shield } from './shield';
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
  /** Bouncing off the barricade after a lunge that missed, or a master who is thrown back a little. */
  | { readonly name: 'reeling'; time: number; readonly lasts: number; readonly from: Spot; readonly to: Spot }
  /** The Hive, rearing up in front of the barricade. */
  | { readonly name: 'breaching'; time: number }
  /** The Hive has broken through: it leaps onto you and drowns you in poison. */
  | { readonly name: 'drowning'; time: number; readonly from: Spot; readonly to: Spot }
  /** The Conductor has reached you: he lifts his lamp, and brings it down on your head. */
  | { readonly name: 'smiting'; time: number; readonly from: Spot; readonly to: Spot }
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

/** Something to type: on a forehead, or on a canister. A space is a key like any other. */
export interface Word {
  readonly text: string;
  /** Letters already burned off. */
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
  /** How fast it turns round its own middle, in radians per second. Only The Hive does. */
  spin: number;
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

/** A lump of poison that one of The Hive's bodies throws at the walkway. */
export interface Glob {
  readonly id: number;
  readonly zombieId: number;
  /** The body that throws it. */
  readonly head: number;
  /** Where on the walkway it comes down. */
  readonly x: number;
  /** Seconds until then. It leaves the hand when POISON.travel of them are left. */
  timeLeft: number;
}

/** What you are typing. Without a zombie it is the canister, or the shield. */
export interface Target {
  readonly word: Word;
  readonly zombie: Zombie | null;
  readonly shield?: true;
}

/** What hurt the player. */
export type Cause = 'claw' | 'poison' | 'breach' | 'blow' | AttackKind;
/** What took a word from a zombie: your gun, a bursting Bloater, or the chain laser. */
export type Blow = 'shot' | 'burst' | 'chain';

export type GameEvent =
  /** A level begins, or everyone in it is dead. The first one is 1. */
  | { type: 'level'; level: number }
  | { type: 'cleared'; level: number }
  /** The gun in your hands is being reloaded, and is ready again. */
  | { type: 'reload'; weapon: WeaponKind }
  | { type: 'reloaded'; weapon: WeaponKind }
  /** `letter` counts from 0. Without a zombie the shot hits the canister. `final` finishes the word. */
  | { type: 'shot'; zombieId: number | null; head: number; letter: number; length: number; final: boolean }
  | { type: 'misfire' }
  /** You pressed a key, but the word only needs its last letter, and the gun is still being reloaded. */
  | { type: 'notReady' }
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
  /** `slower`: the warning takes so many times as long as usual. */
  | { type: 'warning'; kind: AttackKind; zombieId: number; slower: number }
  /** An attack comes down, whether or not you were standing there. `stopped` by your shield. */
  | { type: 'landed'; kind: AttackKind; x: number; stopped: boolean }
  /** The Hive's bodies raise their arms, each with a lump of poison. */
  | { type: 'gathers'; zombieId: number; globs: readonly Glob[]; slower: number }
  /** A lump comes down, whether or not you were standing there. */
  | { type: 'splashed'; glob: Glob; stopped: boolean }
  /** You typed a letter of the shield's word. `letter` counts from 0. */
  | { type: 'charged'; letter: number; length: number }
  /** The word is complete: the wall stands. */
  | { type: 'shielded'; areas: readonly Area[] }
  /** It has done its work and is gone. */
  | { type: 'unshielded' }
  /** The Hive rears up in front of the barricade. */
  | { type: 'rears'; zombieId: number }
  /** It breaks through the barricade here. */
  | { type: 'breached'; zombieId: number; x: number }
  /** The Conductor has reached you, and lifts his lamp for the last time. */
  | { type: 'smites'; zombieId: number }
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

/** Seconds the Brute needs to get over a lunge that missed. */
export const REEL_TIME = 2.2;

/** Fills in everything about a zombie that has a usual starting value. */
export function makeZombie({ word, typed = 0, ...about }: Pick<Zombie, 'id' | 'kind'> & Partial<Zombie> & { word?: string; typed?: number }): Zombie {
  const x = about.x ?? 0;
  return {
    x, distance: SPAWN.distance, lane: x, drift: 0, speed: 0, facing: 0, pace: 1, height: 0, doing: { name: 'walking' }, attackIn: ATTACK_FIRST_DELAY, stumbleIn: 3, strikeIn: SWIPE.first, over: null, spin: 0,
    words: word === undefined ? [] : [{ text: word, typed, head: 0 }], coming: [], ...about,
  };
}

const finished = ({ text, typed }: Word): boolean => typed >= text.length;

/** Words it still takes to kill this zombie. */
export const wordsLeft = (z: Zombie): number => z.words.length + z.coming.length;

/** A letter you typed while the gun was being reloaded. It is fired together with the next one you type. */
interface Owed {
  readonly word: Word;
  /** Null for the canister. */
  readonly zombieId: number | null;
  readonly letter: number;
  readonly final: boolean;
}
/** Seconds between two shots that were owed. */
const QUICK_FIRE = 0.045;

export interface RunOptions {
  difficulty?: Difficulty;
  /** Whether a type of zombie can be drawn yet. Until then it doesn't arrive. */
  ready?: (kind: ZombieKind) => boolean;
  /** The gun in your hands at the start. */
  weapon?: WeaponKind;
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
  /** The Hive's poison, in its hands and in the air. */
  globs: Glob[] = [];
  /** What you can raise against the poison that is coming, or have raised. */
  shield: Shield | null = null;
  /** The poison that comes now takes so many times as long to gather as usual. */
  protected patience = 1;
  /** The word the weapon is locked onto. */
  locked: Word | null = null;
  moveDirection = 0;
  strikes = 0;
  /** The word that would have saved you from the last strike. The Hive has too many heads to blame one. */
  fatalWord: string | null = null;
  kills = 0;
  time = 0;
  /** Seconds the station stays dark. Only The Conductor's words can be seen then. */
  blackout = 0;
  /** What killed the player, and how many seconds ago. */
  death: { readonly cause: Cause; readonly zombieId: number; time: number } | null = null;
  invulnerableFor = 0;
  /** Developer option: attacks never cost a strike. */
  damageOff = false;
  /** Developer option: you have skipped a level. */
  skipped = false;
  /** Developer option: no new zombies arrive by themselves. */
  spawningOff = false;
  /** False when the dead turn to ash, so nobody has to climb over them. */
  bodiesStay = true;

  private nextId = 1;
  /** What is left in your guns. */
  readonly guns: Magazines;
  readonly express = new Express();
  /** Letters that wait for the gun, or rather for your next key: no shot ever goes off by itself. */
  private owed: Owed[] = [];
  /** That key has been pressed. */
  private released = false;
  private nextShot = 0;
  /** Seconds since you last pressed a key. */
  private resting = 0;

  private readonly arrivals: Arrivals;
  private readonly bag: WordBag;
  /** Words that something else took away while you may still be typing them. */
  private vanished: { text: string; typed: number; left: number; following: boolean }[] = [];
  /** The word you were typing when you began the one of the shield. */
  private interrupted: Word | null = null;
  private events: GameEvent[] = [];
  private readonly slow = new SlowMotion();
  /** Seconds of your own time in which nothing can hurt you, because a master is dying. */
  private safeFor = 0;
  /** Seconds of your own time until the next close call may slow everything down. */
  private closeCallIn = 0;
  /** How long ago the last kills were. */
  private lately: number[] = [];

  constructor(private readonly random: () => number = Math.random, { difficulty = 'normal', ready = () => true, weapon = 'sniper' }: RunOptions = {}) {
    this.guns = new Magazines(weapon);
    this.difficulty = difficulty;
    this.arrivals = new Arrivals(random, difficulty, ready);
    this.bag = new WordBag(random);
    this.powers = new Powers(random);
  }

  /** The level you are in. The first one is 1. */
  get level(): number {
    return this.arrivals.level;
  }

  /** Levels behind you. */
  get cleared(): number {
    return this.arrivals.cleared;
  }

  /** How many of this level are dead, and how many there are in all. */
  get progress(): { killed: number; total: number } {
    return this.arrivals.progress(this.zombies.length);
  }

  /** Developer option: goes to this level at once. */
  skipTo(level: number): void {
    this.skipped = true;
    this.zombies = [];
    this.attack = null;
    this.globs = [];
    this.arrivals.begin(level);
    this.arrivals.cleared = level - 1;
  }

  /** Another gun in your hands. */
  takeWeapon(kind: WeaponKind): void {
    if (!this.guns.take(kind)) return;
    this.released = false;
    this.haveEnough();
  }

  /** You are typing a word, but its shots still wait for the gun, or for your next key. */
  get holding(): boolean {
    return this.locked !== null && this.locked !== this.shield?.word && (!this.guns.ready || (this.owed.length > 0 && !this.released));
  }

  /** Only the last letter is missing, and the gun can't shoot yet. The shot that kills goes off when you press the key, never later. */
  get waiting(): boolean {
    return !this.guns.ready && this.holding && this.locked!.text.length - this.locked!.typed === 1;
  }

  get target(): Target | null {
    const word = this.locked;
    if (word && word === this.shield?.word) return { word, zombie: null, shield: true };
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
    return Math.min(this.slow.pace, this.express.pace);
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

  /** Whether this word is turned towards you. Only The Hive has heads on all sides. */
  canRead(zombie: Zombie, { head }: Word): boolean {
    return this.isVisible(zombie) && (zombie.kind !== 'hive' || Math.abs(turnedAway(zombie, head, this.player.x)) < HIVE.reads);
  }

  /** Everything that can be typed now, nearest first. */
  targets(): Target[] {
    const near = this.zombies.filter((z) => this.isVisible(z)).sort((a, b) => a.distance - b.distance);
    const seen: Target[] = near.flatMap((zombie) => zombie.words.filter((word) => this.canRead(zombie, word)).map((word) => ({ word, zombie })));
    const { canister, canBeShot } = this.powers;
    if (canister && canBeShot && this.blackout === 0) seen.push({ word: canister.word, zombie: null });
    if (this.shield && !this.shield.up) seen.push({ word: this.shield.word, zombie: null, shield: true });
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
    const crossing = this.zombies.some((z) => z.doing.name === 'entering' && z.doing.way !== 'stairs');
    this.express.update(dt, !crossing);
    if (this.death) {
      this.tearApart(dt, real);
      return;
    }
    this.time += dt;
    this.invulnerableFor = Math.max(0, this.invulnerableFor - dt);
    this.blackout = Math.max(0, this.blackout - dt);
    this.slow.update(real);
    this.safeFor = Math.max(0, this.safeFor - real);
    // Nobody can look away while the train comes.
    if (this.express.pace < 1) this.safeFor = Math.max(this.safeFor, SLOW.master.safe);
    this.closeCallIn = Math.max(0, this.closeCallIn - real);
    this.lately = this.lately.map((ago) => ago + real).filter((ago) => ago <= SPREE.within);
    // Whatever has to do with your fingers keeps to your own time.
    for (const word of this.vanished) word.left -= real;
    this.vanished = this.vanished.filter((word) => word.left > 0);
    this.typing.pass(real, !this.waiting && this.targets().length > 0);
    movePlayer(this.player, this.moveDirection, dt);
    this.updateGun(real);

    // Nearest first, so those behind can react to those in front.
    this.zombies.sort((a, b) => a.distance - b.distance);
    // Frozen zombies live through less time than you do.
    const theirs = dt * this.powers.pace;
    for (const z of this.zombies) this.move(z, theirs);
    this.keepApart(theirs);
    // The Hive may have broken through.
    if (this.dead) return;
    this.updateAttacks(theirs);
    if (this.dead) return;
    this.updatePoison(theirs);
    if (this.dead) return;
    this.updateShield(theirs);
    this.updateSwipes(theirs);
    if (this.dead) return;
    this.updatePowers(dt);
    if (this.spawningOff) return;
    const kind = this.arrivals.next(dt, this.zombies);
    const news = this.arrivals.takeNews();
    if (news === 'begins') this.events.push({ type: 'level', level: this.level });
    else if (news === 'cleared') {
      this.events.push({ type: 'cleared', level: this.level });
      if (this.guns.fillUp()) this.events.push({ type: 'reload', weapon: this.guns.kind });
    }
    if (this.arrivals.hushed) this.events.push({ type: 'hush' });
    if (!kind) return;
    if (this.spawn(kind)) this.arrivals.arrived(this.zombies.at(-1)!);
    else this.arrivals.failed();
  }

  /** `late` is how many seconds after the last update the key went down. The space is a letter too, where there is one to type. */
  typeLetter(letter: string, late = 0): void {
    if (this.dead) return;
    const expects = ({ text, typed }: { text: string; typed: number }) => text[typed] === letter;
    // Many people press the space after every word. That is no mistake: it only counts inside a sentence.
    if (letter === ' ' && !(this.locked ? this.locked.text.includes(' ') : this.vanished.some(expects))) return;
    const { shield } = this;
    // There is no time to finish another word first.
    if (shield && !shield.up && this.locked && this.locked !== shield.word && !expects(this.locked) && expects(shield.word)) {
      this.interrupted = this.locked;
      this.locked = shield.word;
    }
    this.resting = 0;
    if (this.waiting) {
      this.events.push({ type: 'notReady' });
      return;
    }
    const begins = !this.locked;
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
      this.typing.miss(target?.word ?? null, target?.word.typed ?? 0, letter, late);
      this.score.typo();
      this.events.push({ type: 'misfire' });
      return;
    }
    const { word, zombie } = target;
    if (begins && !target.shield) {
      this.haveEnough();
      if (this.waiting) {
        this.events.push({ type: 'notReady' });
        return;
      }
    }
    const at = word.typed++;
    this.typing.hit(word, at, late);
    this.score.letter();
    const final = finished(word);
    const { length } = word.text;
    if (target.shield) {
      this.events.push({ type: 'charged', letter: at, length });
      if (final) this.raiseShield();
      return;
    }
    if (final) this.locked = null;
    this.owed.push({ word, zombieId: zombie?.id ?? null, letter: at, final });
    if (!this.guns.ready) return;
    // One key, one shot. Those that had to wait for the gun go along, and the last letter never waits for them.
    this.released = true;
    do this.fireNext();
    while (final && this.owed.length > 0 && this.guns.ready);
  }

  /** A gun never runs dry in the middle of a word: if the rest of this one takes more rounds than there are, it is reloaded first. */
  private haveEnough(): void {
    const word = this.locked === this.shield?.word ? null : this.locked;
    const needs = this.owed.length + (word ? word.text.length - word.typed : 0);
    if (this.guns.left < Math.max(1, needs)) this.reload();
  }

  private reload(): void {
    if (this.guns.reload()) this.events.push({ type: 'reload', weapon: this.guns.kind });
  }

  /** A word is done. This is the moment to reload: if hardly anything is left after a kill, or too little for whoever is next. */
  private lookAtMagazine(killed: boolean): void {
    const { guns } = this;
    const next = this.targets().find(({ shield }) => !shield)?.word;
    if ((killed && guns.isDown(RELOADS_AT.kill)) || (next && guns.left < next.text.length - next.typed)) this.reload();
  }

  /** Fires the first letter that waits, if what it was meant for is still there. */
  private fireNext(): void {
    const { word, zombieId, letter, final } = this.owed.shift()!;
    const zombie = this.zombies.find((z) => z.id === zombieId) ?? null;
    if (zombie ? !zombie.words.includes(word) : this.canister?.word !== word) return;
    this.guns.spend();
    this.nextShot = QUICK_FIRE;
    this.events.push({ type: 'shot', zombieId, head: word.head, letter, length: word.text.length, final });
    if (final) {
      this.score.word(word.text.length);
      const killed = zombie !== null && this.loseWord(zombie, word, 'shot');
      if (!zombie) this.usePower();
      else if (killed && this.powers.chains > 0) this.chainFrom(zombie);
      this.lookAtMagazine(killed);
    }
    // Only a word that no magazine is large enough for gets this far.
    if (this.guns.left === 0) this.reload();
  }

  /** `real` is your own time: slow motion doesn't slow your hands. */
  private updateGun(real: number): void {
    const { guns } = this;
    if (guns.update(real)) this.events.push({ type: 'reloaded', weapon: guns.kind });
    this.nextShot -= real;
    while (this.released && this.owed.length > 0 && guns.ready && this.nextShot <= 0) this.fireNext();
    if (this.owed.length === 0 || !guns.ready) this.released = false;
    this.resting += real;
    if (this.resting >= RELOADS_AT.rest && this.owed.length === 0 && !this.locked && guns.isDown(RELOADS_AT.idle)) this.reload();
  }

  releaseTarget(): void {
    this.locked = this.interrupted = null;
  }

  /** Poison is on its way: a short word can stop it. The lamp takes a `long` one. It begins with a letter that nothing else needs now. */
  protected offerShield(warning: number, travel: number, long = false): void {
    this.patience = 1;
    if (this.shield?.up) this.events.push({ type: 'unshielded' });
    this.shield = null;
    const others = this.lettersOnScreen();
    const rest = this.locked?.text.slice(this.locked.typed) ?? '';
    const all = new Set([...others, ...rest]);
    const text = (long && (this.bag.long(all) ?? this.bag.long(others))) || (this.bag.pick({ grades: [1, 1], blocked: all, size: 'quick' }) ?? this.bag.pick({ grades: [1, 1], blocked: others, size: 'short' }));
    if (text === null) return;
    this.shield = { word: { text, typed: 0, head: 0 }, up: false, areas: [], left: SHIELD.stands };
    const needs = SHIELD.look + text.length * (this.typing.rhythm ?? 0) * SHIELD.spare;
    this.patience = clampTo((needs - travel) / warning, [1, long ? SHIELD.mostLong : SHIELD.most]);
  }

  /** While poison gathers, or the lamp whirls, its time runs slower for those who type slower. In the air it is as fast as ever. */
  private gathering(dt: number, timeLeft: number, travel: number): number {
    return timeLeft > travel ? dt / this.patience : dt;
  }

  private raiseShield(): void {
    const { attack, globs } = this;
    const shield = this.shield!;
    const half = POISON.width / 2;
    shield.up = true;
    shield.areas = joined([...(attack && stoppable(attack.kind) ? [attack] : []), ...globs.map(({ x }) => ({ low: x - half, high: x + half }))]);
    this.score.word(shield.word.text.length);
    // It has to think of something else first.
    const thrower = this.zombies.find((z) => z.id === globs[0]?.zombieId);
    if (thrower) thrower.attackIn += POISON.daunted;
    this.locked = this.goBack();
    this.events.push({ type: 'shielded', areas: shield.areas });
  }

  /** The word you left for the shield, if it is still there. */
  private goBack(): Word | null {
    const word = this.interrupted;
    this.interrupted = null;
    return word && (word === this.canister?.word || this.zombies.some((z) => z.words.includes(word))) ? word : null;
  }

  private updateShield(dt: number): void {
    const { shield } = this;
    if (!shield || (this.attack && stoppable(this.attack.kind)) || this.globs.length > 0) return;
    if (shield.up) {
      shield.left -= dt;
      if (shield.left > 0) return;
      this.events.push({ type: 'unshielded' });
    } else {
      const { text, typed } = shield.word;
      this.typing.take(shield.word);
      if (typed > 0) this.vanished.push({ text, typed, left: VANISHED_FOR, following: false });
      // The rest of its letters may still be on their way out of your fingers. Your old word waits.
      if (this.locked === shield.word) this.releaseTarget();
    }
    this.shield = null;
  }

  /** Takes a word from a zombie. The last one kills it: then this returns true. */
  private loseWord(z: Zombie, word: Word, by: Blow): boolean {
    z.words = z.words.filter((w) => w !== word);
    if (this.locked === word) this.locked = null;
    if (!finished(word)) this.typing.take(word);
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
      if (z.doing.name === 'walking') this.stagger(z, CONDUCTOR.recoil.by, CONDUCTOR.recoil.lasts);
    } else if (kind === 'hive') {
      this.loseBody(z, head);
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

  /** One of The Hive's bodies is shot to pieces. Whatever it was about to throw is gone, and the ring staggers. */
  private loseBody(z: Zombie, head: number): void {
    const { by, lasts, swing } = HIVE.recoil;
    this.globs = this.globs.filter((g) => g.zombieId !== z.id || g.head !== head || g.timeLeft <= POISON.travel);
    // Away from the side that was hit.
    z.spin += swing * (Math.sign(turnedAway(z, head, this.player.x)) || 1);
    // Reared up over the barricade it needs a little longer before it bursts through.
    if (z.doing.name === 'breaching') z.doing.time = Math.max(0, z.doing.time - BREACH.flinch);
    else this.stagger(z, by, lasts);
  }

  /** Throws it back, but never into another master who comes behind it. */
  private stagger(z: Zombie, by: number, lasts: number): void {
    const { radius } = ZOMBIES[z.kind];
    const room = this.zombies.flatMap((o) => {
      const need = radius + ZOMBIES[o.kind].radius + 0.1;
      return o !== z && ZOMBIES[o.kind].master && o.distance > z.distance && Math.abs(o.x - z.x) < need ? [Math.max(z.distance, o.distance - need)] : [];
    });
    z.doing = { name: 'reeling', time: 0, lasts, from: { x: z.x, distance: z.distance }, to: { x: z.x, distance: Math.min(SPAWN.distance, z.distance + by, ...room) } };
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
    // It stays while you type its word.
    this.powers.update(dt, this.kills, this.zombies, canister !== null && this.locked === canister.word, () => {
      const text = this.bag.pick({ grades: levelOf(this.level).grades, blocked: this.lettersOnScreen() });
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
    const words = [...this.zombies.flatMap((z) => z.words), ...(canister ? [canister.word] : []), ...(this.shield && !this.shield.up ? [this.shield.word] : [])];
    // The rest of The Conductor's sentence is already decided.
    const coming = this.zombies.flatMap((z) => z.coming).filter((text) => text !== null);
    return new Set([...words.flatMap(({ text, typed }) => [text[0]!, text[typed] ?? text[0]!]), ...coming.map((text) => text[0]!)]);
  }

  private wordFor(kind: ZombieKind, blocked = this.lettersOnScreen()): string | null {
    return this.bag.pick({ grades: levelOf(this.level).grades, blocked, size: ZOMBIES[kind].wordSize ?? 'any' });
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
    // Nobody steps onto the track in front of a train, or when one may soon be due.
    const quiet = !this.express.due && !this.zombies.some((z) => z.kind === 'conductor' && wordsLeft(z) <= 2);
    const ways = ENTRANCES[kind].filter((way) => (way === 'stairs' || quiet) && !this.zombies.some((z) => z.doing.name === 'entering' && z.doing.way === way));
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
    const { facing } = z;
    this.advance(z, dt);
    if (z.kind === 'conductor') this.smite(z);
    if (z.kind !== 'hive') return;
    z.facing = facing;
    this.roll(z, dt);
    if (this.dead || z.doing.name !== 'walking' || !atBarricade(z)) return;
    z.doing = { name: 'breaching', time: 0 };
    this.globs = this.globs.filter((g) => g.timeLeft <= POISON.travel);
    this.events.push({ type: 'rears', zombieId: z.id });
  }

  /** The Hive turns round and round, but never so far that you see none of the heads that still live. */
  private roll(z: Zombie, dt: number): void {
    const enough = Math.min(HIVE.shows, z.words.length);
    const shows = (by: number) => z.words.filter(({ head }) => Math.abs(turnedAway(z, head, this.player.x, by)) < HIVE.reads - 0.12).length >= enough;
    const way = Math.sign(z.spin) || 1;
    let wanted = way * HIVE.spin;
    if (!shows(0)) {
      // Whichever way is shorter.
      let by = 0;
      while (by < Math.PI && !shows(by) && !shows(-by)) by += 0.1;
      wanted = (shows(by) ? 1 : -1) * HIVE.hurry;
    } else if (!shows(way * 0.3)) wanted = -way * HIVE.spin;
    else if (z.doing.name === 'breaching') wanted = 0;
    z.spin += (wanted - z.spin) * Math.min(1, dt * 2.6);
    z.facing = wrap(z.facing + z.spin * dt);
  }

  private advance(z: Zombie, dt: number): void {
    const { doing } = z;
    const before = { x: z.x, distance: z.distance };
    const slowed = doing.name === 'attacking' && stoppable(doing.kind);
    if (doing.name !== 'walking') doing.time += slowed ? this.gathering(dt, ATTACKS[doing.kind].warning - doing.time, 0) : doing.name === 'breaching' && !this.guns.ready ? dt * BREACH.waits : dt;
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
        const t = Math.min(1, doing.time / (doing.lasts * 0.41));
        z.x = doing.from.x + (doing.to.x - doing.from.x) * t * (2 - t);
        z.distance = doing.from.distance + (doing.to.distance - doing.from.distance) * t * (2 - t);
        z.speed = z.drift = 0;
        if (doing.time >= doing.lasts) z.doing = { name: 'walking' };
        return;
      }
      case 'breaching':
        z.speed = z.drift = 0;
        if (doing.time >= BREACH.rears) this.breakThrough(z);
        return;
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
      if (name === 'smiting') return 6;
      // Nothing on the platform can stop The Hive, and only The Hive can stop The Conductor.
      if (z.kind === 'hive') return 5;
      if (z.kind === 'conductor') return 4;
      if (name === 'entering' || name === 'attacking' || name === 'striking' || name === 'kneeling') return 3;
      return name === 'thrown' || name === 'reeling' ? 1 : 0;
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
    // A master brings many words of its own, so it keeps to the pace you chose for words.
    if (ZOMBIES[z.kind].master) speed *= WORD_PACE[this.difficulty];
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
      attack.timeLeft -= stoppable(attack.kind) ? this.gathering(dt, attack.timeLeft, ATTACKS[attack.kind].travel) : dt;
      if (attack.timeLeft > 0) return;
      const { x } = this.player;
      const hit = x > attack.low && x < attack.high;
      const stopped = stoppable(attack.kind) && this.shield?.up === true;
      this.attack = null;
      this.events.push({ type: 'landed', kind: attack.kind, x: attack.x, stopped });
      if (hit && !stopped && !this.untouchable) this.takeHit(attack.kind, attack.zombieId);
      else if (attack.kind === 'lunge') this.reel(attack.zombieId);
      else if (attack.kind === 'swing' && stopped) this.rebound(attack.zombieId);
      return;
    }
    for (const z of this.zombies) {
      const { attack: kind, stopAt } = ZOMBIES[z.kind];
      if (!kind || z.doing.name !== 'walking') continue;
      const [from, to] = kind === 'lunge' ? LUNGE_RANGE : [0, kind === 'swing' ? SWING_RANGE : stopAt + 0.02];
      if (z.distance < from || z.distance > to) continue;
      z.attackIn -= dt;
      if (z.attackIn <= 0 && !this.attack && this.globs.length === 0 && this.isVisible(z) && (kind !== 'lunge' || this.leapIsClear(z))) this.startAttack(z, kind);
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
    if (stoppable(kind)) this.offerShield(warning, travel, kind === 'swing');
    this.events.push({ type: 'warning', kind, zombieId: z.id, slower: stoppable(kind) ? this.patience : 1 });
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
    if (z) this.stagger(z, 1.6, REEL_TIME);
  }

  /** The lamp has bounced off your shield, and pulls The Conductor back with it. */
  private rebound(id: number): void {
    const z = this.zombies.find((o) => o.id === id);
    if (z) this.stagger(z, CONDUCTOR.rebound.by, CONDUCTOR.rebound.lasts);
  }

  /** The Conductor has reached you, and that is the end: no shield, no step aside, and no last word. */
  private smite(z: Zombie): void {
    // Nobody can look away while a train comes, so he waits for that.
    if (this.dead || z.doing.name !== 'walking' || this.safeFor > 0) return;
    if (!atBarricade(z) && !(z.distance <= nearest(z.kind) + BLOW.over && blocked(z, this.zombies))) return;
    if (this.damageOff) {
      this.stagger(z, HIVE.shoved, REEL_TIME);
      return;
    }
    this.fatalWord = this.blame('blow', z.id);
    this.events.push({ type: 'smites', zombieId: z.id });
    this.die('blow', z.id);
  }

  /** The Hive's bodies throw together: the closer it comes, the more of them. */
  private updatePoison(dt: number): void {
    // The time until its next volley runs along, or there would be less rest in between.
    const rests = this.globs.some((g) => g.timeLeft > POISON.travel) ? dt / this.patience : dt;
    for (const glob of this.globs) glob.timeLeft -= this.gathering(dt, glob.timeLeft, POISON.travel);
    const landed = this.globs.filter((g) => g.timeLeft <= 0);
    this.globs = this.globs.filter((g) => g.timeLeft > 0);
    const stopped = this.shield?.up === true;
    for (const glob of landed) {
      this.events.push({ type: 'splashed', glob, stopped });
      // Several that come down together count as one.
      if (!stopped && Math.abs(this.player.x - glob.x) < POISON.width / 2 && !this.untouchable) this.takeHit('poison', glob.zombieId);
      if (this.dead) return;
    }
    const z = this.zombies.find((o) => o.kind === 'hive');
    if (!z || z.doing.name === 'breaching') return;
    // All of it has run down your shield: it shrinks back.
    if (stopped && landed.length > 0 && this.globs.length === 0 && z.doing.name === 'walking') this.stagger(z, POISON.shrinks, HIVE.recoil.lasts);
    z.attackIn -= rests;
    const volley = POISON.volleys.find(({ within }) => z.distance <= within);
    if (z.attackIn > 0 || !volley || this.attack || this.safeFor > 0 || this.globs.length > 0) return;
    z.attackIn = volley.every;
    this.throwTogether(z, volley.lumps);
  }

  /** `lumps` of its living bodies, those turned towards you first, each aim at another part of the walkway. */
  private throwTogether(z: Zombie, lumps: number): void {
    const { x } = this.player;
    const away = (head: number) => turnedAway(z, head, x);
    const heads = z.words.map((w) => ({ head: w.head, wish: Math.abs(away(w.head)) + this.random() * 1.2 })).sort((a, b) => a.wish - b.wish).slice(0, lumps).map(({ head }) => head);
    const yours = POISON.lanes.reduce((best, lane) => (Math.abs(lane - x) < Math.abs(best - x) ? lane : best));
    // One always comes to where you stand. A single one is aimed at you, more of them each take a part of the walkway.
    const others = POISON.lanes.filter((lane) => lane !== yours).map((lane) => ({ lane, wish: this.random() })).sort((a, b) => a.wish - b.wish).slice(0, heads.length - 1).map(({ lane }) => lane);
    const places = heads.length === 1 ? [clampTo(x, [-PLAYER.halfWidth, PLAYER.halfWidth])] : [yours, ...others].sort((a, b) => a - b);
    // Those on its left throw to its left, so nothing crosses in the air.
    heads.sort((a, b) => Math.sin(away(a)) - Math.sin(away(b)));
    const globs = heads.map((head, i): Glob => ({ id: this.nextId++, zombieId: z.id, head, x: places[i]!, timeLeft: POISON.warning + POISON.travel + i * 0.05 }));
    this.globs.push(...globs);
    this.offerShield(POISON.warning, POISON.travel);
    this.events.push({ type: 'gathers', zombieId: z.id, globs, slower: this.patience });
  }

  /** The Hive bursts through the barricade. Nothing can save you now. */
  private breakThrough(z: Zombie): void {
    if (this.damageOff) {
      this.stagger(z, HIVE.shoved, REEL_TIME);
      return;
    }
    this.strikes = STRIKES.max;
    this.events.push({ type: 'breached', zombieId: z.id, x: z.x });
    this.die('breach', z.id);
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
    let raised = false;
    let next: Zombie | null = null;
    for (const z of this.zombies) {
      const { doing } = z;
      // They have better things to do with their hands.
      if (ZOMBIES[z.kind].master) continue;
      const missing = Math.abs(z.x - this.player.x) - armOf(z);
      const reaches = missing <= (z.strikeIn < -SWIPE.patience ? SWIPE.stretch : 0);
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
        raised ||= !doing.landed;
        continue;
      }
      if (missing > SWIPE.stretch || !(atBarricade(z) ? doing.name === 'walking' || doing.name === 'stumbling' : heldUp(z))) continue;
      z.strikeIn -= dt;
      // Whoever has waited longest is next. Otherwise the same one could keep all the others waiting for ever.
      if (reaches && z.strikeIn <= 0 && (!next || z.strikeIn < next.strikeIn)) next = z;
    }
    // Every hand that comes down hurts, so nobody strikes while you can't be hurt.
    if (!next || raised || this.safeFor > 0 || this.invulnerableFor > SWIPE.lands) return;
    next.doing = { name: 'striking', time: 0, hand: handOf(next) ?? (this.random() < 0.5 ? 'l' : 'r'), landed: false };
    this.events.push({ type: 'raised', zombieId: next.id });
  }

  private takeHit(cause: Cause, zombieId: number, hand: Hand = 'r'): void {
    this.invulnerableFor = STRIKES.invulnerable;
    this.arrivals.pause(STRIKES.spawnPause);
    if (this.damageOff) return;
    this.strikes++;
    const word = this.blame(cause, zombieId);
    this.events.push({ type: 'strike', strikes: this.strikes, cause, zombieId, hand });
    if (this.strikes < STRIKES.max) return;
    this.fatalWord = word;
    this.die(cause, zombieId);
  }

  /** Notes which word would have saved you, and returns it. */
  private blame(cause: Cause, zombieId: number): string | null {
    const { shield } = this;
    const z = this.zombies.find((o) => o.id === zombieId);
    const unraised = (cause === 'spit' || cause === 'swing' || cause === 'poison') && shield && !shield.up;
    const word = unraised ? shield.word : z && z.kind !== 'hive' ? z.words[0]! : null;
    if (word) this.typing.lose(word, unraised ? 'shield' : 'hit');
    return word?.text ?? null;
  }

  private die(cause: Cause, zombieId: number): void {
    this.death = { cause, zombieId, time: 0 };
    this.attack = null;
    this.globs = [];
    if (this.shield?.up) this.events.push({ type: 'unshielded' });
    this.shield = null;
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
    // A master does it alone.
    const alone = death.cause === 'breach' || death.cause === 'blow';
    if (!alone && this.mob.length === 0) this.gather(x);
    for (const z of this.zombies) {
      if (z.doing.name !== 'walking') z.doing.time += dt;
      const member = this.mob.find((m) => m.z === z);
      if (member) {
        this.pounce(member, x, time, dt);
        continue;
      }
      if (alone && z.id === death.zombieId) {
        if (death.cause === 'breach') this.drown(z, x, time, real);
        else this.strikeDown(z, time, real);
        continue;
      }
      const { name } = z.doing;
      if (name === 'entering' || name === 'thrown' || name === 'reeling') {
        z.doing.time -= dt;
        this.move(z, dt);
        continue;
      }
      if (name !== 'walking') z.doing = { name: 'walking' };
      if (z.kind === 'hive') {
        this.move(z, dt);
        continue;
      }
      const speed = Math.max(ZOMBIES[z.kind].speed, 1.7) * z.pace;
      if (atBarricade(z)) shuffle(z, this.zombies, speed, x, dt);
      else step(z, this.zombies, speed, x, dt);
    }
    this.keepApart(dt);
    if (!alone) this.strikeTogether(time);
  }

  /** The Hive leaps through what was the barricade, and comes down on top of you. The others leave you to it. */
  private drown(z: Zombie, x: number, time: number, dt: number): void {
    if (z.doing.name !== 'drowning') z.doing = { name: 'drowning', time: 0, from: { x: z.x, distance: z.distance }, to: { x, distance: -BREACH.lands } };
    const { doing } = z;
    doing.time = time;
    const t = Math.min(1, time / BREACH.leap);
    z.x = doing.from.x + (doing.to.x - doing.from.x) * t;
    z.distance = doing.from.distance + (doing.to.distance - doing.from.distance) * t;
    z.height = PLAYER.walkwayHeight * clampTo(-z.distance / 0.4 + 0.5, [0, 1]);
    // The heads that still live come round to look at you.
    const nearest = z.words.map(({ head }) => turnedAway(z, head, x)).reduce((best, away) => (Math.abs(away) < Math.abs(best) ? away : best), Math.PI);
    z.spin += (clampTo(-nearest * 4, [-3, 3]) - z.spin) * Math.min(1, dt * 6);
    z.facing = wrap(z.facing + z.spin * dt);
  }

  /** The Conductor steps in front of you with his lamp raised, and brings it down. The others leave you to him. */
  private strikeDown(z: Zombie, time: number, dt: number): void {
    if (z.doing.name !== 'smiting') {
      const x = z.x + clampTo(this.player.x - z.x, [-BLOW.aside, BLOW.aside]);
      const { x: left, distance } = z;
      // With others in front of him he stays where he is.
      const to = blocked(z, this.zombies) ? { x: left, distance } : { x: clampTo(x, roomAt(BLOW.stands, ZOMBIES[z.kind].radius)), distance: BLOW.stands };
      z.doing = { name: 'smiting', time: 0, from: { x: left, distance }, to };
    }
    const { doing } = z;
    doing.time = time;
    const before = { x: z.x, distance: z.distance };
    const t = Math.min(1, time / (BLOW.lands * 0.85));
    const gone = t * t * (3 - 2 * t);
    z.x = doing.from.x + (doing.to.x - doing.from.x) * gone;
    z.distance = doing.from.distance + (doing.to.distance - doing.from.distance) * gone;
    // He never takes his eyes off you.
    if (dt > 0) turnAndMeasure(z, before, this.player.x, dt, undefined, 0);
    if (time >= BLOW.lands) this.strikes = STRIKES.max;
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
    this.globs = [];
    let nearest: number = THROWN.to;
    let before: Zombie | null = null;
    for (const z of [...this.zombies].sort((a, b) => a.distance - b.distance)) {
      const rules = ZOMBIES[z.kind];
      // Even The Hive has to let go of the barricade.
      if (z.doing.name === 'breaching') this.stagger(z, HIVE.shoved, REEL_TIME);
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
      const end = z.kind === 'hive' ? SLOW.hive : SLOW.master;
      this.slow.start(end);
      this.safeFor = end.safe;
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
    this.globs = this.globs.filter((g) => g.zombieId !== id || g.timeLeft <= POISON.travel);
    if (this.locked && z.words.includes(this.locked)) this.locked = null;
    this.kills++;
    this.score.kill(z.kind);
    const forward = this.random() < FORWARD[z.kind];
    this.events.push({ type: 'killed', kind: z.kind, zombieId: id, head, by, forward });
    this.celebrate(z, by);
    if (z.kind === 'conductor') this.express.call(z);
    // Those that die in the water sink, and the train takes The Conductor. The others lie a step ahead of where they stood, or a step behind.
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

/** What a shield can stop: poison, and the lamp. Not something the weight of a Brute. */
const stoppable = (kind: AttackKind): boolean => kind !== 'lunge';

/** How often each kind falls on its face. The others fall on their back. */
const FORWARD: Record<ZombieKind, number> = { walker: 0.5, runner: 1, spitter: 0.45, crawler: 1, armoured: 0.45, bloater: 0, screamer: 0, brute: 1, conductor: 1, hive: 1 };

/** An angle between -π and π. */
const wrap = (angle: number): number => angle - Math.round(angle / (Math.PI * 2)) * Math.PI * 2;

/** How far one of The Hive's heads looks past you, in radians, once the ring has turned `by` further. Positive is to your right. */
export const turnedAway = (z: Pick<Zombie, 'x' | 'distance' | 'facing'>, head: number, playerX: number, by = 0): number =>
  wrap(z.facing + by + (HIVE.turns[head] ?? 0) - Math.atan2(playerX - z.x, z.distance + PLAYER.standBack));

/** The word on a zombie that you are furthest into. */
const mostTyped = (z: Zombie): Word => z.words.reduce((best, word) => (word.typed > best.typed ? word : best));

const clampTo = (x: number, [low, high]: readonly [number, number]): number => Math.min(high, Math.max(low, x));

const nearestLane = (x: number, lanes: readonly number[]): number => lanes.reduce((best, lane) => (Math.abs(lane - x) < Math.abs(best - x) ? lane : best));

/** How far to the side it can reach you, and you can reach it. */
const armOf = (z: Zombie): number => SWIPE.reach + ZOMBIES[z.kind].radius - ZOMBIES.walker.radius;

/** At the barricade, close enough to strike over it. */
const atBarricade = (z: Zombie): boolean => ZOMBIES[z.kind].stopAt === 0 && z.distance <= nearest(z.kind) + 0.05;

/** Close behind the others at the barricade, with nowhere to go. It can still throw itself forward. */
const heldUp = (z: Zombie): boolean =>
  z.doing.name === 'walking' && ZOMBIES[z.kind].stopAt === 0 && z.distance <= nearest(z.kind) + SWIPE.over && z.speed < ZOMBIES[z.kind].speed * 0.5;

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
