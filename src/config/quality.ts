export type Quality = 'low' | 'medium' | 'high';

export interface QualitySettings {
  /** Upper limit on how many real pixels are drawn per screen pixel. */
  pixelRatio: number;
  /** Most pixels in one picture, in millions. A larger screen gets a coarser picture instead of a slower one. */
  pixels: number;
  /** Share of those pixels while The Hive lies on top of you. It fills the picture, which is out of focus and full of poison anyway. */
  smothered: number;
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
  low: { pixelRatio: 1, pixels: 0.75, smothered: 0.5, lampShadows: 0, shadowSize: 512, reflection: 0, particles: 0.35, lightBeams: false, film: false, simple: true },
  medium: { pixelRatio: 1.5, pixels: 3.7, smothered: 1, lampShadows: 2, shadowSize: 1024, reflection: 0.5, particles: 1, lightBeams: false, film: true, simple: false },
  high: { pixelRatio: 2, pixels: 8.3, smothered: 1, lampShadows: 4, shadowSize: 2048, reflection: 1, particles: 1, lightBeams: true, film: true, simple: false },
};

/** Real pixels drawn for each screen pixel, in a window of this size. `sharpness` is the share that is left of them along each side. */
export function pixelRatioFor(quality: Quality, width: number, height: number, screenRatio: number, sharpness = 1): number {
  const { pixelRatio, pixels } = QUALITY[quality];
  return Math.min(screenRatio, pixelRatio, Math.sqrt((pixels * 1e6) / Math.max(1, width * height))) * sharpness;
}

export const QUALITY_LEVELS = Object.keys(QUALITY) as Quality[];

/** How coarse the picture may become before the level goes down. A blurrier picture costs less than losing the shadows. */
const SHARPNESS = [1, 0.86, 0.74] as const;
/** Pictures per second that are too few, and that are plenty. */
const TOO_FEW = 48;
const PLENTY = 57;
/** Milliseconds that the graphics card may need for one picture in a crowd. */
const BUDGET = 11;
/** The same for a slightly sharper picture, compared to what it needs right now. */
const FITS = 15;
/**
 * How much more the next level costs in the middle of a crowd than this one costs now, in a quiet moment. Measured on a
 * GeForce RTX 4050 at 1878 x 912: Low 1.0 on the start page, Medium 3.0 there and 4.3 in a crowd, High 6.2 in a crowd.
 */
const NEXT_COSTS: Record<Quality, number> = { low: 4.5, medium: 2.2, high: Infinity };
/** Seconds that are looked at together. */
const WINDOW = 1;
/** Seconds of slow pictures before something is done, and of fast ones: in a menu, and while you play. */
const SLOW = 3;
const FAST = { calm: 2.5, playing: 9 } as const;
/** Seconds until something that was too slow may be tried again. Doubles every time. */
const REST = 60;

/** One picture. */
export interface Drawn {
  /** Since the picture before. */
  readonly seconds: number;
  /** Milliseconds the graphics card needed lately. Null if the browser doesn't tell. */
  readonly card: number | null;
  /** Nobody plays right now, so a change of level disturbs nobody. */
  readonly calm: boolean;
}

export interface Choice {
  readonly quality: Quality;
  readonly sharpness: number;
}

/**
 * Chooses the graphics for this computer while it runs. When pictures come too slowly the picture gets a little coarser
 * first, and only then a level goes. When there is power to spare it takes both back, one step at a time.
 */
export class QualityPilot {
  private time = 0;
  private pictures = 0;
  private readonly card = { sum: 0, count: 0 };
  private slowFor = 0;
  private fastFor = 0;
  private clock = 0;
  /** What a picture costs on a certain level when the graphics card is wide awake. */
  private awake: { readonly quality: Quality; readonly cost: number } | null = null;
  /** Until when a step up has to wait, and how often it has failed. */
  private readonly rests = new Map<string, { until: number; failed: number }>();

  /** `tooMuch` is a level that was too slow for this computer not long ago. */
  constructor(private readonly tooMuch: Quality | null = null) {}

  /**
   * Call for every picture. Returns what to change, or null to stay. 'wake' asks for `woken`: a graphics card with little
   * to do slows down to save power, so how fast it really is only shows when it has to work hard for a moment.
   */
  check(now: Choice, { seconds, card, calm }: Drawn): Choice | 'wake' | null {
    // Very long ones are pauses or tab switches, not slow drawing.
    if (seconds > 0.25) return null;
    this.time += seconds;
    this.clock += seconds;
    this.pictures++;
    if (card !== null) {
      this.card.sum += card;
      this.card.count++;
    }
    if (this.time < WINDOW) return null;
    const mean = this.time / this.pictures;
    const cost = this.card.count > 0 ? this.card.sum / this.card.count : null;
    const slow = mean > 1 / TOO_FEW;
    this.slowFor = slow ? this.slowFor + this.time : Math.max(0, this.slowFor - this.time * 2);
    this.fastFor = mean < 1 / PLENTY ? this.fastFor + this.time : 0;
    this.time = this.pictures = this.card.sum = this.card.count = 0;
    if (this.slowFor >= SLOW) return this.changed(this.down(now, mean, cost));
    if (this.fastFor >= (calm ? FAST.calm : FAST.playing)) return this.changed(this.up(now, cost, calm));
    return null;
  }

  /** The graphics card was kept busy, and then needed this many milliseconds for a picture on this level. */
  woken(quality: Quality, cost: number): void {
    this.awake = { quality, cost };
    this.fastFor = FAST.calm;
  }

  private changed<T>(choice: T): T {
    this.slowFor = this.fastFor = 0;
    return choice;
  }

  private down({ quality, sharpness }: Choice, mean: number, cost: number | null): Choice | null {
    // Fewer pixels only help if it is the graphics card that can't keep up.
    const coarser = cost === null || cost > mean * 600 ? SHARPNESS.find((s) => s < sharpness) : undefined;
    this.tire(`${quality} ${sharpness}`);
    if (coarser) return { quality, sharpness: coarser };
    const lower = QUALITY_LEVELS[QUALITY_LEVELS.indexOf(quality) - 1];
    if (!lower) return null;
    this.tire(`${quality} 1`);
    return { quality: lower, sharpness: 1 };
  }

  private up({ quality, sharpness }: Choice, cost: number | null, calm: boolean): Choice | 'wake' | null {
    const finer = [...SHARPNESS].reverse().find((s) => s > sharpness);
    if (finer) {
      const fits = cost === null || cost * (finer / sharpness) ** 2 < FITS;
      return fits && this.rested(`${quality} ${finer}`) ? { quality, sharpness: finer } : null;
    }
    const higher = QUALITY_LEVELS[QUALITY_LEVELS.indexOf(quality) + 1];
    // Without knowing what it costs, there is no telling whether the next level fits.
    if (!calm || !higher || cost === null || !this.rested(`${higher} 1`)) return null;
    if (this.tooMuch && QUALITY_LEVELS.indexOf(higher) >= QUALITY_LEVELS.indexOf(this.tooMuch)) return null;
    const { awake } = this;
    if (awake?.quality !== quality) return 'wake';
    return awake.cost * NEXT_COSTS[quality] < BUDGET ? { quality: higher, sharpness: 1 } : null;
  }

  private tire(step: string): void {
    const failed = (this.rests.get(step)?.failed ?? 0) + 1;
    this.rests.set(step, { until: this.clock + REST * 2 ** (failed - 1), failed });
  }

  private rested(step: string): boolean {
    return this.clock >= (this.rests.get(step)?.until ?? 0);
  }
}
