import { CANISTER, ZOMBIES, type PowerKind, type ZombieKind } from '../config/tuning';
import type { Simulation } from '../core/simulation';
import type { GameState } from '../core/state';
import { QUALITY_LEVELS } from '../config/quality';
import type * as THREE from 'three';
import type { View } from '../world/view';
import { photograph } from './photograph';
import { ROUTES, type Entrance } from '../zombies/entrances';

interface Access {
  sim(): Simulation;
  state(): GameState;
  view: View;
  /** Speed of the game: 1 is normal, 0 stands still. */
  pace: { speed: number };
}

const KINDS = Object.keys(ZOMBIES) as ZombieKind[];

/** Developer panel and shortcuts. Only loaded by `npm run dev`. The panel stays hidden until you press 0. */
export function startDevTools(access: Access): void {
  const { view } = access;
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;left:12px;top:170px;max-height:calc(100vh - 190px);overflow:auto;width:216px;padding:10px 12px;background:#000b;color:#9fe8b0;font:12px/1.5 Consolas,monospace;z-index:10';
  const report = document.createElement('pre');
  report.style.cssText = 'margin:0 0 6px;font:inherit';
  panel.append(report);

  const playing = (what: (sim: Simulation) => void) => () => {
    if (access.state() === 'playing') what(access.sim());
  };
  const row = (title: string, buttons: Record<string, () => void>) => {
    const line = document.createElement('div');
    line.append(title, document.createElement('br'));
    for (const [name, press] of Object.entries(buttons)) {
      const button = document.createElement('button');
      button.textContent = name;
      button.tabIndex = -1;
      button.style.cssText = 'margin:0 4px 4px 0;padding:1px 6px;border:1px solid #9fe8b066;border-radius:3px;background:#9fe8b018;color:inherit;font:inherit;cursor:pointer';
      button.onclick = () => {
        press();
        button.blur(); // or the space bar would press it again
      };
      line.append(button);
    }
    panel.append(line);
  };
  const call = (kind: ZombieKind) => void view.prepare(kind).then(playing((sim) => sim.spawn(kind, 'tunnel')));
  row('Call a zombie', Object.fromEntries(KINDS.map((kind) => [kind, () => call(kind)])));
  row('From', Object.fromEntries((Object.keys(ROUTES) as Entrance[]).map((way) => [way, playing((sim) => sim.spawn('walker', way))])));
  row('Try', {
    'crowd of 10': playing((sim) => {
      sim.zombies.length = 0;
      const crowd = KINDS.filter((kind) => !ZOMBIES[kind].master);
      for (let i = 0; i < 10; i++) {
        const kind = crowd[i % crowd.length]!;
        void view.prepare(kind).then(() => {
          if (!sim.spawn(kind, 'tunnel')) return;
          const z = sim.zombies.at(-1)!;
          z.distance -= i * 1.6;
        });
      }
    }),
    'attack now': playing((sim) => {
      for (const z of sim.zombies) {
        const { attack, stopAt } = ZOMBIES[z.kind];
        if (attack) Object.assign(z, { attackIn: 0, distance: Math.min(z.distance, attack === 'spit' ? stopAt : 8) });
      }
    }),
    'master reaches you': playing((sim) => {
      for (const z of sim.zombies) if (ZOMBIES[z.kind].master) z.distance = Math.min(z.distance, 2);
    }),
    'only mine': playing((sim) => {
      sim.spawningOff = !sim.spawningOff;
      if (sim.spawningOff) sim.zombies.length = 0;
    }),
    shockwave: playing((sim) => sim.shockwave()),
    train: playing((sim) => void view.prepare('conductor').then(() => sim.express.call({ id: -1, x: 0, distance: 8 }))),
  });
  const power = (kind: PowerKind) =>
    playing((sim) => {
      // No zombie may carry a word that starts with the same letter.
      const taken = new Set(sim.zombies.flatMap((z) => z.words.map((w) => w.text[0])));
      const text = ['frost', 'chain', 'wave', 'orbit', 'jolt', 'quake', 'zip', 'under', 'yarn', 'echo', 'never'].find((word) => !taken.has(word[0]))!;
      sim.powers.canister = { kind, word: { text, typed: 0, head: 0 }, x: 1.3, distance: CANISTER.distance, time: 0, leaving: 0 };
      view.handle({ type: 'canister', kind });
    });
  row('Canister', { freeze: power('freeze'), chain: power('chain'), shockwave: power('shockwave'), '+10 kills': playing((sim) => (sim.kills += 10)) });
  row('Game', {
    'next level (3)': playing((sim) => sim.skipTo(sim.level + 1)),
    'damage (4)': playing((sim) => (sim.damageOff = !sim.damageOff)),
    'quality (5)': () => view.setQuality(QUALITY_LEVELS[(QUALITY_LEVELS.indexOf(view.currentQuality) + 1) % QUALITY_LEVELS.length]!),
    'sparks (6)': () => view.station.start('sparks'),
    'rumble (7)': () => view.station.start('rumble'),
    'blackout (8)': () => view.station.start('blackout'),
    'slow motion': () => (access.pace.speed = access.pace.speed === 1 ? 0.2 : 1),
    'hide (0)': () => (panel.hidden = !panel.hidden),
  });
  panel.hidden = true;
  document.body.append(panel);

  let frames = 0;
  let since = performance.now();
  const tick = () => {
    frames++;
    const now = performance.now();
    if (now - since >= 500) {
      const fps = Math.round((frames * 1000) / (now - since));
      frames = 0;
      since = now;
      const sim = access.sim();
      report.textContent = [
        `FPS ${fps}   ${access.state()}`,
        `Zombies ${sim.zombies.length}   Level ${sim.level}   ${sim.difficulty}`,
        `Damage ${sim.damageOff ? 'OFF' : 'on'}   Quality ${view.currentQuality}`,
      ].join('\n');
    }
    requestAnimationFrame(tick);
  };
  tick();

  addEventListener('keydown', (e) => {
    // Alt and a digit picks a weapon.
    if (e.repeat || e.altKey) return;
    // The digits press the buttons that carry them.
    const wanted = `(${e.key})`;
    if (/^[03-8]$/.test(e.key)) [...panel.querySelectorAll('button')].find((b) => b.textContent!.endsWith(wanted))!.click();
    else if (e.key === '1') call('walker');
    else if (e.key === '2') call('spitter');
  });

  const takePhotograph = async () => {
    const { renderer, scene } = view as unknown as { renderer: THREE.WebGLRenderer; scene: THREE.Scene };
    const file = await photograph(renderer, scene, view.station.parts);
    const link = document.createElement('a');
    [link.href, link.download] = [URL.createObjectURL(file), 'reflections.webp'];
    link.click();
    return file;
  };
  Object.assign(window, { typeshoot: Object.assign(access, { photograph: takePhotograph }) });
}
