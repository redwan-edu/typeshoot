/** What comes in may be this loud. */
const MOST = 4;
/** Up to here nothing is changed. */
const FREE = 0.7;

/** Bends `v` so that it never gets louder than 1. */
export const bend = (v: number): number => (Math.abs(v) <= FREE ? v : Math.sign(v) * (FREE + (1 - FREE) * Math.tanh((Math.abs(v) - FREE) / (1 - FREE))));

/** The last thing before the speakers. When a shot, a scream and the drums come together it rounds off the peaks, where the browser would cut them off and crackle. */
export function speakers(c: BaseAudioContext): AudioNode {
  const quieter = c.createGain();
  quieter.gain.value = 1 / MOST;
  const shaper = c.createWaveShaper();
  shaper.curve = Float32Array.from({ length: 4097 }, (_, i) => bend((i / 2048 - 1) * MOST));
  quieter.connect(shaper).connect(c.destination);
  return quieter;
}
