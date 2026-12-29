import * as THREE from 'three';
import { EXPRESS, PILLARS } from '../config/tuning';
import { smooth } from '../player/motion';
import type { Part, PartName } from './ragdoll';

/** Seconds before the train strikes at which the last shock throws the body over the edge of the platform. */
const TIPS = 0.42;
/** Seconds between two shocks. */
const EVERY = [0.24, 0.44] as const;
/** This much room it needs beside a column, in metres, measured from the middle of the column. */
const CLEARS = 1.02;
/** Metres per second squared. */
const GRAVITY = 9.8;
/** It steps no further than this, in metres. */
const STRIDE = 0.62;

interface Foot {
  readonly side: 1 | -1;
  readonly ankle: Part;
  readonly toes: Part | undefined;
  /** How far along the way it stands. */
  s: number;
  readonly at: THREE.Vector3;
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  /** 0 to 1 while it swings, 1 once it stands. */
  swing: number;
  lasts: number;
}

/** Something that swings back to its place like a spring. */
class Sway {
  value = 0;
  speed = 0;
  constructor(private readonly stiff: number, private readonly damp: number) {}
  update(dt: number, goal = 0): void {
    this.speed += ((goal - this.value) * this.stiff - this.speed * this.damp) * dt;
    this.value += this.speed * dt;
  }
}

/**
 * A dead body that the shaking ground doesn't let fall. It hangs from its hips like a puppet with one string: every shock throws it up a
 * little and closer to the track, its feet stumble after it, its knees give way and are jolted straight again, and
 * everything above just flops about. It gets to the edge at the moment the train does, and the last shock throws it over.
 */
export class Stagger {
  /** Shocks since somebody asked, from 0 to 1 each. */
  readonly shocks: number[] = [];
  /** It has gone over the edge, and nothing holds it any more. */
  gone = false;
  private time = 0;
  private readonly feet: readonly Foot[];
  private readonly way: readonly THREE.Vector3[];
  private readonly long: number;
  /** Heights of the hips and of the ankles while it stood, and from its hips to its chest. */
  private readonly stood: number;
  private readonly ankles: number;
  private readonly trunk: number;
  /** How much bigger it is than its resting skeleton. */
  private readonly size: number;
  /** Seconds the whole way takes, once that is known. */
  private lasts = 0;
  private nextShock = 0.05;
  /** The whole body is in the air: how high, and how fast it goes up. */
  private readonly hop = { at: 0, speed: 0 };
  /** Knees that give way, 0 to 1, and a body that leans along the way and across it, in metres at the chest. */
  private readonly sag = new Sway(95, 9);
  private readonly lean = new Sway(34, 4.2);
  private readonly tilt = new Sway(30, 4);
  private readonly turned = new Sway(22, 5);
  /** It is down on its knees until this moment. */
  private kneels: readonly [from: number, to: number] = [0, 0];
  private tips = 0;

  /** `parts` are those of the body, `facing` is where it looked. */
  constructor(private readonly parts: ReadonlyMap<PartName, Part>, private readonly facing: number, private readonly step: number, private readonly random: () => number) {
    const { at: hips } = parts.get('hips')!;
    const [l, r] = [parts.get('ankle_l')!, parts.get('ankle_r')!];
    this.stood = hips.y;
    this.ankles = Math.min(l.at.y, r.at.y);
    this.trunk = parts.get('chest')!.at.distanceTo(hips);
    this.size = this.trunk / parts.get('chest')!.rest.distanceTo(parts.get('hips')!.rest);
    this.way = wayFrom(hips);
    this.long = this.way.slice(1).reduce((sum, to, i) => sum + to.distanceTo(this.way[i]!), 0);
    this.feet = ([[1, l, 'toes_l'], [-1, r, 'toes_r']] as const).map(([side, ankle, toes]) => ({
      side, ankle, toes: parts.get(toes), s: 0, at: ankle.at.clone().setY(this.ankles), from: ankle.at.clone(), to: ankle.at.clone(), swing: 1, lasts: 0.2,
    }));
  }

  /** `eta` is how many seconds are left until the train strikes. */
  update(eta: number): void {
    const { step, random } = this;
    this.time += step;
    const left = eta - TIPS;
    if (this.lasts === 0) {
      this.lasts = Math.max(0.6, left);
      // Halfway there its legs give way for a moment.
      const at = this.lasts * between(0.36, 0.5, random());
      if (this.lasts > 1.5) this.kneels = [at, at + between(0.34, 0.44, random())];
    }
    if (left <= 0 && this.tips === 0) this.throwOver();
    if (this.tips > 0) this.tips += step;

    // Where it ought to be by now. It never gets there in a straight line: it is torn forwards and struggles back.
    const share = Math.min(1, 1 - left / this.lasts);
    const wanted = this.long * share ** 1.2 + 0.16 * Math.sin(this.time * 7.1) * Math.sin(Math.PI * Math.max(0, share));
    this.nextShock -= step;
    if (this.nextShock <= 0 && this.tips === 0) this.shock(between(0.45, 1, random()));
    this.move(Math.min(this.long, Math.max(0, wanted)));
    this.tremble();
  }

  /** The ground jumps, and the body with it. */
  private shock(force: number): void {
    const { random, parts, step } = this;
    this.nextShock = between(...EVERY, random());
    this.shocks.push(force);
    this.hop.speed = 0.7 + 1.05 * force;
    along(this.way, this.mean, spot, ahead);
    this.lean.speed += force * between(0.6, 2.6, random());
    this.tilt.speed += between(-2.2, 2.2, random()) * force;
    this.turned.speed += between(-4.5, 3, random()) * force;
    for (const { name, last } of parts.values()) {
      const loose = LOOSE.test(name) ? 1.7 : 0.45;
      last.y -= this.hop.speed * step * (/wrist|elbow/.test(name) ? between(-0.3, 1.1, random()) : between(0.8, 1.2, random()));
      last.x -= (ahead.x * 0.5 + between(-loose, loose, random())) * force * step;
      last.z -= (ahead.z * 0.5 + between(-loose, loose, random())) * force * step;
    }
  }

  /** The last shock, just before the train strikes. */
  private throwOver(): void {
    this.shock(1);
    this.tips = this.step;
    for (const { at, last } of this.parts.values()) {
      const high = Math.min(1.5, at.y / this.stood);
      last.x += (0.5 + 1.25 * high) * this.step;
      last.y -= 0.5 * this.step;
    }
  }

  /** How far both feet are along the way. */
  private get mean(): number {
    return (this.feet[0]!.s + this.feet[1]!.s) / 2;
  }

  private move(wanted: number): void {
    const { parts, step, hop, feet, sag, lean, tilt, turned, random, stood, trunk } = this;
    // Up in the air, and down through the knees.
    if (hop.at > 0 || hop.speed > 0) {
      hop.speed -= GRAVITY * step;
      hop.at += hop.speed * step;
      if (hop.at <= 0) {
        sag.speed += -hop.speed * between(1.5, 2.6, random());
        hop.at = hop.speed = 0;
      }
    }
    const down = this.time > this.kneels[0] && this.time < this.kneels[1];
    sag.update(step, down ? 0.62 : 0.1);
    lean.update(step, down ? 0.3 : 0.1 + 0.12 * Math.sin(this.time * 9.3));
    tilt.update(step, 0.1 * Math.sin(this.time * 6.1 + 2));
    // It turns towards the track little by little.
    turned.update(step, -0.95 * smooth(0, this.long * 0.8, this.mean));
    const yaw = this.facing + turned.value;
    front.set(Math.sin(yaw), 0, Math.cos(yaw));
    left.set(front.z, 0, -front.x);

    this.walk(wanted);
    // The hips hang between the feet, and everything else hangs on the hips.
    const hold = this.tips === 0 ? 1 : Math.max(0, 1 - this.tips / 0.16);
    const sunk = Math.min(1, Math.max(0, sag.value));
    along(this.way, this.mean, spot, ahead);
    goal.addVectors(feet[0]!.at, feet[1]!.at).multiplyScalar(0.5).addScaledVector(ahead, lean.value * 0.3);
    goal.y = stood * (0.985 - 0.6 * sunk) + hop.at;
    this.pull('hips', goal, 15, 0.3 * hold);
    for (const [name, side] of [['hip_l', 1], ['hip_r', -1]] as const) {
      const hip = parts.get(name);
      if (hip) this.pull(name, other.copy(goal).addScaledVector(left, side * 0.105).setY(goal.y + (hip.rest.y - parts.get('hips')!.rest.y)), 14, 0.16 * hold);
    }
    // A dead back slumps forwards.
    const across = Math.min(0.5 * trunk, lean.value * trunk * 1.2);
    const aside = Math.max(-0.4 * trunk, Math.min(0.4 * trunk, tilt.value * trunk));
    chest.copy(goal).addScaledVector(ahead, across).addScaledVector(front, 0.16 * trunk + 0.3 * trunk * sunk).addScaledVector(other.set(ahead.z, 0, -ahead.x), aside);
    chest.y = goal.y + Math.sqrt(Math.max(0.3 * trunk * trunk, trunk * trunk - (chest.x - goal.x) ** 2 - (chest.z - goal.z) ** 2));
    this.pull('chest', chest, 11, 0.13 * hold);
    this.pull('belly', other.lerpVectors(goal, chest, 0.45), 11, 0.1 * hold);
    for (const [name, side] of [['shoulder_l', 1], ['shoulder_r', -1]] as const) this.pull(name, other.copy(chest).addScaledVector(left, side * 0.19).setY(chest.y + 0.1), 9, 0.05 * hold);
    // The neck still holds a little, or the head would lie on its back.
    this.pull('neck', other.copy(chest).addScaledVector(front, 0.05).setY(chest.y + 0.24), 9, 0.06 * hold);
    this.pull('skull', other.copy(chest).addScaledVector(front, 0.2).setY(chest.y + 0.33), 7, 0.035 * hold);

    const stands = this.tips === 0 ? 1 : Math.max(0, 1 - Math.max(0, this.tips - 0.1) / 0.08);
    for (const foot of feet) {
      const lifted = foot.swing < 1 ? Math.sin(Math.PI * foot.swing) * 0.11 : 0;
      other.copy(foot.at).setY(this.ankles + Math.max(lifted, hop.at * 0.85));
      this.pull(foot.ankle.name, other, 46, 0.62 * stands);
      if (foot.toes) this.pull(foot.toes.name, spot.copy(other).addScaledVector(front, 0.15).addScaledVector(left, foot.side * 0.03).setY(Math.max(0.03, other.y - this.ankles * 0.75 - lifted * 0.35)), 46, 0.5 * stands);
    }
    if (this.tips > 0.18) this.gone = true;
    // Knees bend to where the body faces, and never to the side.
    for (const s of ['l', 'r'] as const) {
      const [hip, knee, ankle] = [parts.get(`hip_${s}`), parts.get(`knee_${s}`), parts.get(`ankle_${s}`)];
      if (!hip || !knee || !ankle) continue;
      const thigh = knee.rest.distanceTo(hip.rest) * this.size;
      other.addVectors(hip.at, ankle.at).multiplyScalar(0.5);
      const half = hip.at.distanceTo(ankle.at) / 2;
      other.addScaledVector(front, Math.sqrt(Math.max(0.0004, thigh * thigh - half * half)));
      this.pull(knee.name, other, 30, 0.3 * hold);
    }
  }

  /** One foot after the other stumbles to where the body is thrown. */
  private walk(wanted: number): void {
    const { feet, step, random, long } = this;
    for (const foot of feet) {
      if (foot.swing >= 1) continue;
      foot.swing = Math.min(1, foot.swing + step / foot.lasts);
      foot.at.lerpVectors(foot.from, foot.to, foot.swing * foot.swing * (3 - 2 * foot.swing));
    }
    if (this.tips > 0 || feet.some(({ swing }) => swing < 1)) return;
    // The one that is furthest from where it should be. While it waits for the train that is now one and now the other.
    const [near, far] = feet[0]!.s < feet[1]!.s === wanted > this.mean ? [feet[1]!, feet[0]!] : [feet[0]!, feet[1]!];
    const off = wanted - far.s;
    if (Math.abs(off) < 0.13 && random() > step * 2) return;
    const most = Math.abs(off) > 0.4 ? STRIDE * 1.9 : STRIDE;
    const reach = Math.min(most, Math.max(-most, off + Math.sign(off) * 0.17));
    far.s = Math.min(long, Math.max(0, far.s + reach));
    // Never further apart than its legs are long.
    far.s = Math.min(near.s + STRIDE, Math.max(near.s - STRIDE, far.s));
    along(this.way, far.s, far.to, ahead);
    far.to.addScaledVector(left, far.side * between(0.1, 0.17, random()));
    far.to.z += between(-0.06, 0.06, random());
    far.to.x = Math.max(EXPRESS.edge - 0.12, far.to.x);
    far.to.y = this.ankles;
    far.from.copy(far.at);
    far.swing = 0;
    // The later it is, the faster it stumbles.
    far.lasts = between(0.15, 0.2, random()) * (Math.abs(off) > 0.45 ? 0.75 : 1);
  }

  /** The current and the ground shake every part of it, each in its own time. */
  private tremble(): void {
    const { time, step } = this;
    let n = 0;
    for (const { name, last } of this.parts.values()) {
      n += 1.7;
      const force = SHAKES[name.replace(/_[lr]$/, '')] ?? 0;
      if (force === 0) continue;
      const by = force * step * step;
      last.x -= by * Math.sin(time * 71 + n * 2.3);
      last.y -= by * 0.6 * Math.sin(time * 83 + n * 1.1);
      last.z -= by * Math.sin(time * 64 + n * 3.1);
    }
  }

  /** Drives a part to a place: `rate` is how soon it wants to be there, and `share` how much of its own speed it gives up for that. */
  private pull(name: PartName, to: THREE.Vector3, rate: number, share: number): void {
    const part = this.parts.get(name);
    if (!part || share <= 0) return;
    const { at, last } = part;
    last.x += (at.x - last.x - (to.x - at.x) * rate * this.step) * share;
    last.y += (at.y - last.y - (to.y - at.y) * rate * this.step) * share;
    last.z += (at.z - last.z - (to.z - at.z) * rate * this.step) * share;
  }
}

/** What flies about by itself. */
const LOOSE = /wrist|elbow|skull|face/;
/** How hard each part trembles, in metres per second squared. */
const SHAKES: Partial<Record<string, number>> = { skull: 120, face: 120, wrist: 190, elbow: 120, shoulder: 60, chest: 46, belly: 30, hips: 30, knee: 80 };

/** The way to the edge of the platform, around the columns. */
export function wayFrom({ x, z }: { readonly x: number; readonly z: number }): THREE.Vector3[] {
  const start = new THREE.Vector3(x, 0, z);
  const { edge } = EXPRESS;
  // The first column on its way, and the side of it that is closer.
  const column = PILLARS.filter((p) => p.x - p.halfSize < x && Math.abs(z + p.distance) < CLEARS).sort((a, b) => b.x - a.x)[0];
  if (!column) return [start, new THREE.Vector3(Math.min(edge, x), 0, z)];
  const beside = -column.distance + (z + column.distance >= 0 ? CLEARS : -CLEARS);
  const corner = Math.min(x, Math.max(x - 0.9, column.x + column.halfSize + 0.5));
  return [start, new THREE.Vector3(corner, 0, beside), new THREE.Vector3(edge, 0, beside)];
}

/** A place so many metres along the way, and which way it goes on from there. */
function along(way: readonly THREE.Vector3[], s: number, out: THREE.Vector3, goes: THREE.Vector3): void {
  for (let i = 1; i < way.length; i++) {
    const [from, to] = [way[i - 1]!, way[i]!];
    const far = from.distanceTo(to);
    if (far > 1e-4) goes.subVectors(to, from).divideScalar(far);
    if (s <= far || i === way.length - 1) {
      out.copy(from).addScaledVector(goes, Math.min(s, far));
      return;
    }
    s -= far;
  }
}

const between = (low: number, high: number, share: number): number => low + (high - low) * share;

const front = new THREE.Vector3();
const left = new THREE.Vector3();
const ahead = new THREE.Vector3(-1, 0, 0);
const spot = new THREE.Vector3();
const goal = new THREE.Vector3();
const chest = new THREE.Vector3();
const other = new THREE.Vector3();
