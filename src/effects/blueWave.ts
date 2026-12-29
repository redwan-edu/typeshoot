import * as THREE from 'three';
import { EXPRESS, PLATFORM, TRACK } from '../config/tuning';
import { shared } from '../world/shared';
import { Ribbons } from './ribbons';

/** Metres of light behind the nose of the train, and ahead of it. */
const LONG = EXPRESS.carriages * EXPRESS.long + 9;
const AHEAD = 7;
/** The light lies around a carriage at this distance, from its wheels to over its roof. */
const OUT = 0.13;
const [LOW, HIGH] = [-0.35, 3.0];
/** The colour of the wave, and of the white-hot lightning in it. */
const COLD = 'vec3( 0.10, 0.44, 0.60 )';
const HOT = 'vec3( 0.30, 0.86, 1.0 )';

const NOISES = /* glsl */ `
  uniform sampler2D uNoise;
  uniform float uAge, uSeed, uBright;
  // Thin jagged lines that crawl over a surface. Each lives for a moment, and then another one flashes up elsewhere.
  float veins( vec2 at, float sharp ) {
    float a = texture2D( uNoise, at + vec2( - uAge * 0.31, uSeed ), 1.5 ).r * 0.70 + texture2D( uNoise, at * 2.7 + vec2( uAge * 0.23, uSeed * 3.0 ), 1.5 ).g * 0.25 + texture2D( uNoise, at * 7.1 - vec2( uAge * 0.5, 0.0 ), 1.0 ).b * 0.05;
    float line = 1.0 - abs( 2.0 * a - 1.0 );
    float lives = smoothstep( 0.48, 0.66, texture2D( uNoise, at * 0.6 + vec2( uAge * 0.9, uAge * 0.37 ) ).b );
    return ( pow( line, sharp ) + 0.35 * pow( line, sharp * 0.22 ) ) * lives;
  }
`;

/** One flash of lightning: a jagged way from the train to something beside the track. */
interface Bolt {
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  readonly path: readonly THREE.Vector3[];
  /** It starts on the train, and is dragged along with it. */
  readonly behind: number;
  left: number;
  readonly lasts: number;
  next: number;
  readonly bright: number;
}

/**
 * The wave of blue electric light that comes with the train on the free track. It lies around every carriage like a second skin, blazes up in
 * ragged crests along the roof, flutters more and more towards the end, and rolls ahead of the nose like the
 * wave in front of a ship. Lightning jumps from it to the platform, the columns and the ceiling.
 */
export class BlueWave {
  readonly group = new THREE.Group();
  /** Less bright, and without the lightning, for players who can't bear flashing. */
  gentle = false;
  /** Lightning that is drawn at the same time. */
  private most = 9;
  /** The crests on the middle and on the far side of the roof, which slow computers leave out. */
  private readonly extra: readonly THREE.Mesh[];
  private readonly body = new THREE.Group();
  private readonly bolts = new Ribbons(600, { glowing: true, halo: 0.75 });
  private readonly live: Bolt[] = [];
  private readonly look = { ...shared, uAge: { value: 0 }, uSeed: { value: 0 }, uBright: { value: 1 }, uFront: { value: 0 } };
  private nextBolt = 0;
  private running = false;

  constructor(private readonly random: () => number = Math.random) {
    this.body.position.x = TRACK.free;
    this.extra = [this.crest(0.55, 0.8, 0.1), this.crest(-0.7, 0.65, -0.2)];
    this.body.add(this.sheath(), this.crest(1.42, 1, 0.42), ...this.extra, this.skirt(), this.bow(), this.glare());
    this.group.add(this.body, this.bolts.mesh);
    for (const mesh of this.body.children) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
    }
    this.bolts.mesh.renderOrder = 5;
    this.group.visible = false;
  }

  /** Everything there is, or only what matters most. */
  set rich(rich: boolean) {
    this.most = rich ? 9 : 4;
    for (const mesh of this.extra) mesh.visible = rich;
  }

  /** `vertex` moves `at`. `fragment` fills in `light`. Both know `back`: metres behind the nose. */
  private material(vertex: string, fragment: string): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: this.look,
      vertexShader: /* glsl */ `
        uniform sampler2D uNoise;
        uniform float uAge, uSeed;
        varying vec3 vAt, vPlace, vFacing;
        varying vec2 vOn;
        void main() {
          vec3 at = position;
          vec3 facing = normal;
          float back = at.z;
          vOn = uv;
          ${vertex}
          vAt = at;
          vec4 place = modelMatrix * vec4( at, 1.0 );
          vPlace = place.xyz;
          vFacing = facing;
          gl_Position = projectionMatrix * viewMatrix * place;
        }`,
      fragmentShader: /* glsl */ `
        ${NOISES}
        varying vec3 vAt, vPlace, vFacing;
        varying vec2 vOn;
        void main() {
          float back = vAt.z;
          vec3 light = vec3( 0.0 );
          vec3 eye = cameraPosition - vPlace;
          float far = length( eye );
          // 0 where you look straight at it, 1 where you look along it.
          float rim = 1.0 - abs( dot( normalize( vFacing ), eye / far ) );
          ${fragment}
          light *= uBright * exp( - far * far * 0.00042 ) * smoothstep( 0.2, 1.4, far );
          gl_FragColor = vec4( light, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }

  /** The skin of light around the carriages. */
  private sheath(): THREE.Mesh {
    // Up one side, over the roof, and down the other.
    const wide = EXPRESS.half + OUT;
    const outline: [number, number][] = [];
    const sides = 9;
    for (let i = 0; i <= sides; i++) outline.push([wide, LOW + ((HIGH - 0.55 - LOW) * i) / sides]);
    for (let i = 1; i < 10; i++) {
      const angle = (Math.PI * i) / 10;
      outline.push([Math.cos(angle) * wide, HIGH - 0.55 + Math.sin(angle) * 0.66]);
    }
    for (let i = 0; i <= 3; i++) outline.push([-wide, HIGH - 0.55 - ((HIGH - 0.55 - LOW) * i) / 3]);
    const geometry = tube(outline, 0, LONG, 190);
    return new THREE.Mesh(geometry, this.material(/* glsl */ `
      // It ripples, and flutters more and more towards the end.
      float loose = smoothstep( 4.0, ${LONG.toFixed(1)}, back );
      float a = textureLod( uNoise, vec2( back * 0.043 - uAge * 0.55, uv.x * 0.55 + uSeed ), 2.0 ).r;
      float b = textureLod( uNoise, vec2( back * 0.13 - uAge * 0.95, uv.x * 1.3 ), 2.0 ).g;
      float swell = ( a * 0.65 + b * 0.35 - 0.36 ) * mix( 0.55, 2.1, loose );
      at += normal * max( - 0.05, swell ) * smoothstep( 0.0, 1.5, back );
      at.y += ( textureLod( uNoise, vec2( back * 0.03 + uAge * 0.6, 0.3 ), 3.0 ).g - 0.5 ) * loose * 0.8 * step( 1.0, position.y );
      facing = normalize( normal + vec3( 0.0, 0.0, ( a - b ) * 1.4 ) );
    `, /* glsl */ `
      float high = vAt.y;
      float smoke = texture2D( uNoise, vec2( back * 0.035 - uAge * 0.62, high * 0.16 + uSeed ) ).r * 0.6 + texture2D( uNoise, vec2( back * 0.11 - uAge * 1.1, high * 0.4 + uSeed ) ).g * 0.4;
      // Streaks that are torn off by its speed.
      float streaks = texture2D( uNoise, vec2( back * 0.012 - uAge * 0.4, high * 0.9 + uSeed ) ).b;
      float side = step( 0.5, abs( vFacing.x ) );
      // The passengers can still be seen.
      float panes = smoothstep( 0.70, 0.86, high ) * smoothstep( 2.16, 2.0, high ) * side;
      light += ${COLD} * ( 0.05 + 0.62 * smoke * smoke ) * ( 1.0 - 0.72 * panes ) * ( 0.3 + 0.9 * streaks );
      // Two bright lines run along its side and swing like ropes, and one runs along the gutter.
      for ( float i = 0.0; i < 3.0; i ++ ) {
        float swing = textureLod( uNoise, vec2( back * 0.021 - uAge * 0.22, i * 0.37 + uSeed ), 3.0 ).r * 0.75 + textureLod( uNoise, vec2( back * 0.062 - uAge * 0.5, i * 0.21 ), 3.0 ).g * 0.25 - 0.5;
        float off = abs( high - ( i < 0.5 ? 0.62 : i < 1.5 ? 0.30 : 2.36 ) - swing * ( 0.7 + 0.016 * back ) );
        light += ${COLD} * ( smoothstep( 0.032, 0.0, off ) * 0.95 + 0.012 / ( off * off * 60.0 + 0.05 ) ) * ( 0.25 + 0.9 * smoke ) * side;
      }
      // Lightning crawls over all of it.
      float crawl = veins( vec2( back * 0.075, high * 0.17 + vAt.x * 0.1 ), 34.0 );
      light += mix( ${COLD}, ${HOT}, 0.6 ) * crawl * ( 1.0 - 0.75 * panes ) * 0.6;
      // Along the edge of the roof it blazes.
      light += mix( ${COLD}, ${HOT}, 0.25 ) * smoothstep( 2.35, 3.0, high ) * ( 0.03 + 0.2 * smoke );
      light += ${COLD} * pow( rim, 3.5 ) * ( 0.05 + 0.32 * smoke ) * ( 1.0 - 0.7 * panes );
      // It doesn't end all at once, but frays.
      light *= smoothstep( ${LONG.toFixed(1)}, ${(LONG - 22).toFixed(1)}, back + ( smoke - 0.5 ) * 20.0 ) * smoothstep( - 0.2, 0.6, back );
    `));
  }

  /** A ragged crest of light on the roof, like the top of a breaking wave. */
  private crest(x: number, tall: number, leans: number): THREE.Mesh {
    const geometry = new THREE.PlaneGeometry(LONG, 1, 300, 5).rotateY(-Math.PI / 2).translate(x, 0.5, LONG / 2);
    return new THREE.Mesh(geometry, this.material(/* glsl */ `
      float up = uv.y;
      float loose = smoothstep( 2.0, ${LONG.toFixed(1)}, back );
      // Steep on the side it comes from and drawn out behind, in many sizes at once.
      float a = textureLod( uNoise, vec2( back * 0.037 - uAge * 0.5 + ${x.toFixed(2)}, uSeed ), 1.0 ).r;
      float b = textureLod( uNoise, vec2( back * 0.12 - uAge * 0.85, uSeed + ${x.toFixed(2)} ), 1.0 ).g;
      float c = textureLod( uNoise, vec2( back * 0.26 - uAge * 1.2, ${x.toFixed(2)} ), 2.0 ).b;
      float ridge = smoothstep( 0.30, 0.78, a * 0.55 + b * 0.30 + c * 0.15 );
      float high = ( 0.08 + 0.62 * ridge * ridge + 0.30 * abs( 2.0 * c - 1.0 ) ) * ${tall.toFixed(2)} * mix( 0.7, 1.45, loose ) * smoothstep( - 0.5, 2.5, back );
      at.y = ${(HIGH - 0.42).toFixed(2)} + ${(x > 1 ? 0 : 0.42).toFixed(2)} + up * high;
      at.x += up * high * ${leans.toFixed(2)} + ( a - 0.5 ) * loose * 0.8;
      at.z += up * high * 0.9;
      vOn = vec2( high, up );
      facing = vec3( 1.0, 0.0, 0.0 );
    `, /* glsl */ `
      float up = vOn.y;
      float smoke = texture2D( uNoise, vec2( back * 0.09 - uAge * 0.9, up * 0.35 + uSeed ) ).r;
      float fine = texture2D( uNoise, vec2( back * 0.33 - uAge * 1.5, up * 0.22 ) ).g;
      float edge = smoothstep( 0.72, 0.98, up ) * smoothstep( 1.0, 0.985, up );
      light += mix( ${COLD}, ${HOT}, 0.08 ) * ( 1.0 - up * 0.45 ) * ( 0.025 + 0.32 * smoke * fine );
      light += mix( ${COLD}, ${HOT}, 0.6 ) * edge * ( 0.08 + 0.42 * fine );
      light += ${HOT} * veins( vec2( back * 0.12, up * 0.2 ), 30.0 ) * 0.24;
      light *= smoothstep( ${LONG.toFixed(1)}, ${(LONG - 18).toFixed(1)}, back ) * smoothstep( 0.0, 1.6, back );
    `));
  }

  /** It washes over the edge of the platform, and runs out over the tiles in fine lightning. */
  private skirt(): THREE.Mesh {
    const wide = 3.4;
    const geometry = new THREE.PlaneGeometry(wide, LONG + AHEAD, 1, 60).rotateX(-Math.PI / 2).translate(PLATFORM.left - TRACK.free + wide / 2, 0.02, (LONG - AHEAD) / 2);
    return new THREE.Mesh(geometry, this.material('', /* glsl */ `
      float out2 = vOn.x;
      // The first metres of it run ahead like a breaker on a beach.
      float reach = 0.34 + 0.55 * texture2D( uNoise, vec2( back * 0.05 - uAge * 0.35, uSeed ) ).r + 0.25 * exp( - pow( ( back + 2.0 ) * 0.22, 2.0 ) );
      float there = smoothstep( reach, reach * 0.35, out2 );
      float foam = smoothstep( 0.075, 0.0, abs( out2 - reach * 0.8 - 0.05 * texture2D( uNoise, vec2( back * 0.3, uAge * 0.4 ) ).g ) );
      light += mix( ${COLD}, ${HOT}, 0.45 ) * veins( vPlace.xz * vec2( 0.16, 0.11 ), 26.0 ) * there * 0.8;
      light += ${COLD} * ( foam * 0.22 + 0.07 * there ) * ( 0.3 + texture2D( uNoise, vPlace.xz * 0.23 ).r );
      light *= smoothstep( - ${AHEAD.toFixed(1)}, - 1.0, back ) * smoothstep( ${LONG.toFixed(1)}, ${(LONG - 16).toFixed(1)}, back );
    `));
  }

  /** What rolls ahead of the nose: thin and blinding in front, and drawn out around the first carriage. */
  private bow(): THREE.Mesh {
    const geometry = new THREE.CylinderGeometry(1, 1, 1, 40, 26, true).rotateX(Math.PI / 2);
    return new THREE.Mesh(geometry, this.material(/* glsl */ `
      // 0 at its tip, 1 where it ends.
      float s = position.z + 0.5;
      vec2 around = normalize( position.xy );
      float a = textureLod( uNoise, vec2( atan( around.y, around.x ) * 0.32 + uSeed, s * 0.7 - uAge * 0.6 ), 1.0 ).r;
      float wide = pow( s, 0.52 ) * ( 1.0 + ( a - 0.5 ) * ( 0.35 + 0.8 * s ) );
      at = vec3( around.x * 2.05 * wide, 1.25 + around.y * 2.15 * wide, - ${(AHEAD - 2.4).toFixed(1)} + 13.0 * s * s );
      at.y = max( at.y, ${TRACK.water.toFixed(2)} );
      vOn = vec2( atan( around.y, around.x ) * 0.159, s );
      facing = normalize( vec3( around, - 1.4 * ( 1.0 - s ) ) );
    `, /* glsl */ `
      float s = vOn.y;
      float smoke = texture2D( uNoise, vec2( vOn.x * 2.0 + uSeed, s * 0.9 - uAge * 0.8 ) ).r;
      float rays = texture2D( uNoise, vec2( vOn.x * 5.0, s * 0.16 - uAge * 0.5 ) ).g;
      float fades = pow( 1.0 - s, 1.25 );
      light += mix( ${COLD}, ${HOT}, 0.4 * fades ) * ( 0.004 + 0.30 * smoke * smoke * rays + 0.16 * pow( rim, 4.0 ) ) * fades;
      light += ${HOT} * veins( vec2( vOn.x * 2.0, s * 0.42 ), 26.0 ) * 0.5 * smoothstep( 1.0, 0.55, s );
      light += ${HOT} * exp( - s * 26.0 ) * 0.08;
    `));
  }

  /** The glare around the nose that you see from afar, before anything else of it. */
  private glare(): THREE.Mesh {
    return new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.material(/* glsl */ `
      vec4 middle = viewMatrix * modelMatrix * vec4( 0.0, 1.3, - 0.6, 1.0 );
      vec3 right = vec3( viewMatrix[ 0 ].x, viewMatrix[ 1 ].x, viewMatrix[ 2 ].x );
      vec3 upwards = vec3( viewMatrix[ 0 ].y, viewMatrix[ 1 ].y, viewMatrix[ 2 ].y );
      at = vec3( 0.0, 1.3, - 0.6 ) + right * position.x * 15.0 + upwards * position.y * 9.0;
    `, /* glsl */ `
      vec2 off = ( vOn - 0.5 ) * vec2( 15.0, 9.0 );
      float out2 = dot( off, off );
      float edge = smoothstep( 0.5, 0.2, abs( vOn.x - 0.5 ) ) * smoothstep( 0.5, 0.2, abs( vOn.y - 0.5 ) );
      light = ( ${COLD} * 0.34 * exp( - out2 * 0.16 ) + ${HOT} * 0.22 * exp( - out2 * 0.9 ) + ${HOT} * 0.12 * exp( - off.y * off.y * 9.0 - abs( off.x ) * 0.42 ) ) * edge;
    `));
  }

  /** `nose` is where the front of the train is along the track, or null if there is none. `dt` is the world's time, and `from` your own place. `body` is somebody it has struck. */
  update(dt: number, nose: number | null, from: number, body: THREE.Vector3 | null): void {
    const { group, look } = this;
    group.visible = nose !== null && nose - AHEAD < from;
    if (nose === null) {
      this.running = false;
      this.live.length = 0;
      return;
    }
    if (!this.running) {
      this.running = true;
      look.uAge.value = 0;
      look.uSeed.value = this.random();
    }
    look.uAge.value += dt;
    look.uBright.value = this.gentle ? 0.4 : 1;
    this.body.position.z = nose;
    this.strike(dt, nose, from, body);
  }

  private strike(dt: number, nose: number, from: number, body: THREE.Vector3 | null): void {
    const { live, bolts, random } = this;
    this.nextBolt -= dt;
    // Never more than a few metres behind you, and none where the fog hides it.
    const [first, last] = [Math.max(nose - 2, -30), Math.min(from - 2.2, nose + LONG - 10)];
    if (!this.gentle && last > first) for (; this.nextBolt <= 0 && live.length < this.most; this.nextBolt += 0.012 + 0.03 * random()) {
      const at = body && random() < 0.42 ? body.z + (random() - 0.5) * 1.6 : first + (last - first) * random() ** 0.8;
      this.throwBolt(Math.max(first, at), nose, body && Math.abs(at - body.z) < 0.9 ? body : null);
    }
    this.nextBolt = Math.max(this.nextBolt, -0.02);
    bolts.begin();
    for (const bolt of live) {
      bolt.left -= dt;
      bolt.next -= dt;
      if (bolt.left <= 0) continue;
      bolt.from.z = nose + bolt.behind;
      if (bolt.next <= 0) {
        bolt.next = 0.028;
        this.bend(bolt);
      }
      const age = 1 - bolt.left / bolt.lasts;
      const bright = bolt.bright * Math.min(1, age * 8) * (1 - age) ** 0.7;
      const parts = bolt.path.length - 1;
      for (let i = 0; i < parts; i++) {
        const thin = 1 - (0.55 * i) / parts;
        bolts.add(bolt.path[i]!, bolt.path[i + 1]!, 1.5 * bright, 6.4 * bright, 9.5 * bright, 0.055 * thin);
        bolts.add(bolt.path[i]!, bolt.path[i + 1]!, 5 * bright, 8 * bright, 9 * bright, 0.011 * thin);
      }
    }
    bolts.end();
    for (let i = live.length - 1; i >= 0; i--) if (live[i]!.left <= 0) live.splice(i, 1);
  }

  /** From the side or the roof of the train to whatever is close to it. */
  private throwBolt(z: number, nose: number, body: THREE.Vector3 | null): void {
    const { random } = this;
    const any = (low: number, high: number) => low + (high - low) * random();
    const side = TRACK.free + EXPRESS.half + OUT;
    const from = new THREE.Vector3(side, any(0.3, 2.5), z);
    const to = new THREE.Vector3();
    const dice = random();
    if (body) to.set(body.x + any(-0.2, 0.3), Math.max(0.1, body.y + any(-0.9, 0.7)), body.z + any(-0.5, 0.5));
    else if (dice < 0.44) to.set(any(PLATFORM.left, PLATFORM.left + 0.9), 0.03, z + any(-1.6, 1.6));
    else if (dice < 0.62) to.set(any(-4.4, -2.9), 0.03, z + any(-1.2, 1.2));
    else if (dice < 0.84) {
      from.set(TRACK.free + any(0.2, 1.4), HIGH - 0.05, z);
      to.set(from.x + any(-0.8, 2.2), 4.2, z + any(-1.4, 1.4));
    } else {
      // Along its own side.
      from.y = any(0.2, 0.9);
      to.set(side + 0.05, any(1.9, 2.7), z + any(-2.4, 2.4));
    }
    // A column that is close by catches it.
    const column = [-9, -18].find((at) => Math.abs(at - z) < 1.5);
    if (!body && column !== undefined && random() < 0.6) to.set(-2.76, any(0.4, 3), column + any(-0.3, 0.3));
    const lasts = any(0.06, 0.15);
    const bolt: Bolt = { from, to, path: Array.from({ length: 13 }, () => new THREE.Vector3()), behind: from.z - nose, left: lasts, lasts, next: 0, bright: any(0.55, 1.15) };
    this.live.push(bolt);
  }

  /** Finds a new way through the air: rough first, and finer and finer. */
  private bend({ from, to, path }: Bolt): void {
    const { random } = this;
    const last = path.length - 1;
    const long = from.distanceTo(to);
    path.forEach((at, i) => at.lerpVectors(from, to, i / last));
    for (let size = 6, wild = 0.17 * long; size >= 1; size = Math.floor(size / 2), wild *= 0.55) {
      for (let i = size; i < last; i += size * 2) {
        const off = kink.set(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(wild * 1.7);
        for (let k = i - size + 1; k < i + size && k < last; k++) path[k]!.addScaledVector(off, 1 - Math.abs(k - i) / size);
      }
    }
  }

  clear(): void {
    this.live.length = 0;
    this.running = false;
    this.group.visible = false;
  }
}

/** A long tube with this outline. Its uv runs around it and along it. */
function tube(outline: readonly (readonly [number, number])[], from: number, to: number, parts: number): THREE.BufferGeometry {
  const [at, uv, normal, index]: [number[], number[], number[], number[]] = [[], [], [], []];
  const n = outline.length;
  for (let j = 0; j <= parts; j++) {
    const z = from + ((to - from) * j) / parts;
    outline.forEach(([x, y], i) => {
      const [before, after] = [outline[Math.max(0, i - 1)]!, outline[Math.min(n - 1, i + 1)]!];
      const [dx, dy] = [after[0] - before[0], after[1] - before[1]];
      const size = Math.hypot(dx, dy) || 1;
      at.push(x, y, z);
      uv.push(i / (n - 1), j / parts);
      normal.push(dy / size, -dx / size, 0);
      if (i + 1 < n && j < parts) {
        const a = j * n + i;
        index.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
      }
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setIndex(index);
  return geometry;
}

const kink = new THREE.Vector3();
