const KEY = 'typeshoot.learned';
const learned = new Set<string>();

/** Whether you have been told this before, in this browser. */
export function knows(what: string): boolean {
  try {
    return learned.has(what) || (localStorage.getItem(KEY) ?? '').split(' ').includes(what);
  } catch {
    return learned.has(what);
  }
}

export function learn(what: string): void {
  if (knows(what)) return;
  learned.add(what);
  try {
    localStorage.setItem(KEY, `${localStorage.getItem(KEY) ?? ''} ${what}`.trim());
  } catch {
    // Then you are told again next time.
  }
}
