import * as THREE from 'three';
import { SHEET, SIZES, cubeOf, placeOf, toByte } from '../world/reflections';
import { shared } from '../world/shared';

/**
 * Photographs the station from the middle and blurs it, for reflections in metal and glass. The game loads the result
 * from assets/station/reflections.webp. Take it again whenever the look of the station has changed:
 * run `typeshoot.photograph()` in the browser's console, and move the downloaded file there.
 */
export async function photograph(renderer: THREE.WebGLRenderer, scene: THREE.Scene, station: readonly THREE.Object3D[]): Promise<Blob> {
  const photo = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
  const hidden = scene.children.filter((o) => !station.includes(o) && !(o instanceof THREE.Light));
  const camera = new THREE.CubeCamera(0.1, 60, photo);
  camera.position.set(0, 1.9, -7);
  const [levels, visible, before] = [shared.uLevels.value.clone(), hidden.map((o) => o.visible), scene.environment];
  // Without the last photograph in it.
  scene.environment = cubeOf(Array.from({ length: 6 }, () => SIZES.map((size) => new Uint16Array(size * size * 4))));
  shared.uLevels.value.set(1, 0.8, 0.9, 0.6);
  for (const o of hidden) o.visible = false;
  camera.update(renderer, scene);
  hidden.forEach((o, i) => (o.visible = visible[i]!));
  shared.uLevels.value.copy(levels);
  scene.environment = before;
  const blurry = new THREE.PMREMGenerator(renderer);
  const { texture } = blurry.fromCubemap(photo.texture);

  // Reads all six sides of every size back from the graphics card.
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const handle = (renderer.properties.get(texture) as { __webglTexture: WebGLTexture }).__webglTexture;
  const frame = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
  const sheet = new OffscreenCanvas(SHEET.width, SHEET.height);
  const ctx = sheet.getContext('2d')!;
  ctx.fillRect(0, 0, SHEET.width, SHEET.height);
  for (let side = 0; side < 6; side++) {
    SIZES.forEach((size, version) => {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + side, handle, version);
      const pixels = new Float32Array(size * size * 4);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.FLOAT, pixels);
      const { x, y } = placeOf(side, version);
      ctx.putImageData(new ImageData(Uint8ClampedArray.from(pixels, (light, i) => (i % 4 === 3 ? 255 : toByte(light))), size, size), x, y);
    });
  }
  gl.deleteFramebuffer(frame);
  renderer.resetState();
  for (const thing of [photo, texture, blurry]) thing.dispose();
  // At full quality nothing is lost.
  return sheet.convertToBlob({ type: 'image/webp', quality: 1 });
}
