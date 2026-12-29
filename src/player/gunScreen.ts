import * as THREE from 'three';

const WIDTH = 384;
const HEIGHT = 192;
/** Everything below is laid out for a screen this wide, then scaled to fit. */
const LAYOUT = 512;

/** The small display on the side of the rifle. It shows the letters left in the current word. */
export class GunScreen {
  readonly material: THREE.MeshBasicMaterial;
  private readonly texture: THREE.CanvasTexture;
  private readonly draw: CanvasRenderingContext2D;
  private shown = '';

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    // Kept in ordinary memory: copying a canvas off the graphics card on every letter causes stutters.
    this.draw = canvas.getContext('2d', { willReadFrequently: true })!;
    this.draw.scale(WIDTH / LAYOUT, WIDTH / LAYOUT);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, side: THREE.DoubleSide });
    this.show('', 0, '#5df2ff', false);
  }

  /** `error` turns it red for a moment after a typo. `idle` is what it says while there is no word. */
  show(word: string, typed: number, colour: string, error: boolean, idle = 'READY'): void {
    const key = `${word}:${typed}:${colour}:${error}:${idle}`;
    if (key === this.shown) return;
    this.shown = key;
    const { draw } = this;
    const ink = error ? '#ff5a48' : colour;
    draw.fillStyle = error ? '#2a0503' : '#04100f';
    draw.fillRect(0, 0, LAYOUT, LAYOUT / 2);
    draw.fillStyle = ink;
    draw.textBaseline = 'alphabetic';
    if (word) {
      const left = word.slice(typed);
      draw.textAlign = 'left';
      draw.font = '700 158px Bahnschrift, "Arial Narrow", sans-serif';
      draw.fillText(`${left.length}`, 24, 146);
      const start = 220;
      const size = Math.min(84, (LAYOUT - start - 20) / (left.length * 0.6));
      draw.font = `700 ${size}px Consolas, Menlo, monospace`;
      draw.fillText(left, start, 122);
      const cell = (LAYOUT - 48) / word.length;
      for (let i = 0; i < word.length; i++) {
        draw.globalAlpha = i < typed ? 0.18 : 1;
        draw.fillRect(24 + i * cell, 184, cell - 6, 40);
      }
      draw.globalAlpha = 1;
    } else {
      draw.textAlign = 'center';
      draw.font = '700 92px Bahnschrift, "Arial Narrow", sans-serif';
      draw.fillText(error ? 'NO MATCH' : idle, LAYOUT / 2, 160);
    }
    draw.fillStyle = 'rgb(0 0 0 / 0.28)';
    for (let y = 0; y < LAYOUT / 2; y += 6) draw.fillRect(0, y, LAYOUT, 2);
    this.texture.needsUpdate = true;
  }
}
