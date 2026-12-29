import * as THREE from 'three';
import type { ZombieKind } from '../config/tuning';
import type { Attack, Glob, Zombie } from '../core/simulation';
import { chooseHit, type HitPlace, type HitSpot } from './hitSpots';
import type { Moves } from './moves';
import type { Lands, LoosePiece } from './loosePiece';
import { Puppet, type Surroundings } from './puppet';
import type { Ball } from './ragdoll';
import { BURNS } from './zombieMaterial';
import type { ZombieModel } from './zombieModel';

/** The models that are loaded so far. */
export type ZombieModels = Partial<Record<ZombieKind, ZombieModel>>;

/** Where a laser landed, in the station's coordinates. */
export interface Wound {
  readonly point: THREE.Vector3;
  /** Away from the surface. */
  readonly out: THREE.Vector3;
  readonly armour: boolean;
}

/** What a hit leaves behind. */
export interface Mark {
  readonly cold: boolean;
  /** 1 is the width of a burn. */
  readonly size: number;
}
export const BURN: Mark = { cold: false, size: 1 };

/** Seconds a burn mark keeps smoking, and the one that killed it. */
const SMOKES = 1.6;
const SMOULDERS = 8;
/** Seconds it takes to turn to ash, and how far along it no longer casts a shadow. */
const CRUMBLES = 2.6;
const THIN = 0.4;

/** Zombies farther away than this are drawn in any order. */
const NEAR = 30;

/** A zombie in the scene, plus the words on its foreheads and its burns. */
export class ZombieView {
  /** One for each head. */
  readonly labels: readonly HTMLElement[];
  readonly puppet: Puppet;
  private readonly burning: { spot: HitSpot; left: number; next: number; readonly lasts: number }[] = [];
  private burns = 0;
  /** Where lasers can land. Fewer once a part has come off. */
  private spots: readonly HitSpot[];
  private lastPlace: HitPlace | null = null;
  /** Which side the last laser hit: -1 its right, 1 its left. */
  side = 0;
  private readonly lost = new Set<string>();
  /** Parts of it that lie around by themselves. */
  readonly loose: LoosePiece[] = [];
  /** The spot that killed it, on the resting body. Ash starts from there. */
  private readonly struck = new THREE.Vector3();
  private crumbling = false;

  constructor(readonly id: number, readonly model: ZombieModel, moves: Moves, outfit?: string) {
    this.puppet = new Puppet(model, moves, Math.random, outfit);
    this.spots = this.puppet.body.spots;
    this.labels = this.puppet.foreheads.map(() => {
      const label = document.createElement('div');
      label.className = 'word';
      return label;
    });
  }

  get forehead(): THREE.Vector3 {
    return this.puppet.foreheads[0]!;
  }

  /** `smoulder` is called for every spot that gives off smoke now. `cold` is 0 to 1. */
  update(zombie: Zombie, { attack, globs }: { readonly attack: Attack | null; readonly globs: readonly Glob[] }, aim: THREE.Vector3, dt: number, light: Surroundings, eye: THREE.Vector3, cold: number, smoulder: (point: THREE.Vector3) => void, pile?: (x: number, z: number) => number): void {
    const { puppet } = this;
    const { x, distance, height, facing, doing } = zombie;
    puppet.update({ x, distance, height, facing, doing, eye, aim: attack?.zombieId === zombie.id ? aim : null, globs: globs.filter((g) => g.zombieId === zombie.id), ...(pile && { pile }) }, dt);
    puppet.body.look.uFrost.value = cold;
    this.show(dt, light, eye, x, distance, smoulder);
  }

  /** Already dead, but nothing has reached it yet: it just stands there. */
  linger(dt: number, light: Surroundings, eye: THREE.Vector3, smoulder: (point: THREE.Vector3) => void): void {
    this.puppet.stay(dt);
    const { x, z } = this.puppet.group.position;
    this.show(dt, light, eye, x, -z, smoulder);
  }

  /** Dead on the floor. The puppet moves it; this keeps its look up to date. */
  lie(dt: number, light: Surroundings, eye: THREE.Vector3, at: THREE.Vector3, smoulder: (point: THREE.Vector3) => void): void {
    const { uFrost } = this.puppet.body.look;
    uFrost.value = Math.max(0, uFrost.value - dt * 0.3);
    this.show(dt, light, eye, at.x, -at.z, smoulder, 2.5);
  }

  /** `simpler` treats it as if it were this many metres further away. */
  private show(dt: number, light: Surroundings, eye: THREE.Vector3, x: number, distance: number, smoulder: (point: THREE.Vector3) => void, simpler = 0): void {
    const { body } = this.puppet;
    // In a blackout only the words glow.
    body.look.uGlow.value *= 1 - light.show.blackout;
    const { uFlash, uAsh } = body.look;
    if (uFlash.value.x >= 0) uFlash.value.x = uFlash.value.x > 1 ? -1 : uFlash.value.x + dt;
    if (this.crumbling) {
      uAsh.value = Math.min(1, uAsh.value + dt / CRUMBLES);
      if (uAsh.value > THIN) body.shade(false);
    }
    for (let i = 0; i < Math.min(this.burns, BURNS); i++) body.look.uBurns.value[i]!.w += dt;
    for (const burn of this.burning) {
      burn.left -= dt;
      burn.next -= dt;
      if (burn.next > 0) continue;
      burn.next = (0.05 + 0.16 * (1 - burn.left / burn.lasts)) * (burn.lasts > SMOKES ? 1.8 : 1);
      body.whereIs(burn.spot, point, normal);
      smoulder(point);
    }
    if (this.burning.some((burn) => burn.left <= 0)) this.burning.splice(0, this.burning.length, ...this.burning.filter((burn) => burn.left > 0));
    body.setDetail(Math.hypot(eye.x - x, eye.z + distance) + simpler);
    this.nearestFirst(eye, Math.hypot(eye.x - x, eye.z + distance));
    light.probes.sample(x, distance, light.show.levels, body.look.uProbe.value);
  }

  /** Zombies hide each other, and The Hive's bodies do too. Drawn from the nearest to the farthest, most of what is hidden costs nothing. The station comes first: drawn after them it takes longer. */
  private nearestFirst(eye: THREE.Vector3, away: number): void {
    const { foreheads, body } = this.puppet;
    for (const holder of body.root.children) holder.renderOrder = Math.min(NEAR, away);
    if (foreheads.length < 2) return;
    foreheads.forEach((at, i) => {
      for (const part of ['head', 'body']) {
        const piece = body.pieces.get(`${part}_${i + 1}`);
        if (piece) piece.renderOrder = Math.min(NEAR, at.distanceTo(eye) + (part === 'body' ? 0.3 : 0));
      }
    });
  }

  /** Hit by something from `from`. Leaves a mark, makes the body flinch, and tells where it landed. The last letter goes for `head`. */
  hit(from: THREE.Vector3, final: boolean, head = 0, mark: Mark = BURN): Wound {
    const { puppet } = this;
    const { body } = puppet;
    // Letters burn their way over the body.
    const roll = Math.random();
    const places: HitPlace[] = (['body', 'arm', 'leg', 'head'] as const).filter((p) => p !== this.lastPlace || p === 'body');
    const place = final ? 'head' : roll < 0.45 ? 'body' : (places[Math.floor(Math.random() * places.length)] ?? 'body');
    // Of The Hive only the body whose word you type is hit.
    const spots = puppet.foreheads.length > 1 ? this.spots.filter((s) => s.head === head) : this.spots;
    const hit = chooseHit(spots, body.whereIs, from, place, Math.random);
    if (!hit) {
      const middle = puppet.foreheads[head]!;
      puppet.hit('head', 0, final ? 1.6 : 1);
      return { point: middle.clone(), out: from.clone().sub(middle).normalize(), armour: false };
    }
    this.lastPlace = hit.spot.place;
    // Which side of the body it is on, as the zombie itself sees it.
    side.copy(hit.point).applyMatrix4(turned.copy(puppet.group.matrixWorld).invert());
    this.side = THREE.MathUtils.clamp(side.x / 0.2, -1, 1);
    puppet.hit(hit.spot.place, this.side, final ? 1.6 : 1);
    this.mark(hit.spot, final, mark);
    const kind = this.model.name;
    const armour = (kind === 'armoured' && (hit.spot.place === 'body' || (hit.spot.place === 'head' && !this.lost.has('helmet')))) || hit.spot.piece === 'lamp';
    return { point: hit.point, out: hit.normal, armour };
  }

  /** Parts of the body come off together and fly away at `speed`. Returns null when it has no such parts, or no longer. */
  lose(pieces: string | readonly string[], speed: THREE.Vector3, lands: Lands): LoosePiece | null {
    const { body } = this.puppet;
    const [first, ...more] = [pieces].flat().filter((piece) => body.pieces.has(piece) && !this.lost.has(piece));
    if (first === undefined) return null;
    for (const piece of [first, ...more]) this.lost.add(piece);
    this.spots = this.spots.filter((spot) => !this.lost.has(spot.piece));
    const loose = this.puppet.tear([first, ...more], speed, lands);
    this.puppet.group.parent?.add(loose.group);
    this.loose.push(loose);
    return loose;
  }

  has(piece: string): boolean {
    return this.puppet.body.pieces.has(piece) && !this.lost.has(piece);
  }

  /** A part breaks into pieces too small to see. */
  shatter(piece: string): void {
    this.lost.add(piece);
    this.spots = this.spots.filter((spot) => spot.piece !== piece);
    const whole = this.puppet.body.pieces.get(piece);
    if (whole) whole.visible = false;
  }

  /** Moves whatever has come off. `others` is what it can land on. */
  moveLoose(dt: number, others: readonly Ball[], eye: THREE.Vector3, sunk = 0): void {
    for (const piece of this.loose) {
      piece.update(dt, others, sunk);
      piece.setDetail(piece.middle.distanceTo(eye) + 1.5);
    }
  }

  /** The word flares up and burns away across the skull. */
  flare(head: number): void {
    this.puppet.body.look.uFlash.value.set(0, head);
  }

  /** Where something eats its way through the body: near this bone, this many metres wide. */
  open(bone: string, up: number, front: number, size: number): void {
    const { x, y, z } = this.puppet.atRest(bone);
    this.puppet.body.look.uEat.value.set(x, y + up, z + front, size);
  }

  /** From now on it turns to ash. */
  crumble(): void {
    if (this.crumbling) return;
    this.crumbling = true;
    this.puppet.body.look.uAshFrom.value.copy(this.struck);
  }

  /** How far it has turned to ash, 0 to 1. */
  get ash(): number {
    return this.puppet.body.look.uAsh.value;
  }

  /** Any spots on the skin, for something that covers the whole body. */
  *skin(amount: number): Generator<{ point: THREE.Vector3; normal: THREE.Vector3 }> {
    const { spots } = this;
    for (let i = 0; i < amount && spots.length > 0; i++) {
      this.puppet.body.whereIs(spots[Math.floor(Math.random() * spots.length)]!, point, normal);
      yield { point, normal };
    }
  }

  /** A laser burns a glowing hole. Bullets leave a `cold` one: dark, wet, and without smoke. */
  private mark(spot: HitSpot, strong: boolean, { cold, size }: Mark): void {
    const { look } = this.puppet.body;
    const i = this.burns % BURNS;
    look.uBurns.value[i]!.set(spot.rest.x, spot.rest.y, spot.rest.z, cold ? 30 : 0);
    look.uBurnSizes.value[i] = (strong ? 0.052 : 0.027) * size * (0.85 + Math.random() * 0.4);
    this.burns++;
    look.uBurnCount.value = Math.min(this.burns, BURNS);
    if (strong) this.struck.copy(spot.rest);
    const lasts = strong ? SMOULDERS : SMOKES;
    if (!cold) this.burning.push({ spot, left: lasts, lasts, next: 0.06 });
  }

  /** Takes the words away. */
  silence(): void {
    for (const label of this.labels) label.remove();
  }

  dispose(): void {
    for (const piece of this.loose) piece.dispose();
    this.loose.length = 0;
    this.puppet.dispose();
    this.silence();
  }
}

const point = new THREE.Vector3();
const normal = new THREE.Vector3();
const side = new THREE.Vector3();
const turned = new THREE.Matrix4();
