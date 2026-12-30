/** How the game speaks to its own server. */

/** Milliseconds. When many people sign in at once, the server itself waits a little before it answers. */
const PATIENCE = 20_000;

export class Failed extends Error {
  /** `status` is 0 when there was no answer at all. `code` is the reason the server gives, if any. */
  constructor(readonly status: number, readonly code = '') {
    super(`Server said ${status} ${code}`);
  }
}

/** Resolves only with a good answer. Everything else is a `Failed`. */
export type Ask = (method: string, address: string, body?: unknown) => Promise<Response>;

/** `prove` shows that a person is here. It is called when the server wants to know, and resolves with whether it worked. */
export function talkTo(fetch: (address: string, options: RequestInit) => Promise<Response>, prove: () => Promise<boolean>): Ask {
  const once: Ask = async (method, address, body) => {
    let answer: Response;
    try {
      answer = await fetch(address, {
        method,
        ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(PATIENCE),
      });
    } catch {
      throw new Failed(0);
    }
    if (answer.ok) return answer;
    const { code, error } = ((await answer.json().catch(() => null)) ?? {}) as { code?: string; error?: string };
    throw new Failed(answer.status, code ?? error);
  };
  return async (...question) => {
    try {
      return await once(...question);
    } catch (error) {
      if (!(error instanceof Failed && error.code === 'human' && (await prove()))) throw error;
      return once(...question);
    }
  };
}
