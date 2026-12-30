import type { LetterReport, MissedWord, Slip, TypingReport } from '../score/typingReport';

const KEYS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const SLIPS: Record<Slip, string> = { neighbour: 'The key next to it', twice: 'The same key twice', ahead: 'One letter ahead', other: 'Another key' };
const WHY: Record<MissedWord['why'], string> = { hit: 'hit you', shield: 'no shield', dropped: 'not finished' };
/** So many words fit into each list. */
const LISTED = 7;

const whole = (value: number) => `${Math.round(value)}`;
const percent = (value: number) => `${Math.round(value * 100)}%`;
/** 97.4% rather than 97%, because close to 100 the difference counts. */
const exact = (value: number) => `${(value * 100).toFixed(value === 1 || value === 0 ? 0 : 1)}%`;
const seconds = (value: number | null) => (value === null ? '–' : `${value.toFixed(2)} s`);
const clock = (value: number) => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
/** The name of a key. */
const keyName = (letter: string) => (letter === ' ' ? 'Space' : letter.toUpperCase());
const pairName = (pair: string) => (pair.includes(' ') ? [...pair].map(keyName).join('+') : pair.toUpperCase());
const times = (count: number, what: string, more = `${what}s`) => `${count} ${count === 1 ? what : more}`;

function add<K extends keyof HTMLElementTagNameMap>(parent: Element, tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  parent.append(element);
  return element;
}

/** How you typed, down to the single key. */
export function showReport(report: TypingReport, root: HTMLElement): void {
  if (report.right + report.wrong === 0) {
    add(root, 'p', 'nothing', 'You didn\u2019t type a single letter this time.');
    return;
  }
  const tip = add(document.body, 'div', 'tip');
  tip.hidden = true;
  // It stands on top of everything, and goes with the page it belongs to.
  new MutationObserver((_, watcher) => root.isConnected || (tip.remove(), watcher.disconnect())).observe(document.getElementById('screen')!, { childList: true });
  figures(report, root);
  curve(report, root, tip);
  const row = add(root, 'div', 'parts');
  keyboard(report, add(row, 'section'), tip);
  mistakes(report, add(row, 'section'));
  words(report, add(row, 'section'));
}

function figures({ speed, raw, best, flowing, accuracy, evenness, finding, right, wrong }: TypingReport, root: HTMLElement): void {
  const list = add(root, 'dl', 'figures');
  const figure = (name: string, value: string, note: string) => {
    const box = add(list, 'div');
    add(box, 'dt', '', name);
    add(box, 'dd', '', value);
    add(box, 'dd', 'note', note);
  };
  figure('Words per minute', whole(speed), 'without mistyped letters');
  figure('With wrong keys', whole(raw), 'every key counted');
  figure('Best 10 seconds', whole(best), 'words per minute');
  figure('Inside a word', whole(flowing), 'without looking');
  figure('Accuracy', exact(accuracy), `${right} right, ${wrong} wrong`);
  figure('Even rhythm', percent(evenness), 'letter to letter');
  figure('Next word found', seconds(finding), 'after the last one');
}

/** Speed over time, and below it a line for every wrong key. */
function curve({ curve: points, wrongAt, lasted, speed }: TypingReport, root: HTMLElement, tip: HTMLElement): void {
  const known = points.filter((p) => p.speed !== null);
  if (known.length < 3) return;
  const figure = add(root, 'figure', 'curve');
  const caption = add(figure, 'figcaption');
  add(caption, 'strong', '', 'Your speed over the run');
  add(caption, 'span', 'line', 'Words per minute');
  if (wrongAt.length > 0) add(caption, 'span', 'tick', 'Wrong key');
  const plot = add(figure, 'div', 'plot');
  const step = [10, 20, 25, 50, 100].find((s) => s * 3 >= Math.max(...known.map((p) => p.speed!)))! || 100;
  const top = step * 3;
  for (let i = 0; i <= 3; i++) add(plot, 'span', 'level', `${i * step}`).style.bottom = `${(i / 3) * 100}%`;
  const across = (at: number) => (at / lasted) * 100;
  let line = '';
  let area = '';
  let from: number | null = null;
  points.forEach(({ at, speed: value }, i) => {
    const before = points[i - 1];
    if (value === null) {
      if (from !== null) area += `L${across(before!.at)} 100L${from} 100Z`;
      from = null;
      return;
    }
    const spot = `${across(at).toFixed(2)} ${(100 - Math.min(1, value / top) * 100).toFixed(2)}`;
    line += `${from === null ? 'M' : 'L'}${spot}`;
    area += `${from === null ? 'M' : 'L'}${spot}`;
    from ??= across(at);
  });
  if (from !== null) area += `L100 100L${from} 100Z`;
  plot.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Your speed over the run, ${whole(speed)} words per minute on average"><path class="area" d="${area}"/><path class="line" d="${line}"/></svg>`);
  const lane = add(figure, 'div', 'lane');
  for (const at of wrongAt) add(lane, 'i').style.left = `${across(at)}%`;
  const scale = add(figure, 'div', 'scale');
  const every = [5, 10, 15, 30, 60, 120, 300, 600].find((s) => lasted / s <= 9) ?? 1200;
  for (let at = 0; at <= lasted; at += every) add(scale, 'span', at > lasted * 0.97 ? 'end' : '', clock(at)).style.left = `${across(at)}%`;

  const hair = add(plot, 'div', 'hair');
  const dot = add(plot, 'div', 'dot');
  hair.hidden = dot.hidden = true;
  plot.addEventListener('pointermove', (e) => {
    const { left, width } = plot.getBoundingClientRect();
    const at = Math.min(1, Math.max(0, (e.clientX - left) / width)) * lasted;
    const point = points.reduce((best, p) => (Math.abs(p.at - at) < Math.abs(best.at - at) ? p : best));
    hair.hidden = tip.hidden = false;
    dot.hidden = point.speed === null;
    hair.style.left = dot.style.left = `${across(point.at)}%`;
    dot.style.bottom = `${Math.min(1, (point.speed ?? 0) / top) * 100}%`;
    say(tip, e, point.speed === null ? 'no typing' : `${whole(point.speed)} words per minute`, `${clock(point.at)}${point.wrong > 0 ? `, ${times(point.wrong, 'wrong key')} around here` : ''}`);
  });
  plot.addEventListener('pointerleave', () => (hair.hidden = dot.hidden = tip.hidden = true));
}

/** Which letters go wrong: the redder a key, the more often. */
function keyboard({ letters, hands, slowPairs }: TypingReport, root: HTMLElement, tip: HTMLElement): void {
  add(root, 'h2', '', 'Your keyboard');
  const board = add(root, 'div', 'board-keys');
  const most = Math.max(0.12, ...letters.filter((l) => l.times > 2).map((l) => l.wrong / l.times));
  // The space only when there was one to type: The Conductor's sentences have them.
  for (const row of letters.some((l) => l.letter === ' ') ? [...KEYS, ' '] : KEYS) {
    const line = add(board, 'div');
    for (const letter of row) {
      const key = add(line, 'span', letter === ' ' ? 'space' : '', keyName(letter));
      const report = letters.find((l) => l.letter === letter);
      if (!report) {
        key.classList.add('unused');
        continue;
      }
      const wrong = report.wrong / report.times;
      key.style.setProperty('--wrong', `${report.wrong === 0 ? 0 : (0.18 + 0.82 * Math.min(1, wrong / most)).toFixed(2)}`);
      key.addEventListener('pointermove', (e) => ((tip.hidden = false), say(tip, e, `${keyName(letter)}: ${report.wrong} of ${report.times} wrong`, details(report))));
      key.addEventListener('pointerleave', () => (tip.hidden = true));
    }
  }
  const legend = add(root, 'p', 'legend');
  add(legend, 'span', '', 'never wrong');
  add(legend, 'i');
  add(legend, 'span', '', `${percent(most)} wrong`);
  const facts = add(root, 'dl');
  if (hands.left !== null) fact(facts, 'Left hand', exact(hands.left));
  if (hands.right !== null) fact(facts, 'Right hand', exact(hands.right));
  const slow = letters.filter((l) => l.seconds !== null && l.times >= 3).sort((a, b) => b.seconds! - a.seconds!).slice(0, 3);
  if (slow.length > 0) fact(facts, 'Slowest letters', slow.map((l) => keyName(l.letter)).join('  '), slow.map((l) => `${keyName(l.letter)} ${seconds(l.seconds)}`).join(', '));
  if (slowPairs.length > 0) fact(facts, 'Slowest pairs', slowPairs.slice(0, 3).map((p) => pairName(p.pair)).join('  '), slowPairs.map((p) => `${pairName(p.pair)} ${seconds(p.seconds)}`).join(', '));
}

function details({ instead, seconds: took }: LetterReport): string {
  const others = instead.slice(0, 4).map(({ letter, times: count }) => `${keyName(letter)}${count > 1 ? ` \u00d7${count}` : ''}`).join(', ');
  return [others && `You pressed ${others}`, took !== null && `${seconds(took)} to reach it`].filter(Boolean).join('. ');
}

function mistakes({ mistakes: { places, atOnce, corrected, seconds: took, slips }, letters, stray, wrong }: TypingReport, root: HTMLElement): void {
  add(root, 'h2', '', 'Mistakes');
  if (wrong === 0) {
    add(root, 'p', '', 'Not a single wrong key. Perfect.');
    return;
  }
  const facts = add(root, 'dl');
  fact(facts, 'Wrong keys', `${wrong}`);
  fact(facts, 'Corrected', `${corrected} of ${places}`, 'Places in a word where you went wrong, and then found the right key');
  fact(facts, 'With the very next key', `${atOnce}`);
  fact(facts, 'Time to correct', seconds(took));
  if (stray > 0) fact(facts, 'No word began with it', `${stray}`);
  const swaps = letters.flatMap((l) => l.instead.map((i) => ({ wanted: l.letter, typed: i.letter, count: i.times }))).sort((a, b) => b.count - a.count).slice(0, 6);
  if (swaps.length > 0) {
    add(root, 'h3', '', 'Typed instead');
    const list = add(root, 'ul', 'swaps');
    for (const { wanted, typed, count } of swaps) {
      const item = add(list, 'li');
      add(item, 'kbd', '', keyName(wanted));
      add(item, 'span', '', '\u2192');
      add(item, 'kbd', 'bad', keyName(typed));
      if (count > 1) add(item, 'span', '', `\u00d7${count}`);
      item.setAttribute('aria-label', `${keyName(typed)} instead of ${keyName(wanted)}, ${times(count, 'time')}`);
    }
  }
  const total = Object.values(slips).reduce((a, b) => a + b, 0);
  if (total === 0) return;
  add(root, 'h3', '', 'What went wrong');
  const bars = add(root, 'div', 'bars');
  for (const [slip, count] of (Object.entries(slips) as [Slip, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])) {
    add(bars, 'span', '', SLIPS[slip]);
    add(add(bars, 'div'), 'i').style.width = `${(count / total) * 100}%`;
    add(bars, 'b', '', `${count}`);
  }
}

function words({ words: { finished, clean, missed, stumbled, fastest, slowest } }: TypingReport, root: HTMLElement): void {
  add(root, 'h2', '', 'Words');
  const facts = add(root, 'dl');
  fact(facts, 'Finished', `${finished}`);
  fact(facts, 'Without a mistake', `${clean}`);
  if (fastest) fact(facts, 'Fastest', `${fastest.text} ${whole(fastest.speed)}`, 'Words per minute');
  if (slowest) fact(facts, 'Slowest', `${slowest.text} ${whole(slowest.speed)}`, 'Words per minute');
  if (missed.length > 0) {
    add(root, 'h3', '', 'Missed');
    const list = add(root, 'ul', 'missed');
    for (const { text, done, why, times: count } of missed.slice(0, LISTED)) {
      const item = add(list, 'li');
      add(item, 'b', '', text.slice(0, done));
      item.append(text.slice(done));
      add(item, 'small', '', `${WHY[why]}${count > 1 ? ` \u00d7${count}` : ''}`);
    }
    if (missed.length > LISTED) add(list, 'li', 'more', `and ${missed.length - LISTED} more`);
  }
  if (stumbled.length > 0) {
    add(root, 'h3', '', 'Mistyped');
    const list = add(root, 'ul', 'stumbled');
    for (const { text, wrong } of stumbled.slice(0, LISTED)) {
      const item = add(list, 'li');
      [...text].forEach((letter, i) => (wrong.includes(i) ? add(item, 'em', '', letter) : item.append(letter)));
    }
    if (stumbled.length > LISTED) add(list, 'li', 'more', `and ${stumbled.length - LISTED} more`);
  }
}

function fact(list: HTMLElement, name: string, value: string, title = ''): void {
  add(list, 'dt', '', name).title = title;
  add(list, 'dd', '', value).title = title;
}

/** Shows this next to the mouse, on the side where there is room. */
function say(tip: HTMLElement, { clientX, clientY }: PointerEvent, first: string, second: string): void {
  tip.replaceChildren();
  add(tip, 'strong', '', first);
  if (second) add(tip, 'span', '', second);
  const { offsetWidth, offsetHeight } = tip;
  tip.style.transform = `translate(${Math.min(innerWidth - offsetWidth - 8, clientX + 14)}px, ${Math.max(8, clientY - offsetHeight - 12)}px)`;
}
