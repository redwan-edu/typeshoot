import { existsSync, readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HIVE, LANES } from '../src/config/tuning';
import { LightProbes, PROBE_VALUES } from '../src/world/lightProbes';
import { ZOMBIE_TYPES, type ZombieType, type ZombieTypeName } from '../src/zombies/zombieTypes';

const FOLDER = 'public/assets/zombies';
const probeFile = JSON.parse(readFileSync('public/assets/station/probes.json', 'utf8'));

interface Glb {
  meshes: { name: string; primitives: { indices: number; attributes: Record<string, number> }[] }[];
  accessors: { count: number }[];
  nodes: { name: string }[];
  animations: { name: string }[];
}

function read(name: string): Glb {
  const file = readFileSync(`${FOLDER}/${name}.glb`);
  return JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString('utf8'));
}

const MASTERS = ['conductor', 'hive'];

describe.each(Object.keys(ZOMBIE_TYPES) as ZombieTypeName[])('%s model', (name) => {
  const glb = read(name);
  const master = MASTERS.includes(name);
  /** Triangles of everything worn in one outfit at one level of detail, parts that can come off included. */
  const triangles = (outfit: string, detail: number) =>
    glb.meshes.filter((m) => m.name.startsWith(`${name}_${outfit}_${detail}`)).flatMap((m) => m.primitives).reduce((sum, p) => sum + glb.accessors[p.indices]!.count / 3, 0);
  const parsed = glb.meshes.map((m) => /^[a-z]+_([a-z])_(\d)(?:_[a-z]\w*)?$/.exec(m.name)!);
  const outfits = [...new Set(parsed.map(([, outfit]) => outfit!))];
  const details = new Set(parsed.map(([, , detail]) => Number(detail)));

  it('has enough outfits and lighter versions, within the triangle limits', () => {
    expect(outfits.length).toBeGreaterThanOrEqual(master ? 1 : 3);
    expect(details.size).toBe(ZOMBIE_TYPES[name].detailFrom.length);
    const limits = name === 'hive' ? [105_000, 27_000] : master ? [80_000, 20_500] : [40_000, 10_000, 3_000];
    for (const outfit of outfits) {
      limits.forEach((limit, detail) => {
        expect(triangles(outfit, detail)).toBeGreaterThan(0);
        expect(triangles(outfit, detail), `${outfit}, detail ${detail}`).toBeLessThanOrEqual(limit);
      });
      if (name !== 'walker') expect(triangles(outfit, 0), outfit).toBeGreaterThan(master ? 50_000 : 22_000);
    }
  });

  it('has a jaw, eyes and a place for the word on every head, and the three sample movements', () => {
    const nodes = glb.nodes.map((n) => n.name);
    const heads = name === 'hive' ? HIVE.turns.map((_, i) => (i === 0 ? '' : `_${i + 1}`)) : [''];
    for (const head of heads) for (const bone of ['jaw', 'eye_l', 'eye_r', 'word', 'head', 'hand_l', 'hand_r']) expect(nodes).toContain(bone + head);
    const hasLegs = name !== 'crawler' && name !== 'hive';
    expect(nodes.includes('foot_l')).toBe(hasLegs);
    expect(glb.animations.map((a) => a.name).sort()).toEqual(['attack', 'idle', 'walk']);
    const { glow } = ZOMBIE_TYPES[name] as ZombieType;
    if (glow) expect(nodes).toContain(glow.bone);
  });

  it('has the separate parts that its death needs', () => {
    const wanted: Partial<Record<ZombieTypeName, string[]>> = {
      armoured: ['helmet'], brute: ['arm_l'], conductor: ['lamp'], hive: HIVE.turns.flatMap((_, i) => [`body_${i + 1}`, `head_${i + 1}`]),
    };
    for (const part of wanted[name] ?? []) for (const outfit of outfits) expect(glb.meshes.map((m) => m.name)).toContain(`${name}_${outfit}_0_${part}`);
  });

  it('is textured and credited', () => {
    for (const kind of ['colour', 'normal', 'surface']) expect(existsSync(`${FOLDER}/${name}_${kind}.webp`), kind).toBe(true);
    const shipped = readFileSync(`${FOLDER}/CREDITS.txt`, 'utf8');
    const links = shipped.match(/https:\/\/sketchfab\.com\/3d-models\/\S+/g)!;
    expect(links.length).toBeGreaterThan(0);
    const credits = readFileSync('CREDITS.md', 'utf8');
    for (const link of links) expect(credits).toContain(link);
  });
});

describe('light around zombies', () => {
  const probes = new LightProbes(probeFile);
  const colours = Array.from({ length: PROBE_VALUES }, () => new THREE.Vector3());
  const all = { steady: 1, flicker: 1, train: 1, red: 1 };
  const total = () => colours.reduce((sum, c) => sum + c.x + c.y + c.z, 0);

  it('reaches every lane at every distance', () => {
    for (const x of LANES) {
      for (let distance = 0; distance <= 30; distance += 1.5) {
        probes.sample(x, distance, all, colours);
        expect(total(), `${x}, ${distance}`).toBeGreaterThan(0);
        expect(colours.every((c) => Number.isFinite(c.x + c.y + c.z))).toBe(true);
      }
    }
  });

  it('follows the lamps: darker when they fail, orange by the train, red at the far end', () => {
    probes.sample(0, 11, all, colours);
    const lit = total();
    probes.sample(0, 11, { ...all, flicker: 0, steady: 0.2 }, colours);
    expect(total()).toBeLessThan(lit * 0.6);
    const warmth = (x: number, distance: number) => {
      probes.sample(x, distance, all, colours);
      const sum = colours.reduce((s, c) => s.add(c), new THREE.Vector3());
      return sum.x / sum.z;
    };
    expect(warmth(-4, 8)).toBeGreaterThan(warmth(4, 8));
    expect(warmth(0, 27)).toBeGreaterThan(warmth(0, 8) * 2);
  });
});
