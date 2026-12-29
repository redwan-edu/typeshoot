import { SPAWN, ZOMBIES } from '../config/tuning';
import type { Simulation, Zombie } from '../core/simulation';

/** You stand below the middle, because everything comes from the front. In radii of the radar. */
const YOU = 0.66;
const EDGE = 0.92;
/** Someone this far to your side, in metres, is as far to the side as the radar can show. */
const SIDE = 6;
const SPREAD = (50 * Math.PI) / 180;
/** Seconds for one sweep, and how much of the picture glows behind it. */
const SWEEP = 2.6;
const TRAIL = 0.55;
/** Closer than this they turn red, in metres. */
const NEAR = 9;
const RATE = 1 / 30;

export interface Spot {
  x: number;
  y: number;
}

/**
 * Where something appears, in radii of the radar from its middle, y downwards. The platform is long and narrow, so a
 * true map would be a thin line: which side someone is on counts for much more here than it does in the station.
 */
export function blipAt(aside: number, distance: number): Spot {
  const angle = Math.max(-1, Math.min(1, aside / SIDE)) * SPREAD;
  const [x, y] = [Math.sin(angle), -Math.cos(angle)];
  // As far as the rim in that direction.
  const reach = -YOU * y + Math.sqrt((YOU * y) ** 2 - YOU ** 2 + EDGE ** 2);
  const way = reach * Math.max(0, Math.min(1, distance / SPAWN.distance));
  return { x: x * way, y: YOU + y * way };
}

const AMBER = [240, 162, 60] as const;
const RED = [255, 62, 40] as const;
const ink = (colour: readonly number[], alpha: number) => `rgb(${colour.map(Math.round).join(' ')} / ${alpha})`;

/** Shows who is coming, from which side, and how close they are. */
export class Radar {
  private readonly canvas: HTMLCanvasElement;
  private readonly pen: CanvasRenderingContext2D;
  private readonly count: HTMLElement;
  private readonly nearest: HTMLElement;
  private time = 0;
  private due = 0;

  constructor(root: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.pen = this.canvas.getContext('2d')!;
    const line = document.createElement('p');
    this.count = document.createElement('b');
    this.nearest = document.createElement('span');
    line.append(this.count, this.nearest);
    root.append(this.canvas, line);
    new ResizeObserver(() => {
      const size = Math.round(this.canvas.clientWidth * devicePixelRatio);
      if (size > 0) this.canvas.width = this.canvas.height = size;
    }).observe(this.canvas);
  }

  update(sim: Simulation, dt: number): void {
    this.time += dt;
    this.due -= dt;
    if (this.due > 0) return;
    this.due = RATE;
    const { zombies, blackout } = sim;
    const dead = blackout > 0;
    const closest = zombies.reduce((least, z) => Math.min(least, z.distance), Infinity);
    write(this.count, dead ? 'No signal' : zombies.length === 0 ? 'Clear' : `${zombies.length} incoming`);
    write(this.nearest, dead || zombies.length === 0 ? '' : `${Math.max(0, Math.round(closest))} m`);
    this.nearest.classList.toggle('near', closest < NEAR);
    this.draw(sim, dead);
  }

  private draw(sim: Simulation, dead: boolean): void {
    const { pen, canvas } = this;
    const radius = canvas.width / 2;
    if (radius === 0) return;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    pen.setTransform(radius, 0, 0, radius, radius, radius);
    pen.lineWidth = 1.4 / radius;
    this.grid();
    // The power is gone, and the radar with it.
    if (dead) return;
    const swept = ((this.time % SWEEP) / SWEEP) * 2 * (SPREAD + TRAIL) - SPREAD - TRAIL;
    this.sweep(swept);
    for (const z of sim.zombies) this.blip(z, sim, swept);
  }

  private grid(): void {
    const { pen } = this;
    pen.strokeStyle = 'rgb(230 223 205 / 0.2)';
    pen.beginPath();
    for (const share of [1 / 3, 2 / 3, 1]) {
      for (let i = -12; i <= 12; i++) {
        const { x, y } = blipAt((i / 12) * SIDE, share * SPAWN.distance);
        if (i === -12) pen.moveTo(x, y);
        else pen.lineTo(x, y);
      }
    }
    for (const aside of [-SIDE, -SIDE / 2, 0, SIDE / 2, SIDE]) {
      const { x, y } = blipAt(aside, SPAWN.distance);
      pen.moveTo(0, YOU);
      pen.lineTo(x, y);
    }
    pen.stroke();
    // You.
    pen.fillStyle = '#efe8d6';
    pen.beginPath();
    pen.moveTo(0, YOU - 0.1);
    pen.lineTo(0.075, YOU + 0.075);
    pen.lineTo(0, YOU + 0.035);
    pen.lineTo(-0.075, YOU + 0.075);
    pen.fill();
  }

  private sweep(at: number): void {
    const { pen } = this;
    const shine = pen.createConicGradient(at - Math.PI / 2 - TRAIL, 0, YOU);
    shine.addColorStop(0, ink(AMBER, 0));
    shine.addColorStop(TRAIL / (2 * Math.PI), ink(AMBER, 0.34));
    shine.addColorStop(TRAIL / (2 * Math.PI) + 0.001, ink(AMBER, 0));
    pen.save();
    pen.beginPath();
    pen.moveTo(0, YOU);
    for (let i = -12; i <= 12; i++) {
      const { x, y } = blipAt((i / 12) * SIDE, SPAWN.distance);
      pen.lineTo(x, y);
    }
    pen.clip();
    pen.fillStyle = shine;
    pen.fillRect(-1, -1, 2, 2);
    pen.restore();
  }

  private blip(z: Zombie, sim: Simulation, swept: number): void {
    const { pen } = this;
    const aside = z.x - sim.player.x;
    const { x, y } = blipAt(aside, z.distance);
    const near = Math.max(0, Math.min(1, (NEAR * 2 - z.distance) / NEAR));
    const colour = AMBER.map((part, i) => part + (RED[i]! - part) * near);
    // Lights up as the sweep passes, but can always be seen.
    const behind = swept - Math.max(-1, Math.min(1, aside / SIDE)) * SPREAD;
    const lit = behind > 0 && behind < TRAIL * 2 ? 1 - behind / (TRAIL * 2) : 0;
    const { master } = ZOMBIES[z.kind];
    const size = (master ? 0.1 : 0.058) * (1 + 0.25 * lit);

    pen.fillStyle = ink(colour, 0.24 + 0.2 * lit);
    pen.beginPath();
    pen.arc(x, y, size * 2.1, 0, Math.PI * 2);
    pen.fill();
    pen.fillStyle = ink(colour, 0.78 + 0.22 * lit);
    pen.beginPath();
    if (master) for (const [dx, dy] of [[0, -1.3], [1.3, 0], [0, 1.3], [-1.3, 0]] as const) pen.lineTo(x + dx * size, y + dy * size);
    else pen.arc(x, y, size, 0, Math.PI * 2);
    pen.fill();

    if (z.doing.name === 'attacking' || z.doing.name === 'striking') {
      const ring = (this.time * 1.6) % 1;
      pen.strokeStyle = ink(RED, 1 - ring);
      pen.beginPath();
      pen.arc(x, y, size * (1.4 + 2.4 * ring), 0, Math.PI * 2);
      pen.stroke();
    }
    // The one you are shooting at.
    if (sim.locked && z.words.includes(sim.locked)) {
      pen.strokeStyle = '#5df2ff';
      pen.beginPath();
      for (let corner = 0; corner < 4; corner++) {
        const angle = (corner * Math.PI) / 2 + Math.PI / 4;
        pen.moveTo(x + Math.cos(angle - 0.42) * size * 2.5, y + Math.sin(angle - 0.42) * size * 2.5);
        pen.arc(x, y, size * 2.5, angle - 0.42, angle + 0.42);
      }
      pen.stroke();
    }
  }
}

/** Touches the page only when something changes, because this runs with every picture. */
export function write(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}
