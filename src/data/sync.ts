import type { Difficulty } from '../config/tuning';
import { troubleOf, type Trouble } from './account';
import { BATCH, tagOf, tidyNickname, type Bests, type Entry, type Period, type Run, type SyncReply, type SyncRequest } from './protocol';
import { Failed, type Ask } from './server';
import type { Me, Storage } from './storage';

export type Status = 'synced' | 'waiting' | 'offline';

export interface Surroundings {
  storage: Storage;
  ask: Ask;
  /** Ends the session in this browser. */
  signOut(): Promise<void>;
  /** The settings as they are now, without those that belong to this computer. */
  readSettings(): Record<string, unknown>;
  /** Newer settings came from another computer. */
  applySettings(chosen: Record<string, unknown>): void;
  mergeBests(bests: Bests): void;
  clearBests(): void;
}

/** Seconds until the first new attempt, and the longest pause between two. */
const RETRY = { first: 10, most: 300, busy: 60 } as const;
/** A slider changes the settings many times a second. They are sent once it rests, in seconds. */
const SETTLE = 1.5;

const nobody = (): Me => ({ account: null, nickname: null, nicknameWaiting: false, nicknameRefused: false, settingsAt: 0, settingsWaiting: false });

/**
 * Brings this browser and the server to the same state, in the background. Everything is saved here first, so the
 * game never waits for the server and nothing is lost without it. Without an account nothing is sent at all.
 */
export class Sync {
  /** Called whenever the status or anything about the player changes. */
  onChange = () => {};
  private me = nobody();
  /** Tells you apart from others with the same nickname. */
  tag = '';
  private tagged: string | null = null;
  /** Finished runs that only this computer knows. */
  runs = 0;
  private pending = 0;
  private failed = false;
  private held = false;
  private attempts = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private settling: ReturnType<typeof setTimeout> | undefined;
  /** One thing after the other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly around: Surroundings) {}

  get status(): Status {
    return this.failed ? 'offline' : this.pending > 0 ? 'waiting' : 'synced';
  }
  /** Things the server hasn't heard yet. */
  get waiting(): number {
    return this.pending;
  }
  get nickname(): string | null {
    return this.me.nickname;
  }
  get nicknameRefused(): boolean {
    return this.me.nicknameRefused;
  }
  /** Null while you play without an account. */
  get account(): Me['account'] {
    return this.me.account;
  }

  /** `customised`: this browser has settings from an earlier visit. */
  async start(customised = false): Promise<void> {
    const known = await this.around.storage.load();
    if (known) this.me = known;
    else {
      if (customised) Object.assign(this.me, { settingsAt: Date.now(), settingsWaiting: true });
      await this.save();
    }
    await this.sync(true);
  }

  /** Keeps a finished run. It is safe on this computer when this returns, and sent soon after. */
  async add(run: Run): Promise<void> {
    await this.around.storage.add(run);
    await this.count();
    void this.sync();
  }

  settingsChanged(): void {
    Object.assign(this.me, { settingsAt: Date.now(), settingsWaiting: true });
    void this.save();
    clearTimeout(this.settling);
    this.settling = setTimeout(() => void this.sync(), SETTLE * 1000);
  }

  /** While you play, nothing is sent. */
  hold(held: boolean): void {
    if (this.held === held) return;
    this.held = held;
    if (held) clearTimeout(this.timer);
    else void this.sync();
  }

  /** Sends whatever is waiting. With `look`, also asks whether something changed elsewhere. */
  sync(look = false): Promise<void> {
    return this.inTurn(async () => {
      clearTimeout(this.timer);
      // Only an answer proves that the server is back.
      look ||= this.failed;
      try {
        await this.refresh();
        while (!this.held && this.me.account && (this.pending > 0 || look)) {
          await this.exchange(this.me.account.id, await this.around.storage.waiting(BATCH));
          look = false;
        }
        if (!this.held) this.worked();
      } catch (error) {
        this.didNotWork(error);
      }
    });
  }

  async setNickname(text: string): Promise<'saved' | 'unusable' | 'refused' | 'later' | 'out'> {
    const nickname = tidyNickname(text);
    if (!nickname) return 'unusable';
    if (nickname === this.me.nickname && !this.me.nicknameWaiting) return 'saved';
    Object.assign(this.me, { nickname, nicknameWaiting: true, nicknameRefused: false });
    await this.save();
    await this.sync();
    if (!this.me.account) return 'out';
    return this.me.nicknameRefused ? 'refused' : this.me.nicknameWaiting ? 'later' : 'saved';
  }

  /** The server has just signed you in. Fetches what your account has, and sends the runs of this browser there. */
  arrive(): Promise<boolean> {
    return this.inTurn(async () => {
      await this.refresh();
      const { settingsAt, settingsWaiting } = this.me;
      this.me = { ...nobody(), settingsAt, settingsWaiting };
      try {
        await this.exchange();
      } catch {
        return false;
      }
      this.worked();
      void this.sync();
      return this.me.account !== null;
    });
  }

  /** Signs out of this browser. Whatever the server hasn't heard yet goes there first. */
  leave(): Promise<'done' | Trouble> {
    return this.end(async () => {
      while (this.pending > 0 && this.me.account) await this.exchange(this.me.account.id, await this.around.storage.waiting(BATCH));
      await this.around.signOut();
    });
  }

  /** Deletes the account, and everything the server and this browser know about you, except the settings of the game. */
  forget(): Promise<'done' | Trouble> {
    return this.end(async () => {
      await this.around.ask('DELETE', '/api/player');
      await this.around.storage.clear();
      // The session has ended together with the account, so this only tidies up.
      await this.around.signOut().catch(() => {});
    });
  }

  private end(how: () => Promise<void>): Promise<'done' | Trouble> {
    return this.inTurn(async () => {
      await this.refresh();
      try {
        await how();
      } catch (error) {
        return troubleOf(error);
      }
      // On a computer that others use too, nothing of you stays behind.
      this.around.clearBests();
      this.me = nobody();
      await this.save();
      this.worked();
      return 'done';
    });
  }

  async leaderboard(difficulty: Difficulty, period: Period): Promise<Entry[] | Trouble> {
    try {
      return (await (await this.around.ask('GET', `/api/leaderboard?difficulty=${difficulty}&period=${period}`)).json()) as Entry[];
    } catch (error) {
      return troubleOf(error);
    }
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    // Two tabs share one player, so only one of them speaks at a time.
    const alone = () => (globalThis.navigator?.locks ? (navigator.locks.request('typeshoot.sync', work) as Promise<T>) : work());
    const turn = this.queue.then(alone, alone);
    this.queue = turn.catch(() => {});
    return turn;
  }

  /** `player` is who this browser believes to be signed in. Left out right after signing in. */
  private async exchange(player?: string, runs: readonly Run[] = []): Promise<void> {
    const { me } = this;
    const { storage } = this.around;
    const { nickname, settingsAt } = me;
    const body: SyncRequest = {
      ...(player !== undefined && { player }),
      ...(me.nicknameWaiting && nickname !== null && { nickname }),
      ...(me.settingsWaiting && { settings: { chosen: this.around.readSettings(), at: settingsAt } }),
      ...(runs.length > 0 && { runs: [...runs] }),
    };
    let reply: SyncReply;
    try {
      reply = (await (await this.around.ask('POST', '/api/sync', body)).json()) as SyncReply;
    } catch (error) {
      if (!(error instanceof Failed && (error.status === 401 || error.status === 409) && player !== undefined)) throw error;
      // Signed out from another computer, deleted, or away for too long. Your runs wait here until you sign in again.
      this.me = { ...nobody(), settingsAt, settingsWaiting: me.settingsWaiting };
      await this.save();
      return;
    }
    await storage.remove(runs.map(({ id }) => id));
    me.account = reply.user;
    // You may have changed something while the server was answering. That goes with the next round.
    if (me.nickname === nickname) Object.assign(me, { nickname: reply.nickname, nicknameWaiting: false, nicknameRefused: reply.nicknameRefused || (me.nicknameRefused && reply.nickname === null) });
    if (me.settingsAt === settingsAt) {
      if (reply.settings && (me.settingsWaiting || reply.settings.at > settingsAt)) {
        this.around.applySettings(reply.settings.chosen);
        me.settingsAt = reply.settings.at;
      }
      me.settingsWaiting = false;
    }
    this.around.mergeBests(reply.bests);
    await this.save();
  }

  /** Another tab may have signed in or out. */
  private async refresh(): Promise<void> {
    const saved = await this.around.storage.load();
    if (saved && saved.account?.id !== this.me.account?.id) this.me = saved;
    await this.count();
  }

  private async save(): Promise<void> {
    await this.around.storage.save(this.me);
    await this.count();
  }

  private async count(): Promise<void> {
    const { account, nicknameWaiting, settingsWaiting } = this.me;
    const id = account?.id ?? null;
    if (this.tagged !== id) {
      this.tagged = id;
      this.tag = id === null ? '' : await tagOf(id);
    }
    this.runs = (await this.around.storage.waiting()).length;
    this.pending = this.runs + Number(nicknameWaiting) + Number(settingsWaiting);
    this.onChange();
  }

  private worked(): void {
    this.failed = false;
    this.attempts = 0;
    this.onChange();
  }

  private didNotWork(error: unknown): void {
    // Too many requests: the server is there, it only wants a break.
    const busy = error instanceof Failed && error.status === 429;
    this.failed = !busy;
    const pause = Math.min(RETRY.most, Math.max(busy ? RETRY.busy : 0, RETRY.first * 2 ** this.attempts++));
    // Not everybody at the same moment.
    if (!this.held) this.timer = setTimeout(() => void this.sync(true), pause * 1000 * (0.8 + 0.4 * Math.random()));
    this.onChange();
  }
}
