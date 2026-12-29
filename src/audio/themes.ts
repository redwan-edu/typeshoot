import type { MasterKind } from '../config/tuning';
import type { WeaponKind } from '../config/weapons';

/** The instruments. How each of them sounds is in music.ts. */
export type Voice =
  | 'kick' | 'snare' | 'clap' | 'hat' | 'crash' | 'taiko' | 'rim'
  | 'drone' | 'pad' | 'bass' | 'grit' | 'chug' | 'pluck' | 'strings' | 'bell';

export interface Note {
  readonly voice: Voice;
  /** 0 to 1. */
  readonly gain: number;
  /** Number of the key on a piano, 69 is the A of a tuning fork. Drums have none. */
  readonly key?: number;
  /** Seconds it is held. */
  readonly long?: number;
  /** -1 left to 1 right. */
  readonly pan?: number;
}

export interface Theme {
  /** Beats per minute. A beat has four steps, a bar sixteen. */
  readonly tempo: number;
  /** Steps until it starts over. */
  readonly steps: number;
  /** Evens out how loud the themes are. */
  readonly level: number;
  /** Seconds it takes to come in. At once if left out. */
  readonly enters?: number;
  /** What begins at this step. `heat` from 0, calm, to 1, surrounded. */
  play(step: number, heat: number): Note[];
}

/** All themes are in D minor, so that one can turn into another. */
const D1 = 26;
const D2 = 38;
const D3 = 50;

/** A louder part comes in between `from` and `from` + 0.25. */
const rises = (heat: number, from: number): number => Math.min(1, Math.max(0, (heat - from) / 0.25));
/** Leaves out what can't be heard. */
const audible = (notes: Note[]): Note[] => notes.filter((n) => n.gain > 0.01);

/** The sniper rifle: hold your breath. A deep drone, a heart that beats, a clock that ticks, and a few lonely notes. */
const crosshairs: Theme = {
  tempo: 70, steps: 128, level: 0.72,
  play(step, heat) {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const beat = 60 / this.tempo;
    const root = [0, 0, -4, -4, -2, -2, -5, -5][bar]!;
    const notes: Note[] = [];
    if (s === 0) {
      notes.push({ voice: 'drone', key: D1 + 12 + root, gain: 0.55, long: beat * 4 });
      const third = [15, 15, 16, 16, 16, 16, 16, 15][bar]!;
      [0, 7, third, 24].forEach((up, i) => notes.push({ voice: 'pad', key: D2 + root + up, gain: 0.2, long: beat * 4, pan: [-0.5, 0.4, -0.2, 0.6][i]! }));
    }
    if (s === 0 || s === 3) notes.push({ voice: 'kick', gain: (s === 0 ? 0.62 : 0.4) * (0.7 + 0.3 * heat) });
    // A clock, a little faster when they come close.
    if (s % 4 === 2 || (heat > 0.5 && s % 2 === 0)) notes.push({ voice: 'rim', gain: 0.1 + 0.05 * heat, pan: step % 8 < 4 ? -0.45 : 0.45 });
    const lonely = LONELY[step];
    if (lonely !== undefined) notes.push({ voice: 'bell', key: lonely, gain: 0.24, long: 2.6, pan: step % 3 ? 0.3 : -0.3 });
    const bows = rises(heat, 0.25);
    if (s % 2 === 0) notes.push({ voice: 'strings', key: D3 + root + [0, 0, 3, 0, 2, 0, 3, 5][s / 2]! + (root === 0 ? 0 : [0, 0, 1, 0, 0, 0, 1, 0][s / 2]!), gain: 0.3 * bows * (s % 4 === 0 ? 1 : 0.7), long: 0.16, pan: 0.25 });
    if ([0, 6, 10, 14].includes(s)) notes.push({ voice: 'taiko', gain: 0.42 * rises(heat, 0.55) * (s === 0 ? 1 : 0.6) });
    return audible(notes);
  },
};
/** Step and key. */
const LONELY: Readonly<Record<number, number>> = { 6: 81, 22: 77, 27: 76, 44: 74, 58: 77, 70: 76, 86: 72, 91: 74, 107: 73, 118: 76 };

/** The laser pistol: neon and machines. A pulsing bass, a clap, and runs of bright notes that never rest. */
const neon: Theme = {
  tempo: 118, steps: 128, level: 1.05,
  play(step, heat) {
    const bar = Math.floor(step / 32);
    const s = step % 16;
    const beat = 60 / this.tempo;
    const [root, third] = ([[0, 3], [-4, 4], [3, 4], [-2, 4]] as const)[bar]!;
    const notes: Note[] = [];
    if (step % 32 === 0) [0, third, 7, 14].forEach((up, i) => notes.push({ voice: 'pad', key: D3 + root + up, gain: 0.17, long: beat * 8, pan: [-0.6, 0.6, -0.2, 0.3][i]! }));
    if (s % 4 === 0) notes.push({ voice: 'kick', gain: 0.62 });
    if (s === 4 || s === 12) notes.push({ voice: 'clap', gain: 0.32 });
    if (s % 4 === 2) notes.push({ voice: 'hat', gain: 0.18, long: 0.07, pan: 0.2 });
    else notes.push({ voice: 'hat', gain: 0.09 * rises(heat, 0.2), pan: -0.2 });
    // It ducks under the kick.
    if (s % 4 !== 0) notes.push({ voice: 'bass', key: D2 + root + (s % 4 === 2 ? 12 : 0), gain: s % 4 === 1 ? 0.3 : 0.42, long: 0.1 });
    const run = [0, 7, 12, 12 + third, 19, 12 + third, 12, 7][step % 8]!;
    notes.push({ voice: 'pluck', key: D3 + root + run, gain: 0.2 + 0.05 * heat, long: 0.16, pan: step % 2 ? 0.55 : -0.55 });
    const over = [24, 0, 0, 19, 0, 0, 24 + third, 0, 0, 24, 0, 0, 19, 0, 22, 0][s]!;
    if (over) notes.push({ voice: 'pluck', key: D3 + root + over, gain: 0.22 * rises(heat, 0.4), long: 0.3 });
    if (step === 0) notes.push({ voice: 'crash', gain: 0.14 });
    return audible(notes);
  },
};

/** The pistol: run and gun. Broken drums, a dirty bass, and hard chords. */
const powder: Theme = {
  tempo: 152, steps: 128, level: 0.78,
  play(step, heat) {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const root = [0, 0, 0, 0, -4, -4, -2, -2][bar]!;
    const notes: Note[] = [];
    if (s === 0 || s === 10 || (bar % 2 === 1 && s === 7)) notes.push({ voice: 'kick', gain: 0.75 });
    if (s === 4 || s === 12) notes.push({ voice: 'snare', gain: 0.5 });
    if (s === 9 || (bar % 4 === 3 && s >= 13)) notes.push({ voice: 'snare', gain: 0.15 + 0.12 * heat });
    if (s % 2 === 0) notes.push({ voice: 'hat', gain: s % 4 === 0 ? 0.2 : 0.13, pan: 0.25 });
    else notes.push({ voice: 'hat', gain: 0.09 * rises(heat, 0.3), pan: -0.25 });
    const riff = RIFF[(step % 32)]!;
    if (riff !== null) notes.push({ voice: 'grit', key: D1 + 12 + root + riff, gain: 0.46, long: 0.13 });
    // Guitars: palms on the strings, then let go.
    const chugs = 0.45 + 0.55 * rises(heat, 0.15);
    if (s === 0 && bar % 2 === 0) for (const up of [0, 7, 12]) notes.push({ voice: 'chug', key: D2 + root + up, gain: 0.2 * chugs, long: 0.62, pan: up === 7 ? 0.5 : -0.5 });
    else if ([3, 6, 8, 11, 14].includes(s)) for (const up of [0, 7]) notes.push({ voice: 'chug', key: D2 + root + up, gain: 0.15 * chugs, long: 0.07, pan: up === 7 ? 0.5 : -0.5 });
    const cry = CRY[step];
    if (cry !== undefined) notes.push({ voice: 'strings', key: cry, gain: 0.24 * rises(heat, 0.5), long: 0.5 });
    if (step === 0 || (step === 64 && heat > 0.4)) notes.push({ voice: 'crash', gain: 0.24 });
    return audible(notes);
  },
};
const RIFF = [0, null, 0, 0, null, 3, 0, null, 5, null, 3, 0, null, 0, -2, null, 0, null, 0, 0, null, 3, 0, null, 6, 5, 3, null, 0, null, -2, -1] as const;
const CRY: Readonly<Record<number, number>> = { 0: 74, 8: 77, 16: 76, 28: 72, 32: 74, 48: 69, 64: 70, 72: 74, 80: 77, 96: 72, 104: 76, 112: 79, 120: 77 };

/** The menus: an empty station at night. Long tones, and a tune that somebody once whistled here. */
const night: Theme = {
  tempo: 58, steps: 128, level: 0.62, enters: 2.4,
  play(step) {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const beat = 60 / this.tempo;
    const root = [0, 0, -4, -4, -7, -7, -2, -2][bar]!;
    const notes: Note[] = [];
    if (s === 0 && bar % 2 === 0) {
      notes.push({ voice: 'drone', key: D1 + 12 + root, gain: 0.42, long: beat * 8 });
      const third = [15, 16, 15, 16][bar / 2]!;
      [0, 7, third, 19].forEach((up, i) => notes.push({ voice: 'pad', key: D2 + root + up, gain: 0.17, long: beat * 8, pan: [-0.6, 0.5, -0.2, 0.7][i]! }));
    }
    const whistled = WHISTLED[step];
    if (whistled !== undefined) notes.push({ voice: 'bell', key: whistled, gain: 0.2, long: 3.4, pan: step % 3 ? 0.35 : -0.35 });
    // A heavy door, somewhere below.
    if (step === 60 || step === 124) notes.push({ voice: 'taiko', gain: 0.22, pan: step === 60 ? -0.5 : 0.5 });
    if (s === 8 && bar % 4 === 1) notes.push({ voice: 'rim', gain: 0.07, pan: 0.6 });
    return notes;
  },
};
const WHISTLED: Readonly<Record<number, number>> = { 8: 74, 14: 77, 18: 76, 24: 69, 40: 74, 46: 72, 50: 70, 72: 67, 78: 70, 82: 69, 88: 62, 104: 64, 110: 67, 114: 69 };

/** The Conductor: a train that can't be stopped. Wheels over the rails, a station bell, and a bass that climbs. */
const lastTrain: Theme = {
  tempo: 100, steps: 128, level: 0.76, enters: 1.2,
  play(step, heat) {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const beat = 60 / this.tempo;
    const root = [0, 0, 1, 1, 0, 0, 3, 1][bar]!;
    const notes: Note[] = [];
    // Two axles, a gap, two axles.
    if ([0, 3, 8, 11].includes(s)) notes.push({ voice: 'taiko', gain: s % 8 === 0 ? 0.62 : 0.42 });
    if (s % 2 === 0) notes.push({ voice: 'rim', gain: s % 8 === 0 ? 0.16 : 0.09, pan: s % 4 === 0 ? -0.4 : 0.4 });
    if (s === 0) {
      notes.push({ voice: 'drone', key: D1 + 12 + root, gain: 0.5, long: beat * 4 });
      if (bar % 2 === 0) [0, 6, 12, 15].forEach((up, i) => notes.push({ voice: 'pad', key: D2 + root + up, gain: 0.18, long: beat * 8, pan: [-0.5, 0.5, -0.2, 0.3][i]! }));
    }
    const climb = [0, null, 0, 0, null, 0, 1, null, 0, null, 0, 0, null, 3, 1, null][s]!;
    if (climb !== null) notes.push({ voice: 'grit', key: D1 + 12 + root + climb, gain: 0.36 + 0.08 * heat, long: 0.12 });
    // The bell that rings before the doors close.
    if (step % 64 === 4 || step % 64 === 10) notes.push({ voice: 'bell', key: step % 64 === 4 ? 81 : 74, gain: 0.3, long: 2.6 });
    if (s === 4 || s === 12) notes.push({ voice: 'snare', gain: 0.32 * rises(heat, 0.2) });
    if (s % 4 === 2) for (const up of [0, 6]) notes.push({ voice: 'chug', key: D2 + root + up, gain: 0.15 * rises(heat, 0.3), long: 0.09, pan: up ? 0.5 : -0.5 });
    if (s % 2 === 1) notes.push({ voice: 'strings', key: D3 + 12 + root + [0, 1, 3, 1, 6, 3, 1, 0][(s - 1) / 2]!, gain: 0.2 * rises(heat, 0.5), long: 0.1, pan: 0.3 });
    if (step === 0) notes.push({ voice: 'crash', gain: 0.22 });
    return audible(notes);
  },
};

/** The Hive: six voices at once. Twelve steps to a bar, tones that rub against each other, and drums that never rest. */
const manyMouths: Theme = {
  tempo: 128, steps: 96, level: 0.98, enters: 1.2,
  play(step, heat) {
    const bar = Math.floor(step / 12);
    const s = step % 12;
    const beat = 60 / this.tempo;
    const root = [0, 0, -1, -1, 0, 0, 3, 2][bar]!;
    const notes: Note[] = [];
    if (s % 3 === 0) notes.push({ voice: 'kick', gain: s === 0 ? 0.72 : 0.42 });
    if ([0, 2, 5, 6, 8, 11].includes(s)) notes.push({ voice: 'taiko', gain: s === 0 ? 0.5 : 0.28, pan: s % 2 ? 0.4 : -0.4 });
    if (s === 6) notes.push({ voice: 'snare', gain: 0.4 });
    if (s % 3 !== 0) notes.push({ voice: 'grit', key: D1 + 12 + root + (s === 11 ? 1 : 0), gain: 0.36, long: 0.08 });
    // Neighbouring notes at once: nobody agrees.
    if (s === 0 && bar % 2 === 0) [0, 1, 6, 13, 18].forEach((up, i) => notes.push({ voice: 'pad', key: D2 + root + up, gain: 0.16, long: beat * 6, pan: [-0.7, 0.7, -0.3, 0.4, 0][i]! }));
    notes.push({ voice: 'strings', key: D3 + 12 + root + (step % 2 ? 1 : 0), gain: 0.1 + 0.08 * heat, long: 0.07, pan: step % 2 ? 0.6 : -0.6 });
    if (s % 6 === 0) for (const up of [0, 6, 13]) notes.push({ voice: 'chug', key: D2 + root + up, gain: 0.15 * rises(heat, 0.2), long: 0.2, pan: (up - 6) / 12 });
    notes.push({ voice: 'hat', gain: 0.1 * rises(heat, 0.4), pan: 0.3 });
    if (s === 9 || s === 10) notes.push({ voice: 'strings', key: D3 + 24 + root + (s === 9 ? 6 : 5), gain: 0.22 * rises(heat, 0.5), long: 0.22 });
    if (step === 0) notes.push({ voice: 'crash', gain: 0.25 });
    return audible(notes);
  },
};

export type ThemeName = WeaponKind | MasterKind | 'menu';

/** What plays while you hold each weapon, while a master lives, and on the menus. */
export const THEMES: Readonly<Record<ThemeName, Theme>> = { sniper: crosshairs, blaster: neon, pistol: powder, conductor: lastTrain, hive: manyMouths, menu: night };
