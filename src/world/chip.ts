import { QUALITY_LEVELS, type Quality } from '../config/quality';

const KEY = 'typeshoot.graphics';

/** The name of the graphics chip, as far as the browser tells it. */
export function graphicsChip(): string {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return '';
  const names = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

/** Chips that share the memory and the heat of the processor, and those that are only imitated by it. */
const WEAK = /intel(?!.*\barc\b)|\b(u?hd|iris)\b.*graphics|radeon(\(tm\))? (vega \d+ )?(graphics|r\d)|mali|adreno|powervr|swiftshader|llvmpipe|softpipe|basic render/i;

/** The level to begin with, before anything is known about how fast this computer is. */
export const guessQuality = (chip: string): Quality => (WEAK.test(chip) ? 'low' : 'medium');

/** Days after which a level that was too slow gets another chance. Perhaps something else kept the computer busy. */
const FORGETS = 3;

interface Known {
  /** The level that suited this chip last time. */
  readonly quality: Quality | null;
  /** The level that was too slow for it, lately. */
  readonly tooMuch: Quality | null;
}

const level = (saved: unknown): Quality | null => QUALITY_LEVELS.find((quality) => quality === saved) ?? null;

export function rememberedQuality(chip: string, now = Date.now()): Known {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null;
    if (saved?.chip !== chip) return { quality: null, tooMuch: null };
    const lately = typeof saved.since === 'number' && now - saved.since < FORGETS * 86_400_000;
    return { quality: level(saved.quality), tooMuch: lately ? level(saved.tooMuch) : null };
  } catch {
    return { quality: null, tooMuch: null };
  }
}

/** `tooMuch` is the level that has just turned out to be too slow. */
export function rememberQuality(chip: string, quality: Quality, tooMuch: Quality | null = null, now = Date.now()): void {
  const before = rememberedQuality(chip, now);
  const failed = tooMuch ? { tooMuch, since: now } : before.tooMuch ? { tooMuch: before.tooMuch, since: now } : {};
  try {
    localStorage.setItem(KEY, JSON.stringify({ chip, quality, ...failed }));
  } catch {
    // Then it is found out again next time.
  }
}
