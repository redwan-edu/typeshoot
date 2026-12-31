import type { Word } from './simulation';

/** A part of the walkway. */
export interface Area {
  readonly low: number;
  readonly high: number;
}

/** What stops poison, and The Conductor's lamp: type the word on the yellow mark before it lands, and the mark becomes a wall. */
export interface Shield {
  readonly word: Word;
  /** The wall stands. Until then there is only the word. */
  up: boolean;
  /** Where on the walkway it stands. */
  areas: readonly Area[];
  /** Seconds until it is gone, once nothing is left for it to stop. */
  left: number;
}

/** Areas that touch each other become one, so no mark sends you from one into the next. From left to right. */
export function joined(areas: readonly Area[]): { low: number; high: number }[] {
  const all: { low: number; high: number }[] = [];
  for (const { low, high } of [...areas].sort((a, b) => a.low - b.low)) {
    const last = all.at(-1);
    if (last && low < last.high + 0.1) last.high = Math.max(last.high, high);
    else all.push({ low, high });
  }
  return all;
}
