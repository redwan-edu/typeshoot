import type { ZombieKind } from '../config/tuning';

/** One breath through a ruined throat. */
export interface Breath {
  /** Seconds from now, and how long it lasts. */
  readonly delay?: number;
  readonly seconds: number;
  /** Pitch at the start, in the middle and at the end. */
  readonly pitch: readonly [number, number, number];
  /** Shape of the mouth: its two strongest tones, at the start and at the end. */
  readonly mouth: readonly [readonly [number, number], readonly [number, number]];
  /** Share of air, without any voice, 0 to 1. */
  readonly air: number;
  /** How torn the voice is, 0 to 1. */
  readonly rasp: number;
  readonly gain: number;
  /** Shifts it a little to the side, for a kind with more than one mouth. */
  readonly aside?: number;
  /** Nothing above this comes through, such as behind a helmet. */
  readonly behind?: number;
}

const between = (random: () => number, low: number, high: number): number => low + random() * (high - low);

/** What each kind says when it says nothing in particular. Every one can be told apart with your eyes closed. */
export function breaths(kind: ZombieKind, random: () => number): Breath[] {
  const any = (low: number, high: number) => between(random, low, high);
  switch (kind) {
    case 'walker': {
      // A long, empty moan.
      const p = any(78, 104);
      return [{ seconds: any(1.1, 1.9), pitch: [p, p * any(1.1, 1.35), p * 0.78], mouth: [[340, 820], [560, 1050]], air: 0.22, rasp: 0.35, gain: 0.5 }];
    }
    case 'runner': {
      // Pants like a dog, and snarls in between.
      const p = any(150, 185);
      const pants: Breath[] = Array.from({ length: 4 }, (_, i) => ({ delay: i * 0.23, seconds: 0.15, pitch: [p, p * 1.12, p * 0.9], mouth: [[620, 1700], [760, 1950]], air: 0.72, rasp: 0.5, gain: 0.46 }));
      return [...pants, { delay: 0.95, seconds: 0.42, pitch: [p * 0.8, p * 1.3, p * 0.75], mouth: [[520, 1500], [700, 1350]], air: 0.25, rasp: 0.9, gain: 0.6 }];
    }
    case 'spitter':
      // Chokes on what fills its throat. The bubbles are added in sounds.ts.
      return [{ seconds: 1.0, pitch: [118, 96, 132], mouth: [[300, 1000], [460, 760]], air: 0.4, rasp: 0.55, gain: 0.46 }];
    case 'crawler':
      // Air drawn in through a torn windpipe, then a thin groan.
      return [
        { seconds: 0.55, pitch: [210, 250, 270], mouth: [[900, 2500], [1300, 3000]], air: 0.94, rasp: 0.3, gain: 0.4 },
        { delay: 0.62, seconds: 0.7, pitch: [172, 150, 112], mouth: [[620, 1450], [380, 1000]], air: 0.35, rasp: 0.7, gain: 0.34 },
      ];
    case 'armoured': {
      // The same moan as the others, but behind steel.
      const p = any(70, 86);
      return [{ seconds: any(0.9, 1.3), pitch: [p, p * 1.2, p * 0.85], mouth: [[300, 640], [380, 700]], air: 0.3, rasp: 0.6, gain: 0.78, behind: 620 }];
    }
    case 'bloater':
      // Something large that has trouble breathing.
      return [
        { seconds: 1.15, pitch: [62, 70, 58], mouth: [[210, 520], [260, 600]], air: 0.55, rasp: 0.25, gain: 0.62 },
        { delay: 1.35, seconds: 0.5, pitch: [84, 66, 48], mouth: [[240, 700], [200, 480]], air: 0.1, rasp: 0.95, gain: 0.6 },
      ];
    case 'screamer': {
      // Sobs, quietly.
      const p = any(400, 470);
      return Array.from({ length: 3 }, (_, i): Breath => ({ delay: i * 0.42 + any(0, 0.08), seconds: 0.34, pitch: [p * (1.1 - i * 0.05), p * 1.22, p * 0.86], mouth: [[760, 1650], [600, 1300]], air: 0.34, rasp: 0.16, gain: 0.4 }));
    }
    case 'brute':
      // You feel it before you hear it.
      return [
        { seconds: 1.7, pitch: [41, 52, 38], mouth: [[190, 470], [330, 720]], air: 0.18, rasp: 0.8, gain: 0.95 },
        { delay: 0.1, seconds: 1.4, pitch: [83, 101, 74], mouth: [[260, 640], [420, 860]], air: 0.2, rasp: 0.9, gain: 0.35 },
      ];
    case 'conductor':
      // Three words, too low to understand.
      return [0, 0.5, 0.86].map((delay, i): Breath => ({ delay, seconds: [0.42, 0.26, 0.75][i]!, pitch: [66, [70, 61, 58][i]!, 47], mouth: [[[430, 900], [300, 1700], [520, 880]][i] as [number, number], [360, 760]], air: 0.3, rasp: 0.5, gain: 0.8 }));
    case 'hive':
      // Ten mouths that never agree. More than five at once can't be told apart.
      return Array.from({ length: 5 }, (_, i): Breath => {
        const p = 88 * [1, 1.19, 1.41, 1.68, 2.02][i]! * any(0.96, 1.05);
        return { delay: any(0, 0.6), seconds: any(0.9, 1.6), pitch: [p, p * any(0.9, 1.25), p * 0.8], mouth: [[any(320, 620), any(800, 1500)], [any(320, 620), any(800, 1500)]], air: 0.3, rasp: any(0.2, 0.8), gain: 0.3, aside: (i - 2) * 0.16 };
      });
  }
}

/** Someone who is locked up in the train and wants to get out: shrieks, yells, and long howls. */
export function locked(random: () => number): Breath {
  const any = (low: number, high: number) => between(random, low, high);
  const sort = random();
  if (sort < 0.4) {
    const p = any(470, 760);
    return { seconds: any(0.5, 1.1), pitch: [p * 0.8, p * any(1.15, 1.4), p * 0.9], mouth: [[950, 2100], [1250, 2700]], air: 0.2, rasp: any(0.4, 0.8), gain: 0.42 };
  }
  if (sort < 0.8) {
    const p = any(190, 310);
    return { seconds: any(0.45, 0.95), pitch: [p * 0.85, p * any(1.2, 1.5), p * 0.8], mouth: [[720, 1350], [900, 1650]], air: 0.22, rasp: any(0.7, 1), gain: 0.5 };
  }
  const p = any(110, 160);
  return { seconds: any(1.1, 1.7), pitch: [p * 0.8, p * 1.35, p * 0.75], mouth: [[420, 980], [760, 1300]], air: 0.25, rasp: 0.8, gain: 0.55 };
}

export interface Speaker {
  readonly id: number;
  readonly kind: ZombieKind;
  /** Metres from the barricade. */
  readonly distance: number;
}

/** Seconds of quiet between two voices in the crowd, however large it is. */
const GAP = 0.55;

/** Decides who in the crowd makes a sound, and when. Those who are close speak more often. */
export class Chorus {
  private readonly waits = new Map<number, number>();
  private gap = 0;

  constructor(private readonly random: () => number = Math.random) {}

  /** The one who speaks now, or null. */
  update<T extends Speaker>(dt: number, crowd: readonly T[]): T | null {
    this.gap -= dt;
    const present = new Set(crowd.map((one) => one.id));
    for (const id of this.waits.keys()) if (!present.has(id)) this.waits.delete(id);
    let who: T | null = null;
    for (const one of crowd) {
      // Somebody new is heard soon: that is how you notice them.
      const left = (this.waits.get(one.id) ?? between(this.random, 0.3, 1.8)) - dt;
      this.waits.set(one.id, left);
      if (left <= 0 && (!who || one.distance < who.distance)) who = one;
    }
    if (!who || this.gap > 0) return null;
    this.waits.set(who.id, between(this.random, 3, 7) * (0.8 + who.distance / 18));
    this.gap = GAP;
    return who;
  }

  clear(): void {
    this.waits.clear();
  }
}
