import type { Difficulty } from '../config/tuning';
import type { Bests } from '../data/protocol';

const KEY = 'typeshoot.best';

/** Ignores anything missing or damaged, so an edited save never breaks the results screen. */
export function readBests(text: string | null): Bests {
  try {
    const saved: unknown = JSON.parse(text ?? 'null');
    if (typeof saved !== 'object' || saved === null) return {};
    return Object.fromEntries(Object.entries(saved).filter(([, points]) => Number.isFinite(points) && points > 0));
  } catch {
    return {};
  }
}

/** Keeps the highest score of each difficulty on this computer. Returns the best before this run, 0 if there was none. */
export function recordScore(difficulty: Difficulty, points: number): number {
  let before = 0;
  try {
    const bests = readBests(localStorage.getItem(KEY));
    before = bests[difficulty] ?? 0;
    if (points > before) localStorage.setItem(KEY, JSON.stringify({ ...bests, [difficulty]: points }));
  } catch {
    // Without storage every run is simply the first.
  }
  return before;
}

/** Scores from your other computers count here too. */
export function mergeBests(others: Bests): void {
  for (const [difficulty, points] of Object.entries(others)) recordScore(difficulty as Difficulty, points);
}

export function clearBests(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Then there was nothing to forget.
  }
}
