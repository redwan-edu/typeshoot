import { EXPRESS } from '../config/tuning';

/** Someone tall who has died. */
interface Fallen {
  readonly id: number;
  /** How far ahead he stood. */
  readonly distance: number;
}

/**
 * The train on the free track. It only comes when a tall zombie has died: the ground shakes from that moment on, his body
 * stumbles towards the track, and the train rushes by with a wave of blue light around it. The middle of it strikes him and takes
 * him along. All of it runs on the world's time, and the scene itself decides how slow that is. Places are measured along
 * the track like everything ahead of the barricade.
 */
export class Express {
  /** Seconds since it set out, or null while the track is quiet. */
  time: number | null = null;
  /** Seconds since the last tall one died, for as long as anything is still going on. */
  private shaking: number | null = null;
  /** Those whom the next train takes, and seconds until it may set out for them. */
  private waiting: (Fallen & { left: number })[] = [];
  /** Those whom this train is here for, and how far behind its nose it strikes them. */
  private strikes: (Fallen & { readonly behind: number })[] = [];

  /** Someone tall has died here. The further he is from the track, the longer it takes him to get there. */
  call({ id, x, distance }: Fallen & { readonly x: number }): void {
    const [least, more] = EXPRESS.waits;
    const needs = least + more * Math.max(0, x - EXPRESS.edge);
    this.shaking ??= 0;
    // Whoever dies while a train is passing is taken by one of its last carriages, if there is enough time.
    const behind = [0, 1, 2].map((n) => EXPRESS.strikes + n * EXPRESS.long).find((at) => this.time !== null && strikesAt(distance, at) - this.time > needs + LATEST);
    if (behind === undefined) this.waiting.push({ id, distance, left: needs });
    else this.strikes.push({ id, distance, behind });
  }

  /** It is on its way, or about to be. Nobody should step onto the track now. */
  get due(): boolean {
    return this.time !== null || this.waiting.length > 0;
  }

  /** How far ahead of the barricade the nose of the train is. */
  get nose(): number | null {
    return this.time === null ? null : EXPRESS.from + EXPRESS.speed * this.time;
  }

  /** Seconds until the train strikes this one, who is this far ahead now. Below 0 it has. Null if none comes for him. */
  arrives(id: number, distance: number): number | null {
    const struck = this.strikes.find((one) => one.id === id);
    if (struck) return strikesAt(distance, struck.behind) - this.time!;
    const waits = this.waiting.find((one) => one.id === id);
    if (!waits) return null;
    // The one that is still on the track has to be gone first.
    const other = this.time === null ? 0 : LASTS - this.time;
    return other + Math.max(0, waits.left) + strikesAt(distance);
  }

  /** Seconds until it strikes someone, or null if there is nobody left to strike. */
  get strikesIn(): number | null {
    const all = this.time === null
      ? this.waiting.map(({ left, distance }) => Math.max(0, left) + strikesAt(distance))
      : this.strikes.map(({ distance, behind }) => strikesAt(distance, behind) - this.time!).filter((left) => left > 0);
    return all.length === 0 ? null : Math.min(...all);
  }

  /** How hard the ground shakes, 0 to 1. */
  get quake(): number {
    if (this.shaking === null) return 0;
    const { nose } = this;
    const starts = Math.min(1, this.shaking / 0.16);
    if (nose === null) return starts * 0.72;
    // At its worst while the train is beside you, and it dies away with the train.
    const near = smooth(EXPRESS.from, 0, nose);
    const tail = nose - EXPRESS.carriages * EXPRESS.long;
    return starts * (0.72 + 0.28 * near) * smooth(26, -6, tail);
  }

  /** Speed of the world while this goes on: 1 is normal. */
  get pace(): number {
    return this.paceAfter(0);
  }

  /** The same, so many seconds of the world's time from now. */
  private paceAfter(seconds: number): number {
    if (this.shaking === null) return 1;
    const { slow } = EXPRESS;
    let pace = 1;
    for (const { distance, behind } of this.strikes) pace = Math.min(pace, paceAround(this.time! + seconds - strikesAt(distance, behind)));
    for (const { distance, left } of this.waiting) {
      const running = seconds - left;
      if (this.time === null && left >= 0 && running > 0) pace = Math.min(pace, paceAround(running - strikesAt(distance)));
      else {
        // Whoever has to wait for the next train only shakes. And if somebody holds it up, time goes on as usual until it comes.
        const held = this.time === null ? smooth(0.5, 1.3, -left) : 1;
        pace = Math.min(pace, slow.quake + (1 - slow.quake) * held);
      }
    }
    // It doesn't slow down from one moment to the next.
    return 1 - (1 - pace) * smooth(0, 0.07, this.shaking + seconds);
  }

  /** Seconds of your own time that so many seconds of the world take from now on, if nothing holds the train up. */
  takes(seconds: number): number {
    const step = 1 / 50;
    let own = 0;
    for (let t = 0; t < seconds; t += step) own += Math.min(step, seconds - t) / this.paceAfter(t + step / 2);
    return own;
  }

  /** `dt` is the world's time. `clear` is false while someone alive is still crossing the track. */
  update(dt: number, clear: boolean): void {
    if (this.shaking !== null) this.shaking += dt;
    for (const one of this.waiting) one.left -= dt;
    if (this.time === null) {
      if (!clear || !this.waiting.some(({ left }) => left <= 0)) return;
      // Whoever died at nearly the same moment goes along.
      const along = this.waiting.filter(({ left }) => left <= EXPRESS.together);
      this.waiting = this.waiting.filter((one) => !along.includes(one));
      this.strikes = along.map((one) => ({ ...one, behind: EXPRESS.strikes }));
      this.time = 0;
      return;
    }
    this.time += dt;
    if (this.time > LASTS) {
      this.time = null;
      this.strikes = [];
      if (this.waiting.length === 0) this.shaking = null;
    }
  }
}

/** Seconds until all of it is gone, and seconds that someone who dies while it passes needs at least, besides his way to the track. */
const LASTS = (EXPRESS.gone + EXPRESS.carriages * EXPRESS.long - EXPRESS.from) / EXPRESS.speed;
const LATEST = 0.9;

/** Seconds from the moment it sets out until it strikes there: usually with its middle carriage. */
const strikesAt = (distance: number, behind: number = EXPRESS.strikes): number => (distance + behind - EXPRESS.from) / EXPRESS.speed;

/** Speed of the world, so many seconds after the train strikes. Below 0 that is still to come. */
function paceAround(after: number): number {
  const { passes, strikes } = EXPRESS.slow;
  if (after < 0) return passes + (strikes - passes) * smooth(-0.34, -0.1, after);
  const gone = strikes + (passes - strikes) * smooth(0.12, 0.42, after);
  return gone + (1 - gone) * smooth(0.6, 1.25, after);
}

function smooth(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}
