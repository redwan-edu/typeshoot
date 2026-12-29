import * as THREE from 'three';
import { PLAYER } from '../config/tuning';

/** From here to there above the platform, in metres. */
export const BOTTOM = 0.85;
export const TOP = 3.1;
/** Most marks at the same time, including those that are fading out. */
const MOST = 4;

/** A part of the walkway where something is about to come down. */
export interface Danger {
  readonly low: number;
  readonly high: number;
  readonly colour: THREE.Color;
  /** 0 when it is announced, 1 when it lands. */
  readonly charge: number;
}

interface Mark {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  shown: number;
}

/** The visor marks every place on the walkway that you have to leave. */
export class DangerMarks {
  readonly group = new THREE.Group();
  private readonly marks: readonly Mark[];
  private time = 0;

  constructor() {
    const shape = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.marks = Array.from({ length: MOST }, () => {
      const mesh = new THREE.Mesh(shape, makeMaterial());
      mesh.position.set(0, BOTTOM, 0.12);
      mesh.visible = false;
      this.group.add(mesh);
      return { mesh, shown: 0 };
    });
  }

  update(dangers: readonly Danger[], playerX: number, dt: number): void {
    this.time += dt;
    this.marks.forEach((mark, i) => {
      const danger = dangers[i];
      mark.shown += THREE.MathUtils.clamp((danger ? 1 : 0) - mark.shown, -dt * 8, dt * 9);
      const { mesh, shown } = mark;
      mesh.visible = shown > 0.01;
      const values = mesh.material.uniforms;
      values.uShown!.value = shown;
      values.uTime!.value = this.time;
      if (!danger) return;
      const low = Math.max(danger.low, -PLAYER.halfWidth - 0.6);
      const high = Math.min(danger.high, PLAYER.halfWidth + 0.6);
      mesh.position.x = (low + high) / 2;
      mesh.scale.set(high - low, TOP - BOTTOM, 1);
      values.uWidth!.value = high - low;
      values.uColour!.value = danger.colour;
      values.uCharge!.value = danger.charge;
      values.uEscape!.value = escape(danger, playerX);
    });
  }

  clear(): void {
    for (const mark of this.marks) mark.shown = 0;
  }
}

/** Which way to slide: the nearest side with room to stand. 0 when you are already out of it, or when there is no way out. */
export function escape({ low, high }: Pick<Danger, 'low' | 'high'>, x: number): -1 | 0 | 1 {
  if (x <= low || x >= high) return 0;
  const left = low >= -PLAYER.halfWidth ? x - low : Infinity;
  const right = high <= PLAYER.halfWidth ? high - x : Infinity;
  if (left === Infinity && right === Infinity) return 0;
  return left < right ? -1 : 1;
}

function makeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uColour: { value: new THREE.Color() }, uShown: { value: 0 }, uCharge: { value: 0 }, uTime: { value: 0 }, uWidth: { value: 1 }, uEscape: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      void main() { vAt = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColour;
      uniform float uShown, uCharge, uTime, uWidth, uEscape;
      varying vec2 vAt;
      void main() {
        vec2 at = vec2( vAt.x * uWidth, vAt.y * ${(TOP - BOTTOM).toFixed(2)} );
        float edge = min( at.x, uWidth - at.x );
        // A sharp line on both sides, a soft glow inside them, and nothing in the middle to hide the zombies.
        float line = smoothstep( 0.022, 0.006, edge ) + 0.22 * exp( - edge * 16.0 );
        float beat = 0.72 + 0.28 * sin( uTime * ( 9.0 + 16.0 * uCharge ) );
        float scan = 0.85 + 0.15 * sin( at.y * 70.0 - uTime * 9.0 );
        // Arrows that run towards the safe side.
        vec2 row = vec2( at.x * uEscape - uTime * 0.55, at.y - 0.42 );
        float spot = fract( row.x / 0.17 ) * 0.17 - 0.085 + abs( row.y ) * 0.9;
        float arrow = smoothstep( 0.020, 0.010, abs( spot ) ) * smoothstep( 0.075, 0.065, abs( row.y ) ) * abs( uEscape );
        float fade = smoothstep( 0.0, 0.25, vAt.y ) * smoothstep( 1.0, 0.45, vAt.y );
        float glow = ( line * beat * scan + 0.008 * ( 0.3 + uCharge ) ) * fade + arrow * ( 0.16 + 0.2 * uCharge );
        gl_FragColor = vec4( uColour * glow * uShown, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
