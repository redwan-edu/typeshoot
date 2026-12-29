import * as THREE from 'three';
import { LIGHT_COLOURS } from './materials';
import { shared } from './shared';
import type { LightLevels } from './lightShow';

export interface Lamp {
  position: THREE.Vector3;
  group: 'steady' | 'flicker' | 'train' | 'red';
}

const DUST = 900;
const STEAM = 34;
const DRIPS = 12;
const SPARKS = 110;
const MAX_LAMPS = 8;

/** Soft round dot used for glows, dust and steam. */
function softDot(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [at, a] of [[0, 1], [0.08, 0.62], [0.2, 0.3], [0.42, 0.1], [0.7, 0.025], [1, 0]] as const) g.addColorStop(at, `rgba(255,255,255,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

/** Dust, steam, drips, sparks, lamp glow and light beams. */
export class Atmosphere {
  readonly group = new THREE.Group();
  private readonly dot = softDot();
  private readonly glows: { sprite: THREE.Sprite; lamp: Lamp; strength: number }[] = [];
  private readonly beams: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; lamp: Lamp }[] = [];
  private readonly dust: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly steam: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly drops: THREE.InstancedMesh;
  private readonly rings: { mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>; x: number; z: number; period: number; offset: number }[] = [];
  private readonly sparks: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly streaks: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly sparkSpeed = new Float32Array(SPARKS * 3);
  private readonly sparkGlow: THREE.Sprite;
  private sparkAge = 99;
  private time = 0;
  private dripsShown = DRIPS;
  /** A drop has reached the puddle with this number. */
  dripped: (puddle: number, x: number, z: number) => void = () => {};

  constructor(private readonly lamps: readonly Lamp[], steamFrom: THREE.Vector3, private readonly sparksFrom: THREE.Vector3) {
    for (const lamp of lamps) this.addGlow(lamp);
    for (const lamp of lamps) if (lamp.group === 'steady' || lamp.group === 'flicker') this.addBeam(lamp);
    this.dust = this.makeDust();
    this.steam = this.makeSteam(steamFrom);
    this.drops = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.004, 0.006, 0.16, 5),
      new THREE.MeshBasicMaterial({ color: 0x9fb6bb, transparent: true, opacity: 0.55 }),
      DRIPS,
    );
    this.drops.frustumCulled = false;
    this.group.add(this.drops);
    this.makeRings();

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    this.sparks = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ map: this.dot, color: new THREE.Color(0.9, 0.26, 0.04), size: 0.14, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.sparks.frustumCulled = false;
    this.sparks.visible = false;
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 6), 3));
    this.streaks = new THREE.LineSegments(
      lines,
      new THREE.LineBasicMaterial({ color: new THREE.Color(1.5, 0.5, 0.09), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.streaks.frustumCulled = false;
    this.streaks.visible = false;
    this.sparkGlow = this.glow(new THREE.Color(1.1, 0.42, 0.1), 5);
    this.sparkGlow.position.copy(sparksFrom);
    this.group.add(this.sparks, this.streaks, this.sparkGlow);
  }

  setQuality(particles: number, beams: boolean): void {
    this.dust.geometry.setDrawRange(0, Math.round(DUST * particles));
    this.steam.count = Math.round(STEAM * particles);
    this.dripsShown = Math.round(DRIPS * particles);
    for (const { mesh } of this.beams) mesh.visible = beams;
  }

  startSparks(): void {
    this.sparkAge = 0;
    this.sparks.visible = this.streaks.visible = true;
    const at = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < SPARKS; i++) {
      at.setXYZ(i, this.sparksFrom.x, this.sparksFrom.y, this.sparksFrom.z);
      const angle = Math.random() * Math.PI * 2;
      const push = Math.random() * 1.9;
      this.sparkSpeed.set([Math.cos(angle) * push, Math.random() * 1.6 - 0.3, Math.sin(angle) * push], i * 3);
    }
  }

  update(dt: number, levels: LightLevels, rumble: number): void {
    this.time += dt;
    for (const g of this.glows) g.sprite.material.opacity = levels[g.lamp.group] * g.strength;
    for (const b of this.beams) b.mesh.material.uniforms.uStrength!.value = levels[b.lamp.group] * 0.04;
    const dust = this.dust.material.uniforms;
    dust.uTime!.value = this.time;
    dust.uBoost!.value = 1 + rumble * 2.2;
    (dust.uLampLevel!.value as number[]).forEach((_, i, list) => (list[i] = this.lamps[i] ? levels[this.lamps[i]!.group] : 0));
    this.steam.material.uniforms.uTime!.value = this.time;
    this.steam.material.uniforms.uLight!.value = Math.min(0.35, levels.steady + levels.train + levels.red) + levels.flicker * 0.65;
    this.updateDrips(dt);
    this.updateSparks(dt);
  }

  private glow(color: THREE.Color, size: number): THREE.Sprite {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.dot, color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    sprite.scale.setScalar(size);
    return sprite;
  }

  private addGlow(lamp: Lamp): void {
    const red = lamp.group === 'red';
    const train = lamp.group === 'train';
    const sprite = this.glow(LIGHT_COLOURS[lamp.group], red ? 9 : train ? 2.6 : 3.4);
    sprite.position.copy(lamp.position);
    if (!train) sprite.position.y -= red ? 0.5 : 0.12;
    this.group.add(sprite);
    this.glows.push({ sprite, lamp, strength: red ? 0.2 : train ? 0.16 : 0.5 });
  }

  private addBeam(lamp: Lamp): void {
    const height = 3.6;
    const geometry = new THREE.CylinderGeometry(0.25, 2.1, height, 40, 1, true).translate(0, -height / 2, 0);
    const c = LIGHT_COLOURS[lamp.group];
    const material = new THREE.ShaderMaterial({
      uniforms: { uStrength: { value: 0 }, uColor: { value: c }, uNoise: shared.uNoise, uTime: shared.uTime },
      vertexShader: /* glsl */ `
        varying float vDown; varying vec3 vN; varying vec3 vV; varying vec3 vW;
        void main() {
          vDown = -position.y / ${height.toFixed(1)};
          vec4 w = modelMatrix * vec4( position, 1.0 );
          vec4 v = viewMatrix * w;
          vW = w.xyz; vV = v.xyz; vN = normalMatrix * normal;
          gl_Position = projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uStrength, uTime; uniform vec3 uColor; uniform sampler2D uNoise;
        varying float vDown; varying vec3 vN; varying vec3 vV; varying vec3 vW;
        void main() {
          float edge = pow( abs( dot( normalize( vN ), normalize( vV ) ) ), 2.2 );
          float smoke = texture2D( uNoise, vW.xy * 0.13 + vec2( uTime * 0.012, uTime * 0.02 ) ).r;
          float a = uStrength * edge * smoothstep( 0.0, 0.12, vDown ) * pow( 1.0 - vDown, 1.2 ) * ( 0.3 + smoke );
          gl_FragColor = vec4( uColor * a, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(lamp.position);
    this.group.add(mesh);
    this.beams.push({ mesh, lamp });
  }

  private makeDust(): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
    const position = new Float32Array(DUST * 3);
    const seed = new Float32Array(DUST);
    for (let i = 0; i < DUST; i++) {
      // More of it close to the player, where single specks can be seen.
      position.set([Math.random() * 11 - 5.5, Math.random() * 4.1, 1 - Math.random() ** 1.7 * 22], i * 3);
      seed[i] = Math.random();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const lampAt = Array.from({ length: MAX_LAMPS }, (_, i) => this.lamps[i]?.position ?? new THREE.Vector3(0, -99, 0));
    const points = new THREE.Points(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uBoost: { value: 1 },
          uDot: { value: this.dot },
          uLamp: { value: lampAt },
          uLampLevel: { value: Array.from({ length: MAX_LAMPS }, () => 0) },
          uScale: { value: 900 },
        },
        vertexShader: /* glsl */ `
          attribute float seed;
          uniform float uTime, uScale; uniform vec3 uLamp[ ${MAX_LAMPS} ]; uniform float uLampLevel[ ${MAX_LAMPS} ];
          varying float vLight;
          void main() {
            vec3 p = position;
            float t = uTime * ( 0.6 + seed );
            p.x += sin( t * 0.21 + seed * 40.0 ) * 0.5;
            p.y = mod( p.y - uTime * ( 0.012 + seed * 0.03 ) + sin( t * 0.33 + seed * 90.0 ) * 0.12, 4.1 );
            p.z += cos( t * 0.17 + seed * 70.0 ) * 0.5;
            float light = 0.02;
            for ( int i = 0; i < ${MAX_LAMPS}; i ++ ) {
              vec3 d = p - uLamp[ i ];
              light += uLampLevel[ i ] / ( 1.0 + dot( d, d ) * 1.5 );
            }
            vec4 v = modelViewMatrix * vec4( p, 1.0 );
            // The player's torch picks out specks straight ahead.
            light += 0.5 * smoothstep( 0.9, 0.99, normalize( v.xyz ).z * -1.0 ) / ( 1.0 + v.z * v.z * 0.12 );
            vLight = light * smoothstep( 0.2, 0.9, -v.z );
            gl_Position = projectionMatrix * v;
            gl_PointSize = uScale * ( 0.006 + seed * 0.009 ) / max( -v.z, 0.3 );
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uDot; uniform float uBoost; varying float vLight;
          void main() {
            gl_FragColor = vec4( vec3( 0.85, 0.95, 1.0 ) * texture2D( uDot, gl_PointCoord ).a * vLight * 0.7 * uBoost, 1.0 );
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    points.frustumCulled = false;
    this.group.add(points);
    return points;
  }

  private makeSteam(from: THREE.Vector3): THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
    const geometry = new THREE.PlaneGeometry(1, 1);
    const seeds = new Float32Array(STEAM * 2);
    for (let i = 0; i < STEAM; i++) seeds.set([i / STEAM, Math.random()], i * 2);
    geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 2));
    const mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uLight: { value: 1 }, uFrom: { value: from }, uNoise: shared.uNoise },
        vertexShader: /* glsl */ `
          attribute vec2 seed; uniform float uTime; uniform vec3 uFrom;
          varying vec2 vUv; varying float vAge; varying float vSeed;
          void main() {
            float age = fract( uTime * 0.23 + seed.x );
            float push = 1.0 - exp( -age * 5.0 );
            vec3 at = uFrom + vec3( -1.05 * push, -0.1 * push + age * age * 1.5, 0.25 * sin( seed.y * 20.0 + age * 3.0 ) * age );
            float turn = seed.y * 6.28 + age * ( seed.y - 0.5 ) * 3.0;
            vec2 corner = mat2( cos( turn ), sin( turn ), -sin( turn ), cos( turn ) ) * position.xy * ( 0.12 + age * 1.5 );
            vUv = uv; vAge = age; vSeed = seed.y;
            vec4 v = viewMatrix * vec4( at, 1.0 );
            v.xy += corner;
            gl_Position = projectionMatrix * v;
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uNoise; uniform float uLight; varying vec2 vUv; varying float vAge; varying float vSeed;
          void main() {
            float r = length( vUv - 0.5 ) * 2.0;
            float smoke = texture2D( uNoise, vUv * 0.35 + vSeed ).r;
            float a = smoothstep( 1.0, 0.1, r ) * smoothstep( 0.25, 0.85, smoke + 0.25 * ( 1.0 - r ) );
            a *= smoothstep( 0.0, 0.06, vAge ) * pow( 1.0 - vAge, 1.8 ) * 0.34;
            gl_FragColor = vec4( vec3( 0.30, 0.35, 0.35 ) * uLight, a );
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
      }),
      STEAM,
    );
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }

  private makeRings(): void {
    for (let i = 0; i < DRIPS; i++) {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x9fb6bb, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      const x = Math.random() * 8.5 - 4.2;
      const z = -(2.2 + Math.random() * 14);
      mesh.position.set(x, 0.012, z);
      this.group.add(mesh);
      this.rings.push({ mesh, x, z, period: 1.6 + Math.random() * 2.6, offset: Math.random() * 5 });
    }
  }

  private updateDrips(dt: number): void {
    const matrix = new THREE.Matrix4();
    this.rings.forEach((r, i) => {
      const t = (this.time + r.offset) % r.period;
      const fallen = 0.5 * 9.8 * t * t;
      const shown = i < this.dripsShown;
      matrix.makeTranslation(r.x, shown && fallen < 4 ? 4 - fallen : -9, r.z);
      this.drops.setMatrixAt(i, matrix);
      const since = t - 0.9;
      if (shown && since >= 0 && since < dt) this.dripped(i, r.x, r.z);
      r.mesh.visible = shown && since > 0 && since < 0.7;
      r.mesh.scale.setScalar(0.03 + since * 0.42);
      r.mesh.material.opacity = 0.22 * (1 - since / 0.7);
    });
    this.drops.instanceMatrix.needsUpdate = true;
  }

  private updateSparks(dt: number): void {
    this.sparkAge += dt;
    const life = 1.7;
    this.sparks.visible = this.streaks.visible = this.sparkAge < life;
    this.sparkGlow.material.opacity = Math.max(0, 1 - this.sparkAge / 0.5) * 0.9;
    if (!this.sparks.visible) return;
    const at = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
    const trail = this.streaks.geometry.attributes.position as THREE.BufferAttribute;
    const speed = this.sparkSpeed;
    for (let i = 0; i < SPARKS; i++) {
      speed[i * 3 + 1]! -= 9.8 * dt;
      let y = at.getY(i) + speed[i * 3 + 1]! * dt;
      if (y < 0.02) {
        y = 0.02;
        speed[i * 3 + 1]! *= -0.35;
        speed[i * 3]! *= 0.6;
        speed[i * 3 + 2]! *= 0.6;
      }
      at.setXYZ(i, at.getX(i) + speed[i * 3]! * dt, y, at.getZ(i) + speed[i * 3 + 2]! * dt);
      trail.setXYZ(i * 2, at.getX(i), y, at.getZ(i));
      trail.setXYZ(i * 2 + 1, at.getX(i) - speed[i * 3]! * 0.035, y - speed[i * 3 + 1]! * 0.035, at.getZ(i) - speed[i * 3 + 2]! * 0.035);
    }
    at.needsUpdate = trail.needsUpdate = true;
    this.sparks.material.opacity = this.streaks.material.opacity = 1 - (this.sparkAge / life) ** 2;
  }
}
