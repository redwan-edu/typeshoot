import * as THREE from 'three';
import { QUALITY, pixelRatioFor, type Quality } from '../config/quality';
import { EXPRESS, TRACK } from '../config/tuning';
import { ASSETS, type Assets, type Textures } from './assets';
import { Atmosphere, type Lamp } from './atmosphere';
import { Barricade } from './barricade';
import { FloorReflection } from './floorReflection';
import { LightProbes } from './lightProbes';
import { LightShow, type StationEvent } from './lightShow';
import { drawables, drawn, prepare, sendPictures, type Drawing } from './preparing';
import { loadReflections } from './reflections';
import { shared } from './shared';
import { pretendSimple, useSimple } from './simple';
import { LIGHT_COLOURS, letSwing, SURFACES, useBakedLight, type MaterialSpec } from './materials';

interface StationInfo {
  lamps: { position: [number, number, number]; state: 'steady' | 'flicker' }[];
  train: [number, number, number][];
  red: [number, number, number];
  steam: [number, number, number];
  sparks: [number, number, number];
}

/** The subway station: scenery, lights, water and air. */
export class Station {
  readonly show = new LightShow();
  private readonly spots: THREE.SpotLight[] = [];
  private readonly points: { light: THREE.PointLight; group: Lamp['group']; full: number }[] = [];
  /** Where the light of the wreck belongs. */
  private readonly wreck = new THREE.Vector3();
  private readonly tubes: { material: THREE.MeshBasicMaterial; group: Lamp['group']; color: THREE.Color }[] = [];
  private readonly wet: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  /** The station's light at points in the air. Set once loaded. */
  probes!: LightProbes;
  private scenery: THREE.Object3D | null = null;
  private atmosphere: Atmosphere | null = null;
  private reflection: FloorReflection | null = null;
  /** False until the graphics card is ready to draw what the puddles mirror. */
  private mirrors = false;
  /** Stands in for a real one while materials are prepared. */
  private readonly anyTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  /** Share of the pixels along each side that are drawn. */
  private sharpness = 1;
  private quality: Quality = 'medium';
  private width = 1;
  private smothered = false;
  private height = 1;

  /** `hiddenInWater` lists things puddles must not mirror, such as the player's gun. */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly hiddenInWater: readonly THREE.Object3D[],
  ) {
    scene.background = new THREE.Color(0x020303);
    scene.fog = new THREE.FogExp2(new THREE.Color().setRGB(0.012, 0.019, 0.021), 0.037);
  }

  async load({ textures, json, model, binary }: Assets): Promise<void> {
    const [probes, gltf, info, scales, hall, things, noise, plaster, reflections] = await Promise.all([
      LightProbes.load({ json }),
      model('station/station.glb'),
      json<StationInfo>('station/station.json'),
      json<Record<string, [number, number, number, number]>>('station/lightmaps.json'),
      lightOf('hall'),
      lightOf('things'),
      textures.get('noise.png', false),
      textures.get('cracked_concrete_wall_diff.webp', true),
      loadReflections(binary('station/reflections.webp')),
    ]);
    this.probes = probes;
    this.scene.environment = reflections;
    shared.uNoise.value = noise;
    shared.uPlaster.value = plaster;

    const lights = {
      hall: { map: hall, scale: new THREE.Vector4(...scales.hall!) },
      things: { map: things, scale: new THREE.Vector4(...scales.things!) },
    };
    const made = new Map<string, THREE.Material>();
    const meshes: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => o instanceof THREE.Mesh && meshes.push(o));
    await Promise.all(
      meshes.map(async (mesh) => {
        const [part, surface] = splitName((mesh.material as THREE.Material).name, mesh);
        const atlas = part === 'things' ? 'things' : 'hall';
        const key = `${atlas}:${surface}`;
        if (!made.has(key)) made.set(key, this.special(surface) ?? new THREE.MeshStandardMaterial());
        const material = made.get(key)!;
        mesh.material = material;
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        const spec = SURFACES[surface];
        if (!spec || !(material instanceof THREE.MeshStandardMaterial)) return;
        if (spec.surface === 'floor' || spec.surface === 'water') this.wet.push(mesh as (typeof this.wet)[number]);
        if (material.lightMap) return;
        material.lightMap = lights[atlas].map;
        await dress(material, spec, textures);
        useBakedLight(material, spec.surface ?? 'plain', spec.grime ?? 0.5, lights[atlas].scale, atlas === 'things' ? 'stands' : HANGING.has(surface) ? 'hangs' : 'fixed');
      }),
    );
    this.scene.add(gltf.scene);
    this.addLights(info);
    this.scenery = gltf.scene;
    this.setQuality(this.quality);
  }

  /** What the station itself consists of. Everything else in the scene comes and goes. */
  get parts(): THREE.Object3D[] {
    return [this.scenery!, this.atmosphere!.group];
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    const q = QUALITY[quality];
    this.spots.forEach((light, i) => {
      light.castShadow = i < q.lampShadows;
      resizeShadow(light, q.shadowSize);
    });
    this.atmosphere?.setQuality(q.particles, q.lightBeams);
    useSimple(q.simple);

    if (q.reflection > 0 && this.wet.length > 0) this.reflection ??= new FloorReflection([...this.wet, ...this.hiddenInWater]);
    else {
      this.reflection?.dispose();
      this.reflection = null;
    }
    for (const { material } of this.wet) {
      if (q.reflection > 0) material.defines!.MIRROR = '';
      else delete material.defines!.MIRROR;
      material.needsUpdate = true;
    }
    this.resize(this.width, this.height);
  }

  /** From now on the puddles mirror what is above them. */
  startMirroring(): void {
    this.mirrors = true;
  }

  /** As if it had another quality, so shaders can be made for it. Call what you get back right after that. */
  pretend(quality: Quality): () => void {
    const q = QUALITY[quality];
    const { spots, wet } = this;
    const shadows = spots.map((light) => light.castShadow);
    const mirrors = wet.map(({ material }) => 'MIRROR' in material.defines!);
    const mirror = (material: THREE.MeshStandardMaterial, on: boolean) => {
      if (on) material.defines!.MIRROR = '';
      else delete material.defines!.MIRROR;
    };
    spots.forEach((light, i) => (light.castShadow = i < q.lampShadows));
    for (const { material } of wet) mirror(material, q.reflection > 0);
    const back = pretendSimple(q.simple);
    return () => {
      back();
      spots.forEach((light, i) => (light.castShadow = shadows[i]!));
      wet.forEach(({ material }, i) => mirror(material, mirrors[i]!));
    };
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    const ratio = pixelRatioFor(this.quality, width, height, devicePixelRatio, this.sharpness) * Math.sqrt(this.smothered ? QUALITY[this.quality].smothered : 1);
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    const scale = QUALITY[this.quality].reflection * this.renderer.getPixelRatio();
    this.reflection?.setSize(width * scale, height * scale);
  }

  /** Draws a coarser picture, to save time. */
  sharpen(sharpness: number): void {
    if (sharpness === this.sharpness) return;
    this.sharpness = sharpness;
    this.resize(this.width, this.height);
  }

  /** The Hive lies on top of you, or not any more. */
  smother(on: boolean): void {
    if (on === this.smothered) return;
    this.smothered = on;
    this.resize(this.width, this.height);
  }

  /** Gets the barricade ready to be broken. It stays as it is until then. */
  loosenBarricade(): Barricade {
    const barricade = new Barricade(this.scenery!);
    this.scene.add(barricade.group);
    return barricade;
  }

  /** Something that can be heard as well. */
  onEvent: (event: StationEvent) => void = () => {};

  start(event: StationEvent): void {
    this.show.start(event);
    this.begin(event);
  }

  private begin(event: StationEvent): void {
    if (event === 'sparks') this.atmosphere?.startSparks();
    this.onEvent(event);
  }

  /** A drop has fallen into the puddle with this number. */
  set dripped(call: (puddle: number, x: number, z: number) => void) {
    if (this.atmosphere) this.atmosphere.dripped = call;
  }

  update(dt: number): void {
    const event = this.show.update(dt);
    if (event) this.begin(event);
    const { levels } = this.show;
    shared.uTime.value += dt;
    // Puddles don't suddenly show something: their mirror image fades in.
    const { uMirror } = shared;
    uMirror.value = this.mirrors && this.reflection ? Math.min(1, uMirror.value + Math.min(dt, 0.05) * 1.6) : 0;
    shared.uLevels.value.set(levels.steady, levels.flicker, levels.train, levels.red);
    for (const spot of this.spots) spot.intensity = LAMP_POWER * levels.steady;
    for (const p of this.points) p.light.intensity = p.full * levels[p.group];
    this.lightUpZombies();
    for (const t of this.tubes) t.material.color.copy(t.color).multiplyScalar(levels[t.group]);
    this.atmosphere?.update(dt, levels, this.show.rumble);
  }

  /**
   * The lit train is there, with its front and its rear at these places along the track, or null once it is gone.
   * `bright` is 1 as a rule, and `blue` is the light of the wave around it. The one for whom it is here is at `seen`.
   */
  passes(train: { readonly nose: number; readonly tail: number } | null, bright: number, blue: number, seen: THREE.Vector3 | null): void {
    // It falls on the side of him that you see.
    if (seen) this.lit.set(Math.max(seen.x - 0.5, TRACK.free + EXPRESS.half + 0.4), 2.5, seen.z + 1.5);
    else this.lit.set(TRACK.free + EXPRESS.half + 0.3, 1.5, -6);
    if (train) shared.uExpress.value.set(train.nose, train.tail, bright, bright);
    else shared.uExpress.value.setScalar(0);
    shared.uBlue.value = train ? blue : 0;
  }

  /** Where the light of the train comes from, for everyone who moves. */
  private readonly lit = new THREE.Vector3();

  /** The scenery knows where the lit train is. For everyone who moves, the lamp in the wreck goes over to it meanwhile, because one more would change every material. */
  private lightUpZombies(): void {
    const wreck = this.points.find(({ group }) => group === 'train');
    if (!wreck) return;
    const { light, full } = wreck;
    const [nose, tail, bright] = shared.uExpress.value.toArray();
    light.color.copy(bright > 0 ? BESIDE : LIGHT_COLOURS.train);
    light.distance = bright > 0 ? 17 : WRECK_REACH;
    if (bright === 0) light.position.copy(this.wreck);
    else {
      light.position.copy(this.lit).setZ(THREE.MathUtils.clamp(this.lit.z, nose, tail));
      light.intensity = full * 7 * bright;
    }
  }

  /** Prepares the materials of something new, without stopping the game. */
  async compile(part: THREE.Object3D, camera: THREE.Camera): Promise<void> {
    await prepare(this.renderer, this.drawings([part], camera, this.quality));
  }

  /** Prepares all of this for another level, while the game goes on with the present one. */
  async compileFor(quality: Quality, parts: readonly THREE.Object3D[], camera: THREE.Camera): Promise<void> {
    await prepare(this.renderer, this.drawings(parts, camera, quality), undefined, () => this.pretend(quality));
  }

  /** On the screen, and in the puddles as well if that level has any reflections. */
  drawings(parts: readonly THREE.Object3D[], camera: THREE.Camera, quality = this.quality): Drawing[] {
    const { scene } = this;
    const all = (leaveOut: readonly THREE.Object3D[] = []) => drawnIn(parts, leaveOut);
    const mirrored = QUALITY[quality].reflection > 0 ? all([...this.wet, ...this.hiddenInWater]).map((what) => ({ what, camera, scene, to: this.anyTarget })) : [];
    return [...all().map((what) => ({ what, camera, scene })), ...mirrored];
  }

  /** Draws what the puddles mirror. Call before drawing the scene itself. */
  renderReflection(camera: THREE.PerspectiveCamera): void {
    if (this.mirrors) this.reflection?.render(this.renderer, this.scene, camera);
  }

  /** Glowing tubes and glass don't use the baked light. */
  private special(surface: string): THREE.Material | null {
    if (surface === 'glass') {
      return new THREE.MeshStandardMaterial({ color: 0x9fb4b4, roughness: 0.12, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
    }
    if (surface === 'tube_dead') {
      const dead = new THREE.MeshStandardMaterial({ color: 0x77807e, roughness: 0.35 });
      letSwing(dead);
      return dead;
    }
    const group = /^tube_(steady|flicker|train|red)$/.exec(surface)?.[1] as Lamp['group'] | undefined;
    if (!group) return null;
    const color = LIGHT_COLOURS[group].clone().multiplyScalar(group === 'train' ? 5 : 9);
    const material = new THREE.MeshBasicMaterial({ color });
    letSwing(material);
    this.tubes.push({ material, group, color });
    return material;
  }

  /** Live copies of the baked lights. They light zombies and add shine to the scenery. */
  private addLights(info: StationInfo): void {
    const lamps: Lamp[] = [];
    const at = (p: [number, number, number]) => new THREE.Vector3(...p);
    const point = (position: THREE.Vector3, group: Lamp['group'], full: number, reach: number) => {
      const light = new THREE.PointLight(LIGHT_COLOURS[group], full, reach);
      light.position.copy(position);
      this.scene.add(light);
      this.points.push({ light, group, full });
    };
    for (const lamp of info.lamps) {
      const position = at(lamp.position);
      lamps.push({ position, group: lamp.state });
      if (lamp.state === 'flicker') {
        point(position, 'flicker', LAMP_POWER * 0.8, 13);
        continue;
      }
      const light = new THREE.SpotLight(LIGHT_COLOURS.steady, LAMP_POWER, 15, 1.25, 1);
      light.position.copy(position);
      light.target.position.copy(position).setY(0);
      light.shadow.camera.near = 0.6;
      light.shadow.bias = -0.0004;
      light.shadow.normalBias = 0.03;
      light.shadow.radius = 4;
      this.scene.add(light, light.target);
      this.spots.push(light);
    }
    info.train.forEach((p, i) => {
      const position = at(p);
      lamps.push({ position, group: 'train' });
      if (i !== 1) return;
      this.wreck.copy(position).add(new THREE.Vector3(1.3, -0.7, 0));
      point(this.wreck, 'train', 7, WRECK_REACH);
    });
    const red = at(info.red);
    lamps.push({ position: red, group: 'red' });
    point(red, 'red', 16, 14);
    // The lamps nearest the player matter most, so they get shadows first.
    this.spots.sort((a, b) => b.position.z - a.position.z);
    this.atmosphere = new Atmosphere(lamps, at(info.steam), at(info.sparks));
    this.scene.add(this.atmosphere.group);
  }

  /** Prepares everything that the first picture needs: `parts` of the scene, and `more`. Their pictures go to the graphics card meanwhile. */
  async prepareFirst(parts: readonly THREE.Object3D[], camera: THREE.Camera, more: readonly Drawing[], onProgress: (done: number) => void): Promise<void> {
    const { scene, renderer } = this;
    const pictures = [shared.uNoise.value!, shared.uPlaster.value!, scene.environment!];
    await Promise.all([
      prepare(renderer, [...drawnIn(parts).map((what) => ({ what, camera, scene })), ...more], onProgress),
      sendPictures(renderer, parts.flatMap((part) => drawables(part)), pictures),
    ]);
  }
}

const drawnIn = (parts: readonly THREE.Object3D[], leaveOut: readonly THREE.Object3D[] = []): THREE.Object3D[] => parts.flatMap((part) => drawn(part, leaveOut));

/** What lamps, cables and signs under the ceiling are made of. */
const HANGING: ReadonlySet<string> = new Set(['rubber', 'steel', 'enamel', 'signs', 'rust']);
/** Matches the strength of the lamps used in Blender. */
const LAMP_POWER = 31.8;
/** How far the lamp in the wreck shines, in metres, and the colour of a lit train's windows. */
const WRECK_REACH = 9;
const BESIDE = new THREE.Color(0.5, 0.95, 1.05);

export function resizeShadow(light: THREE.SpotLight, size: number): void {
  if (light.shadow.mapSize.x === size) return;
  light.shadow.mapSize.setScalar(size);
  light.shadow.map?.dispose();
  light.shadow.map = null;
}

/** Meshes are named "part__surface". */
function splitName(materialName: string, mesh: THREE.Object3D): [string, string] {
  let named: THREE.Object3D | null = mesh;
  while (named && !named.name.includes('__')) named = named.parent;
  return [named?.name.split('__')[0] ?? 'hall', materialName];
}

export async function dress(material: THREE.MeshStandardMaterial, spec: MaterialSpec, textures: Textures): Promise<void> {
  material.color.set(spec.color ?? 0xffffff).multiplyScalar(spec.gain ?? 1);
  material.roughness = spec.roughness ?? 1;
  material.metalness = spec.metalness ?? (spec.texture ? 1 : 0);
  material.side = THREE.DoubleSide;
  if (spec.picture) material.map = await textures.get(`${spec.picture}.webp`, true);
  if (!spec.texture) return;
  const [map, normalMap, arm] = await Promise.all([
    textures.get(`${spec.texture}_diff.webp`, true),
    textures.get(`${spec.texture}_nor.webp`, false),
    textures.get(`${spec.texture}_arm.webp`, false),
  ]);
  Object.assign(material, { map, normalMap, roughnessMap: arm, metalnessMap: arm });
  material.normalScale.setScalar(spec.relief ?? 1);
}

const lightOf = (atlas: string) => loadLightMap(['steady', 'flicker', 'train', 'red'].map((group) => `station/${atlas}_${group}.webp`));

/** Packs up to four light maps into the red, green, blue and alpha of a single texture. */
export async function loadLightMap(files: readonly string[]): Promise<THREE.Texture> {
  const images = await Promise.all(
    files.map(async (file) => {
      const response = await fetch(ASSETS + file);
      if (!response.ok) throw new Error(`Could not load the light map ${file}`);
      return createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
    }),
  );
  const { width, height } = images[0]!;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const packed = new Uint8Array(width * height * 4);
  images.forEach((image, channel) => {
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, width, height);
    for (let i = 0; i < width * height; i++) packed[i * 4 + channel] = data[i * 4]!;
    image.close();
  });
  const texture = new THREE.DataTexture(packed, width, height);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.channel = 1;
  texture.needsUpdate = true;
  return texture;
}
