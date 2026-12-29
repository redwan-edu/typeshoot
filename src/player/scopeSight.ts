import * as THREE from 'three';

const SIZE = 256;

/** The red mark that floats in the scope: a dot, four fine lines and marks for distance. */
export function reticle(): THREE.MeshBasicMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const draw = canvas.getContext('2d')!;
  draw.fillStyle = '#000';
  draw.fillRect(0, 0, SIZE, SIZE);
  draw.translate(SIZE / 2, SIZE / 2);
  draw.strokeStyle = draw.fillStyle = '#fff';
  draw.lineWidth = 2;
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1]] as const) {
    draw.beginPath();
    draw.moveTo(x * 17, y * 17);
    draw.lineTo(x * 74, y * 74);
    draw.stroke();
  }
  for (let i = 1; i <= 3; i++) {
    const half = 12 - i * 2.5;
    draw.fillRect(-half, 17 + i * 15, half * 2, 1.6);
  }
  draw.globalAlpha = 0.85;
  draw.beginPath();
  draw.arc(0, 0, 30, Math.PI * 1.12, Math.PI * 1.88);
  draw.stroke();
  draw.globalAlpha = 1;
  draw.beginPath();
  draw.arc(0, 0, 3.4, 0, Math.PI * 2);
  draw.fill();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.1, 0.035, 0.018), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
}
