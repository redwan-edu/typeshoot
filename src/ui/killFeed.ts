import { SCORE, ZOMBIES } from '../config/tuning';
import { WEAPON_KINDS, type WeaponKind } from '../config/weapons';
import type { GameEvent } from '../core/simulation';
import { icon } from './icons';

/** Kills on screen at once. */
const MOST = 5;
type Killed = Extract<GameEvent, { type: 'killed' }>;

/** Your last kills, the newest on top. */
export class KillFeed {
  constructor(private readonly root: HTMLElement) {}

  clear(): void {
    this.root.replaceChildren();
  }

  /** `combo` is what the points were multiplied by. */
  add({ kind, by }: Killed, weapon: WeaponKind, combo: number): void {
    const line = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = kind === 'conductor' || kind === 'hive' ? `The ${kind}` : kind;
    const points = document.createElement('b');
    points.textContent = `+${(SCORE.kill[kind] * combo).toLocaleString('en-US')}`;
    let how: Element;
    if (by === 'shot') {
      how = document.createElement('i');
      how.className = 'gun';
      (how as HTMLElement).style.setProperty('--n', `${WEAPON_KINDS.indexOf(weapon)}`);
    } else how = icon(by === 'chain' ? 'bolt' : 'burst');
    line.append(how, name, points);
    if (ZOMBIES[kind].master) line.className = 'master';
    this.root.prepend(line);
    while (this.root.children.length > MOST) this.root.lastElementChild!.remove();
  }
}
