/** The loading screen: a dark tunnel, and a light that comes closer the more is loaded. */

/** Metres between two ribs of the tunnel, how many there are, and how far away the train starts and stops. */
const RIB = 2.6;
const RIBS = 26;
const FAR = 78;
const NEAR = 5.5;

/** How far away the light is when this share is loaded. It seems to come at an even speed that way. */
export const lightAt = (done: number): number => FAR * (NEAR / FAR) ** Math.min(1, Math.max(0, done));

/** How brightly the light shines on a rib that far away, 0 to 1. */
export function shineOn(rib: number, light: number): number {
  const gap = light - rib;
  // What lies behind the train stays dark.
  return gap < 0 ? 0 : 1 / (1 + (gap / 4.5) ** 1.6) * Math.min(1, 16 / light + 0.35);
}

export class Tunnel {
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d')!;
  private wanted = 0;
  private shown = 0;
  private last = performance.now();
  private running = true;

  constructor() {
    this.canvas.id = 'tunnel';
    this.canvas.setAttribute('aria-hidden', 'true');
    document.getElementById('screen')!.before(this.canvas);
    const frame = (now: number) => {
      if (!this.running) return;
      requestAnimationFrame(frame);
      // Glides along between two reports, and never stands quite still.
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.shown += (this.wanted - this.shown) * (1 - Math.exp(-dt * 2.2));
      this.draw(now / 1000);
    };
    requestAnimationFrame(frame);
  }

  /** `done` is 0 to 1. It never goes back. */
  progress(done: number): void {
    this.wanted = Math.max(this.wanted, done);
  }

  /** The train has arrived: the station fades in. */
  arrive(): void {
    this.canvas.classList.add('gone');
    setTimeout(() => {
      this.running = false;
      this.canvas.remove();
    }, 1300);
  }

  private draw(time: number): void {
    const { canvas, ctx } = this;
    // Half the size is enough for something this dark, and leaves more time for loading.
    const width = (canvas.width = Math.ceil(innerWidth / 2));
    const height = (canvas.height = Math.ceil(innerHeight / 2));
    const sway = Math.sin(time * 0.6) * 0.004;
    const [cx, cy] = [width * (0.5 + sway), height * 0.47];
    const unit = Math.max(width, height * 1.5) * 0.36;
    const light = lightAt(this.shown);
    // A tired lamp, but it never flashes.
    const power = 0.95 + 0.05 * Math.sin(time * 7) * Math.sin(time * 2.3);
    ctx.fillStyle = '#020303';
    ctx.fillRect(0, 0, width, height);

    const arch = (z: number) => {
      const s = unit / z;
      ctx.moveTo(cx - 2.3 * s, cy + 1.5 * s);
      ctx.lineTo(cx - 2.3 * s, cy - 0.6 * s);
      ctx.ellipse(cx, cy - 0.6 * s, 2.3 * s, 1.75 * s, 0, Math.PI, Math.PI * 2);
      ctx.lineTo(cx + 2.3 * s, cy + 1.5 * s);
      ctx.closePath();
    };
    for (let i = RIBS; i >= 0; i--) {
      const from = 0.9 + i * RIB;
      const shine = shineOn(from + RIB / 2, light) * power;
      const cold = 0.05 * Math.exp(-from / 9);
      for (const [a, b, by] of [[from, from + RIB * 0.84, 1], [from + RIB * 0.84, from + RIB, 0.45]] as const) {
        ctx.beginPath();
        arch(a);
        arch(b);
        ctx.fillStyle = `rgb(${255 * (shine * 0.5 * by + cold * 0.55)} ${255 * (shine * 0.36 * by + cold * 0.8)} ${255 * (shine * 0.2 * by + cold)})`;
        ctx.fill('evenodd');
      }
      // Sleepers across the floor.
      const s = unit / (from + RIB * 0.4);
      ctx.fillStyle = `rgb(${120 * shine} ${88 * shine} ${50 * shine})`;
      ctx.fillRect(cx - 1.25 * s, cy + 1.5 * s, 2.5 * s, Math.max(0.5, 0.16 * s));
    }
    // Cables along the walls.
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      for (const [out, up] of [[2.24, -0.35], [2.24, -0.2], [2.24, 0.75]] as const) {
        for (let i = RIBS; i >= 0; i--) {
          // They sag between two ribs.
          const [a, m, b] = [0.9 + i * RIB, 0.9 + (i + 0.5) * RIB, 0.9 + (i + 1) * RIB].map((z) => unit / z) as [number, number, number];
          const shine = shineOn(0.9 + (i + 0.5) * RIB, light) * power;
          ctx.strokeStyle = `rgb(${8 + 70 * shine} ${8 + 48 * shine} ${9 + 26 * shine})`;
          ctx.lineWidth = Math.max(0.4, 0.05 * m);
          ctx.beginPath();
          ctx.moveTo(cx + side * out * a, cy + up * a);
          ctx.quadraticCurveTo(cx + side * out * m, cy + (up + 0.14) * m, cx + side * out * b, cy + up * b);
          ctx.stroke();
        }
      }
    }
    // Two rails that catch the light.
    for (const side of [-1, 1]) {
      const near = unit / 0.9;
      const shine = ctx.createLinearGradient(cx, cy + (1.5 * unit) / light, cx + side * 0.85 * near, cy + 1.5 * near);
      shine.addColorStop(0, `rgb(255 214 150 / ${0.95 * power})`);
      shine.addColorStop(0.25, `rgb(255 190 120 / ${0.5 * power * shineOn(2, light) ** 0.4})`);
      shine.addColorStop(1, 'rgb(90 100 110 / 0.10)');
      ctx.fillStyle = shine;
      ctx.beginPath();
      const far = unit / light;
      ctx.moveTo(cx + side * 0.83 * far, cy + 1.46 * far);
      ctx.lineTo(cx + side * 0.87 * far, cy + 1.46 * far);
      ctx.lineTo(cx + side * 0.92 * near, cy + 1.46 * near);
      ctx.lineTo(cx + side * 0.8 * near, cy + 1.46 * near);
      ctx.fill();
    }
    // What is close to you gets the least light, so the tunnel stays deep.
    const dark = ctx.createRadialGradient(cx, cy, height * 0.12, cx, cy, width * 0.62);
    dark.addColorStop(0, 'rgb(2 3 3 / 0)');
    dark.addColorStop(0.45, 'rgb(2 3 3 / 0.55)');
    dark.addColorStop(1, 'rgb(2 3 3 / 0.96)');
    ctx.fillStyle = dark;
    ctx.fillRect(0, 0, width, height);
    // The light itself: two lamps and the haze around them.
    const s = unit / light;
    ctx.globalCompositeOperation = 'lighter';
    const glow = (x: number, y: number, radius: number, strength: number) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
      g.addColorStop(0, `rgb(255 240 210 / ${strength})`);
      g.addColorStop(0.12, `rgb(255 214 150 / ${strength * 0.55})`);
      g.addColorStop(0.4, `rgb(230 150 70 / ${strength * 0.14})`);
      g.addColorStop(1, 'rgb(180 90 30 / 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    };
    for (const side of [-1, 1]) glow(cx + side * 0.75 * s, cy + 0.62 * s, height * 0.05 + 1.9 * s, power);
    glow(cx, cy + 0.4 * s, height * 0.16 + 4.6 * s, 0.42 * power);
    ctx.globalCompositeOperation = 'source-over';
  }
}
