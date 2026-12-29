/** What the game and its server say to each other. Both sides use this file, so they can't disagree. */
import type { Difficulty } from '../config/tuning';

/** One finished run. */
export interface Run {
  /** Made by the game, and different for every run. However often a run is sent, it is stored once. */
  id: string;
  difficulty: Difficulty;
  score: number;
  kills: number;
  /** Letters typed right and wrong. The server works out speed and accuracy from them. */
  letters: number;
  typos: number;
  /** Seconds in which there was something to type. */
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
  /** This player has never been online before. */
  create?: boolean;
  nickname?: string;
  settings?: DatedSettings;
  runs?: Run[];
  /** Key of the player this browser had until now, whose runs move over. */
  joining?: string;
}

export interface SyncReply {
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
const KEY_LENGTH = 20;

/**
 * The secret that proves who you are. Written in groups it is the transfer code.
 * Twenty signs out of 32 make 2^100 possible keys, so nobody can guess one.
 */
export function newKey(): string {
  return [...crypto.getRandomValues(new Uint8Array(KEY_LENGTH))].map((n) => SIGNS[n % SIGNS.length]).join('');
}

/** K7Q2M-…: easier to read and to copy by hand. */
export function asCode(key: string): string {
  return key.match(/.{1,5}/g)!.join('-');
}

/** A short number to tell players apart. Everybody may see it: it says nothing about the key. */
export async function tagOf(key: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`tag ${key}`)));
  const signs = [...hash.slice(0, 6)].map((byte) => SIGNS[byte % SIGNS.length]).join('');
  return `${signs.slice(0, 3)}-${signs.slice(3)}`;
}

/** Reads a code however it was written down. Returns null if it can't be one. */
export function fromCode(text: string): string | null {
  const key = text.toUpperCase().replace(/[^A-Z0-9]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1');
  return isKey(key) ? key : null;
}

export function isKey(text: string): boolean {
  return text.length === KEY_LENGTH && [...text].every((sign) => SIGNS.includes(sign));
}

/** Removes needless spaces. Returns null if it is too short, too long, or has signs that aren't allowed. */
export function tidyNickname(text: string): string | null {
  const name = text.normalize('NFC').trim().replace(/\s+/g, ' ');
  return /^[\p{L}\p{M}\p{N} _.-]{3,16}$/u.test(name) && /\p{L}/u.test(name) ? name : null;
}
