import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { Music } from '../src/audio/music';
import { SoundPlayer, Sounds } from '../src/audio/sounds';
import { bend } from '../src/audio/speakers';
import { BAR, LAYERS, LEAD, fileOf, levels, longOf, type LayerName, type ThemeName } from '../src/audio/score';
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
  const audio = context() as unknown as { currentTime: number };
  const sounds = new Sounds(audio as unknown as BaseAudioContext);
  const calm = { strikes: 0, breath: 0, muffled: 0, dead: false };
  /** Lets time go by, picture by picture. */
  const listen = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 30) {
      audio.currentTime += 1 / 30;
      sounds.update(calm, 0);
    }
  };
  /** Plays every sound to its end, so that its later parts are made too. */
  const patient = new Proxy(sounds, {
    get: (_, name) => {
      const what: unknown = Reflect.get(sounds, name);
      if (typeof what !== 'function') return what;
      return (...details: unknown[]) => {
        what.apply(sounds, details);
        do listen(0.4);
        while (sounds['later'].length > 0);
      };
    },
    set: (_, name, value) => Reflect.set(sounds, name, value),
  });
  const levels = [0, 1e-9, 0.3, 1, 1.6];
  const sides = [-1, 0, 1];

  it.each(levels)('can be played at strength %d, from anywhere', (level) => {
    for (const side of sides) {
      for (const floor of ['metal', 'water'] as const) patient.step(floor, level, side);
      patient.stomp(level, side);
      for (const weapon of WEAPON_KINDS) {
        patient.shot(weapon, Math.min(1, level), level === 1, side);
        patient.draw(weapon);
        for (const step of ['release', 'out', 'in', 'back', 'forward', 'reset'] as const) patient.reload(weapon, step);
      }
      patient.thud(level, side);
      patient.levelBegins();
      patient.levelCleared();
      for (const once of ['swipe', 'snarl', 'claw', 'pounce', 'burst', 'chain', 'canister', 'rupture', 'split', 'tear', 'cave', 'wave', 'plunge', 'taken', 'knee', 'ash', 'rears', 'splat', 'breach', 'erupts', 'clang', 'lifts'] as const) patient[once](side);
      patient.retch(level, side);
      patient.swells(0.2 + level, side);
      for (const kind of Object.keys(ZOMBIES) as ZombieKind[]) (patient.dies(kind, side), patient.wounded(kind, 2, side), patient.voice(kind, side, level * 14), patient.master(kind));
      patient.clank(level, side);
      patient.jolt(level, side);
      patient.quake(0.5 + level * 6);
      patient.current(0.1 + level, 0.5 + level * 5);
      patient.surge(0.5 + level, side);
      for (const steel of [false, true]) patient.fall(level, steel, side, 0.5 + level * 12);
      patient.lampOut(side);
      for (const kind of ['spit', 'lunge', 'swing'] as const) (patient.warning(kind, side), patient.land(kind, side));
    }
    patient.charge(Math.min(1, level));
    patient.shieldUp();
    patient.shieldHit(level - 1);
    patient.shieldDown();
    patient.clatter(level);
    patient.heartbeat(level);
    for (const strikes of [1, 2, 3, 4, 5]) patient.strike(strikes);
    patient.gasp(Math.min(1, level));
    patient.lastGasp();
    patient.vomit(0.3 + level);
    patient.choke();
    patient.drowned();
    patient.mob();
    patient.blow();
    for (const up of [true, false]) patient.scope(up);
    patient.misfire();
    patient.shockwave();
    patient.spree();
    patient.slow(0.5 + level);
    patient.blast(0.3 + level);
    patient.express(0.3 + level, 1 + level);
    patient.splash();
    for (const line of [0, 1, 6]) patient.tally(line);
    for (const chosen of [true, false]) patient.menu(chosen);
    patient.board();
    patient.hush(level);
    patient.ambience.train(6 + level);
    for (const side of sides) (patient.ambience.sparks(side), patient.ambience.drip(3, side, level * 12));
    patient.ambience.volume = Math.min(1, level);
    patient.volume = Math.min(1, level);
  });

  it('make the train in small portions, each shortly before it is heard', () => {
    listen(8);
    let before = started;
    sounds.express(0.5, 3);
    const portions = [started - before];
    for (let i = 0; i < 180; i++) {
      before = started;
      listen(1 / 30);
      portions.push(started - before);
    }
    const made = (from: number, to: number) => portions.slice(from, to).reduce((sum, n) => sum + n, 0);
    expect(Math.max(...portions)).toBeLessThan(45);
    // The horn and the wheels come at once, the rest as the train goes by.
    expect(portions[0]).toBeGreaterThan(5);
    expect(made(0, 200)).toBeGreaterThan(150);
    expect(made(0, 30)).toBeLessThan(0.6 * made(0, 200));
  });

  it('stay few enough for a slow computer, however much happens, and the loud ones are never missing', () => {
    const most = (room: number) => {
      listen(12);
      sounds.room = room;
      let most = 0;
      sounds.express(0.4, 3);
      sounds.quake(4);
      for (let i = 0; i < 90; i++) {
        if (i % 6 === 0) sounds.rears(0);
        listen(1 / 30);
        most = Math.max(most, sounds['alive'].length);
      }
      const before = started;
      sounds.shot('pistol', 0, false, 0);
      expect(started).toBeGreaterThan(before);
      return most;
    };
    const all = most(1);
    expect(all).toBeGreaterThan(80);
    expect(all).toBeLessThanOrEqual(170);
    expect(most(0.35)).toBeLessThanOrEqual(60);
    sounds.room = 1;
    listen(12);
    expect(sounds['alive']).toEqual([]);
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

describe('the sound of the game', () => {
  afterEach(() => vi.unstubAllGlobals());
  const setUp = () => {
    const audio = Object.assign(context(), {
      state: 'suspended', playbackStats: { underrunDuration: 0 }, onstatechange: () => {},
      resume: vi.fn(async () => void (audio.state = 'running')),
      suspend: vi.fn(async () => void (audio.state = 'suspended')),
    }) as unknown as { state: string; playbackStats: { underrunDuration: number }; onstatechange(): void; resume: Mock; suspend: Mock };
    vi.stubGlobal('AudioContext', function () { return audio; });
    vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
    const player = new SoundPlayer();
    player.wake();
    return { audio, player };
  };

  it('goes on by itself when something else has stopped it, and stays off while you are away', () => {
    const { audio, player } = setUp();
    expect(audio.state).toBe('running');
    audio.state = 'interrupted';
    audio.onstatechange();
    expect(audio.state).toBe('running');
    player.sleep();
    audio.onstatechange();
    expect(audio.state).toBe('suspended');
    player.wake();
    expect(audio.state).toBe('running');
  });

  it('gets thinner on a computer that does not keep up, and is never silent', () => {
    const { audio, player } = setUp();
    const room = () => player['sounds']!.room;
    const play = (seconds: number, lost: number) => {
      for (let t = 0; t < seconds; t += 0.1) {
        audio.playbackStats.underrunDuration += lost * 0.1;
        player.playMusic({ theme: null, heat: 0, muffled: 0 }, 0.1);
      }
    };
    play(10, 0.001);
    expect(room()).toBe(1);
    play(3, 0.2);
    expect(room()).toBeLessThan(0.75);
    play(60, 0.5);
    expect(room()).toBeGreaterThan(0.3);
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
  const themes = [...WEAPON_KINDS, 'conductor', 'hive', 'menu'] as const;

  it('is something else for every gun, over the same bed', () => {
    for (const kind of WEAPON_KINDS) {
      const { bed, ...others } = levels(kind, 0);
      expect(bed).toBe(1);
      expect(Object.entries(others).filter(([, level]) => level > 0).map(([name]) => name)).toEqual([kind]);
    }
  });

  it.each(themes)('of %s grows with the danger, and never gets quieter', (theme) => {
    const loud = [0, 0.2, 0.4, 0.6, 0.8, 1].map((heat) => levels(theme, heat));
    for (const [i, now] of loud.entries()) {
      for (const [name, level] of Object.entries(now) as [LayerName, number][]) {
        expect(level).toBeGreaterThanOrEqual(i > 0 ? loud[i - 1]![name]! : 0);
        expect(level).toBeLessThanOrEqual(1);
      }
    }
    if (theme !== 'menu') expect(loud[5]!.danger).toBeGreaterThan(0.4);
  });

  it('has a recording for every layer, long enough for its loop', () => {
    for (const name of [...LAYERS, 'arrives'] as const) {
      const file = readFileSync(`public${fileOf(name)}`);
      expect(file.length, name).toBeLessThan(900_000);
      // One MP3 frame holds 1152 samples. The first one says how many there are.
      const info = Math.max(file.indexOf('Xing'), file.indexOf('Info'));
      const seconds = (file.readUInt32BE(info + 8) * 1152) / 32000;
      if (name !== 'arrives') expect(seconds, name).toBeGreaterThan(longOf(name) + 2 * LEAD);
    }
  });

  /** Everything that was started, with the time and the place in its recording. */
  const setUp = () => {
    const audio = context() as unknown as { currentTime: number; createBufferSource(): Record<string, unknown> };
    const started: { name: string; at: number; from: number; stopped: boolean }[] = [];
    audio.createBufferSource = () => {
      const source = {
        buffer: null as unknown as { name: string }, connect: (to: unknown) => to, disconnect: () => {},
        start(at: number, from = 0) { started.push(Object.assign(source, { name: source.buffer.name, at, from, stopped: false })); },
        stop() { (source as unknown as { stopped: boolean }).stopped = true; },
      };
      return source;
    };
    const loads: string[] = [];
    const music = new Music(audio as unknown as BaseAudioContext, undefined, async (name) => {
      loads.push(name);
      if (name === 'pistol') throw new Error('gone');
      return { name } as unknown as AudioBuffer;
    });
    const play = (theme: ThemeName | null, seconds: number, heat = 0) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        audio.currentTime += 1 / 60;
        music.update({ theme, heat, muffled: 0 }, 1 / 60);
      }
    };
    return { music, play, started, loads, playing: () => started.filter((s) => !s.stopped).map((s) => s.name).sort() };
  };

  it('changes with what you hold, without losing the beat', async () => {
    const { music, play, started, playing } = setUp();
    await music.ready();
    play('sniper', 7.3);
    expect(playing()).toEqual(['bed', 'sniper']);
    play('blaster', 10, 1);
    expect(playing()).toEqual(['bed', 'blaster', 'danger', 'tension']);
    const [bed] = started;
    for (const { name, at, from } of started) expect((((at - bed!.at) % longOf(name as LayerName)) + LEAD - from) % BAR, name).toBeCloseTo(0, 6);
    play('blaster', 25, 0);
    expect(playing()).toEqual(['bed', 'blaster']);
  });

  it('ignores a weapon you only pass by', async () => {
    const { music, play, started } = setUp();
    await music.ready();
    play('sniper', 3);
    play('blaster', 0.2);
    play('sniper', 3);
    expect(started.map((s) => s.name)).toEqual(['bed', 'sniper']);
  });

  it('announces a master once, and falls silent when you die', async () => {
    const { music, play, started, playing } = setUp();
    await music.ready();
    play('sniper', 3);
    play('conductor', 6);
    expect(started.filter((s) => s.name === 'arrives')).toHaveLength(1);
    expect(started.at(-1)!.from).toBeCloseTo(LEAD, 6);
    play(null, 4);
    expect(playing()).toEqual(['arrives']);
  });

  it('loads what is needed first, and plays on if a recording is missing', async () => {
    const { music, play, loads, playing } = setUp();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    play('menu', 0.1);
    expect(loads).toEqual(['menu']);
    await music.ready();
    expect(loads).toEqual([...LAYERS, 'arrives']);
    play('pistol', 5);
    expect(playing()).toEqual(['bed']);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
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
