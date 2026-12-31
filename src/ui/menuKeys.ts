/** Arrow keys in the menus: up and down go from row to row, left and right within one. Tab works as everywhere. */

const CONTROLS = 'button:not(:disabled), input:not(:disabled), select, a, [tabindex="0"]';
/** What belongs together on one line. */
const ROWS = '.choice, .links, label, .row';

/** The place to go to from `at` in rows of these sizes. Wraps around at the top and the bottom. */
export function step(rows: readonly number[], at: readonly [row: number, column: number], key: string): [row: number, column: number] {
  const [row, column] = at;
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const size = rows[row]!;
    return [row, (column + (key === 'ArrowRight' ? 1 : -1) + size) % size];
  }
  const next = (row + (key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
  return [next, Math.min(column, rows[next]! - 1)];
}

export function listenToMenuKeys(screen: HTMLElement): void {
  addEventListener('keydown', (e) => {
    if (screen.hidden || screen.inert || e.ctrlKey || e.altKey || e.metaKey) return;
    const { target } = e;
    const onInput = target instanceof HTMLInputElement || target instanceof HTMLSelectElement;
    const sideways = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    if (!sideways && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') {
      // Enter ticks a box as well as the space bar does.
      if (e.key === 'Enter' && target instanceof HTMLInputElement && target.type === 'checkbox') target.click();
      return;
    }
    // Sliders, lists and text use these keys themselves.
    if (sideways && onInput) return;
    // A long table scrolls first.
    if (!sideways && target instanceof HTMLElement && target.matches('.scroll')) {
      const end = e.key === 'ArrowDown' ? target.scrollTop + target.clientHeight >= target.scrollHeight - 2 : target.scrollTop <= 0;
      if (!end) return;
    }
    const rows = new Map<Element, HTMLElement[]>();
    for (const one of screen.querySelectorAll<HTMLElement>(CONTROLS)) {
      if (one.offsetParent === null) continue;
      const row = one.closest(ROWS) ?? one;
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row)!.push(one);
    }
    const lines = [...rows.values()];
    if (lines.length === 0) return;
    e.preventDefault();
    const row = lines.findIndex((line) => line.includes(target as HTMLElement));
    if (row < 0) return lines[0]![0]!.focus();
    const [to, column] = step(lines.map((line) => line.length), [row, lines[row]!.indexOf(target as HTMLElement)], e.key);
    const line = lines[to]!;
    // Coming from another row, the choice that is made already comes first.
    const chosen = to === row ? undefined : line.find((one) => one.getAttribute('aria-pressed') === 'true');
    (chosen ?? line[column]!).focus();
  });
}
