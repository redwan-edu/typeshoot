import { knows, learn } from '../config/learned';
import type { PowerKind } from '../config/tuning';
import type { GameEvent, Simulation } from '../core/simulation';
import { STEPS, Training, type Lesson } from '../core/training';

/** Seconds that something you are told in the middle of a run stays. */
const STAYS = 7;
const POWER: Readonly<Record<PowerKind, string>> = { shockwave: 'It throws everybody back', freeze: 'It slows everybody down', chain: 'Your next kills jump to another one' };

/** What you are told the first time you meet something the introduction doesn't show. */
export function firstTime(event: GameEvent): (Lesson & { readonly about: string }) | null {
  if (event.type === 'arrived' && event.kind === 'conductor') return { about: 'conductor', text: 'Type the spaces too', keys: ['Space'], note: 'The Conductor speaks in sentences' };
  if (event.type === 'arrived' && event.kind === 'hive') return { about: 'hive', text: 'Shoot every head', note: 'Each one has a word of its own' };
  if (event.type === 'warning' && event.kind === 'lunge') return { about: 'lunge', text: 'Step aside', keys: ['←', '→'], note: 'The Brute leaps at you' };
  if (event.type === 'warning' && event.kind === 'swing') return { about: 'swing', text: 'Get to the other side', keys: ['←', '→'], note: 'The lamp sweeps this half' };
  if (event.type === 'canister') return { about: 'canister', text: 'Type the word on the canister', note: POWER[event.kind] };
  return null;
}

/** Tells you what to do: step by step in the introduction, and now and then in a run. */
export class LessonCard {
  private shown: Lesson | null = null;
  private left = 0;
  private drawn = '';

  constructor(private readonly root: HTMLElement) {}

  handle(event: GameEvent): void {
    const lesson = firstTime(event);
    if (!lesson || knows(lesson.about)) return;
    learn(lesson.about);
    this.shown = lesson;
    this.left = STAYS;
  }

  /** A new run. What was said in the last one no longer matters. */
  clear(): void {
    this.shown = null;
  }

  update(sim: Simulation, dt: number): void {
    const training = sim instanceof Training;
    if (training) this.shown = sim.lesson;
    else if (this.shown && (this.left -= dt) <= 0) this.shown = null;
    const now = this.shown && !sim.dead ? JSON.stringify([this.shown, training && sim.learned]) : '';
    if (now === this.drawn) return;
    this.drawn = now;
    this.root.hidden = now === '';
    if (now) this.draw(this.shown!, training ? sim.learned : null);
  }

  private draw({ text, keys = [], note = '' }: Lesson, learned: number | null): void {
    const add = (tag: string, text = '', parent: HTMLElement = this.root) => {
      const element = document.createElement(tag);
      element.textContent = text;
      parent.append(element);
      return element;
    };
    this.root.replaceChildren();
    if (learned !== null) {
      const bar = add('div');
      STEPS.forEach((_, i) => (add('i', '', bar).className = i < learned ? 'learned' : i === learned ? 'now' : ''));
    }
    const line = add('strong', text);
    for (const key of keys) add(key === 'or' ? 'span' : 'kbd', key, line);
    if (note) add('p', note);
    if (learned !== null) add('kbd', 'Enter', add('small', 'Skip'));
  }
}
