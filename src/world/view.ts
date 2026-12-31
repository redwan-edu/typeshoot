import * as THREE from 'three';
import { QUALITY, QUALITY_LEVELS, QualityPilot, type Quality } from '../config/quality';
import { SoundPlayer } from '../audio/sounds';
import type { ThemeName } from '../audio/score';
import { Chorus } from '../audio/voices';
import { ATTACKS, BREACH, CAMERA, DEATH, EXPRESS, MASTERS, PLAYER, SLOW, STRIKES, ZOMBIES, floorAt, type MasterKind, type PowerKind, type ZombieKind } from '../config/tuning';
import type { Gore, Settings } from '../config/settings';
import { restsAt, type GameEvent, type Simulation, type Target, type Zombie } from '../core/simulation';
import { Arcs } from '../effects/arcs';
import { Blast } from '../effects/blast';
import { BlueWave } from '../effects/blueWave';
import { CanisterView } from '../effects/canisterView';
import { Impacts } from '../effects/impacts';
import { Lumps } from '../effects/lumps';
import { flightTime } from '../effects/shots';
import { Pools } from '../effects/pools';
import { Aim, type Direction } from '../player/aim';
import { CameraMotion } from '../player/cameraMotion';
import { Dying, type Moment } from '../player/dying';
import { HeatShimmer } from '../player/heatShimmer';
import { Knock } from '../player/knock';
import { Follow, Kick, smooth } from '../player/motion';
import { Visor } from '../player/visor';
import { Weapon } from '../player/weapon';
import { WEAPONS, WEAPON_KINDS, type WeaponKind } from '../config/weapons';
import { ForeheadWords, type ForeheadWord } from '../ui/foreheadWords';
import { Bodies, type BodyEvents, type Running } from '../zombies/bodies';
import { ERUPTS } from '../zombies/deaths';
import { ENDS, heave } from '../zombies/hive';
import { loadMoves, type Moves } from '../zombies/moves';
import type { Ball } from '../zombies/ragdoll';
import { ZombieModel } from '../zombies/zombieModel';
import { BURN, ZombieView, type Mark, type ZombieModels } from '../zombies/zombieView';
import { Assets } from './assets';
import { gentleLoader, nextFrame } from './gentleTextures';
import { AttackView, type Against } from './attackView';
import { BURSTS_AT, WALL_AT } from './shieldWall';
import type { Barricade } from './barricade';
import { ExpressView } from './expressView';
import { Film } from './film';
import { useFilmColours } from './grade';
import { PoisonView } from './poisonView';
import { SURGES } from './lightShow';
import { shared } from './shared';
import { drawables, keepBack, prepare, rehearse, sendPictures } from './preparing';
import { CardClock } from './stopwatch';
import { Station, resizeShadow } from './station';

/** Height of a zombie's forehead, in metres. */
const FOREHEAD = 0.055;
/** Kinds that arrive early in every run. The others are loaded in the background, well before their time comes. */
const FIRST: readonly ZombieKind[] = ['walker', 'runner', 'spitter'];
/** How many levels ahead they are loaded. */
const LEVELS_AHEAD = 2;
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
  /** What has to be done right before the next picture. */
  private readonly errands: (() => void)[] = [];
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
  /** Called when the quality was chosen automatically, so the next start begins with it. `tooMuch` is the level that was too slow, if one was. */
  onQuality: (quality: Quality, tooMuch: Quality | null) => void = () => {};
  private readonly pilot;
  private readonly clock: CardClock;
  /** False once a level was picked by hand, so it is never changed automatically. */
  private automatic = true;
  /** Share of the pixels along each side that are drawn. The pilot lowers it when that is enough to keep up. */
  private sharpness = 1;
  /** Seconds that the graphics card still has to work hard, and the least time it has needed for a picture since then. */
  private waking = { left: 0, best: Infinity };
  /** The level it is getting ready for. */
  private next: Quality | null = null;
  /** Nobody is playing, so a change of the picture disturbs nobody. */
  idle = true;
  private ready = false;
  /** Everything is there, also what only appears once you play. */
  complete = false;
  onComplete: () => void = () => {};
  private worldTime = 0;
  private readonly zombies = new Map<number, ZombieView>();
  /** Those that are dead already, but what kills them needs another moment to get there: a shot, or the Bloater that is about to burst. */
  private doomed: { readonly view: ZombieView; wait: number; readonly bloater: number | null; readonly fall: () => void }[] = [];
  /** The Bloater that was killed last. Its neighbours are hurt once it bursts. */
  private bloater: number | null = null;
  /** What happens later, in seconds of the world's own time. */
  private later: { wait: number; readonly bloater: number | null; readonly happens: () => void }[] = [];
  /** Where something was torn off, it keeps bleeding for a while: at the first joint, away from the second. */
  private stumps: Stump[] = [];
  /** The master that dies right now. Your eyes are drawn to it while time stands almost still. */
  private finale: { readonly view: ZombieView; readonly kind: ZombieKind } | null = null;
  private readonly drawnIn = new Follow(0.5);
  /** Seconds that blood keeps dripping from the ceiling after The Hive has burst, and how long ago that was. */
  private rain = { left: 0, next: 0 };
  private gore: Gore = 'full';
  /** Set while the ground shakes for a tall zombie, and the train comes for him. */
  private running: Running | null = null;
  /** The air and the water ahead of it, and the blue light around it. */
  private readonly blast = new Blast();
  private readonly blue = new BlueWave();
  /** Set as soon as The Conductor could come. */
  private express: ExpressView | null = null;
  /** How hard the ground shakes, 0 to 1, and seconds until something comes off the ceiling. */
  private readonly quake = { force: 0, next: 0 };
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
  /** Set as soon as The Hive could come. */
  private barricade: Barricade | null = null;
  private readonly poison: PoisonView;
  /** The word of the shield. */
  private readonly shieldLabel = document.createElement('div');
  /** Who throws now: a Spitter, or The Hive. */
  private against: Against = 'acid';
  private readonly impacts: Impacts;
  private readonly lumps: Lumps;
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

  /** `tooMuch` is a level that was too slow for this computer not long ago. */
  constructor(canvas: HTMLCanvasElement, private readonly startOn: Quality, tooMuch: Quality | null) {
    this.pilot = new QualityPilot(tooMuch);
    this.lean = startOn === 'low';
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.clock = new CardClock(this.renderer);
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
    this.poison = new PoisonView(this.scene);
    this.attacks.onDrip = this.poison.drip;
    this.shieldLabel.className = 'word shield';
    this.impacts = new Impacts(this.scene);
    this.lumps = new Lumps(this.scene);
    this.canister = new CanisterView(this.scene);
    this.scene.add(this.arcs.ribbons.mesh, this.blast.group, this.blue.group);
    shared.uPools.value = this.pools.places;
    this.station = new Station(this.renderer, this.scene, [this.weapon.body, this.weapon.hands.group, this.attacks.marks.group]);
    this.motion.steps.onStep = (force) => {
      const { x } = this.camera.position;
      this.sound.play((s) => s.step(floorAt(x), force, x));
    };
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Loads the station and those who stand around in it: all that the start page shows. ?quality=high in the address wins over the saved quality. */
  async load(settings: Settings, onProgress: (done: number) => void): Promise<void> {
    const assets = new Assets(this.renderer.capabilities.getMaxAnisotropy(), (done) => onProgress(done * FILES), this.lean);
    const [models] = await Promise.all([
      this.station.load(assets).then(() => Promise.all(FIRST.map((kind) => ZombieModel.load(kind, assets, this.station.probes)))),
      loadMoves(assets).then((moves) => (this.moves = moves)),
    ]);
    for (const model of models) this.models[model.name] = model;
    assets.dispose();
    this.weapon.hide();
    this.applySettings(settings);
    const wanted = new URLSearchParams(location.search).get('quality') as Quality | null;
    if (wanted && QUALITY_LEVELS.includes(wanted)) this.setQuality(wanted);
    this.ready = true;
    await this.warmUp((done) => onProgress(FILES + (1 - FILES) * done));
    this.station.dripped = (puddle, x, z) => puddle < AUDIBLE && this.sound.play((s) => s.ambience.drip(puddle, this.panOf(x), -z));
    this.station.onEvent = (event) => {
      if (event === 'sparks') this.sound.play((s) => s.ambience.sparks(0.5));
      else if (event === 'rumble') this.sound.play((s) => s.ambience.train());
    };
  }

  /**
   * Loads and prepares all the rest, while the start page is already there: the gun and your hands, shots, blood, the
   * glass in front of your eyes, and what the puddles mirror. Done one small piece at a time, so nothing gets stuck.
   */
  async finish(): Promise<void> {
    const { renderer, scene, camera, station } = this;
    const assets = new Assets(renderer.capabilities.getMaxAnisotropy(), () => {}, this.lean, this.loadPicture);
    const [visor] = await Promise.all([Visor.make(), this.weapon.load(assets)]);
    assets.dispose();
    this.weapon.hide();
    this.weapon.reloading = (step) => this.sound.play((s) => s.reload(this.weapon.kind, step));
    const shimmer = new HeatShimmer(shared.uNoise.value!);
    // The scenery is part of it only for the puddles.
    const rest = this.backstage.flatMap((root) => drawables(root));
    keepBack(rest);
    const plain = station.drawings(this.backstage, camera).filter(({ to }) => !to);
    await prepare(renderer, [...plain, shimmer.drawing, visor.drawing, this.blast.drawing]);
    await sendPictures(renderer, rest, [], nextFrame);
    for (let i = 0; i < rest.length; i += 2) await this.errand(() => rehearse(renderer, scene, camera, rest.slice(i, i + 2)));
    await this.errand(() => shimmer.render(renderer, new THREE.Vector3(), 0.24, 1, 0));
    if (this.quality !== 'low') await this.errand(() => this.blast.bend(renderer, camera, false, true));
    await this.errand(() => {
      visor.slash(1);
      visor.state.cracked = 1;
      visor.render(renderer, 0);
      visor.reset();
    });
    [this.shimmer, this.visor] = [shimmer, visor];
    this.complete = true;
    // One may have been picked by hand in the meantime.
    if (this.next) void this.changeTo(this.next, true);
    this.sound.loadMusic();
    this.onComplete();
    // You could play by now. These would only be missed later on.
    const samples = this.samples();
    const everyone = [scene, ...samples.map(({ puppet }) => puppet.group)];
    await prepare(renderer, [...station.drawings(everyone, camera).filter(({ to }) => to), ...this.film.drawings(!this.film.rich)]);
    for (const sample of samples) sample.dispose();
    station.startMirroring();
  }

  /** Does something right before the next picture is drawn, which covers whatever it leaves on the screen. */
  private errand(what: () => void): Promise<void> {
    return new Promise((resolve) => {
      this.errands.push(() => {
        what();
        resolve();
      });
    });
  }

  /** Everything in the scene that belongs neither to the station nor to its light. */
  private get backstage(): THREE.Object3D[] {
    const { parts } = this.station;
    const here = new Set([...this.zombies.values()].map(({ puppet }) => puppet.group as THREE.Object3D));
    return this.scene.children.filter((o) => !parts.includes(o) && !here.has(o) && !(o instanceof THREE.Light));
  }

  /** One of each kind of zombie that is loaded, in every outfit. */
  private samples(): ZombieView[] {
    return Object.values(this.models).flatMap((model) => model.outfits.map((outfit, i) => new ZombieView(-1 - i, model, this.moves!, outfit)));
  }

  /** Loads a kind of zombie that does not arrive in every run. Until then it walks unseen. */
  prepare(kind: ZombieKind): Promise<void> {
    let done = this.models[kind] ? Promise.resolve() : this.loading.get(kind);
    if (!done) {
      const assets = new Assets(this.renderer.capabilities.getMaxAnisotropy(), () => {}, this.lean, this.loadPicture);
      done = ZombieModel.load(kind, assets, this.station.probes).then(async (model) => {
        assets.dispose();
        await this.rehearse(model);
        if (kind === 'hive') this.barricade ??= this.station.loosenBarricade();
        if (kind === 'conductor') await this.bringExpress();
        this.models[kind] = model;
      });
      this.loading.set(kind, done);
    }
    return done;
  }

  /** Loads the train that comes for The Conductor, and draws each of its parts once where nobody sees it. */
  private async bringExpress(): Promise<void> {
    await Promise.all([this.prepare('walker'), this.prepare('runner')]);
    const { renderer, scene, camera } = this;
    const assets = new Assets(renderer.capabilities.getMaxAnisotropy(), () => {}, this.lean, this.loadPicture);
    const skins = { walker: this.models.walker!.skin, runner: this.models.runner!.skin };
    const express = await ExpressView.load(assets, skins, this.lean ? 1 : 3, (scene.fog as THREE.FogExp2).color);
    assets.dispose();
    const parts = drawables(express.group);
    keepBack(parts);
    scene.add(express.group);
    await this.station.compile(express.group, camera);
    await sendPictures(renderer, parts, [], nextFrame);
    for (const part of parts) await this.errand(() => rehearse(renderer, scene, camera, [part]));
    this.express = express;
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
   * Draws the start page once behind the loading screen. The graphics card prepares pictures and materials the first
   * time they are drawn, which would otherwise freeze it for a moment.
   */
  private async warmUp(onProgress: (done: number) => void): Promise<void> {
    const samples = this.samples();
    const groups = samples.map(({ puppet }) => puppet.group);
    keepBack(this.backstage.flatMap((root) => drawables(root)));
    for (const group of groups) this.scene.add(group.translateZ(-6));
    const parts = [...this.station.parts, ...groups];
    const changed: { object: THREE.Object3D; visible: boolean; frustumCulled: boolean }[] = [];
    for (const part of parts) part.traverse((object) => changed.push({ object, visible: object.visible, frustumCulled: object.frustumCulled }));
    for (const { object } of changed) {
      object.visible = true;
      // Draws it even when it is outside the camera's view.
      object.frustumCulled = false;
    }
    this.camera.position.set(0, PLAYER.walkwayHeight + PLAYER.eyeHeight, PLAYER.standBack);
    this.camera.updateMatrixWorld(true);
    await this.station.prepareFirst(parts, this.camera, this.film.drawings(this.film.rich), onProgress);
    this.renderer.render(this.scene, this.camera);
    this.film.render(this.renderer, { camera: this.camera, dt: 0, smear: 0, gun: null });
    // Reading one pixel back waits until the graphics card has really finished.
    const gl = this.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    for (const { object, visible, frustumCulled } of changed) Object.assign(object, { visible, frustumCulled });
    for (const sample of samples) sample.dispose();
  }

  applySettings(settings: Settings): void {
    this.stale = true;
    this.calm = settings.calmCamera;
    this.gentle = this.station.show.gentle = this.arcs.gentle = this.blue.gentle = settings.lessFlashing;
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
      this.lumps.clear();
      this.rain.left = shared.uSplash.value.w = 0;
      this.bodies.burn();
    }
    this.resize();
    if (settings.quality !== 'auto') this.setQuality(settings.quality);
    else if (!this.automatic || !this.ready) this.startAutomatic();
  }

  /** Starts with what suited this computer before, and changes with what it can do. */
  private startAutomatic(): void {
    this.automatic = true;
    if (!this.ready) this.applyQuality(this.startOn);
  }

  get currentQuality(): Quality {
    return this.quality;
  }

  /** Sets the quality by hand and stops automatic changes. */
  setQuality(quality: Quality): void {
    this.automatic = false;
    this.sharpen(1);
    if (this.ready) void this.changeTo(quality);
    else this.applyQuality(quality);
  }

  private applyQuality(quality: Quality): void {
    this.quality = quality;
    this.film.rich = QUALITY[quality].film;
    this.blast.much = QUALITY[quality].particles;
    this.blue.rich = quality !== 'low';
    this.station.setQuality(quality);
    resizeShadow(this.torch, QUALITY[quality].shadowSize);
    this.resize();
  }

  private sharpen(sharpness: number): void {
    if (sharpness === this.sharpness) return;
    this.sharpness = sharpness;
    this.station.sharpen(sharpness);
    this.resize();
  }

  /**
   * Changes to another level. Every material is a different one there, and making them all at once would freeze the
   * game for seconds. So they are made in the background first, while it goes on with the present one.
   */
  private async changeTo(quality: Quality, now = false): Promise<void> {
    const waiting = this.next !== null && !now;
    this.next = quality;
    if (waiting) return;
    // Another one may be picked while it still gets ready for this one.
    while (this.complete && this.next !== this.quality) {
      const wanted: Quality = this.next;
      const samples = Object.values(this.models).map((model) => new ZombieView(-1, model, this.moves!, model.outfits[0]!));
      await this.station.compileFor(wanted, [this.scene, ...samples.map(({ puppet }) => puppet.group)], this.camera);
      for (const sample of samples) sample.dispose();
      if (this.next === wanted) this.applyQuality(wanted);
      this.clock.forget();
    }
    if (this.complete) this.next = null;
  }

  /** Lets the pilot decide whether this picture came too slowly. */
  private steer(seconds: number): void {
    if (!this.automatic || this.next || !this.complete) return;
    const { quality, sharpness, waking } = this;
    if (waking.left > 0) {
      waking.left -= Math.min(seconds, 0.05);
      waking.best = Math.min(waking.best, this.clock.time ?? Infinity);
      // It starts out sleepy, so only the end counts.
      if (waking.left > 0 && this.idle) return;
      waking.left = 0;
      if (waking.best < Infinity) this.pilot.woken(quality, waking.best);
      return;
    }
    const choice = this.pilot.check({ quality, sharpness }, { seconds, card: this.clock.time, calm: this.idle });
    if (!choice) return;
    this.clock.forget();
    if (choice === 'wake') return void (this.waking = { left: WAKES, best: Infinity });
    this.sharpen(choice.sharpness);
    if (choice.quality === quality) return;
    const slower = QUALITY_LEVELS.indexOf(choice.quality) < QUALITY_LEVELS.indexOf(quality);
    this.onQuality(choice.quality, slower ? quality : null);
    void this.changeTo(choice.quality);
  }

  /** Clears everything left over from the previous run. */
  reset(): void {
    for (const id of [...this.zombies.keys()]) this.remove(id);
    for (const { view } of this.doomed) view.dispose();
    this.doomed = [];
    this.later = [];
    this.stumps = [];
    this.finale = null;
    this.drawnIn.value = 0;
    this.rain.left = 0;
    shared.uSplash.value.w = 0;
    this.bloater = null;
    this.slowed = 0;
    this.shake.reset();
    this.bodies.clear();
    this.pools.clear();
    this.barricade?.restore();
    this.station.smother(false);
    this.attacks.clear();
    this.poison.clear();
    this.lumps.clear();
    this.impacts.clear();
    this.arcs.clear();
    this.blue.clear();
    this.running = null;
    this.quake.force = 0;
    this.canister.clear();
    this.words.clear();
    this.words.add(this.canister.label, this.shieldLabel);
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
    } else if (event.type === 'level') {
      this.sound.play((s) => s.levelBegins());
    } else if (event.type === 'cleared') {
      this.sound.play((s) => s.levelCleared());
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
    } else if (event.type === 'notReady') {
      this.sound.play((s) => s.notReady());
    } else if (event.type === 'misfire') {
      this.weapon.misfire();
      this.sound.play((s) => s.misfire());
    } else if (event.type === 'warning') {
      this.against = event.kind === 'swing' ? 'lamp' : 'acid';
      const x = this.zombies.get(event.zombieId)?.forehead.x ?? 0;
      this.sound.play((s) => s.warning(event.kind, this.panOf(x), event.slower));
    } else if (event.type === 'pushback') {
      this.sound.play((s) => s.shockwave());
    } else if (event.type === 'charged') {
      this.sound.play((s) => s.charge(event.letter / Math.max(1, event.length - 1)));
    } else if (event.type === 'shielded') {
      this.attacks.raise(event.areas, this.against, this.camera.position.x);
      this.words.burnUp(this.shieldLabel);
      this.sound.play((s) => s.shieldUp());
    } else if (event.type === 'unshielded') {
      this.attacks.lower();
      this.sound.play((s) => s.shieldDown());
    } else if (event.type === 'landed' && event.stopped && event.kind === 'swing') {
      const x = this.lampStrikes(event.x);
      this.attacks.stop(x);
      this.shake.hit(0.5);
      this.sound.play((s) => s.clang(this.panOf(x)));
    } else if (event.type === 'landed' && event.stopped) {
      this.attacks.stop(event.x);
      this.shake.hit(0.16);
      this.sound.play((s) => s.shieldHit(this.panOf(event.x)));
    } else if (event.type === 'landed') {
      this.attacks.land(event.kind, event.x);
      this.sound.play((s) => s.land(event.kind, this.panOf(event.x)));
      if (event.kind !== 'spit') this.shake.hit(0.7);
    } else if (event.type === 'gathers') {
      this.against = 'poison';
      const heads = event.globs.map(({ head }) => this.zombies.get(event.zombieId)?.puppet.foreheads[head]?.x ?? 0);
      this.sound.play((s) => heads.forEach((x, i) => s.retch(i * 0.06, this.panOf(x), event.slower)));
    } else if (event.type === 'splashed' && event.stopped) {
      this.attacks.stop(event.glob.x);
      this.poison.bounce(event.glob.x);
      this.shake.hit(0.16);
      this.sound.play((s) => s.shieldHit(this.panOf(event.glob.x)));
    } else if (event.type === 'splashed') {
      this.poison.splash(event.glob.x);
      this.sound.play((s) => s.splat(this.panOf(event.glob.x)));
    } else if (event.type === 'rears') {
      this.shake.hit(0.4);
      this.sound.play((s) => s.rears(this.panOf(this.zombies.get(event.zombieId)?.forehead.x ?? 0)));
    } else if (event.type === 'breached') {
      this.station.smother(true);
      this.barricade?.smash(event.x, this.camera.position.x);
      this.shake.hit(1);
      for (const kind of ['swing', 'lunge'] as const) this.attacks.land(kind, event.x);
      this.impacts.thump(spot.set(event.x, 0.4, 0), 1.3);
      this.sound.play((s) => s.breach(this.panOf(event.x)));
    } else if (event.type === 'smites') {
      this.sound.play((s) => s.lifts(this.panOf(this.zombies.get(event.zombieId)?.forehead.x ?? 0)));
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
        if (event.cause === 'poison') visor.state.vomit = 0.5;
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
      // The lamp has yet to come down on you.
      if (this.visor && event.cause !== 'blow') this.visor.state.cracked = 1.7;
      // A master kills you alone.
      if (event.cause !== 'breach' && event.cause !== 'blow') this.sound.play((s) => s.mob());
    }
  }

  /** Where the lamp strikes your shield: right in front of you, as far as the wall goes. `x` is the middle of it. */
  private lampStrikes(x: number): number {
    const room = ATTACKS.swing.width / 2 - 0.5;
    return THREE.MathUtils.clamp(this.camera.position.x, x - room, x + room);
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
    if (worldDt > 0) this.steer(since);
    this.errands.shift()?.();
    this.worldTime += worldDt;
    this.station.update(worldDt);
    const steady = this.calm ? CAMERA.calm : 1;
    const quake = this.quake.force * steady;
    const tremble = this.station.show.rumble * 0.012 * steady;
    // Time only slows down for the others. Your own hands and eyes are as fast as ever.
    const own = this.dying ? dt : dt > 0 ? worldDt : 0;
    this.slowed += ((dt > 0 && !sim.dead ? 1 - sim.pace : 0) - this.slowed) * (1 - Math.exp(-worldDt * 14));
    const shake = this.shake.update(own) * steady;
    const stomp = this.stomp.update(own) * steady;
    this.knock.update(own);
    const eye = PLAYER.walkwayHeight + PLAYER.eyeHeight;
    // Nothing to shoot at while you type the word of the shield.
    const target = sim.target && !sim.target.shield ? this.placeOf(sim.target) : null;
    this.loadAhead(sim);
    const towards: Direction | null = target && {
      yaw: Math.atan2(sim.player.x - target.x, PLAYER.standBack - target.z),
      pitch: Math.atan2(target.y - eye, Math.hypot(sim.player.x - target.x, PLAYER.standBack - target.z)),
    };
    const { aim } = this;
    if (sim.dead) aim.scoped = false;
    aim.lowered = this.weapon.lowered;
    const halfHeight = Math.tan(THREE.MathUtils.degToRad(this.fov / 2));
    aim.update({ halfWidth: halfHeight * this.camera.aspect, halfHeight, target: towards, calm: this.calm }, own);
    // In slow motion the view closes in a little.
    // While you type at somebody else you have to see him too.
    const drawnIn = this.drawnIn.update(this.finale && sim.pace < 1 && !sim.dead && !this.calm ? (target ? 0.4 : 1) : 0, own) * (1 - aim.scope);
    const closer = 1 - (1 - this.closeUp(halfHeight)) * drawnIn;
    this.zoomTo(halfHeight * aim.zoom(halfHeight) * (1 - 0.09 * this.slowed * steady) * closer);
    // Through the scope the view is already on the zombie.
    this.motion.update({ target: aim.scoped ? null : towards, strikes: sim.strikes, velocity: sim.dead ? 0 : sim.player.velocity, calm: this.calm }, worldDt);
    if (this.dying) {
      const { cause } = this.dying;
      this.dying.face = cause === 'breach' ? this.drown(sim) : cause === 'blow' ? (this.zombies.get(sim.death!.zombieId)?.forehead ?? null) : this.closestFace();
      for (const moment of this.dying.update(worldDt)) this.dyingMoment(moment, sim);
      const { x, y, z, pitch, yaw, roll } = this.dying.eyes;
      this.camera.position.set(x, y - stomp * 0.01, z);
      this.camera.rotation.set(pitch, yaw, roll, 'YXZ');
    } else {
      this.camera.position.set(
        sim.player.x + Math.sin(this.worldTime * 47) * (shake * 0.045 + tremble) + quake * shudder(this.worldTime, 0) * 0.06,
        eye + this.motion.lift - stomp * 0.028 + Math.sin(this.worldTime * 53) * tremble + quake * shudder(this.worldTime, 1) * 0.066 - Math.abs(this.knock.push) * 0.18 * steady,
        PLAYER.standBack - this.knock.push * steady,
      );
      this.camera.rotation.set(
        this.motion.pitch + aim.view.pitch - shake * 0.05 - stomp * 0.006 + quake * shudder(this.worldTime, 2) * 0.019 + this.knock.pitch * steady,
        this.motion.yaw + aim.view.yaw + quake * shudder(this.worldTime, 3) * 0.015 + this.knock.yaw * steady,
        this.motion.roll + shake * 0.03 + quake * shudder(this.worldTime, 4) * 0.03 + this.knock.roll * steady,
        'YXZ',
      );
      if (this.finale && drawnIn > 0.001) this.lookAtEnd(this.finale, drawnIn);
    }
    this.camera.updateMatrixWorld(true);
    this.drawCrosshair(sim.dead);
    this.sound.play((s) => s.update({ strikes: sim.strikes, breath: this.motion.breath, muffled: this.dying ? 0.35 + 0.4 * this.dying.dark : Math.max((this.visor?.state.hurt ?? 0) * 0.55, this.slowed * 0.3), dead: sim.dead }, worldDt));

    // Frozen zombies live through less time than you do.
    const theirs = dt * sim.powers.pace;
    this.cold += ((sim.powers.frozen > 0.4 ? 1 : 0) - this.cold) * (1 - Math.exp(-own * (sim.powers.frozen > 0.4 ? 7 : 2.5)));
    this.canister.update(sim.canister, dt, this.pixelsPerMetre * this.renderer.getPixelRatio());
    this.runExpress(sim, dt, own);
    this.syncZombies(sim, theirs, own);
    this.shakeBarricade(sim, dt);
    if (this.complete) this.weapon.update(
      {
        target,
        aim: this.aimedAt,
        scope: aim.scope,
        // The rules know which gun you hold a moment before you see it.
        reload: sim.guns.kind === this.weapon.kind ? sim.guns.reloading : null,
        loaded: sim.guns.left / sim.guns.holds,
        aside: drawnIn,
        closer,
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
    // Drawing the same thing again and again keeps the graphics card awake. Nobody sees it.
    for (let i = this.waking.left > 0 ? 2 : 0; i > 0; i--) this.renderer.render(this.scene, this.camera);
    this.clock.start();
    this.station.renderReflection(this.camera);
    this.renderer.render(this.scene, this.camera);
    if (this.quality !== 'low') this.blast.bend(this.renderer, this.camera, this.calm);
    if (this.quality !== 'low' && this.weapon.body.visible) {
      this.shimmer?.render(this.renderer, this.weapon.ventsAt(this.vents).project(this.camera), 0.24, this.weapon.heat, worldDt);
    }
    this.updateFilm(sim, worldDt, since);
    this.updateVisor(sim, worldDt);
    this.clock.stop();
  }

  /** Music, voices and the station. Call every frame, also while nothing moves. `theme` is what plays outside a run. */
  listen(sim: Simulation, dt: number, state: 'menu' | 'paused' | 'playing' | 'dying'): void {
    const hurt = this.visor?.state.hurt ?? 0;
    // The Hive drowns out The Conductor when both are there.
    const master = sim.zombies.find((z) => z.kind === 'hive') ?? sim.zombies.find((z) => ZOMBIES[z.kind].master);
    const theme: ThemeName | null = state === 'dying' ? null : state === 'menu' ? 'menu' : master ? (master.kind as MasterKind) : this.weapon.kind;
    this.sound.playMusic({ theme, heat: state === 'paused' ? 0 : this.heatOf(sim), muffled: state === 'dying' ? 0.8 : state === 'paused' ? 0.5 : Math.min(0.55, hurt * 0.55 + this.slowed * 0.5) }, dt);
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
    // Someone who faints sees everything blurred.
    film.soft = this.blurred ? Math.min(1, film.soft + since * 3.2) : Math.max(this.dying?.dazed ?? 0, film.soft - since * 4.5);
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
    } else if (moment === 'blow') {
      if (this.visor) Object.assign(this.visor.state, { cracked: 1.7, hurt: 1 });
      this.sound.play((s) => s.blow());
      this.splash();
    } else if (moment === 'floor') {
      this.sound.play((s) => (s.thud(1, 0), s.step('metal', 1, 0)));
      if (this.visor) this.visor.state.hurt = 1;
    } else if (moment === 'heartbeat') {
      this.sound.play((s) => s.heartbeat(1));
    } else if (moment === 'gasp') {
      this.sound.play((s) => s.gasp(1 - smooth(1, DEATH.black, this.dying!.time)));
    } else if (moment === 'vomit') {
      this.shake.hit(0.25);
      if (this.visor) this.visor.state.hurt = 0.6;
      this.sound.play((s) => s.vomit(BREACH.heaves));
    } else if (moment === 'choke') {
      this.sound.play((s) => s.choke());
    } else if (moment === 'drowned') {
      this.sound.play((s) => s.drowned());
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
    state.blood = towards(state.blood, dying && dying.struck >= 0 ? 0.72 + 0.28 * smooth(0.5, 3.8, dying.struck) : sim.strikes === 0 ? 0 : 0.24 + (0.42 * sim.strikes) / STRIKES.max, 7);
    // It runs off in time for you to see them come.
    state.acid = dying?.cause === 'spit' ? towards(state.acid, dying.time < 0.5 ? 0.62 : 0.16, 1.6) : Math.max(0, state.acid - dt * 0.42);
    if (dying?.cause === 'breach') {
      // Every gush covers more of the glass, and hardly anything runs off.
      const covered = smooth(BREACH.vomits + 0.1, BREACH.drowns, dying.time);
      state.vomit = towards(state.vomit, covered > 0 ? 0.12 + 0.88 * covered : 0, heave(dying.time) > 0.3 ? 7 : 0.4);
    } else state.vomit = Math.max(0, state.vomit - dt * 0.17);
    state.wet = Math.max(0, state.wet - dt * 0.35);
    state.spray = Math.max(0, state.spray - dt * 0.13);
    state.cold = this.cold < 0.01 ? 0 : this.cold;
    state.dark = dying?.dark ?? 0;
    state.scope = this.throughLens;
    if (state.scope > 0) this.weapon.lensAt(visor.lens);
    // The torch flickers before it dies.
    const life = this.torchLife * (dying && dying.time > 4.1 && this.torchLife > 0 ? 0.55 + 0.45 * Math.sign(Math.sin(this.worldTime * 17) + 0.5) : 1);
    // While the gun tumbles past your hands, its torch would blind you.
    const falls = dying && dying.struck < DEATH.floor + 0.2 && this.lost.length > 0 ? 0.1 + 0.9 * smooth(DROPS, DROPS + 0.25, dying.struck) : 1;
    this.torch.intensity = TORCH * life * falls * (1 - this.station.show.blackout);
    visor.render(this.renderer, dt);
  }

  /** The Hive takes hold of the barricade and shakes it. */
  private shakeBarricade(sim: Simulation, dt: number): void {
    const { barricade } = this;
    if (!barricade) return;
    const z = sim.zombies.find(({ doing }) => doing.name === 'breaching');
    const force = z?.doing.name === 'breaching' ? smooth(0.35, 0.9, z.doing.time) : 0;
    barricade.rattle(z?.x ?? 0, Math.max(force, 0.45 * this.quake.force), this.worldTime);
    if (force > 0 && dt > 0) this.shake.hit(0.012 * force);
    barricade.update(dt);
  }

  /** The Hive lies on top of you and vomits. Returns the face that is closest to yours. */
  private drown(sim: Simulation): THREE.Vector3 | null {
    const z = sim.zombies.find(({ doing }) => doing.name === 'drowning');
    const view = z && this.zombies.get(z.id);
    if (!view || !this.dying) return null;
    const { puppet } = view;
    const eye = this.camera.position;
    const force = heave(this.dying.time);
    let best: THREE.Vector3 | null = null;
    for (const { head } of z.words) {
      const forehead = puppet.foreheads[head]!;
      if (!best || forehead.distanceTo(eye) < best.distanceTo(eye)) best = forehead;
      if (force <= 0) continue;
      puppet.mouth(head, mouth, out);
      const far = mouth.distanceTo(eye);
      // Those that look the other way have nothing to aim at.
      spot.subVectors(eye, mouth).divideScalar(far);
      if (far > 2.6 || spot.dot(out) < 0.1) continue;
      this.poison.pour(mouth, out.lerp(spot, 0.75).normalize(), force);
    }
    return best;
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

  /** How far the view closes in on a dying master, so that all of it can be seen well: a share of the usual height of the view. */
  private closeUp(halfHeight: number): number {
    if (!this.finale) return 1;
    const { view, kind } = this.finale;
    const far = view.puppet.group.position.distanceTo(this.camera.position);
    const [high, least] = kind === 'hive' ? [2.2, 0.46] : [2.7, 0.58];
    return Math.min(0.9, Math.max(least, high / (far * halfHeight)));
  }

  /** Turns your eyes to a dying master, by this share, and lifts them a little to see over the barricade. */
  private lookAtEnd({ view, kind }: { readonly view: ZombieView; readonly kind: ZombieKind }, share: number): void {
    const { position, rotation } = this.camera;
    position.y += 0.2 * share;
    const { x, y, z } = view.puppet.group.position;
    const by = 0.85 * share;
    const high = y + (kind === 'hive' ? 0.75 : 1.5);
    rotation.y += (Math.atan2(position.x - x, position.z - z) - rotation.y) * by;
    rotation.x += (Math.atan2(high - position.y, Math.hypot(position.x - x, position.z - z)) - rotation.x) * by;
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
    const next = (Object.keys(ZOMBIES) as ZombieKind[]).find((kind) => !this.models[kind] && ZOMBIES[kind].level <= sim.level + LEVELS_AHEAD);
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
      if (kind === 'hive') this.breakOff(view, head);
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

  /** A body of The Hive is shot off the others: only its head, or all of it down to the waist. */
  private breakOff(view: ZombieView, head: number): void {
    const { puppet } = view;
    const end = head === 0 ? '' : `_${head + 1}`;
    if (this.gore === 'reduced') {
      puppet.loseHead(head);
      return;
    }
    const whole = Math.random() < WHOLE;
    puppet.joint(`${whole ? 'chest' : 'neck'}${end}`, spot);
    const { position } = puppet.group;
    // Away from the others, and away from you, who shot it.
    out.subVectors(spot, position).setY(0).normalize().multiplyScalar(whole ? 1.5 : 1.8);
    out.x += Math.sign(spot.x - position.x || Math.random() - 0.5) * (0.5 + Math.random() * 0.8);
    out.setZ(Math.min(out.z, 0.6) - 0.5).setY(whole ? 2.3 + Math.random() * 0.7 : 3 + Math.random());
    const from = spot.clone();
    const way = out.clone();
    puppet.loseHead(head, whole);
    view.lose(whole ? [`body_${head + 1}`, `head_${head + 1}`] : `head_${head + 1}`, way, this.bodyEvents.pieceLands);
    this.impacts.rip(from, way);
    if (whole) this.impacts.rip(from, spot.copy(way).multiplyScalar(0.4).setY(2.2).clone());
    this.lumps.throw(from, way.multiplyScalar(0.7), whole ? 9 : 4, 1.7);
    this.shake.hit(0.12 * this.nearness(from));
    this.sound.play((s) => s.tear(this.panOf(from.x)));
    this.stumps.push(stumpOf(view, end, whole));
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
      this.stumps.push({ view, at: 'arm_l', from: 'spine_5', left: STUMP, next: 0, hard: 1 });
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

  /** The end of a tall zombie: the ground shakes, and the train on the free track comes with its wave of blue light. `dt` is the world's time, `own` yours. */
  private runExpress(sim: Simulation, dt: number, own: number): void {
    const { express } = sim;
    const { quake, station } = this;
    const here = this.camera.position.z;
    const before = this.running;
    const nose = express.nose === null ? null : -express.nose;
    this.running = express.due ? { nose, arrives: (id, z) => express.arrives(id, -z) } : null;
    const ends = (express.strikesIn ?? 0) + 1.1;
    if (this.running && !before) {
      const all = express.takes(ends);
      this.sound.play((s) => {
        s.quake(all);
        s.slow(all);
      });
    }
    const beside = (-EXPRESS.from - here) / EXPRESS.speed;
    if (nose !== null && (before?.nose ?? null) === null && this.express) {
      const comes = express.takes(beside);
      const lasts = express.takes(beside + (EXPRESS.carriages * EXPRESS.long) / EXPRESS.speed) - comes;
      this.sound.play((s) => {
        s.blast(comes);
        s.current(comes, lasts);
        s.express(comes, lasts);
      });
    }
    const front = this.express ? nose : null;
    this.blast.update(front === null ? null : front - ROLLS_AHEAD);
    this.blue.update(dt, front, here, this.bodies.tallOne(true));
    this.express?.update(dt, front, here, this.gentle);
    station.passes(front === null ? null : { nose: front, tail: front + EXPRESS.carriages * EXPRESS.long }, this.gentle ? 0.4 : 1, this.gentle ? 0.8 : 2.6, this.bodies.tallOne(false));
    quake.force += (express.quake - quake.force) * (1 - Math.exp(-own * 9));
    station.show.quake = quake.force;
    shared.uQuake.value = this.gentle ? 0.3 * quake.force : quake.force;
    if (quake.force > 0.1 && dt > 0) this.crumble(own);
    if (front === null || !((before?.nose ?? Infinity) > here && front <= here)) return;
    // It gets to you: a blow of wet air from the left. The lamps can't take it, and only its own light is left until it strikes.
    this.shake.hit(1);
    if (this.visor) this.visor.state.wet = Math.max(this.visor.state.wet, 0.3);
    if (!this.gentle) station.show.goDark(Math.max(0, express.takes(express.strikesIn ?? 0) - 0.1));
  }

  /** Plaster and dust come down wherever the ground shakes. */
  private crumble(own: number): void {
    const { quake } = this;
    quake.next -= own;
    for (; quake.next < 0; quake.next += 0.035 / quake.force) this.impacts.loosen(spot.set((Math.random() - 0.5) * 9, 3.9, 0.4 - 15 * Math.random()), quake.force * (0.4 + 0.9 * Math.random() ** 3));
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
    const { attack } = sim;
    const aim = danger.set(attack?.x ?? 0, 1.7, 0.7);
    // The lamp gets no further than your shield.
    if (attack?.kind === 'swing' && sim.shield?.up) aim.set(this.lampStrikes(attack.x), BURSTS_AT, WALL_AT - 0.22);
    for (const z of sim.zombies) {
      const view = this.zombies.get(z.id) ?? this.welcome(z);
      view?.update(z, sim, aim, dt, this.station, this.camera.position, this.cold, (at) => this.impacts.smoulder(at), this.pile);
      if (view && view.loose.length > 0) view.moveLoose(dt, this.bodies.ballsNear(view.loose[0]!.middle), eye);
    }
    this.bleedStumps(dt);
    this.bodies.update(dt, this.running, new Set(sim.bodies.map((b) => b.id)), this.station, this.camera.position, this.bodyEvents);
    this.pools.update(dt);
    this.lumps.update(dt);
    this.spread(dt);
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
    if (model.name === 'hive') this.sound.play((s) => s.slow(SLOW.hive.lasts));
    if (ZOMBIES[model.name].master) this.finale = { view, kind: model.name };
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
      const strong = (0.35 + 0.65 * Math.max(0, Math.sin(stump.left * 15))) * (stump.left / STUMP) * stump.hard;
      const { puppet } = stump.view;
      puppet.joint(stump.at, spot);
      const neck = stump.at.startsWith('neck');
      out.subVectors(spot, puppet.joint(stump.from, mouth)).setY(0).normalize().multiplyScalar((neck ? 0.7 : 1.4) * strong).setY((neck ? 2.1 : 0.5) * strong);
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
    grinds: (at) => {
      this.impacts.grind(at, out.set(1.7, 0.9, -14));
      if (Math.random() < 0.3) this.impacts.bleed(at, out.set(0.8, 0.7, -17), 5, 1.4);
    },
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
    beat: (beat, view, at, force) => {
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
        this.station.show.surge();
        this.sound.play((s) => s.surge(SURGES, pan));
      } else if (beat === 'jolted') {
        const near = 0.4 + 0.6 * this.nearness(at);
        this.shake.hit((0.3 + 0.35 * force) * near);
        this.stomp.hit(1.3 * force * near);
        this.impacts.thump(at, 0.35 + 0.5 * force);
        this.impacts.volt(spot.copy(view.puppet.ragdoll?.part('chest') ?? at), out.set(0, 1.2, 0), Math.round(16 * force), 3.4);
        for (const other of this.zombies.values()) if (Math.random() < 0.6) other.puppet.hit('leg', Math.random() * 2 - 1, 0.55 * force);
        this.sound.play((s) => s.jolt(force, pan));
      } else if (beat === 'taken') {
        this.shake.hit(1);
        this.stomp.hit(1.8);
        for (const [speed, much] of [[3, 70], [8, 110]] as const) this.impacts.bleed(at, out.set(speed * 0.35, speed * 0.4, -speed * 1.6), much, 2.8);
        this.impacts.volt(at, out.set(2.2, 1.6, -7), 170, 7);
        this.sound.play((s) => s.taken(pan));
      } else if (beat === 'swells') {
        // Every wound it already has opens again, much worse than before.
        this.stumps = this.stumps.filter((s) => s.view !== view);
        ENDS.forEach((end, i) => this.stumps.push({ ...stumpOf(view, end, !view.has(`body_${i + 1}`)), next: i * 0.004, hard: 2.3 }));
        this.sound.play((s) => s.swells(ERUPTS / SLOW.hive.slowest, pan));
      } else if (beat === 'erupts') {
        this.erupt(view, at, pan);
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

  /** The Hive bursts. */
  private erupt(view: ZombieView, at: THREE.Vector3, pan: number): void {
    const near = this.nearness(at);
    this.stumps = this.stumps.filter((s) => s.view !== view);
    this.impacts.erupt(at, this.camera.position);
    this.lumps.throw(at, spot.set(0, 3.4, 0), 56, 4.4);
    shared.uSplash.value.set(at.x, at.y, at.z, 0.3);
    this.rain = { left: RAINS, next: 0 };
    this.pools.add(at.x, at.z, 1.75);
    for (let i = 0; i < 4; i++) {
      const angle = ((i + Math.random()) / 4) * Math.PI * 2;
      const far = 1.3 + Math.random() * 1.3;
      this.pools.add(at.x + Math.cos(angle) * far, at.z + Math.sin(angle) * far, 0.35 + Math.random() * 0.35, 0.1);
    }
    this.shake.hit(0.35 + 0.6 * near);
    this.stomp.hit(1.8 * near);
    if (this.visor) this.visor.state.spray = Math.max(this.visor.state.spray, 0.86 * smooth(15, 3, at.distanceTo(this.camera.position)));
    this.sound.play((s) => s.erupts(pan));
  }

  /** The blood that The Hive leaves behind reaches the walls, and drips from the ceiling. */
  private spread(dt: number): void {
    const { value: splash } = shared.uSplash;
    if (splash.w > 0) splash.w = Math.min(9, splash.w + dt * 8);
    const { rain } = this;
    if (rain.left <= 0) return;
    rain.left -= dt;
    for (rain.next -= dt; rain.next < 0; rain.next += 0.012 + 0.03 * (1 - rain.left / RAINS)) {
      const angle = Math.random() * Math.PI * 2;
      const far = 2.6 * Math.sqrt(Math.random());
      this.impacts.bleed(spot.set(splash.x + Math.cos(angle) * far, CEILING, splash.z + Math.sin(angle) * far), out.set(0, -0.4, 0), 1, 0.12);
    }
  }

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
        place(this.headOf(z, head), { label, word: word?.text ?? '', typed: word?.typed ?? 0, note, locked, hidden: !word || (!locked && !(seen && sim.canRead(z, word))), distance, forehead, tilt: view.puppet.tilts[head]! - turn });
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
    this.shieldLabel.hidden = !sim.shield || sim.shield.up;
    if (sim.shield && !sim.shield.up) {
      const { word } = sim.shield;
      const point = this.attacks.wordAt.clone().project(this.camera);
      // The visor shows it, so you can also read it through the scope.
      const [x, y] = scoped ? [0.5, 0.16] : [(point.x + 1) / 2, (1 - point.y) / 2];
      words.push({ label: this.shieldLabel, word: word.text, typed: word.typed, note: 'SHIELD', locked: word === sim.locked, hidden: sim.dead, distance: 0.4, x: x * this.width, y: y * this.height, forehead: 0, tilt: 0 });
    }
    this.words.dark = this.station.show.blackout > 0.3;
    this.words.held = sim.holding;
    this.words.update(words, this.width, this.height);
  }

  private drawAttack(sim: Simulation, dt: number): void {
    const { attack } = sim;
    const attacker = attack && this.zombies.get(attack.zombieId);
    // The mouth is a hand's width below the forehead.
    if (attacker) mouth.copy(attacker.forehead).y -= 0.14;
    this.attacks.update(sim, sim.player.x, attacker ? mouth : null, dt, this.pixelsPerMetre * this.renderer.getPixelRatio());
    this.poison.update(sim.globs, (glob, at) => this.zombies.get(glob.zombieId)?.puppet.lump(glob.head, at) != null, sim.shield?.up === true, dt, this.pixelsPerMetre * this.renderer.getPixelRatio(), 1 - 0.92 * this.station.show.blackout);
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
/** Seconds that the graphics card is kept busy, to find out how fast it really is. */
const WAKES = 0.7;
/** Longest wait for a Bloater to burst, in seconds. */
const BURSTS = 1.2;
/** Seconds that a torn off arm keeps bleeding. */
const STUMP = 2.6;
/** Where something has come off: the joint it bleeds from, the joint it points away from, and how hard it bleeds. */
interface Stump {
  readonly view: ZombieView;
  readonly at: string;
  readonly from: string;
  left: number;
  next: number;
  readonly hard: number;
}
/** What is left of one of The Hive's bodies. `whole` when all of it is gone, and not just its head. */
const stumpOf = (view: ZombieView, end: string, whole: boolean): Stump => ({ view, at: `${whole ? 'chest' : 'neck'}${end}`, from: whole ? 'hips' : `chest${end}`, left: STUMP, next: 0, hard: 1 });
/** Seconds that blood drips from the ceiling, and how high that is. */
const RAINS = 2.6;
const CEILING = 4.3;
/** How often a body of The Hive comes off down to the waist, and not just its head. */
const WHOLE = 0.5;
/** When the Brute's knee hits the floor. */
const KNEE = 0.34;
const NOTHING: readonly Ball[] = [];
/** So far ahead of the train the air and the water give way, in metres. */
const ROLLS_AHEAD = 4;
/** How the ground throws you about, from -1 to 1: long lurches with a hard shudder on top. `n` is a different one each. */
const shudder = (time: number, n: number): number => 0.42 * Math.sin(time * (9.1 + n * 1.7) + n) + 0.34 * Math.sin(time * (41 + n * 5.3) + n * 2) + 0.24 * Math.sin(time * (67 + n * 3.1) + n * 4);
/** How hard each kind's footsteps shake the ground. */
const HEAVY: Partial<Record<ZombieKind, number>> = { brute: 1, conductor: 0.8, armoured: 0.12, bloater: 0.15, hive: 0.1 };
/** How far the blood of each kind spreads, in metres, if it differs from the others. */
const POOL: Partial<Record<ZombieKind, number>> = { bloater: 0.75, brute: 0.7, hive: 1.1, conductor: 0.55, crawler: 0.34 };
const NORMAL_VIEW = Math.tan(THREE.MathUtils.degToRad(35));
const danger = new THREE.Vector3();
const mouth = new THREE.Vector3();
const muzzle = new THREE.Vector3();
const spot = new THREE.Vector3();
const out = new THREE.Vector3();
