import type * as THREE from 'three';
import { nextFrame } from './gentleTextures';

/** Pictures drawn for one measurement, and milliseconds that all measurements may take together. */
const PICTURES = 4;
const PATIENCE = 900;

/**
 * Milliseconds the graphics card needs for one picture. Browsers that don't tell are timed from the outside,
 * which also counts the work of the processor.
 */
export async function timePicture(renderer: THREE.WebGLRenderer, draw: () => void): Promise<{ time: number; exact: boolean }> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  const drawSome = () => {
    for (let i = 0; i < PICTURES; i++) draw();
  };
  const exactly = async (): Promise<number> => {
    const query = gl.createQuery()!;
    gl.beginQuery(timer!.TIME_ELAPSED_EXT, query);
    drawSome();
    gl.endQuery(timer!.TIME_ELAPSED_EXT);
    let time = Infinity;
    for (let waited = 0; waited < 60 && time === Infinity; waited++) {
      await nextFrame();
      if (gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) time = (gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6;
    }
    gl.deleteQuery(query);
    return gl.getParameter(timer!.GPU_DISJOINT_EXT) || time <= 0 ? Infinity : time;
  };
  const roughly = async (): Promise<number> => {
    await nextFrame();
    const from = performance.now();
    drawSome();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    return performance.now() - from;
  };
  // A card that was half asleep needs a while to wake up, so only the fastest one counts.
  const fastest = async (measure: () => Promise<number>): Promise<number> => {
    const started = performance.now();
    let best = Infinity;
    for (let i = 0; i < 3 || (i < 12 && performance.now() - started < PATIENCE); i++) best = Math.min(best, await measure());
    return best / PICTURES;
  };
  const time = timer ? await fastest(exactly) : Infinity;
  return time < Infinity ? { time, exact: true } : { time: await fastest(roughly), exact: false };
}
