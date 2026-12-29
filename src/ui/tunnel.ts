import { ARRIVES, Ride, keepRiding, type RideNews, type RideSize } from './ride';

/** Seconds the last picture takes to fade away over the station: see #tunnel in style.css. */
const FADES = 0.9;

/** Shows the ride on the page. A thread of its own draws it, so loading can never hold it up. */
export class Tunnel {
  private canvas = this.sheet();
  private worker: Worker | null = null;
  /** Only used where a second thread can't draw. */
  private ride: Ride | null = null;
  private running = true;
  private done = 0;

  /** `still` for those who don't like movement. */
  constructor(private readonly still: boolean) {
    try {
      const canvas = this.canvas.transferControlToOffscreen();
      this.worker = new Worker(new URL('./rideWorker.ts', import.meta.url), { type: 'module', name: 'loading screen' });
      this.worker.onerror = () => this.drawHere();
      this.worker.postMessage({ type: 'start', canvas, still, size: this.size } satisfies RideNews, [canvas]);
    } catch {
      this.drawHere();
    }
    addEventListener('resize', this.resize);
  }

  /** `done` is 0 to 1. */
  progress(done: number): void {
    this.done = done;
    this.tell({ type: 'progress', done });
    this.ride?.progress(done);
  }

  /** The light comes up to you, and the station fades in behind it. */
  arrive(): void {
    if (!this.running) return;
    this.running = false;
    this.tell({ type: 'arrive' });
    this.ride?.arrive();
    this.canvas.classList.add('gone');
    setTimeout(() => {
      removeEventListener('resize', this.resize);
      this.worker?.terminate();
      this.canvas.remove();
    }, (ARRIVES + FADES) * 1000);
  }

  private readonly resize = () => this.tell({ type: 'size', size: this.size });

  /** Half the size is enough for something this dark, except for the line. */
  private get size(): RideSize {
    const px = Math.min(1, Math.max(0.5, 900 / innerWidth));
    return { width: Math.max(1, Math.round(innerWidth * px)), height: Math.max(1, Math.round(innerHeight * px)), px };
  }

  private tell(news: RideNews): void {
    this.worker?.postMessage(news);
  }

  /** A canvas that has been given away can't be taken back, so this one starts with a new one. */
  private drawHere(): void {
    if (this.ride) return;
    this.worker?.terminate();
    this.worker = null;
    const { className } = this.canvas;
    this.canvas.remove();
    this.canvas = this.sheet();
    this.canvas.className = className;
    this.ride = new Ride(this.still);
    this.ride.progress(this.done);
    if (!this.running) this.ride.arrive();
    keepRiding(this.ride, this.canvas, () => this.size, () => this.canvas.isConnected);
  }

  private sheet(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.id = 'tunnel';
    canvas.setAttribute('aria-hidden', 'true');
    document.getElementById('screen')!.before(canvas);
    return canvas;
  }
}
