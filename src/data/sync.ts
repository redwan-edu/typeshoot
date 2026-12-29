import type { Difficulty } from '../config/tuning';
import { BATCH, asCode, fromCode, newKey, tagOf, tidyNickname, type Bests, type Entry, type Period, type Run, type SyncReply, type SyncRequest } from './protocol';
import type { Me, Storage } from './storage';

export type Status = 'synced' | 'waiting' | 'offline';

export interface Surroundings {
  storage: Storage;
  fetch(address: string, options: RequestInit): Promise<Response>;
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
const PATIENCE = 12_000;

class Failed extends Error {
  /** 0 when there was no answer at all. */
  constructor(readonly status: number) {
    super(`Server said ${status}`);
  }
}

const newcomer = (): Me => ({ key: newKey(), online: false, nickname: null, nicknameWaiting: false, nicknameRefused: false, settingsAt: 0, settingsWaiting: false });

/**
 * Brings this browser and the server to the same state, in the background. Everything is saved here first, so the
 * game never waits for the server and nothing is lost without it.
 */
export class Sync {
  /** Called whenever the status or anything about the player changes. */
  onChange = () => {};
  private me = newcomer();
  /** Tells you apart from others with the same nickname. */
  tag = '';
  private taggedKey = '';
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
  /** Moves your progress to another browser. */
  get code(): string {
    return asCode(this.me.key);
  }

  /** `customised`: this browser has settings from before it had a player. */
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
        while (!this.held && (this.pending > 0 || look)) {
          // Somebody who only looks around leaves no trace.
          if (this.pending === 0 && !this.me.online) await this.ask('GET', '/api/hello', null);
          else await this.exchange();
          look = false;
        }
        if (!this.held) this.worked();
      } catch (error) {
        this.didNotWork(error);
      }
    });
  }

  async setNickname(text: string): Promise<'saved' | 'unusable' | 'refused' | 'later'> {
    const nickname = tidyNickname(text);
    if (!nickname) return 'unusable';
    if (nickname === this.me.nickname && !this.me.nicknameWaiting) return 'saved';
    Object.assign(this.me, { nickname, nicknameWaiting: true, nicknameRefused: false });
    await this.save();
    await this.sync();
    return this.me.nicknameRefused ? 'refused' : this.me.nicknameWaiting ? 'later' : 'saved';
  }

  /** Becomes the player this code belongs to. The runs of this browser join that player. */
  restore(code: string): Promise<'done' | 'incomplete' | 'same' | 'unknown' | 'offline'> {
    return this.inTurn(async () => {
      const key = fromCode(code);
      if (!key) return 'incomplete';
      await this.refresh();
      if (key === this.me.key) return 'same';
      let reply: SyncReply;
      try {
        reply = await this.send(key, this.me.online ? { joining: this.me.key } : {});
      } catch (error) {
        return error instanceof Failed && error.status === 401 ? 'unknown' : 'offline';
      }
      const { nickname } = this.me;
      this.me = { ...newcomer(), key, online: true, nickname: reply.nickname ?? nickname, nicknameWaiting: reply.nickname === null && nickname !== null, settingsAt: reply.settings?.at ?? 0 };
      if (reply.settings) this.around.applySettings(reply.settings.chosen);
      this.around.mergeBests(reply.bests);
      await this.save();
      setTimeout(() => void this.sync());
      return 'done';
    });
  }

  /** Removes everything the server and this browser know about you, except the settings of the game. */
  forget(): Promise<'done' | 'offline'> {
    return this.inTurn(async () => {
      await this.refresh();
      try {
        if (this.me.online) await this.ask('DELETE', '/api/player', this.me.key);
      } catch {
        return 'offline';
      }
      await this.around.storage.clear();
      this.around.clearBests();
      this.me = newcomer();
      await this.save();
      this.worked();
      return 'done';
    });
  }

  /** Null when the server can't be reached. */
  async leaderboard(difficulty: Difficulty, period: Period): Promise<Entry[] | null> {
    try {
      const answer = await this.ask('GET', `/api/leaderboard?difficulty=${difficulty}&period=${period}`, this.me.online ? this.me.key : null);
      return (await answer.json()) as Entry[];
    } catch {
      return null;
    }
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    // Two tabs share one player, so only one of them speaks at a time.
    const alone = () => (globalThis.navigator?.locks ? (navigator.locks.request('typeshoot.sync', work) as Promise<T>) : work());
    const turn = this.queue.then(alone, alone);
    this.queue = turn.catch(() => {});
    return turn;
  }

  private async exchange(): Promise<void> {
    const { me } = this;
    const { storage } = this.around;
    const runs = await storage.waiting(BATCH);
    const { nickname, settingsAt } = me;
    const body: SyncRequest = {
      ...(!me.online && { create: true }),
      ...(me.nicknameWaiting && nickname !== null && { nickname }),
      ...(me.settingsWaiting && { settings: { chosen: this.around.readSettings(), at: settingsAt } }),
      ...(runs.length > 0 && { runs }),
    };
    let reply: SyncReply;
    try {
      reply = await this.send(me.key, body);
    } catch (error) {
      if (!(error instanceof Failed && error.status === 401 && me.online)) throw error;
      // Deleted from another computer. What you do here from now on belongs to somebody new.
      this.me = newcomer();
      await this.save();
      return;
    }
    await storage.remove(runs.map(({ id }) => id));
    me.online = true;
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

  private async send(key: string, body: SyncRequest): Promise<SyncReply> {
    return (await (await this.ask('POST', '/api/sync', key, body)).json()) as SyncReply;
  }

  private async ask(method: string, address: string, key: string | null, body?: unknown): Promise<Response> {
    let answer: Response;
    try {
      answer = await this.around.fetch(address, {
        method,
        headers: { ...(key && { authorization: `Bearer ${key}` }), ...(body !== undefined && { 'content-type': 'application/json' }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(PATIENCE),
      });
    } catch {
      throw new Failed(0);
    }
    if (!answer.ok) throw new Failed(answer.status);
    return answer;
  }

  /** Another tab may have become somebody else. */
  private async refresh(): Promise<void> {
    const saved = await this.around.storage.load();
    if (saved && saved.key !== this.me.key) this.me = saved;
    await this.count();
  }

  private async save(): Promise<void> {
    await this.around.storage.save(this.me);
    await this.count();
  }

  private async count(): Promise<void> {
    const { key, nicknameWaiting, settingsWaiting } = this.me;
    if (this.taggedKey !== key) {
      this.taggedKey = key;
      this.tag = await tagOf(key);
    }
    this.pending = (await this.around.storage.waiting()).length + Number(nicknameWaiting) + Number(settingsWaiting);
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
