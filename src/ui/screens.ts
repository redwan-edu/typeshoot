import type { Sounds } from '../audio/sounds';
import { FOV_RANGE, TEXT_SIZES, type Settings } from '../config/settings';
import { QUALITY_LEVELS, type Quality } from '../config/quality';
import { DIFFICULTIES } from '../config/tuning';
import type { GameState } from '../core/state';
import type { Simulation } from '../core/simulation';
import { Training } from '../core/training';
import { showCredits } from './credits';
import { listenToMenuKeys } from './menuKeys';
import { send, shareText } from '../score/share';
import { typingReport } from '../score/typingReport';
import { showReport } from './report';
import { showLeaderboard } from './onlineScreens';
import { button, leave, type Page } from './parts';
import { showPlayer, type Online } from './playerScreen';
import { Tunnel } from './tunnel';

export interface ScreensOptions {
  readonly settings: Settings;
  readonly online: Online;
  /** Start, resume or play again. */
  onContinue(): void;
  /** The introduction, and then a run. */
  onTeach(): void;
  /** Back to the title. A run that isn't over is thrown away. */
  onLeave(): void;
  /** This setting was changed. */
  onSettings(key: keyof Settings): void;
  /** The graphics quality in use, and whether the pictures were loaded at half their size. */
  quality(): { readonly now: Quality; readonly lean: boolean };
  /** Plays something. */
  sound(what: (sounds: Sounds) => void): void;
}

/** Seconds until the first line of the results appears, between two of them, and for the score to count up. */
const TALLY = { first: 1.5, each: 0.24, score: 0.5, counts: 0.9 } as const;
/** The most important button of a menu. Enter presses it, unless you choose another one. */
const MAIN = 'button:not(.quiet)';
const capital = (word: string) => word[0]!.toUpperCase() + word.slice(1);
const number = (value: number) => value.toLocaleString('en-US');

/** Draws every menu: loading, title, pause, results, settings and the pages from the server. */
export class Screens {
  private readonly root = document.getElementById('screen')!;
  /** Settings, leaderboards or your player are open on top of a menu. */
  pageOpen = false;
  private page: Page | null = null;
  private player: Page | null = null;
  /** Paused in the middle of a run. */
  private running = false;
  /** The run that ends if you go back to the title now. */
  private atStake: Simulation | null = null;
  /** The game could not be loaded. */
  private broken = false;
  private redraw = () => {};
  private tunnel: Tunnel | null = null;

  constructor(private readonly options: ScreensOptions) {
    listenToMenuKeys(this.root);
    this.root.addEventListener('click', (e) => (e.target as Element).closest('button, input[type="checkbox"]') && options.sound((s) => s.menu(true)));
    // Only when you go there yourself: a new screen chooses its first button without a sound.
    this.root.addEventListener('keyup', (e) => /^(Arrow|Tab)/.test(e.key) && (e.target as Element).matches('button, input, select') && options.sound((s) => s.menu(false)));
  }

  /** Someone who finds movement on the screen unpleasant. */
  private get still(): boolean {
    return this.options.settings.calmCamera || matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** What you change can be seen in the station behind it. */
  get clear(): boolean {
    return this.root.dataset.screen === 'settings';
  }

  loading(done: number): void {
    // Other files still arrive after one is lost for good.
    if (this.broken) return;
    let bar = this.root.querySelector('progress');
    if (!bar) {
      this.tunnel ??= new Tunnel(this.still);
      this.root.dataset.screen = 'loading';
      this.root.replaceChildren();
      this.add('p', 'Entering the station');
      bar = this.add('progress') as HTMLProgressElement;
      bar.setAttribute('aria-label', 'Loading');
    }
    // The total grows while files are discovered, so never let it move backwards.
    bar.value = Math.max(bar.value, done);
    this.tunnel?.progress(bar.value);
  }

  /** Start was pressed, but the gun isn't there yet. The game begins as soon as it is. */
  waiting(): void {
    const start = this.root.querySelector<HTMLButtonElement>(`.menu ${MAIN}`);
    if (!start || this.pageOpen) return;
    start.textContent = 'Loading your gun';
    start.setAttribute('aria-busy', 'true');
  }

  failed(): void {
    this.broken = true;
    this.tunnel?.arrive();
    this.root.replaceChildren();
    this.add('h1', 'Could not load the station').className = 'small';
    this.add('p', 'Check your connection, then reload the page.');
    this.button('Reload', () => location.reload());
  }

  /** `best` is the highest score before this run. `again` shows a screen that was already there before. */
  show(state: GameState, sim: Simulation, best = 0, again = false): void {
    this.tunnel?.arrive();
    this.tunnel = null;
    this.pageOpen = false;
    this.redraw = () => this.show(state, sim, best, true);
    this.root.hidden = state === 'playing' || state === 'dying';
    this.running = state === 'paused';
    // The introduction can be left at any time: there is nothing to lose yet.
    this.atStake = this.running && !(sim instanceof Training) ? sim : null;
    this.root.classList.toggle('over', state === 'results');
    this.root.classList.toggle('settled', again);
    this.root.dataset.screen = state;
    this.root.replaceChildren();
    if (state === 'title') {
      this.add('em', 'Shooter', this.add('h1', 'Type'));
      this.add('div').className = 'tape';
      this.add('p', 'Master your typing. One zombie at a time.').className = 'motto';
      this.menu('Start the game', true);
      this.keys();
    } else if (state === 'paused') {
      this.add('h1', 'Paused');
      this.add('div').className = 'tape';
      this.menu('Resume', false);
      this.keys(true);
    } else if (state === 'results') {
      const summary = this.add('div');
      summary.className = 'summary';
      this.add('h1', 'Game over', summary);
      this.results(sim, best, again, summary);
      this.add('kbd', 'Enter', this.menu('Play again', true, summary, shareText(sim)));
      const report = this.add('div');
      report.className = 'report';
      showReport(typingReport(sim.typing), report);
    }
  }

  /** Before the very first run: what is in this game, and how to tone it down. */
  warn(onAccept: () => void): void {
    const { settings } = this.options;
    const { body } = this.openPage('Before you start', '');
    this.root.dataset.screen = 'warning';
    this.add('p', 'TypeShooter shows blood, torn bodies and sudden attacks.', body);
    this.add('p', 'Lamps flicker and guns flash. This can cause seizures in people with photosensitive epilepsy.', body);
    const form = this.form(body);
    this.row(form, 'Reduced blood and gore', this.tick(settings.gore === 'reduced', (on) => this.change('gore', on ? 'reduced' : 'full')));
    this.row(form, 'Less flashing', this.tick(settings.lessFlashing, (on) => this.change('lessFlashing', on)));
    this.row(form, 'Less camera movement', this.tick(settings.calmCamera, (on) => this.change('calmCamera', on)));
    this.add('p', 'You can change these at any time in the settings.', body).className = 'small-print';
    this.button('I understand', onAccept);
  }

  private results({ score, kills, time, difficulty, cleared }: Simulation, best: number, again: boolean, root: HTMLElement): void {
    const points = this.add('div', number(score.points), root);
    points.className = 'points';
    if (!again) this.countUp(points, score.points);
    const isBest = score.points > best;
    const name = difficulty === 'normal' ? '' : ` on ${capital(difficulty)}`;
    this.add('p', isBest ? `New personal best${name}` : `Personal best${name}: ${number(best)}`, root).className = isBest ? 'best new' : 'best';
    const list = this.add('dl', '', root);
    const line = (label: string, value: string) => {
      const i = list.children.length / 2;
      for (const part of [this.add('dt', label, list), this.add('dd', value, list)]) part.style.animationDelay = `${TALLY.first + i * TALLY.each}s`;
      if (!again) setTimeout(() => list.isConnected && this.options.sound((s) => s.tally(i + 1)), (TALLY.first + i * TALLY.each) * 1000);
    };
    line('Levels cleared', `${cleared}`);
    line('Kills', `${kills}`);
    line('Longest combo', `${number(score.bestStreak)} ${score.bestStreak === 1 ? 'letter' : 'letters'}`);
    line('Time survived', `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`);
  }

  /** The score runs up to its final value. */
  private countUp(points: HTMLElement, score: number): void {
    if (this.still || score === 0) return;
    points.setAttribute('aria-label', number(score));
    points.textContent = '0';
    const from = performance.now() + TALLY.score * 1000;
    const frame = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - from) / 1000 / TALLY.counts));
      points.textContent = number(Math.round(score * (1 - (1 - t) ** 3)));
      if (t < 1 && points.isConnected) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    setTimeout(() => points.isConnected && this.options.sound((s) => s.tally(0)), TALLY.score * 1000);
  }

  private add<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', parent: HTMLElement = this.root): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    element.textContent = text;
    parent.append(element);
    return element;
  }

  /** Closes a page on top of the menu at once, and saves what is written there meanwhile. Returns false if none was open. */
  closePage(): boolean {
    if (!this.pageOpen) return false;
    void this.page?.keep?.();
    this.redraw();
    return true;
  }

  private button(text: string, onClick = () => this.options.onContinue()): HTMLElement {
    const button = this.add('button', text);
    button.addEventListener('click', onClick);
    button.focus();
    return button;
  }

  /** A list whose most important button is chosen from the start. On the title, how to play comes before it. One of them is always chosen: with the arrow keys, the wheel or the mouse. */
  private menu(first: string, all: boolean, root = this.root, share = ''): HTMLElement {
    const list = this.add('div', '', root);
    list.className = 'menu';
    if (this.root.dataset.screen === 'title') this.link('How to play', () => this.options.onTeach(), list);
    const button = this.button(first);
    list.append(button);
    if (share) this.shareButton(share, list);
    this.links(all, list);
    for (const one of list.querySelectorAll('button')) one.addEventListener('pointerenter', () => one.focus());
    button.focus();
    return button;
  }

  /** Puts your result on the clipboard, for whoever should beat it. */
  private shareButton(text: string, list: HTMLElement): void {
    const button = this.add('button', 'Share score', list);
    button.className = 'quiet';
    let back = 0;
    button.addEventListener('click', async () => {
      const how = await send(text);
      button.textContent = how === 'failed' ? 'Could not copy' : 'Copied, now paste it';
      clearTimeout(back);
      back = window.setTimeout(() => (button.textContent = 'Share score'), 2500);
    });
  }

  /** The wheel was turned: chooses the next line of the menu, or the one before. */
  turn(step: 1 | -1): void {
    if (this.root.hidden || this.pageOpen) return;
    const buttons = [...this.root.querySelectorAll<HTMLButtonElement>('.menu button')];
    if (buttons.length === 0) return;
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    // With nothing chosen, the main line looks as if it were.
    buttons[((at < 0 ? buttons.findIndex((one) => one.matches(MAIN)) : at) + step + buttons.length) % buttons.length]!.focus();
    this.options.sound((s) => s.menu(false));
  }

  /** What you need to know to survive the first minute, one line each. */
  private keys(paused = false): void {
    const list = this.add('ul');
    list.className = 'keys';
    for (const [what, ...keys] of [
      ['Type the word to shoot', 'A', '–', 'Z', 'Space'],
      ['Type the yellow word to raise a shield', 'A', '–', 'Z'],
      ['Step out of the way', '←', '→'],
      ['Aim', 'Mouse'],
      ['Look through the scope', 'Right button'],
      ['Change weapon', 'Wheel', 'Tab'],
      ['Pick a weapon', 'Alt', '1', '–', '3'],
      ['Let go of a word', 'Backspace'],
      ['Pause', 'Esc'],
      ['Start, or play again', 'Enter'],
    ] as const) {
      if (paused && keys[0] === 'Enter') continue;
      const line = this.add('li', what, list);
      const caps = this.add('span', '', line);
      for (const key of keys) this.add(key === '–' ? 'span' : 'kbd', key, caps);
    }
  }

  /** Going back to the title throws the run away, so that takes a second word. */
  private askToLeave({ level, score }: Simulation): void {
    const { body } = this.openPage('End this run?', '');
    this.root.dataset.screen = 'leaving';
    const lost = score.points > 0 ? `Your ${number(score.points)} points and level ${level} are lost.` : `Level ${level} is lost.`;
    this.add('p', lost, body);
    const row = this.add('div', '', body);
    row.className = 'row';
    const end = this.button('End run', () => this.options.onLeave());
    end.className = 'quiet';
    row.append(this.button('Keep playing'), end);
    row.querySelector('button')!.focus();
  }

  private link(text: string, open: () => void, row: HTMLElement): void {
    const button = this.add('button', text, row);
    button.className = 'quiet';
    button.addEventListener('click', open);
  }

  /** While a run is waiting, only the settings can be opened. */
  private links(all: boolean, row: HTMLElement): void {
    const link = (text: string, open: () => void) => this.link(text, open, row);
    const { online, settings } = this.options;
    const { screen } = this.root.dataset;
    if (all) {
      link('Leaderboards', () => showLeaderboard(this.openPage('Leaderboards'), online.sync, settings.difficulty, () => this.openPlayer(), this.still, () => this.options.sound((s) => s.board())));
      link(screen === 'results' && !online.sync.account ? 'Join the leaderboard' : 'Your player', () => this.openPlayer());
    }
    link('Settings', () => this.showSettings());
    if (screen === 'title') link('Credits', () => showCredits(this.openPage('Credits').body));
    else link('Main menu', () => (this.atStake ? this.askToLeave(this.atStake) : this.options.onLeave()));
  }

  /** With `enter`, the form for signing in opens at once. */
  openPlayer(message = '', wrong = false, enter = false): void {
    this.player = this.openPage('Your player');
    showPlayer(this.player, this.options.online, message, wrong, enter);
  }
  get playerOpen(): boolean {
    return this.player?.isOpen() ?? false;
  }

  /** Empties the screen for something else. It closes again with its button or Escape. */
  private openPage(title: string, close = 'Done'): Page {
    this.pageOpen = true;
    this.root.dataset.screen = 'page';
    this.root.classList.remove('over');
    this.root.replaceChildren();
    this.root.scrollTop = 0;
    this.add('h1', title).className = 'small';
    const body = this.add('div');
    body.className = 'page';
    const page: Page = { body, isOpen: () => body.isConnected };
    this.page = page;
    if (close) button(this.root, close, () => leave(page, () => this.redraw())).focus();
    return page;
  }

  private change<K extends keyof Settings>(key: K, value: Settings[K]): void {
    this.options.settings[key] = value;
    this.options.onSettings(key);
  }

  private form(parent: HTMLElement, title = ''): HTMLFormElement {
    const form = this.add('form', '', parent);
    if (title) this.add('h2', title, form);
    form.addEventListener('submit', (e) => e.preventDefault());
    return form;
  }

  private row(form: HTMLElement, label: string, control: HTMLElement, note?: HTMLElement): void {
    const line = this.add('label', '', form);
    this.add('span', label, line);
    // The note comes first and would take the label for itself.
    control.id = `setting-${label.toLowerCase().replaceAll(' ', '-')}`;
    line.htmlFor = control.id;
    line.append(...(note ? [note, control] : [control]));
  }

  private choice<T>(options: readonly (readonly [string, T])[], current: T, onPick: (value: T) => void): HTMLSelectElement {
    const select = document.createElement('select');
    options.forEach(([text, value], i) => select.add(new Option(text, `${i}`, false, value === current)));
    select.addEventListener('change', () => onPick(options[select.selectedIndex]![1]));
    return select;
  }

  private tick(current: boolean, onPick: (value: boolean) => void): HTMLInputElement {
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = current;
    box.addEventListener('change', () => onPick(box.checked));
    return box;
  }

  /** A slider and the text that belongs to its value. */
  private slider(min: number, max: number, step: number, current: number, text: (value: number) => string, onPick: (value: number) => void): [HTMLInputElement, HTMLOutputElement] {
    const slider = document.createElement('input');
    Object.assign(slider, { type: 'range', min: `${min}`, max: `${max}`, step: `${step}` });
    slider.value = `${current}`;
    const shown = document.createElement('output');
    shown.textContent = text(current);
    slider.addEventListener('input', () => {
      shown.textContent = text(Number(slider.value));
      onPick(Number(slider.value));
    });
    return [slider, shown];
  }

  /** Every change shows at once in the station behind it. */
  private showSettings(): void {
    const { settings, quality } = this.options;
    const { body } = this.openPage('Settings');
    this.root.dataset.screen = 'settings';
    const [left, right] = [this.add('div', '', body), this.add('div', '', body)];
    const note = (text = '') => {
      const output = document.createElement('output');
      output.textContent = text;
      return output;
    };

    const game = this.form(left, 'Game');
    // A run keeps the difficulty it started with.
    this.row(game, 'Difficulty', this.choice(DIFFICULTIES.map((level) => [capital(level), level] as const), settings.difficulty, (v) => this.change('difficulty', v)), note(this.running ? 'from the next run' : ''));
    this.row(game, 'Full screen', this.tick(settings.fullScreen, (v) => this.change('fullScreen', v)));

    const picture = this.form(left, 'Picture');
    const about = note();
    const explain = () => {
      const { now, lean } = quality();
      const sharper = lean && now !== 'low' ? 'sharper after a restart' : '';
      about.textContent = settings.quality === 'auto' ? `now ${capital(now)}` : sharper;
    };
    explain();
    const levels = QUALITY_LEVELS.map((level) => [capital(level), level] as const);
    this.row(picture, 'Graphics quality', this.choice([['Automatic', 'auto'] as const, ...levels], settings.quality, (v) => (this.change('quality', v), explain())), about);
    this.row(picture, 'Field of view', ...this.slider(FOV_RANGE.min, FOV_RANGE.max, 1, settings.fov, (v) => `${v}°`, (v) => this.change('fov', v)));

    const sound = this.form(left, 'Sound');
    for (const [label, key] of [['Effects', 'volume'], ['Music', 'music'], ['Ambience', 'ambience']] as const) {
      this.row(sound, label, ...this.slider(0, 100, 5, Math.round(settings[key] * 100), (v) => `${v}%`, (v) => this.change(key, v / 100)));
    }

    const reading = this.form(right, 'Words');
    const names = ['Normal', 'Large', 'Extra large'];
    this.row(reading, 'Word size', this.choice(TEXT_SIZES.map((size, i) => [names[i]!, size] as const), settings.textSize, (v) => this.change('textSize', v)));
    this.row(reading, 'Easy-reading font', this.tick(settings.easyFont, (v) => this.change('easyFont', v)));
    const sample = this.add('div', '', reading);
    sample.className = 'sample';
    sample.setAttribute('aria-hidden', 'true');
    this.add('span', 'st', sample).className = 'typed';
    this.add('span', 'a', sample).className = 'next';
    sample.append('tion');

    const comfort = this.form(right, 'Comfort');
    this.row(comfort, 'Blood and gore', this.choice([['Full', 'full'], ['Reduced', 'reduced']] as const, settings.gore, (v) => this.change('gore', v)));
    this.row(comfort, 'Less flashing', this.tick(settings.lessFlashing, (v) => this.change('lessFlashing', v)));
    this.row(comfort, 'Less camera movement', this.tick(settings.calmCamera, (v) => this.change('calmCamera', v)));
  }
}
