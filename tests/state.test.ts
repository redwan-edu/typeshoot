import { expect, it } from 'vitest';
import { StateMachine } from '../src/core/state';

it('follows the game flow and refuses anything else', () => {
  const seen: string[] = [];
  const machine = new StateMachine((next) => seen.push(next));
  expect(machine.go('playing')).toBe(false);
  for (const s of ['title', 'playing', 'paused', 'playing', 'dying', 'results', 'playing'] as const) {
    expect(machine.go(s)).toBe(true);
  }
  expect(machine.go('title')).toBe(false);
  expect(seen).toHaveLength(7);
});
