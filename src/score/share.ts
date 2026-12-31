import type { Simulation } from '../core/simulation';

/** Where everybody plays, also when you tried it out somewhere else. */
export const ADDRESS = 'https://typeshoot.doddlesoft.workers.dev';

type Run = Pick<Simulation, 'fatalWord'> & { readonly score: { readonly points: number }; readonly typing: { readonly speed: number } };

/** What you send to somebody who should beat you. */
export function shareText({ score, typing, fatalWord }: Run): string {
  const speed = Math.round(typing.speed);
  return [
    `${score.points.toLocaleString('en-US')} points${speed > 0 ? ` at ${speed} words per minute` : ''} in TypeShooter.`,
    ...(fatalWord ? [`Killed by \u201c${fatalWord}\u201d.`] : []),
    `Can you type faster? ${ADDRESS}`,
  ].join('\n');
}

/** Phones have their own way to send something. Anywhere else it goes to the clipboard, ready to paste. */
export async function send(text: string, onPhone = false): Promise<'sent' | 'copied' | 'failed'> {
  try {
    if (onPhone && typeof navigator.share === 'function') {
      await navigator.share({ text });
      return 'sent';
    }
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch (error) {
    // Closing the phone's own window is no mistake.
    return (error as Error).name === 'AbortError' ? 'sent' : 'failed';
  }
}
