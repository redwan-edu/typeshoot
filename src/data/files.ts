/** Milliseconds before the next attempts. */
const PAUSES = [300, 1000, 3000];

/**
 * Gets a file and reads it. Connections break, sometimes in the middle of a file, and browsers lose one now and then.
 * So it asks again a few times, unless the server says that there is no such file.
 */
export async function readFile<T>(url: string, read: (answer: Response) => Promise<T>, pauses: readonly number[] = PAUSES): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let missing = false;
    try {
      const answer = await fetch(url);
      if (answer.ok) return await read(answer);
      missing = answer.status >= 400 && answer.status < 500 && answer.status !== 429;
      throw new Error(`${url}: ${answer.status}`);
    } catch (error) {
      const pause = pauses[attempt];
      if (missing || pause === undefined) throw error;
      console.warn(`${url} is asked for again`, error);
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
}
