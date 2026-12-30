import type { Run } from './protocol';

/** Who you are in this browser, and what the server hasn't heard yet. */
export interface Me {
  /** The account you are signed in with. Nobody needs one to play. */
  account: { id: string; email: string } | null;
  nickname: string | null;
  nicknameWaiting: boolean;
  /** The last nickname was not allowed. */
  nicknameRefused: boolean;
  /** When the settings were last changed, in milliseconds since 1970. 0 is never. */
  settingsAt: number;
  settingsWaiting: boolean;
}

/** Keeps what matters on this computer until the server has it. */
export interface Storage {
  load(): Promise<Me | null>;
  save(me: Me): Promise<void>;
  add(run: Run): Promise<void>;
  /** Runs that haven't been sent, at most so many. */
  waiting(most?: number): Promise<Run[]>;
  remove(ids: string[]): Promise<void>;
  clear(): Promise<void>;
}

/** Lasts until the page closes. For browsers that don't let the game save anything, and for tests. */
export class MemoryStorage implements Storage {
  private me: Me | null = null;
  private readonly runs = new Map<string, Run>();

  async load(): Promise<Me | null> {
    return this.me && { ...this.me };
  }
  async save(me: Me): Promise<void> {
    this.me = { ...me };
  }
  async add(run: Run): Promise<void> {
    this.runs.set(run.id, run);
  }
  async waiting(most = Infinity): Promise<Run[]> {
    return [...this.runs.values()].slice(0, most);
  }
  async remove(ids: string[]): Promise<void> {
    for (const id of ids) this.runs.delete(id);
  }
  async clear(): Promise<void> {
    this.me = null;
    this.runs.clear();
  }
}

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** The browser's own database. */
class BrowserStorage implements Storage {
  constructor(private readonly db: IDBDatabase) {}

  /** Finishes only when everything is safely written. */
  private async change(what: (stores: { runs: IDBObjectStore; me: IDBObjectStore }) => void): Promise<void> {
    const all = this.db.transaction(['runs', 'me'], 'readwrite');
    what({ runs: all.objectStore('runs'), me: all.objectStore('me') });
    await new Promise<void>((resolve, reject) => {
      all.oncomplete = () => resolve();
      all.onerror = all.onabort = () => reject(all.error);
    });
  }

  async load(): Promise<Me | null> {
    return ((await answer(this.db.transaction('me').objectStore('me').get('me'))) as Me | undefined) ?? null;
  }
  save(me: Me): Promise<void> {
    return this.change((stores) => stores.me.put({ ...me }, 'me'));
  }
  add(run: Run): Promise<void> {
    return this.change(({ runs }) => runs.put(run));
  }
  waiting(most?: number): Promise<Run[]> {
    return answer<Run[]>(this.db.transaction('runs').objectStore('runs').getAll(null, most));
  }
  remove(ids: string[]): Promise<void> {
    return this.change(({ runs }) => ids.forEach((id) => runs.delete(id)));
  }
  clear(): Promise<void> {
    return this.change(({ runs, me }) => [runs, me].forEach((store) => store.clear()));
  }
}

export async function openStorage(): Promise<Storage> {
  try {
    const request = indexedDB.open('typeshoot', 2);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (oldVersion < 1) request.result.createObjectStore('runs', { keyPath: 'id' });
      // Before there were accounts, something else was kept here.
      else request.result.deleteObjectStore('me');
      request.result.createObjectStore('me');
    };
    const db = await answer(request);
    // Another tab with a newer version of the game may need to change the database.
    db.onversionchange = () => db.close();
    return new BrowserStorage(db);
  } catch {
    // Saving can be blocked, for example in a private window. The game still works.
    return new MemoryStorage();
  }
}
