import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AIM } from '../src/config/tuning';
import { POOLS, Pools } from '../src/effects/pools';
import { Aim, type AimInput } from '../src/player/aim';
import { listenToKeyboard, listenToScopeButton } from '../src/typing/input';

const STEP = 1 / 60;
const SEEN: AimInput = { halfWidth: 1.05, halfHeight: 0.59, target: null, calm: false };
const wait = (aim: Aim, seconds: number, input: Partial<AimInput> = {}, each?: () => void) => {
  for (let t = 0; t < seconds; t += STEP) aim.update({ ...SEEN, ...input }, STEP), each?.();
};

describe('aiming with the mouse', () => {
  it('puts the crosshair on the mouse, anywhere on the screen', () => {
    for (const x of [-1, -0.4, 0, 0.7, 1]) {
      for (const y of [-1, 0, 0.5, 1]) {
        const aim = new Aim();
        aim.point(x, y);
        wait(aim, 1);
        expect(aim.at.x).toBeCloseTo(x, 2);
        expect(aim.at.y).toBeCloseTo(y, 2);
        // The view turns along: left is positive, up is positive.
        expect(aim.view.yaw).toBeCloseTo(-x * AIM.pan[0], 1);
        expect(aim.view.pitch).toBeCloseTo(y * AIM.pan[1], 1);
      }
    }
  });

  it('through the scope looks at the same spot, now in the middle of the picture', () => {
    const aim = new Aim();
    aim.point(0.5, 0.3);
    wait(aim, 1);
    const spot = aim.view.yaw + Math.atan2(-0.5 * SEEN.halfWidth, 1);
    aim.scoped = true;
    wait(aim, AIM.scopeTime + 0.05);
    expect(aim.scope).toBe(1);
    expect(Math.hypot(aim.at.x, aim.at.y)).toBeLessThan(0.001);
    expect(aim.view.yaw).toBeCloseTo(spot, 1);
    expect(aim.zoom(SEEN.halfHeight)).toBeLessThan(0.6);
    aim.scoped = false;
    wait(aim, 0.5);
    expect(aim.zoom(SEEN.halfHeight)).toBeCloseTo(1);
    expect(aim.at.x).toBeCloseTo(0.5, 1);
  });

  it('through the scope follows the zombie you type while the mouse lies still, and obeys the mouse at once', () => {
    const aim = new Aim();
    aim.point(0.2, 0);
    aim.scoped = true;
    const target = { yaw: 0.3, pitch: -0.1 };
    wait(aim, 1.5, { target });
    expect(aim.view.yaw).toBeCloseTo(0.3, 1);
    expect(aim.view.pitch).toBeCloseTo(-0.1, 1);
    const before = aim.view.yaw;
    aim.point(0.9, 0);
    wait(aim, 0.2, { target });
    expect(aim.view.yaw).toBeLessThan(before - 0.2);
  });
});

describe('recoil', () => {
  /** Fires evenly, and tells how far the view and the crosshair rise. */
  const shoot = (shots: number, every: number, calm = false, scoped = false) => {
    const aim = new Aim();
    aim.scoped = scoped;
    wait(aim, 1, { calm });
    let [view, cross] = [0, 0];
    const note = () => ([view, cross] = [Math.max(view, aim.view.pitch), Math.max(cross, aim.at.y)]);
    for (let i = 0; i < shots; i++) aim.fire(i === shots - 1, () => 0.5), wait(aim, every, { calm }, note);
    wait(aim, 2, { calm }, note);
    return { view, cross, left: Math.abs(aim.view.pitch) + Math.abs(aim.at.y) + aim.loose };
  };

  it('throws the gun up with each shot, climbs in a burst, and comes back down', () => {
    const one = shoot(1, 0.1);
    const burst = shoot(12, 0.09);
    expect(one.view).toBeGreaterThan(0.004);
    expect(one.cross).toBeGreaterThan(0.01);
    expect(burst.view).toBeGreaterThan(one.view * 1.3);
    expect(burst.view).toBeLessThan(0.12);
    expect(burst.left).toBeLessThan(0.01);
    expect(shoot(12, 0.09, false, true).view).toBeGreaterThan(burst.view * 1.5);
  });

  it('is much softer with less camera movement', () => {
    expect(shoot(12, 0.09, true).view).toBeLessThan(shoot(12, 0.09).view * 0.4);
  });
});

describe('the right mouse button', () => {
  let listeners: Record<string, (e: unknown) => void>;
  beforeEach(() => {
    listeners = {};
    vi.stubGlobal('addEventListener', (type: string, what: (e: unknown) => void) => (listeners[type] = what));
  });
  afterEach(() => void vi.unstubAllGlobals());

  function mouse() {
    const state = { up: false, playing: true, kept: 0 };
    listenToScopeButton((up = !state.up) => (state.up = up), () => state.playing);
    const send = (type: 'pointerdown' | 'pointerup' | 'pointermove' | 'contextmenu', at: number, button = 2, buttons = 0) =>
      listeners[type]!({ button, buttons, timeStamp: at, preventDefault: () => state.kept++ });
    return { state, send };
  }

  it('raises the scope with a click, and lowers it with the next', () => {
    const { state, send } = mouse();
    for (const expected of [true, false, true]) {
      send('pointerdown', 0, 2, 2);
      send('pointerup', 120);
      expect(state.up).toBe(expected);
    }
  });

  it('keeps it up while it is held, however the mouse moves', () => {
    const { state, send } = mouse();
    send('pointerdown', 0, 2, 2);
    send('pointermove', 600, -1, 2);
    expect(state.up).toBe(true);
    // With the left button still down, the browser reports only a movement.
    send('pointermove', 900, 2, 1);
    expect(state.up).toBe(false);
  });

  it('never raises it when you let go after a hit has lowered it', () => {
    const { state, send } = mouse();
    send('pointerdown', 0, 2, 2);
    state.up = false;
    send('pointerup', 900);
    expect(state.up).toBe(false);
  });

  it('does nothing but its usual work in the menus, and the left button never does', () => {
    const { state, send } = mouse();
    send('pointerdown', 0, 0, 1);
    send('contextmenu', 1);
    expect(state).toMatchObject({ up: false, kept: 1 });
    state.playing = false;
    send('pointerdown', 0, 2, 2);
    send('contextmenu', 1);
    expect(state).toMatchObject({ up: false, kept: 1 });
  });
});

describe('Ctrl and Alt', () => {
  let listeners: Record<string, (e: unknown) => void>;
  beforeEach(() => {
    listeners = {};
    vi.stubGlobal('addEventListener', (type: string, what: (e: unknown) => void) => (listeners[type] = what));
    vi.stubGlobal('HTMLElement', class {});
    vi.stubGlobal('HTMLButtonElement', class {});
  });
  afterEach(() => void vi.unstubAllGlobals());

  function keyboard() {
    const state = { up: false, letters: '', steps: [] as number[], playing: true, listed: false, kept: 0 };
    listenToKeyboard({
      letter: (l) => ((state.letters += l), state.playing), release: () => {}, pause: () => {}, confirm: () => {}, direction: () => {},
      scope: (up = !state.up) => (state.up = up),
      weapon: (step) => (state.steps.push(step), state.playing), pick: (index) => void state.steps.push(index), weaponsShown: (shown) => (state.listed = shown),
    });
    const send = (type: 'keydown' | 'keyup', key: string, at: number, ctrlKey: boolean, altKey: boolean, code = '', more = {}) =>
      listeners[type]!({ key, code, timeStamp: at, ctrlKey, altKey, shiftKey: false, metaKey: false, repeat: false, target: null, preventDefault: () => state.kept++, ...more });
    return { state, send };
  }

  it('switch the scope over with a short press, in either order', () => {
    for (const [first, second] of [['Control', 'Alt'], ['Alt', 'Control']] as const) {
      const { state, send } = keyboard();
      for (const expected of [true, false]) {
        send('keydown', first, 0, first === 'Control', first === 'Alt');
        expect(state.up).toBe(!expected);
        send('keydown', second, 40, true, true);
        expect(state.up).toBe(expected);
        send('keyup', second, 160, first === 'Control', first === 'Alt');
        send('keyup', first, 180, false, false);
        expect(state.up).toBe(expected);
      }
    }
  });

  it('keep the scope up while held, and letters still count', () => {
    const { state, send } = keyboard();
    send('keydown', 'Control', 0, true, false);
    send('keydown', 'Alt', 30, true, true);
    send('keydown', '\u00e5', 500, true, true, 'KeyD');
    expect(state).toMatchObject({ up: true, letters: 'd' });
    send('keyup', 'Alt', 900, true, false);
    expect(state.up).toBe(false);
  });

  it('never raise the scope when you let go after a hit has lowered it', () => {
    const { state, send } = keyboard();
    send('keydown', 'Control', 0, true, false);
    send('keydown', 'Alt', 30, true, true);
    state.up = false;
    send('keyup', 'Alt', 900, true, false);
    expect(state.up).toBe(false);
  });

  it('are not needed for typing, and shortcuts such as Ctrl+R are left alone', () => {
    const { state, send } = keyboard();
    send('keydown', 'd', 0, false, false, 'KeyD');
    send('keydown', 'r', 10, true, false, 'KeyR');
    expect(state).toMatchObject({ up: false, letters: 'd', steps: [] });
  });

  it('leave Alt and Tab for changing weapons, back and forth', () => {
    const { state, send } = keyboard();
    send('keydown', 'Alt', 0, false, true);
    expect(state.listed).toBe(true);
    send('keydown', 'Tab', 50, false, true, 'Tab');
    send('keyup', 'Tab', 90, false, true, 'Tab');
    send('keydown', 'Tab', 150, false, true, 'Tab');
    send('keydown', 'Tab', 250, false, true, 'Tab', { shiftKey: true });
    expect(state.steps).toEqual([1, 1, -1]);
    expect(state.kept).toBeGreaterThanOrEqual(3);
    send('keydown', '3', 300, false, true, 'Digit3');
    expect(state.steps.at(-1)).toBe(2);
    // You can go on typing with Alt held down.
    send('keydown', 'k', 350, false, true, 'KeyK');
    expect(state.letters).toBe('k');
    send('keyup', 'Alt', 400, false, false);
    expect(state).toMatchObject({ up: false, listed: false });
  });

  it('are not needed for that: Tab alone does it too, but a held key counts once, and menus keep their Tab', () => {
    const { state, send } = keyboard();
    send('keydown', 'Tab', 0, false, false, 'Tab');
    send('keydown', 'Tab', 400, false, false, 'Tab', { repeat: true });
    expect(state.steps).toEqual([1]);
    expect(state.kept).toBe(2);
    state.playing = false;
    send('keydown', 'Tab', 900, false, false, 'Tab');
    expect(state.kept).toBe(2);
  });
});

describe('pools of blood', () => {
  it('wait, spread slowly, stop at their size, and make room for new ones', () => {
    const pools = new Pools(() => 0.5);
    pools.add(1, -4, 0.5, 1);
    for (let t = 0; t < 0.9; t += STEP) pools.update(STEP);
    expect(pools.places[0]!.z).toBe(0);
    let before = 0;
    for (let t = 0; t < 20; t += STEP) {
      pools.update(STEP);
      expect(pools.places[0]!.z).toBeGreaterThanOrEqual(before);
      expect(pools.places[0]!.z - before).toBeLessThan(0.01);
      before = pools.places[0]!.z;
    }
    expect(before).toBeGreaterThan(0.45);
    expect(before).toBeLessThanOrEqual(0.5);
    for (let i = 0; i < POOLS; i++) pools.add(i, 0, 0.3);
    // The newest one has taken the place of the oldest.
    expect(pools.places.map((p) => p.x)).toEqual([POOLS - 1, ...Array(POOLS - 1).keys()]);
    pools.clear();
    expect(pools.places.every((p) => p.z === 0)).toBe(true);
  });
});
