import { THEMES, type Note, type Theme, type ThemeName, type Voice } from './themes';

export interface MusicState {
  /** What should play. Null is silence. */
  theme: ThemeName | null;
  /** How dangerous it is, 0 to 1. */
  heat: number;
  /** 0 to 1, when you hear badly. */
  muffled: number;
}

/** One theme that plays, or fades away. */
interface Deck {
  readonly theme: Theme;
  readonly bus: GainNode;
  step: number;
  /** When its next step begins. */
  next: number;
  /** When it has faded away. */
  until: number;
}

/** Seconds you hold a weapon before the music changes, so that skipping through all three doesn't start three themes. */
const SETTLES = 0.45;
/** Seconds a theme takes to fade away. */
const FADES = 1.8;
/** Seconds of music that are planned ahead. A slow frame never makes it stumble. */
const AHEAD = 0.25;

/** Music made of oscillators and noise, note by note, like all other sounds. Every kind of weapon has its own. */
export class Music {
  private readonly out: GainNode;
  private readonly muffle: BiquadFilterNode;
  private readonly echo: GainNode;
  private readonly noise: AudioBuffer;
  private readonly dirt: WaveShaperNode;
  private decks: Deck[] = [];
  private current: Theme | null = null;
  private wanted: Theme | null = null;
  private wantedFor = 0;
  private heat = 0;

  constructor(private readonly context: BaseAudioContext, private readonly random: () => number = Math.random, to: AudioNode = context.destination) {
    const c = context;
    this.out = c.createGain();
    this.muffle = c.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 18000;
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -16;
    limit.ratio.value = 5;
    limit.attack.value = 0.004;
    limit.release.value = 0.2;
    this.muffle.connect(limit).connect(this.out).connect(to);

    // Every repeat is darker and quieter than the last.
    this.echo = c.createGain();
    const late = c.createDelay(1);
    late.delayTime.value = 0.38;
    const dark = c.createBiquadFilter();
    dark.type = 'lowpass';
    dark.frequency.value = 2100;
    const again = c.createGain();
    again.gain.value = 0.42;
    this.echo.connect(late).connect(dark).connect(again).connect(late);
    dark.connect(this.muffle);

    this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = random() * 2 - 1;
    this.dirt = c.createWaveShaper();
    this.dirt.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 5) * 0.7);
  }

  set volume(value: number) {
    this.out.gain.setTargetAtTime(value * 0.72, this.context.currentTime, 0.05);
  }

  /** Call every frame. `ahead` is how much is planned. */
  update({ theme: name, heat, muffled }: MusicState, dt: number, ahead = AHEAD): void {
    const now = this.context.currentTime;
    const theme = name && THEMES[name];
    if (theme !== this.wanted) {
      this.wanted = theme;
      this.wantedFor = 0;
    }
    this.wantedFor += dt;
    if (this.wanted !== this.current && (this.wantedFor >= SETTLES || !this.current || !this.wanted)) this.change(this.wanted, now);
    this.heat += (heat - this.heat) * (1 - Math.exp(-dt / 2.2));
    this.muffle.frequency.setTargetAtTime(18000 * (300 / 18000) ** muffled, now, 0.15);
    this.decks = this.decks.filter((deck) => {
      if (now < deck.until) return true;
      deck.bus.disconnect();
      return false;
    });
    for (const deck of this.decks) this.plan(deck, now, Math.min(now + ahead, deck.until));
  }

  private change(theme: Theme | null, now: number): void {
    for (const deck of this.decks) {
      if (deck.until < Infinity) continue;
      deck.until = now + FADES;
      deck.bus.gain.setTargetAtTime(0, now, FADES / 5);
    }
    this.current = theme;
    if (!theme) return;
    const bus = this.context.createGain();
    bus.gain.setValueAtTime(0, now);
    bus.gain.setTargetAtTime(theme.level, now, (theme.enters ?? 0.6) / 2.4);
    bus.connect(this.muffle);
    this.decks.push({ theme, bus, step: 0, next: now + 0.06, until: Infinity });
  }

  private plan(deck: Deck, now: number, until: number): void {
    const { theme } = deck;
    const long = 15 / theme.tempo;
    // The computer was busy for a while: what is missed is missed.
    while (deck.next < now) {
      deck.next += long;
      deck.step = (deck.step + 1) % theme.steps;
    }
    for (; deck.next < until; deck.next += long) {
      for (const note of theme.play(deck.step, this.heat)) VOICES[note.voice](this.tools(deck.bus, note, deck.next));
      deck.step = (deck.step + 1) % theme.steps;
    }
  }

  /** What an instrument needs to play one note. */
  private tools(bus: GainNode, note: Note, at: number): Tools {
    const c = this.context;
    const freq = 440 * 2 ** (((note.key ?? 69) - 69) / 12);
    const side = c.createStereoPanner();
    side.pan.value = note.pan ?? 0;
    side.connect(bus);
    const level = (gain: number, attack: number, hold: number, release: number): GainNode => {
      const g = c.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(gain, at + attack);
      if (hold > 0) g.gain.setValueAtTime(gain, at + attack + hold);
      g.gain.exponentialRampToValueAtTime(gain * 0.001, at + attack + hold + release);
      return g;
    };
    const tools: Tools = {
      freq, gain: note.gain, long: note.long ?? 0.1,
      wave: (type, freq, { to, glide = 0.05, gain = 1, attack = 0.002, hold = 0, release, through = [], detune = 0, shake = 0 }) => {
        const source = c.createOscillator();
        source.type = type;
        source.detune.value = detune;
        source.frequency.setValueAtTime(freq, at);
        if (to) source.frequency.exponentialRampToValueAtTime(to, at + glide);
        const end = at + attack + hold + release + 0.03;
        if (shake) {
          const wobble = c.createOscillator();
          wobble.frequency.value = 5.1;
          const depth = c.createGain();
          depth.gain.setValueAtTime(0, at);
          depth.gain.linearRampToValueAtTime(freq * shake, at + attack + hold);
          wobble.connect(depth).connect(source.frequency);
          wobble.start(at);
          wobble.stop(end);
        }
        source.start(at);
        source.stop(end);
        chain(source, ...through, level(note.gain * gain, attack, hold, release), side);
      },
      hiss: ({ gain = 1, attack = 0.001, hold = 0, release, through = [] }) => {
        const source = c.createBufferSource();
        source.buffer = this.noise;
        source.loop = true;
        source.start(at, this.random() * 0.9);
        source.stop(at + attack + hold + release + 0.03);
        chain(source, ...through, level(note.gain * gain, attack, hold, release), side);
      },
      filter: (type, freq, { q = 0.7, to, glide = 0.1 } = {}) => {
        const f = c.createBiquadFilter();
        f.type = type;
        f.Q.value = q;
        f.frequency.setValueAtTime(freq, at);
        if (to) f.frequency.exponentialRampToValueAtTime(to, at + glide);
        return f;
      },
      dirt: () => {
        const shaper = c.createWaveShaper();
        shaper.curve = this.dirt.curve;
        return shaper;
      },
      echo: (share) => {
        const send = c.createGain();
        send.gain.value = share;
        // Behind the fader of its theme, or the echo would go on after a change.
        side.connect(send).connect(this.echo);
      },
    };
    return tools;
  }
}

interface Shape {
  gain?: number;
  attack?: number;
  hold?: number;
  release: number;
  through?: AudioNode[];
}
interface Tools {
  readonly freq: number;
  readonly gain: number;
  readonly long: number;
  wave(type: OscillatorType, freq: number, shape: Shape & { to?: number; glide?: number; detune?: number; shake?: number }): void;
  hiss(shape: Shape): void;
  filter(type: BiquadFilterType, freq: number, more?: { q?: number; to?: number; glide?: number }): AudioNode;
  dirt(): AudioNode;
  echo(share: number): void;
}

function chain(...nodes: AudioNode[]): void {
  nodes.reduce((from, to) => (from.connect(to), to));
}

/** How each instrument is made. */
const VOICES: Record<Voice, (t: Tools) => void> = {
  kick: ({ wave, hiss, filter }) => {
    wave('sine', 138, { to: 43, glide: 0.07, gain: 1.1, release: 0.26 });
    hiss({ gain: 0.25, release: 0.012, through: [filter('highpass', 1800)] });
  },
  snare: ({ wave, hiss, filter }) => {
    hiss({ gain: 1, release: 0.15, through: [filter('bandpass', 2300, { q: 0.6 })] });
    hiss({ gain: 0.35, release: 0.07, through: [filter('highpass', 5200)] });
    wave('triangle', 215, { to: 150, gain: 0.8, release: 0.09 });
  },
  clap: ({ hiss, filter, echo }) => {
    hiss({ gain: 1.1, attack: 0.008, release: 0.13, through: [filter('bandpass', 1500, { q: 1.1 })] });
    hiss({ gain: 0.5, attack: 0.02, release: 0.05, through: [filter('bandpass', 2600, { q: 1.4 })] });
    echo(0.14);
  },
  hat: ({ hiss, filter, long }) => hiss({ gain: 0.9, release: Math.min(0.09, long * 0.6), through: [filter('highpass', 7600)] }),
  crash: ({ hiss, filter }) => hiss({ gain: 1, attack: 0.002, release: 1.9, through: [filter('highpass', 4300, { to: 2600, glide: 1.6 })] }),
  taiko: ({ wave, hiss, filter, echo }) => {
    wave('sine', 104, { to: 56, glide: 0.09, gain: 1.15, release: 0.42 });
    wave('triangle', 168, { to: 84, glide: 0.05, gain: 0.3, release: 0.12 });
    hiss({ gain: 0.35, release: 0.05, through: [filter('lowpass', 900)] });
    echo(0.1);
  },
  rim: ({ wave, hiss, filter, echo }) => {
    wave('triangle', 1720, { to: 1500, gain: 0.6, release: 0.025 });
    hiss({ gain: 0.7, release: 0.02, through: [filter('bandpass', 3300, { q: 2 })] });
    echo(0.3);
  },
  drone: ({ wave, filter, freq, long }) => {
    const shape = { attack: Math.min(0.9, long * 0.2), hold: long * 0.7, release: long * 0.35 };
    wave('sine', freq, { gain: 0.8, ...shape });
    for (const detune of [-7, 8]) wave('sawtooth', freq, { gain: 0.2, detune, ...shape, through: [filter('lowpass', 150, { to: 330, glide: long * 0.6 })] });
  },
  pad: ({ wave, filter, freq, long }) => {
    for (const detune of [-9, 7]) wave('sawtooth', freq, { gain: 0.4, detune, attack: long * 0.22, hold: long * 0.55, release: long * 0.4, through: [filter('lowpass', 480, { to: 1050, glide: long * 0.6 })] });
  },
  bass: ({ wave, filter, freq, long }) => {
    wave('sawtooth', freq, { gain: 0.75, hold: long * 0.6, release: 0.08, through: [filter('lowpass', 1300, { q: 3, to: 240, glide: 0.11 })] });
    wave('sine', freq, { gain: 0.6, hold: long * 0.6, release: 0.08 });
  },
  grit: ({ wave, filter, dirt, freq, long }) => {
    wave('sawtooth', freq, { gain: 0.75, hold: long * 0.6, release: 0.07, through: [filter('lowpass', 900, { q: 2.5, to: 420, glide: 0.1 }), dirt()] });
    wave('sine', freq, { gain: 0.65, hold: long * 0.6, release: 0.07 });
  },
  chug: ({ wave, filter, dirt, freq, long }) => {
    for (const detune of [-6, 6]) wave('sawtooth', freq, { gain: 0.55, detune, hold: long * 0.7, release: 0.05 + long * 0.4, through: [dirt(), filter('bandpass', 900, { q: 0.5 }), filter('lowpass', long > 0.2 ? 2600 : 1500)] });
  },
  pluck: ({ wave, filter, freq, long, echo }) => {
    wave('square', freq, { gain: 0.4, release: long, through: [filter('lowpass', 3300, { q: 2, to: 600, glide: long })] });
    wave('sawtooth', freq, { gain: 0.35, detune: 9, release: long, through: [filter('lowpass', 2600, { to: 500, glide: long })] });
    echo(0.28);
  },
  strings: ({ wave, filter, freq, long, echo }) => {
    for (const detune of [-8, 0, 7]) wave('sawtooth', freq, { gain: 0.4, detune, attack: 0.018, hold: long * 0.6, release: 0.12, through: [filter('lowpass', 1500)] });
    echo(0.14);
  },
  bell: ({ wave, freq, long, echo }) => {
    wave('sine', freq, { gain: 0.8, release: long });
    wave('sine', freq * 2.76, { gain: 0.22, release: long * 0.4 });
    wave('sine', freq * 5.4, { gain: 0.08, release: long * 0.12 });
    echo(0.6);
  },
};
