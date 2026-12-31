import * as THREE from 'three';
import { PLAYER } from '../config/tuning';
import type { Area } from '../core/shield';
import { BOTTOM, TOP } from './dangerMarks';

/** Most walls at the same time, including those that are dissolving. */
const MOST = 4;
/** As many lumps can hit one wall. */
const HITS = 4;
/** Metres in front of you, seen from the barricade. Poison bursts on the outside of it. */
export const WALL_AT = 0.12;
/** Height at which it bursts: before your eyes. */
export const BURSTS_AT = 2.08;
/** Seconds until it stands, and until it is gone again. */
const RISES = 0.26;
const FADES = 0.55;
const BLUE = new THREE.Color(0.07, 0.42, 1.75);

interface Hit {
  readonly x: number;
  readonly y: number;
  age: number;
}

interface Wall {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  area: Area;
  /** Seconds since it was raised, and since it began to dissolve. */
  age: number;
  gone: number | null;
  /** What hits it stays on it and runs down. Not so with a lamp. */
  wet: boolean;
  readonly hits: Hit[];
}

/** The blue walls. Poison bursts on them, runs down the outside, and drips off. A lamp bounces off, and shakes them. */
export class ShieldWalls {
  readonly group = new THREE.Group();
  private readonly walls: readonly Wall[];
  private time = 0;

  /** `drip` lets a drop of what is on the wall fall from here, with so much speed. */
  constructor(private readonly drip: (at: THREE.Vector3, speed: THREE.Vector3, amount: number) => void) {
    const shape = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.walls = Array.from({ length: MOST }, () => {
      const mesh = new THREE.Mesh(shape, makeMaterial());
      mesh.position.set(0, BOTTOM, WALL_AT);
      mesh.visible = false;
      this.group.add(mesh);
      return { mesh, area: { low: 0, high: 0 }, age: 0, gone: 0, wet: true, hits: [] };
    });
  }

  /** `colour` is the one of the poison, or null for something hard. `playerX` is where the light spreads from. */
  raise(areas: readonly Area[], colour: THREE.Color | null, playerX: number): void {
    for (const area of areas) {
      // One that is out of sight, or else the one that has been dissolving for the longest.
      const wall = this.walls.reduce((best, w) => ((w.mesh.visible ? (w.gone ?? -1) : 9) > (best.mesh.visible ? (best.gone ?? -1) : 9) ? w : best));
      const { mesh, hits } = wall;
      const [low, high] = [Math.max(area.low, -PLAYER.halfWidth - 0.6), Math.min(area.high, PLAYER.halfWidth + 0.6)];
      Object.assign(wall, { area: { low, high }, age: 0, gone: null, wet: colour !== null });
      hits.length = 0;
      mesh.visible = true;
      mesh.position.x = (low + high) / 2;
      mesh.scale.set(high - low, TOP - BOTTOM, 1);
      const values = mesh.material.uniforms;
      values.uSize!.value.set(high - low, TOP - BOTTOM);
      values.uFrom!.value = wordPlace({ low, high }, playerX) - low;
      values.uWet!.value = colour ? 1 : 0;
      if (colour) values.uPoison!.value.copy(colour);
    }
  }

  /** A lump bursts here, or the lamp strikes. */
  hit(x: number, y: number): void {
    const wall = this.walls.find(({ mesh, gone, area }) => mesh.visible && gone === null && x >= area.low - 0.05 && x <= area.high + 0.05);
    if (!wall) return;
    if (wall.hits.length === HITS) wall.hits.shift();
    wall.hits.push({ x: x - wall.area.low, y: y - BOTTOM, age: 0 });
  }

  /** They have done their work. Whatever still sticks to them falls down. */
  lower(): void {
    for (const wall of this.walls) {
      if (!wall.mesh.visible || wall.gone !== null) continue;
      wall.gone = 0;
      if (!wall.wet) continue;
      for (const { x, y } of wall.hits) {
        for (let i = 0; i < 26; i++) {
          const down = Math.random();
          this.drip(at.set(wall.area.low + x + (Math.random() - 0.5) * (0.5 - 0.3 * down), BOTTOM + y * (1 - down), WALL_AT - 0.02), speed.set(0, -0.3, -0.12), 1);
        }
      }
    }
  }

  update(dt: number): void {
    this.time += dt;
    for (const wall of this.walls) {
      const { mesh, hits } = wall;
      if (!mesh.visible) continue;
      wall.age += dt;
      if (wall.gone !== null && (wall.gone += dt) > FADES) {
        mesh.visible = false;
        continue;
      }
      const values = mesh.material.uniforms;
      values.uTime!.value = this.time;
      values.uRaised!.value = wall.age / RISES;
      values.uGone!.value = (wall.gone ?? 0) / FADES;
      const spots = values.uHits!.value as THREE.Vector3[];
      spots.forEach((spot, i) => {
        const hit = hits[i];
        if (!hit) return void spot.set(0, 0, -1);
        hit.age += dt;
        spot.set(hit.x, hit.y, hit.age);
        // It drips off where the longest runs have come to.
        if (wall.wet && dt > 0 && wall.gone === null && hit.age > 0.12 && Math.random() < dt * 55) {
          const low = Math.max(0, hit.y - 0.2 - Math.random() * 1.9 * hit.age);
          this.drip(at.set(wall.area.low + hit.x + (Math.random() - 0.5) * 0.46, BOTTOM + low, WALL_AT - 0.02), speed.set(0, -0.6, -0.06), 1);
        }
      });
    }
  }

  clear(): void {
    for (const wall of this.walls) wall.mesh.visible = false;
  }
}

/** Where along a mark its word stands: in the middle, or as far in front of you as a long word has room if the mark is wide. */
export function wordPlace({ low, high }: Area, playerX: number): number {
  const [middle, room] = [(low + high) / 2, Math.max(0, (high - low) / 2 - 0.5)];
  return middle + Math.min(room, Math.max(-room, playerX - middle));
}

function makeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    // The blue is light that is added; the poison covers what is behind it.
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uBlue: { value: BLUE }, uPoison: { value: new THREE.Color() }, uSize: { value: new THREE.Vector2(1, 1) }, uFrom: { value: 0 }, uWet: { value: 1 },
      uTime: { value: 0 }, uRaised: { value: 0 }, uGone: { value: 0 }, uHits: { value: Array.from({ length: HITS }, () => new THREE.Vector3(0, 0, -1)) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uBlue, uPoison, uHits[ ${HITS} ];
      uniform vec2 uSize;
      uniform float uFrom, uTime, uRaised, uGone, uWet;
      varying vec2 vAt;
      float chance( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
      float chance( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }

      float cloud( vec2 p ) {
        vec2 c = floor( p ), f = p - c;
        f *= f * ( 3.0 - 2.0 * f );
        return mix( mix( chance( c ), chance( c + vec2( 1.0, 0.0 ) ), f.x ), mix( chance( c + vec2( 0.0, 1.0 ) ), chance( c + 1.0 ), f.x ), f.y );
      }

      // How far from the edge of its hexagon, and which hexagon it is.
      vec3 hexagon( vec2 p ) {
        const vec2 s = vec2( 1.0, 1.7320508 );
        vec4 c = floor( vec4( p, p - vec2( 0.5, 0.8660254 ) ) / s.xyxy ) + 0.5;
        vec4 h = vec4( p - c.xy * s, p - ( c.zw + 0.5 ) * s );
        bool first = dot( h.xy, h.xy ) < dot( h.zw, h.zw );
        vec2 r = abs( first ? h.xy : h.zw );
        return vec3( 0.5 - max( dot( r, s * 0.5 ), r.x ), first ? c.xy : c.zw + 0.5 );
      }

      // How thick the poison is here, 0 to 1.
      float wetAt( vec2 at ) {
        float wet = 0.0;
        for ( int i = 0; i < ${HITS}; i ++ ) {
          float age = uHits[ i ].z;
          vec2 to = at - uHits[ i ].xy;
          if ( age < 0.0 || abs( to.x ) > 0.72 ) continue;
          float own = float( i ) * 7.3 + floor( uHits[ i ].x * 9.0 ) + 1.7;
          // Where it burst: ragged, and it hangs down more and more.
          float burst = 1.0 - exp( - age * 22.0 );
          vec2 p = vec2( to.x, to.y + 0.07 * age + 0.1 * age * age );
          p.y *= p.y > 0.0 ? 1.1 : 1.0 / ( 1.0 + 0.7 * age );
          float field = 1.0 - length( p ) / ( 0.2 * burst + 0.001 ) + 1.1 * ( cloud( p * 8.0 + own ) - 0.5 ) + 0.5 * ( cloud( p * 21.0 - own ) - 0.5 );
          // Lumpy where it is thick.
          wet = max( wet, ( 0.62 * smoothstep( 0.0, 0.55, field ) + 0.38 * smoothstep( 0.15, 0.9, field ) * cloud( p * 15.0 + own * 1.7 ) ) * mix( 1.0, 0.8, min( 1.0, age * 0.8 ) ) );
          // Thin arms reach out of it to all sides.
          float turn = atan( p.y, p.x ) / 6.2831853 * 15.0;
          float arm = floor( turn );
          float grows = chance( arm + own );
          float way = ( arm + 0.3 + 0.4 * chance( arm - own ) ) / 15.0 * 6.2831853;
          vec2 ahead = vec2( cos( way ), sin( way ) );
          float onward = dot( p, ahead );
          float tip = grows < 0.3 ? 0.05 : ( 0.12 + 0.24 * grows * grows ) * burst;
          float slim = mix( 0.034, 0.004, sqrt( clamp( onward / tip, 0.0, 1.0 ) ) );
          float outside = 1.0 - smoothstep( 0.0, 0.3, field );
          wet = max( wet, 0.5 * outside * smoothstep( slim, slim * 0.3, abs( dot( p, vec2( - ahead.y, ahead.x ) ) ) ) * step( 0.0, onward ) * step( onward, tip ) );
          wet = max( wet, 0.6 * outside * smoothstep( 0.011, 0.002, length( p - ahead * tip ) - 0.007 * grows ) );
          // What it flung further away.
          vec2 q = ( to + own ) / 0.085;
          vec2 cell = floor( q );
          float far = length( ( cell + 0.5 ) * 0.085 - own );
          float drop = far < 0.66 && age > far * 0.13 && chance( cell ) > 0.6 ? ( 0.05 + 0.24 * pow( chance( cell + 3.1 ), 3.0 ) ) * ( 1.1 - far ) : 0.0;
          if ( drop > 0.02 ) wet = max( wet, 0.8 * smoothstep( drop, drop * 0.35, length( fract( q ) - 0.5 + ( vec2( chance( cell + 8.0 ), chance( cell + 5.0 ) ) - 0.5 ) * 0.5 ) ) );
          // Runs, each with a heavy drop at its end.
          float column = ( to.x + own ) / 0.05;
          float which = floor( column );
          float luck = chance( which * 1.37 + own );
          float middle = ( which + 0.5 ) * 0.05 - own;
          float room = 0.25 - abs( middle );
          if ( luck > 0.22 && room > 0.0 ) {
            float go = max( 0.0, age - 0.06 - 0.3 * chance( which + 4.4 ) );
            float reach = 0.1 + room * 0.3 + ( 0.2 + 0.9 * luck ) * go + 0.75 * luck * go * go;
            float across = ( fract( column ) - 0.5 ) * 0.05 + sin( at.y * 13.0 + which * 3.0 ) * 0.005;
            float along = clamp( - to.y / reach, 0.0, 1.0 );
            float wide = mix( 0.009, 0.017, chance( which + 9.1 ) ) * min( 1.0, age * 12.0 );
            float run = smoothstep( wide, wide * 0.3, abs( across ) / mix( 0.62, 1.0, along ) ) * step( 0.0, - to.y ) * step( - to.y, reach ) * 0.62;
            float bead = smoothstep( wide * 1.7, wide * 0.5, length( vec2( across, ( to.y + reach ) * 0.55 ) ) ) * step( 0.02, go );
            wet = max( wet, max( run, bead ) );
          }
        }
        return wet;
      }

      void main() {
        vec2 at = vAt * uSize;
        vec3 hex = hexagon( at / 0.17 );
        vec2 centre = hex.yz * vec2( 1.0, 1.7320508 ) * 0.17;
        float own = chance( hex.yz );
        // It spreads from the word at the top, cell by cell, and goes out cell by cell.
        float far = length( ( centre - vec2( uFrom, uSize.y - 0.45 ) ) * vec2( 0.8, 1.0 ) ) / 2.3;
        float lit = uRaised * 1.25 - far - own * 0.14;
        float on = smoothstep( 0.0, 0.05, lit );
        float left = smoothstep( 0.0, 0.12, own * 0.55 + 0.45 * ( 1.0 - vAt.y ) + 0.12 - uGone * 1.15 );
        float fresh = on * exp( - max( 0.0, lit ) * 7.0 );
        float dying = left * smoothstep( 0.0, 0.15, uGone ) * ( 1.0 - smoothstep( 0.1, 0.5, own * 0.55 + 0.45 * ( 1.0 - vAt.y ) + 0.12 - uGone * 1.15 ) );

        float edge = min( min( at.x, uSize.x - at.x ), min( at.y, uSize.y - at.y ) );
        float grid = smoothstep( 0.045, 0.012, hex.x );
        float rim = smoothstep( 0.024, 0.008, edge ) + 0.34 * exp( - edge * 9.0 );
        float flow = 0.75 + 0.25 * sin( at.y * 5.0 - uTime * 3.4 + sin( at.x * 3.0 + uTime ) * 1.6 );
        float scan = 0.92 + 0.08 * sin( at.y * 160.0 + uTime * 16.0 );
        float glow = ( 0.008 + 0.038 * grid + 0.01 * own * own + rim * 0.42 ) * flow * scan + fresh * ( 0.07 + 0.3 * grid ) + dying * ( 0.05 + 0.22 * grid );
        // Rings run through it from where it was hit.
        for ( int i = 0; i < ${HITS}; i ++ ) {
          float age = uHits[ i ].z;
          if ( age < 0.0 || age > 0.9 ) continue;
          float d = length( centre - uHits[ i ].xy );
          float ring = exp( - pow( ( d - age * 3.1 ) * 5.5, 2.0 ) ) * exp( - age * 3.6 );
          // Something heavy shakes all of it.
          glow += ( ring * ( 0.05 + 0.26 * grid ) + 0.16 * exp( - d * 6.0 ) * exp( - age * 9.0 ) ) * mix( 2.6, 1.0, uWet );
        }
        glow *= on * left;

        float wet = uWet > 0.0 ? wetAt( at ) * on * smoothstep( 0.55, 0.0, uGone ) : 0.0;
        // Its own bumps catch the light from above, and the blue behind it shines through the thin rim.
        vec2 slope = vec2( dFdx( wet ), dFdy( wet ) ) / max( 1e-4, fwidth( at.y ) ) * 0.026;
        vec3 bump = normalize( vec3( - slope, 1.0 ) );
        float shine = pow( max( 0.0, dot( bump, normalize( vec3( 0.2, 0.75, 0.62 ) ) ) ), 60.0 ) + 0.16 * pow( max( 0.0, dot( bump, normalize( vec3( - 0.3, 0.8, 0.4 ) ) ) ), 8.0 );
        float cover = smoothstep( 0.06, 0.24, wet );
        // Thin at its rim, where light comes through it, and dark where it is thick.
        vec3 liquid = uPoison * mix( 2.2, 0.8, smoothstep( 0.1, 0.9, wet ) ) * max( 0.25, 0.8 + 1.1 * bump.y ) + uBlue * 0.03 * ( 1.0 - bump.z ) + vec3( 0.8, 0.9, 1.0 ) * shine * 0.42;
        float alpha = cover * mix( 0.72, 0.96, smoothstep( 0.1, 0.6, wet ) );
        vec3 light = mix( uBlue, vec3( 0.7, 1.05, 1.9 ), clamp( glow * 0.9, 0.0, 0.7 ) ) * glow;
        // A hint of darkness behind the blue, so it also shows in front of bright tiles.
        float veil = 0.16 * on * left;
        gl_FragColor = vec4( liquid * alpha + light * ( 1.0 - alpha * 0.86 ), max( alpha, veil ) );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const at = new THREE.Vector3();
const speed = new THREE.Vector3();
