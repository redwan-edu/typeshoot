import * as THREE from 'three';
import { QUALITY, QUALITY_LEVELS, QualityGuard, suitableQuality, type Quality } from '../config/quality';
import { SoundPlayer } from '../audio/sounds';
import type { ThemeName } from '../audio/themes';
import { Chorus } from '../audio/voices';
import { CAMERA, DEATH, MASTERS, PLAYER, SLOW, STRIKES, ZOMBIES, floorAt, type MasterKind, type PowerKind, type ZombieKind } from '../config/tuning';
import type { Gore, Settings } from '../config/settings';
import { restsAt, type GameEvent, type Simulation, type Target, type Zombie } from '../core/simulation';
import { Arcs } from '../effects/arcs';
import { CanisterView } from '../effects/canisterView';
import { GhostTrain } from '../effects/ghostTrain';
import { Impacts } from '../effects/impacts';
import { flightTime } from '../effects/shots';
import { Pools } from '../effects/pools';
import { Aim, type Direction } from '../player/aim';
import { CameraMotion } from '../player/cameraMotion';
import { Dying, type Moment } from '../player/dying';
import { HeatShimmer } from '../player/heatShimmer';
import { Knock } from '../player/knock';
import { Kick, smooth } from '../player/motion';
import { Visor } from '../player/visor';
import { Weapon } from '../player/weapon';
import { WEAPONS, WEAPON_KINDS, type WeaponKind } from '../config/weapons';
import { ForeheadWords, type ForeheadWord } from '../ui/foreheadWords';
import { Bodies, type BodyEvents } from '../zombies/bodies';
import { TRAIN_COMES } from '../zombies/deaths';
import { loadMoves, type Moves } from '../zombies/moves';
import type { Ball } from '../zombies/ragdoll';
import { ZombieModel } from '../zombies/zombieModel';
import { BURN, ZombieView, type Mark, type ZombieModels } from '../zombies/zombieView';
import { Assets } from './assets';
import { gentleLoader, nextFrame } from './gentleTextures';
import { AttackView } from './attackView';
import { Film } from './film';
import { useFilmColours } from './grade';
import { shared } from './shared';
import { timePicture } from './stopwatch';
import { Station, resizeShadow } from './station';

/** Height of a zombie's forehead, in metres. */
const FOREHEAD = 0.055;
/** Kinds that arrive early in every run. The others are loaded in the background, well before their time comes. */
const FIRST: readonly ZombieKind[] = ['walker', 'runner', 'spitter'];
/** How many tiers ahead they are loaded. */
const TIERS_AHEAD = 2;
/** What a canister does, in a word. */
export const POWER_NAMES: Record<PowerKind, string> = { freeze: 'Freeze', chain: 'Chain laser', shockwave: 'Shockwave' };

/** What a bullet leaves on the skin. */
const HOLE: Mark = { cold: true, size: 0.5 };

/** Seconds your gun takes to fall. */
const DROPS = 0.85;
/** Brightness of the torch. */
const TORCH = 34;

/** Draws the simulation. Never changes it. */
export class View {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(PLAYER.fov, 1, 0.05, 60);
  readonly weapon: Weapon;
  readonly sound = new SoundPlayer();
  private readonly chorus = new Chorus();
  private readonly motion = new CameraMotion();
  readonly aim = new Aim();
  private readonly crosshair = document.getElementById('crosshair')!;
  /** Height of the normal view in degrees. */
  private fov: number = PLAYER.fov;
  /** The point under the crosshair. */
  private readonly aimedAt = new THREE.Vector3();
  private shimmer: HeatShimmer | null = null;
  private readonly film = new Film();
  /** Whether a menu lies over the scene, which is then out of focus. */
  blurred = false;
  /** Something changed that a frozen picture doesn't show yet. */
  private stale = true;
  private visor: Visor | null = null;
  private readonly knock = new Knock();
  private dying: Dying | null = null;
  private calm = false;
  /** Less flashing. */
  private gentle = false;
  private readonly torch = new THREE.SpotLight(0xffe9cc, TORCH, 26, 0.5, 0.75);
  /** What has fallen out of the player's hands. */
  private readonly fallen = new THREE.Group();
  readonly station: Station;
  private quality: Quality = 'medium';
  /** Called when the quality was chosen automatically, so the next start begins with it. */
  onQuality: (quality: Quality) => void = () => {};
  private readonly guard = new QualityGuard();
  /** False once a level was picked by hand, so it is never changed automatically. */
  private automatic = true;
  /** Getting ready for a lower level. */
  private stepping = false;
  private ready = false;
  private worldTime = 0;
  private readonly zombies = new Map<number, ZombieView>();
  /** Those that are dead already, but what kills them needs another moment to get there: a shot, or the Bloater that is about to burst. */
  private doomed: { readonly view: ZombieView; wait: number; readonly bloater: number | null; readonly fall: () => void }[] = [];
  /** The Bloater that was killed last. Its neighbours are hurt once it bursts. */
  private bloater: number | null = null;
  /** What happens later, in seconds of the world's own time. */
  private later: { wait: number; readonly bloater: number | null; readonly happens: () => void }[] = [];
  /** Zombies that have lost an arm keep bleeding for a while. */
  private stumps: { readonly view: ZombieView; left: number; next: number }[] = [];
  private gore: Gore = 'full';
  private readonly ghostTrain = new GhostTrain();
  private wakeIn = 0;
  /** How slowly time passes, 0 to 1, following along softly. */
  private slowed = 0;
  /** Those that have died. */
  private readonly bodies = new Bodies();
  private readonly pools = new Pools();
  private readonly models: ZombieModels = {};
  private readonly loading = new Map<ZombieKind, Promise<void>>();
  private busyLoading = false;
  private readonly loadPicture;
  private moves: Moves | null = null;
  readonly words = new ForeheadWords();
  private readonly attacks: AttackView;
  private readonly impacts: Impacts;
  private readonly arcs = new Arcs();
  private readonly canister: CanisterView;
  /** 0 to 1 while the zombies are frozen. */
  private cold = 0;
  private readonly shake = new Kick(7);
  /** Heavy footsteps. */
  private readonly stomp = new Kick(16);
  private readonly vents = new THREE.Vector3();
  /** The torch and the point it shines at, as the fallen gun sees them. Empty while you hold it. */
  private lost: { part: THREE.Object3D; at: THREE.Vector3 }[] = [];
  /** 1 while the torch works. */
  private torchLife = 1;
  private width = 1;
  private height = 1;

  /** Loads smaller pictures, because this computer starts on Low. */
  readonly lean: boolean;

  /** `measures` is for a computer that is not known yet: it finds out whether that quality suits it. */
  constructor(canvas: HTMLCanvasElement, private readonly startOn: Quality, private readonly measures: boolean) {
    this.lean = startOn === 'low';
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    useFilmColours(this.renderer);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Added before every other spot light: the station's materials expect the torch to come first.
    this.torch.castShadow = true;
    this.torch.shadow.camera.near = 0.2;
    this.torch.shadow.bias = -0.0004;
    this.torch.shadow.normalBias = 0.03;
    this.holdTorch();
    // First as well, because the torch lies here once the gun has fallen.
    this.scene.add(this.fallen, this.camera);
    this.weapon = new Weapon(this.camera, this.scene);

    this.attacks = new AttackView(this.scene);
    this.loadPicture = gentleLoader(this.renderer, this.lean);
    this.impacts = new Impacts(this.scene);
    this.canister = new CanisterView(this.scene);
    this.scene.add(this.arcs.ribbons.mesh, this.ghostTrain.group);
    shared.uPools.value = this.pools.places;
    this.station = new Station(this.renderer, this.scene, [this.weapon.body, this.weapon.hands.group, this.attacks.marker]);
    this.motion.steps.onStep = (force) => {
      const { x } = this.camera.position;
      this.sound.play((s) => s.step(floorAt(x), force, x));
    };
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Loads the station and gun. ?quality=high in the address wins over the saved quality. */
  async load(settings: Settings, onProgress: (done: number) => void): Promise<void> {
    const assets = new Assets(this.renderer.capabilities.getMaxAnisotropy(), (done) => onProgress(done * FILES), this.lean);
    const [models] = await Promise.all([
      this.station.load(assets).then(() => Promise.all(FIRST.map((kind) => ZombieModel.load(kind, assets, this.station.probes)))),
      this.weapon.load(assets),
      loadMoves(assets).then((moves) => (this.moves = moves)),
    ]);
    for (const model of models) this.models[model.name] = model;
    assets.dispose();
    this.shimmer = new HeatShimmer(shared.uNoise.value!);
    this.visor = new Visor();
    this.applySettings(settings);
    const wanted = new URLSearchParams(location.search).get('quality') as Quality | null;
    if (wanted && QUALITY_LEVELS.includes(wanted)) this.setQuality(wanted);
    await this.warmUp((done) => onProgress(FILES + (1 - FILES) * done));
    if (this.automatic && this.measures) await this.findQuality();
    this.weapon.hide();
    this.station.dripped = (puddle, x, z) => puddle < AUDIBLE && this.sound.play((s) => s.ambience.drip(puddle, this.panOf(x), -z));
    this.station.onEvent = (event) => {
      if (event === 'sparks') this.sound.play((s) => s.ambience.sparks(0.5));
      else if (event === 'rumble') this.sound.play((s) => s.ambience.train());
    };
    this.weapon.reloading = (step) => this.sound.play((s) => s.reload(this.weapon.kind, step));
  }

  /** Loads a kind of zombie that does not arrive in every run. Until then it walks unseen. */
  prepare(kind: ZombieKind): Promise<void> {
    let done = this.models[kind] ? Promise.resolve() : this.loading.get(kind);
    if (!done) {
      const assets = new Assets(this.renderer.capabilities.getMaxAnisotropy(), () => {}, this.lean, this.loadPicture);
      done = ZombieModel.load(kind, assets, this.station.probes).then(async (model) => {
        assets.dispose();
        await this.rehearse(model);
        this.models[kind] = model;
      });
      this.loading.set(kind, done);
    }
    return done;
  }

  /**
   * Draws every version of a new zombie once, below the floor where nobody sees it. One small piece per frame, so the
   * game keeps running. The graphics card is then ready for the moment it steps out of the tunnel.
   */
  private async rehearse(model: ZombieModel): Promise<void> {
    for (const outfit of model.outfits) {
      await nextFrame();
      const sample = new ZombieView(-1, model, this.moves!, outfit);
      const { group, body } = sample.puppet;
      const meshes: THREE.Mesh[] = [];
      group.traverse((o) => o instanceof THREE.Mesh && meshes.push(o));
      for (const mesh of meshes) mesh.visible = mesh.frustumCulled = false;
      group.position.y = -40;
      group.updateMatrix();
      await nextFrame();
      this.scene.add(group);
      await this.station.compile(group, this.camera);
      for (const mesh of meshes) {
        mesh.visible = true;
        await nextFrame();
        await nextFrame();
        mesh.visible = false;
      }
      for (const mesh of meshes) mesh.frustumCulled = true;
      body.setDetail(0);
      sample.dispose();
    }
  }

  /**
   * Draws everything once behind the loading screen, hidden effects included. The graphics card prepares
   * textures and materials the first time they are drawn, which would otherwise freeze the start of a run.
   */
  private async warmUp(onProgress: (done: number) => void): Promise<void> {
    const samples = Object.values(this.models).flatMap((model) => model.outfits.map((outfit, i) => new ZombieView(-1 - i, model, this.moves!, outfit)));
    for (const { puppet } of samples) this.scene.add(puppet.group.translateZ(-6));
    const changed: { object: THREE.Object3D; visible: boolean; frustumCulled: boolean }[] = [];
    const empty: THREE.InstancedMesh[] = [];
    this.scene.traverse((object) => {
      if (object instanceof THREE.Light) return;
      const { visible, frustumCulled } = object;
      changed.push({ object, visible, frustumCulled });
    });
    for (const { object } of changed) {
      object.visible = true;
      // Draws it even when it is outside the camera's view.
      object.frustumCulled = false;
      // Cartridges and the like: there are none yet, so without this nothing would be drawn.
      if (object instanceof THREE.InstancedMesh && object.count === 0) {
        object.count = 1;
        empty.push(object);
      }
    }
    this.camera.position.set(0, PLAYER.walkwayHeight + PLAYER.eyeHeight, PLAYER.standBack);
    this.camera.updateMatrixWorld(true);

    await this.station.compileAll(this.camera, onProgress);
    for (const { puppet } of samples) puppet.group.visible = false;
    this.weapon.body.visible = this.weapon.hands.group.visible = false;
    this.station.photograph();
    for (const { object } of changed) object.visible = true;
    this.station.renderReflection(this.camera);
    this.renderer.render(this.scene, this.camera);
    this.shimmer?.render(this.renderer, new THREE.Vector3(), 0.24, 1, 0);
    for (const rich of [true, false]) {
      this.film.rich = rich;
      this.film.render(this.renderer, { camera: this.camera, dt: 0, smear: 0, gun: null });
    }
    this.film.rich = QUALITY[this.quality].film;
    this.visor!.slash(1);
    this.visor!.state.cracked = 1;
    this.visor!.render(this.renderer, 0);
    this.visor!.reset();
    // Reading one pixel back waits until the graphics card has really finished.
    const gl = this.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

    for (const { object, visible, frustumCulled } of changed) Object.assign(object, { visible, frustumCulled });
    for (const mesh of empty) mesh.count = 0;
    for (const sample of samples) sample.dispose();
  }

  applySettings(settings: Settings): void {
    this.stale = true;
    this.calm = settings.calmCamera;
    this.gentle = this.station.show.gentle = this.arcs.gentle = settings.lessFlashing;
    this.words.setStyle(settings.textSize, settings.easyFont);
    this.sound.volume = settings.volume;
    this.sound.musicVolume = settings.music;
    this.sound.ambienceVolume = settings.ambience;
    this.fov = settings.fov;
    this.gore = settings.gore;
    const bloodless = settings.gore === 'reduced';
    this.impacts.bloodless = bloodless;
    shared.uGore.value = bloodless ? 0 : 1;
    if (bloodless) {
      this.pools.clear();
      this.bodies.burn();
    }
    this.resize();
    if (settings.quality !== 'auto') this.setQuality(settings.quality);
    else if (!this.automatic || !this.ready) this.startAutomatic();
    this.ready = true;
  }

  /** Starts with what suited this computer before, and steps down if it turns out to be too slow. */
  private startAutomatic(): void {
    this.automatic = true;
    this.applyQuality(this.startOn);
  }

  /** On the first visit: draws a few pictures behind the loading screen, and picks the level this computer can keep up with. */
  private async findQuality(): Promise<void> {
    const { time, exact } = await timePicture(this.renderer, () => this.drawOnce());
    const wanted = suitableQuality(this.quality, time, exact);
    if (wanted !== this.quality) {
      this.applyQuality(wanted);
      await this.station.compile(this.scene, this.camera);
    }
    this.onQuality(wanted);
  }

  private drawOnce(): void {
    this.station.renderReflection(this.camera);
    this.renderer.render(this.scene, this.camera);
    this.film.render(this.renderer, { camera: this.camera, dt: 0, smear: 0, gun: null });
  }

  get currentQuality(): Quality {
    return this.quality;
  }

  /** Sets the quality by hand and stops automatic changes. */
  setQuality(quality: Quality): void {
    this.automatic = false;
    this.applyQuality(quality);
  }

  private applyQuality(quality: Quality): void {
    this.quality = quality;
    this.film.rich = QUALITY[quality].film;
    this.station.setQuality(quality);
    resizeShadow(this.torch, QUALITY[quality].shadowSize);
    this.resize();
  }

  /**
   * Changes to a lower level by itself. Every shader is a different one there, and making them all at once would freeze
   * a slow computer for seconds. So they are made in the background first, a few per frame, while the game goes on.
   */
  private async stepDown(quality: Quality): Promise<void> {
    this.stepping = true;
    const { programs } = this.renderer.info;
    const known = new Set(programs);
    const samples = Object.values(this.models).map((model) => new ZombieView(-1, model, this.moves!, model.outfits[0]!).puppet.group);
    const parts = new Map<THREE.Material, THREE.Object3D>();
    for (const root of [this.scene, ...samples]) {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Points) for (const material of [o.material].flat()) parts.set(material as THREE.Material, o);
      });
    }
    for (const part of new Set(parts.values())) {
      const back = this.station.pretend(quality);
      this.renderer.compile(part, this.camera, this.scene);
      back();
      await nextFrame();
    }
    const busy = () => programs!.some((program) => !known.has(program) && !(program as unknown as { isReady(): boolean }).isReady());
    while (busy()) await nextFrame();
    this.stepping = false;
    // Someone may have picked a level by hand in the meantime.
    if (!this.automatic) return;
    this.applyQuality(quality);
    this.onQuality(quality);
  }

  /** Clears everything left over from the previous run. */
  reset(): void {
    for (const id of [...this.zombies.keys()]) this.remove(id);
    for (const { view } of this.doomed) view.dispose();
    this.doomed = [];
    this.later = [];
    this.stumps = [];
    this.bloater = null;
    this.ghostTrain.clear();
    this.slowed = 0;
    this.shake.reset();
    this.bodies.clear();
    this.pools.clear();
    this.attacks.clear();
    this.impacts.clear();
    this.arcs.clear();
    this.canister.clear();
    this.words.clear();
    this.words.add(this.canister.label);
    this.cold = 0;
    this.motion.reset();
    this.knock.reset();
    this.visor?.reset();
    this.aim.reset();
    this.dying = null;
    this.weapon.begin();
    this.handleWeapon();
    this.holdTorch();
    this.station.show.restore();
  }

  handle(event: GameEvent): void {
    if (event.type === 'shot') {
      const view = event.zombieId === null ? null : this.zombies.get(event.zombieId);
      if (view === undefined) return;
      const { weapon } = this;
      weapon.ready();
      this.handleWeapon();
      const progress = event.length > 1 ? event.letter / (event.length - 1) : 1;
      this.burnLetter(view?.labels[event.head] ?? this.canister.label, view?.puppet.foreheads[event.head] ?? this.canister.middle, event.letter);
      this.shoot(view, event.head, event.final, progress);
    } else if (event.type === 'wounded') {
      const view = this.zombies.get(event.zombieId);
      if (view) this.wound(view, event);
    } else if (event.type === 'killed') {
      const view = this.zombies.get(event.zombieId);
      if (view) this.doom(view, event);
    } else if (event.type === 'closeCall') {
      this.sound.play((s) => s.slow(SLOW.close.lasts));
    } else if (event.type === 'spree') {
      this.station.show.pulse();
      this.sound.play((s) => s.spree());
    } else if (event.type === 'chained') {
      const a = this.zombies.get(event.from) ?? this.doomed.find(({ view }) => view.id === event.from)?.view;
      const b = this.zombies.get(event.to);
      if (!a || !b) return;
      this.arcs.strike(a.forehead, b.puppet.foreheads[event.head]!);
      this.sound.play((s) => s.chain(this.panOf(b.forehead.x)));
    } else if (event.type === 'hush') {
      this.sound.play((s) => s.hush(MASTERS.hush));
    } else if (event.type === 'arrived') {
      this.station.start('rumble');
      this.sound.play((s) => s.master(event.kind));
    } else if (event.type === 'blackout') {
      this.station.show.goDark(MASTERS.blackout - 0.25);
      this.sound.play((s) => s.blackout(MASTERS.blackout - 0.25));
    } else if (event.type === 'canister') {
      this.sound.play((s) => s.canister(this.panOf(this.canister.middle.x)));
    } else if (event.type === 'power') {
      this.canister.burst(event.kind);
      this.words.burnUp(this.canister.label);
      this.sound.play((s) => s.power(event.kind, this.panOf(this.canister.middle.x)));
      if (event.kind === 'shockwave') this.shake.hit(0.4);
    } else if (event.type === 'misfire') {
      this.weapon.misfire();
      this.sound.play((s) => s.misfire());
    } else if (event.type === 'warning') {
      const x = this.zombies.get(event.zombieId)?.forehead.x ?? 0;
      this.sound.play((s) => s.warning(event.kind, this.panOf(x)));
    } else if (event.type === 'pushback') {
      this.sound.play((s) => s.shockwave());
    } else if (event.type === 'landed') {
      this.attacks.land(event.kind, event.x);
      this.sound.play((s) => s.land(event.kind, this.panOf(event.x)));
      if (event.kind !== 'spit') this.shake.hit(0.7);
    } else if (event.type === 'raised') {
      this.sound.play((s) => s.snarl(this.panOf(this.zombies.get(event.zombieId)?.forehead.x ?? 0)));
    } else if (event.type === 'swipe') {
      if (!event.hits) this.sound.play((s) => s.swipe(this.panOf(this.zombies.get(event.zombieId)?.forehead.x ?? 0)));
    } else if (event.type === 'strike') {
      const { visor } = this;
      const claws = event.cause === 'claw';
      // The left hand of someone who faces you comes from your right.
      const from = claws ? (event.hand === 'l' ? 1 : -1) : Math.sign((this.zombies.get(event.zombieId)?.forehead.x ?? 0) - this.camera.position.x) || 1;
      this.shake.hit(0.5);
      this.knock.hit(event.cause, from, event.strikes);
      this.aim.scoped = false;
      if (visor) {
        visor.state.hurt = 1;
        visor.state.cracked = Math.max(visor.state.cracked, 0.3 + (0.7 * event.strikes) / STRIKES.max);
        if (claws) visor.slash(from);
        if (event.cause === 'spit') visor.state.acid = 0.6;
      }
      if (claws) this.sound.play((s) => s.claw(from * 0.6));
      this.sound.play((s) => s.strike(event.strikes));
    } else if (event.type === 'pounced') {
      this.shake.hit(0.5);
      this.sound.play((s) => s.pounce(this.panOf(this.zombies.get(event.zombieId)?.forehead.x ?? 0)));
    } else if (event.type === 'maul') {
      const from = event.hand === 'l' ? 1 : -1;
      this.dying?.blow(from);
      this.visor?.slash(from, true);
      if (this.visor) this.visor.state.hurt = 0.8;
      this.sound.play((s) => s.claw(from * 0.5));
      this.splash();
    } else if (event.type === 'death') {
      const { position, rotation } = this.camera;
      const start = { x: position.x, y: position.y, z: position.z, pitch: rotation.x, yaw: rotation.y, roll: rotation.z };
      // You fall towards the middle, where there is room.
      this.dying = new Dying(event.cause, start, position.x > 0 ? -1 : 1, restsAt(position.x), this.calm ? CAMERA.calm : 1);
      if (this.visor) {
        this.visor.state.cracked = 1.7;
      }
      this.sound.play((s) => s.mob());
    }
  }

  /** A letter hits a zombie, or the canister if `view` is null. */
  private shoot(view: ZombieView | null, head: number, final: boolean, progress: number): void {
    const { weapon, impacts } = this;
    const { spec, kind } = weapon;
    const from = weapon.muzzleAt(muzzle);
    const bullet = spec.shot.kind === 'bullet';
    const { point, out, armour } = view ? view.hit(from, final, head, bullet ? HOLE : BURN) : this.hitCanister(from);
    weapon.fire(point, final, (piece, at) => {
      if (bullet) impacts.bullet(at, out, armour, final);
      else impacts.hit(at, out, armour, final && piece === 0);
    });
    this.aim.fire(final);
    this.sound.play((s) => s.shot(kind, progress, final, this.panOf(point.x)));
  }

  /** Its last word is gone. It falls as soon as the shot gets there. */
  private doom(view: ZombieView, { by, forward, head, kind }: Extract<GameEvent, { type: 'killed' }>): void {
    const { puppet } = view;
    const bloater = by === 'burst' ? this.bloater : null;
    if (kind === 'bloater') this.bloater = view.id;
    const wait = by === 'shot' ? flightTime(view.forehead.distanceTo(this.camera.position), this.weapon.spec.shot, true) : 0;
    for (const label of view.labels) this.words.burnUp(label);
    view.silence();
    puppet.motion.onStep = null;
    this.zombies.delete(view.id);
    this.doomed.push({ view, wait: bloater === null ? wait : BURSTS, bloater, fall: () => this.fall(view, forward, by === 'burst', head) });
  }

  /** Raises the scope to your eye, or lowers it. Returns whether it is up now. */
  toggleScope(up = !this.aim.scoped): boolean {
    if (up !== this.aim.scoped) this.sound.play((s) => s.scope(up));
    return (this.aim.scoped = up);
  }

  /** Puts away what you hold and draws another weapon. */
  takeWeapon(kind: WeaponKind): boolean {
    if (this.dying || !this.weapon.take(kind)) return false;
    // Your eye leaves the sight first.
    this.aim.scoped = false;
    this.handleWeapon();
    this.sound.play((s) => s.draw(kind));
    return true;
  }

  /** The next weapon in the row, or the one before it. */
  changeWeapon(step: 1 | -1): boolean {
    const at = WEAPON_KINDS.indexOf(this.weapon.kind);
    return this.takeWeapon(WEAPON_KINDS[(at + step + WEAPON_KINDS.length) % WEAPON_KINDS.length]!);
  }

  private handleWeapon(): void {
    const { kick, focus } = WEAPONS[this.weapon.kind];
    Object.assign(this.aim.handling, { kick, focus });
  }

  /** Looking through a lens, and how far your eye is there, 0 to 1. */
  private get throughLens(): number {
    const { spec } = this.weapon;
    return spec.lens ? this.aim.scope : 0;
  }

  /** `dt` moves the zombies and whatever flies around, `worldDt` the station and you. The first is shorter in slow motion. `since` is the real time since the last frame. */
  render(sim: Simulation, dt: number, worldDt: number, since = worldDt): void {
    const slower = this.automatic && !this.stepping && worldDt > 0 ? this.guard.check(this.quality, since) : null;
    if (slower) void this.stepDown(slower);
    this.worldTime += worldDt;
    this.station.update(worldDt);
    const steady = this.calm ? CAMERA.calm : 1;
    const tremble = this.station.show.rumble * 0.012 * steady;
    // Time only slows down for the others. Your own hands and eyes are as fast as ever.
    const own = this.dying ? dt : dt > 0 ? worldDt : 0;
    this.slowed += ((dt > 0 && !sim.dead ? 1 - sim.pace : 0) - this.slowed) * (1 - Math.exp(-worldDt * 14));
    const shake = this.shake.update(own) * steady;
    const stomp = this.stomp.update(own) * steady;
    this.knock.update(own);
    const eye = PLAYER.walkwayHeight + PLAYER.eyeHeight;
    const target = sim.target ? this.placeOf(sim.target) : null;
    this.loadAhead(sim);
    const towards: Direction | null = target && {
      yaw: Math.atan2(sim.player.x - target.x, PLAYER.standBack - target.z),
      pitch: Math.atan2(target.y - eye, Math.hypot(sim.player.x - target.x, PLAYER.standBack - target.z)),
    };
    const { aim } = this;
    if (sim.dead) aim.scoped = false;
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(this.fov / 2));
    aim.update({ halfWidth: halfHeight * this.camera.aspect, halfHeight, target: towards, calm: this.calm }, own);
    // In slow motion the view closes in a little.
    this.zoomTo(halfHeight * aim.zoom(halfHeight) * (1 - 0.09 * this.slowed * steady));
    // Through the scope the view is already on the zombie.
    this.motion.update({ target: aim.scoped ? null : towards, strikes: sim.strikes, velocity: sim.dead ? 0 : sim.player.velocity, calm: this.calm }, worldDt);
    if (this.dying) {
      this.dying.face = this.closestFace();
      for (const moment of this.dying.update(worldDt)) this.dyingMoment(moment, sim);
      const { x, y, z, pitch, yaw, roll } = this.dying.eyes;
      this.camera.position.set(x, y - stomp * 0.01, z);
      this.camera.rotation.set(pitch, yaw, roll, 'YXZ');
    } else {
      this.camera.position.set(
        sim.player.x + Math.sin(this.worldTime * 47) * shake * 0.045 + Math.sin(this.worldTime * 47) * tremble,
        eye + this.motion.lift - stomp * 0.028 + Math.sin(this.worldTime * 53) * tremble - Math.abs(this.knock.push) * 0.18 * steady,
        PLAYER.standBack - this.knock.push * steady,
      );
      this.camera.rotation.set(
        this.motion.pitch + aim.view.pitch - shake * 0.05 - stomp * 0.006 + this.knock.pitch * steady,
        this.motion.yaw + aim.view.yaw + this.knock.yaw * steady,
        this.motion.roll + shake * 0.03 + this.knock.roll * steady,
        'YXZ',
      );
    }
    this.camera.updateMatrixWorld(true);
    this.drawCrosshair(sim.dead);
    this.sound.play((s) => s.update({ strikes: sim.strikes, breath: this.motion.breath, muffled: this.dying ? 0.35 + 0.4 * this.dying.dark : Math.max([0, 0.22, 0.42][sim.strikes - STRIKES.max + 3] ?? 0, (this.visor?.state.hurt ?? 0) * 0.7, this.slowed * 0.3), dead: sim.dead }, worldDt));

    // Frozen zombies live through less time than you do.
    const theirs = dt * sim.powers.pace;
    this.cold += ((sim.powers.frozen > 0.4 ? 1 : 0) - this.cold) * (1 - Math.exp(-own * (sim.powers.frozen > 0.4 ? 7 : 2.5)));
    this.canister.update(sim.canister, dt, this.pixelsPerMetre * this.renderer.getPixelRatio());
    this.syncZombies(sim, theirs, own);
    this.runTrain(own);
    this.weapon.update(
      {
        target,
        aim: this.aimedAt,
        scope: aim.scope,
        zoom: Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / NORMAL_VIEW,
        word: sim.target?.word.text ?? '',
        typed: sim.target?.word.typed ?? 0,
        combo: sim.score.combo,
        strikes: sim.strikes,
        velocity: sim.player.velocity,
        against: sim.player.against,
        step: this.motion.steps.lift,
        breath: this.motion.breath,
        dead: sim.dead,
        defend: this.dying?.defend ?? 1,
        calm: this.calm,
        gentle: this.gentle,
        pixelsPerMetre: this.pixelsPerMetre * this.renderer.getPixelRatio(),
      },
      this.dying ? worldDt : own,
    );
    if (this.lost.length > 0) {
      for (const { part, at } of this.lost) part.position.copy(at).applyMatrix4(this.weapon.torch.matrixWorld);
    }
    this.drawAttack(sim, theirs);
    this.arcs.update(own);
    this.impacts.update(dt, this.pixelsPerMetre * this.renderer.getPixelRatio(), 1 - 0.92 * this.station.show.blackout);
    this.station.renderReflection(this.camera);
    this.renderer.render(this.scene, this.camera);
    if (this.quality !== 'low' && this.weapon.body.visible) {
      this.shimmer?.render(this.renderer, this.weapon.ventsAt(this.vents).project(this.camera), 0.24, this.weapon.heat, worldDt);
    }
    this.updateFilm(sim, worldDt, since);
    this.updateVisor(sim, worldDt);
  }

  /** Music, voices and the station. Call every frame, also while nothing moves. `theme` is what plays outside a run. */
  listen(sim: Simulation, dt: number, state: 'menu' | 'paused' | 'playing' | 'dying'): void {
    const hurt = this.visor?.state.hurt ?? 0;
    const master = sim.zombies.find((z) => ZOMBIES[z.kind].master);
    const theme: ThemeName | null = state === 'dying' ? null : state !== 'playing' ? 'menu' : master ? (master.kind as MasterKind) : this.weapon.kind;
    this.sound.playMusic({ theme, heat: this.heatOf(sim), muffled: state === 'dying' ? 0.8 : state === 'paused' ? 0.3 : Math.min(0.55, hurt * 0.55 + this.slowed * 0.5) }, dt);
    const { show } = this.station;
    this.sound.play((s) => s.ambience.update({ lamp: show.levels.flicker, muffled: state === 'dying' ? 0.8 : state === 'paused' ? 0.35 : hurt * 0.6 }, dt));
    if (state === 'paused' || state === 'dying') return;
    const speaker = this.chorus.update(dt * sim.powers.pace, sim.zombies.filter((z) => z.doing.name !== 'entering' || z.doing.time > 0.4));
    if (!speaker) return;
    // Towards the side you see it on: far away that is hardly to one side at all.
    const { x, z } = this.camera.position;
    const away = Math.atan2(speaker.x - x, z + speaker.distance) + this.camera.rotation.y;
    this.sound.play((s) => s.voice(speaker.kind, Math.max(-1, Math.min(1, Math.sin(away) * 1.9)), speaker.distance));
  }

  /** Nothing moves, and the last picture shows everything there is to see. */
  get resting(): boolean {
    return !this.stale && this.film.soft === (this.blurred ? 1 : 0);
  }

  private updateFilm(sim: Simulation, dt: number, since: number): void {
    const { film } = this;
    this.stale = false;
    film.soft = this.blurred ? Math.min(1, film.soft + since * 3.2) : Math.max(0, film.soft - since * 4.5);
    const held = !sim.dead && this.weapon.body.visible;
    film.render(this.renderer, {
      camera: this.camera, dt,
      smear: this.calm ? 0 : 1 - 0.75 * this.throughLens,
      gun: held ? this.weapon.ventsAt(this.vents).project(this.camera) : null,
    });
  }

  /** How fast the world moves for someone who is dying. */
  get pace(): number {
    return this.dying?.pace ?? 1;
  }

  /** Straight to the end of the death sequence. */
  finishDying(): void {
    if (!this.dying) return;
    this.dying.finish();
    for (const group of ['steady', 'flicker', 'train', 'red'] as const) this.station.show.turnOff(group);
    this.torchLife = 0;
  }

  private dyingMoment(moment: Moment, sim: Simulation): void {
    const { show } = this.station;
    if (moment === 'dropGun') {
      const x = restsAt(sim.player.x);
      const side = x > 0 ? -1 : 1;
      const seconds = DROPS;
      // Comes to rest on the walkway next to your shoulder, its torch shining up at whoever comes.
      spot.set(x + side * 0.62, PLAYER.walkwayHeight + 0.07, DEATH.lies + 0.12);
      this.weapon.drop(this.fallen, spot, new THREE.Euler(0.42, side * 0.34, Math.PI * 0.47), seconds);
      // The torch follows the gun but never becomes a part of it: the gun is hidden while the floor's reflection is
      // drawn, and a light that comes and goes makes every material start over.
      const toGun = this.weapon.torch.matrixWorld.clone().invert();
      for (const part of [this.torch, this.torch.target]) this.fallen.attach(part);
      this.lost = [this.torch, this.torch.target].map((part) => ({ part, at: part.position.clone().applyMatrix4(toGun) }));
      this.sound.play((s) => s.clatter(seconds));
    } else if (moment === 'floor') {
      this.sound.play((s) => (s.thud(1, 0), s.step('metal', 1, 0)));
      if (this.visor) this.visor.state.hurt = 1;
    } else if (moment === 'heartbeat') {
      this.sound.play((s) => s.heartbeat(1));
    } else if (moment === 'gasp') {
      this.sound.play((s) => s.gasp(1 - smooth(1, DEATH.black, this.dying!.time)));
    } else if (moment === 'lastGasp') {
      this.sound.play((s) => s.lastGasp());
    } else if (moment === 'torch') {
      this.torchLife = 0;
      this.sound.play((s) => s.lampOut(0));
    } else {
      show.turnOff(moment);
      this.sound.play((s) => s.lampOut(moment === 'train' ? -0.6 : moment === 'red' ? 0 : 0.4));
    }
  }

  private updateVisor(sim: Simulation, dt: number): void {
    const { visor, dying } = this;
    if (!visor) return;
    const { state } = visor;
    const towards = (now: number, goal: number, pace: number) => now + (goal - now) * (1 - Math.exp(-dt * pace));
    state.hurt = Math.max(0, state.hurt - dt * 1.7);
    // The blood pulses faintly with the heartbeat.
    state.blood = towards(state.blood, dying ? 0.72 + 0.28 * smooth(0.5, 3.8, dying.time) : sim.strikes === 0 ? 0 : 0.24 + (0.42 * sim.strikes) / STRIKES.max, 7);
    // It runs off in time for you to see them come.
    state.acid = dying?.cause === 'spit' ? towards(state.acid, dying.time < 0.5 ? 0.62 : 0.16, 1.6) : Math.max(0, state.acid - dt * 0.42);
    state.wet = Math.max(0, state.wet - dt * 0.35);
    state.cold = this.cold < 0.01 ? 0 : this.cold;
    state.dark = dying?.dark ?? 0;
    state.scope = this.throughLens;
    if (state.scope > 0) this.weapon.lensAt(visor.lens);
    // The torch flickers before it dies.
    const life = this.torchLife * (dying && dying.time > 4.1 && this.torchLife > 0 ? 0.55 + 0.45 * Math.sign(Math.sin(this.worldTime * 17) + 0.5) : 1);
    // While the gun tumbles past your hands, its torch would blind you.
    const falls = dying && dying.time < DEATH.floor + 0.2 && this.lost.length > 0 ? 0.1 + 0.9 * smooth(DROPS, DROPS + 0.25, dying.time) : 1;
    this.torch.intensity = TORCH * life * falls * (1 - this.station.show.blackout);
    visor.render(this.renderer, dt);
  }

  /** The face of the zombie that is closest to yours while you lie there. */
  private closestFace(): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let least = 5;
    for (const { forehead } of this.zombies.values()) {
      const far = forehead.distanceTo(this.camera.position) + Math.abs(forehead.x - this.camera.position.x);
      if (far < least) [best, least] = [forehead, far];
    }
    return best;
  }

  /** Your own blood, thrown up in front of your eyes. */
  private splash(): void {
    this.camera.getWorldDirection(mouth);
    spot.copy(this.camera.position).addScaledVector(mouth, 0.45);
    this.impacts.bleed(spot, mouth.multiplyScalar(1.4).setY(1.3), 34, 2.2);
  }

  /** Puts the torch back on the gun. */
  private holdTorch(): void {
    this.camera.add(this.torch, this.torch.target);
    this.torch.position.set(0.3, -0.2, -0.9);
    this.torch.target.position.set(-0.2, -0.6, -12);
    this.torch.quaternion.identity();
    this.lost = [];
    this.torch.scale.setScalar(1);
    this.torchLife = 1;
  }

  /** `halfHeight` is half of what you see from top to bottom, one metre ahead. */
  private zoomTo(halfHeight: number): void {
    const fov = THREE.MathUtils.radToDeg(Math.atan(halfHeight) * 2);
    if (Math.abs(fov - this.camera.fov) < 1e-4) return;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
  }

  /** Puts the crosshair on screen, and works out what it points at. */
  private drawCrosshair(dead: boolean): void {
    const { x, y } = this.aim.at;
    const { style } = this.crosshair;
    this.aimedAt.set(x, y, 0.5).unproject(this.camera).sub(this.camera.position).normalize().multiplyScalar(9).add(this.camera.position);
    style.transform = `translate(${((x + 1) * 0.5 * this.width).toFixed(1)}px, ${((1 - y) * 0.5 * this.height).toFixed(1)}px)`;
    // Sights take the place of the crosshair.
    style.opacity = `${dead ? 0 : Math.max(0, 1 - this.aim.scope * 2.5) * 0.85}`;
    style.setProperty('--loose', this.aim.loose.toFixed(3));
    document.documentElement.classList.toggle('scoped', this.throughLens > 0.5);
  }

  /** How far to the left (-1) or right (1) something is heard. */
  private panOf(x: number): number {
    return Math.max(-1, Math.min(1, (x - this.camera.position.x) * 0.28));
  }

  /** Size on screen of something one metre high, one metre away. */
  private get pixelsPerMetre(): number {
    return this.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
  }

  /** Where the gun has to aim. */
  private placeOf({ zombie, word }: Target): THREE.Vector3 {
    return zombie ? this.headOf(zombie, word.head) : this.canister.middle.clone();
  }

  /** The middle of a zombie's forehead. */
  private headOf(z: Zombie, head = 0): THREE.Vector3 {
    return this.zombies.get(z.id)?.puppet.foreheads[head]?.clone() ?? new THREE.Vector3(z.x, ZOMBIES[z.kind].headHeight, -z.distance);
  }

  /** Loads the zombies that will soon be needed, one kind at a time. */
  private loadAhead(sim: Simulation): void {
    if (this.busyLoading) return;
    const next = (Object.keys(ZOMBIES) as ZombieKind[]).find((kind) => !this.models[kind] && ZOMBIES[kind].tier <= sim.tier + TIERS_AHEAD);
    if (!next) return;
    this.busyLoading = true;
    this.prepare(next).catch((error: unknown) => console.error(error)).finally(() => (this.busyLoading = false));
  }

  /** Whether this kind of zombie can be drawn. */
  has(kind: ZombieKind): boolean {
    return this.models[kind] !== undefined;
  }

  /** A shot strikes the glass of the canister. */
  private hitCanister(from: THREE.Vector3): { point: THREE.Vector3; out: THREE.Vector3; armour: boolean } {
    const { middle } = this.canister;
    const out = from.clone().sub(middle).normalize();
    this.canister.jolt(from);
    return { point: middle.clone().addScaledVector(out, 0.11).add(spot.set(0, (Math.random() - 0.5) * 0.3, 0)), out, armour: true };
  }

  /** It lost a word and shows it. */
  private wound(view: ZombieView, { kind, head, left, by }: Extract<GameEvent, { type: 'wounded' }>): void {
    this.words.burnUp(view.labels[head]!);
    const { puppet } = view;
    const at = puppet.foreheads[head]!;
    const happens = () => {
      view.flare(head);
      if (kind === 'hive') puppet.loseHead(head);
      if (kind === 'armoured') {
        // Knocked off backwards, and to the side it was hit on.
        const side = (view.side || Math.random() - 0.5) * 1.1;
        if (view.lose('helmet', out.set(-side, 3.1, -0.9 - Math.random() * 0.5), this.bodyEvents.pieceLands)) for (let i = 0; i < 3; i++) this.impacts.hit(at, spot.set(i - 1, 0.6, 0.6).normalize().clone(), true, true);
      }
      if (kind === 'brute') this.breakDown(view, left);
      if (by !== 'shot') this.impacts.hit(at, spot.set(0, 0.4, 0.9).clone(), false, true);
      this.sound.play((s) => s.wounded(kind, left, this.panOf(at.x)));
    };
    if (by === 'burst' && this.bloater !== null) this.later.push({ wait: BURSTS, bloater: this.bloater, happens });
    else happens();
  }

  /** The Brute loses an arm with its first word, and with the second its leg gives way. */
  private breakDown(view: ZombieView, left: number): void {
    const { puppet } = view;
    if (left > 1) {
      if (this.gore === 'reduced') return;
      puppet.joint('arm_l', spot);
      out.subVectors(spot, puppet.joint('spine_5', mouth)).setY(0).normalize().multiplyScalar(2.1).setY(2.6);
      const from = spot.clone();
      if (!view.lose('arm_l', out, this.bodyEvents.pieceLands)) return;
      this.impacts.rip(from, out);
      this.sound.play((s) => s.tear(this.panOf(from.x)));
      this.stumps.push({ view, left: STUMP, next: 0 });
      return;
    }
    this.later.push({
      wait: KNEE, bloater: null,
      happens: () => {
        const { position } = puppet.group;
        this.stomp.hit(1.2 * smooth(16, 2, position.distanceTo(this.camera.position)));
        this.impacts.thump(position, 0.8);
        this.sound.play((s) => s.knee(this.panOf(position.x)));
      },
    });
  }

  /** The ghost train runs in your own time, however slowly the rest moves. */
  private runTrain(dt: number): void {
    const front = this.ghostTrain.update(dt);
    if (front === null) return;
    this.shake.hit(0.05 * smooth(-30, -2, front) * smooth(40, 10, front));
    this.wakeIn -= dt;
    if (front > 2 || front < -30 || this.wakeIn > 0) return;
    this.wakeIn = 0.03;
    this.impacts.wake(spot.set(-5.3, -0.4, Math.min(front, -0.5)));
  }

  /** `dt` is the world's time, `own` yours. Shots fly in yours. */
  private syncZombies(sim: Simulation, dt: number, own: number): void {
    const alive = new Set(sim.zombies.map((z) => z.id));
    for (const id of [...this.zombies.keys()]) if (!alive.has(id)) this.remove(id);
    const { position: eye } = this.camera;
    for (const one of [...this.doomed]) {
      one.wait -= one.bloater === null ? own : dt;
      if (one.wait > 0) {
        one.view.linger(dt, this.station, eye, this.bodyEvents.smoulders);
        one.view.moveLoose(dt, NOTHING, eye);
        continue;
      }
      this.doomed.splice(this.doomed.indexOf(one), 1);
      one.fall();
    }
    for (const one of [...this.later]) {
      one.wait -= dt;
      if (one.wait > 0) continue;
      this.later.splice(this.later.indexOf(one), 1);
      one.happens();
    }
    for (const z of sim.zombies) {
      const view = this.zombies.get(z.id) ?? this.welcome(z);
      view?.update(z, sim.attack, danger.set(sim.attack?.x ?? 0, 1.7, 0.7), dt, this.station, this.camera.position, this.cold, (at) => this.impacts.smoulder(at), this.pile);
      if (view && view.loose.length > 0) view.moveLoose(dt, this.bodies.ballsNear(view.loose[0]!.middle), eye);
    }
    this.bleedStumps(dt);
    this.bodies.update(dt, new Set(sim.bodies.map((b) => b.id)), this.station, this.camera.position, this.bodyEvents);
    this.pools.update(dt);
    this.placeWords(sim);
  }

  /** Puts a new zombie in the scene, as soon as its model is there. */
  private welcome(z: Zombie): ZombieView | null {
    const model = this.models[z.kind];
    if (!model) {
      void this.prepare(z.kind);
      return null;
    }
    const view = new ZombieView(z.id, model, this.moves!);
    this.zombies.set(z.id, view);
    this.scene.add(view.puppet.group);
    if (view.puppet.lamp) this.scene.add(view.puppet.lamp.chain);
    this.words.add(...view.labels);
    if (HEAVY[z.kind]) {
      // Their steps are felt more the closer they come.
      view.puppet.motion.onStep = () => {
        const { position } = view.puppet.group;
        const force = HEAVY[z.kind]! * smooth(16, 2, position.distanceTo(this.camera.position));
        this.stomp.hit(force);
        this.sound.play((s) => s.stomp(force, this.panOf(position.x)));
      };
    }
    return view;
  }

  /** How wild the music gets, 0 to 1: they are close, you are hurt, and you type without a mistake. */
  private heatOf({ zombies, strikes, score }: Simulation): number {
    const close = zombies.reduce((sum, z) => sum + smooth(14, 3, z.distance), 0);
    return Math.min(1, close / 6 + 0.25 * (strikes / STRIKES.max) + 0.09 * (score.combo - 1));
  }

  /** Sparks where a letter has just been burned away. */
  private burnLetter(label: HTMLElement, place: THREE.Vector3, letter: number): void {
    const at = this.words.letterAt(label, letter);
    if (!at) return;
    const depth = spot.copy(place).project(this.camera).z;
    spot.set((at.x / this.width) * 2 - 1, 1 - (at.y / this.height) * 2, depth).unproject(this.camera);
    // A little closer than the skin, or the sparks would start inside the head.
    spot.lerp(this.camera.position, 0.1 / Math.max(0.5, spot.distanceTo(this.camera.position)));
    const far = place.distanceTo(this.camera.position);
    this.impacts.letter(spot, (at.size / this.pixelsPerMetre) * far, far);
  }

  /** The last word is gone: it burns out across the skull, and the zombie dies the way its kind does. */
  private fall(view: ZombieView, forward: boolean, blown: boolean, head: number): void {
    const { puppet, model } = view;
    view.flare(head);
    // First the word flares up, then the blood hides it.
    this.later.push({ wait: 0.07, bloater: null, happens: () => this.impacts.kill(puppet.foreheads[head] ?? view.forehead, this.camera.position) });
    this.sound.play((s) => s.dies(model.name, this.panOf(view.forehead.x)));
    if (ZOMBIES[model.name].master) this.sound.play((s) => s.slow(SLOW.master.lasts));
    this.bodies.add(view, { forward, blown, side: view.side, speed: puppet.pace }, this.gore);
  }

  /** Whoever stood next to this Bloater is hurt now. */
  private burstOf(id: number): void {
    for (const one of this.doomed) if (one.bloater === id) one.wait = 0;
    for (const one of this.later) if (one.bloater === id) one.wait = 0;
    if (this.bloater === id) this.bloater = null;
  }

  private bleedStumps(dt: number): void {
    this.stumps = this.stumps.filter((s) => s.left > 0);
    for (const stump of this.stumps) {
      stump.left -= dt;
      stump.next -= dt;
      if (stump.next > 0) continue;
      stump.next = 0.045;
      const strong = (0.35 + 0.65 * Math.max(0, Math.sin(stump.left * 15))) * (stump.left / STUMP);
      const { puppet } = stump.view;
      puppet.joint('arm_l', spot);
      out.subVectors(spot, puppet.joint('spine_5', mouth)).setY(0).normalize().multiplyScalar(1.4 * strong).setY(0.5 * strong);
      this.impacts.bleed(spot, out, Math.ceil(5 * strong), 0.45);
    }
  }

  private readonly pile = (x: number, z: number): number => this.bodies.height(x, z);

  /** How much is felt of something that happens there, 0 to 1. */
  private nearness(at: THREE.Vector3): number {
    return smooth(16, 2, at.distanceTo(this.camera.position));
  }

  private readonly bodyEvents: BodyEvents = {
    landed: (kind, at, force) => {
      const heavy = HEAVY[kind] ?? 0;
      this.stomp.hit((0.12 + heavy) * force * smooth(14, 2, at.distanceTo(this.camera.position)));
      this.sound.play((s) => s.fall(force * (0.5 + heavy * 0.5), kind === 'armoured', this.panOf(at.x), at.distanceTo(this.camera.position)));
      this.impacts.bleed(spot.copy(at).setY(0.1), out.set(0, 1.1, 0), 12, 1.9);
      if (heavy > 0.1) this.impacts.thump(at, 0.4 + 0.6 * heavy);
    },
    spurts: (at, speed, amount) => this.impacts.bleed(at, speed, amount, 0.5),
    bleedsOut: (kind, at) => this.gore === 'full' && this.pools.add(at.x, at.z, (POOL[kind] ?? 0.42) * (0.75 + Math.random() * 0.5)),
    smoulders: (at) => this.impacts.smoulder(at),
    sizzles: (at) => this.impacts.sizzle(at),
    crumbles: (at) => this.impacts.crumble(at),
    splashes: (at) => {
      this.impacts.splash(spot.copy(at).setY(-0.4));
      this.stomp.hit(0.5 * this.nearness(at));
      this.sound.play((s) => s.plunge(this.panOf(at.x)));
    },
    pieceLands: (at, force, stiff) => {
      const pan = this.panOf(at.x);
      if (stiff) {
        this.sound.play((s) => s.clank(force, pan));
        return;
      }
      this.sound.play((s) => s.thud(0.35 + 0.4 * force, pan));
      this.impacts.bleed(spot.copy(at).setY(0.08), out.set(0, 0.9, 0), 14, 1.5);
      if (this.gore === 'full') this.pools.add(at.x, at.z, 0.2 + Math.random() * 0.12, 0.2);
    },
    beat: (beat, view, at) => {
      const { position: eye } = this.camera;
      const pan = this.panOf(at.x);
      if (beat === 'throat') {
        this.impacts.acidBurst(at, eye);
        this.sound.play((s) => s.rupture(pan));
      } else if (beat === 'splits') {
        this.impacts.lightBurst(at);
        this.sound.play((s) => s.split(pan));
      } else if (beat === 'bursts') {
        this.impacts.gas(at);
        this.shake.hit(0.35 * this.nearness(at));
        this.sound.play((s) => s.burst(pan));
        this.burstOf(view.id);
      } else if (beat === 'lamp') {
        view.shatter('lamp');
        this.impacts.glass(at);
        // It reaches him after this much of your own time.
        const comes = TRAIN_COMES / SLOW.master.slowest;
        this.station.show.surge();
        this.station.start('rumble');
        this.ghostTrain.start(view.puppet.group.position.z, comes);
        this.sound.play((s) => (s.surge(SURGES, pan), s.ghostTrain(comes)));
      } else if (beat === 'taken') {
        this.shake.hit(0.6);
        this.impacts.splash(spot.copy(at).setY(0.4));
        this.sound.play((s) => s.taken(pan));
      } else if (beat === 'tears') {
        this.impacts.rip(at, spot.copy(at).sub(view.puppet.group.position).setY(0).normalize().multiplyScalar(2).setY(2.4));
        this.sound.play((s) => s.tear(pan));
      } else if (beat === 'caves') {
        this.sound.play((s) => s.cave(pan));
      } else if (beat === 'wave') {
        this.impacts.wave(at);
        this.stomp.hit(1.6 * this.nearness(at));
        this.sound.play((s) => s.wave(pan));
        if (this.visor) this.visor.state.wet = Math.max(this.visor.state.wet, 0.55 * smooth(9, 3, at.distanceTo(eye)));
      } else this.sound.play((s) => s.ash(pan));
    },
  };

  /** Puts each word on its zombie's forehead, and one under the canister. */
  private placeWords(sim: Simulation): void {
    const words: ForeheadWord[] = [];
    const turn = this.camera.rotation.z;
    const scoped = this.throughLens > 0.5;
    // Zoomed in, a word is as large as it would be from closer by.
    const nearer = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / Math.tan(THREE.MathUtils.degToRad(this.fov / 2));
    const place = (at: THREE.Vector3, about: Pick<ForeheadWord, 'label' | 'word' | 'typed' | 'locked' | 'note' | 'hangs' | 'distance' | 'tilt' | 'forehead'> & { hidden: boolean }) => {
      const point = at.project(this.camera);
      // Through the scope you only read what you see.
      const outside = scoped && Math.max(Math.abs(point.x), Math.abs(point.y)) > 1;
      words.push({ ...about, distance: about.distance * nearer, hidden: sim.dead || point.z > 1 || outside || about.hidden, x: (point.x + 1) * 0.5 * this.width, y: (1 - point.y) * 0.5 * this.height });
    };
    for (const z of sim.zombies) {
      const view = this.zombies.get(z.id);
      if (!view) continue;
      const seen = sim.isVisible(z);
      const distance = z.distance + PLAYER.standBack;
      const forehead = (FOREHEAD * this.pixelsPerMetre) / Math.max(0.5, distance);
      view.labels.forEach((label, head) => {
        const word = z.words.find((w) => w.head === head);
        const locked = word !== undefined && word === sim.locked;
        // One mark for each word that is still to come.
        const note = '\u25c6'.repeat(z.coming.length);
        place(this.headOf(z, head), { label, word: word?.text ?? '', typed: word?.typed ?? 0, note, locked, hidden: !word || (!locked && !seen), distance, forehead, tilt: view.puppet.tilts[head]! - turn });
      });
    }
    const { canister } = sim;
    const { label } = this.canister;
    label.hidden = !canister;
    if (canister) {
      const { word, kind, distance } = canister;
      label.dataset.power = kind;
      const at = this.canister.middle.clone();
      at.y -= 0.34;
      place(at, { label, word: word.text, typed: word.typed, note: POWER_NAMES[kind], hangs: true, locked: word === sim.locked, hidden: !sim.powers.canBeShot || sim.blackout > 0, distance: distance + PLAYER.standBack, forehead: 0, tilt: -turn });
    }
    this.words.dark = this.station.show.blackout > 0.3;
    this.words.update(words, this.width, this.height);
  }

  private drawAttack(sim: Simulation, dt: number): void {
    const { attack } = sim;
    const attacker = attack && this.zombies.get(attack.zombieId);
    // The mouth is a hand's width below the forehead.
    if (attacker) mouth.copy(attacker.forehead).y -= 0.14;
    this.attacks.update(attack, sim.player.x, attacker ? mouth : null, dt, this.pixelsPerMetre * this.renderer.getPixelRatio());
  }

  private remove(id: number): void {
    this.zombies.get(id)!.dispose();
    this.zombies.delete(id);
  }

  private resize(): void {
    this.stale = true;
    this.width = innerWidth;
    this.height = innerHeight;
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(this.width, this.height, false);
    this.station.resize(this.width, this.height);
  }
}

/** So many of the puddles can be heard. All of them together would sound like rain. */
const AUDIBLE = 4;
/** Share of the loading bar that stands for files. The rest is for preparing the graphics card. */
const FILES = 0.6;
/** Longest wait for a Bloater to burst, in seconds. */
const BURSTS = 1.2;
/** Seconds that a torn off arm keeps bleeding. */
const STUMP = 2.6;
/** When the Brute's knee hits the floor. */
const KNEE = 0.34;
/** Seconds until the station's fuses blow: see LightShow. */
const SURGES = 1.5;
const NOTHING: readonly Ball[] = [];
/** How hard each kind's footsteps shake the ground. */
const HEAVY: Partial<Record<ZombieKind, number>> = { brute: 1, conductor: 0.8, armoured: 0.12, bloater: 0.15 };
/** How far the blood of each kind spreads, in metres, if it differs from the others. */
const POOL: Partial<Record<ZombieKind, number>> = { bloater: 0.75, brute: 0.7, hive: 0.95, conductor: 0.55, crawler: 0.34 };
const NORMAL_VIEW = Math.tan(THREE.MathUtils.degToRad(35));
const danger = new THREE.Vector3();
const mouth = new THREE.Vector3();
const muzzle = new THREE.Vector3();
const spot = new THREE.Vector3();
const out = new THREE.Vector3();
