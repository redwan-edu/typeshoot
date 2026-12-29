import type { Quality } from '../config/quality';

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

/** The level that suited this chip last time. */
export function rememberedQuality(chip: string): Quality | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { chip?: unknown; quality?: unknown } | null;
    const known = saved?.quality === 'low' || saved?.quality === 'medium' || saved?.quality === 'high';
    return known && saved.chip === chip ? (saved.quality as Quality) : null;
  } catch {
    return null;
  }
}

export function rememberQuality(chip: string, quality: Quality): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ chip, quality }));
  } catch {
    // Then it is found out again next time.
  }
}
