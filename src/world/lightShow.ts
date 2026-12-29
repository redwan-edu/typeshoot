/** Brightness of each group of lights, from 0 to about 1. Order matches the baked light maps. */
export interface LightLevels {
  steady: number;
  flicker: number;
  train: number;
  red: number;
}

export type StationEvent = 'sparks' | 'rumble' | 'blackout';

const EVENTS: readonly StationEvent[] = ['sparks', 'rumble', 'blackout'];

/** Shortest time between two flashes. Keeps every light at or under 3 flashes a second. */
export const MIN_FLASH_GAP = 0.36;

/** Decides how the station's lights behave over time. Knows nothing about graphics. */
export class LightShow {
  readonly levels: LightLevels = { steady: 1, flicker: 1, train: 1, red: 0.6 };
  /** Strength of a passing train's rumble, 0 to 1. */
  rumble = 0;
  /** How hard the ground shakes for another reason, 0 to 1. */
  quake = 0;

  /** 1 while the whole station is dark. */
  blackout = 0;

  /** For players who can't bear flashing: lamps burn evenly, and every change of light is slow and small. */
  gentle = false;

  /** How much brighter than usual every lamp burns now. 0 is as always. */
  private bright = 0;
  private swells: { time: number; readonly lasts: number; readonly by: number; readonly dies: boolean } | null = null;
  private darkFor = 0;
  /** Groups that are switched off for good, until `restore`. */
  private readonly off = new Set<keyof LightLevels>();
  private readonly power: LightLevels = { steady: 1, flicker: 1, train: 1, red: 1 };
  private time = 0;
  private flickerOn = true;
  private flickerIn = 2;
  private flashesLeft = 0;
  private trainDipFor = 0;
  private trainDipIn = 5;
  private deadFor = 0;
  private rumbleFor = 0;
  private eventIn = 14;
  private lastEvent: StationEvent | null = null;

  constructor(private readonly random: () => number = Math.random) {}

  /** Advances the lights. Returns an event that starts now, if any. */
  update(dt: number): StationEvent | null {
    this.time += dt;
    let started: StationEvent | null = null;
    this.eventIn -= dt;
    if (this.eventIn <= 0) {
      this.eventIn = this.between(16, 34);
      const choices = EVENTS.filter((e) => e !== this.lastEvent);
      started = choices[Math.floor(this.random() * choices.length)]!;
      this.start(started);
    }
    this.darkFor = Math.max(0, this.darkFor - dt);
    // Out in an instant; the tubes need a little longer to come back.
    this.blackout += ((this.darkFor > 0 ? 1 : 0) - this.blackout) * (1 - Math.exp(-dt * (this.gentle ? 2.2 : this.darkFor > 0 ? 26 : 9)));
    if (this.blackout < 0.004) this.blackout = 0;
    for (const group of Object.keys(this.power) as (keyof LightLevels)[]) {
      if (this.off.has(group)) this.power[group] *= Math.exp(-dt * (this.gentle ? 3 : 24));
      else this.power[group] = 1 - this.blackout;
    }
    this.updateSwell(dt);
    this.updateFlicker(dt);
    this.updateTrain(dt);
    this.updateRumble(dt);
    this.levels.red = (this.gentle ? 0.62 : 0.62 + 0.38 * Math.sin(this.time * 2.4)) * this.power.red * this.boost;
    return started;
  }

  /** Every lamp glows up once, softly, and goes back to normal. */
  pulse(): void {
    if (!this.swells && !this.gentle) this.swells = { time: 0, lasts: 0.75, by: 0.85, dies: false };
  }

  /** Far too much current: everything burns up brightly, then all of it goes out for a moment. */
  surge(): void {
    this.swells = { time: 0, lasts: SURGES, by: this.gentle ? 0.3 : 2.1, dies: !this.gentle };
  }

  private get boost(): number {
    return 1 + this.bright;
  }

  private updateSwell(dt: number): void {
    const { swells } = this;
    if (!swells) return;
    swells.time += dt;
    const t = Math.min(1, swells.time / swells.lasts);
    // Up fast and down slowly. A surge climbs to its end and breaks off there.
    this.bright = swells.by * (swells.dies ? Math.min(1, t * 4) * (0.75 + 0.25 * t) : Math.min(1, t * 5) * (1 - t) ** 1.5 * 1.35);
    if (t < 1) return;
    this.bright = 0;
    this.swells = null;
    if (swells.dies) this.goDark(0.28);
  }

  /** A group of lamps dies. */
  turnOff(group: keyof LightLevels): void {
    this.off.add(group);
  }

  /** Every lamp goes out for a few seconds. */
  goDark(seconds: number): void {
    this.darkFor = seconds;
  }

  /** Everything works again. */
  restore(): void {
    this.off.clear();
    this.swells = null;
    this.bright = 0;
    this.darkFor = this.blackout = this.quake = 0;
    for (const group of Object.keys(this.power) as (keyof LightLevels)[]) {
      if (this.power[group] < 1) this.levels[group] = 1;
      this.power[group] = 1;
    }
  }

  start(event: StationEvent): void {
    this.lastEvent = event;
    if (event === 'blackout') this.deadFor = this.between(4, 7);
    if (event === 'rumble') this.rumbleFor = RUMBLE_TIME;
  }

  private updateFlicker(dt: number): void {
    this.deadFor = Math.max(0, this.deadFor - dt);
    this.flickerIn -= dt;
    if (this.flickerIn <= 0) {
      if (this.flickerOn) {
        this.flickerOn = false;
        if (this.flashesLeft === 0) this.flashesLeft = 1 + Math.floor(this.random() * 3);
        this.flickerIn = this.between(0.08, 0.16);
      } else {
        this.flickerOn = true;
        this.flashesLeft--;
        this.flickerIn = this.flashesLeft > 0 ? this.between(MIN_FLASH_GAP, 0.6) : this.between(1.5, 6);
      }
    }
    const target = this.gentle ? 0.94 : this.deadFor > 0 ? 0 : this.flickerOn ? 0.94 + 0.06 * Math.sin(this.time * 37) : 0.12;
    this.levels.flicker += (target * this.power.flicker * this.boost - this.levels.flicker) * Math.min(1, dt * (this.gentle ? 3 : 28));
  }

  private updateTrain(dt: number): void {
    this.trainDipIn -= dt;
    this.trainDipFor = Math.max(0, this.trainDipFor - dt);
    if (this.trainDipIn <= 0) {
      this.trainDipIn = this.between(2.5, 9);
      this.trainDipFor = this.between(0.1, 0.5);
    }
    const target = this.gentle ? 0.92 : this.trainDipFor > 0 ? 0.35 : 0.92 + 0.08 * Math.sin(this.time * 3.1);
    this.levels.train += (target * this.power.train * this.boost - this.levels.train) * Math.min(1, dt * (this.gentle ? 3 : 14));
  }

  private updateRumble(dt: number): void {
    this.rumbleFor = Math.max(0, this.rumbleFor - dt);
    const done = 1 - this.rumbleFor / RUMBLE_TIME;
    this.rumble = Math.max(this.quake, this.rumbleFor > 0 ? Math.sin(done * Math.PI) : 0);
    this.levels.steady = (1 - this.rumble * (this.gentle ? 0.12 : 0.18 + 0.12 * Math.sin(this.time * 9))) * this.power.steady * this.boost;
  }

  private between(low: number, high: number): number {
    return low + this.random() * (high - low);
  }
}

const RUMBLE_TIME = 5;
/** Seconds that far too much current flows before the lamps give out. */
export const SURGES = 0.95;
