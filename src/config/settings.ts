import { QUALITY_LEVELS, type Quality } from './quality';
import { DIFFICULTIES, PLAYER, type Difficulty } from './tuning';

export interface Settings {
  /** How fast new words come. */
  difficulty: Difficulty;
  /** Field of view in degrees. */
  fov: number;
  /** 1 is normal, larger numbers enlarge every word. */
  textSize: number;
  easyFont: boolean;
  /** Less camera movement and shaking. */
  calmCamera: boolean;
  /** Lamps burn steadily, and shots and explosions are less bright. */
  lessFlashing: boolean;
  /** 'reduced' shows no blood and no torn bodies: the dead turn to ash. */
  gore: Gore;
  /** Plays in full screen. Alt+Tab can only change weapons there. */
  fullScreen: boolean;
  quality: Quality | 'auto';
  /** 0 is silent, 1 is loudest. */
  volume: number;
  music: number;
  /** Dripping water, distant trains, humming cables. */
  ambience: number;
}

export const GORE_LEVELS = ['full', 'reduced'] as const;
export type Gore = (typeof GORE_LEVELS)[number];
export const FOV_RANGE = { min: 60, max: 90 } as const;
export const TEXT_SIZES = [1, 1.25, 1.5] as const;

const KEY = 'typeshoot.settings';

/** Fills in anything missing or damaged, so old or edited saves never break the game. */
export function tidy(saved: unknown, prefersCalm = false): Settings {
  const s = (typeof saved === 'object' && saved !== null ? saved : {}) as Partial<Record<keyof Settings, unknown>>;
  const level = (saved: unknown, usual: number) => (typeof saved === 'number' && Number.isFinite(saved) ? Math.min(1, Math.max(0, saved)) : usual);
  const fov = typeof s.fov === 'number' && Number.isFinite(s.fov) ? s.fov : PLAYER.fov;
  return {
    difficulty: DIFFICULTIES.find((level) => level === s.difficulty) ?? 'normal',
    fov: Math.min(FOV_RANGE.max, Math.max(FOV_RANGE.min, Math.round(fov))),
    textSize: TEXT_SIZES.find((size) => size === s.textSize) ?? 1,
    easyFont: s.easyFont === true,
    calmCamera: typeof s.calmCamera === 'boolean' ? s.calmCamera : prefersCalm,
    lessFlashing: s.lessFlashing === true,
    gore: GORE_LEVELS.find((level) => level === s.gore) ?? 'full',
    fullScreen: s.fullScreen !== false,
    quality: QUALITY_LEVELS.find((level) => level === s.quality) ?? 'auto',
    volume: level(s.volume, 0.8),
    music: level(s.music, 0.5),
    ambience: level(s.ambience, 0.6),
  };
}

/** Goes up when an old choice should be made anew. 2: Automatic can now go up as well as down, so everybody starts with it. */
const REVISION = 2;

/** Drops what was chosen under other circumstances. */
export function bringUpToDate(saved: unknown): unknown {
  if (typeof saved !== 'object' || saved === null || (saved as { revision?: unknown }).revision === REVISION) return saved;
  return { ...saved, quality: 'auto' };
}

/** Whether anything was ever chosen in this browser. */
export function hasSettings(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

export function loadSettings(): Settings {
  let saved: unknown = null;
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    // Storage can be blocked or damaged. The defaults still work.
  }
  return tidy(bringUpToDate(saved), matchMedia('(prefers-reduced-motion: reduce)').matches);
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...settings, revision: REVISION }));
  } catch {
    // Without storage the settings simply last until the page closes.
  }
}

const WARNED = 'typeshoot.warned';
let warned = false;

/** Whether the warning about blood and flashing lights has been read in this browser. */
export function wasWarned(): boolean {
  try {
    return warned || localStorage.getItem(WARNED) !== null;
  } catch {
    return warned;
  }
}

export function rememberWarning(): void {
  warned = true;
  try {
    localStorage.setItem(WARNED, '1');
  } catch {
    // Then it appears again next time.
  }
}
