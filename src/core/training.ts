import { ATTACKS } from '../config/tuning';
import type { WeaponKind } from '../config/weapons';
import { Simulation, makeZombie, type GameEvent, type RunOptions, type Zombie } from './simulation';

/** What the player is told now. */
export interface Lesson {
  readonly text: string;
  /** The keys it takes. A dash stands between two of them. */
  readonly keys?: readonly string[];
  /** One more line, smaller. */
  readonly note?: string;
}

/** What is learned, in this order. */
export const STEPS = ['shoot', 'choose', 'dodge', 'shield', 'weapon', 'ready'] as const;
export type Step = (typeof STEPS)[number];

/** Nobody comes closer than this while you learn. */
const CLOSEST = 4.2;
/** Where the first ones begin to walk, in metres. */
const FROM = 14;
/** The Spitter stands here from the start, so nobody has to wait for it. */
const SPITS_FROM = 12.6;
/** Seconds: until the first spit after a new text, between two spits, before the next step, and for the last text. */
const READS = 3.2;
const AGAIN = 2.4;
const NEXT = 1;
const READY = 4.5;
/** The warning before a spit takes so many times as long as in the game. */
const PATIENT = 1.7;

/**
 * The first minute: the station teaches you what you need, one thing at a time, and waits until you have done it.
 * Nothing can hurt you. Whoever is dead stays where it fell, and the first level follows without a cut.
 */
export class Training extends Simulation {
  step: Step = 'shoot';
  /** Everything has been learned. */
  done = false;
  /** What went wrong at the last try. */
  private slip = '';
  /** Seconds until the next step begins, or null while you are at work on this one. */
  private nextIn: number | null = null;
  private left = READY;
  private people = 0;
  /** The Spitter has a word now, so it can be shot. */
  private armed = false;

  constructor(random?: () => number, options?: RunOptions) {
    super(random, options);
    this.spawningOff = this.damageOff = true;
    this.add('walker', 'dead', 0.2);
  }

  /** How many steps are behind you. */
  get learned(): number {
    return STEPS.indexOf(this.step) + (this.nextIn === null ? 0 : 1);
  }

  get lesson(): Lesson {
    const { slip } = this;
    switch (this.step) {
      case 'shoot':
        return { text: 'Type the word on its head', note: slip || 'Every right letter is a shot' };
      case 'choose':
        return { text: 'Two of them. The first letter picks one', note: slip || 'Backspace lets go of a word' };
      case 'dodge':
        return { text: 'It spits at you. Step aside', keys: ['←', '→'], note: slip || 'Get out of the yellow strip' };
      case 'shield':
        if (this.armed) return { text: 'Now shoot it', note: slip };
        return { text: 'Or type the yellow word', note: slip || 'It raises a shield' };
      case 'weapon':
        return { text: 'Take another gun', keys: ['Wheel', 'or', 'Tab'], note: 'An empty gun reloads by itself' };
      case 'ready':
        return { text: 'Five hits and you are dead', note: 'Shoot them before they reach you' };
    }
  }

  override update(dt: number, real = dt): void {
    super.update(dt, real);
    for (const z of this.zombies) {
      if (z.distance >= CLOSEST) continue;
      z.distance = CLOSEST;
      z.speed = 0;
    }
    if (this.step === 'ready') {
      this.left -= real;
      if (this.left <= 0) this.done = true;
      return;
    }
    if (this.nextIn === null) {
      if (this.isLearned) this.nextIn = NEXT;
      return;
    }
    this.nextIn -= real;
    if (this.nextIn <= 0) this.begin(STEPS[STEPS.indexOf(this.step) + 1]!);
  }

  override typeLetter(letter: string, late = 0): void {
    const before = this.typing.wrong;
    super.typeLetter(letter, late);
    if (this.typing.wrong === before) this.slip = '';
    else if (this.locked) this.slip = 'Wrong letter. The lit one is next';
    else if (this.targets().length > 0) this.slip = 'No word here begins with that letter';
  }

  override takeWeapon(kind: WeaponKind): void {
    super.takeWeapon(kind);
    if (this.step === 'weapon') this.nextIn ??= NEXT;
  }

  /** Whether you have been out of the way of a spit, or behind a shield. */
  override takeEvents(): GameEvent[] {
    const events = super.takeEvents();
    for (const event of events) {
      if (event.type !== 'landed') continue;
      const hit = Math.abs(this.player.x - event.x) < ATTACKS.spit.width / 2;
      if (this.step === 'dodge') {
        if (hit) this.slip = 'That one hit you. Get out of the yellow strip';
        else this.nextIn ??= NEXT;
      } else if (this.step === 'shield') {
        this.slip = event.stopped ? '' : 'Type it before the poison lands';
        if (event.stopped) this.arm();
      }
      for (const z of this.zombies) z.attackIn = this.armed ? Infinity : AGAIN;
    }
    return events;
  }

  private get isLearned(): boolean {
    return (this.step === 'shoot' || this.step === 'choose' || this.step === 'shield') && this.zombies.length === 0;
  }

  /** While you learn to step aside, that is the only way out. */
  protected override offerShield(warning: number, travel: number): void {
    if (this.step === 'shield') super.offerShield(warning, travel);
    this.patience = Math.max(this.patience, PATIENT);
  }

  /** It has shown what it can do. Now it may be shot. */
  private arm(): void {
    this.armed = true;
    for (const z of this.zombies) z.words = [{ text: 'acid', typed: 0, head: 0 }];
  }

  private begin(step: Step): void {
    this.step = step;
    this.nextIn = null;
    this.slip = '';
    if (step === 'choose') {
      this.add('walker', 'bone', -1.3);
      this.add('walker', 'cold', 1.3);
    } else if (step === 'dodge') this.add('spitter', null, 0, SPITS_FROM);
    else if (step === 'shield') for (const z of this.zombies) z.attackIn = READS;
  }

  private add(kind: Zombie['kind'], word: string | null, x: number, distance = FROM): void {
    // Below zero, so that none of them is mistaken for somebody in the run that follows.
    this.zombies.push(makeZombie({ id: -101 - this.people++, kind, x, distance, attackIn: READS, ...(word && { word }) }));
  }
}
