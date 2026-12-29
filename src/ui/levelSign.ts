import { levelOf } from '../config/levels';
import { ZOMBIES, type MasterKind, type ZombieKind } from '../config/tuning';

/** What the masters are called when there are several of them. */
const NAMES: Record<MasterKind, readonly [one: string, more: string]> = { conductor: ['tall zombie', 'tall zombies'], hive: ['circular zombie', 'circular zombies'] };

const count = (n: number, [one, more]: readonly [string, string]) => `${n} ${n === 1 ? one : more}`;
const capital = (text: string) => text[0]!.toUpperCase() + text.slice(1);

/** One line on what this level brings. */
export function aboutLevel(level: number): string {
  const { zombies, masters } = levelOf(level);
  const fresh = (Object.keys(ZOMBIES) as ZombieKind[]).filter((kind) => kind !== 'walker' && !ZOMBIES[kind].master && ZOMBIES[kind].level === level);
  const parts = [count(zombies, ['zombie', 'zombies'])];
  for (const kind of ['conductor', 'hive'] as const) {
    const many = masters.filter((master) => master === kind).length;
    if (many > 0) parts.push(count(many, NAMES[kind]));
  }
  if (fresh.length > 0) parts.push(`new: ${fresh.map(capital).join(' and ')}`);
  else if (level > 1) parts.push('harder words');
  return parts.join('  ·  ');
}

/** The large letters in the middle when a level begins, and when it is cleared. */
export class LevelSign {
  private readonly title = document.createElement('strong');
  private readonly line = document.createElement('span');

  constructor(private readonly root: HTMLElement) {
    root.append(this.title, this.line);
  }

  begins(level: number): void {
    this.show(`Level ${level}`, aboutLevel(level), 'begins');
  }

  cleared(level: number, killed: number): void {
    this.show(`Level ${level} cleared`, `${killed} dead, none left`, 'cleared');
  }

  hide(): void {
    this.root.hidden = true;
  }

  private show(title: string, line: string, look: 'begins' | 'cleared'): void {
    this.title.textContent = title;
    this.line.textContent = line;
    this.root.className = look;
    // Hidden for a moment, so that the movement starts again.
    this.root.hidden = true;
    void this.root.offsetWidth;
    this.root.hidden = false;
  }
}
