import { WEAPONS, type WeaponKind } from '../config/weapons';
import type { Magazines } from '../core/magazines';
import { smooth } from '../player/motion';
import { RELOADS, along } from '../player/reload';

/** The size of the drawing. `#ammo` in style.css has the same shape. */
const WIDTH = 17;
const HEIGHT = 12.5;
/** Pictures per second. A hologram may flicker, and drawing it costs less this way. */
const RATE = 1 / 30;
/** Below this share it turns yellow, then red. */
const LOW = 0.34;
const LAST = 0.17;
const FINE = '93 242 255';
const WARN = '255 176 74';
const BAD = '255 96 78';

/** Sideways, up and forwards. A magazine is about 1 high, with its middle at 0. */
type Point = readonly [x: number, y: number, z: number];

/** The outline of a round, from its base to its tip: how far along, and how thick there. Both as shares. */
type Outline = readonly (readonly [along: number, thick: number])[];

interface Shape {
  /** Closed lines, drawn on both sides and joined at their corners: forwards and up. */
  readonly sides: readonly { readonly half: number; readonly points: readonly (readonly [forwards: number, up: number])[] }[];
  /** How far it leans forwards on the way up. */
  readonly lean: number;
  readonly size: number;
  readonly round: { readonly outline: Outline; readonly long: number; readonly thick: number; readonly apart: number; readonly step: number; readonly top: number } | null;
}

const box = (back: number, front: number, low: number, high: number) => [[back, low], [front, low], [front, high], [back, high]] as const;

const SHAPES: Record<WeaponKind, Shape> = {
  // A big box with twenty long rounds in two rows.
  sniper: {
    sides: [
      { half: 0.15, points: [[-0.5, -0.46], [0.48, -0.46], [0.5, -0.4], [0.5, 0.36], [0.4, 0.44], [-0.46, 0.44], [-0.5, 0.38]] },
      { half: 0.18, points: box(-0.53, 0.53, -0.54, -0.46) },
    ],
    lean: 0, size: 6.7,
    round: { outline: [[0, 0.95], [0.04, 1], [0.58, 0.92], [0.67, 0.58], [0.77, 0.56], [0.9, 0.34], [1, 0]], long: 0.92, thick: 0.038, apart: 0.062, step: 0.0435, top: 0.455 },
  },
  // An energy cell: thirty discs of light behind glass.
  blaster: { sides: [], lean: 0, size: 6.6, round: null },
  // A slim one that leans like the grip, with twelve short rounds.
  pistol: {
    sides: [
      { half: 0.115, points: box(-0.2, 0.2, -0.44, 0.46) },
      { half: 0.14, points: box(-0.24, 0.25, -0.53, -0.44) },
    ],
    lean: 0.34, size: 7.1,
    round: { outline: [[0, 0.95], [0.06, 1], [0.62, 0.98], [0.8, 0.72], [0.94, 0.34], [1, 0]], long: 0.36, thick: 0.041, apart: 0.04, step: 0.073, top: 0.475 },
  },
};
const CIRCLE = Array.from({ length: 25 }, (_, i) => [Math.cos((i / 24) * Math.PI * 2), Math.sin((i / 24) * Math.PI * 2)] as const);

/** What the hologram shows at one moment. */
export interface Loaded {
  /** The number you read, and how many rounds you see in the magazine. */
  count: number;
  /** 0 in place, 1 all the way down and gone. */
  gone: number;
  /** From 0 to 1 while a reload is going on. */
  progress: number | null;
}

/** Reads it from the gun, in time with what your hands do: the magazine drops, a new one comes up, and it counts to full. */
export function loadedNow(guns: Pick<Magazines, 'kind' | 'left' | 'holds' | 'reloading'>): Loaded {
  const { kind, left, holds, reloading: time } = guns;
  if (time === null) return { count: left, gone: 0, progress: null };
  const { marks, fresh, charge } = RELOADS[kind];
  const at = (name: string) => marks.find(([, mark]) => mark === name)![0];
  const whole = WEAPONS[kind].reload;
  const full = charge ? along(charge, time) : smooth(at('in'), whole - 0.1, time);
  const gone = time < fresh ? smooth(at('out'), at('out') + 0.3, time) : 1 - smooth(fresh, at('in'), time);
  return { count: time < at('out') ? left : Math.round(holds * full), gone, progress: time / whole };
}

/** The magazine of the gun in your hands as a hologram, bottom right, with every round that is left. */
export class Hologram {
  private readonly canvas = document.createElement('canvas');
  private readonly draw = this.canvas.getContext('2d')!;
  /** Pixels in one letter. */
  private unit = 0;
  private time = 0;
  private since = RATE;
  private kind: WeaponKind | null = null;
  /** It builds up when you draw a gun, from 0 to 1. */
  private built = 0;
  private count = 0;
  /** The rounds move up after a shot. This is how far they still have to go, in rounds. */
  private rising = 0;
  private label = '';
  private middle: readonly [number, number] = [0, 0];
  private size = 1;
  private lean = 0;
  private cos = 1;
  private sin = 0;

  constructor(private readonly root: HTMLElement) {
    root.append(this.canvas);
    new ResizeObserver(() => this.fit()).observe(root);
  }

  private fit(): void {
    const { width } = this.root.getBoundingClientRect();
    if (!width) return;
    const sharp = Math.min(2, devicePixelRatio);
    this.canvas.width = Math.round(width * sharp);
    this.canvas.height = Math.round((width * sharp * HEIGHT) / WIDTH);
    this.unit = this.canvas.width / WIDTH;
    this.since = RATE;
  }

  update(guns: Magazines, dt: number): void {
    this.time += dt;
    this.since += dt;
    if (!this.unit || this.since < RATE) return;
    const passed = Math.min(0.1, this.since);
    this.since = 0;
    if (guns.kind !== this.kind) {
      this.kind = guns.kind;
      [this.built, this.rising, this.count] = [0, 0, guns.left];
    }
    this.built = Math.min(1, this.built + passed / 0.35);
    const now = loadedNow(guns);
    if (now.progress === null && now.count < this.count) this.rising = Math.min(2, this.rising + this.count - now.count);
    this.count = now.count;
    this.rising *= Math.exp(-passed * 16);
    this.paint(guns, now);
    const label = `${WEAPONS[guns.kind].name}, ${now.progress === null ? `${guns.left} of ${guns.holds} rounds left` : 'reloading'}`;
    if (label !== this.label) this.root.setAttribute('aria-label', (this.label = label));
  }

  private paint(guns: Magazines, { count, gone, progress }: Loaded): void {
    const { draw, unit, time } = this;
    const share = count / guns.holds;
    const colour = progress !== null ? (gone < 1 && share > 0 ? FINE : WARN) : share <= LAST ? BAD : share <= LOW ? WARN : FINE;
    const ink = (alpha: number) => `rgb(${colour} / ${alpha})`;
    draw.setTransform(unit, 0, 0, unit, 0, 0);
    draw.globalCompositeOperation = 'source-over';
    draw.clearRect(0, 0, WIDTH, HEIGHT);
    draw.lineJoin = draw.lineCap = 'round';
    // Old equipment: the light is never quite steady.
    draw.globalAlpha = (0.9 + 0.07 * Math.sin(time * 41) * Math.sin(time * 7.3)) * smooth(0, 0.6, this.built);

    this.projector(ink);
    this.look(guns.kind, gone);
    draw.save();
    draw.globalAlpha *= 1 - smooth(0.25, 0.95, gone);
    if (guns.kind === 'blaster') this.cell(ink, count, guns.holds);
    else this.magazine(ink, SHAPES[guns.kind], count);
    draw.restore();
    this.words(ink, guns, count, share, progress);

    // Fine lines run through all of it, and a wider one wanders down.
    draw.globalAlpha = 1;
    draw.globalCompositeOperation = 'destination-out';
    draw.fillStyle = 'rgb(0 0 0 / 0.34)';
    for (let y = (time * 0.35) % 0.24; y < HEIGHT; y += 0.24) draw.fillRect(0, y, WIDTH, 0.08);
    draw.fillStyle = 'rgb(0 0 0 / 0.28)';
    draw.fillRect(0, ((time * 0.22) % 1.3) * HEIGHT, WIDTH, 0.55);
  }

  /** A small lamp on the floor of the picture throws the light upwards. */
  private projector(ink: (alpha: number) => string): void {
    const { draw, time } = this;
    const [x, y] = [4.7, 11.55];
    const beam = draw.createLinearGradient(0, y, 0, 2);
    beam.addColorStop(0, ink(0.2));
    beam.addColorStop(1, ink(0));
    draw.fillStyle = beam;
    draw.beginPath();
    draw.moveTo(x - 1.1, y);
    draw.lineTo(x - 4.4, 1.6);
    draw.lineTo(x + 4.4, 1.6);
    draw.lineTo(x + 1.1, y);
    draw.fill();
    draw.strokeStyle = ink(0.75);
    draw.lineWidth = 0.09;
    draw.beginPath();
    draw.ellipse(x, y, 1.25, 0.26, 0, 0, Math.PI * 2);
    draw.stroke();
    draw.fillStyle = ink(0.5);
    draw.fill();
    // Broken rings turn around it.
    for (const [wide, dash, speed, alpha] of [[2.3, [1.1, 0.5], 0.9, 0.5], [3.2, [0.25, 0.4], -0.6, 0.32]] as const) {
      draw.setLineDash(dash as unknown as number[]);
      draw.lineDashOffset = time * speed;
      draw.strokeStyle = ink(alpha);
      draw.beginPath();
      draw.ellipse(x, y, wide, wide * 0.21, 0, 0, Math.PI * 2);
      draw.stroke();
    }
    draw.setLineDash([]);
  }

  /** Sets up the view for one gun: it sways slowly, and moves down while the magazine is out. */
  private look(kind: WeaponKind, gone: number): void {
    const { size, lean } = SHAPES[kind];
    const angle = -0.34 + 0.3 * Math.sin(this.time * 0.8);
    [this.cos, this.sin] = [Math.cos(angle), Math.sin(angle)];
    this.size = size * (0.86 + 0.14 * smooth(0, 1, this.built));
    this.lean = lean;
    this.middle = [4.7, 5.75 + 0.12 * Math.sin(this.time * 1.3) + gone * 3.4];
  }

  /** Where a point ends up in the picture. You look at it from its side and a little from above; it points to the left. */
  private at([x, y, z]: Point): [number, number] {
    const forwards = z + y * this.lean;
    const far = forwards * this.sin + x * this.cos;
    const near = 1 / (1 + 0.22 * far);
    return [this.middle[0] + (x * this.sin - forwards * this.cos) * this.size * near, this.middle[1] - (y - 0.2 * far) * this.size * near];
  }

  private line(points: readonly Point[], closed = true): void {
    points.forEach((point, i) => (i ? this.draw.lineTo(...this.at(point)) : this.draw.moveTo(...this.at(point))));
    if (closed) this.draw.closePath();
  }

  /** Bright lines with a soft edge. */
  private glow(ink: (alpha: number) => string, alpha = 1, thick = 0.09): void {
    const { draw } = this;
    draw.strokeStyle = ink(0.16 * alpha);
    draw.lineWidth = thick * 4;
    draw.stroke();
    draw.strokeStyle = ink(0.9 * alpha);
    draw.lineWidth = thick;
    draw.stroke();
  }

  private magazine(ink: (alpha: number) => string, { sides, round }: Shape, count: number): void {
    const { draw } = this;
    // The case: what is behind first, then the rounds, then the front.
    const wall = (side: number) => {
      draw.beginPath();
      for (const { half, points } of sides) this.line(points.map(([z, y]) => [side * half, y, z]));
    };
    wall(1);
    this.glow(ink, 0.35, 0.06);
    const { outline, long, thick, apart, step, top } = round!;
    const height = (i: number) => top - thick - (i + this.rising) * step;
    // Two rows. The one behind is dimmer.
    for (const row of [1, 0]) {
      draw.beginPath();
      for (let i = row; i < count; i += 2) {
        const y = height(i);
        const x = row ? apart : -apart;
        const shape = [...outline.map(([a, t]) => [a, t] as const), ...[...outline].reverse().map(([a, t]) => [a, -t] as const)];
        this.line(shape.map(([a, t]) => [x, y + t * thick, (a - 0.5) * long]));
      }
      draw.fillStyle = ink(row ? 0.2 : 0.42);
      draw.fill();
      // Only those in front get an outline. Lines behind lines would be a mess.
      if (row) continue;
      draw.strokeStyle = ink(0.95);
      draw.lineWidth = 0.055;
      draw.stroke();
    }
    // A spring pushes them up from below.
    const [low, high] = [-0.44, Math.max(-0.42, Math.min(top - 0.02, height(count) + thick))];
    draw.beginPath();
    this.line([[-0.06, high, -0.42 * long], [-0.06, high, 0.42 * long]], false);
    this.line(Array.from({ length: 13 }, (_, i): Point => [i % 2 ? 0.05 : -0.05, high + ((low - high) * i) / 12, (i % 2 ? 0.34 : -0.34) * long]), false);
    draw.strokeStyle = ink(0.42);
    draw.lineWidth = 0.06;
    draw.stroke();
    draw.beginPath();
    for (const { half, points } of sides) for (const [z, y] of points) this.line([[-half, y, z], [half, y, z]], false);
    this.glow(ink, 0.45, 0.05);
    wall(-1);
    draw.fillStyle = ink(0.06);
    draw.fill();
    this.glow(ink);
  }

  /** The energy cell stands upright. Every shot puts out one disc of light. */
  private cell(ink: (alpha: number) => string, count: number, holds: number): void {
    const { draw } = this;
    const ring = (wide: number, y: number): void => this.line(CIRCLE.map(([x, z]): Point => [x * wide, y, z * wide]), false);
    const [low, high] = [-0.36, 0.38];
    const height = (i: number) => low + ((high - low) * (i + 0.5)) / holds;
    draw.beginPath();
    for (let i = count; i < holds; i++) ring(0.15, height(i));
    draw.strokeStyle = ink(0.13);
    draw.lineWidth = 0.045;
    draw.stroke();
    for (let i = 0; i < count; i++) {
      draw.beginPath();
      ring(0.2, height(i));
      // Light runs up through them.
      const wave = 0.5 + 0.5 * Math.sin(i * 0.5 - this.time * 5);
      draw.fillStyle = ink(0.1 + 0.12 * wave);
      draw.fill();
      draw.strokeStyle = ink(0.45 + 0.5 * wave);
      draw.lineWidth = 0.055;
      draw.stroke();
    }
    draw.beginPath();
    for (const [wide, y] of [[0.27, 0.41], [0.27, 0.47], [0.2, 0.52], [0.09, 0.52], [0.27, -0.39], [0.27, -0.45], [0.2, -0.52]] as const) ring(wide, y);
    for (let i = 0; i < 6; i++) {
      const [x, z] = CIRCLE[i * 4]!;
      this.line([[x * 0.27, -0.39, z * 0.27], [x * 0.27, 0.41, z * 0.27]], false);
    }
    this.glow(ink, 0.9, 0.07);
  }

  /** The name of the gun, the number, and a bar. */
  private words(ink: (alpha: number) => string, { kind, holds }: Magazines, count: number, share: number, progress: number | null): void {
    const { draw, time } = this;
    const left = 9.5;
    draw.textAlign = 'left';
    draw.textBaseline = 'alphabetic';
    draw.fillStyle = ink(0.85);
    draw.font = "600 0.92px 'Chakra Petch', Bahnschrift, sans-serif";
    draw.fillText(WEAPONS[kind].name, left, 3.25);
    draw.font = "800 4.6px 'Big Shoulders Stencil', Impact, sans-serif";
    const number = `${count}`;
    const wide = draw.measureText(number).width;
    draw.fillStyle = ink(0.18);
    draw.fillText(number, left + 0.1, 7.75);
    draw.fillStyle = ink(1);
    draw.fillText(number, left, 7.65);
    draw.font = "800 1.6px 'Big Shoulders Stencil', Impact, sans-serif";
    draw.fillStyle = ink(0.6);
    draw.fillText(`/${holds}`, left + wide + 0.25, 7.65);
    // How full it is, or how far the reload has got.
    const full = progress ?? share;
    draw.fillStyle = ink(0.2);
    draw.fillRect(left, 8.5, 6.6, 0.34);
    draw.fillStyle = ink(0.95);
    draw.fillRect(left, 8.5, 6.6 * full, 0.34);
    const says = progress !== null ? 'Reloading' : share <= LOW ? 'Low' : kind === 'blaster' ? 'Charge' : 'Rounds';
    draw.font = "600 0.86px 'Chakra Petch', Bahnschrift, sans-serif";
    // It breathes, slowly enough not to flash.
    draw.fillStyle = ink(progress !== null || share <= LOW ? 0.75 + 0.25 * Math.sin(time * 7) : 0.6);
    draw.fillText(says, left, 9.95);
  }
}
