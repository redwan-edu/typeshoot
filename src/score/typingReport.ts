import { LETTERS_PER_WORD, LONGEST_PAUSE, isMistake, type Key, type Missed, type TypingStats, type WordStory } from './typingStats';

/** Seconds of the window in which your best speed is measured. */
const BEST_OVER = 10;
/** Most points of the curve. */
const POINTS = 90;

/** What kind of slip a wrong key was. */
export type Slip = 'neighbour' | 'twice' | 'ahead' | 'other';

export interface LetterReport {
  readonly letter: string;
  /** How often it was asked for: right and wrong keys together. */
  readonly times: number;
  readonly wrong: number;
  /** What you pressed in its place, most often first. */
  readonly instead: readonly { readonly letter: string; readonly times: number }[];
  /** Seconds from the letter before to this one, or null if it was never in the middle of a word. */
  readonly seconds: number | null;
}

export interface MissedWord {
  readonly text: string;
  /** How many of its letters you had. */
  readonly done: number;
  readonly why: Missed;
  readonly times: number;
}

export interface TypingReport {
  /** Words per minute: letters right at the first try, in words you finished. Long pauses don't count. */
  readonly speed: number;
  /** Every key you pressed, right or wrong, in the same time. */
  readonly raw: number;
  /** While your fingers were in the middle of a word, without looking for the next one. */
  readonly flowing: number;
  /** The best ten seconds. */
  readonly best: number;
  /** 0 to 1. */
  readonly accuracy: number;
  /** How even your rhythm is, 0 to 1. */
  readonly evenness: number;
  /** Seconds from the last letter of one word to the first of the next. */
  readonly finding: number | null;
  readonly right: number;
  readonly wrong: number;
  /** Wrong keys that belonged to no word at all. */
  readonly stray: number;
  readonly mistakes: {
    /** Places where you went wrong, however many wrong keys it took. */
    readonly places: number;
    /** Put right with the very next key, or in the end. */
    readonly atOnce: number;
    readonly corrected: number;
    /** Seconds from the first wrong key to the right one. */
    readonly seconds: number | null;
    readonly slips: Readonly<Record<Slip, number>>;
  };
  readonly letters: readonly LetterReport[];
  /** Accuracy of each hand, or null if it wasn't needed. */
  readonly hands: { readonly left: number | null; readonly right: number | null };
  /** Two letters in a row that take you longest. */
  readonly slowPairs: readonly { readonly pair: string; readonly seconds: number }[];
  readonly words: {
    readonly finished: number;
    /** Without a single wrong key. */
    readonly clean: number;
    readonly missed: readonly MissedWord[];
    /** Finished, but not without mistakes. The worst first. `wrong` holds the places of the letters. */
    readonly stumbled: readonly { readonly text: string; readonly wrong: readonly number[]; readonly keys: number }[];
    readonly fastest: { readonly text: string; readonly speed: number } | null;
    readonly slowest: { readonly text: string; readonly speed: number } | null;
  };
  /** Speed over time. `speed` is null where you typed nothing. */
  readonly curve: readonly { readonly at: number; readonly speed: number | null; readonly wrong: number }[];
  /** When you pressed a wrong key. */
  readonly wrongAt: readonly number[];
  /** Seconds that the run lasted. */
  readonly lasted: number;
}

const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const LEFT = new Set('qwertasdfgzxcvb');

/** Where a key is on the keyboard, in keys from the top left. Every row stands a little further to the right. */
function placeOf(letter: string): { x: number; y: number } | null {
  const y = ROWS.findIndex((row) => row.includes(letter));
  return y < 0 ? null : { x: ROWS[y]!.indexOf(letter) + [0, 0.25, 0.75][y]!, y };
}

export function areNeighbours(a: string, b: string): boolean {
  const [p, q] = [placeOf(a), placeOf(b)];
  return a !== b && p !== null && q !== null && Math.hypot(p.x - q.x, p.y - q.y) < 1.3;
}

const wpm = (letters: number, seconds: number): number => (seconds > 0 ? letters / LETTERS_PER_WORD / (seconds / 60) : 0);
const mean = (list: readonly number[]): number | null => (list.length === 0 ? null : list.reduce((a, b) => a + b, 0) / list.length);
function median(list: readonly number[]): number | null {
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2;
}
const share = (part: number, whole: number): number => (whole === 0 ? 0 : part / whole);

/** Works out everything there is to say about how you typed. */
export function typingReport(stats: TypingStats): TypingReport {
  const { keys, words, correct, wrong, counting } = stats;
  const counted = countedKeys(words);
  // The time between two letters that belong together, with nothing wrong in between.
  const steps = keys.flatMap((key, i) => {
    const before = keys[i - 1];
    if (!before || key.word === null || before.word !== key.word || before.typed !== before.wanted || key.typed !== key.wanted) return [];
    const seconds = key.active - before.active;
    return seconds <= LONGEST_PAUSE ? [{ from: before.typed, to: key.typed, seconds }] : [];
  });
  const gaps = steps.map((s) => s.seconds);
  const typing = gaps.reduce((a, b) => a + b, 0);
  const finding = keys.flatMap((key, i) => {
    const before = keys[i - 1];
    return before && key.word && before.word && key.word !== before.word && key.place === 0 && before.word.done >= before.word.text.length && key.typed === key.wanted ? [key.active - before.active] : [];
  });
  return {
    speed: stats.speed, raw: wpm(correct + wrong, counting), flowing: wpm(gaps.length, typing), best: bestSpeed(counted, stats.speed), accuracy: stats.accuracy, evenness: evenness(gaps),
    finding: median(finding), right: correct, wrong, stray: keys.filter((k) => k.wanted === null).length,
    mistakes: mistakesIn(keys), letters: lettersIn(keys, steps), hands: handsIn(keys), slowPairs: pairsIn(steps), words: wordsIn(words),
    curve: curveOf(stats, counted), wrongAt: keys.filter((k) => k.typed !== k.wanted).map((k) => k.at), lasted: stats.clock,
  };
}

/** The keys your speed is made of, in the order you pressed them. */
function countedKeys(words: readonly WordStory[]): Key[] {
  return words
    .filter((w) => w.done >= w.text.length)
    .flatMap(({ keys }) => keys.filter((key, i) => key.typed === key.wanted && !isMistake(keys[i - 1], key.place)))
    .sort((a, b) => a.at - b.at);
}

/** The most letters that count in any ten seconds of typing. */
function bestSpeed(counted: readonly Key[], overall: number): number {
  let most = 0;
  for (let from = 0, to = 0; to < counted.length; to++) {
    while (counted[to]!.spent - counted[from]!.spent > BEST_OVER) from++;
    if (counted[to]!.spent >= BEST_OVER) most = Math.max(most, to - from + 1);
  }
  return Math.max(overall, wpm(most, BEST_OVER));
}

/** 1 for a rhythm like a clock. The less even the time between letters, the closer to 0. */
function evenness(gaps: readonly number[]): number {
  const middle = mean(gaps);
  if (middle === null || middle === 0 || gaps.length < 2) return 0;
  const spread = Math.sqrt(gaps.reduce((sum, g) => sum + (g - middle) ** 2, 0) / gaps.length) / middle;
  return 1 - Math.tanh(spread + spread ** 3 / 3 + spread ** 5 / 5);
}

export function slipOf(key: Key): Slip {
  const { word, place, typed, wanted } = key;
  if (!word || !wanted) return 'other';
  if (place > 0 && typed === word.text[place - 1]) return 'twice';
  if (typed === word.text[place + 1]) return 'ahead';
  return areNeighbours(typed, wanted) ? 'neighbour' : 'other';
}

function mistakesIn(keys: readonly Key[]): TypingReport['mistakes'] {
  const slips: Record<Slip, number> = { neighbour: 0, twice: 0, ahead: 0, other: 0 };
  const open = new Map<WordStory, { place: number; since: number; keys: number }>();
  const took: number[] = [];
  let [places, atOnce] = [0, 0];
  for (const key of keys) {
    const { word, place, active } = key;
    if (!word) continue;
    const mistake = open.get(word);
    if (key.typed !== key.wanted) {
      slips[slipOf(key)]++;
      if (mistake?.place === place) mistake.keys++;
      else {
        open.set(word, { place, since: active, keys: 1 });
        places++;
      }
    } else if (mistake?.place === place) {
      took.push(active - mistake.since);
      if (mistake.keys === 1) atOnce++;
      open.delete(word);
    }
  }
  return { places, atOnce, corrected: took.length, seconds: median(took), slips };
}

function lettersIn(keys: readonly Key[], steps: readonly { to: string; seconds: number }[]): LetterReport[] {
  const all = new Map<string, { times: number; wrong: number; instead: Map<string, number>; seconds: number[] }>();
  for (const { wanted, typed } of keys) {
    if (!wanted) continue;
    let letter = all.get(wanted);
    if (!letter) all.set(wanted, (letter = { times: 0, wrong: 0, instead: new Map(), seconds: [] }));
    letter.times++;
    if (typed === wanted) continue;
    letter.wrong++;
    letter.instead.set(typed, (letter.instead.get(typed) ?? 0) + 1);
  }
  for (const { to, seconds } of steps) all.get(to)!.seconds.push(seconds);
  return [...all]
    .map(([letter, { times, wrong, instead, seconds }]) => ({
      letter, times, wrong, seconds: median(seconds),
      instead: [...instead].map(([other, count]) => ({ letter: other, times: count })).sort((a, b) => b.times - a.times || a.letter.localeCompare(b.letter)),
    }))
    .sort((a, b) => b.wrong - a.wrong || b.wrong / b.times - a.wrong / a.times || a.letter.localeCompare(b.letter));
}

function handsIn(keys: readonly Key[]): TypingReport['hands'] {
  const accuracy = (left: boolean) => {
    const mine = keys.filter((k) => k.wanted && k.wanted !== ' ' && LEFT.has(k.wanted) === left);
    return mine.length === 0 ? null : share(mine.filter((k) => k.typed === k.wanted).length, mine.length);
  };
  return { left: accuracy(true), right: accuracy(false) };
}

function pairsIn(steps: readonly { from: string; to: string; seconds: number }[]): TypingReport['slowPairs'] {
  const all = new Map<string, number[]>();
  for (const { from, to, seconds } of steps) all.set(from + to, [...(all.get(from + to) ?? []), seconds]);
  // Once can be chance.
  return [...all].filter(([, list]) => list.length >= 2).map(([pair, list]) => ({ pair, seconds: median(list)! })).sort((a, b) => b.seconds - a.seconds || a.pair.localeCompare(b.pair)).slice(0, 5);
}

function wordsIn(words: readonly WordStory[]): TypingReport['words'] {
  const finished = words.filter((w) => w.keys.length > 0 && w.done >= w.text.length);
  const wrongIn = (w: WordStory) => w.keys.filter((k) => k.typed !== k.wanted);
  const missed = new Map<string, MissedWord>();
  for (const w of words) {
    const reasons: Partial<Record<Missed, number>> = { ...w.missed };
    // Begun and never finished, though nobody took it away.
    if (Object.keys(reasons).length === 0 && w.done > 0 && w.done < w.text.length && !w.taken) reasons.dropped = 1;
    for (const [why, times] of Object.entries(reasons) as [Missed, number][]) {
      const before = missed.get(`${w.text} ${why}`);
      missed.set(`${w.text} ${why}`, { text: w.text, done: Math.max(w.done, before?.done ?? 0), why, times: times + (before?.times ?? 0) });
    }
  }
  const timed = finished
    .filter((w) => w.text.length >= 4)
    .map((w) => ({ text: w.text, speed: wpm(w.text.length - 1, w.keys.at(-1)!.active - w.keys[0]!.active) }))
    .filter(({ speed }) => speed > 0)
    .sort((a, b) => b.speed - a.speed);
  return {
    finished: finished.length, clean: finished.filter((w) => wrongIn(w).length === 0).length,
    missed: [...missed.values()].sort((a, b) => b.times - a.times || b.text.length - a.text.length),
    stumbled: finished.map((w) => ({ text: w.text, wrong: [...new Set(wrongIn(w).map((k) => k.place))].sort((a, b) => a - b), keys: wrongIn(w).length })).filter((w) => w.keys > 0).sort((a, b) => b.keys - a.keys),
    fastest: timed[0] ?? null, slowest: timed.length > 1 ? timed.at(-1)! : null,
  };
}

/** Your speed around each moment. The window grows with the length of the run, so the curve stays readable. */
function curveOf({ keys, spent, clock }: TypingStats, counted: readonly Key[]): TypingReport['curve'] {
  if (clock < 2) return [];
  const count = Math.min(POINTS, Math.max(12, Math.ceil(clock)));
  const half = Math.max(3, clock / 36);
  const curve: { at: number; speed: number | null; wrong: number }[] = [];
  const within = (list: readonly Key[], from: number, to: number) => list.filter((k) => k.at >= from && k.at <= to);
  for (let i = 0; i < count; i++) {
    const at = (clock * i) / (count - 1);
    const [from, to] = [Math.max(0, at - half), Math.min(clock, at + half)];
    let busy = 0;
    for (let s = Math.floor(from); s < Math.min(spent.length, Math.ceil(to)); s++) busy += spent[s]! * (Math.min(s + 1, to) - Math.max(s, from));
    const wrong = within(keys, from, to).filter((k) => k.typed !== k.wanted).length;
    curve.push({ at, speed: busy < Math.min(1, (to - from) / 4) ? null : wpm(within(counted, from, to).length, busy), wrong });
  }
  return curve;
}
