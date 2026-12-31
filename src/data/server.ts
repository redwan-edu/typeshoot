/** How the game speaks to its own server. */

/** Milliseconds. */
const PATIENCE = 20_000;

export class Failed extends Error {
  /** `status` is 0 when there was no answer at all. */
  constructor(readonly status: number) {
    super(`Server said ${status}`);
  }
}

/** Resolves only with a good answer. Everything else is a `Failed`. */
export type Ask = (method: string, address: string, body?: unknown) => Promise<Response>;

/** `proof` shows the server who you are. It resolves with null while nobody is signed in. */
export function talkTo(fetch: (address: string, options: RequestInit) => Promise<Response>, proof: () => Promise<string | null>): Ask {
  return async (method, address, body) => {
    let answer: Response;
    try {
      const shown = await proof();
      answer = await fetch(address, {
        method,
        headers: { ...(shown !== null && { authorization: `Bearer ${shown}` }), ...(body !== undefined && { 'content-type': 'application/json' }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(PATIENCE),
      });
    } catch {
      throw new Failed(0);
    }
    if (!answer.ok) throw new Failed(answer.status);
    return answer;
  };
}
