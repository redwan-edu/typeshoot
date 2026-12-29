import * as THREE from 'three';
import { QUALITY, pixelRatioFor, type Quality } from '../config/quality';
import { ASSETS, type Assets, type Textures } from './assets';
import { Atmosphere, type Lamp } from './atmosphere';
import { FloorReflection } from './floorReflection';
import { LightProbes } from './lightProbes';
import { LightShow, type StationEvent } from './lightShow';
import { shared } from './shared';
import { pretendSimple, useSimple } from './simple';
import { LIGHT_COLOURS, SURFACES, useBakedLight, type MaterialSpec } from './materials';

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
  private readonly tubes: { material: THREE.MeshBasicMaterial; group: Lamp['group']; color: THREE.Color }[] = [];
  private readonly wet: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  /** The station's light at points in the air. Set once loaded. */
  probes!: LightProbes;
  private scenery: THREE.Object3D | null = null;
  private readonly photo = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
  private atmosphere: Atmosphere | null = null;
  private reflection: FloorReflection | null = null;
  private quality: Quality = 'medium';
  private width = 1;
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

  async load({ textures, json, model }: Assets): Promise<void> {
    const [probes, gltf, info, scales, hall, things, noise, plaster] = await Promise.all([
      LightProbes.load({ json }),
      model('station/station.glb'),
      json<StationInfo>('station/station.json'),
      json<Record<string, [number, number, number, number]>>('station/lightmaps.json'),
      loadLightMap('hall'),
      loadLightMap('things'),
      textures.get('noise.png', false),
      textures.get('cracked_concrete_wall_diff.webp', true),
    ]);
    this.probes = probes;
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
        useBakedLight(material, spec.surface ?? 'plain', spec.grime ?? 0.5, lights[atlas].scale);
      }),
    );
    this.scene.add(gltf.scene);
    this.addLights(info);
    this.scenery = gltf.scene;
    // Stands in for the photograph until everything is ready for it. Without one, every material would need a version of its own.
    this.photograph(false);
    this.setQuality(this.quality);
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
    const ratio = pixelRatioFor(this.quality, width, height, devicePixelRatio);
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    const scale = QUALITY[this.quality].reflection * this.renderer.getPixelRatio();
    this.reflection?.setSize(width * scale, height * scale);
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
    shared.uLevels.value.set(levels.steady, levels.flicker, levels.train, levels.red);
    for (const spot of this.spots) spot.intensity = LAMP_POWER * levels.steady;
    for (const p of this.points) p.light.intensity = p.full * levels[p.group];
    for (const t of this.tubes) t.material.color.copy(t.color).multiplyScalar(levels[t.group]);
    this.atmosphere?.update(dt, levels, this.show.rumble);
  }

  /** Prepares the shaders of something new, without stopping the game. */
  async compile(part: THREE.Object3D, camera: THREE.Camera): Promise<void> {
    await Promise.all([this.renderer.compileAsync(part, camera, this.scene), this.reflection?.compile(this.renderer, part, this.scene, camera)]);
  }

  /** Draws what the puddles mirror. Call before drawing the scene itself. */
  renderReflection(camera: THREE.PerspectiveCamera): void {
    this.reflection?.render(this.renderer, this.scene, camera);
  }

  /** Glowing tubes and glass don't use the baked light. */
  private special(surface: string): THREE.Material | null {
    if (surface === 'glass') {
      return new THREE.MeshStandardMaterial({ color: 0x9fb4b4, roughness: 0.12, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
    }
    if (surface === 'tube_dead') return new THREE.MeshStandardMaterial({ color: 0x77807e, roughness: 0.35 });
    const group = /^tube_(steady|flicker|train|red)$/.exec(surface)?.[1] as Lamp['group'] | undefined;
    if (!group) return null;
    const color = LIGHT_COLOURS[group].clone().multiplyScalar(group === 'train' ? 5 : 9);
    const material = new THREE.MeshBasicMaterial({ color });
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
      if (i === 1) point(position.clone().add(new THREE.Vector3(1.3, -0.7, 0)), 'train', 7, 9);
    });
    const red = at(info.red);
    lamps.push({ position: red, group: 'red' });
    point(red, 'red', 16, 14);
    // The lamps nearest the player matter most, so they get shadows first.
    this.spots.sort((a, b) => b.position.z - a.position.z);
    this.atmosphere = new Atmosphere(lamps, at(info.steam), at(info.sparks));
    this.scene.add(this.atmosphere.group);
  }

  /** Prepares every shader that the first picture needs, all of them side by side. */
  async compileAll(camera: THREE.Camera, onProgress: (done: number) => void): Promise<void> {
    this.renderer.setRenderTarget(this.photo);
    const photo = this.renderer.compileAsync(this.scenery!, new THREE.PerspectiveCamera(), this.scene);
    this.renderer.setRenderTarget(null);
    const everything = Promise.all([photo, this.compile(this.scene, camera)]);
    const programs = this.renderer.info.programs as unknown as { isReady(): boolean }[];
    const timer = setInterval(() => onProgress(programs.filter((program) => program.isReady()).length / programs.length), 120);
    await everything.finally(() => clearInterval(timer));
  }

  /** Photographs the station once from the middle, for reflections in metal and glass. `real` is false for a black picture. */
  photograph(real = true): void {
    const before = this.scene.environment;
    if (real) {
      const camera = new THREE.CubeCamera(0.1, 60, this.photo);
      camera.position.set(0, 1.9, -7);
      shared.uLevels.value.set(1, 0.8, 0.9, 0.6);
      camera.update(this.renderer, this.scene);
    }
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromCubemap(this.photo.texture).texture;
    pmrem.dispose();
    before?.dispose();
    if (real) this.photo.dispose();
  }
}

/** Matches the strength of the lamps used in Blender. */
const LAMP_POWER = 31.8;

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

async function dress(material: THREE.MeshStandardMaterial, spec: MaterialSpec, textures: Textures): Promise<void> {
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

/** Packs the four light groups of one map into the red, green, blue and alpha of a single texture. */
async function loadLightMap(atlas: string): Promise<THREE.Texture> {
  const images = await Promise.all(
    ['steady', 'flicker', 'train', 'red'].map(async (group) => {
      const response = await fetch(`${ASSETS}station/${atlas}_${group}.webp`);
      if (!response.ok) throw new Error(`Could not load the ${atlas} ${group} light map`);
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
