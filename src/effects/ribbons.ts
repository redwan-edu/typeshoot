import * as THREE from 'three';

/** Short glowing or dark lines that always face the camera: laser beams, sparks and flying drops. */
export class Ribbons {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly from: THREE.InstancedBufferAttribute;
  private readonly to: THREE.InstancedBufferAttribute;
  /** Red, green, blue, and width in metres. */
  private readonly look: THREE.InstancedBufferAttribute;
  private shown = 0;

  /** `halo` is how much of the glow lies outside the bright middle, 0 to 1. */
  constructor(private readonly most: number, { glowing, halo = 0 }: { glowing: boolean; halo?: number }) {
    const geometry = new THREE.InstancedBufferGeometry();
    // x runs along the line from 0 to 1, y across it from -1 to 1.
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const each = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(most * size), size).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.from = each(3);
    this.to = each(3);
    this.look = each(4);
    geometry.setAttribute('from', this.from);
    geometry.setAttribute('to', this.to);
    geometry.setAttribute('look', this.look);
    geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: glowing ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: { uHalo: { value: halo } },
        vertexShader: /* glsl */ `
          attribute vec3 from, to;
          attribute vec4 look;
          varying vec2 vAt;
          varying float vHalf;
          varying vec3 vColour;
          void main() {
            vec3 a = ( modelViewMatrix * vec4( from, 1.0 ) ).xyz;
            vec3 b = ( modelViewMatrix * vec4( to, 1.0 ) ).xyz;
            vec3 along = b - a;
            float far = max( length( along ), 1e-5 );
            along /= far;
            vec3 across = cross( along, normalize( - ( a + b ) ) );
            // Seen exactly from the end there is no "across", so any direction will do.
            across = dot( across, across ) < 1e-6 ? vec3( 1.0, 0.0, 0.0 ) : normalize( across );
            // Never thinner than about a pixel, or far sparks would flicker.
            float width = max( look.a, - mix( a, b, position.x ).z * 0.0008 );
            vec3 at = mix( a - along * width, b + along * width, position.x ) + across * position.y * width;
            vHalf = 0.5 * far / width;
            vAt = vec2( ( position.x - 0.5 ) * 2.0 * ( vHalf + 1.0 ), position.y );
            vColour = look.rgb;
            gl_Position = projectionMatrix * vec4( at, 1.0 );
          }`,
        fragmentShader: /* glsl */ `
          uniform float uHalo;
          varying vec2 vAt;
          varying float vHalf;
          varying vec3 vColour;
          void main() {
            // Round at both ends, straight in between.
            float away = length( vec2( max( 0.0, abs( vAt.x ) - vHalf ), vAt.y ) );
            ${glowing
              ? `float core = exp( - away * away * mix( 5.0, 170.0, uHalo ) );
            float glow = exp( - away * away * 5.0 ) - 0.0067;
            vec3 light = vColour * mix( core, core + 0.03 * max( glow, 0.0 ), uHalo ) + vec3( core * core * dot( vColour, vec3( 0.12 ) ) );
            gl_FragColor = vec4( light, 1.0 );`
              : `// A round, wet thread: dark at its edges, with a line of light along one side.
            float round = sqrt( max( 0.0, 1.0 - away * away ) );
            float shine = exp( - 40.0 * ( vAt.y - 0.38 ) * ( vAt.y - 0.38 ) ) * round;
            gl_FragColor = vec4( vColour * ( 0.35 + 0.7 * round + 1.0 * shine ), smoothstep( 1.0, 0.6, away ) );`}
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Forgets last frame's lines. */
  begin(): void {
    this.shown = 0;
  }

  add(from: THREE.Vector3, to: THREE.Vector3, r: number, g: number, b: number, width: number): void {
    if (this.shown >= this.most) return;
    const i = this.shown++;
    this.from.setXYZ(i, from.x, from.y, from.z);
    this.to.setXYZ(i, to.x, to.y, to.z);
    this.look.setXYZW(i, r, g, b, width);
  }

  end(): void {
    this.mesh.geometry.instanceCount = this.shown;
    this.mesh.visible = this.shown > 0;
    if (this.shown > 0) this.from.needsUpdate = this.to.needsUpdate = this.look.needsUpdate = true;
  }
}
