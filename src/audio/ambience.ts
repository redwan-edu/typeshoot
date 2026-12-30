import { AS_LOUD } from './hall';
import { slowly } from './slowly';

/** What the station itself sounds like: air, water, cables, and trains far away. It has its own volume. */
export class Ambience {
  private readonly out: GainNode;
  private readonly muffle: BiquadFilterNode;
  private readonly hall: GainNode;
  private readonly buzz: GainNode;
  private readonly wind: GainNode;
  private time = 0;
  private oddIn = 9;

  /** `walls` is the echo of the hall, `noise` a piece of plain noise. */
  constructor(private readonly context: BaseAudioContext, walls: AudioBuffer, private readonly noise: AudioBuffer, private readonly random: () => number, to: AudioNode) {
    const c = context;
    this.out = c.createGain();
    this.muffle = this.filter('lowpass', 18000);
    this.muffle.connect(this.out).connect(to);
    this.hall = c.createGain();
    this.hall.gain.value = AS_LOUD;
    const echo = c.createConvolver();
    echo.buffer = walls;
    this.hall.connect(echo).connect(this.muffle);

    // The air of a big empty hall, and a draught from the tunnel that comes and goes.
    this.loop(0.6).connect(this.filter('lowpass', 130)).connect(this.level(0.085)).connect(this.muffle);
    this.wind = this.level(0);
    this.loop(0.8).connect(this.filter('bandpass', 260, 1.6)).connect(this.wind).connect(this.muffle);
    this.wind.connect(this.hall);

    // Tubes hum at twice the frequency of the mains, with a sharp edge high above it.
    this.buzz = this.level(0);
    const side = c.createStereoPanner();
    side.pan.value = 0.3;
    const mains = this.wave('sawtooth', 100);
    mains.connect(this.filter('lowpass', 240)).connect(this.level(0.35)).connect(this.buzz);
    mains.connect(this.filter('bandpass', 3100, 1.2)).connect(this.level(1.4)).connect(this.buzz);
    this.buzz.connect(side).connect(this.muffle);
  }

  set volume(value: number) {
    this.out.gain.setTargetAtTime(value * value * 1.5, this.context.currentTime, 0.05);
  }

  /** Call every frame. `lamp` is how brightly the broken lamp burns, 0 to 1; `muffled` how badly you hear. */
  update({ lamp, muffled }: { lamp: number; muffled: number }, dt: number): void {
    const now = this.context.currentTime;
    this.time += dt;
    this.muffle.frequency.setTargetAtTime(18000 * (380 / 18000) ** muffled, now, 0.1);
    // Loudest while it struggles to burn.
    this.buzz.gain.setTargetAtTime(0.012 + 0.05 * Math.max(0, 1 - Math.abs(lamp - 0.45) * 2.4), now, 0.02);
    this.wind.gain.setTargetAtTime(0.045 + 0.04 * Math.sin(this.time * 0.21) * Math.sin(this.time * 0.083 + 1), now, 0.4);
    this.oddIn -= dt;
    if (this.oddIn > 0) return;
    this.oddIn = 11 + this.random() * 20;
    if (this.random() < 0.6) this.creak();
    else this.slam();
  }

  /** A drop falls into a puddle. Every puddle has its own note. `far` is in metres. */
  drip(puddle: number, pan: number, far: number): void {
    const freq = 640 + ((puddle * 397) % 700) + this.random() * 40;
    const gain = 0.24 / (1 + far / 5);
    this.note('sine', freq, freq * 2.3, 0.05, gain, { pan, hall: 1.3, attack: 0.002 });
    this.note('sine', freq * 1.55, freq * 3.1, 0.035, gain * 0.4, { pan, hall: 1.3, delay: 0.055, attack: 0.002 });
  }

  /** A train passes, somewhere behind the walls. */
  train(seconds = 8): void {
    const c = this.context;
    const now = c.currentTime;
    const from = this.random() < 0.5 ? -0.7 : 0.7;
    const side = c.createStereoPanner();
    side.pan.setValueAtTime(from, now);
    side.pan.linearRampToValueAtTime(-from, now + seconds);
    side.connect(this.muffle);
    side.connect(this.hall);
    for (const [freq, q, gain] of [[70, 0.7, 0.95], [170, 1.1, 0.3]] as const) {
      const swell = this.level(0);
      swell.gain.setValueAtTime(0.0001, now);
      swell.gain.exponentialRampToValueAtTime(gain, now + seconds * 0.45);
      swell.gain.setValueAtTime(gain, now + seconds * 0.55);
      swell.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
      const source = this.loop(0.7, now + seconds + 0.1);
      source.connect(this.filter('lowpass', freq * 2, q)).connect(swell).connect(side);
    }
    // Wheels over the joints of the rails, two by two.
    for (let at = 0.6; at < seconds - 0.6; at += 0.62) {
      const near = Math.sin((at / seconds) * Math.PI);
      for (const more of [0, 0.13]) this.note('sine', 98, 52, 0.09, 0.3 * near * near, { pan: from * (1 - (2 * at) / seconds), delay: at + more, hall: 0.8 });
    }
    // One long squeal in a bend.
    this.note('triangle', 1480, 1310, seconds * 0.22, 0.012, { pan: -from * 0.4, delay: seconds * 0.5, hall: 1.6, attack: 0.7 });
  }

  /** A broken cable throws sparks. */
  sparks(pan: number): void {
    const { random } = this;
    for (let i = 0; i < 16; i++) this.spit(i * 0.045 + random() * 0.05, 0.3 / (1 + i * 0.16), pan);
    this.note('sawtooth', 100, 92, 0.4, 0.12, { pan, hall: 0.4, attack: 0.004 });
  }

  private spit(delay: number, gain: number, pan: number): void {
    const c = this.context;
    const at = c.currentTime + delay;
    const level = this.fade(gain, 0.001, 0.02 + this.random() * 0.03, at);
    const source = this.loop(1, at + 0.12, at);
    source.connect(this.filter('highpass', 2400 + this.random() * 2500)).connect(level);
    this.place(level, pan, 0.5);
  }

  /** Old steel moves. */
  private creak(): void {
    const freq = 190 + this.random() * 170;
    const pan = this.random() * 1.6 - 0.8;
    for (const [times, gain] of [[1, 0.03], [1.51, 0.022], [2.37, 0.014], [3.9, 0.006]] as const) {
      this.note('sawtooth', freq * times, freq * times * (0.86 + this.random() * 0.1), 1.3, gain, { pan, hall: 2, attack: 0.5, dark: 1500 });
    }
  }

  /** A door falls shut, a long way off. */
  private slam(): void {
    const pan = this.random() * 1.2 - 0.6;
    this.note('sine', 92, 40, 0.3, 0.26, { pan, hall: 2.2, attack: 0.003 });
    for (const freq of [231, 377, 612]) this.note('triangle', freq, freq * 0.98, 0.5, 0.02, { pan, hall: 2.2, attack: 0.002, dark: 900 });
  }

  private note(type: OscillatorType, from: number, to: number, seconds: number, gain: number, { pan = 0, delay = 0, hall = 0, attack = 0.004, dark = 0 }: { pan?: number; delay?: number; hall?: number; attack?: number; dark?: number }): void {
    if (gain < 1e-4) return;
    const at = this.context.currentTime + delay;
    const source = this.wave(type, from, at, at + (attack + seconds) * 1.5 + 0.02);
    source.frequency.setValueAtTime(from, at);
    source.frequency.exponentialRampToValueAtTime(to, at + attack + seconds);
    const level = this.fade(gain, attack, seconds, at);
    (dark ? source.connect(this.filter('lowpass', dark)) : source).connect(level);
    this.place(level, pan, hall);
  }

  private place(from: AudioNode, pan: number, hall: number): void {
    const side = this.context.createStereoPanner();
    side.pan.value = Math.max(-1, Math.min(1, pan));
    from.connect(side).connect(this.muffle);
    side.connect(this.level(hall)).connect(this.hall);
  }

  private fade(gain: number, attack: number, seconds: number, at: number): GainNode {
    const level = this.context.createGain();
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(gain, at + attack);
    level.gain.exponentialRampToValueAtTime(gain * 0.001, at + (attack + seconds) * 1.35);
    return level;
  }

  private level(gain: number): GainNode {
    const node = this.context.createGain();
    node.gain.value = gain;
    return node;
  }

  private filter(type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode {
    const node = slowly(this.context.createBiquadFilter());
    node.type = type;
    node.frequency.value = freq;
    node.Q.value = q;
    return node;
  }

  private wave(type: OscillatorType, freq: number, from = 0, until = 0): OscillatorNode {
    const node = slowly(this.context.createOscillator());
    node.type = type;
    node.frequency.value = freq;
    node.start(from);
    if (until) node.stop(until);
    return node;
  }

  private loop(rate: number, until = 0, from = 0): AudioBufferSourceNode {
    const node = this.context.createBufferSource();
    node.buffer = this.noise;
    node.loop = true;
    node.playbackRate.value = rate;
    node.start(from, this.random() * 1.9);
    if (until) node.stop(until);
    return node;
  }
}
