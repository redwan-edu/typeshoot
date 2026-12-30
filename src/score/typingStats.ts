/** Letters that make up one word when speed is measured. The same everywhere in the world. */
export const LETTERS_PER_WORD = 5;
/** A longer pause isn't typing: you were waiting, or getting out of the way. Only so many seconds of it count for your speed. */
export const LONGEST_PAUSE = 2;
/** Your rhythm is worked out of the last letters: at most and at least so many. */
const RHYTHM = { of: 40, from: 10 } as const;

/** A word you type. Always the same object for the same word on the screen. */
interface Typed {
  readonly text: string;
}

/** One key you pressed. Times are in seconds. */
export interface Key {
  /** The word it went to, or null if nothing on the screen began with it. */
  readonly word: WordStory | null;
  /** Its place in the word. */
  readonly place: number;
  readonly typed: string;
  /** What it should have been. */
  readonly wanted: string | null;
  /** Counted from the start of the run. */
  readonly at: number;
  /** The same, without the time in which there was nothing to type. */
  readonly active: number;
  /** And without the long pauses. */
  readonly spent: number;
}

/** Why a word was missed: whoever wore it hit you, it was the shield you didn't raise, or you let go of it. */
export type Missed = 'hit' | 'shield' | 'dropped';

/** What became of a word you typed, or should have typed. */
export interface WordStory {
  readonly text: string;
  readonly keys: Key[];
  /** How many of its letters are done. */
  done: number;
  /** How many of them were right at the first try. */
  clean: number;
  /** It was taken from you before you could finish it, by an explosion for example. */
  taken: boolean;
  /** Because of this word you were hit so many times. */
  missed: Partial<Record<Missed, number>>;
}

/** Whether the key before went wrong in the same place of the word. Then the right one is only a correction. */
export const isMistake = (before: Key | undefined, place: number): boolean => before !== undefined && before.place === place && before.typed !== before.wanted;

/** Everything about how someone types during one run, key by key. `typingReport` works it out. */
export class TypingStats {
  correct = 0;
  wrong = 0;
  /**
   * What your speed is made of: letters of the words you finished, spaces included, that were right at the first try.
   * A letter you mistyped doesn't count, and neither does anything in a word that was never finished.
   */
  counted = 0;
  /** Seconds those took: the time in which there was something to type, without the long pauses. */
  counting = 0;
  /** Seconds in which there was something to type. */
  time = 0;
  /** Seconds since the run began, in your own time: slow motion doesn't change it. */
  clock = 0;
  readonly keys: Key[] = [];
  readonly words: WordStory[] = [];
  /** For each second of the run, how much of it counts for your speed. */
  readonly spent: number[] = [];
  private readonly missed = new Map<string, number>();
  /** Seconds with something to type since the last key. */
  private pause = 0;
  private readonly stories = new Map<Typed, WordStory>();

  /** Time goes by. `something` tells whether there is anything to type. */
  pass(seconds: number, something: boolean): void {
    if (something) {
      this.time += seconds;
      // Before the first key you are only looking around.
      const counts = this.keys.length === 0 ? 0 : Math.max(0, Math.min(seconds, LONGEST_PAUSE - this.pause));
      this.pause += seconds;
      this.counting += counts;
      const second = Math.floor(this.clock);
      while (this.spent.length <= second) this.spent.push(0);
      this.spent[second]! += counts;
    }
    this.clock += seconds;
  }

  /** The right key. `late` is how many seconds after the last `pass` it was pressed, so the picture rate doesn't blur it. */
  hit(word: Typed, place: number, late = 0): void {
    this.correct++;
    const story = this.storyOf(word);
    const letter = word.text[place]!;
    if (!isMistake(story.keys.at(-1), place)) story.clean++;
    this.note(story, place, letter, letter, late);
    story.done = place + 1;
    if (story.done === word.text.length) this.counted += story.clean;
  }

  /** A wrong key. Without a word there was nothing that began with it. */
  miss(word: Typed | null, place: number, typed: string, late = 0): void {
    this.wrong++;
    const wanted = word ? word.text[place]! : null;
    if (wanted) this.missed.set(wanted, (this.missed.get(wanted) ?? 0) + 1);
    this.note(word && this.storyOf(word), place, typed, wanted, late);
  }

  /** You didn't type this word in time. */
  lose(word: Typed, why: Missed): void {
    const { missed } = this.storyOf(word);
    missed[why] = (missed[why] ?? 0) + 1;
  }

  /** Something else took this word away. */
  take(word: Typed): void {
    const story = this.stories.get(word);
    if (story) story.taken = true;
  }

  private note(word: WordStory | null, place: number, typed: string, wanted: string | null, late: number): void {
    const key: Key = { word, place, typed, wanted, at: this.clock + late, active: this.time + late, spent: this.counting + late };
    this.keys.push(key);
    word?.keys.push(key);
    this.pause = -late;
  }

  private storyOf(word: Typed): WordStory {
    let story = this.stories.get(word);
    if (!story) {
      story = { text: word.text, keys: [], done: 0, clean: 0, taken: false, missed: {} };
      this.stories.set(word, story);
      this.words.push(story);
    }
    return story;
  }

  /** Correct letters out of all letters pressed, 0 to 1. */
  get accuracy(): number {
    const all = this.correct + this.wrong;
    return all === 0 ? 0 : this.correct / all;
  }

  /** Words per minute. */
  get speed(): number {
    return this.counting === 0 ? 0 : this.counted / LETTERS_PER_WORD / (this.counting / 60);
  }

  /** Your usual time from one letter of a word to the next, in seconds. Null until there is enough to go by. */
  get rhythm(): number | null {
    const steps: number[] = [];
    for (let i = this.keys.length - 1; i > 0 && steps.length < RHYTHM.of; i--) {
      const [before, key] = [this.keys[i - 1]!, this.keys[i]!];
      if (key.word && key.word === before.word && key.typed === key.wanted && before.typed === before.wanted) steps.push(key.active - before.active);
    }
    return steps.length < RHYTHM.from ? null : steps.sort((a, b) => a - b)[steps.length >> 1]!;
  }

  /** The letters missed most often, worst first. */
  worst(most = 3): { letter: string; times: number }[] {
    return [...this.missed].filter(([letter]) => letter !== ' ').map(([letter, times]) => ({ letter, times })).sort((a, b) => b.times - a.times || a.letter.localeCompare(b.letter)).slice(0, most);
  }
}
