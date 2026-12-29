/**
 * The loading screen: you ride through a dark tunnel towards a light. The ride goes on at its own pace, however long
 * loading takes and however unevenly it goes. When everything is there, you arrive.
 */

/** Metres between two ribs of the tunnel, and how many there are. */
const RIB = 2.6;
const RIBS = 26;
/** Every so many ribs there is a small lamp on the wall, left and right in turns. */
const LAMPS = 5;
/** Where the cables hang: metres to the side, and below your eyes. */
const CABLES = [[2.24, -0.35], [2.24, -0.2], [2.24, 0.75]] as const;
const SAG = 0.32;
/** The nearest that anything is drawn, in metres. */
const CLOSE = 0.42;
/** Metres per second, and for those who don't like movement. */
const PACE = { usual: 4.6, still: 0.9 } as const;
/** How far away the light is, and where it stands when you have arrived. */
const FAR = 44;
const NEAR = 5.5;
/** Seconds that arriving takes. */
export const ARRIVES = 1.25;
/** Seconds it takes the line to catch up with what has been loaded. */
const CATCHES_UP = 0.55;

type Canvas = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const clamp = (value: number) => Math.min(1, Math.max(0, value));
const ease = (t: number) => t * t * (3 - 2 * t);

/** How far away the light is when you have arrived by this share. It seems to come at an even speed that way. */
export const lightAt = (arrived: number): number => FAR * (NEAR / FAR) ** clamp(arrived);

/** How brightly the light shines on a rib that far away, 0 to 1. */
export function shineOn(rib: number, light: number): number {
  const gap = light - rib;
  // What lies behind the light stays dark.
  return gap < 0 ? 0 : 1 / (1 + (gap / 4.5) ** 1.6) * Math.min(1, 16 / light + 0.35);
}

export class Ride {
  /** Metres since the start. */
  travelled = 0;
  /** How much of the line at the bottom is filled. */
  filled = 0;
  private wanted = 0;
  private speed: number;
  private time = 0;
  private arrival: number | null = null;

  constructor(private readonly still = false) {
    this.speed = still ? PACE.still : PACE.usual;
  }

  /** `done` is 0 to 1. It never goes back. It only moves the line. */
  progress(done: number): void {
    this.wanted = Math.max(this.wanted, clamp(done));
  }

  /** Everything is loaded. */
  arrive(): void {
    this.wanted = 1;
    this.arrival ??= 0;
  }

  /** From 0, still on the way, to 1. */
  get arrived(): number {
    return this.arrival === null ? 0 : clamp(this.arrival / ARRIVES);
  }

  update(dt: number): void {
    this.time += dt;
    if (this.arrival !== null) this.arrival += dt;
    this.travelled += this.speed * (1 - 0.75 * ease(this.arrived)) * dt;
    // It never quite stands still between two reports, and never gets ahead by much.
    const ahead = this.wanted + (1 - this.wanted) * 0.07 * (1 - Math.exp(-this.time * 0.4));
    this.filled = Math.max(this.filled, this.filled + (ahead - this.filled) * (1 - Math.exp(-dt / (this.arrival === null ? CATCHES_UP : 0.16))));
  }

  /** Draws the tunnel, `width` by `height` pixels. `px` is the size of one pixel of the page. */
  draw(ctx: Canvas, width: number, height: number, px: number): void {
    const { time, travelled } = this;
    const arrived = ease(this.arrived);
    // A little up and down, as on worn rails.
    const calm = this.still ? 0.2 : 1;
    const [cx, cy] = [width * (0.5 + 0.004 * calm * Math.sin(time * 0.6)), height * (0.47 + 0.0024 * calm * Math.sin(time * 1.7) * Math.sin(time * 0.43))];
    const unit = Math.max(width, height * 1.5) * 0.36;
    const light = lightAt(arrived);
    // A tired lamp, but it never flashes.
    const power = 0.95 + 0.05 * Math.sin(time * 5) * Math.sin(time * 1.7);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#020303';
    ctx.fillRect(0, 0, width, height);

    const passed = Math.floor(travelled / RIB);
    const offset = travelled - passed * RIB;
    const place = (i: number) => 0.9 + i * RIB - offset;
    const lampOn = (i: number) => (i + passed) % LAMPS === 0;
    /** What falls on the wall there: from the light at the end, and from the lamps on the walls. */
    const lit = (z: number): number => {
      const own = place(0) + ((LAMPS - (passed % LAMPS)) % LAMPS) * RIB;
      const step = LAMPS * RIB;
      const nearest = Math.abs(((((z - own) % step) + step * 1.5) % step) - step / 2);
      return shineOn(z, light) * power + 0.46 / (1 + (nearest / 1.7) ** 2);
    };
    const arch = (z: number) => {
      const s = unit / Math.max(CLOSE, z);
      ctx.moveTo(cx - 2.3 * s, cy + 1.5 * s);
      ctx.lineTo(cx - 2.3 * s, cy - 0.6 * s);
      ctx.ellipse(cx, cy - 0.6 * s, 2.3 * s, 1.75 * s, 0, Math.PI, Math.PI * 2);
      ctx.lineTo(cx + 2.3 * s, cy + 1.5 * s);
      ctx.closePath();
    };
    /** In how many steps something between two ribs is drawn: close by, light and size change a lot along the way. */
    const steps = (from: number) => (from < 3 ? 9 : from < 9 ? 5 : from < 20 ? 3 : 1);
    /** Some stretches are dirtier than others. */
    const dirt = (i: number) => 0.8 + 0.2 * Math.sin((i + passed) * 12.9898) * Math.sin((i + passed) * 4.1);
    for (let i = RIBS; i >= 0; i--) {
      const from = place(i);
      if (from + RIB <= CLOSE) continue;
      // Whatever comes into view far away comes out of the dark.
      const there = clamp((RIBS * RIB - from) / 14) * dirt(i);
      const ring = (a: number, b: number, by: number) => {
        if (b <= CLOSE) return;
        const middle = Math.max(CLOSE, (a + b) / 2);
        const shine = lit(middle);
        const cold = 0.07 * Math.exp(-middle / 12);
        ctx.beginPath();
        arch(a);
        // A little more than needed, or thin lines would show between two steps.
        arch(b + 0.02 * b);
        ctx.fillStyle = `rgb(${255 * there * (shine * 0.44 * by + cold * 0.5)} ${255 * there * (shine * 0.315 * by + cold * 0.78)} ${255 * there * (shine * 0.17 * by + cold)})`;
        ctx.fill('evenodd');
      };
      const count = steps(from);
      ring(from + RIB * 0.84, from + RIB, 0.45);
      for (let k = count - 1; k >= 0; k--) ring(from + (RIB * 0.84 * k) / count, from + (RIB * 0.84 * (k + 1)) / count, 1);
      // Sleepers across the floor.
      const s = unit / Math.max(CLOSE, from + RIB * 0.4);
      const shine = lit(from + RIB * 0.4) * there;
      ctx.fillStyle = `rgb(${58 * shine} ${40 * shine} ${22 * shine})`;
      ctx.fillRect(cx - 1.25 * s, cy + 1.5 * s, 2.5 * s, Math.max(0.5, 0.16 * s));
    }
    // Joints between the stones, all along the tunnel.
    ctx.strokeStyle = 'rgb(0 0 0 / 0.3)';
    ctx.lineWidth = Math.max(0.5, 0.8 * px);
    ctx.beginPath();
    const near = unit / CLOSE;
    const back = unit / Math.min(light, RIBS * RIB);
    for (const side of [-1, 1]) {
      for (const up of [1.1, 0.5, -0.1, -0.6]) {
        ctx.moveTo(cx + side * 2.3 * back, cy + up * back);
        ctx.lineTo(cx + side * 2.3 * near, cy + up * near);
      }
      for (const turn of [0.35, 0.75, 1.2]) {
        const [out, up] = [2.3 * Math.cos(turn), -0.6 - 1.75 * Math.sin(turn)];
        ctx.moveTo(cx + side * out * back, cy + up * back);
        ctx.lineTo(cx + side * out * near, cy + up * near);
      }
    }
    ctx.stroke();
    // Cables along the walls. They sag between two ribs.
    ctx.lineCap = 'round';
    for (let i = RIBS; i >= 0; i--) {
      const from = place(i);
      if (from + RIB <= CLOSE) continue;
      const count = steps(from) + 1;
      for (let k = 0; k < count; k++) {
        const [t0, t1] = [k / count, (k + 1) / count];
        const [z0, z1] = [from + RIB * t0, from + RIB * t1];
        if (z1 <= CLOSE) continue;
        const [a, b] = [unit / Math.max(CLOSE, z0), unit / z1];
        const shine = lit((z0 + z1) / 2) * 0.5;
        ctx.strokeStyle = `rgb(${5 + 70 * shine} ${5 + 48 * shine} ${6 + 26 * shine})`;
        ctx.lineWidth = Math.max(0.4, 0.045 * (a + b) * 0.5);
        ctx.beginPath();
        for (const side of [-1, 1]) {
          for (const [out, up] of CABLES) {
            ctx.moveTo(cx + side * out * a, cy + (up + SAG * t0 * (1 - t0)) * a);
            ctx.lineTo(cx + side * out * b, cy + (up + SAG * t1 * (1 - t1)) * b);
          }
        }
        ctx.stroke();
      }
    }
    // Two rails that catch the light.
    for (const side of [-1, 1]) {
      const far = unit / light;
      const shine = ctx.createLinearGradient(cx, cy + 1.5 * far, cx + side * 0.85 * near, cy + 1.5 * near);
      shine.addColorStop(0, `rgb(255 214 150 / ${0.95 * power})`);
      shine.addColorStop(0.16, `rgb(255 190 120 / ${0.5 * power * shineOn(2, light) ** 0.4})`);
      shine.addColorStop(1, 'rgb(90 100 110 / 0.10)');
      ctx.fillStyle = shine;
      ctx.beginPath();
      ctx.moveTo(cx + side * 0.83 * far, cy + 1.46 * far);
      ctx.lineTo(cx + side * 0.87 * far, cy + 1.46 * far);
      ctx.lineTo(cx + side * 0.92 * near, cy + 1.46 * near);
      ctx.lineTo(cx + side * 0.8 * near, cy + 1.46 * near);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'lighter';
    const glow = (x: number, y: number, radius: number, strength: number) => {
      if (strength <= 0.002) return;
      const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
      g.addColorStop(0, `rgb(255 240 210 / ${strength})`);
      g.addColorStop(0.12, `rgb(255 214 150 / ${strength * 0.55})`);
      g.addColorStop(0.4, `rgb(230 150 70 / ${strength * 0.14})`);
      g.addColorStop(1, 'rgb(180 90 30 / 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    };
    // The lamps on the walls. They grow, and slide past.
    for (let i = RIBS - 1; i >= 0; i--) {
      if (!lampOn(i)) continue;
      const z = place(i);
      if (z < 0.7) continue;
      const s = unit / z;
      const side = ((i + passed) / LAMPS) % 2 === 0 ? -1 : 1;
      const strength = 0.62 * clamp((z - 0.7) / 1.4) * clamp((RIBS * RIB - z) / 20);
      ctx.fillStyle = `rgb(255 196 120 / ${strength})`;
      ctx.beginPath();
      ctx.ellipse(cx + side * 2.12 * s, cy - 0.72 * s, 0.045 * s, 0.1 * s, 0, 0, Math.PI * 2);
      ctx.fill();
      glow(cx + side * 2.12 * s, cy - 0.72 * s, 0.95 * s, strength * 0.7);
    }
    ctx.globalCompositeOperation = 'source-over';
    // What is close to you gets the least light, so the tunnel stays deep.
    const dark = ctx.createRadialGradient(cx, cy, height * 0.12, cx, cy, width * 0.62);
    dark.addColorStop(0, 'rgb(2 3 3 / 0)');
    dark.addColorStop(0.45, 'rgb(2 3 3 / 0.2)');
    dark.addColorStop(1, 'rgb(2 3 3 / 0.74)');
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, width, height);
    // The light itself: two lamps and the haze around them.
    ctx.globalCompositeOperation = 'lighter';
    const s = unit / light;
    for (const side of [-1, 1]) glow(cx + side * 0.75 * s, cy + 0.62 * s, height * 0.05 + 1.9 * s, power);
    glow(cx, cy + 0.4 * s, height * 0.16 + 4.6 * s, 0.42 * power);
    ctx.globalCompositeOperation = 'source-over';

    // The line that shows how much is there, where the words of the page leave room for it.
    const long = Math.min(300 * px, width * 0.6);
    const [left, top, thick] = [(width - long) / 2, height * 0.91 - 3 * px, 3 * px];
    ctx.globalAlpha = 1 - clamp(this.arrived * 4);
    ctx.fillStyle = 'rgb(230 223 205 / 0.16)';
    ctx.fillRect(left, top, long, thick);
    ctx.fillStyle = '#ffd796';
    ctx.fillRect(left, top, long * this.filled, thick);
    // A spark runs along it, so even a long wait never looks like a standstill.
    const at = left + long * this.filled * ((time * 0.55) % 1);
    const spark = ctx.createLinearGradient(at - 34 * px, 0, at, 0);
    spark.addColorStop(0, 'rgb(255 255 255 / 0)');
    spark.addColorStop(1, 'rgb(255 255 255 / 0.8)');
    ctx.fillStyle = spark;
    ctx.fillRect(Math.max(left, at - 34 * px), top, Math.min(34 * px, at - left), thick);
    ctx.globalAlpha = 1;
  }
}

/** How the page and the thread that draws the ride talk to each other. */
export type RideNews =
  | { readonly type: 'start'; readonly canvas: OffscreenCanvas; readonly still: boolean; readonly size: RideSize }
  | { readonly type: 'size'; readonly size: RideSize }
  | { readonly type: 'progress'; readonly done: number }
  | { readonly type: 'arrive' };

export interface RideSize {
  /** Pixels of the canvas. */
  readonly width: number;
  readonly height: number;
  /** Pixels of the canvas for one pixel of the page. */
  readonly px: number;
}

/** Draws a ride again and again until it has arrived. */
export function keepRiding(ride: Ride, canvas: HTMLCanvasElement | OffscreenCanvas, size: () => RideSize, going: () => boolean = () => true): void {
  // Drawn without the graphics card, which is just as busy with loading as the page is.
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true }) as Canvas;
  let last: number | null = null;
  // Firefox and older versions of Safari have no frames of their own in a second thread.
  const next = (frame: (now: number) => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(frame) : setTimeout(() => frame(performance.now()), 1000 / 60));
  const frame = (now: number) => {
    // After a pause it goes on from where it was, and never jumps.
    ride.update(last === null ? 0 : Math.min(0.05, Math.max(0, (now - last) / 1000)));
    last = now;
    const { width, height, px } = size();
    if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
    ride.draw(ctx, width, height, px);
    if (going() && ride.arrived < 1) next(frame);
  };
  next(frame);
}
