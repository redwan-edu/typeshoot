import * as THREE from 'three';
import { COMBO_COLOURS } from '../config/comboColours';
import { GUN, STRIKES } from '../config/tuning';
import { WEAPONS, WEAPON_KINDS, type WeaponKind, type WeaponSpec } from '../config/weapons';
import { Casings } from '../effects/casings';
import { Shots } from '../effects/shots';
import type { Assets } from '../world/assets';
import { shared } from '../world/shared';
import { Burst } from './burst';
import { GunScreen } from './gunScreen';
import { Hands, Place, type SavedPlace } from './hands';
import { AimTurn, Follow, Kick, Spring, smooth } from './motion';
import { Reload, type LeftHand, type ReloadStep } from './reload';
import { reticle } from './scopeSight';
import { plasma, scopePart, weaponLook, weaponMaterial } from './weaponMaterials';

/** Where your shoulders are, seen from your eye, and where your elbows point. */
const SHOULDER = { r: new THREE.Vector3(0.2, -0.33, 0.1), l: new THREE.Vector3(-0.2, -0.33, 0.1) };
/** Your elbows sink while you aim, so that no sleeve gets between you and the sights. At the hip they do so a little less. */
const SINK = new THREE.Vector3(0, -0.34, -0.12);
const AT_HIP = 0.55;
/** Your wrists drop too. From behind the gun hides that the fingers move along. */
const WRISTS = { drop: 0.72, low: 0.034 };
const ELBOW = { r: new THREE.Vector3(0.75, -1, 0.1), l: new THREE.Vector3(-0.75, -1, 0.1) };
/** Where the power cells hang on your belt. */
const BELT = new THREE.Vector3(-0.17, -0.6, -0.24);
/** The middle of what you hold, seen from the wrist: along the fingers, and out of the palm. */
const IN_HAND = { along: 0.118, out: 0.036 };

export interface WeaponInput {
  /** The head of the zombie that is being typed, in the world. */
  target: THREE.Vector3 | null;
  /** The point under the crosshair, in the world. */
  aim: THREE.Vector3;
  /** 0 at the hip, 1 with your eye at the sight. */
  scope: number;
  /** Size of the picture through the scope, compared to a normal view of 70 degrees. 1 at the hip. */
  zoom: number;
  word: string;
  typed: number;
  combo: number;
  strikes: number;
  /** Sideways speed of the player. */
  velocity: number;
  /** -1 or 1 while the player pushes against the beam at that end of the walkway. */
  against: -1 | 0 | 1;
  /** Up and down of the view with every step, in metres. */
  step: number;
  /** -1 breathed out, 1 breathed in. */
  breath: number;
  dead: boolean;
  /** Hands held up in front of you: 1 up, 0 out of sight. Only used once the weapon has fallen. */
  defend: number;
  calm: boolean;
  /** Shots light up far less. */
  gentle: boolean;
  /** Pixels covered by one metre at a distance of one metre. */
  pixelsPerMetre: number;
}

/** What tools/arsenal.py says about a weapon. The hand and its fingers are fitted there. */
interface SavedWeapon {
  wrist: SavedPlace;
  fingers: Record<string, [number, number, number, number]>;
  /** The left hand, and where the power cell goes in. */
  left: { wrist: SavedPlace; fingers: Record<string, [number, number, number, number]> };
  well: [number, number, number];
  muzzle: [number, number, number];
  vents: [number, number, number];
  sight: { height: number; back: number };
}

interface Tool {
  readonly spec: WeaponSpec;
  readonly model: THREE.Object3D;
  readonly wrist: Place;
  readonly fingers: Record<string, THREE.Quaternion>;
  /** How the left hand holds a gun. */
  readonly left: { wrist: Place; fingers: Record<string, THREE.Quaternion> };
  readonly well: THREE.Vector3;
  /** Where a shot leaves it. */
  readonly tip: THREE.Vector3;
  readonly vents: THREE.Vector3;
  readonly sight: { height: number; back: number };
  readonly slide: THREE.Object3D | null;
  readonly trigger: THREE.Object3D | null;
}

/** The weapon on its way out of your hands, in the coordinates of the floor it falls to. */
interface Fallen {
  time: number;
  readonly seconds: number;
  readonly from: Place;
  readonly to: Place;
  /** The torch falls along, but always ends up shining at whoever comes. */
  readonly torch: { from: THREE.Quaternion; to: THREE.Quaternion };
}

/** A power cell that was thrown out. */
interface Empty {
  time: number;
  readonly at: THREE.Vector3;
  readonly speed: THREE.Vector3;
}

/** The three guns and the hands that hold them, attached to the camera. One is drawn at a time. */
export class Weapon {
  /** Draws the weapon with a lens of its own, so zooming in does not blow it up. */
  private readonly mount = new THREE.Group();
  readonly body = new THREE.Group();
  readonly hands = new Hands();
  /** Follows the weapon to the floor. The torch belongs here once it has fallen. */
  readonly torch = new THREE.Object3D();
  /** 0 cold, 1 as hot as it gets. */
  heat = 0;
  readonly shots: Shots;
  private readonly casings: Casings;
  private readonly tools = new Map<WeaponKind, Tool>();
  private shown: WeaponKind = 'sniper';
  /** The one you have asked for, while the other still goes down. */
  private wanted: WeaponKind | null = null;

  private readonly tip = new THREE.Vector3();
  private readonly screen = new GunScreen();
  private readonly mark = scopePart(reticle());
  private readonly dot = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.03, 0.015), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  /** What glows in the laser rifle: its energy cell and lens, and the vents when it gets hot. */
  private readonly core = plasma();
  private readonly vent = new THREE.MeshBasicMaterial();
  private readonly sparks = new Burst({ count: 90, color: new THREE.Color(7, 2.6, 0.6), size: [0.017, 0.006], life: 0.42, gravity: 4.5, glowing: true, opacity: 1 });
  private readonly steam = new Burst({ count: 36, color: new THREE.Color(0.34, 0.37, 0.38), size: [0.03, 0.17], life: 0.85, gravity: -0.35, glowing: false, opacity: 0.3, ragged: true });
  private readonly reload = new Reload();
  /** The new power cell in your left hand, and the empty one that falls. */
  private readonly cells = [ammunition(), ammunition()] as const;
  private empties: Empty | null = null;
  private fired = 0;
  /** Seconds until the next reload. */
  private due = Infinity;
  private readonly leftHand: LeftHand = { hold: 1, pouch: 0, well: 0 };
  /** Called at the two moments of a reload that you hear. */
  reloading: (step: ReloadStep) => void = () => {};

  private readonly aim = new AimTurn(GUN.aimTime);
  private readonly recoil = new Kick(21);
  /** The muzzle that is thrown up, wobbles and comes to rest. Each weapon has its own. */
  private flip = new Spring(3.6, 0.5);
  private twist = new Spring(4.4, 0.38);
  private readonly pull = new Kick(34);
  private readonly slide = new Kick(30);
  private readonly jolt = new Kick(22);
  private readonly flash = new Kick(40);
  private readonly lag = new Spring(2.1, 0.5);
  private readonly sag = new Spring(3.2, 0.45);
  private readonly brace = new Follow(0.25);
  private readonly pose = new Place();
  private readonly rest = new Place();

  private fallen: Fallen | null = null;
  private aimedAt: THREE.Vector3 | null = null;
  private holdAim = 0;
  private side = 1;
  private venting = 0;
  private errorFor = 0;
  /** 0 out of sight, 1 up and ready. */
  private raised = 0;
  private hurry = 0;
  private time = 0;
  private filth = 0;
  /** How unsteady your hands are, 0 to 1. */
  private shaken = 0;

  constructor(private readonly camera: THREE.Camera, scene: THREE.Scene) {
    this.body.visible = false;
    this.body.add(this.sparks.points, this.steam.points);
    this.mount.add(this.body, this.hands.group);
    this.hands.group.add(...this.cells.map(({ group }) => group));
    camera.add(this.mount);
    this.shots = new Shots(scene);
    this.casings = new Casings(scene);
  }

  async load(assets: Assets): Promise<void> {
    const { rest, weapons } = await assets.json<{ rest: Record<string, SavedPlace>; weapons: Record<WeaponKind, SavedWeapon> }>('weapon/arsenal.json');
    await Promise.all([
      this.hands.load(assets, rest),
      ...WEAPON_KINDS.map(async (kind) => {
        const { scene: model } = await assets.model(`weapon/${kind}.glb`);
        this.tools.set(kind, this.prepare(kind, model, weapons[kind]));
        this.body.add(model);
      }),
    ]);
    this.show(this.shown);
  }

  private prepare(kind: WeaponKind, model: THREE.Object3D, saved: SavedWeapon): Tool {
    const spec = WEAPONS[kind];
    model.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const material = o.material as THREE.MeshStandardMaterial;
      const { name } = material;
      o.frustumCulled = false;
      if (name === 'screen') o.material = this.screen.material;
      else if (name === 'reticle') [o.material, o.renderOrder] = [this.mark, 2];
      else if (name === 'laser_core') o.material = this.core;
      else if (name === 'laser_heat') o.material = this.vent;
      else if (name === 'sight_mark') [o.material, o.renderOrder] = [this.dot, 2];
      else if (name === 'scope_glass' || name === 'sight_glass') {
        const glass = new THREE.MeshStandardMaterial({ color: 0x7fd0ff, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
        [o.material, o.renderOrder] = [name === 'scope_glass' ? scopePart(glass) : glass, 1];
      } else weaponMaterial(material, name.startsWith('scope') ? 'scope' : 'metal', kind === 'pistol');
    });
    const at = (p: [number, number, number]) => new THREE.Vector3(...p);
    const grip = (hand: Pick<SavedWeapon, 'wrist' | 'fingers'>) => ({
      wrist: new Place(at(hand.wrist.at), new THREE.Quaternion(...hand.wrist.turn)),
      fingers: Object.fromEntries(Object.entries(hand.fingers).map(([name, turn]) => [name, new THREE.Quaternion(...turn)])),
    });
    return {
      spec, model, ...grip(saved), left: grip(saved.left), well: at(saved.well),
      tip: at(saved.muzzle), vents: at(saved.vents), sight: saved.sight,
      slide: model.getObjectByName('slide') ?? null, trigger: model.getObjectByName('trigger') ?? null,
    };
  }

  /** The weapon in your hand, or the one you are reaching for. */
  get kind(): WeaponKind {
    return this.wanted ?? this.shown;
  }

  get spec(): WeaponSpec {
    return WEAPONS[this.shown];
  }

  /** Names all fingers of the left hand, to open it when it holds nothing. */
  private get openLeft(): Record<string, THREE.Quaternion> {
    return this.tools.get('sniper')!.left.fingers;
  }

  private get tool(): Tool {
    return this.tools.get(this.shown)!;
  }

  /** Puts this weapon away and draws another. Can be called at any moment, even in the middle of the last change. */
  take(kind: WeaponKind): boolean {
    if (this.fallen || kind === this.kind) return false;
    this.wanted = kind === this.shown ? null : kind;
    return true;
  }

  /** A shot never waits: if the next weapon is still on its way, it is there now. */
  ready(): void {
    if (this.wanted) this.show(this.wanted);
    this.raised = Math.max(this.raised, 0.55);
    this.hurry = 1;
  }

  private show(kind: WeaponKind): void {
    this.shown = kind;
    this.wanted = null;
    this.raised = 0;
    for (const [name, { model }] of this.tools) model.visible = name === kind;
    const { spec } = this;
    this.body.scale.setScalar(spec.size);
    this.flip = new Spring(spec.recoil.beats, spec.recoil.calm);
    this.twist = new Spring(spec.recoil.beats * 1.2, spec.recoil.calm * 0.8);
    weaponLook.uScopeAt.value.set(this.tool.sight.height, this.tool.sight.back);
    for (const { cell, magazine, glow } of this.cells) {
      cell.visible = !spec.magazine;
      magazine.visible = spec.magazine;
      glow.color.setRGB(...(spec.shot.colour as [number, number, number])).multiplyScalar(0.03);
    }
    // You never draw an empty gun.
    this.fired = 0;
    this.due = Infinity;
    this.reload.reset();
    this.recoil.reset();
  }

  /** Lowers the weapon out of sight. It is raised again by `begin`. */
  hide(): void {
    this.raised = 0;
    this.body.visible = this.hands.group.visible = false;
  }

  /** The weapon falls out of your hands and comes to rest at `to`, in the world. `floor` joins things that lie there. */
  drop(floor: THREE.Object3D, to: THREE.Vector3, turn: THREE.Euler, seconds: number): void {
    if (this.fallen) return;
    if (this.wanted) this.show(this.wanted);
    this.mount.scale.setScalar(1);
    this.camera.updateMatrixWorld(true);
    const eyes = this.camera.getWorldQuaternion(new THREE.Quaternion());
    floor.attach(this.body);
    const yaw = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn.y, 0));
    // Everything lies flat on its side.
    const lies = new THREE.Euler(this.shown === 'sniper' ? 0.05 : 0.2, 0, turn.z);
    this.fallen = {
      time: 0, seconds,
      from: new Place(this.body.position.clone(), this.body.quaternion.clone()),
      to: new Place(to.clone(), yaw.multiply(new THREE.Quaternion().setFromEuler(lies))),
      torch: { from: eyes, to: new THREE.Quaternion().setFromEuler(turn) },
    };
    floor.add(this.torch);
    this.torch.position.copy(this.body.position);
    this.torch.quaternion.copy(eyes);
    this.torch.updateMatrixWorld(true);
  }

  /** Falling, tumbling and one bounce. */
  private fall(fallen: Fallen, dt: number): void {
    fallen.time += dt;
    const { from, to, torch, seconds } = fallen;
    const { body } = this;
    const t = Math.min(1, fallen.time / seconds);
    const after = Math.max(0, fallen.time - seconds);
    body.position.lerpVectors(from.at, to.at, t);
    body.position.y = from.at.y + (to.at.y - from.at.y) * t * (0.35 + 0.65 * t) + 0.12 * Math.abs(Math.sin(after * 11)) * Math.exp(-after * 8);
    tumble.setFromAxisAngle(TUMBLE_AXIS, (1 - t) * t * 7 + 0.35 * Math.sin(after * 11) * Math.exp(-after * 7));
    body.quaternion.slerpQuaternions(from.turn, to.turn, smooth(0, 1, t)).multiply(tumble);
    this.torch.position.copy(body.position);
    this.torch.quaternion.slerpQuaternions(torch.from, torch.to, smooth(0, 1, t)).multiply(tumble);
    this.torch.updateMatrixWorld(true);
  }

  /** Start of a run: clean gloves, a cold gun, raised from below. */
  begin(): void {
    if (this.fallen) {
      this.fallen = null;
      this.mount.add(this.body);
    }
    this.show(this.kind);
    this.body.visible = this.hands.group.visible = true;
    this.heat = this.venting = this.errorFor = this.hurry = this.filth = this.holdAim = this.shaken = 0;
    this.aimedAt = null;
    this.aim.yaw = 0.07;
    this.aim.pitch = 0.012;
    for (const kick of [this.recoil, this.pull, this.slide, this.jolt, this.flash]) kick.reset();
    this.sparks.clear();
    this.steam.clear();
    this.shots.clear();
    this.casings.clear();
    for (const spring of [this.lag, this.sag, this.flip, this.twist]) spring.reset();
  }

  /** Fires at a point in the world. Nothing here ever waits for an animation. `land` is called when a piece of the shot arrives, counted from 0. */
  fire(target: THREE.Vector3, final: boolean, land: (piece: number, at: THREE.Vector3) => void): void {
    this.reload.hurry();
    this.turnTo(target);
    this.shoot(this.spec, target, final, land);
  }

  private turnTo(target: THREE.Vector3): void {
    this.pull.hit(1);
    this.hurry = 1;
    if (this.holdAim <= 0) this.aim.begin();
    this.aimedAt = target.clone();
    this.holdAim = GUN.holdTarget;
    this.side = -this.side;
  }

  private shoot({ recoil, shot, heat, reload, magazine }: WeaponSpec, target: THREE.Vector3, final: boolean, land: (piece: number, at: THREE.Vector3) => void): void {
    this.recoil.hit(final ? 1.9 : 1);
    this.flip.push(recoil.rise * (final ? recoil.final : 1));
    this.twist.push(recoil.twist * (final ? recoil.final * 0.8 : 1) * this.side);
    this.slide.hit(1);
    this.flash.hit(final ? 1.6 : 1);
    this.heat = Math.min(1, this.heat + heat);
    this.shots.fire(this.muzzleAt(spot), target, final, shot, land);
    if (magazine) this.casings.eject(this.ventsAt(spot), this.camera.getWorldQuaternion(turn));
    this.fired++;
    if (!final) return;
    if (this.fired >= reload.shots && !this.reload.busy) this.due = 0.16;
    this.venting = 0.55;
    this.steam.emit(this.tool.vents, out.set(-0.05, 0.28, 0.02), 9, 0.07);
  }

  misfire(): void {
    this.jolt.hit(1);
    this.pull.hit(1);
    this.errorFor = 0.14;
    this.hurry = 1;
    this.sparks.emit(this.tool.tip, out.set(-0.1, 0.7, -0.2), 18, 0.8);
    this.sparks.emit(this.tool.vents, out.set(-0.35, 0.65, 0), 20, 0.55);
  }

  update(input: WeaponInput, dt: number): void {
    this.time += dt;
    this.change(dt);
    if (this.fallen) this.fall(this.fallen, dt);
    else this.updatePose(input, dt);
    this.updateReload(input, dt);
    this.updateParts(dt);
    this.moveHands(input, dt);
    this.updateLook(input, dt);
    this.sparks.update(dt, input.pixelsPerMetre);
    this.steam.update(dt, input.pixelsPerMetre);
    this.shots.update(this.muzzleAt(this.tip), dt, input.gentle ? 0.16 : input.calm ? 0.45 : 1, input.pixelsPerMetre);
    this.casings.update(dt);
  }

  /** One weapon goes down, the next comes up. */
  private change(dt: number): void {
    this.hurry = Math.max(0, this.hurry - dt * 3);
    if (this.fallen) return;
    if (this.wanted) {
      this.raised -= dt / GUN.stowTime;
      if (this.raised <= 0) this.show(this.wanted);
    } else {
      this.raised = Math.min(1, this.raised + (dt / this.spec.draw) * (1 + this.hurry * 4));
    }
  }

  /** Comes right after a finished word, once enough shots are fired. Not with your eye at the sight. */
  private updateReload({ scope }: WeaponInput, dt: number): void {
    const { spec, reload } = this;
    if (this.fallen) return;
    this.due -= dt;
    if (this.due <= 0 && scope < 0.05 && this.raised === 1) {
      this.due = Infinity;
      reload.begin(spec.reload.seconds);
      // The next word is already on its way.
      if (this.hurry > 0.6) reload.hurry();
    }
    const step = reload.update(dt);
    if (step === 'out') {
      const at = this.wellAt(new THREE.Vector3());
      this.empties = { time: 0, at, speed: new THREE.Vector3(-0.35, 0.25, 0.1) };
    } else if (step === 'in') {
      this.fired = 0;
      // The push goes through both hands.
      this.jolt.hit(0.8);
      this.recoil.hit(0.35);
    }
    if (step) this.reloading(step);
  }

  /** Where the power cell goes in, in the coordinates of the hands. */
  private wellAt(out: THREE.Vector3): THREE.Vector3 {
    const { body, tool, spec } = this;
    return out.copy(tool.well).applyQuaternion(body.quaternion).addScaledVector(body.position, 1 / spec.size);
  }

  /** Where a shot leaves the gun, in the world. */
  muzzleAt(at: THREE.Vector3): THREE.Vector3 {
    this.body.updateWorldMatrix(true, false);
    return this.body.localToWorld(at.copy(this.tool.tip));
  }

  /** The middle of the vents, in the world. */
  ventsAt(at: THREE.Vector3): THREE.Vector3 {
    return this.body.localToWorld(at.copy(this.tool.vents));
  }

  /** The middle of the lens on screen, from -1 to 1. */
  lensAt(at: THREE.Vector3): THREE.Vector3 {
    const { height, back } = this.tool.sight;
    return this.body.localToWorld(at.set(0, height, back)).project(this.camera);
  }

  private updatePose(input: WeaponInput, dt: number): void {
    const { spec, tool } = this;
    // Each shot goes to the zombie you are typing. Then the weapon returns to where the mouse points.
    const held = this.holdAim > 0;
    this.holdAim -= dt;
    if (held && input.target) this.aimedAt = input.target;
    if (held && this.holdAim <= 0) this.aim.begin();
    const { yaw, pitch } = this.directionTo(this.holdAim > 0 && this.aimedAt ? this.aimedAt : input.aim);
    this.aim.update(yaw, pitch, dt);

    const ease = input.calm ? 0.4 : 1;
    const { scope } = input;
    const hip = 1 - scope;
    const jolt = this.jolt.update(dt);
    // It is heavy: it stays behind when you start, and swings on a little when you stop.
    const drift = this.lag.update(-input.velocity * 0.0068 * ease, dt);
    const sag = this.sag.update(input.step * 0.9 * ease, dt);
    // With your shoulder against the beam on the right you tuck it in.
    const tucked = this.brace.update(input.against === 1 ? 1 : 0, dt);
    // Badly hurt, your hand no longer holds it still. You still hit what you type.
    this.shaken += (smooth(0.35, 0.9, input.strikes / STRIKES.max) - this.shaken) * (1 - Math.exp(-dt * 2));
    const unsteady = this.shaken * ease * (0.35 + 0.65 * hip);
    const swayX = (Math.sin(this.time * 0.83) + 0.5 * Math.sin(this.time * 1.31 + 2)) * 0.0024 * ease * (0.2 + 0.8 * hip) + (Math.sin(this.time * 2.9) + 0.35 * Math.sin(this.time * 23)) * 0.0052 * unsteady;
    const swayY = (Math.sin(this.time * 1.07 + 1) * 0.6 + input.breath) * 0.003 * ease * (0.2 + 0.8 * hip) + (Math.sin(this.time * 3.7 + 1) + 0.3 * Math.sin(this.time * 27)) * 0.004 * unsteady;

    const { rest } = this;
    const [x, y, z] = spec.hip;
    const { recoil, sight, pivot } = spec;
    const { tilt } = this.reload;
    const kick = this.recoil.update(dt);
    const flip = this.flip.update(0, dt);
    const twist = this.twist.update(0, dt);
    // It is thrown back into your hand and the muzzle climbs. Against your cheek it can only push straight back.
    const back = kick * recoil.back * (hip + (spec.lens ? 0.16 : 0.6) * scope) * ease;
    const rise = (kick * 0.07 + flip) * (hip + (spec.lens ? 0.1 : 0.3) * scope) * ease;
    const roll = twist * (hip + 0.16 * scope) * ease;
    const { size } = spec;
    // On its way to your cheek the gun swings in and settles with a small nod.
    const between = Math.sin(Math.PI * scope);
    rest.at.set(
      (x - tucked * 0.05) * hip + swayX + (drift + jolt * 0.004 * this.side + roll * 0.05) * (hip + 0.3 * scope) + between * 0.012,
      y * hip - tool.sight.height * size * scope + swayY + sag * (hip + 0.25 * scope) + rise * 0.05 - between * 0.03,
      z * hip - (sight.distance + tool.sight.back * size) * scope + back,
    );
    // Turned to one side it would cover the middle of the view, or leave it on the other. Your arms make up for that.
    const { yaw: turned, pitch: raised } = this.aim;
    rest.at.x += turned * 0.12 * hip;
    rest.at.y += (Math.max(0, -raised) * 0.16 - Math.max(0, turned) * 0.07 - Math.max(0, raised) * 0.14) * hip;
    angles.set(
      this.aim.pitch * hip + rise + jolt * 0.022 + swayY * 1.6 * hip + sag * 0.7 * hip + between * 0.07,
      this.aim.yaw * hip + swayX * 2.2 * hip - drift * 1.1 * hip + tucked * 0.05 * hip + roll * 0.18,
      -drift * 3.2 * hip + roll * 0.55 + jolt * 0.05 * this.side + tucked * 0.16 * hip + between * 0.16,
      'YXZ',
    );
    if (tilt > 0) {
      const { at, tilt: [up, left, over] } = spec.reload;
      rest.at.addScaledVector(out.set(...at), tilt * hip);
      angles.x += up * tilt * hip;
      angles.y += left * tilt * hip;
      angles.z += over * tilt * hip;
    }
    rest.turn.setFromEuler(angles);
    // The stock stays at your shoulder. Everything in front of it swings.
    out.set(...pivot).multiplyScalar(size * hip);
    rest.at.add(out).sub(out.applyQuaternion(rest.turn));
    this.pose.copy(rest);

    // Drawn from its holster, or put away again.
    const away = 1 - smooth(0, 1, this.raised);
    if (away > 0) {
      const { at, turn: from } = spec.from;
      this.pose.at.x += at[0] * away;
      this.pose.at.y += at[1] * away;
      this.pose.at.z += at[2] * away;
      this.pose.turn.premultiply(turn.setFromEuler(angles.set(from[0] * away, from[1] * away, from[2] * away, 'YXZ')));
    }
    this.body.position.copy(this.pose.at);
    this.body.quaternion.copy(this.pose.turn);
    const { enlarge } = spec.sight;
    const lens = 1 + (input.zoom * enlarge - 1) * scope;
    this.mount.scale.set(lens, lens, 1);
    this.mark.opacity = !spec.lens ? 0 : smooth(0.8, 1, scope);
    this.dot.opacity = 0.35 + 0.65 * scope;
    weaponLook.uEye.value = spec.lens ? smooth(0.35, 0.95, scope) : 0;
  }

  /** Angles from the weapon to a point in the world, limited to how far the arm can turn. */
  private directionTo(point: THREE.Vector3): { yaw: number; pitch: number } {
    const { spec } = this;
    const d = this.camera.worldToLocal(point.clone()).sub(out.set(...spec.hip));
    d.sub(out.set(...spec.pivot).multiplyScalar(spec.size));
    d.y -= (this.tool.tip.y - spec.pivot[1]) * spec.size;
    const { turns } = spec;
    const limit = (value: number, most: number) => Math.min(most * turns, Math.max(-most * turns, value));
    return {
      yaw: limit(Math.atan2(-d.x, Math.max(0.01, -d.z)), GUN.maxYaw),
      pitch: limit(Math.atan2(d.y, Math.hypot(d.x, d.z)), GUN.maxPitch),
    };
  }

  private updateParts(dt: number): void {
    this.heat = Math.max(0, this.heat - GUN.coolPerSecond * dt);
    this.venting = Math.max(0, this.venting - dt);
    const pull = Math.min(1.2, this.pull.update(dt));
    const slide = Math.min(1.15, this.slide.update(dt));
    const { tool } = this;
    if (tool.trigger) tool.trigger.rotation.x = -pull * 0.22;
    if (tool.slide) tool.slide.position.z = slide * 0.024;
    this.hands.curl(tool.fingers, this.fallen ? 1 : 0, 0.16 * (1 - pull));
  }

  private moveHands(input: WeaponInput, dt: number): void {
    const { hands, body, tool, spec } = this;
    if (this.fallen) {
      this.defend(input, this.fallen.time);
      return;
    }
    // The fist is where the weapon is.
    hands.group.scale.setScalar(spec.size);
    const lower = spec.lens ? 0 : input.scope;
    this.lowerWrist(tool.wrist, lower);
    goal.at.applyQuaternion(body.quaternion).addScaledVector(body.position, 1 / spec.size);
    goal.turn.premultiply(body.quaternion);
    const sink = AT_HIP + (1 - AT_HIP) * input.scope;
    hands.reach('r', goal, out.copy(SHOULDER.r).addScaledVector(SINK, sink).multiplyScalar(1 / spec.size), ELBOW.r);
    this.holdWithLeft(tool.left, spec, sink, lower, dt);
  }

  /** Where a wrist is on the gun. While you aim, `share` 1, it hangs lower. */
  private lowerWrist({ at, turn: held }: Place, share: number): void {
    turn.setFromAxisAngle(RIGHT, WRISTS.drop * share);
    goal.at.copy(at).applyQuaternion(turn);
    goal.at.y -= WRISTS.low * share;
    goal.turn.copy(held).premultiply(turn);
  }

  /** The left hand carries the front of the gun. For a reload it goes to your belt and to the opening for the cell. */
  private holdWithLeft({ wrist, fingers }: Tool['left'], spec: WeaponSpec, sink: number, lower: number, dt: number): void {
    const { hands, body, reload, leftHand } = this;
    const near = 1 / spec.size;
    reload.leftHand(leftHand);
    // Drawing a gun, the right hand comes first and the left one takes hold of it on the way up.
    const joined = smooth(0.3, 0.9, this.raised);
    // The gun slides back through this hand a little before the arm stops it.
    this.lowerWrist(wrist, wrist.at.length() < 0.16 ? lower : 0);
    goal.at.z -= this.recoil.value * 0.012;
    goal.at.applyQuaternion(body.quaternion).addScaledVector(body.position, near);
    goal.turn.premultiply(body.quaternion);

    // Open side up, at the belt.
    hands.facing('l', from.set(0.25, 0.1, -1), to.set(0.5, 1, 0), past.turn);
    past.at.copy(BELT).multiplyScalar(near);
    const { palm, fingers: ahead } = spec.reload;
    from.set(...ahead).normalize();
    to.set(...palm).normalize();
    hands.facing('l', from, to, cellPlace.turn);
    // It stops outside the opening, then pushes.
    cellPlace.at.copy(this.tool.well).addScaledVector(from, -IN_HAND.along).addScaledVector(to, -IN_HAND.out - 0.055 * (1 - reload.pushed));
    cellPlace.at.applyQuaternion(body.quaternion).addScaledVector(body.position, near);
    cellPlace.turn.premultiply(body.quaternion);

    const gone = (1 - leftHand.hold) * joined + (1 - joined);
    if (gone > 0) {
      past.towards(cellPlace, leftHand.well / Math.max(1e-4, leftHand.well + leftHand.pouch));
      goal.towards(past, gone);
    }
    hands.show('l', true);
    hands.reach('l', goal, out.copy(SHOULDER.l).addScaledVector(SINK, sink).multiplyScalar(near), ELBOW.l);
    hands.curl(fingers, 0.4 * Math.min(1, gone * 1.6), 0);
    this.moveCells(goal, spec, dt);
  }

  private moveCells(wrist: Place, { reload: { palm, fingers } }: WeaponSpec, dt: number): void {
    const [fresh, empty] = this.cells;
    fresh.group.visible = this.reload.carries;
    if (fresh.group.visible) {
      // It lies in the hand the way it will lie in the gun.
      this.hands.facing('l', from.set(...fingers).normalize(), to.set(...palm).normalize(), turn);
      turn.invert().premultiply(wrist.turn);
      fresh.group.quaternion.copy(turn).multiply(lying.setFromUnitVectors(UP, to));
      fresh.group.position.copy(from).multiplyScalar(IN_HAND.along).addScaledVector(to, IN_HAND.out).applyQuaternion(turn).add(wrist.at);
    }
    const { empties } = this;
    empty.group.visible = empties !== null;
    if (!empties) return;
    empties.time += dt;
    empties.speed.y -= 9.8 * dt;
    empties.at.addScaledVector(empties.speed, dt);
    empty.group.position.copy(empties.at);
    empty.group.rotation.set(empties.time * 9, empties.time * 4, 1.4);
    if (empties.time > 0.6) this.empties = null;
  }

  /** Both hands go up in front of you, then drop out of sight. */
  private defend({ defend }: WeaponInput, time: number): void {
    const { hands } = this;
    for (const { group } of this.cells) group.visible = false;
    hands.curl(this.openLeft, 1, 0);
    hands.group.scale.setScalar(1);
    hands.group.visible = defend > 0.02;
    const up = smooth(0, 0.38, time);
    for (const [s, way] of [['l', -1], ['r', 1]] as const) {
      const shake = Math.sin(this.time * 9 + way) * 0.02;
      goal.at.set(way * (0.17 + shake), -0.14 + shake * way - 0.75 * (1 - defend) - 0.5 * (1 - up), -0.36 + 0.05 * way);
      hands.facing(s, from.set(way * 0.2, 0.9, -0.3), to.set(way * 0.25, 0, -1), goal.turn);
      hands.show(s, true);
      hands.reach(s, goal, SHOULDER[s], ELBOW[s]);
    }
  }

  private updateLook(input: WeaponInput, dt: number): void {
    const { spec } = this;
    this.errorFor -= dt;
    const flash = this.flash.update(dt) * (input.gentle ? 0.15 : 1);
    weaponLook.uFlash.value.setRGB(...(spec.shot.colour as [number, number, number])).multiplyScalar(flash * 0.09);
    if (this.shown === 'blaster') {
      // The cell flares up with every shot and is dark while it is changed. The steel glows from dull red to orange.
      const charge = this.reload.busy ? 0.06 : 1;
      this.core.uniforms.uTime!.value = this.time;
      this.core.uniforms.uCharge!.value = charge * (0.8 + 0.08 * Math.sin(this.time * 5.3) + 1.4 * flash);
      const hot = smooth(0.12, 1, this.heat);
      this.vent.color.setRGB(0.012 + 4.2 * hot, 0.01 + 0.95 * hot ** 2.2, 0.01 + 0.1 * hot ** 3);
    }
    // A little in front of the muzzle, seen from the eye.
    from.copy(this.tool.tip);
    from.z -= 0.03;
    weaponLook.uFlashAt.value.copy(this.camera.worldToLocal(this.body.localToWorld(from)));

    this.filth += (input.strikes / STRIKES.max - this.filth) * (1 - Math.exp(-dt * 3));
    weaponLook.uDirt.value = Math.min(1, 0.22 + this.filth * 0.66);
    weaponLook.uBlood.value = this.filth * shared.uGore.value;
    this.screen.show(input.word, input.typed, COMBO_COLOURS[input.combo - 1]!, this.errorFor > 0);
  }
}

/**
 * What a gun is loaded with. A power cell is a small steel box with a glowing window, a magazine is a long one with
 * brass at the top. Both stand on their end (y), which goes into the gun.
 */
function ammunition(): { group: THREE.Group; cell: THREE.Group; magazine: THREE.Group; glow: THREE.MeshBasicMaterial } {
  const steel = new THREE.MeshStandardMaterial({ color: 0x3a4044, metalness: 0.85, roughness: 0.42 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc8913c, metalness: 0.55, roughness: 0.32 });
  const glow = new THREE.MeshBasicMaterial();
  const stack = (...boxes: readonly (readonly [w: number, h: number, d: number, y: number, THREE.Material])[]) => {
    const whole = new THREE.Group();
    for (const [w, h, d, y, material] of boxes) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.y = y;
      mesh.frustumCulled = false;
      whole.add(mesh);
    }
    return whole;
  };
  const cell = stack([0.022, 0.05, 0.036, 0, steel], [0.0235, 0.018, 0.024, 0.004, glow], [0.017, 0.008, 0.03, 0.029, steel], [0.025, 0.006, 0.039, -0.024, steel]);
  const magazine = stack([0.019, 0.092, 0.03, -0.012, steel], [0.0095, 0.008, 0.024, 0.037, brass], [0.024, 0.008, 0.036, -0.06, steel]);
  const group = new THREE.Group();
  group.add(cell, magazine);
  group.visible = false;
  return { group, cell, magazine, glow };
}

const UP = new THREE.Vector3(0, 1, 0);
const cellPlace = new Place();
const lying = new THREE.Quaternion();
const RIGHT = new THREE.Vector3(1, 0, 0);
const spot = new THREE.Vector3();
const out = new THREE.Vector3();
const from = new THREE.Vector3();
const to = new THREE.Vector3();
const turn = new THREE.Quaternion();
const tumble = new THREE.Quaternion();
const angles = new THREE.Euler();
const goal = new Place();
const past = new Place();
const TUMBLE_AXIS = new THREE.Vector3(0.75, 0.5, 0.43).normalize();
