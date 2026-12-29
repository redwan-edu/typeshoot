import type { WeaponKind } from '../config/weapons';

/** What makes up the bang of a gun, as you hear it right behind it. Seconds and hertz. */
interface Bang {
  /** The pressure wave: how long the push lasts before the air rushes back. */
  readonly push: number;
  /** The crack of something faster than sound. */
  readonly crack: number;
  /** Burning gas: how loud, how long, and the highest notes at the start and the end. */
  readonly gas: { readonly gain: number; readonly decay: number; readonly from: number; readonly to: number };
  /** The bark in the middle, which is what tells one gun from another. */
  readonly bark: { readonly gain: number; readonly freq: number; readonly decay: number };
  /** The blow you feel in your chest. */
  readonly thump: { readonly gain: number; readonly from: number; readonly to: number; readonly decay: number };
  readonly rumble: { readonly gain: number; readonly decay: number };
  /** A discharge: air that is torn apart, and a note that falls. */
  readonly arc: { readonly gain: number; readonly from: number; readonly to: number; readonly decay: number } | null;
  /** Steel that slams back and forth: when, how loud, and how high it rings. */
  readonly steel: readonly (readonly [at: number, gain: number, freq: number])[];
  /** How far it drives your ears into distortion. That is what makes it loud. */
  readonly drive: number;
  readonly seconds: number;
}

const BANGS: Readonly<Record<WeaponKind, Bang>> = {
  sniper: {
    push: 0.0026, crack: 1, gas: { gain: 1.25, decay: 0.05, from: 11000, to: 500 }, bark: { gain: 1.75, freq: 470, decay: 0.055 },
    thump: { gain: 1.2, from: 134, to: 40, decay: 0.11 }, rumble: { gain: 0.75, decay: 0.17 }, arc: { gain: 0.16, from: 2600, to: 210, decay: 0.06 },
    steel: [[0.105, 0.05, 1450], [0.165, 0.065, 1120]], drive: 3.4, seconds: 0.85,
  },
  blaster: {
    push: 0.0011, crack: 0.9, gas: { gain: 0.95, decay: 0.02, from: 13000, to: 900 }, bark: { gain: 1.25, freq: 800, decay: 0.026 },
    thump: { gain: 0.9, from: 172, to: 56, decay: 0.05 }, rumble: { gain: 0.42, decay: 0.09 }, arc: { gain: 0.75, from: 4200, to: 230, decay: 0.05 },
    steel: [], drive: 2.7, seconds: 0.4,
  },
  pistol: {
    push: 0.0015, crack: 0.95, gas: { gain: 1.3, decay: 0.03, from: 14000, to: 700 }, bark: { gain: 1.9, freq: 860, decay: 0.034 },
    thump: { gain: 0.95, from: 200, to: 62, decay: 0.065 }, rumble: { gain: 0.6, decay: 0.11 }, arc: null,
    steel: [[0.03, 0.12, 2350], [0.062, 0.1, 1750]], drive: 3, seconds: 0.5,
  },
};

/** One shot as a row of samples between -1 and 1. `random` makes every one a little different. */
export function makeShot(kind: WeaponKind, rate: number, random: () => number): Float32Array {
  const { push, crack, gas, bark, thump, rumble, arc, steel, drive, seconds } = BANGS[kind];
  const data = new Float32Array(Math.floor(rate * seconds));
  const any = (share: number) => 1 + (random() - 0.5) * 2 * share;
  const [tone, body, weight] = [any(0.07), any(0.1), any(0.05)];
  const open = (freq: number) => 1 - Math.exp((-2 * Math.PI * Math.min(freq, rate * 0.45)) / rate);
  let gasNow = 0;
  let deep = 0;
  let deeper = 0;
  // A filter that rings: position and speed.
  let ring = 0;
  let ringSpeed = 0;
  const pull = (2 * Math.PI * bark.freq * tone) / rate;
  let thumpAt = 0;
  let arcAt = 0;
  let arcNoise = 0;
  const lowest = open(210);
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    const noise = random() * 2 - 1;
    const rises = Math.min(1, t / 0.0002);

    // First a hard push, then the air is sucked back.
    let v = 1.7 * (1 - t / push) * Math.exp(-t / push) * rises;
    if (t < 0.0016) v += crack * noise * Math.exp(-t / 0.00045) * 1.6;

    gasNow += (noise - gasNow) * open(gas.to + (gas.from - gas.to) * Math.exp(-t / (gas.decay * 0.5)));
    v += gasNow * gas.gain * body * Math.exp(-t / gas.decay) * rises;

    ringSpeed += (noise * 0.9 - ring) * pull - ringSpeed * 0.42 * pull;
    ring += ringSpeed * pull;
    v += ring * 2.6 * bark.gain * Math.exp(-t / bark.decay);

    thumpAt += (thump.to + (thump.from - thump.to) * Math.exp(-t / (thump.decay * 0.32))) * weight / rate;
    v += Math.sin(2 * Math.PI * thumpAt) * thump.gain * Math.exp(-t / thump.decay) * Math.min(1, t / 0.0012);

    deep += (noise - deep) * lowest;
    deeper += (deep - deeper) * lowest;
    v += deeper * 9 * rumble.gain * Math.exp(-t / rumble.decay) * Math.min(1, t / 0.006);

    if (arc) {
      arcNoise += (noise - arcNoise) * 0.3;
      const freq = arc.to + (arc.from * tone - arc.to) * Math.exp(-t / (arc.decay * 0.42));
      arcAt += (freq * (1 + arcNoise * 0.55)) / rate;
      const wave = Math.sin(2 * Math.PI * arcAt);
      v += (0.55 * Math.sign(wave) * Math.abs(wave) ** 0.4 + 0.5 * wave * noise) * arc.gain * Math.exp(-t / arc.decay) * rises;
    }
    data[i] = Math.tanh(v * drive) * (0.86 + 0.14 * Math.exp(-t / 0.02));
  }
  for (const [at, gain, freq] of steel) {
    const start = Math.floor(at * any(0.1) * rate);
    for (const [times, share, decay] of [[1, 1, 0.016], [1.63, 0.7, 0.011], [2.41, 0.55, 0.008], [3.57, 0.4, 0.005]] as const) {
      const step = (2 * Math.PI * freq * times * tone) / rate;
      const fades = Math.exp(-1 / (decay * rate));
      for (let i = start, g = gain * share; i < data.length && g > 1e-4; i++, g *= fades) data[i]! += Math.sin((i - start) * step) * g + (random() - 0.5) * g * 0.7;
    }
  }
  // It never ends with a click.
  const fade = Math.floor(rate * 0.04);
  let most = 0;
  for (let i = 0; i < data.length; i++) {
    data[i]! *= Math.min(1, (data.length - i) / fade);
    most = Math.max(most, Math.abs(data[i]!));
  }
  for (let i = 0; i < data.length; i++) data[i]! /= most;
  return data;
}
