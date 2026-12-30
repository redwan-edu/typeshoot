import { describe, expect, it } from 'vitest';
import { PLAYER, SPAWN } from '../src/config/tuning';
import { tagOf } from '../src/data/protocol';
import { blipAt } from '../src/ui/radar';
import { along } from '../src/ui/ruler';
import { spreadWords, type Panel, type WordBox } from '../src/ui/wordLayout';

describe('radar', () => {
  it('keeps everyone inside the circle, however far to the side', () => {
    for (let aside = -9; aside <= 9; aside += 0.5) {
      for (let distance = 0; distance <= SPAWN.distance + 5; distance += 2.5) {
        const { x, y } = blipAt(aside, distance);
        expect(Math.hypot(x, y)).toBeLessThan(0.93);
      }
    }
  });

  it('shows who is on your left at the left, and who is on your right at the right', () => {
    expect(blipAt(-2, 15).x).toBeLessThan(-0.1);
    expect(blipAt(0, 15).x).toBeCloseTo(0);
    expect(blipAt(2, 15).x).toBeGreaterThan(0.1);
  });

  it('brings them down towards you as they come closer', () => {
    const heights = [30, 20, 10, 0].map((distance) => blipAt(1.5, distance).y);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    // Right in front of you, the side no longer matters.
    expect(blipAt(3, 0).x).toBeCloseTo(blipAt(-3, 0).x);
    expect(blipAt(3, 0).y).toBeCloseTo(blipAt(-3, 0).y);
  });
});

describe('ruler', () => {
  it('has the middle of the walkway in its middle and both ends at its ends', () => {
    expect(along(0)).toBe(0.5);
    expect(along(-PLAYER.halfWidth)).toBe(0);
    expect(along(PLAYER.halfWidth)).toBe(1);
  });

  it('stays on the ruler when an attack reaches past the walkway', () => {
    expect(along(-9)).toBe(0);
    expect(along(9)).toBe(1);
  });
});

describe('player number', () => {
  it('stays the same for one player and differs between players', async () => {
    const [one, other] = [crypto.randomUUID(), crypto.randomUUID()];
    expect(await tagOf(one)).toMatch(/^[0-9A-Z]{3}-[0-9A-Z]{3}$/);
    expect(await tagOf(one)).toBe(await tagOf(one));
    expect(await tagOf(one)).not.toBe(await tagOf(other));
  });
});

describe('words and the display', () => {
  const [width, height] = [1920, 1080];
  const panels: Panel[] = [
    { left: 24, top: 24, right: 337, bottom: 177 },
    { left: 1572, top: 24, right: 1896, bottom: 360 },
    { left: 1782, top: 450, right: 1920, bottom: 630 },
    { left: 24, top: 844, right: 210, bottom: 1060 },
    { left: 690, top: 982, right: 1230, bottom: 1056 },
    // What you are told to do, at the top.
    { left: 660, top: 24, right: 1260, bottom: 190 },
  ];
  const overlaps = (word: WordBox, panel: Panel) =>
    word.x + word.width / 2 > panel.left + 0.01 && word.x - word.width / 2 < panel.right - 0.01 && word.y + word.height / 2 > panel.top + 0.01 && word.y - word.height / 2 < panel.bottom - 0.01;

  it('never hides a word behind a panel, wherever the zombie stands', () => {
    for (let x = -100; x <= width + 100; x += 35) {
      for (let y = -50; y <= height + 50; y += 35) {
        const word: WordBox = { x, y, width: 180, height: 50 };
        spreadWords([word], width, height, panels);
        expect(panels.some((panel) => overlaps(word, panel)), `${x}, ${y}`).toBe(false);
        expect(word.x - word.width / 2).toBeGreaterThanOrEqual(0);
        expect(word.x + word.width / 2).toBeLessThanOrEqual(width);
      }
    }
  });

  it('keeps a crowd readable next to a panel', () => {
    for (const panel of panels) {
      const middle = { x: (panel.left + panel.right) / 2, y: (panel.top + panel.bottom) / 2 };
      const words = Array.from({ length: 6 }, (_, i): WordBox => ({ x: middle.x + i * 9, y: middle.y + i * 7, width: 150, height: 44 }));
      spreadWords(words, width, height, panels);
      for (const [i, word] of words.entries()) {
        expect(panels.some((other) => overlaps(word, other))).toBe(false);
        for (const other of words.slice(i + 1)) {
          expect(Math.abs(word.x - other.x) >= (word.width + other.width) / 2 - 0.01 || Math.abs(word.y - other.y) >= (word.height + other.height) / 2 - 0.01).toBe(true);
        }
      }
    }
  });

  it('leaves words alone that are in the open', () => {
    const word: WordBox = { x: 960, y: 500, width: 180, height: 50 };
    spreadWords([word], width, height, panels);
    expect(word).toMatchObject({ x: 960, y: 500 });
  });
});
