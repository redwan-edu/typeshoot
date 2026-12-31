/** What you see of the server: a small sign in the menu and the leaderboards. */
import { DIFFICULTIES, type Difficulty } from '../config/tuning';
import { signInOpen } from '../data/account';
import { PLACES, type Entry, type Period } from '../data/protocol';
import type { Sync } from '../data/sync';
import { board } from './flaps';
import { SOON, TROUBLE, add, button, type Page } from './parts';

const NAMES = { synced: 'Synced', waiting: 'Waiting', offline: 'Offline' } as const;

export function showStatus(sync: Sync): void {
  const sign = document.getElementById('sync')!;
  // Without an account there is nothing to send.
  sign.hidden = !sync.account;
  sign.dataset.status = sync.status;
  sign.textContent = NAMES[sync.status];
  sign.title =
    sync.status === 'synced' ? 'Everything is saved online.'
    : sync.waiting > 0 ? 'Everything is saved on this computer and goes online as soon as possible.'
    : 'The server can’t be reached. You can play as usual.';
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
    if (typeof entries === 'string') {
      add(place, 'p', TROUBLE[entries]);
      return void button(place, 'Try again', load);
    }
    if (entries.length === 0) {
      add(place, 'p', `Nobody has a score on ${capital(difficulty)} ${period === 'week' ? 'this week' : 'yet'}.${signInOpen() ? ' Be the first.' : ''}`);
    } else {
      drawTable(place, entries, still);
      if (!still) turns();
    }
    if (!sync.account && !signInOpen()) add(place, 'p', SOON);
    else if (!sync.nickname) {
      const hint = add(place, 'p', sync.account ? 'Only players with a nickname are listed. ' : 'Sign in to join the leaderboards. ');
      button(hint, sync.account ? 'Choose yours' : 'Sign in', openPlayer);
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
