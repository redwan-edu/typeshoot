/** What you see of the server: a small sign in the menu, the leaderboards and your player. */
import { DIFFICULTIES, type Difficulty } from '../config/tuning';
import { PLACES, type Entry, type Period } from '../data/protocol';
import type { Sync } from '../data/sync';
import { board } from './flaps';

export interface Page {
  body: HTMLElement;
  /** False once the player has left it. */
  isOpen(): boolean;
}

const NAMES = { synced: 'Synced', waiting: 'Waiting', offline: 'Offline' } as const;

export function showStatus(sync: Sync): void {
  const sign = document.getElementById('sync')!;
  sign.hidden = false;
  sign.dataset.status = sync.status;
  sign.textContent = NAMES[sync.status];
  sign.title =
    sync.status === 'synced' ? 'Everything is saved online.'
    : sync.waiting > 0 ? 'Everything is saved on this computer and goes online as soon as possible.'
    : 'The server can’t be reached. You can play as usual.';
}

function add<K extends keyof HTMLElementTagNameMap>(parent: HTMLElement, tag: K, text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

const capital = (word: string) => word[0]!.toUpperCase() + word.slice(1);

/** A row of buttons of which one is chosen. */
function choice<T extends string>(parent: HTMLElement, label: string, options: readonly (readonly [string, T])[], current: T, onPick: (value: T) => void): void {
  const row = add(parent, 'div');
  row.className = 'choice';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', label);
  for (const [text, value] of options) {
    const button = add(row, 'button', text);
    button.setAttribute('aria-pressed', `${value === current}`);
    button.addEventListener('click', () => {
      for (const other of row.children) other.setAttribute('aria-pressed', `${other === button}`);
      onPick(value);
    });
  }
}

export function showLeaderboard({ body, isOpen }: Page, sync: Sync, difficulty: Difficulty, openPlayer: () => void, still: boolean, turns: () => void): void {
  let period: Period = 'week';
  const filters = add(body, 'div');
  filters.className = 'filters';
  choice(filters, 'Period', [['This week', 'week'], ['All time', 'all']] as const, period, (value) => ((period = value), void load()));
  choice(filters, 'Difficulty', DIFFICULTIES.map((level) => [capital(level), level] as const), difficulty, (value) => ((difficulty = value), void load()));
  const place = add(body, 'div');
  place.className = 'board';
  place.setAttribute('aria-live', 'polite');

  let latest = 0;
  async function load(): Promise<void> {
    const mine = ++latest;
    place.classList.add('busy');
    const entries = await sync.leaderboard(difficulty, period);
    // Something else may have been chosen meanwhile.
    if (mine !== latest || !isOpen()) return;
    place.classList.remove('busy');
    place.replaceChildren();
    if (!entries) {
      add(place, 'p', 'The leaderboards can’t be reached right now. Your runs are saved on this computer and go online later.');
      add(place, 'button', 'Try again').addEventListener('click', () => void load());
    } else if (entries.length === 0) {
      add(place, 'p', `Nobody has a score on ${capital(difficulty)} ${period === 'week' ? 'this week' : 'yet'}. Be the first.`);
    } else {
      drawTable(place, entries, still);
      if (!still) turns();
    }
    if (entries && !sync.nickname) {
      const hint = add(place, 'p', 'Only players with a nickname are listed. ');
      add(hint, 'button', 'Choose yours').addEventListener('click', openPlayer);
    }
  }
  void load();
}

/** The columns, how many letters each one holds, and whether they are numbers. */
const COLUMNS = [['Place', 3, true], ['Player', 16, false], ['Score', 8, true], ['Kills', 4, true], ['WPM', 3, true], ['Accuracy', 4, true]] as const;

/** An old departure board: every letter is a flap that turns until it is right. */
function drawTable(parent: HTMLElement, entries: Entry[], still: boolean): void {
  const frame = add(parent, 'div');
  frame.className = 'scroll';
  frame.tabIndex = 0;
  frame.setAttribute('aria-label', 'Scores');
  const table = add(frame, 'table');
  const head = add(add(table, 'thead'), 'tr');
  for (const [title] of COLUMNS) add(head, 'th', title).scope = 'col';
  const rows = add(table, 'tbody');
  // Opens where you are, with those around you.
  const mine = entries.findIndex((entry) => entry.you);
  const top = Math.max(0, mine - 5);
  entries.forEach(({ place, nickname, score, kills, wpm, accuracy, you }, i) => {
    const row = add(rows, 'tr');
    if (you) row.className = 'you';
    if (place > PLACES) row.classList.add('apart');
    const texts = [`${place}`, nickname ?? 'You', score.toLocaleString('en-US'), `${kills}`, `${Math.round(wpm)}`, `${Math.round(accuracy * 100)}%`];
    texts.forEach((text, column) => {
      const [, size, right] = COLUMNS[column]!;
      const cell = add(row, 'td');
      board(cell, text, { size, right, row: i < top ? Infinity : i - top, still });
      if (you && column === 1 && nickname) add(cell, 'small', 'you');
    });
  });
  const you = table.querySelector<HTMLElement>('.you');
  if (you) frame.scrollTop = you.offsetTop - frame.clientHeight / 2;
}

export function showPlayer({ body, isOpen }: Page, sync: Sync): void {
  body.classList.add('player');
  const draw = (message = '') => {
    if (!isOpen()) return;
    body.replaceChildren();
    nicknamePart(body, sync);
    codePart(body, sync);
    restorePart(body, sync, draw);
    deletePart(body, sync, draw);
    if (message) say(body, message);
  };
  draw();
}

/** One line at the end of a section that tells what happened. */
function say(section: HTMLElement, text: string, wrong = false): void {
  const line = section.querySelector<HTMLElement>(':scope > output') ?? add(section, 'output');
  line.textContent = text;
  line.className = wrong ? 'wrong' : '';
}

function section(body: HTMLElement, title: string, text: string): HTMLElement {
  const part = add(body, 'section');
  add(part, 'h2', title);
  add(part, 'p', text);
  return part;
}

function field(part: HTMLElement, label: string, action: string, onSend: (text: string) => Promise<void>): HTMLInputElement {
  const form = add(part, 'form');
  const input = add(form, 'input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', label);
  const button = add(form, 'button', action);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    void onSend(input.value).finally(() => (button.disabled = false));
  });
  return input;
}

function nicknamePart(body: HTMLElement, sync: Sync): void {
  const part = section(body, 'Nickname', 'Shown on the leaderboards. 3 to 16 letters, numbers or spaces.');
  const input = field(part, 'Nickname', 'Save', async (text) => {
    const result = await sync.setNickname(text);
    if (result !== 'unusable') input.value = sync.nickname ?? '';
    const wrong = result === 'unusable' || result === 'refused';
    say(part, {
      saved: 'Saved.',
      later: 'Saved on this computer. It goes online as soon as the server can be reached.',
      unusable: 'Use 3 to 16 letters, numbers or spaces, with at least one letter.',
      refused: 'That name can’t be used. Please choose another.',
    }[result], wrong);
  });
  input.maxLength = 24;
  input.value = sync.nickname ?? '';
  if (sync.nicknameRefused) say(part, 'Your last choice can’t be used. Please choose another.', true);
}

function codePart(body: HTMLElement, sync: Sync): void {
  const part = section(body, 'Transfer code', 'Moves your progress to another browser or computer, and brings it back if this one loses it. Keep it private: whoever has it can play as you.');
  const row = add(part, 'div');
  row.className = 'code';
  const code = add(row, 'code', '•••••-•••••-•••••-•••••');
  const show = add(row, 'button', 'Show');
  show.addEventListener('click', () => {
    const hidden = show.textContent === 'Show';
    code.textContent = hidden ? sync.code : '•••••-•••••-•••••-•••••';
    show.textContent = hidden ? 'Hide' : 'Show';
  });
  add(row, 'button', 'Copy').addEventListener('click', () => {
    navigator.clipboard.writeText(sync.code).then(
      () => say(part, 'Copied. Write it down somewhere safe.'),
      () => say(part, 'Copying is blocked here. Press Show and write it down.', true),
    );
  });
}

function restorePart(body: HTMLElement, sync: Sync, draw: (message: string) => void): void {
  const part = section(body, 'Use a code from elsewhere', 'The runs of this browser join that player.');
  const input = field(part, 'Transfer code', 'Use', async (text) => {
    const result = await sync.restore(text);
    if (result === 'done') return draw(`Welcome back${sync.nickname ? `, ${sync.nickname}` : ''}. Your progress is here.`);
    say(part, {
      incomplete: 'That isn’t a complete code. It has four groups of five letters and numbers.',
      same: 'That is the code of this browser. Use it in the other one.',
      unknown: 'No player has this code. Please check it.',
      offline: 'The server can’t be reached. Try again later.',
    }[result], true);
  });
  input.placeholder = 'XXXXX-XXXXX-XXXXX-XXXXX';
}

function deletePart(body: HTMLElement, sync: Sync, draw: (message: string) => void): void {
  const part = section(body, 'Delete my data', 'Removes your player, runs and settings from the server, and your scores from this browser.');
  const row = add(part, 'div');
  const ask = add(row, 'button', 'Delete my data');
  ask.className = 'danger';
  ask.addEventListener('click', () => {
    row.replaceChildren();
    add(row, 'span', 'This can’t be undone.');
    const keep = add(row, 'button', 'Keep it');
    const remove = add(row, 'button', 'Delete everything');
    remove.className = 'danger';
    keep.addEventListener('click', () => (row.replaceChildren(ask), ask.focus()));
    remove.addEventListener('click', async () => {
      remove.disabled = true;
      if ((await sync.forget()) === 'done') return draw('Everything about you is deleted.');
      remove.disabled = false;
      say(part, 'The server can’t be reached, so nothing was deleted. Try again later.', true);
    });
    keep.focus();
  });
}
