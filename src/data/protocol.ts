/** What the game and its server say to each other. Both sides use this file, so they can't disagree. */
import type { Difficulty } from '../config/tuning';

/** One finished run. */
export interface Run {
  /** Made by the game, and different for every run. However often a run is sent, it is stored once. */
  id: string;
  difficulty: Difficulty;
  score: number;
  kills: number;
  /** Keys that were right, spaces included, and keys that were wrong. The server works out the accuracy from them. */
  letters: number;
  typos: number;
  /** Letters right at the first try, in words that were finished: the speed is made of these. Versions before 1.1 don't send it. */
  clean?: number;
  /** Seconds in which there was something to type, without long pauses. */
  typingTime: number;
  bestCombo: number;
  /** Seconds survived. */
  duration: number;
  /** How often each letter was missed. */
  missed: Record<string, number>;
  /** Version of the game. */
  version: string;
  /** When it ended, in milliseconds since 1970. */
  playedAt: number;
}

export type Bests = Partial<Record<Difficulty, number>>;

/** `at` is when they were last changed, in milliseconds since 1970. */
export interface DatedSettings {
  chosen: Record<string, unknown>;
  at: number;
}

export interface SyncRequest {
  /** The account this browser believes to be signed in with. Left out right after signing in. */
  player?: string;
  nickname?: string;
  settings?: DatedSettings;
  runs?: Run[];
}

export interface SyncReply {
  user: { id: string; email: string };
  nickname: string | null;
  /** The nickname that was sent can't be used. */
  nicknameRefused: boolean;
  settings: DatedSettings | null;
  bests: Bests;
  /** Runs the server doesn't believe, by ID, with the reason. */
  refused: Record<string, string>;
}

export const PERIODS = ['all', 'week'] as const;
export type Period = (typeof PERIODS)[number];

export interface Entry {
  place: number;
  /** Null only for yourself, before you choose one. */
  nickname: string | null;
  score: number;
  kills: number;
  wpm: number;
  accuracy: number;
  you: boolean;
}

/** Runs sent at once. */
export const BATCH = 25;
/** Places shown on a leaderboard, besides your own. */
export const PLACES = 100;

/** Letters and numbers that can't be mistaken for each other. */
const SIGNS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A short number to tell players apart. Everybody may see it: it says nothing about the account. */
export async function tagOf(id: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`tag ${id}`)));
  const signs = [...hash.slice(0, 6)].map((byte) => SIGNS[byte % SIGNS.length]).join('');
  return `${signs.slice(0, 3)}-${signs.slice(3)}`;
}

/** Removes needless spaces. Returns null if it is too short, too long, or has signs that aren't allowed. */
export function tidyNickname(text: string): string | null {
  const name = text.normalize('NFC').trim().replace(/\s+/g, ' ');
  return /^[\p{L}\p{M}\p{N} _.-]{3,16}$/u.test(name) && /\p{L}/u.test(name) ? name : null;
}
