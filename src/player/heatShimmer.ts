import * as THREE from 'three';
import type { Drawing } from '../world/preparing';

/** Makes the air above the gun's vents waver, by bending a small copy of the finished picture. */
export class HeatShimmer {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private copy: THREE.FramebufferTexture | null = null;
  private readonly buffer = new THREE.Vector2();

  constructor(noise: THREE.Texture) {
    this.quad = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0),
      new THREE.ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        transparent: true,
        toneMapped: false,
        uniforms: { uPicture: { value: null }, uNoise: { value: noise }, uTime: { value: 0 }, uHeat: { value: 0 } },
        vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
        // The picture is already tone mapped and ready for the screen, so it is passed on unchanged.
        fragmentShader: /* glsl */ `
          uniform sampler2D uPicture;
          uniform sampler2D uNoise;
          uniform float uTime;
          uniform float uHeat;
          varying vec2 at;
          void main() {
            vec2 sides = smoothstep( vec2( 0.0 ), vec2( 0.3 ), at ) * smoothstep( vec2( 1.0 ), vec2( 0.55 ), at );
            float strength = sides.x * sides.y * uHeat;
            vec2 rise = at * vec2( 0.16, 0.09 ) - vec2( 0.0, uTime * 0.21 );
            vec2 bend = vec2( texture2D( uNoise, rise ).r, texture2D( uNoise, rise + 0.43 ).r ) - 0.5;
            gl_FragColor = vec4( texture2D( uPicture, at + bend * strength * vec2( 0.11, 0.07 ) ).rgb, smoothstep( 0.0, 0.15, strength ) );
          }`,
      }),
    );
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  get drawing(): Drawing {
    return { what: this.quad, camera: this.camera, scene: this.scene };
  }

  /** `centre` is in window coordinates from -1 to 1. `size` is a share of the window's height. */
  render(renderer: THREE.WebGLRenderer, centre: THREE.Vector3, size: number, heat: number, dt: number): void {
    const { uniforms } = this.quad.material;
    uniforms.uTime!.value += dt;
    if (heat < 0.05) return;
    renderer.getDrawingBufferSize(this.buffer);
    const side = Math.round(this.buffer.y * size);
    if (this.copy?.image.width !== side) {
      this.copy?.dispose();
      this.copy = new THREE.FramebufferTexture(side, side);
      this.copy.minFilter = this.copy.magFilter = THREE.LinearFilter;
      uniforms.uPicture!.value = this.copy;
    }
    const x = Math.round(((centre.x + 1) / 2) * this.buffer.x - side / 2);
    const y = Math.round(((centre.y + 1) / 2) * this.buffer.y - side * 0.3);
    if (x < 0 || y < 0 || x + side > this.buffer.x || y + side > this.buffer.y) return;
    renderer.copyFramebufferToTexture(this.copy, new THREE.Vector2(x, y));
    uniforms.uHeat!.value = heat;
    this.quad.position.set(x / this.buffer.x, y / this.buffer.y, 0);
    this.quad.scale.set(side / this.buffer.x, side / this.buffer.y, 1);
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.render(this.scene, this.camera);
    renderer.autoClear = autoClear;
  }
}
