export type Quality = 'low' | 'medium' | 'high';

export interface QualitySettings {
  /** Upper limit on how many real pixels are drawn per screen pixel. */
  pixelRatio: number;
  /** Most pixels in one picture, in millions. A larger screen gets a coarser picture instead of a slower one. */
  pixels: number;
  /** Ceiling lamps that cast moving shadows, on top of the torch. */
  lampShadows: number;
  shadowSize: number;
  /** Size of the puddle reflection compared to the screen. 0 turns real reflections off. */
  reflection: number;
  /** Share of dust, steam and drips shown. */
  particles: number;
  lightBeams: boolean;
  /** Glow and motion blur. Without it only the dark edges and the grain are left. */
  film: boolean;
  /** Uses the cheaper version of every material. */
  simple: boolean;
}

export const QUALITY: Record<Quality, QualitySettings> = {
  low: { pixelRatio: 1, pixels: 0.75, lampShadows: 0, shadowSize: 512, reflection: 0, particles: 0.35, lightBeams: false, film: false, simple: true },
  medium: { pixelRatio: 1.5, pixels: 3.7, lampShadows: 2, shadowSize: 1024, reflection: 0.5, particles: 1, lightBeams: false, film: true, simple: false },
  high: { pixelRatio: 2, pixels: 8.3, lampShadows: 4, shadowSize: 2048, reflection: 1, particles: 1, lightBeams: true, film: true, simple: false },
};

/** Real pixels drawn for each screen pixel, in a window of this size. */
export function pixelRatioFor(quality: Quality, width: number, height: number, screenRatio: number): number {
  const { pixelRatio, pixels } = QUALITY[quality];
  return Math.min(screenRatio, pixelRatio, Math.sqrt((pixels * 1e6) / Math.max(1, width * height)));
}

export const QUALITY_LEVELS = Object.keys(QUALITY) as Quality[];

/**
 * The level for a computer that draws one picture of the crowded station in `time` milliseconds. `exact` is the time of
 * the graphics card alone, otherwise the processor's work is part of it.
 */
export function suitableQuality(now: Quality, time: number, exact: boolean): Quality {
  if (now === 'low') return time < (exact ? 4 : 9) ? 'medium' : 'low';
  if (time > (exact ? 13 : 32)) return now === 'high' ? 'medium' : 'low';
  return now === 'medium' && exact && time < 2.2 ? 'high' : now;
}

/** Lowers the quality when the game runs slowly for several seconds in a row. */
export class QualityGuard {
  private slowFor = 0;

  constructor(
    private readonly minimumFps = 40,
    private readonly patience = 4,
  ) {}

  /** Call every frame. Returns the level to switch to, or null to stay. */
  check(current: Quality, frameSeconds: number): Quality | null {
    // Very long frames are pauses or tab switches, not slow drawing.
    if (frameSeconds > 0.25) return null;
    this.slowFor = frameSeconds > 1 / this.minimumFps ? this.slowFor + frameSeconds : Math.max(0, this.slowFor - frameSeconds * 2);
    if (this.slowFor < this.patience) return null;
    this.slowFor = 0;
    return QUALITY_LEVELS[QUALITY_LEVELS.indexOf(current) - 1] ?? null;
  }
}
