import type * as THREE from 'three';

/** Pictures between two measurements. */
const EVERY = 5;

/**
 * Tells how long the graphics card needs for a picture. The answer comes a few pictures later, because the card works
 * on its own. Not every browser allows it: then `time` stays null.
 */
export class CardClock {
  /** Milliseconds for one of the last pictures. */
  time: number | null = null;
  private readonly gl: WebGL2RenderingContext;
  private readonly timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private waiting: WebGLQuery | null = null;
  private running = false;
  private pictures = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.timer = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  /** Call before drawing, and `stop` after it. */
  start(): void {
    const { gl, timer } = this;
    if (!timer) return;
    if (this.waiting) this.look(this.waiting);
    if (this.waiting || this.pictures++ % EVERY > 0) return;
    this.waiting = gl.createQuery();
    if (!this.waiting) return;
    gl.beginQuery(timer.TIME_ELAPSED_EXT, this.waiting);
    this.running = true;
  }

  stop(): void {
    if (this.running) this.gl.endQuery(this.timer!.TIME_ELAPSED_EXT);
    this.running = false;
  }

  /** Forgets what it knows, because something else is drawn from now on. */
  forget(): void {
    this.time = null;
  }

  private look(query: WebGLQuery): void {
    const { gl } = this;
    if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    const time = (gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6;
    // The card was busy with something else in between.
    if (!gl.getParameter(this.timer!.GPU_DISJOINT_EXT) && time > 0) this.time = time;
    gl.deleteQuery(query);
    this.waiting = null;
  }
}
