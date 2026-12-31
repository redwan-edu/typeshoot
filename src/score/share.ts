/** Where everybody plays, also when you tried it out somewhere else. */
export const ADDRESS = 'https://typeshooter.doddlesoft.workers.dev';

type Run = { readonly score: { readonly points: number }; readonly typing: { readonly speed: number } };

/** What goes with the picture of your score board. */
export function shareText({ score, typing }: Run): string {
  const speed = Math.round(typing.speed);
  return `I scored ${score.points.toLocaleString('en-US')} points${speed > 0 ? ` at ${speed} words per minute` : ''} in TypeShooter. Can you type faster?\n${ADDRESS}`;
}

/** Where a new post opens with the text already in it. A picture can't come along in an address, so it waits on the clipboard. */
export const POSTS = {
  WhatsApp: (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`,
  X: (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`,
} as const;

/** The window of Windows, macOS or a phone that offers your apps. Not every browser has it, or takes pictures there. */
export function canSend(picture: File): boolean {
  return typeof navigator.canShare === 'function' && navigator.canShare({ files: [picture] });
}

export async function sendPicture(picture: File, text: string): Promise<boolean> {
  try {
    await navigator.share({ files: [picture], text });
    return true;
  } catch (error) {
    // Closing that window is no mistake.
    return (error as Error).name === 'AbortError';
  }
}

export async function copyPicture(picture: Blob): Promise<boolean> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ [picture.type]: picture })]);
    return true;
  } catch {
    return false;
  }
}

/** Only text. Phones have their own way to send it. Anywhere else it goes to the clipboard, ready to paste. */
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
