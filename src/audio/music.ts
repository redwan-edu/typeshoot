import { LAYERS, LEAD, fileOf, levels, longOf, sceneOf, type LayerName, type Scene, type ThemeName } from './score';

export interface MusicState {
  /** What should play. Null is silence. */
  theme: ThemeName | null;
  /** How dangerous it is, 0 to 1. */
  heat: number;
  /** 0 to 1, when you hear badly. */
  muffled: number;
}

/** One layer that plays. */
interface Track {
  readonly source: AudioBufferSourceNode;
  readonly fader: GainNode;
  /** Where its fader is going. */
  level: number;
  /** It has been silent since then. */
  silent: number;
}

/** One scene with its layers, all on the same clock. */
interface Deck {
  readonly scene: Scene;
  readonly bus: GainNode;
  readonly began: number;
  readonly tracks: Map<LayerName, Track>;
  /** When it has faded away. */
  until: number;
}

type Loader = (name: LayerName | 'arrives') => Promise<AudioBuffer>;

/** Seconds you hold a weapon before the music changes, so that skipping through all three doesn't stir it up. */
const SETTLES = 0.45;
/** Seconds a scene takes to fade away. */
const FADES = 2.4;
/** How quickly a layer comes and goes: after three times as long it is there. */
const GLIDES = 0.5;
/** Seconds a layer runs on in silence before it is stopped. */
const RESTS = 4;
/** Samples per second of the recordings. Nothing is gained by more, and it saves memory. */
const RATE = 32000;

const fetchLayer: Loader = async (name) => {
  const answer = await fetch(fileOf(name));
  if (!answer.ok) throw new Error(`${fileOf(name)}: ${answer.status}`);
  return new OfflineAudioContext(2, 1, RATE).decodeAudioData(await answer.arrayBuffer());
};

/** Plays the score: layers that always run side by side, turned up and down by what happens. */
export class Music {
  private readonly out: GainNode;
  private readonly muffle: BiquadFilterNode;
  private readonly buffers = new Map<LayerName | 'arrives', AudioBuffer | Promise<AudioBuffer | null> | null>();
  private decks: Deck[] = [];
  private current: ThemeName | null = null;
  private wanted: ThemeName | null = null;
  private wantedFor = 0;
  private heat = 0;

  constructor(private readonly context: BaseAudioContext, to: AudioNode = context.destination, private readonly fetchOne: Loader = fetchLayer) {
    const c = context;
    this.out = c.createGain();
    this.muffle = c.createBiquadFilter();
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 18000;
    // Only holds back the moments in which all drums come together.
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -9;
    limit.knee.value = 8;
    limit.ratio.value = 6;
    limit.attack.value = 0.004;
    limit.release.value = 0.25;
    this.muffle.connect(limit).connect(this.out).connect(to);
  }

  set volume(value: number) {
    this.out.gain.setTargetAtTime(value * 1.15, this.context.currentTime, 0.05);
  }

  /** Loads everything these themes need, or all there is, one after another. */
  async ready(themes?: readonly ThemeName[]): Promise<void> {
    const names = themes ? LAYERS.filter((name) => themes.some((theme) => levels(theme, 1)[name])) : [...LAYERS, 'arrives' as const];
    for (const name of names) await this.load(name);
  }

  private load(name: LayerName | 'arrives'): AudioBuffer | Promise<AudioBuffer | null> | null {
    let buffer = this.buffers.get(name);
    if (buffer === undefined) {
      buffer = this.fetchOne(name).catch((error: unknown) => {
        // Without this layer the others still play.
        console.warn(error);
        return null;
      });
      this.buffers.set(name, buffer);
      void buffer.then((loaded) => this.buffers.set(name, loaded));
    }
    return buffer;
  }

  private loaded(name: LayerName | 'arrives'): AudioBuffer | null {
    const buffer = this.load(name);
    return buffer instanceof Promise ? null : buffer;
  }

  /** Call every frame. */
  update({ theme, heat, muffled }: MusicState, dt: number): void {
    const now = this.context.currentTime;
    if (theme !== this.wanted) {
      this.wanted = theme;
      this.wantedFor = 0;
    }
    this.wantedFor += dt;
    if (this.wanted !== this.current && (this.wantedFor >= SETTLES || !this.current || !this.wanted)) this.change(this.wanted, now);
    this.heat += (heat - this.heat) * (1 - Math.exp(-dt / 1.8));
    this.muffle.frequency.setTargetAtTime(18000 * (300 / 18000) ** muffled, now, 0.15);
    this.decks = this.decks.filter((deck) => {
      if (now < deck.until) return true;
      for (const { source } of deck.tracks.values()) source.stop();
      deck.bus.disconnect();
      return false;
    });
    for (const deck of this.decks) if (deck.until === Infinity && this.current) this.mix(deck, levels(this.current, this.heat), now);
  }

  private change(theme: ThemeName | null, now: number): void {
    const [before, scene] = [this.current && sceneOf(this.current), theme && sceneOf(theme)];
    this.current = theme;
    if (scene === before) return;
    for (const deck of this.decks) {
      if (deck.until < Infinity) continue;
      deck.until = now + FADES;
      deck.bus.gain.setTargetAtTime(0, now, FADES / 6);
    }
    if (!scene) return;
    const bus = this.context.createGain();
    bus.gain.value = 1;
    bus.connect(this.muffle);
    this.decks.push({ scene, bus, began: now + 0.05, tracks: new Map(), until: Infinity });
    // Someone big: once, on top of everything.
    const arrives = scene === 'conductor' || scene === 'hive' ? this.loaded('arrives') : null;
    if (!arrives) return;
    const source = this.context.createBufferSource();
    source.buffer = arrives;
    source.connect(this.muffle);
    source.start(now + 0.05);
  }

  /** Moves the faders of a scene, and starts and stops layers as they are needed. */
  private mix(deck: Deck, wanted: Partial<Record<LayerName, number>>, now: number): void {
    for (const [name, level] of Object.entries(wanted) as [LayerName, number][]) {
      if (level > 0.01 && !deck.tracks.has(name)) this.start(deck, name, now);
    }
    for (const [name, track] of deck.tracks) {
      const level = wanted[name] ?? 0;
      if (Math.abs(level - track.level) > 0.02 || (level === 0) !== (track.level === 0)) {
        track.fader.gain.setTargetAtTime(level, now, GLIDES);
        track.level = level;
      }
      if (level > 0) track.silent = now;
      else if (now - track.silent > RESTS) {
        track.source.stop();
        track.fader.disconnect();
        deck.tracks.delete(name);
      }
    }
  }

  private start(deck: Deck, name: LayerName, now: number): void {
    const buffer = this.loaded(name);
    if (!buffer) return;
    const [source, fader] = [this.context.createBufferSource(), this.context.createGain()];
    const long = longOf(name);
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LEAD;
    source.loopEnd = LEAD + long;
    fader.gain.value = 0;
    source.connect(fader).connect(deck.bus);
    // It joins where the others are.
    const at = Math.max(deck.began, now + 0.05);
    source.start(at, LEAD + ((at - deck.began) % long));
    // The first layers of a scene are there with its first beat.
    const level = at === deck.began ? levels(this.current!, this.heat)[name] ?? 0 : 0;
    fader.gain.setValueAtTime(level, now);
    deck.tracks.set(name, { source, fader, level, silent: now });
  }
}
