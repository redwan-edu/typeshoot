import { describe, expect, it } from 'vitest';
import { Music } from '../src/audio/music';
import { Sounds } from '../src/audio/sounds';
import { bend } from '../src/audio/speakers';
import { THEMES, type ThemeName } from '../src/audio/themes';
import { Chorus } from '../src/audio/voices';
import { ZOMBIES, type ZombieKind } from '../src/config/tuning';
import { WEAPON_KINDS } from '../src/config/weapons';

/** Refuses the same values a real browser refuses. */
class Param {
  private current = 0;
  get value(): number { return this.current; }
  set value(v: number) { this.current = finite(v); }
  setValueAtTime(v: number, t: number): this { finite(t); this.value = v; return this; }
  linearRampToValueAtTime(v: number, t: number): this { return this.setValueAtTime(v, t); }
  setTargetAtTime(v: number, t: number, c: number): this { finite(c); return this.setValueAtTime(v, t); }
  exponentialRampToValueAtTime(v: number, t: number): this {
    if (Math.abs(v) < 1.5e-45) throw new RangeError('an exponential ramp cannot reach 0');
    return this.setValueAtTime(v, t);
  }
  cancelScheduledValues(): this { return this; }
}
const finite = (v: number): number => {
  if (!Number.isFinite(v)) throw new TypeError(`not a usable number: ${v}`);
  return v;
};

let started = 0;
function node(): Record<string, unknown> {
  const params = Object.fromEntries(['gain', 'frequency', 'Q', 'pan', 'detune', 'playbackRate', 'threshold', 'knee', 'ratio', 'attack', 'release', 'delayTime'].map((name) => [name, new Param()]));
  return { ...params, connect: (to: unknown) => to, disconnect: () => {}, start: (t = 0, from = 0) => (finite(t), finite(from), started++), stop: (t = 0) => finite(t) };
}
function context(): BaseAudioContext {
  const make = ['Gain', 'DynamicsCompressor', 'BiquadFilter', 'Convolver', 'WaveShaper', 'StereoPanner', 'Oscillator', 'BufferSource', 'Delay'].map((name) => [`create${name}`, node]);
  return {
    ...Object.fromEntries(make),
    currentTime: 1, sampleRate: 8000, destination: node(),
    createBuffer: (_: number, length: number, sampleRate: number) => ({ length, sampleRate, duration: length / sampleRate, getChannelData: () => new Float32Array(length) }),
  } as unknown as BaseAudioContext;
}

describe('sounds', () => {
  const sounds = new Sounds(context());
  const levels = [0, 1e-9, 0.3, 1, 1.6];
  const sides = [-1, 0, 1];

  it.each(levels)('can be played at strength %d, from anywhere', (level) => {
    for (const side of sides) {
      for (const floor of ['metal', 'water'] as const) sounds.step(floor, level, side);
      sounds.stomp(level, side);
      for (const weapon of WEAPON_KINDS) {
        sounds.shot(weapon, Math.min(1, level), level === 1, side);
        sounds.draw(weapon);
        for (const step of ['out', 'in'] as const) sounds.reload(weapon, step);
      }
      sounds.thud(level, side);
      for (const once of ['swipe', 'snarl', 'claw', 'pounce', 'burst', 'chain', 'canister', 'rupture', 'split', 'tear', 'cave', 'wave', 'plunge', 'taken', 'knee', 'ash'] as const) sounds[once](side);
      for (const kind of Object.keys(ZOMBIES) as ZombieKind[]) (sounds.dies(kind, side), sounds.wounded(kind, 2, side), sounds.voice(kind, side, level * 14), sounds.master(kind));
      sounds.clank(level, side);
      sounds.surge(0.5 + level, side);
      for (const steel of [false, true]) sounds.fall(level, steel, side, 0.5 + level * 12);
      sounds.lampOut(side);
      for (const kind of ['spit', 'lunge', 'swing'] as const) (sounds.warning(kind, side), sounds.land(kind, side));
    }
    sounds.clatter(level);
    sounds.heartbeat(level);
    for (const strikes of [1, 2, 3, 4, 5]) sounds.strike(strikes);
    sounds.gasp(Math.min(1, level));
    sounds.lastGasp();
    sounds.mob();
    for (const up of [true, false]) sounds.scope(up);
    sounds.misfire();
    sounds.shockwave();
    sounds.spree();
    sounds.slow(0.5 + level);
    sounds.ghostTrain(0.5 + level);
    sounds.splash();
    for (const line of [0, 1, 6]) sounds.tally(line);
    for (const chosen of [true, false]) sounds.menu(chosen);
    sounds.board();
    sounds.hush(level);
    sounds.ambience.train(6 + level);
    for (const side of sides) (sounds.ambience.sparks(side), sounds.ambience.drip(3, side, level * 12));
    sounds.ambience.volume = Math.min(1, level);
    sounds.volume = Math.min(1, level);
  });

  it('breathe, beat and muffle through a whole run', () => {
    for (let t = 0; t < 40; t += 0.1) sounds.update({ strikes: Math.floor(t / 8), breath: Math.sin(t), muffled: t > 26 ? 0.8 : 0, dead: t > 39 }, 0.1);
    expect(started).toBeGreaterThan(100);
  });

  it('keep the station alive: now and then something moves far away', () => {
    const before = started;
    for (let t = 0; t < 90; t += 0.1) sounds.ambience.update({ lamp: Math.abs(Math.sin(t)), muffled: t > 60 ? 1 : 0 }, 0.1);
    expect(started - before).toBeGreaterThan(8);
  });
});

describe('the voices of a crowd', () => {
  const crowd = Array.from({ length: 10 }, (_, id) => ({ id, kind: 'walker' as const, distance: 1 + id * 2.4 }));
  const listen = (many: typeof crowd, seconds: number) => {
    const chorus = new Chorus(() => 0.5);
    const heard: { id: number; at: number }[] = [];
    for (let at = 0; at < seconds; at += 1 / 60) {
      const who = chorus.update(1 / 60, many);
      if (who) heard.push({ id: who.id, at });
    }
    return heard;
  };

  it('never speak all at once, and everyone has a turn', () => {
    const heard = listen(crowd, 60);
    for (let i = 1; i < heard.length; i++) expect(heard[i]!.at - heard[i - 1]!.at).toBeGreaterThan(0.5);
    expect(new Set(heard.map(({ id }) => id)).size).toBe(crowd.length);
    const times = (id: number) => heard.filter((one) => one.id === id).length;
    expect(times(0)).toBeGreaterThan(times(9));
  });

  it('let a newcomer be heard soon, and are silent without anybody', () => {
    expect(listen(crowd.slice(5, 6), 3).length).toBe(1);
    expect(listen([], 30)).toEqual([]);
  });
});

describe('music', () => {
  const heats = [0, 0.3, 0.6, 1];

  it('is something else for every gun', () => {
    const themes = WEAPON_KINDS.map((kind) => THEMES[kind]);
    expect(new Set(themes).size).toBe(3);
    expect(new Set(themes.map((theme) => theme.tempo)).size).toBe(3);
  });

  it.each([...WEAPON_KINDS, 'conductor', 'hive'] as const)('of the %s has notes that can be played, and grows with the danger', (kind) => {
    const theme = THEMES[kind];
    const strength = heats.map((heat) => {
      let sum = 0;
      let silence = 0;
      for (let step = 0; step < theme.steps; step++) {
        const notes = theme.play(step, heat);
        silence = notes.length > 0 ? 0 : silence + 1;
        expect(silence).toBeLessThan(8);
        for (const { gain, key = 60, long = 0.1, pan = 0 } of notes) {
          expect(gain).toBeGreaterThan(0);
          expect(gain).toBeLessThanOrEqual(1);
          expect(Number.isInteger(key) && key > 20 && key < 100).toBe(true);
          expect(long).toBeGreaterThan(0);
          expect(Math.abs(pan)).toBeLessThanOrEqual(1);
          sum += gain;
        }
      }
      return sum;
    });
    for (let i = 1; i < strength.length; i++) expect(strength[i]!).toBeGreaterThanOrEqual(strength[i - 1]!);
    expect(strength[3]!).toBeGreaterThan(strength[0]! * 1.1);
  });

  it('follows what you hold, and falls silent when you die', () => {
    const audio = context() as { currentTime: number };
    const music = new Music(audio as unknown as BaseAudioContext, () => 0.5);
    const play = (theme: ThemeName | null, seconds: number) => {
      const before = started;
      for (let t = 0; t < seconds; t += 1 / 60) {
        audio.currentTime += 1 / 60;
        music.update({ theme, heat: 0.5, muffled: theme ? 0 : 1 }, 1 / 60);
      }
      return started - before;
    };
    music.volume = 0.5;
    expect(play(null, 1)).toBe(0);
    for (const kind of [...WEAPON_KINDS, 'conductor', 'hive', 'menu'] as const) expect(play(kind, 4), kind).toBeGreaterThan(8);
    play(null, 3);
    expect(play(null, 3)).toBe(0);
  });
});

describe('the speakers', () => {
  it('leave normal sound alone and never crackle, however loud it gets', () => {
    let before = bend(-4);
    for (let v = -4; v <= 4; v += 0.01) {
      const out = bend(v);
      if (Math.abs(v) < 0.7) expect(out).toBe(v);
      expect(Math.abs(out)).toBeLessThanOrEqual(1);
      expect(out).toBeGreaterThanOrEqual(before);
      expect(out - before).toBeLessThan(0.02);
      before = out;
    }
  });
});
