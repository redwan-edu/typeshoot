import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { QUALITY, type Quality } from '../config/quality';
import { Assets } from '../world/assets';
import { Station, resizeShadow } from '../world/station';
import { ATTACKS, BLOW, BREACH, DEATH, HIVE, POISON, SWIPE, ZOMBIES } from '../config/tuning';
import { ROUTES, lastsFor, follow, type Entrance } from '../zombies/entrances';
import { fallOf } from '../zombies/falls';
import { loadMoves, type Moves } from '../zombies/moves';
import { Puppet, type PuppetInput } from '../zombies/puppet';
import { ZombieModel } from '../zombies/zombieModel';
import { ZOMBIE_TYPES, type ZombieTypeName } from '../zombies/zombieTypes';

/**
 * A page for looking at zombies up close, in the station's own light. Open /room.html while the dev server runs.
 * Every control can also be set in the address, for example /room.html?type=runner&outfit=b&turn=90
 */
const TYPES = Object.keys(ZOMBIE_TYPES) as ZombieTypeName[];
const LINE_UP = 'line-up of all';
/** The line-up of all, front row first. The tall ones stand where they can be seen behind the others. */
const GROUP: ZombieTypeName[][] = [['walker', 'crawler', 'hive', 'runner', 'screamer'], ['spitter', 'conductor', 'brute', 'armoured', 'bloater']];
/** Clear of the pillars, and wide enough for the group. */
const GROUP_PLACE: [number, number] = [0.2, 6.2];
const PLACES: Record<string, [number, number]> = {
  'under a lamp': [-1.5, 6.75], 'between lamps': [0, 9.2], 'beside the train': [-3.9, 8], 'by the red light': [0, 25], 'at the barricade': [0.4, 1.6], 'in the open': [0, 6.4],
};
const OPTIONS = {
  type: [...TYPES, LINE_UP],
  outfit: ['all', 'a', 'b', 'c'],
  pose: ['stand', 'walk', 'attack', 'strike', 'pounce', 'thrown', 'throw', 'breach', 'blow', 'fall', ...Object.keys(ROUTES)],
  place: Object.keys(PLACES),
  detail: ['by distance', '0', '1', '2'],
  look: ['real', 'outline'],
  falls: ['forward', 'back', 'blown'],
  spin: ['on', 'off'],
  count: ['1', '10'],
  quality: ['medium', 'low', 'high'],
} as const;
type Choice = keyof typeof OPTIONS;

const params = new URLSearchParams(location.search);
const form = document.querySelector<HTMLFormElement>('#controls')!;
form.hidden = params.has('bare');
const chosen = {} as Record<Choice, string>;
for (const [name, values] of Object.entries(OPTIONS) as [Choice, readonly string[]][]) {
  chosen[name] = values.find((v) => v === params.get(name)) ?? values[0]!;
  const select = document.createElement('select');
  select.append(...values.map((v) => new Option(v, v, false, v === chosen[name])));
  select.onchange = () => {
    chosen[name] = select.value;
    void rebuild();
  };
  const label = document.createElement('label');
  label.append(name, select);
  form.append(label);
}
const report = document.createElement('output');
form.append(report);

const canvas = document.querySelector<HTMLCanvasElement>('#room')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 2.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(Number(params.get('fov') ?? 40), 1, 0.05, 60);
const torch = new THREE.SpotLight(0xffe9cc, 34, 26, 0.5, 0.75);
torch.castShadow = true;
torch.shadow.camera.near = 0.2;
torch.shadow.bias = -0.0004;
torch.shadow.normalBias = 0.03;
torch.position.set(0.3, -0.2, -0.3);
torch.target.position.set(-0.2, -0.3, -12);
torch.visible = params.get('torch') !== 'off';
camera.add(torch, torch.target);
scene.add(camera);
const station = new Station(renderer, scene, []);
const controls = new OrbitControls(camera, canvas);
const black = new THREE.MeshBasicMaterial({ color: 0 });

const models = new Map<ZombieTypeName, Promise<ZombieModel>>();
let shown: { puppet: Puppet; x: number; distance: number; words: HTMLElement[]; time: number }[] = [];
let moves: Moves;
let turn = 0;
let building = 0;

/** Loads a type the first time it is wanted. */
function modelOf(type: ZombieTypeName): Promise<ZombieModel> {
  let model = models.get(type);
  if (!model) {
    const assets = new Assets(renderer.capabilities.getMaxAnisotropy(), () => {});
    model = ZombieModel.load(type, assets, station.probes).finally(() => assets.dispose());
    models.set(type, model);
  }
  return model;
}

/** One fall, seen at these moments next to each other. */
const MOMENTS = [0.1, 0.3, 0.5, 0.75, 1.1, 3.5];

/** Kills a zombie and lets it fall for a while. The same `seed` always falls the same way. */
function drop(puppet: Puppet, x: number, distance: number, seconds: number, seed: number): void {
  const kind = puppet.body.root.userData.kind as ZombieTypeName;
  const random = seeded(seed);
  const { speed } = ZOMBIES[kind];
  const step = 1 / 60;
  for (let t = 0; t < 1; t += step) puppet.update({ x: x - Math.sin(turn) * speed * (1 - t), distance: distance + Math.cos(turn) * speed * (1 - t), facing: turn, eye: camera.position }, step);
  puppet.die(fallOf(kind, { forward: chosen.falls === 'forward', speed: puppet.pace, side: random() * 2 - 1, blown: chosen.falls === 'blown' }, random), random);
  for (let t = 0; t < seconds; t += step) puppet.lie(step, [], 0);
}

/** Who stands where: metres to the right, and metres further back. */
async function arrange(): Promise<{ model: ZombieModel; outfit: string; across: number; back: number }[]> {
  if (chosen.type === LINE_UP) {
    // One long row for comparing outlines. Otherwise two rows, because one would not fit on the platform.
    const rows = chosen.look === 'outline' ? [TYPES] : GROUP;
    const row = (types: readonly ZombieTypeName[], back: number) => {
      const room = back > 0 ? 1.5 : 1; // so the back row shows between the front row
      let edge = (-types.reduce((sum, t) => sum + ZOMBIE_TYPES[t].width, 0) / 2) * room;
      return types.map(async (type, i) => {
        const width = ZOMBIE_TYPES[type].width * room;
        const across = edge + width / 2;
        edge += width;
        const model = await modelOf(type);
        return { model, outfit: model.outfits.includes(chosen.outfit) ? chosen.outfit : model.outfits[i % model.outfits.length]!, across, back };
      });
    };
    return Promise.all(rows.flatMap((types, i) => row(types, i * 1.9)));
  }
  const model = await modelOf(chosen.type as ZombieTypeName);
  if (chosen.count === '10') return Array.from({ length: 10 }, (_, i) => ({ model, outfit: model.outfits[i % model.outfits.length]!, across: ((i % 5) - 2) * 1.1, back: i >= 5 ? 1.5 : 0 }));
  if (chosen.pose === 'fall') return MOMENTS.map((_, i) => ({ model, outfit: model.outfits.includes(chosen.outfit) ? chosen.outfit : 'a', across: (i - 2.5) * 1.6, back: 0 }));
  const outfits = model.outfits.includes(chosen.outfit) ? [chosen.outfit] : model.outfits;
  const width = ZOMBIE_TYPES[model.name].width * 1.05;
  return outfits.map((outfit, i) => ({ model, outfit, across: (i - (outfits.length - 1) / 2) * width, back: 0 }));
}

async function rebuild(): Promise<void> {
  const mine = ++building;
  const wanted = await arrange();
  if (mine !== building) return; // another choice was made meanwhile
  for (const { puppet, words } of shown) {
    puppet.dispose();
    for (const word of words) word.remove();
  }
  const [x, distance] = chosen.type === LINE_UP ? GROUP_PLACE : PLACES[chosen.place]!;
  shown = wanted.map(({ model, outfit, across, back }, i) => {
    const puppet = new Puppet(model, moves, seeded((chosen.pose === 'fall' ? 0 : i * 7) + 3 + Number(params.get('seed') ?? 0)), outfit);
    const words = puppet.body.heads.map(() => {
      const word = document.createElement('div');
      word.className = 'word';
      word.textContent = params.get('word') ?? '';
      document.body.append(word);
      return word;
    });
    scene.add(puppet.group);
    if (puppet.lamp) scene.add(puppet.lamp.chain);
    return { puppet, words, x: x + across, distance: distance + back, time: Number(params.get('time') ?? 0) };
  });
  const outline = chosen.look === 'outline';
  scene.overrideMaterial = outline ? black : null;
  scene.background = new THREE.Color(outline ? 0xffffff : 0x020303);
  for (const child of scene.children) if (child !== camera && !(child instanceof THREE.Light) && !shown.some((s) => s.puppet.group === child)) child.visible = !outline;
  const quality = chosen.quality as Quality;
  station.setQuality(quality);
  resizeShadow(torch, QUALITY[quality].shadowSize);
  resize();
  // The Conductor and the whole group need more room than one person.
  const big = chosen.type === LINE_UP || ZOMBIE_TYPES[chosen.type as ZombieTypeName].width > 1.5;
  controls.target.set(x, Number(params.get('height') ?? (big ? 1.35 : 1)), -distance);
  const away = Number(params.get('away') ?? (chosen.type === LINE_UP ? 7.5 : big ? 5.5 : 3.6));
  camera.position.set(x, controls.target.y + 0.1, -distance + away);
  controls.update();
  turn = THREE.MathUtils.degToRad(Number(params.get('turn') ?? 0));
  if (chosen.pose === 'fall') shown.forEach((s, i) => drop(s.puppet, s.x, s.distance, MOMENTS[i]!, 11 + Number(params.get('seed') ?? 0)));
}

function seeded(seed: number): () => number {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** Where a zombie is and what it does in the chosen pose. Everything repeats after a few seconds. */
function perform(x: number, distance: number, puppet: Puppet, time: number): PuppetInput {
  const kind = puppet.body.root.userData.kind as ZombieTypeName;
  const still = { x, distance, facing: turn, eye: camera.position };
  const { pose } = chosen;
  if (kind === 'hive' && (pose === 'walk' || pose === 'throw')) {
    const gone = (time * ZOMBIES.hive.speed) % 6;
    const facing = turn + time * HIVE.spin;
    const t = time % (POISON.warning + POISON.travel + 0.8);
    // Those that look at you throw.
    const heads = HIVE.turns.map((own, head) => ({ head, away: Math.cos(own + turn + (time - t) * HIVE.spin) })).sort((a, b) => b.away - a.away).slice(0, 4);
    const timeLeft = POISON.warning + POISON.travel - t;
    return { ...still, facing, distance: distance - gone + 3, ...(pose === 'throw' && timeLeft > 0 && { globs: heads.map(({ head }, i) => ({ id: Math.floor(time / 2.6) * 4 + i + head, zombieId: 0, head, x: 0, timeLeft })) }) };
  }
  if (pose === 'breach') {
    const t = time % (BREACH.rears + 4);
    return { ...still, distance: 1.45, doing: t < BREACH.rears ? { name: 'breaching', time: t } : { name: 'walking' } };
  }
  if (pose === 'blow') {
    const t = time % (BLOW.lands + 3);
    return { ...still, eye: new THREE.Vector3(x, 2, -distance + 2.2), doing: t < BLOW.lands + 2 ? { name: 'smiting', time: t, from: { x, distance }, to: { x, distance } } : { name: 'walking' } };
  }
  if (pose === 'walk') {
    // On the spot would slide, so it walks a round of two metres and starts again.
    const { speed } = ZOMBIES[kind];
    const gone = (time * speed) % 6;
    return { ...still, x: x + Math.sin(turn) * (gone - 3), distance: distance - Math.cos(turn) * (gone - 3) };
  }
  if (pose === 'strike') {
    const t = time % (SWIPE.lasts + 0.8);
    return { ...still, doing: t < SWIPE.lasts ? { name: 'striking', time: t, hand: Math.floor(time / (SWIPE.lasts + 0.8)) % 2 ? 'l' : 'r', landed: false } : { name: 'walking' } };
  }
  if (pose === 'pounce') {
    const t = time % 5;
    const far = Math.min(1, t / DEATH.leap);
    return { ...still, distance: distance - far * 2, doing: far < 1 ? { name: 'pouncing', time: t, from: { x, distance }, to: { x, distance: distance - 2 } } : { name: 'mauling', time: t, hand: Math.floor(t) % 2 ? 'l' : 'r', blow: t % 1 } };
  }
  if (pose === 'thrown') {
    const t = time % 6;
    const [flight, lasts] = [0.9, 3.5];
    const far = Math.min(1, t / flight);
    return { ...still, distance: distance + far * 4, doing: t < lasts ? { name: 'thrown', time: t, flight, lasts, from: { x, distance }, to: { x, distance: distance + 4 } } : { name: 'walking' } };
  }
  if (pose === 'attack') {
    const kindOf = ZOMBIES[kind].attack ?? 'spit';
    const { warning, travel } = ATTACKS[kindOf];
    const t = time % (warning + travel + 2.5);
    return { ...still, aim: new THREE.Vector3(x + 1.6, 1.7, -distance + 7), doing: t < warning + travel + 0.6 ? { name: 'attacking', kind: kindOf, time: t, from: { x, distance } } : { name: 'walking' } };
  }
  if (pose in ROUTES) {
    const way = pose as Entrance;
    const t = time % (lastsFor(way) + 1.5);
    const place = follow(way, t, { x: 0, distance: 0, height: 0 });
    return { ...still, ...place, facing: way === 'stairs' ? -1.4 : 1.4, doing: t < lastsFor(way) ? { name: 'entering', way, time: t } : { name: 'walking' } };
  }
  return still;
}

/** For checks from the console: choose({ type: 'runner', turn: 90 }). Resolves when the zombies stand there. */
async function choose(wanted: Record<string, string | number>): Promise<void> {
  for (const [name, value] of Object.entries(wanted)) {
    if (name in chosen) chosen[name as Choice] = String(value);
    else params.set(name, String(value));
  }
  await rebuild();
}

function resize(): void {
  camera.aspect = innerWidth / innerHeight;
  // A narrow window looks wider, so nobody in a row falls off the sides.
  const half = Math.tan(THREE.MathUtils.degToRad(Number(params.get('fov') ?? 40) / 2));
  const wanted = params.has('fov') ? 0 : chosen.type === LINE_UP ? 0.66 : 0.5;
  camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.max(half, wanted / camera.aspect)));
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight, false);
  station.resize(innerWidth, innerHeight);
}

async function start(): Promise<void> {
  const assets = new Assets(renderer.capabilities.getMaxAnisotropy(), () => {});
  [moves] = await Promise.all([loadMoves(assets), station.load(assets)]);
  assets.dispose();
  resize();
  addEventListener('resize', resize);
  await rebuild();
  const point = new THREE.Vector3();
  let last = performance.now();
  let slow = 16;
  const steady = { steady: 1, flicker: 1, train: 1, red: 0.8 };
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    slow += (now - last - slow) * 0.05;
    last = now;
    if (!params.has('still')) station.update(dt);
    if (chosen.spin === 'on' && !params.has('still')) turn += dt * 0.5;
    controls.update();
    for (const zombie of shown) {
      const { puppet, words } = zombie;
      if (!params.has('still')) zombie.time += dt;
      const place = perform(zombie.x, zombie.distance, puppet, zombie.time);
      if (chosen.pose !== 'fall') puppet.update(place, params.has('still') && puppet.group.visible && zombie.time > 0 ? 0 : dt);
      const far = camera.position.distanceTo(point.set(place.x, 1, -place.distance));
      puppet.body.setDetail(chosen.detail === 'by distance' ? far : [0, 6, 20][Number(chosen.detail)]!);
      station.probes.sample(place.x, place.distance, params.has('still') ? steady : station.show.levels, puppet.body.look.uProbe.value);
      words.forEach((word, i) => {
        puppet.body.heads[i]!.word.getWorldPosition(point).project(camera);
        word.style.transform = `translate(${((point.x + 1) / 2) * innerWidth}px, ${((1 - point.y) / 2) * innerHeight}px) translate(-50%, -50%)`;
      });
    }
    station.renderReflection(camera);
    renderer.render(scene, camera);
    report.textContent = `${Math.round(1000 / slow)} FPS, ${renderer.info.render.triangles.toLocaleString('en')} triangles`;
  });
  Object.assign(window, { room: { scene, camera, renderer, shown: () => shown, station, controls, choose } });
  station.update(0.016);
  document.body.dataset.ready = 'yes';
}

void start();
