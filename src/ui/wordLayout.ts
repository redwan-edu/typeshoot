export interface WordBox {
  /** Centre of the word on screen, in pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A part of the display that no word may hide behind, in pixels. */
export interface Panel {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Smallest size of a forehead word, in pixels on a 900 pixel high window. */
const SMALLEST = 18;
const LARGEST = 34;

/** Letter size for a zombie `distance` metres from the player's eye. */
export function wordSize(distance: number, windowHeight: number, textSize: number): number {
  const screen = Math.min(1.8, Math.max(0.9, windowHeight / 900));
  return Math.round(Math.min(LARGEST, Math.max(SMALLEST, 230 / distance)) * screen * textSize);
}

/**
 * Keeps words inside the window and out from behind the display, and moves later ones up until none overlap. Give the
 * most important first.
 */
export function spreadWords(boxes: WordBox[], windowWidth: number, windowHeight: number, panels: readonly Panel[] = [], margin = 8): void {
  const placed: WordBox[] = [];
  for (const box of boxes) {
    const clamp = (value: number, half: number, size: number) => Math.min(size - half - margin, Math.max(half + margin, value));
    box.x = clamp(box.x, box.width / 2, windowWidth);
    box.y = clamp(box.y, box.height / 2, windowHeight);
    const hit = (y: number) =>
      placed.find((p) => Math.abs(box.x - p.x) < (box.width + p.width) / 2 && Math.abs(y - p.y) < (box.height + p.height) / 2);
    const slide = (direction: number): number => {
      let y = box.y;
      for (let p = hit(y); p; p = hit(y)) y = p.y + direction * ((box.height + p.height) / 2 + 1);
      return y;
    };
    // Moving away from one thing can end behind another, so look again a few times.
    for (let tries = 0; tries < 4; tries++) {
      for (const panel of panels) stepOut(box, panel, windowWidth);
      const up = slide(-1);
      // With no room left above, go below instead.
      const y = up >= box.height / 2 + margin ? up : slide(1);
      if (y === box.y) break;
      box.y = y;
    }
    placed.push(box);
  }
}

/** Panels stand at the edges: a word moves to the middle from those at the sides, and up from those at the bottom. */
function stepOut(box: WordBox, { left, top, right, bottom }: Panel, windowWidth: number): void {
  const [halfWidth, halfHeight] = [box.width / 2, box.height / 2];
  if (box.x + halfWidth <= left || box.x - halfWidth >= right || box.y + halfHeight <= top || box.y - halfHeight >= bottom) return;
  if (right < windowWidth / 2) box.x = right + halfWidth;
  else if (left > windowWidth / 2) box.x = left - halfWidth;
  else box.y = top - halfHeight;
}
