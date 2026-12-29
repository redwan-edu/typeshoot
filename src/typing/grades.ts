import { WORDS_BY_TIER } from './wordLists';

/** The finger of each key, from the left little finger to the right one. */
const FINGER: Record<string, number> = {};
['qaz', 'wsx', 'edc', 'rfvtgb', 'yhnujm', 'ik', 'ol', 'p'].forEach((keys, finger) => [...keys].forEach((key) => (FINGER[key] = finger)));
const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const rowOf = (key: string) => ROWS.findIndex((row) => row.includes(key));
const isLeft = (key: string) => FINGER[key]! < 4;

/** What a key costs on top of 1: for its row, for keys you rarely need, and for the two little fingers. */
const KEY = { rows: [0.15, 0, 0.3], rarest: 'qzx', rare: 0.6, seldom: 'pjvby', less: 0.25, little: 0.1 } as const;
/** What two keys in a row cost: the same key again, the same finger on another key, and the same hand. `far` is for a jump over a row. */
const PAIR = { twice: -0.3, finger: 0.8, fingerFar: 1.4, hand: 0.15, handFar: 0.6 } as const;

/** How hard a word is to type. Every letter counts 1, and a little more for awkward keys and for awkward steps from one key to the next. */
export function effort(word: string): number {
  let sum = 0;
  for (let i = 0; i < word.length; i++) {
    const [key, before] = [word[i]!, word[i - 1]];
    sum += 1 + KEY.rows[rowOf(key)]! + (KEY.rarest.includes(key) ? KEY.rare : KEY.seldom.includes(key) ? KEY.less : 0);
    if (FINGER[key] === 0 || FINGER[key] === 7) sum += KEY.little;
    if (!before) continue;
    const far = Math.abs(rowOf(before) - rowOf(key)) > 1;
    if (before === key) sum += PAIR.twice;
    else if (FINGER[before] === FINGER[key]) sum += far ? PAIR.fingerFar : PAIR.finger;
    else if (isLeft(before) === isLeft(key)) sum += far ? PAIR.handFar : PAIR.hand;
  }
  return sum;
}

/** So many grades of words, each with equally many of them. */
export const GRADES = 10;

/** All words, sorted by how hard they are to type. Grade 1 is the first list, with words like "gut" and "kill". */
export const WORDS_BY_GRADE: readonly (readonly string[])[] = (() => {
  const sorted = [...new Set(WORDS_BY_TIER.flat())].map((word) => ({ word, cost: effort(word) })).sort((a, b) => a.cost - b.cost || (a.word < b.word ? -1 : 1)).map(({ word }) => word);
  return Array.from({ length: GRADES }, (_, i) => sorted.slice(Math.round((i * sorted.length) / GRADES), Math.round(((i + 1) * sorted.length) / GRADES)));
})();
