import { WEAPONS, WEAPON_KINDS, type WeaponKind } from '../config/weapons';
import { Ambience } from './ambience';
import { makeShot } from './gunshots';
import { AS_LOUD, cutShort, makeHall } from './hall';
import { slowly } from './slowly';
import { Music, type MusicState } from './music';
import type { Mark } from '../player/reload';
import { speakers } from './speakers';
import { breaths, locked, type Breath } from './voices';
import { BLOW, EXPRESS, POISON, STRIKES, WHIRL, type AttackKind, type Floor, type PowerKind, type ZombieKind } from '../config/tuning';

/** A sound that starts at once and dies away. Times in seconds, `pan` from -1 (left) to 1 (right). */
interface Shape {
  gain: number;
  attack?: number;
  decay: number;
  /** Seconds from now. */
  delay?: number;
  pan?: number;
  /** How much of it echoes through the hall. */
  hall?: number;
  /** Goes through this instead of straight to your ears. */
  into?: AudioNode;
}
interface Hiss extends Shape {
  filter: BiquadFilterType;
  freq: number;
  to?: number;
  q?: number;
}
interface Tone extends Shape {
  wave?: OscillatorType;
  freq: number;
  to?: number;
  /** Seconds the pitch takes to get there. The whole sound if left out. */
  glide?: number;
}

/** Ringing of the walkway's steel plates, and of heavier metal. */
const PLATE = [317, 541, 823, 1290, 1873];
const HEAVY_METAL = [142, 263, 417, 733, 1183, 1920];
/** The laser rifle fires several bolts for each letter. */
const BOLTS = WEAPONS.blaster.shot;
/** So many voices scream while the train goes by. */
const SCREAMS = 30;
/**
 * A part of a sound that begins later than this is only made shortly before: whatever waits costs the computer nearly as
 * much as what is heard. Long enough for a picture that takes its time. So many parts are made between two pictures.
 */
const AHEAD = 0.35;
const AT_ONCE = 8;
/** What could not be made in time is left out. */
const TOO_LATE = 0.25;
/** Seconds of sound missing within one second that are too many, and how thin the crowd gets at most. */
const MISSED = 0.03;
const LEAST_ROOM = 0.35;
const SMALL = { cores: 4, room: 0.65 } as const;
/** So many parts can be heard at the same time. When there are more, the quiet ones are left out: nobody would hear them. */
const CROWDED = { from: 90, quiet: 0.13, full: 170 } as const;
/** A voice is as much work as so many simple parts. */
const VOICE = 6;
/** So many different bangs per gun, so that no two shots in a row are the same. */
const TAKES = 3;
/** How loud each gun is, and how much of it comes back from the walls. */
const LOUD: Readonly<Record<WeaponKind, { near: number; hall: number }>> = {
  sniper: { near: 1.12, hall: 1.45 },
  blaster: { near: 0.76, hall: 0.95 },
  pistol: { near: 1.08, hall: 1.5 },
};
/** Everything else steps back for a moment when a shot is fired, as your ears do. */
const DUCK = { to: 0.7, down: 0.008, up: 0.16 } as const;
/** When a master is about to appear, music and station step back this far. Never to silence: that sounds like a mistake. */
const HUSH = 0.32;

/**
 * Every sound is made here from noise and tones, so there is nothing to download.
 * Works on any audio context, which lets tests play it into a buffer.
 */
export class Sounds {
  private readonly out: GainNode;
  private readonly muffle: BiquadFilterNode;
  private readonly hall: GainNode;
  private readonly noise: AudioBuffer;
  private readonly breath: GainNode;
  private readonly breathTone: BiquadFilterNode;
  private readonly growl: WaveShaperNode;
  /** Shots go around the compressor, which would press them flat. */
  private readonly bang: GainNode;
  private readonly bangHall: GainNode;
  private readonly bangMuffle: BiquadFilterNode;
  private readonly takes: Readonly<Record<WeaponKind, readonly AudioBuffer[]>>;
  /** What steps back when a shot is fired. Music and ambience go in through `behind`, which can be hushed as well. */
  private readonly rest: GainNode;
  private readonly distant: GainNode;
  readonly behind: GainNode;
  readonly ambience: Ambience;
  private take = 0;
  /** Your ears close up a little with every shot, and open again in the next second. */
  private deaf = 0;
  private lastShot = 0;
  private beatIn = 0;
  private lastBreath = 0;
  /** Parts of sounds that are still to be made, in the order they are heard. */
  private readonly later: { readonly at: number; readonly make: (delay: number) => void }[] = [];
  /** When each part that can be heard now, or soon, will have died away. */
  private alive: number[] = [];
  /** 1 is everything. Less on a computer that can't keep up: fewer parts at the same time. */
  room = 1;

  constructor(private readonly context: BaseAudioContext, private readonly random: () => number = Math.random, to: AudioNode = context.destination) {
    const c = context;
    this.out = c.createGain();
    const limit = c.createDynamicsCompressor();
    limit.threshold.value = -14;
    limit.ratio.value = 8;
    limit.attack.value = 0.002;
    limit.release.value = 0.16;
    this.muffle = slowly(c.createBiquadFilter());
    this.muffle.type = 'lowpass';
    this.muffle.frequency.value = 20000;
    this.rest = c.createGain();
    this.rest.gain.value = 1;
    this.muffle.connect(limit).connect(this.rest).connect(this.out).connect(to);
    this.distant = c.createGain();
    this.distant.gain.value = 1;
    this.behind = c.createGain();
    this.behind.gain.value = 1;
    this.behind.connect(this.distant).connect(to);

    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = random() * 2 - 1;

    const hall = makeHall(c.sampleRate, random);
    const walls = this.buffer(...hall);
    // Only a gun is loud enough to hear the very end of the echo. For everything else it is cut short, which saves a lot of work.
    const near = this.buffer(...cutShort(hall, c.sampleRate));
    const echo = c.createConvolver();
    echo.buffer = near;
    this.hall = c.createGain();
    this.hall.gain.value = AS_LOUD;
    this.hall.connect(echo).connect(this.muffle);
    this.ambience = new Ambience(c, near, this.noise, random, this.behind);

    this.bangMuffle = slowly(c.createBiquadFilter());
    this.bangMuffle.type = 'lowpass';
    this.bangMuffle.frequency.value = 20000;
    this.bangMuffle.connect(this.out);
    this.bang = c.createGain();
    this.bang.connect(this.bangMuffle);
    // The echoes keep their true strength next to the bang itself. With fast typing they are held back before they pile up.
    const bangEcho = c.createConvolver();
    bangEcho.normalize = false;
    bangEcho.buffer = walls;
    const hold = c.createDynamicsCompressor();
    hold.threshold.value = -15;
    hold.knee.value = 12;
    hold.ratio.value = 5;
    hold.attack.value = 0.012;
    hold.release.value = 0.22;
    this.bangHall = c.createGain();
    this.bangHall.connect(bangEcho).connect(hold).connect(this.bangMuffle);
    this.takes = Object.fromEntries(WEAPON_KINDS.map((kind) => [kind, Array.from({ length: TAKES }, () => this.buffer(makeShot(kind, c.sampleRate, random)))])) as Record<WeaponKind, AudioBuffer[]>;

    this.growl = c.createWaveShaper();
    this.growl.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 4));
    this.growl.connect(this.muffle);
    this.growl.connect(this.hall);

    // Breathing is one endless hiss that is turned up and down.
    this.breath = c.createGain();
    this.breath.gain.value = 0;
    this.breathTone = slowly(c.createBiquadFilter());
    this.breathTone.type = 'bandpass';
    this.breathTone.frequency.value = 900;
    this.breathTone.Q.value = 0.9;
    this.loop().connect(this.breathTone).connect(this.breath).connect(this.muffle);
  }

  set volume(value: number) {
    this.out.gain.setTargetAtTime(value * value, this.context.currentTime, 0.03);
  }

  /** Music and station step back for so many seconds. What they do to you is heard as always. */
  hush(seconds: number): void {
    const { gain } = this.behind;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(HUSH, now, 0.14);
    gain.setTargetAtTime(1, now + seconds, 0.4);
  }

  /** One of them, somewhere in the station. `far` is in metres: from a distance only the deep tones and the echo arrive. */
  voice(kind: ZombieKind, pan: number, far: number): void {
    const near = 1 / (1 + Math.max(0, far) / 5.5);
    // Loud enough to be heard over the music.
    const over = 1.55;
    for (const breath of breaths(kind, this.random)) this.breathe({ ...breath, gain: breath.gain * over }, pan, near);
    const g = (0.25 + 0.75 * near) * over;
    if (kind === 'spitter') {
      for (let i = 0; i < 9; i++) this.tone({ freq: 130 + this.random() * 130, to: 330 + this.random() * 90, glide: 0.05, gain: 0.15 * g, attack: 0.008, decay: 0.05, delay: i * 0.1 + this.random() * 0.05, pan, hall: 0.5 });
    } else if (kind === 'crawler') {
      // Nails over tiles.
      for (let i = 0; i < 7; i++) this.hiss({ filter: 'bandpass', freq: 2100 + this.random() * 900, to: 1300, q: 2.4, gain: 0.2 * g, attack: 0.02, decay: 0.06, delay: 0.1 + i * 0.075 + this.random() * 0.02, pan, hall: 0.5 });
    } else if (kind === 'armoured') {
      for (let i = 0; i < 4; i++) this.tone({ wave: 'triangle', freq: HEAVY_METAL[i + 1]! * 2.2, gain: 0.05 * g, attack: 0.001, decay: 0.09, delay: 0.15 + i * 0.16 + this.random() * 0.06, pan, hall: 0.6 });
    } else if (kind === 'conductor') {
      // The chain of its lamp.
      for (let i = 0; i < 6; i++) this.tone({ freq: PLATE[i % 5]! * 3.3, gain: 0.05 * g, attack: 0.001, decay: 0.12, delay: 0.2 + i * 0.13 + this.random() * 0.07, pan, hall: 0.8 });
    }
  }

  /** The numbers of the results appear: the score first, then line after line. */
  tally(line: number): void {
    if (line === 0) {
      this.tone({ freq: 68, to: 34, gain: 0.7, attack: 0.003, decay: 0.45, hall: 0.7 });
      this.hiss({ filter: 'lowpass', freq: 900, to: 200, gain: 0.3, attack: 0.002, decay: 0.2, hall: 0.6 });
      return;
    }
    this.flap(0, 1);
  }

  /** A departure board turns its letters over. */
  board(): void {
    for (let i = 0; i < 46; i++) this.flap(0.02 + 1.35 * (i / 46) ** 1.5 + this.random() * 0.03, 0.6 - 0.007 * i);
  }

  /** You go through a menu, or choose something. */
  menu(chosen: boolean): void {
    if (chosen) {
      this.tone({ freq: 150, to: 74, gain: 0.6, attack: 0.001, decay: 0.09, hall: 0.4 });
      this.hiss({ filter: 'bandpass', freq: 1900, q: 1.2, gain: 0.5, attack: 0.001, decay: 0.035, hall: 0.5 });
    } else this.hiss({ filter: 'bandpass', freq: 2700, q: 2.2, gain: 0.26, attack: 0.001, decay: 0.018, hall: 0.25 });
  }

  /** One of the player's feet comes down. */
  step(floor: Floor, force: number, x: number): void {
    const pan = x * 0.06;
    const g = 0.16 + 0.34 * force;
    const vary = 0.92 + this.random() * 0.16;
    this.tone({ freq: 104 * vary, to: 52, gain: g * 0.9, decay: 0.11, pan });
    if (floor === 'metal') {
      this.hiss({ filter: 'bandpass', freq: 2300 * vary, q: 0.8, gain: g * 0.45, decay: 0.035, pan, hall: 0.4 });
      PLATE.forEach((freq, i) => this.tone({ freq: freq * vary * (1 + (this.random() - 0.5) * 0.02), gain: (g * 0.17) / (1 + i * 0.5), attack: 0.001, decay: 0.3 - i * 0.045, pan, hall: 0.5 }));
      return;
    }
    this.hiss({ filter: 'bandpass', freq: 750, to: 2600 * vary, q: 0.7, gain: g * 0.8, attack: 0.008, decay: 0.17, pan, hall: 0.35 });
    this.hiss({ filter: 'highpass', freq: 3800, gain: g * 0.22, attack: 0.02, decay: 0.22, delay: 0.03, pan, hall: 0.3 });
    for (let i = 0; i < 4; i++) this.drop(0.05 + this.random() * 0.24, g * 0.12, pan);
  }

  /** A heavy zombie puts its foot down. */
  stomp(force: number, pan: number): void {
    this.tone({ freq: 74, to: 31, gain: 0.85 * force, attack: 0.004, decay: 0.34, pan, hall: 0.5 });
    this.hiss({ filter: 'lowpass', freq: 480, to: 120, gain: 0.5 * force, decay: 0.2, pan, hall: 0.6 });
  }

  /** `progress` is 0 for the first letter of a word and 1 for the last. Each letter is a shade harder and higher. */
  shot(weapon: WeaponKind, progress: number, final: boolean, pan: number): void {
    const { currentTime: now } = this.context;
    this.deaf *= Math.exp((this.lastShot - now) / 0.5);
    this.lastShot = now;
    const power = final ? 1.18 / (1 + 0.08 * this.deaf) : (0.86 + 0.12 * progress) / (1 + 0.24 * this.deaf);
    this.deaf++;
    const pitch = final ? 0.93 : 0.98 + 0.05 * progress;
    if (weapon === 'blaster') for (let i = 0; i < BOLTS.burst; i++) this.fire(weapon, power * (1 - i * 0.14), pitch * (1 - i * 0.03), i * BOLTS.every);
    else this.fire(weapon, power, pitch, 0);
    for (const { gain } of [this.rest, this.distant]) {
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(DUCK.to, now, DUCK.down);
      gain.setTargetAtTime(1, now + 0.09, DUCK.up);
    }
    if (weapon === 'sniper') this.rail(final, pan);
    else if (weapon === 'blaster') this.discharge(final, pan);
    else this.cartridge(pan);
    if (!final) return;
    // The last shot of a word rolls away through the tunnel.
    const deep = weapon === 'sniper' ? 1 : weapon === 'pistol' ? 0.75 : 0.65;
    this.tone({ freq: 74, to: 25, gain: 0.95 * deep, attack: 0.003, decay: 0.7 * deep, hall: 0.7 });
    this.hiss({ filter: 'lowpass', freq: 560, to: 90, gain: 0.5 * deep, attack: 0.06, decay: 1.2, delay: 0.14, pan: -pan, hall: 1 });
  }

  /** Plays one of the ready made bangs, `delay` seconds from now, and sends it through the hall. */
  private fire(weapon: WeaponKind, power: number, pitch: number, delay: number): void {
    const c = this.context;
    const { near, hall } = LOUD[weapon];
    const source = c.createBufferSource();
    // Never the same one twice in a row.
    this.take = (this.take + 1 + Math.floor(this.random() * (TAKES - 1))) % TAKES;
    source.buffer = this.takes[weapon][this.take]!;
    source.playbackRate.value = pitch * (0.98 + this.random() * 0.04);
    for (const [to, gain] of [[this.bang, near], [this.bangHall, hall]] as const) {
      const level = c.createGain();
      level.gain.value = gain * power;
      source.connect(level).connect(to);
    }
    source.start(c.currentTime + delay);
  }

  /** The sniper rifle: its coils whistle after the shot, then the bolt moves. */
  private rail(final: boolean, pan: number): void {
    this.hiss({ filter: 'bandpass', freq: 5000, to: 2300, q: 1.2, gain: 0.08, attack: 0.03, decay: final ? 0.6 : 0.24, delay: 0.05, pan, hall: 0.3 });
    this.tone({ freq: 1240, gain: 0.06, attack: 0.001, decay: 0.03, delay: 0.115 });
    this.hiss({ filter: 'highpass', freq: 4200, gain: 0.12, attack: 0.001, decay: 0.018, delay: 0.115 });
  }

  /** The laser rifle: what it hits sizzles, and the coil charges up again. */
  private discharge(final: boolean, pan: number): void {
    this.tone({ freq: 620, to: 1500, gain: 0.035, attack: 0.05, decay: 0.12, delay: 0.18 });
    this.hiss({ filter: 'bandpass', freq: 4600, to: 2200, q: 1.2, gain: final ? 0.13 : 0.08, attack: 0.02, decay: final ? 0.6 : 0.24, delay: 0.06, pan, hall: 0.3 });
  }

  /** The pistol: the bullet goes in, and brass rings on the steel floor. */
  private cartridge(pan: number): void {
    this.tone({ freq: 140, to: 58, gain: 0.34, attack: 0.001, decay: 0.07, delay: 0.04, pan });
    this.hiss({ filter: 'bandpass', freq: 1300, to: 420, q: 1.5, gain: 0.34, attack: 0.001, decay: 0.06, delay: 0.04, pan, hall: 0.3 });
    let delay = 0.42 + this.random() * 0.08;
    const pitch = 4300 + this.random() * 900;
    for (const share of [1, 0.55, 0.3]) {
      for (const [times, part] of [[1, 1], [1.52, 0.6], [2.31, 0.35]] as const) this.tone({ freq: pitch * times, gain: 0.05 * share * part, attack: 0.0006, decay: 0.09, delay, pan: 0.5, hall: 0.5 });
      delay += 0.05 + 0.1 * share * (0.8 + this.random() * 0.4);
    }
  }

  /** Every part of a reload has its own sound: heavy steel, a hissing machine, or a light pistol. */
  reload(weapon: WeaponKind, step: Mark): void {
    if (weapon === 'sniper') this.reloadSniper(step);
    else if (weapon === 'blaster') this.reloadLaser(step);
    else this.reloadPistol(step);
  }

  private reloadSniper(step: Mark): void {
    const pan = -0.1;
    if (step === 'release') {
      this.hiss({ filter: 'highpass', freq: 2900, gain: 0.26, attack: 0.001, decay: 0.016, pan, hall: 0.25 });
      this.tone({ wave: 'triangle', freq: 1150, to: 860, gain: 0.12, attack: 0.001, decay: 0.035, pan, hall: 0.3 });
    } else if (step === 'out') {
      // A big box drags along the walls of the well. Later it lands on the concrete.
      this.hiss({ filter: 'bandpass', freq: 620, to: 1500, q: 1.2, gain: 0.34, attack: 0.05, decay: 0.12, pan });
      this.tone({ freq: 210, to: 120, gain: 0.22, attack: 0.004, decay: 0.09, pan });
      for (const [delay, gain] of [[0.86, 0.2], [1.02, 0.09], [1.1, 0.05]] as const) {
        this.tone({ wave: 'triangle', freq: 470, to: 330, gain, attack: 0.001, decay: 0.07, delay, pan: -0.35, hall: 0.6 });
        this.hiss({ filter: 'bandpass', freq: 1500, q: 0.9, gain: gain * 0.9, attack: 0.001, decay: 0.03, delay, pan: -0.35, hall: 0.6 });
      }
    } else if (step === 'in') {
      // Pushed home with the flat of the hand, and then the catch.
      this.tone({ freq: 104, to: 44, gain: 0.8, attack: 0.001, decay: 0.13, pan, hall: 0.3 });
      this.hiss({ filter: 'bandpass', freq: 1250, q: 0.9, gain: 0.62, attack: 0.001, decay: 0.05, pan, hall: 0.4 });
      this.hiss({ filter: 'highpass', freq: 3100, gain: 0.36, attack: 0.0006, decay: 0.022, delay: 0.045, pan, hall: 0.4 });
      this.tone({ wave: 'triangle', freq: 890, to: 620, gain: 0.2, attack: 0.0006, decay: 0.06, delay: 0.045, pan, hall: 0.45 });
    } else if (step === 'back') {
      this.hiss({ filter: 'bandpass', freq: 1300, to: 2500, q: 1.1, gain: 0.4, attack: 0.03, decay: 0.05, pan: 0 });
      this.hiss({ filter: 'bandpass', freq: 2300, q: 0.9, gain: 0.5, attack: 0.0006, decay: 0.03, delay: 0.02, hall: 0.4 });
      this.tone({ wave: 'triangle', freq: 540, to: 360, gain: 0.24, attack: 0.0006, decay: 0.06, delay: 0.02, hall: 0.45 });
    } else if (step === 'forward') {
      this.hiss({ filter: 'bandpass', freq: 2500, to: 1100, q: 1.1, gain: 0.36, attack: 0.004, decay: 0.05 });
      this.tone({ freq: 165, to: 72, gain: 0.55, attack: 0.001, decay: 0.08, delay: 0.012, hall: 0.3 });
      // The handle goes down and locks.
      this.hiss({ filter: 'highpass', freq: 3300, gain: 0.34, attack: 0.0006, decay: 0.018, delay: 0.08, hall: 0.35 });
      this.tone({ wave: 'triangle', freq: 1020, to: 760, gain: 0.15, attack: 0.0006, decay: 0.05, delay: 0.08, hall: 0.4 });
    }
  }

  private reloadLaser(step: Mark): void {
    const pan = -0.12;
    if (step === 'release') {
      this.hiss({ filter: 'highpass', freq: 3600, gain: 0.24, attack: 0.0006, decay: 0.012, pan });
      this.tone({ freq: 240, to: 130, gain: 0.32, attack: 0.001, decay: 0.05, pan });
    } else if (step === 'out') {
      // Pressure throws the cell out, the lid flies open, and the machine dies down.
      this.hiss({ filter: 'highpass', freq: 2600, to: 1100, gain: 0.44, attack: 0.003, decay: 0.55, pan, hall: 0.4 });
      this.tone({ freq: 190, to: 60, gain: 0.55, attack: 0.001, decay: 0.12, pan, hall: 0.3 });
      this.hiss({ filter: 'bandpass', freq: 1900, q: 1, gain: 0.34, attack: 0.0006, decay: 0.03, delay: 0.12, pan: 0.05, hall: 0.35 });
      this.tone({ wave: 'triangle', freq: 640, to: 52, gain: 0.13, attack: 0.004, decay: 0.55, pan, hall: 0.35 });
      for (const [delay, gain] of [[0.92, 0.13], [1.06, 0.07], [1.14, 0.04]] as const) this.tone({ wave: 'triangle', freq: 1320, to: 1130, gain, attack: 0.001, decay: 0.1, delay, pan: -0.45, hall: 0.65 });
    } else if (step === 'in') {
      this.tone({ freq: 138, to: 58, gain: 0.62, attack: 0.001, decay: 0.1, pan, hall: 0.25 });
      this.hiss({ filter: 'bandpass', freq: 1700, q: 1, gain: 0.46, attack: 0.001, decay: 0.035, pan, hall: 0.3 });
      // The contacts find each other, and the light turns green.
      this.hiss({ filter: 'highpass', freq: 5200, gain: 0.12, attack: 0.004, decay: 0.09, delay: 0.03, pan });
      this.tone({ freq: 1318, gain: 0.07, attack: 0.004, decay: 0.05, delay: 0.14, pan, hall: 0.35 });
      this.tone({ freq: 1760, gain: 0.08, attack: 0.004, decay: 0.1, delay: 0.22, pan, hall: 0.4 });
    } else if (step === 'reset') {
      this.hiss({ filter: 'highpass', freq: 3900, gain: 0.26, attack: 0.0006, decay: 0.012, pan });
      this.tone({ freq: 300, to: 190, gain: 0.26, attack: 0.001, decay: 0.035, pan });
      // Lenses glide out and back, the lid falls shut, and the hum climbs until it is full.
      this.tone({ wave: 'sawtooth', freq: 210, to: 520, gain: 0.03, attack: 0.04, decay: 0.16, delay: 0.04, pan });
      this.tone({ wave: 'sawtooth', freq: 500, to: 240, gain: 0.03, attack: 0.04, decay: 0.16, delay: 0.24, pan });
      this.hiss({ filter: 'bandpass', freq: 1500, q: 1, gain: 0.36, attack: 0.0006, decay: 0.035, delay: 0.14, pan: 0.05, hall: 0.35 });
      this.tone({ wave: 'triangle', freq: 150, to: 1240, gain: 0.13, attack: 0.42, decay: 0.2, delay: 0.05, hall: 0.4 });
      this.tone({ freq: 2093, gain: 0.05, attack: 0.004, decay: 0.3, delay: 0.62, hall: 0.55 });
    }
  }

  private reloadPistol(step: Mark): void {
    const pan = -0.05;
    if (step === 'release') {
      this.hiss({ filter: 'highpass', freq: 3800, gain: 0.3, attack: 0.0006, decay: 0.012, pan, hall: 0.2 });
      this.tone({ wave: 'triangle', freq: 1700, to: 1300, gain: 0.08, attack: 0.0006, decay: 0.025, pan });
    } else if (step === 'out') {
      this.hiss({ filter: 'bandpass', freq: 1300, to: 2700, q: 1.3, gain: 0.26, attack: 0.02, decay: 0.05, pan });
      for (const [delay, gain] of [[0.5, 0.12], [0.6, 0.06], [0.66, 0.035]] as const) {
        this.tone({ wave: 'triangle', freq: 1040, to: 860, gain, attack: 0.001, decay: 0.05, delay, pan: -0.2, hall: 0.6 });
        this.hiss({ filter: 'bandpass', freq: 2600, q: 1, gain, attack: 0.001, decay: 0.02, delay, pan: -0.2, hall: 0.6 });
      }
    } else if (step === 'in') {
      // One slap, one click. Nothing else to do: it is ready.
      this.tone({ freq: 220, to: 92, gain: 0.52, attack: 0.001, decay: 0.06, pan, hall: 0.25 });
      this.hiss({ filter: 'bandpass', freq: 2200, q: 0.9, gain: 0.5, attack: 0.0006, decay: 0.028, pan, hall: 0.35 });
      this.hiss({ filter: 'highpass', freq: 4300, gain: 0.32, attack: 0.0006, decay: 0.013, delay: 0.035, pan, hall: 0.35 });
      this.tone({ wave: 'triangle', freq: 1480, to: 1150, gain: 0.1, attack: 0.0006, decay: 0.035, delay: 0.035, pan, hall: 0.35 });
    }
  }

  /** A new level: the old loudspeakers of the station crackle, and something heavy answers from the tunnel. */
  levelBegins(): void {
    this.hiss({ filter: 'bandpass', freq: 2400, q: 0.6, gain: 0.07, attack: 0.05, decay: 0.7, hall: 0.4 });
    for (const [delay, freq] of [[0.08, 659], [0.5, 523]] as const) {
      this.tone({ freq, to: freq * 0.985, gain: 0.1, attack: 0.006, decay: 0.7, delay, hall: 0.8 });
      this.tone({ freq: freq * 2.01, gain: 0.025, attack: 0.004, decay: 0.35, delay, hall: 0.8 });
    }
    this.tone({ freq: 62, to: 38, gain: 0.7, attack: 0.02, decay: 1.5, delay: 0.95, hall: 0.8 });
    this.hiss({ filter: 'lowpass', freq: 420, to: 90, gain: 0.5, attack: 0.02, decay: 1.2, delay: 0.95, hall: 0.8 });
  }

  /** The last one of a level is dead: three notes upwards, and quiet. */
  levelCleared(): void {
    for (const [i, freq] of [392, 523, 659].entries()) {
      this.tone({ freq, gain: 0.1, attack: 0.008, decay: 0.8, delay: 0.25 + i * 0.17, hall: 0.8 });
      this.tone({ wave: 'triangle', freq: freq / 2, gain: 0.05, attack: 0.02, decay: 0.7, delay: 0.25 + i * 0.17, hall: 0.6 });
    }
  }

  /** You put one weapon away and draw another. */
  draw(weapon: WeaponKind): void {
    this.hiss({ filter: 'bandpass', freq: 1300, to: 600, q: 0.7, gain: 0.2, attack: 0.03, decay: 0.09 });
    const heavy = weapon === 'sniper';
    // Handle into glove, then a catch that snaps shut.
    this.tone({ freq: heavy ? 120 : 190, to: heavy ? 60 : 110, gain: 0.4, attack: 0.002, decay: 0.08, delay: 0.16 });
    for (const [delay, freq] of heavy ? [[0.24, 900], [0.36, 1300]] as const : [[0.2, 1500]] as const) {
      this.hiss({ filter: 'highpass', freq: 3000, gain: 0.26, attack: 0.001, decay: 0.022, delay, hall: 0.3 });
      this.tone({ freq, to: freq * 0.8, gain: 0.1, attack: 0.001, decay: 0.045, delay, hall: 0.3 });
    }
    if (weapon === 'blaster') this.tone({ wave: 'triangle', freq: 180, to: 900, gain: 0.07, attack: 0.05, decay: 0.3, delay: 0.2, hall: 0.4 });
  }

  /** The gun comes up to your cheek, or goes down again: cloth, and a click. */
  scope(up: boolean): void {
    this.hiss({ filter: 'bandpass', freq: up ? 900 : 1500, to: up ? 1900 : 700, q: 0.7, gain: 0.16, attack: 0.05, decay: 0.12 });
    this.hiss({ filter: 'highpass', freq: 3400, gain: 0.16, attack: 0.001, decay: 0.014, delay: up ? 0.17 : 0.02 });
    this.tone({ freq: up ? 1450 : 1100, gain: 0.05, attack: 0.001, decay: 0.03, delay: up ? 0.17 : 0.02 });
  }

  /** A key while the gun is still open: a dry little click, so you know it was heard. */
  notReady(): void {
    this.hiss({ filter: 'bandpass', freq: 3100, q: 2, gain: 0.16, attack: 0.001, decay: 0.014 });
    this.tone({ freq: 640, to: 420, gain: 0.05, attack: 0.001, decay: 0.03 });
  }

  /** A wrong letter: the gun sparks and clicks. */
  misfire(): void {
    this.hiss({ filter: 'highpass', freq: 2500, gain: 0.3, attack: 0.001, decay: 0.018 });
    this.hiss({ filter: 'highpass', freq: 3600, gain: 0.2, attack: 0.001, decay: 0.03, delay: 0.045 });
    this.tone({ wave: 'square', freq: 118, to: 84, gain: 0.11, attack: 0.001, decay: 0.085 });
    this.tone({ freq: 210, to: 120, gain: 0.25, attack: 0.001, decay: 0.05 });
  }

  /** An attack is announced: time to get out of the way, or to raise the shield. */
  warning(kind: AttackKind, pan: number, slower = 1): void {
    if (kind === 'spit') {
      // Something thick bubbling up a throat.
      for (let i = 0; i < 19; i++) {
        const delay = (i * 0.095 + this.random() * 0.04) * slower;
        this.tone({ freq: 120 + i * 9 + this.random() * 60, to: 300 + i * 14, glide: 0.06, gain: 0.1 + i * 0.012, attack: 0.012, decay: 0.09, delay, pan, hall: 0.4 });
      }
      this.hiss({ filter: 'bandpass', freq: 380, to: 900, q: 2.5, gain: 0.3, attack: 1.5 * slower, decay: 0.35, pan, hall: 0.4 });
    } else if (kind === 'lunge') {
      this.roar(1.35, 74, 0.62, pan);
      this.hiss({ filter: 'bandpass', freq: 620, to: 420, q: 1.6, gain: 0.42, attack: 0.25, decay: 1.1, pan, hall: 0.7 });
    } else {
      // The lamp whirls round, faster and faster.
      const { from, faster } = WHIRL;
      for (let i = 0; i < 5; i++) {
        // It passes in front of him with every half turn.
        const delay = ((Math.sqrt(from * from + 2 * faster * Math.PI * (i + 0.6)) - from) / faster) * slower;
        this.hiss({ filter: 'bandpass', freq: 300 + i * 70, to: 900 + i * 160, q: 1.4, gain: 0.32 + i * 0.05, attack: 0.09, decay: 0.16, delay, pan: Math.sin(i * 2.2) * 0.6, hall: 0.3 });
        this.tone({ freq: HEAVY_METAL[i % 6]! * 3.1, gain: 0.05, attack: 0.001, decay: 0.2, delay: delay + 0.05, pan, hall: 0.6 });
      }
    }
  }

  /** The attack comes down next to you, or on you. */
  land(kind: AttackKind, pan: number): void {
    if (kind === 'spit') {
      this.hiss({ filter: 'lowpass', freq: 1800, to: 260, gain: 0.7, attack: 0.002, decay: 0.16, pan, hall: 0.3 });
      this.hiss({ filter: 'highpass', freq: 4200, gain: 0.2, attack: 0.04, decay: 1.5, delay: 0.05, pan });
      for (let i = 0; i < 6; i++) this.drop(0.04 + this.random() * 0.35, 0.09, pan);
      return;
    }
    this.tone({ freq: 88, to: 30, gain: 0.95, attack: 0.002, decay: 0.4, pan, hall: 0.4 });
    this.hiss({ filter: 'lowpass', freq: 2400, to: 180, gain: 0.7, attack: 0.001, decay: 0.22, pan, hall: 0.5 });
    HEAVY_METAL.forEach((freq, i) => this.tone({ freq: freq * (1 + this.random() * 0.03), gain: (kind === 'swing' ? 0.2 : 0.09) / (1 + i * 0.35), attack: 0.001, decay: 0.8 - i * 0.09, pan, hall: 0.8 }));
    for (let i = 0; i < 5; i++) this.hiss({ filter: 'bandpass', freq: 900 + this.random() * 1800, q: 3, gain: 0.2, attack: 0.001, decay: 0.03, delay: 0.05 + this.random() * 0.3, pan, hall: 0.3 });
  }

  /** One of The Hive's bodies brings up a lump of poison, and hurls it. */
  retch(delay: number, pan: number, slower = 1): void {
    const p = 88 + this.random() * 60;
    for (let i = 0; i < 7; i++) this.tone({ freq: p + i * 11 + this.random() * 50, to: p * 2 + i * 16, glide: 0.06, gain: 0.2 + i * 0.034, attack: 0.012, decay: 0.08, delay: delay + i * 0.062 + this.random() * 0.02, pan, hall: 0.4 });
    this.hiss({ filter: 'bandpass', freq: 420, to: 880, q: 2.6, gain: 0.75, attack: 0.34, decay: 0.16, delay, pan, hall: 0.4 });
    // The arm comes over.
    this.hiss({ filter: 'bandpass', freq: 340, to: 1500, q: 1.3, gain: 0.75, attack: 0.1, decay: 0.16, delay: delay + POISON.warning * slower - 0.12, pan, hall: 0.4 });
  }

  /** A lump of poison bursts next to you, or on you. */
  splat(pan: number): void {
    this.tone({ freq: 140, to: 52, gain: 1, attack: 0.002, decay: 0.16, pan, hall: 0.4 });
    this.hiss({ filter: 'lowpass', freq: 1900, to: 240, gain: 1.5, attack: 0.002, decay: 0.2, pan, hall: 0.4 });
    this.hiss({ filter: 'highpass', freq: 4400, gain: 0.2, attack: 0.05, decay: 1.2, delay: 0.05, pan });
    for (let i = 0; i < 5; i++) this.drop(0.05 + this.random() * 0.4, 0.16, pan);
  }

  /** One more letter of the word that raises the shield. `progress` from 0 to 1. */
  charge(progress: number): void {
    const freq = 520 * 2 ** (progress * 0.75);
    this.tone({ wave: 'triangle', freq, to: freq * 1.12, gain: 0.3, attack: 0.002, decay: 0.09 });
    this.tone({ freq: freq * 3.01, gain: 0.07, attack: 0.001, decay: 0.05 });
    this.hiss({ filter: 'highpass', freq: 5200, gain: 0.1, attack: 0.001, decay: 0.02 });
  }

  /** The shield flashes up, from the word to the floor. */
  shieldUp(): void {
    this.tone({ freq: 62, to: 124, glide: 0.2, gain: 0.7, attack: 0.03, decay: 0.55, hall: 0.4 });
    this.tone({ wave: 'sawtooth', freq: 124, to: 248, glide: 0.2, gain: 0.09, attack: 0.05, decay: 0.4, hall: 0.4 });
    [1, 1.5, 2, 3.01].forEach((times, i) => this.tone({ freq: 415 * times, to: 622 * times, glide: 0.16, gain: 0.15 / (1 + i * 0.6), attack: 0.01, decay: 0.4, delay: i * 0.022, pan: (i % 2 ? 1 : -1) * 0.3, hall: 0.6 }));
    this.hiss({ filter: 'bandpass', freq: 700, to: 5200, q: 1.2, gain: 0.42, attack: 0.09, decay: 0.24, hall: 0.4 });
    // Its cells click into place.
    for (let i = 0; i < 9; i++) this.hiss({ filter: 'bandpass', freq: 3400 + this.random() * 2600, q: 5, gain: 0.16, attack: 0.001, decay: 0.012, delay: 0.02 + i * 0.024, pan: this.random() - 0.5 });
  }

  /** Poison bursts on the shield, right in front of you, and runs down the outside. */
  shieldHit(pan: number): void {
    this.tone({ freq: 310, to: 74, glide: 0.16, gain: 0.75, attack: 0.001, decay: 0.34, pan, hall: 0.5 });
    [1, 1.41, 2.13].forEach((times, i) => this.tone({ freq: 740 * times, to: 690 * times, gain: 0.12 / (1 + i * 0.5), attack: 0.001, decay: 0.5, pan, hall: 0.7 }));
    this.hiss({ filter: 'bandpass', freq: 2400, to: 420, q: 0.8, gain: 0.95, attack: 0.001, decay: 0.15, pan, hall: 0.4 });
    this.hiss({ filter: 'lowpass', freq: 900, to: 190, gain: 0.8, attack: 0.004, decay: 0.24, pan });
    // It sizzles, and the drops patter on the ground.
    this.hiss({ filter: 'highpass', freq: 4600, gain: 0.13, attack: 0.05, decay: 0.8, delay: 0.05, pan });
    for (let i = 0; i < 9; i++) this.drop(0.18 + this.random() * 0.95, 0.12, pan + (this.random() - 0.5) * 0.3);
  }

  /** The Conductor's lamp strikes the shield, and bounces off. */
  clang(pan: number): void {
    this.tone({ freq: 210, to: 46, glide: 0.2, gain: 0.95, attack: 0.001, decay: 0.5, pan, hall: 0.6 });
    this.hiss({ filter: 'bandpass', freq: 3000, to: 500, q: 0.7, gain: 0.8, attack: 0.001, decay: 0.12, pan, hall: 0.5 });
    HEAVY_METAL.forEach((freq, i) => this.tone({ freq: freq * 1.5 * (1 + this.random() * 0.03), gain: 0.2 / (1 + i * 0.35), attack: 0.001, decay: 1.1 - i * 0.12, pan, hall: 0.8 }));
    // The wall hums under it, and the chain rattles back.
    [1, 1.5, 2.02].forEach((times, i) => this.tone({ freq: 415 * times, to: 380 * times, gain: 0.13 / (1 + i * 0.5), attack: 0.002, decay: 0.8, pan, hall: 0.6 }));
    for (let i = 0; i < 9; i++) this.tone({ freq: PLATE[i % 5]! * (3 + this.random()), gain: 0.06, attack: 0.001, decay: 0.07, delay: 0.12 + i * 0.05 + this.random() * 0.03, pan, hall: 0.5 });
  }

  /** The Conductor has reached you: a roar, the chain runs up after the lamp, and then it comes down. */
  lifts(pan: number): void {
    this.roar(1.2, 52, 0.75, pan);
    this.roar(1.0, 79, 0.4, pan);
    for (let i = 0; i < 12; i++) this.tone({ freq: PLATE[i % 5]! * (2.4 + i * 0.12), gain: 0.05 + i * 0.004, attack: 0.001, decay: 0.09, delay: 0.1 + i * 0.05 + this.random() * 0.02, pan, hall: 0.5 });
    this.hiss({ filter: 'bandpass', freq: 260, to: 1900, q: 1.1, gain: 0.95, attack: 0.24, decay: 0.06, delay: BLOW.lands - 0.26, pan, hall: 0.3 });
  }

  /** The lamp comes down on your head. After that there is only the ringing in your ears. */
  blow(): void {
    this.tone({ freq: 104, to: 22, gain: 1, attack: 0.001, decay: 0.75, hall: 0.4 });
    this.hiss({ filter: 'lowpass', freq: 2600, to: 120, gain: 1, attack: 0.001, decay: 0.26 });
    HEAVY_METAL.forEach((freq, i) => this.tone({ freq: freq * 0.9 * (1 + this.random() * 0.03), gain: 0.26 / (1 + i * 0.4), attack: 0.001, decay: 1.5 - i * 0.18, hall: 0.8 }));
    // The visor bursts.
    for (let i = 0; i < 10; i++) this.hiss({ filter: 'highpass', freq: 4700, gain: 0.4 / (1 + i * 0.3), attack: 0.0005, decay: 0.024, delay: i < 4 ? i * 0.011 : 0.05 + this.random() * 0.45, pan: this.random() - 0.5 });
    this.tone({ freq: 3150, gain: 0.11, attack: 0.05, decay: 3.4 });
    this.tone({ freq: 3187, gain: 0.08, attack: 0.05, decay: 3 });
    this.tone({ freq: 58, to: 41, gain: 0.5, attack: 0.3, decay: 2.2 });
  }

  /** The shield goes out. */
  shieldDown(): void {
    this.tone({ freq: 230, to: 58, gain: 0.32, attack: 0.01, decay: 0.42, hall: 0.4 });
    this.tone({ freq: 830, to: 210, gain: 0.08, attack: 0.01, decay: 0.34, hall: 0.6 });
    this.hiss({ filter: 'bandpass', freq: 4200, to: 600, q: 1.4, gain: 0.2, attack: 0.01, decay: 0.3, hall: 0.4 });
    for (let i = 0; i < 6; i++) this.drop(0.1 + this.random() * 0.4, 0.08, this.random() - 0.5);
  }

  /** The Hive takes hold of the barricade: all its throats climb together, and the steel begins to shake. */
  rears(pan: number): void {
    for (let i = 0; i < 6; i++) this.roar(1.9 - i * 0.12, 62 + i * 41 + this.random() * 14, 0.4 / (1 + i * 0.16), pan + (i - 2.5) * 0.26);
    this.shriek(1.7, pan);
    this.tone({ freq: 38, to: 58, gain: 0.8, attack: 0.9, decay: 1.2, hall: 0.6 });
    for (let i = 0; i < 17; i++) {
      const delay = 0.4 + i * 0.115 + this.random() * 0.03;
      PLATE.forEach((freq, n) => this.tone({ freq: freq * (0.8 + this.random() * 0.12), gain: (0.05 + 0.006 * i) / (1 + n * 0.5), attack: 0.001, decay: 0.1, delay, pan, hall: 0.5 }));
      this.hiss({ filter: 'bandpass', freq: 1500 + this.random() * 900, q: 1.6, gain: 0.12 + 0.012 * i, attack: 0.001, decay: 0.04, delay, pan, hall: 0.4 });
    }
  }

  /** The barricade gives way. */
  breach(pan: number): void {
    this.tone({ freq: 92, to: 21, gain: 1, attack: 0.001, decay: 1.1, pan, hall: 0.9 });
    this.hiss({ filter: 'lowpass', freq: 3600, to: 160, gain: 1, attack: 0.001, decay: 0.5, pan, hall: 0.8 });
    HEAVY_METAL.forEach((freq, i) => this.tone({ freq: freq * (1 + this.random() * 0.04), gain: 0.24 / (1 + i * 0.35), attack: 0.001, decay: 1.2 - i * 0.12, pan, hall: 0.9 }));
    // Boards that split, and steel that comes down all around you.
    for (let i = 0; i < 7; i++) this.hiss({ filter: 'bandpass', freq: 700 + this.random() * 1700, to: 420, q: 2.2, gain: 0.5, attack: 0.001, decay: 0.05, delay: this.random() * 0.16, pan: pan + this.random() - 0.5, hall: 0.6 });
    for (let i = 0; i < 9; i++) {
      const delay = 0.35 + this.random() * 1.5;
      const aside = this.random() * 1.8 - 0.9;
      PLATE.forEach((freq, n) => this.tone({ freq: freq * (0.7 + 0.6 * this.random()), gain: 0.13 / (1 + n * 0.5), attack: 0.001, decay: 0.26, delay, pan: aside, hall: 0.6 }));
      this.hiss({ filter: 'bandpass', freq: 1900, q: 0.9, gain: 0.26, attack: 0.001, decay: 0.03, delay, pan: aside, hall: 0.5 });
    }
    for (let i = 0; i < 6; i++) this.roar(1 + this.random() * 0.5, 74 + i * 33 + this.random() * 12, 0.36, (i - 2.5) * 0.36);
  }

  /** All its mouths empty themselves over you. */
  vomit(seconds: number): void {
    this.hiss({ filter: 'lowpass', freq: 900, to: 320, gain: 0.8, attack: 0.09, decay: seconds * 0.75 });
    this.hiss({ filter: 'bandpass', freq: 1500, to: 600, q: 0.9, gain: 0.4, attack: 0.06, decay: seconds * 0.6 });
    for (let i = 0; i < 4; i++) {
      const aside = (i - 1.5) * 0.45;
      this.roar(seconds * (0.55 + 0.1 * i), 70 + i * 29 + this.random() * 12, 0.34, aside);
      for (let n = 0; n < 7; n++) this.tone({ freq: 95 + this.random() * 150, to: 260 + this.random() * 120, glide: 0.05, gain: 0.15, attack: 0.008, decay: 0.06, delay: 0.05 + n * seconds * 0.1 + this.random() * 0.04, pan: aside });
    }
    for (let i = 0; i < 16; i++) this.drop(0.08 + this.random() * seconds, 0.1, this.random() * 1.6 - 0.8);
  }

  /** You try to breathe, and there is no air. */
  choke(): void {
    this.hiss({ filter: 'bandpass', freq: 520, to: 1100, q: 3.4, gain: 0.95, attack: 0.16, decay: 0.05 });
    for (let i = 0; i < 9; i++) this.tone({ freq: 130 + this.random() * 90, to: 330 + this.random() * 160, glide: 0.04, gain: 0.5, attack: 0.006, decay: 0.045, delay: 0.1 + i * 0.045 + this.random() * 0.02 });
  }

  /** The last bubbles come up, slower and slower. */
  drowned(): void {
    this.hiss({ filter: 'lowpass', freq: 420, to: 130, gain: 1.1, attack: 0.3, decay: 1.5 });
    let at = 0;
    for (let i = 0; i < 14; i++) {
      this.tone({ freq: 210 - i * 7 + this.random() * 40, to: 430 - i * 12, glide: 0.06, gain: 0.45 * (1 - i / 18), attack: 0.008, decay: 0.07, delay: at });
      at += 0.06 + i * 0.012 + this.random() * 0.03;
    }
  }

  /** A hand cuts through the air, right in front of you. */
  swipe(pan: number): void {
    this.hiss({ filter: 'bandpass', freq: 420, to: 1700, q: 1.3, gain: 0.55, attack: 0.07, decay: 0.12, pan });
    this.hiss({ filter: 'highpass', freq: 2600, gain: 0.12, attack: 0.06, decay: 0.09, pan });
  }

  /** It raises its hand to strike. */
  snarl(pan: number): void {
    this.roar(0.42, 112 + this.random() * 60, 0.42, pan);
  }

  /** Claws tear through cloth and skin, and scrape over the visor. */
  claw(pan: number): void {
    this.swipe(pan);
    this.tone({ freq: 118, to: 40, gain: 0.8, attack: 0.002, decay: 0.16, pan });
    this.hiss({ filter: 'lowpass', freq: 1500, to: 300, gain: 0.75, attack: 0.002, decay: 0.12, pan });
    for (let i = 0; i < 4; i++) {
      const delay = 0.012 + i * 0.021;
      this.hiss({ filter: 'bandpass', freq: 3100 + this.random() * 1700, to: 1900, q: 5, gain: 0.3, attack: 0.004, decay: 0.09, delay, pan: pan * 0.6 });
      // Wet.
      this.hiss({ filter: 'bandpass', freq: 700 + this.random() * 500, to: 260, q: 2.2, gain: 0.4, attack: 0.004, decay: 0.1, delay: delay + 0.03, pan: pan * 0.5 });
    }
    for (let i = 0; i < 6; i++) this.drop(0.12 + this.random() * 0.5, 0.05, pan * 0.4 + this.random() - 0.5);
  }

  /** You fight for air, with blood in your throat. `left` is the strength you still have, 0 to 1. */
  gasp(left: number): void {
    const long = 0.42 + 0.2 * (1 - left);
    const g = 0.16 + 0.3 * left;
    this.hiss({ filter: 'bandpass', freq: 900, to: 2100, q: 2.4, gain: g, attack: long * 0.75, decay: 0.12 });
    this.hiss({ filter: 'bandpass', freq: 380, to: 620, q: 5, gain: g * 0.9, attack: long * 0.6, decay: 0.16 });
    for (let i = 0; i < 6; i++) this.tone({ freq: 90 + this.random() * 70, to: 170 + this.random() * 90, glide: 0.05, gain: 0.12 * g + 0.03, attack: 0.008, decay: 0.05, delay: 0.1 + i * long * 0.14 + this.random() * 0.03 });
    // And out again, with a rattle.
    this.hiss({ filter: 'bandpass', freq: 1200, to: 420, q: 1.5, gain: g * 0.6, attack: 0.06, decay: 0.42, delay: long + 0.16 });
    for (let i = 0; i < 5; i++) this.drop(long + 0.2 + i * 0.07 + this.random() * 0.04, 0.05, 0);
  }

  /** The last air leaves you, slowly. */
  lastGasp(): void {
    this.hiss({ filter: 'bandpass', freq: 1300, to: 240, q: 1.3, gain: 0.26, attack: 0.25, decay: 1.35 });
    this.hiss({ filter: 'bandpass', freq: 460, to: 190, q: 4, gain: 0.2, attack: 0.2, decay: 1.1 });
    for (let i = 0; i < 9; i++) this.tone({ freq: 120 - i * 6, to: 90 - i * 4, gain: 0.05, attack: 0.008, decay: 0.05, delay: 0.25 + i * (0.09 + i * 0.012) });
  }

  /** They fall on you all together. */
  mob(): void {
    for (let i = 0; i < 6; i++) this.roar(0.8 + this.random() * 0.9, 84 + i * 27 + this.random() * 12, 0.34, (i - 2.5) * 0.36);
  }

  /** A body lands on the steel next to your head. */
  pounce(pan: number): void {
    this.thud(1, pan);
    PLATE.forEach((freq, i) => this.tone({ freq: freq * 0.6, gain: 0.12 / (1 + i * 0.5), attack: 0.001, decay: 0.36 - i * 0.05, pan, hall: 0.5 }));
    this.roar(0.5, 100 + this.random() * 70, 0.45, pan);
  }

  /** You are hit. The first time the visor cracks. Near the end your ears ring. */
  strike(count: number): void {
    this.tone({ freq: 70, to: 26, gain: 1, attack: 0.002, decay: 0.5 });
    this.hiss({ filter: 'lowpass', freq: 900, to: 90, gain: 0.9, attack: 0.001, decay: 0.2 });
    if (count === 1) {
      for (let i = 0; i < 9; i++) {
        const delay = i < 3 ? i * 0.012 : 0.05 + this.random() * 0.5;
        this.hiss({ filter: 'highpass', freq: 5200, gain: 0.35 / (1 + i * 0.3), attack: 0.0005, decay: 0.02, delay, pan: this.random() - 0.5 });
        this.tone({ freq: 2600 + this.random() * 3800, gain: 0.07, attack: 0.001, decay: 0.09, delay, pan: this.random() - 0.5 });
      }
    } else if (count >= STRIKES.max - 2) {
      this.tone({ freq: 3150, gain: 0.05, attack: 0.05, decay: 3.2 });
      this.tone({ freq: 3187, gain: 0.035, attack: 0.05, decay: 2.6 });
    }
  }

  /** A zombie loses one of its words but not its life. */
  wounded(kind: ZombieKind, left: number, pan: number): void {
    if (kind === 'armoured') {
      // The helmet is knocked off. `clank` follows each time it bounces.
      this.hiss({ filter: 'bandpass', freq: 2600, q: 0.9, gain: 0.6, attack: 0.001, decay: 0.06, pan, hall: 0.5 });
      this.clank(1, pan);
      this.roar(0.5, 105, 0.3, pan);
    } else if (kind === 'hive') {
      // Fewer voices, but each of them louder.
      const louder = 0.3 + 0.04 * (10 - left);
      for (let i = 0; i < 3; i++) this.roar(0.9 + i * 0.25, 128 + i * 47 + this.random() * 20, louder / (1 + i * 0.5), pan + (i - 1) * 0.35);
    } else {
      this.roar(0.75, kind === 'conductor' ? 58 : 82, 0.55, pan);
    }
  }

  /** Steel hits the floor and rings. `force` from 0 to 1. */
  clank(force: number, pan: number): void {
    const pitch = 1.65 + this.random() * 0.2;
    PLATE.forEach((freq, i) => this.tone({ freq: freq * pitch * (1 + (this.random() - 0.5) * 0.03), gain: (0.21 * force) / (1 + i * 0.4), attack: 0.001, decay: 0.12 + 0.16 * force, pan, hall: 0.7 }));
    this.hiss({ filter: 'bandpass', freq: 2300, q: 0.8, gain: 0.4 * force, attack: 0.001, decay: 0.025, pan, hall: 0.5 });
  }

  /** The last sound each kind makes. What happens to it later has sounds of its own. */
  dies(kind: ZombieKind, pan: number): void {
    // Bone: every one of them is shot through the head.
    this.hiss({ filter: 'bandpass', freq: 1500, to: 520, q: 1.1, gain: 0.5, attack: 0.001, decay: 0.05, pan, hall: 0.5 });
    this.wet(0.03, 0.4, pan);
    if (kind === 'walker') this.roar(0.34, 92 + this.random() * 26, 0.32, pan);
    else if (kind === 'runner') {
      // A cry, and then skin that skids over the tiles.
      this.roar(0.26, 158 + this.random() * 40, 0.42, pan);
      this.hiss({ filter: 'bandpass', freq: 1700, to: 420, q: 0.8, gain: 0.34, attack: 0.09, decay: 0.55, delay: 0.24, pan, hall: 0.4 });
      for (const delay of [0.26, 0.43, 0.58]) this.knock(delay + this.random() * 0.05, 0.42, pan);
    } else if (kind === 'crawler') {
      this.roar(0.5, 126, 0.3, pan);
      this.hiss({ filter: 'bandpass', freq: 900, to: 330, q: 1.1, gain: 0.4, attack: 0.05, decay: 0.85, delay: 0.06, pan, hall: 0.4 });
    } else if (kind === 'armoured') this.roar(0.5, 70, 0.42, pan);
    else if (kind === 'bloater') {
      // Gas that finds no way out, higher and higher.
      for (let i = 0; i < 12; i++) this.tone({ freq: 74 + i * 13 + this.random() * 24, to: 190 + i * 26, glide: 0.05, gain: 0.16 + i * 0.013, attack: 0.008, decay: 0.05, delay: i * 0.034, pan, hall: 0.4 });
      this.hiss({ filter: 'bandpass', freq: 240, to: 1300, q: 3, gain: 0.42, attack: 0.36, decay: 0.05, pan, hall: 0.4 });
    } else if (kind === 'screamer') this.shriek(0.36, pan);
    else if (kind === 'brute') {
      this.roar(1.25, 52, 0.62, pan);
      this.roar(0.9, 79, 0.3, pan);
    } else if (kind === 'hive') for (let i = 0; i < 7; i++) this.roar(0.45 + 0.1 * i, 98 + i * 34 + this.random() * 20, 0.3, pan + (i - 3) * 0.2);
  }

  /** The Spitter's throat gives way, and what was in it eats into its chest. */
  rupture(pan: number): void {
    this.tone({ freq: 150, to: 46, gain: 0.6, attack: 0.002, decay: 0.16, pan, hall: 0.4 });
    this.hiss({ filter: 'bandpass', freq: 1500, to: 380, q: 1, gain: 0.7, attack: 0.002, decay: 0.2, pan, hall: 0.5 });
    // A last breath that bubbles through it.
    for (let i = 0; i < 9; i++) this.tone({ freq: 130 + this.random() * 120, to: 330, glide: 0.05, gain: 0.13, attack: 0.008, decay: 0.05, delay: 0.1 + i * 0.075 + this.random() * 0.03, pan, hall: 0.4 });
    this.hiss({ filter: 'highpass', freq: 4300, gain: 0.24, attack: 0.12, decay: 2.3, delay: 0.05, pan, hall: 0.25 });
    this.hiss({ filter: 'bandpass', freq: 2300, to: 3400, q: 2.2, gain: 0.12, attack: 0.3, decay: 1.6, delay: 0.1, pan });
  }

  /** The Screamer's scream breaks off, and its skull flies apart like glass. */
  split(pan: number): void {
    this.tone({ freq: 118, to: 30, gain: 0.8, attack: 0.002, decay: 0.34, pan, hall: 0.7 });
    this.hiss({ filter: 'highpass', freq: 2700, gain: 0.5, attack: 0.001, decay: 0.09, pan, hall: 0.8 });
    this.shards(16, pan, 0.6);
    this.wet(0.02, 0.6, pan);
    // The ringing that stays in your ears.
    this.tone({ freq: 2350, to: 2180, gain: 0.05, attack: 0.01, decay: 1.3, pan, hall: 1 });
  }

  /** An arm or a body is torn off. */
  tear(pan: number): void {
    for (let i = 0; i < 5; i++) this.hiss({ filter: 'bandpass', freq: 900 + this.random() * 900, to: 320, q: 2.4, gain: 0.46, attack: 0.004, decay: 0.05, delay: i * 0.024 + this.random() * 0.012, pan, hall: 0.4 });
    this.tone({ freq: 132, to: 48, gain: 0.6, attack: 0.002, decay: 0.16, pan, hall: 0.4 });
    this.hiss({ filter: 'bandpass', freq: 1900, q: 1.4, gain: 0.4, attack: 0.001, decay: 0.03, delay: 0.05, pan, hall: 0.5 });
    this.wet(0.1, 0.5, pan);
  }

  /** Everything that The Hive is made of seizes up at once, tighter and tighter, for this many seconds. */
  swells(seconds: number, pan: number): void {
    // What air is left in it finds its way out.
    for (let i = 0; i < 8; i++) this.roar(seconds * (0.62 + 0.38 * this.random()), 60 + i * 27 + this.random() * 12, 0.2 + 0.02 * i, pan + (i - 3.5) * 0.17);
    this.hiss({ filter: 'bandpass', freq: 210, to: 1500, q: 2.6, gain: 0.42, attack: seconds * 0.92, decay: 0.05, pan, hall: 0.5 });
    this.tone({ freq: 31, to: 74, gain: 0.8, attack: seconds * 0.9, decay: 0.06, pan, hall: 0.5 });
    // Skin that stretches, and joints that crack, faster and faster.
    for (let t = 0.05, i = 0; t < seconds - 0.12; t += 0.17 * (1 - t / seconds) + 0.03, i++) {
      this.hiss({ filter: 'bandpass', freq: 1100 + this.random() * 1500, to: 500, q: 3, gain: 0.2 + 0.2 * (t / seconds), attack: 0.001, decay: 0.028, delay: t, pan: pan + this.random() * 0.6 - 0.3, hall: 0.5 });
      if (i % 2 === 0) this.tone({ freq: 120 + 190 * (t / seconds), to: 90 + 250 * (t / seconds), gain: 0.16, attack: 0.02, decay: 0.07, delay: t, pan, hall: 0.4 });
    }
    // Your own heart, in the middle of all this.
    for (let t = 0; t < seconds - 0.2; t += 0.42) this.tone({ freq: 58, to: 34, gain: 0.55, attack: 0.004, decay: 0.12, delay: t });
  }

  /** The Hive bursts: a wet blow that you feel in your chest, and then everything it was made of comes down. */
  erupts(pan: number): void {
    this.tone({ freq: 104, to: 18, gain: 1, attack: 0.001, decay: 1.7, pan, hall: 1 });
    this.tone({ freq: 47, to: 24, gain: 0.8, attack: 0.004, decay: 2.2, hall: 0.8 });
    this.hiss({ filter: 'lowpass', freq: 5200, to: 110, gain: 1, attack: 0.001, decay: 0.75, pan, hall: 1 });
    this.hiss({ filter: 'bandpass', freq: 900, to: 260, q: 0.8, gain: 0.8, attack: 0.012, decay: 0.9, pan, hall: 0.7 });
    // Bones, and flesh that tears in ten places.
    for (let i = 0; i < 10; i++) this.hiss({ filter: 'bandpass', freq: 800 + this.random() * 2100, to: 330, q: 2.4, gain: 0.5, attack: 0.001, decay: 0.05, delay: this.random() * 0.13, pan: pan + this.random() * 1.2 - 0.6, hall: 0.6 });
    for (let i = 0; i < 7; i++) this.wet(0.05 + i * 0.09 + this.random() * 0.08, 0.7 - 0.05 * i, pan + this.random() * 1.4 - 0.7);
    // Blood lands on the tiles like a cloudburst, and keeps dripping.
    this.hiss({ filter: 'bandpass', freq: 2300, to: 1200, q: 0.6, gain: 0.42, attack: 0.5, decay: 2.4, delay: 0.3, hall: 0.6 });
    for (let i = 0; i < 46; i++) this.drop(0.5 + 4.2 * this.random() ** 1.4, 0.1, this.random() * 1.9 - 0.95);
  }

  /** The Hive gives way: a groan from deep inside, and then everything comes down. */
  cave(pan: number): void {
    this.roar(0.7, 44, 0.6, pan);
    this.hiss({ filter: 'lowpass', freq: 420, to: 130, gain: 0.7, attack: 0.3, decay: 0.3, pan, hall: 0.6 });
  }

  /** A wave of water runs out over the floor. */
  wave(pan: number): void {
    this.tone({ freq: 64, to: 22, gain: 1, attack: 0.002, decay: 0.8, pan, hall: 0.8 });
    this.hiss({ filter: 'lowpass', freq: 3200, to: 260, gain: 0.95, attack: 0.006, decay: 0.75, pan, hall: 0.7 });
    this.hiss({ filter: 'bandpass', freq: 1500, to: 620, q: 0.6, gain: 0.5, attack: 0.25, decay: 1.7, delay: 0.1, pan, hall: 0.5 });
    for (let i = 0; i < 22; i++) this.drop(0.35 + this.random() * 1.7, 0.09, this.random() * 1.8 - 0.9);
  }

  /** Someone falls into the water between the rails. */
  plunge(pan: number): void {
    this.tone({ freq: 96, to: 30, gain: 0.9, attack: 0.002, decay: 0.4, pan, hall: 0.6 });
    this.hiss({ filter: 'lowpass', freq: 2800, to: 240, gain: 0.95, attack: 0.004, decay: 0.55, pan, hall: 0.7 });
    for (let i = 0; i < 14; i++) this.drop(0.2 + this.random() * 1.2, 0.1, pan + this.random() * 0.8 - 0.4);
  }

  /** The Conductor's lamp breaks, and every wire in the station gets far too much current for this many seconds. */
  surge(seconds: number, pan: number): void {
    this.shards(20, pan, 0.8);
    this.hiss({ filter: 'highpass', freq: 2400, gain: 0.6, attack: 0.001, decay: 0.07, pan, hall: 0.8 });
    this.roar(0.7, 47, 0.5, pan);
    for (const [freq, gain] of [[100, 0.3], [200, 0.16], [301, 0.09], [452, 0.05]] as const) this.tone({ wave: 'sawtooth', freq, to: freq * 1.32, gain, attack: seconds * 0.85, decay: 0.12, hall: 0.6 });
    this.hiss({ filter: 'bandpass', freq: 5200, to: 7600, q: 4, gain: 0.16, attack: seconds * 0.9, decay: 0.08, hall: 0.6 });
    // The fuses go.
    this.hiss({ filter: 'bandpass', freq: 1900, q: 0.8, gain: 0.8, attack: 0.001, decay: 0.05, delay: seconds, hall: 1 });
    this.tone({ freq: 90, to: 28, gain: 0.7, attack: 0.002, decay: 0.7, delay: seconds, hall: 0.9 });
  }

  /**
   * The shockwave comes along the track from behind you. It is beside you after `here` seconds: a rush of air that swells
   * and breaks, and then water that comes down again.
   */
  blast(here: number): void {
    const near = -0.75;
    this.tone({ freq: 31, to: 52, gain: 0.8, attack: here, decay: 0.12, pan: near * 0.5, hall: 0.8 });
    this.hiss({ filter: 'bandpass', freq: 260, to: 2600, q: 0.8, gain: 0.55, attack: here, decay: 0.07, pan: near, hall: 0.7 });
    this.tone({ freq: 88, to: 17, gain: 1, attack: 0.003, decay: 1.1, delay: here, pan: near * 0.5, hall: 1 });
    this.hiss({ filter: 'lowpass', freq: 6400, to: 130, gain: 1, attack: 0.002, decay: 0.55, delay: here, pan: near, hall: 1 });
    this.hiss({ filter: 'highpass', freq: 3600, gain: 0.5, attack: 0.001, decay: 0.05, delay: here, pan: near, hall: 0.9 });
    // It runs away down the track.
    this.hiss({ filter: 'bandpass', freq: 2100, to: 210, q: 0.7, gain: 0.55, attack: 0.05, decay: 1.7, delay: here + 0.04, pan: near * 0.45, hall: 1 });
    this.hiss({ filter: 'bandpass', freq: 3300, to: 1500, q: 0.5, gain: 0.3, attack: 0.18, decay: 1.2, delay: here + 0.1, pan: near, hall: 0.5 });
    for (let i = 0; i < 26; i++) this.drop(here + 0.35 + this.random() * 1.7, 0.09, near + this.random() * 0.9 - 0.3);
    // Whatever hangs loose rattles.
    for (let i = 0; i < 7; i++) this.tone({ freq: PLATE[i % 5]! * (0.9 + this.random() * 0.2), gain: 0.07, attack: 0.001, decay: 0.2, delay: here + 0.03 + this.random() * 0.45, pan: this.random() * 1.4 - 0.7, hall: 0.6 });
  }

  /** The ground shakes for so many seconds: a growl far below, cracks in the walls, and everything loose rattles. */
  quake(seconds: number): void {
    // It comes in waves that run into each other, so it never fades out before its time.
    for (let t = 0, i = 0; t < seconds - 0.3; t += 0.62, i++) {
      const strong = (i === 0 ? 1.15 : 0.7 + 0.3 * this.random()) * Math.min(1, (seconds - t) / 1.2);
      const lasts = 1.25 + this.random() * 0.5;
      this.tone({ freq: 26 + this.random() * 6, to: 33, gain: 0.52 * strong, attack: i === 0 ? 0.05 : 0.3, decay: lasts, delay: t, hall: 0.7 });
      this.tone({ wave: 'triangle', freq: 44, to: 37, gain: 0.24 * strong, attack: 0.2, decay: lasts, delay: t, pan: this.random() - 0.5, hall: 0.8 });
      this.hiss({ filter: 'lowpass', freq: 170, to: 95, gain: 0.62 * strong, attack: i === 0 ? 0.04 : 0.28, decay: lasts, delay: t, hall: 0.6 });
      this.hiss({ filter: 'bandpass', freq: 460, to: 260, q: 0.7, gain: 0.2 * strong, attack: 0.25, decay: lasts, delay: t, pan: this.random() - 0.5, hall: 0.8 });
    }
    for (let t = 0.05; t < seconds; t += 0.16 + this.random() * 0.4) {
      const pan = this.random() * 1.7 - 0.85;
      if (this.random() < 0.55) this.tone({ freq: PLATE[Math.floor(this.random() * 5)]! * (0.85 + this.random() * 0.3), gain: 0.06, attack: 0.001, decay: 0.16, delay: t, pan, hall: 0.6 });
      else this.hiss({ filter: 'bandpass', freq: 700 + this.random() * 1700, q: 1.4, gain: 0.2, attack: 0.001, decay: 0.045, delay: t, pan, hall: 0.8 });
    }
  }

  /** One hard shock, and the body comes down on its feet again. */
  jolt(force: number, pan: number): void {
    this.tone({ freq: 92, to: 27, gain: 1.7 * force, attack: 0.002, decay: 0.55, hall: 0.9 });
    this.hiss({ filter: 'lowpass', freq: 1300, to: 110, gain: 1.6 * force, attack: 0.002, decay: 0.26, pan, hall: 0.9 });
    this.thud(force, pan);
  }

  /** The blue wave around the train: it hums and spits like a broken power line. It is beside you after `here` seconds, for `lasts`. */
  current(here: number, lasts: number): void {
    const near = -0.7;
    const whole = here + lasts;
    // The hum gets to its full strength when the wave does.
    for (const [freq, gain] of [[100, 0.3], [150, 0.2], [301, 0.16], [602, 0.08]] as const) this.tone({ wave: 'sawtooth', freq: freq * 0.94, to: freq * 1.04, gain, attack: here, decay: lasts * 1.6, pan: near, hall: 0.5 });
    this.hiss({ filter: 'bandpass', freq: 3000, to: 5200, q: 3, gain: 0.5, attack: here, decay: lasts, pan: near, hall: 0.5 });
    // Lightning cracks.
    for (let i = 0; i < 26; i++) {
      const at = here * 0.55 + (whole - here * 0.55) * this.random();
      const pan = near + this.random() * 0.8 - 0.2;
      this.hiss({ filter: 'highpass', freq: 2200 + this.random() * 3600, gain: 0.95, attack: 0.001, decay: 0.025 + this.random() * 0.06, delay: at, pan, hall: 0.9 });
      if (i % 3 === 0) this.tone({ wave: 'square', freq: 1500 + this.random() * 900, to: 90, gain: 0.26, attack: 0.001, decay: 0.07, delay: at, pan, hall: 0.8 });
    }
  }

  /**
   * The train goes by on the left, away from you. Its front is beside you after `here` seconds, and its end `lasts` seconds
   * later. Everyone on board screams.
   */
  express(here: number, lasts: number): void {
    const c = this.context;
    const start = c.currentTime;
    const gone = here + lasts;
    // All of it comes closer, goes by, and gets lost in the tunnel.
    const train = c.createGain();
    const side = c.createStereoPanner();
    train.gain.setValueAtTime(0.05, start);
    train.gain.linearRampToValueAtTime(0.3, start + here * 0.6);
    train.gain.linearRampToValueAtTime(1, start + here);
    train.gain.linearRampToValueAtTime(0.9, start + gone);
    train.gain.linearRampToValueAtTime(0.28, start + gone + 0.8);
    train.gain.linearRampToValueAtTime(0.0001, start + gone + 3);
    side.pan.setValueAtTime(-0.3, start);
    side.pan.linearRampToValueAtTime(-0.8, start + here);
    side.pan.linearRampToValueAtTime(-0.65, start + gone);
    side.pan.linearRampToValueAtTime(-0.2, start + gone + 1.6);
    train.connect(side).connect(this.muffle);
    const send = c.createGain();
    send.gain.value = 0.75;
    side.connect(send).connect(this.hall);
    const into = train;

    // The horn sinks in pitch as it goes by.
    for (const freq of [233, 277, 349]) {
      this.tone({ wave: 'sawtooth', freq: freq * 1.08, gain: 0.13, attack: 0.05, decay: here, into });
      this.tone({ wave: 'sawtooth', freq: freq * 1.02, to: freq * 0.92, glide: 0.25, gain: 0.12, attack: 0.03, decay: 1.1, delay: here, into });
    }
    // Steel on steel, the motors, and the air it pushes through the tunnel.
    this.tone({ freq: 41, to: 36, gain: 0.85, attack: here, decay: lasts + 0.8, into });
    this.hiss({ filter: 'lowpass', freq: 210, to: 150, gain: 1, attack: here, decay: lasts + 1.2, into });
    this.hiss({ filter: 'bandpass', freq: 620, to: 430, q: 0.5, gain: 0.42, attack: here, decay: lasts + 1.2, into });
    this.hiss({ filter: 'bandpass', freq: 2300, to: 1500, q: 0.6, gain: 0.17, attack: here, decay: lasts + 0.6, into });
    for (const [freq, much] of [[2140, 0.04], [2710, 0.032], [3390, 0.022]] as const) this.tone({ freq: freq * 1.06, to: freq * 0.9, gain: much, attack: here + 0.3, decay: lasts, into });
    const parts: { at: number; make: (delay: number) => void }[] = [];
    // Every carriage has two pairs of axles, and every axle finds the joints of the rails.
    const step = lasts / EXPRESS.carriages;
    for (let carriage = 0; carriage < EXPRESS.carriages + 2; carriage++) for (const at of [0.12, 0.21, 0.79, 0.88]) parts.push({ at: here + (carriage + at) * step, make: (delay) => {
      this.tone({ freq: 128, to: 50, gain: 0.7, attack: 0.002, decay: 0.07, delay, into });
      this.hiss({ filter: 'bandpass', freq: 1350, q: 1.1, gain: 0.55, attack: 0.001, decay: 0.035, delay, into });
    } });
    // The passengers: voices, and fists against the windows.
    for (let i = 0; i < SCREAMS; i++) {
      const breath = locked(this.random);
      const at = here * 0.4 + ((i + this.random()) / SCREAMS) * (gone + 0.2 - here * 0.4);
      const by = at < here ? 1.07 : 0.95;
      const [a, b, d] = breath.pitch;
      const aside = this.random() * 0.5 - 0.25;
      parts.push({ at, make: (delay) => this.breathe({ ...breath, delay, pitch: [a * by, b * by, d * by], gain: breath.gain * 2.3, aside }, 0, 0.85, into) });
    }
    for (let i = 0; i < 26; i++) parts.push({ at: here + this.random() * lasts, make: (delay) => {
      this.tone({ freq: 190 + this.random() * 90, to: 90, gain: 0.4, attack: 0.001, decay: 0.06, delay, into });
      this.hiss({ filter: 'bandpass', freq: 900 + this.random() * 700, q: 1.6, gain: 0.4, attack: 0.001, decay: 0.04, delay, into });
    } });
    for (const { at, make } of parts) this.make(at, make);
    // The tunnel closes behind it.
    this.hiss({ filter: 'lowpass', freq: 900, to: 70, gain: 0.55, attack: 0.2, decay: 2.2, delay: gone, pan: -0.4, hall: 0.9 });
  }

  /** The side of the train strikes someone, and tears him along. */
  taken(pan: number): void {
    this.tone({ freq: 125, to: 24, gain: 2, attack: 0.001, decay: 0.95, pan, hall: 1 });
    this.thud(1, pan);
    this.hiss({ filter: 'lowpass', freq: 3800, to: 160, gain: 2.4, attack: 0.001, decay: 0.42, pan, hall: 1 });
    HEAVY_METAL.forEach((freq, i) => this.tone({ freq, gain: 0.3 / (1 + i * 0.4), attack: 0.001, decay: 0.9 - i * 0.07, pan, hall: 0.8 }));
    for (let i = 0; i < 5; i++) this.wet(0.02 + this.random() * 0.25, 0.32, pan);
    // It screeches along the steel, and the current goes through it.
    this.hiss({ filter: 'bandpass', freq: 2600, to: 1500, q: 5, gain: 0.7, attack: 0.05, decay: 1.5, delay: 0.06, pan, hall: 0.7 });
    this.tone({ wave: 'sawtooth', freq: 190, to: 60, gain: 0.55, attack: 0.002, decay: 0.55, pan, hall: 0.7 });
  }

  /** The Brute's knee comes down on the tiles. */
  knee(pan: number): void {
    this.stomp(1, pan);
    this.hiss({ filter: 'bandpass', freq: 1500, to: 500, q: 1.2, gain: 0.4, attack: 0.001, decay: 0.05, pan, hall: 0.5 });
    this.roar(0.9, 60, 0.42, pan);
  }

  /** A body turns to ash. */
  ash(pan: number): void {
    this.hiss({ filter: 'bandpass', freq: 2600, to: 900, q: 0.7, gain: 0.2, attack: 0.5, decay: 1.9, pan, hall: 0.4 });
    for (let i = 0; i < 16; i++) this.hiss({ filter: 'highpass', freq: 3000 + this.random() * 2500, gain: 0.09, attack: 0.001, decay: 0.012, delay: 0.1 + this.random() * 1.9, pan, hall: 0.2 });
  }

  /** Time slows down for `seconds`: a deep breath of air, and one slow beat. */
  slow(seconds: number): void {
    this.hiss({ filter: 'lowpass', freq: 900, to: 110, gain: 0.55, attack: 0.03, decay: Math.min(1.2, seconds), hall: 0.4 });
    this.tone({ freq: 88, to: 33, gain: 0.6, attack: 0.02, decay: Math.min(1.1, seconds), hall: 0.4 });
    // And speeds up again.
    this.hiss({ filter: 'bandpass', freq: 260, to: 1500, q: 0.8, gain: 0.2, attack: 0.24, decay: 0.07, delay: Math.max(0, seconds - 0.2) });
  }

  /** Several fall in quick succession, and the lamps glow up. */
  spree(): void {
    this.tone({ freq: 52, to: 74, gain: 0.55, attack: 0.05, decay: 0.55, hall: 0.6 });
    for (const [freq, gain] of [[100, 0.1], [200, 0.06], [400, 0.03]] as const) this.tone({ wave: 'triangle', freq, to: freq * 1.12, gain, attack: 0.09, decay: 0.55, hall: 0.8 });
  }

  /** A Bloater bursts. */
  burst(pan: number): void {
    this.tone({ freq: 96, to: 28, gain: 0.95, attack: 0.002, decay: 0.42, pan, hall: 0.6 });
    this.hiss({ filter: 'lowpass', freq: 2200, to: 160, gain: 0.85, attack: 0.002, decay: 0.34, pan, hall: 0.6 });
    this.hiss({ filter: 'bandpass', freq: 900, to: 300, q: 1.6, gain: 0.35, attack: 0.03, decay: 0.8, pan, hall: 0.4 });
    for (let i = 0; i < 10; i++) this.drop(0.12 + this.random() * 0.8, 0.12, pan + this.random() - 0.5);
  }

  /** A master steps out of the tunnel: a horn far down the line, or ten throats at once. */
  master(kind: ZombieKind): void {
    if (kind === 'conductor') {
      for (const freq of [138, 174, 207]) this.tone({ wave: 'sawtooth', freq, to: freq * 0.985, gain: 0.13, attack: 0.18, decay: 2.1, hall: 1 });
      this.tone({ freq: 41, to: 33, gain: 0.8, attack: 0.3, decay: 2.4, hall: 0.6 });
    } else {
      for (let i = 0; i < 8; i++) this.roar(1.5 + this.random(), 58 + i * 25, 0.21, (i - 3.5) * 0.22);
    }
  }

  /** The station's power fails, and comes back later. */
  blackout(seconds: number): void {
    this.hiss({ filter: 'highpass', freq: 1900, gain: 0.3, attack: 0.001, decay: 0.08, hall: 0.9 });
    this.tone({ wave: 'sawtooth', freq: 118, to: 24, gain: 0.32, attack: 0.004, decay: 1.1, hall: 0.8 });
    // The tubes catch again, one after another.
    for (let i = 0; i < 4; i++) this.hiss({ filter: 'bandpass', freq: 3200 + i * 500, q: 4, gain: 0.16, attack: 0.001, decay: 0.03, delay: seconds + i * 0.07, pan: this.random() * 1.6 - 0.8, hall: 0.9 });
    this.tone({ freq: 100, gain: 0.07, attack: 0.1, decay: 0.7, delay: seconds + 0.05, hall: 0.4 });
  }

  /** A canister rattles down from the ceiling on its cable. */
  canister(pan: number): void {
    for (let i = 0; i < 11; i++) this.tone({ freq: PLATE[i % 5]! * (2.1 + this.random() * 0.3), gain: 0.055, attack: 0.001, decay: 0.07, delay: i * 0.105 + this.random() * 0.03, pan, hall: 0.6 });
    PLATE.forEach((freq, i) => this.tone({ freq: freq * 1.4, gain: 0.12 / (1 + i * 0.5), attack: 0.001, decay: 0.45, delay: 1.18, pan, hall: 0.7 }));
    this.tone({ freq: 523, gain: 0.07, attack: 0.02, decay: 0.5, delay: 1.25, pan, hall: 0.9 });
    this.tone({ freq: 784, gain: 0.07, attack: 0.02, decay: 0.8, delay: 1.4, pan, hall: 0.9 });
  }

  /** The canister breaks and does its work. The shockwave has a sound of its own. */
  power(kind: PowerKind, pan: number): void {
    for (let i = 0; i < 9; i++) this.tone({ freq: 2100 + this.random() * 3600, gain: 0.08, attack: 0.001, decay: 0.12, delay: this.random() * 0.12, pan, hall: 0.6 });
    this.hiss({ filter: 'highpass', freq: 3500, gain: 0.4, attack: 0.001, decay: 0.12, pan, hall: 0.4 });
    if (kind === 'freeze') {
      // Air that freezes: a long cold breath, and ice that creaks.
      this.hiss({ filter: 'bandpass', freq: 5200, to: 1300, q: 0.9, gain: 0.5, attack: 0.08, decay: 1.5, hall: 0.7 });
      for (let i = 0; i < 12; i++) this.tone({ freq: 1400 + this.random() * 2600, to: 900 + this.random() * 900, gain: 0.045, attack: 0.001, decay: 0.06, delay: 0.2 + this.random() * 1.1, pan: this.random() * 2 - 1, hall: 0.8 });
      this.tone({ freq: 210, to: 70, gain: 0.35, attack: 0.03, decay: 1.2, hall: 0.6 });
    } else if (kind === 'chain') {
      // Something charges up.
      this.tone({ wave: 'sawtooth', freq: 90, to: 640, gain: 0.16, attack: 0.05, decay: 0.7, hall: 0.6 });
      this.tone({ wave: 'square', freq: 60, to: 180, gain: 0.08, attack: 0.05, decay: 0.8, hall: 0.4 });
    }
  }

  /** The chain laser jumps across. */
  chain(pan: number): void {
    for (let i = 0; i < 6; i++) this.hiss({ filter: 'bandpass', freq: 2400 + this.random() * 3400, q: 1.4, gain: 0.34, attack: 0.001, decay: 0.03, delay: i * 0.045 + this.random() * 0.02, pan, hall: 0.5 });
    this.tone({ wave: 'sawtooth', freq: 1500, to: 120, gain: 0.2, attack: 0.001, decay: 0.3, pan, hall: 0.6 });
  }

  shockwave(): void {
    this.tone({ freq: 58, to: 22, gain: 0.95, attack: 0.02, decay: 1.1, delay: 0.05, hall: 0.8 });
    this.hiss({ filter: 'lowpass', freq: 2600, to: 90, gain: 0.8, attack: 0.03, decay: 0.8, delay: 0.05, hall: 0.8 });
  }

  /** Something soft and heavy falls on the floor. */
  thud(force: number, pan: number): void {
    this.tone({ freq: 92, to: 38, gain: 0.6 * force, attack: 0.002, decay: 0.16, pan, hall: 0.4 });
    this.hiss({ filter: 'lowpass', freq: 700, to: 160, gain: 0.45 * force, attack: 0.002, decay: 0.12, pan, hall: 0.4 });
  }

  /** A dead zombie comes down: knees first, then the rest. `force` above 0.6 is a heavy one. */
  fall(force: number, steel: boolean, pan: number, distance: number): void {
    const near = Math.min(1, 3.2 / Math.max(1.5, distance));
    const g = Math.min(1.2, 0.35 + force) * (0.3 + 0.7 * near);
    this.thud(g * 0.8, pan);
    // Wet flesh and cloth on tiles.
    this.hiss({ filter: 'lowpass', freq: 1500, to: 240, gain: 0.3 * g, attack: 0.004, decay: 0.2, delay: 0.03, pan, hall: 0.5 });
    this.thud(g * 0.45, pan);
    this.hiss({ filter: 'bandpass', freq: 520, to: 260, q: 1.4, gain: 0.26 * g, attack: 0.01, decay: 0.26, delay: 0.16 + this.random() * 0.08, pan, hall: 0.5 });
    if (steel) for (const [delay, share] of [[0, 1], [0.09, 0.6], [0.21, 0.35]] as const) PLATE.forEach((freq, i) => this.tone({ freq: freq * (0.75 + this.random() * 0.1), gain: (0.13 * g * share) / (1 + i * 0.5), attack: 0.001, decay: 0.3, delay, pan, hall: 0.6 }));
  }

  /** The gun hits the floor, `after` seconds from now. */
  clatter(after: number): void {
    for (const [more, g] of [[0, 1], [0.13, 0.55], [0.22, 0.3], [0.28, 0.16]] as const) {
      const delay = after + more;
      this.hiss({ filter: 'bandpass', freq: 1900, q: 0.8, gain: 0.5 * g, attack: 0.001, decay: 0.04, delay, pan: 0.3, hall: 0.5 });
      PLATE.forEach((freq, i) => this.tone({ freq: freq * (1.2 + this.random() * 0.08), gain: (0.16 * g) / (1 + i * 0.4), attack: 0.001, decay: 0.24, delay, pan: 0.3, hall: 0.6 }));
    }
  }

  /** Your head hits the water on the floor. */
  splash(): void {
    this.hiss({ filter: 'lowpass', freq: 2600, to: 300, gain: 0.9, attack: 0.002, decay: 0.45, hall: 0.4 });
    this.tone({ freq: 80, to: 30, gain: 0.9, attack: 0.002, decay: 0.3 });
    for (let i = 0; i < 12; i++) this.drop(0.1 + this.random() * 0.9, 0.1, this.random() - 0.5);
  }

  /** A lamp goes out. */
  lampOut(pan: number): void {
    this.hiss({ filter: 'highpass', freq: 2200, gain: 0.25, attack: 0.001, decay: 0.05, pan, hall: 0.8 });
    this.tone({ freq: 160, to: 45, gain: 0.35, attack: 0.002, decay: 0.3, pan, hall: 0.8 });
  }

  heartbeat(gain = 0.8): void {
    this.tone({ freq: 62, to: 38, gain, attack: 0.012, decay: 0.14 });
    this.tone({ freq: 54, to: 34, gain: gain * 0.72, attack: 0.012, decay: 0.16, delay: 0.19 });
  }

  /** Called every frame. `breath` runs from -1, breathed out, to 1; `muffled` from 0 to 1. */
  update({ strikes, breath, muffled, dead }: { strikes: number; breath: number; muffled: number; dead: boolean }, dt: number): void {
    const now = this.context.currentTime;
    this.makeWhatIsDue(now);
    for (const { frequency } of [this.muffle, this.bangMuffle]) frequency.setTargetAtTime(20000 * (420 / 20000) ** muffled, now, 0.08);
    const flow = dt > 0 ? (breath - this.lastBreath) / dt : 0;
    this.lastBreath = breath;
    const hurt = strikes / (STRIKES.max - 1);
    const effort = dead ? 0 : 0.1 * hurt;
    this.breath.gain.setTargetAtTime(effort * Math.min(1, Math.abs(flow) * 0.45), now, 0.05);
    this.breathTone.frequency.setTargetAtTime(flow > 0 ? 1350 : 780, now, 0.05);
    if (hurt < 0.5 || dead) {
      this.beatIn = 0;
      return;
    }
    this.beatIn -= dt;
    if (this.beatIn <= 0) {
      // Faster and louder, the closer you are to the end.
      this.beatIn = 1.02 - 0.36 * hurt;
      this.heartbeat(0.35 + 0.45 * hurt);
    }
  }

  /** Makes a part of a sound: at once, or shortly before it is heard. */
  private make(delay: number, make: (delay: number) => void): void {
    const at = this.context.currentTime + delay;
    let i = this.later.length;
    while (i > 0 && this.later[i - 1]!.at > at) i--;
    this.later.splice(i, 0, { at, make });
  }

  private makeWhatIsDue(now: number): void {
    const { later } = this;
    if (this.alive.length > 0) this.alive = this.alive.filter((ends) => ends > now);
    for (let made = 0; made < AT_ONCE && later.length > 0 && later[0]!.at <= now + AHEAD; ) {
      const { at, make } = later.shift()!;
      if (now - at > TOO_LATE) continue;
      make(Math.max(0, at - now));
      made++;
    }
  }

  /** Whether there is still room for a part this loud. Notes when it will have died away. */
  private hasRoom(gain: number, ends: number, work = 1): boolean {
    const { length } = this.alive;
    if (length + work > CROWDED.full * this.room || (length >= CROWDED.from * this.room && gain < CROWDED.quiet)) return false;
    for (let i = 0; i < work; i++) this.alive.push(ends);
    return true;
  }

  /** Flesh. */
  private wet(delay: number, gain: number, pan: number): void {
    for (let i = 0; i < 3; i++) this.hiss({ filter: 'bandpass', freq: 620 + this.random() * 500, to: 230, q: 2, gain: gain * 0.7, attack: 0.004, decay: 0.07, delay: delay + i * 0.03, pan, hall: 0.3 });
  }

  /** An elbow or a knee on the tiles. */
  private knock(delay: number, gain: number, pan: number): void {
    this.tone({ freq: 128, to: 58, gain, attack: 0.002, decay: 0.08, delay, pan, hall: 0.4 });
    this.hiss({ filter: 'lowpass', freq: 1100, to: 240, gain: gain * 0.7, attack: 0.001, decay: 0.05, delay, pan, hall: 0.4 });
  }

  /** Splinters of glass that fall on tiles within so many seconds. */
  private shards(count: number, pan: number, seconds: number): void {
    for (let i = 0; i < count; i++) {
      const delay = i < 5 ? i * 0.008 : 0.04 + this.random() * seconds;
      this.tone({ freq: 2300 + this.random() * 4300, gain: 0.085 / (1 + delay * 2), attack: 0.0008, decay: 0.05 + this.random() * 0.12, delay, pan: pan + (this.random() - 0.5) * 0.5, hall: 0.7 });
    }
  }

  /** A scream that climbs until something breaks it off. */
  private shriek(seconds: number, pan: number): void {
    const c = this.context;
    const start = c.currentTime;
    const level = c.createGain();
    level.gain.setValueAtTime(0, start);
    level.gain.linearRampToValueAtTime(0.3, start + 0.03);
    level.gain.linearRampToValueAtTime(0.42, start + seconds - 0.006);
    level.gain.linearRampToValueAtTime(0, start + seconds);
    const mouth = slowly(c.createBiquadFilter());
    mouth.type = 'bandpass';
    mouth.Q.value = 1.4;
    mouth.frequency.setValueAtTime(1500, start);
    mouth.frequency.linearRampToValueAtTime(2900, start + seconds);
    const side = c.createStereoPanner();
    side.pan.value = Math.max(-1, Math.min(1, pan));
    for (const [times, share] of [[1, 0.5], [1.02, 0.4], [1.5, 0.25]] as const) {
      const voice = slowly(c.createOscillator());
      voice.type = 'sawtooth';
      voice.frequency.setValueAtTime(610 * times, start);
      voice.frequency.exponentialRampToValueAtTime(1180 * times, start + seconds);
      const shake = slowly(c.createOscillator());
      shake.frequency.value = 61 * times;
      const depth = c.createGain();
      depth.gain.value = 95;
      shake.connect(depth).connect(voice.frequency);
      const part = c.createGain();
      part.gain.value = share;
      voice.connect(part).connect(mouth);
      for (const node of [voice, shake]) {
        node.start(start);
        node.stop(start + seconds + 0.02);
      }
    }
    mouth.connect(level).connect(side).connect(this.growl);
  }

  private drop(delay: number, gain: number, pan: number): void {
    const freq = 700 + this.random() * 900;
    this.tone({ freq, to: freq * 2.1, gain, attack: 0.002, decay: 0.035, delay, pan, hall: 0.5 });
  }

  /** One flap of a departure board falls down. */
  private flap(delay: number, gain: number): void {
    const pan = this.random() * 0.8 - 0.4;
    this.hiss({ filter: 'bandpass', freq: 1500 + this.random() * 1400, q: 1.6, gain, attack: 0.001, decay: 0.02, delay, pan, hall: 0.25 });
    this.tone({ freq: 420 + this.random() * 160, to: 260, gain: gain * 0.25, attack: 0.001, decay: 0.02, delay, pan });
  }

  /** Air and voice, shaped by a mouth. */
  private breathe(one: Breath, pan: number, near: number, into: AudioNode = this.muffle): void {
    const { delay = 0, seconds, pitch, mouth, air, rasp, gain, aside = 0, behind = 9000 } = one;
    if (delay > AHEAD) return this.make(delay, (delay) => this.breathe({ ...one, delay }, pan, near, into));
    const c = this.context;
    const start = c.currentTime + delay;
    const end = start + seconds * 1.12;
    if (!this.hasRoom(gain * (0.18 + 0.82 * near), end, VOICE)) return;
    const level = c.createGain();
    level.gain.setValueAtTime(0, start);
    level.gain.linearRampToValueAtTime(gain * (0.18 + 0.82 * near), start + seconds * 0.28);
    level.gain.setValueAtTime(gain * (0.18 + 0.82 * near), start + seconds * 0.55);
    level.gain.exponentialRampToValueAtTime(gain * 0.001, end);
    const dark = slowly(c.createBiquadFilter());
    dark.type = 'lowpass';
    dark.frequency.value = Math.min(behind, 900 * 9 ** near);
    const throat = c.createGain();
    // Two tones of the mouth, and a little of the chest underneath.
    [0, 1].forEach((i) => {
      const f = slowly(c.createBiquadFilter());
      f.type = 'bandpass';
      f.Q.value = i ? 5 : 3.2;
      f.frequency.setValueAtTime(mouth[0][i]!, start);
      f.frequency.linearRampToValueAtTime(mouth[1][i]!, end);
      const share = c.createGain();
      share.gain.value = i ? 0.8 : 1.5;
      throat.connect(f).connect(share).connect(level);
    });
    const chest = slowly(c.createBiquadFilter());
    chest.type = 'lowpass';
    chest.frequency.value = pitch[0] * 1.6;
    throat.connect(chest).connect(level);

    // It never holds a clean note: the pitch trembles, and the voice breaks up.
    const shake = slowly(c.createOscillator());
    shake.frequency.value = 19 + 17 * this.random();
    const depth = c.createGain();
    depth.gain.value = pitch[1] * 0.19 * rasp;
    shake.connect(depth);
    for (const [times, share] of [[1, 0.5], [1.012, 0.42]] as const) {
      const voice = slowly(c.createOscillator());
      voice.type = 'sawtooth';
      voice.frequency.setValueAtTime(pitch[0] * times, start);
      voice.frequency.linearRampToValueAtTime(pitch[1] * times, start + seconds * 0.38);
      voice.frequency.linearRampToValueAtTime(pitch[2] * times, end);
      depth.connect(voice.frequency);
      const part = c.createGain();
      part.gain.value = share * (1 - air);
      voice.connect(part).connect(throat);
      voice.start(start);
      voice.stop(end + 0.02);
    }
    shake.start(start);
    shake.stop(end + 0.02);
    const breath = c.createBufferSource();
    breath.buffer = this.noise;
    breath.loop = true;
    const wind = c.createGain();
    wind.gain.value = air * 0.9;
    breath.connect(wind).connect(throat);
    breath.start(start, this.random() * 1.9);
    breath.stop(end + 0.02);

    const side = c.createStereoPanner();
    side.pan.value = Math.max(-1, Math.min(1, pan + aside));
    level.connect(dark).connect(side).connect(into);
    // What goes by brings its own echo.
    if (into !== this.muffle) return;
    const send = c.createGain();
    send.gain.value = 1.1 - 0.7 * near;
    side.connect(send).connect(this.hall);
  }

  /** A voice from a ruined throat. */
  private roar(seconds: number, freq: number, gain: number, pan: number): void {
    const c = this.context;
    const start = c.currentTime;
    if (!this.hasRoom(gain, start + seconds * 1.2, VOICE)) return;
    const level = c.createGain();
    level.gain.setValueAtTime(0, start);
    level.gain.linearRampToValueAtTime(gain, start + seconds * 0.22);
    level.gain.setValueAtTime(gain, start + seconds * 0.6);
    level.gain.exponentialRampToValueAtTime(0.001, start + seconds * 1.15);
    const mouth = slowly(c.createBiquadFilter());
    mouth.type = 'bandpass';
    mouth.Q.value = 1.1;
    mouth.frequency.setValueAtTime(330, start);
    mouth.frequency.linearRampToValueAtTime(760, start + seconds * 0.35);
    mouth.frequency.linearRampToValueAtTime(300, start + seconds * 1.1);
    const side = c.createStereoPanner();
    side.pan.value = Math.max(-1, Math.min(1, pan));
    for (const [times, share] of [[1, 0.5], [1.013, 0.4], [0.5, 0.45]] as const) {
      const voice = slowly(c.createOscillator());
      voice.type = 'sawtooth';
      voice.frequency.setValueAtTime(freq * times * 0.8, start);
      voice.frequency.linearRampToValueAtTime(freq * times * 1.35, start + seconds * 0.3);
      voice.frequency.linearRampToValueAtTime(freq * times * 0.7, start + seconds * 1.15);
      // It never holds a clean note.
      const shake = slowly(c.createOscillator());
      shake.frequency.value = 23 + times * 6;
      const depth = c.createGain();
      depth.gain.value = freq * 0.16;
      shake.connect(depth).connect(voice.frequency);
      const part = c.createGain();
      part.gain.value = share;
      voice.connect(part).connect(mouth);
      for (const node of [voice, shake]) {
        node.start(start);
        node.stop(start + seconds * 1.2);
      }
    }
    mouth.connect(level).connect(side).connect(this.growl);
  }

  private hiss(one: Hiss): void {
    const { filter, freq, to, q = 0.7, ...shape } = one;
    const { delay = 0 } = shape;
    if (delay > AHEAD) return this.make(delay, (delay) => this.hiss({ ...one, delay }));
    const c = this.context;
    const start = c.currentTime + delay;
    const long = (shape.attack ?? 0.002) + shape.decay;
    if (!this.hasRoom(shape.gain, start + long * 1.4)) return;
    const source = c.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const tone = slowly(c.createBiquadFilter());
    tone.type = filter;
    tone.Q.value = q;
    tone.frequency.setValueAtTime(freq, start);
    if (to) tone.frequency.exponentialRampToValueAtTime(to, start + long);
    source.connect(tone);
    source.start(start, this.random() * 1.9);
    source.stop(start + long * 1.4 + 0.02);
    this.finish(tone, shape, start);
  }

  private tone(one: Tone): void {
    const { wave = 'sine', freq, to, glide, ...shape } = one;
    const { delay = 0 } = shape;
    if (delay > AHEAD) return this.make(delay, (delay) => this.tone({ ...one, delay }));
    const c = this.context;
    const start = c.currentTime + delay;
    const long = (shape.attack ?? 0.002) + shape.decay;
    if (!this.hasRoom(shape.gain, start + long * 1.4)) return;
    const source = slowly(c.createOscillator());
    source.type = wave;
    source.frequency.setValueAtTime(freq, start);
    if (to) source.frequency.exponentialRampToValueAtTime(to, start + (glide ?? long));
    source.start(start);
    source.stop(start + long * 1.4 + 0.02);
    this.finish(source, shape, start);
  }

  /** Gives a sound its rise and fall, its side, and its echo. */
  private finish(source: AudioNode, { gain, attack = 0.002, decay, pan = 0, hall = 0, into = this.muffle }: Shape, start: number): void {
    // Too quiet to hear, and a sound can't fade away from nothing.
    if (!(gain > 1e-4)) return;
    const c = this.context;
    const level = c.createGain();
    level.gain.setValueAtTime(0, start);
    level.gain.linearRampToValueAtTime(gain, start + attack);
    level.gain.exponentialRampToValueAtTime(gain * 0.001, start + (attack + decay) * 1.35);
    const side = c.createStereoPanner();
    side.pan.value = Math.max(-1, Math.min(1, pan));
    source.connect(level).connect(side).connect(into);
    if (!hall) return;
    const send = c.createGain();
    send.gain.value = hall;
    side.connect(send).connect(this.hall);
  }

  private loop(rate = 1): AudioBufferSourceNode {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    source.playbackRate.value = rate;
    source.start();
    return source;
  }

  /** Samples that the browser can play: one row for both ears, or one for each. */
  private buffer(...ears: Float32Array[]): AudioBuffer {
    const buffer = this.context.createBuffer(ears.length, ears[0]!.length, this.context.sampleRate);
    ears.forEach((data, ear) => buffer.getChannelData(ear).set(data));
    return buffer;
  }
}

/** Sounds need a key press or click before the browser lets them play. Until then nothing happens. */
export class SoundPlayer {
  private context: AudioContext | null = null;
  private sounds: Sounds | null = null;
  private music: Music | null = null;
  private loudness = 0.8;
  private musicLoudness = 0.5;
  private musicWanted = false;
  private ambienceLoudness = 0.6;
  private asleep = false;
  /** Seconds until the next look whether the computer keeps up, and how much sound was missing at the last one. */
  private looksIn = 0;
  private lost = 0;

  /** Call from every key press and click. */
  wake(): void {
    this.asleep = false;
    if (this.context?.state === 'running') return;
    if (!this.context) {
      try {
        this.context = new AudioContext({ latencyHint: 'interactive' });
      } catch {
        return; // no sound device: the game works without
      }
      const { context } = this;
      // A phone call or other headphones can stop the sound. It goes on as soon as the browser allows it.
      context.onstatechange = () => {
        if (!this.asleep && context.state !== 'running' && context.state !== 'closed') void context.resume();
      };
      const to = speakers(this.context);
      this.sounds = new Sounds(this.context, Math.random, to);
      // A small computer starts with fewer of them, instead of finding out in the middle of a fight.
      if (navigator.hardwareConcurrency <= SMALL.cores) this.sounds.room = SMALL.room;
      this.sounds.volume = this.loudness;
      this.sounds.ambience.volume = this.ambienceLoudness;
      this.music = new Music(this.context, this.sounds.behind);
      this.music.volume = this.musicLoudness;
      if (this.musicWanted) void this.music.ready();
    }
    void this.context.resume();
  }

  /** After `sleep`, if it has ever been awake. */
  wakeAgain(): void {
    this.asleep = false;
    void this.context?.resume();
  }

  /** Silence while you are somewhere else. */
  sleep(): void {
    this.asleep = true;
    void this.context?.suspend();
  }

  set volume(value: number) {
    this.loudness = value;
    if (this.sounds) this.sounds.volume = value;
  }

  set musicVolume(value: number) {
    this.musicLoudness = value;
    if (this.music) this.music.volume = value;
  }

  set ambienceVolume(value: number) {
    this.ambienceLoudness = value;
    if (this.sounds) this.sounds.ambience.volume = value;
  }

  play(what: (sounds: Sounds) => void): void {
    if (this.sounds) this.safely(() => what(this.sounds!));
  }

  /** Loads the whole score, now that nothing more important is waiting. */
  loadMusic(): void {
    this.musicWanted = true;
    void this.music?.ready();
  }

  /** Call every frame. */
  playMusic(state: MusicState, dt: number): void {
    if (this.music) this.safely(() => this.music!.update(state, dt));
    this.looksIn -= dt;
    if (this.looksIn > 0) return;
    this.looksIn = 1;
    this.keepUp();
  }

  /** Some browsers tell how much sound the computer didn't finish in time. Then fewer parts sound at once: better a thinner crowd than silence. */
  private keepUp(): void {
    const lost = (this.context as { playbackStats?: { underrunDuration: number } } | null)?.playbackStats?.underrunDuration ?? 0;
    if (this.sounds && lost - this.lost > MISSED) this.sounds.room = Math.max(LEAST_ROOM, this.sounds.room * 0.7);
    this.lost = lost;
  }

  private safely(what: () => void): void {
    if (this.context?.state !== 'running') return;
    try {
      what();
    } catch (error) {
      // A sound that fails is a pity. It must never stop the game.
      console.error(error);
    }
  }
}
