/** Your score board as a picture, and the ways to send it. */
import { ADDRESS, POSTS, canSend, copyPicture, send, sendPicture, shareText } from '../score/share';
import { add, button, say, type Page } from './parts';
import { photograph } from './photo';

interface Run {
  readonly fatalWord: string | null;
  readonly score: { readonly points: number };
  readonly typing: { readonly speed: number };
}

/** The whole score board, with the name of the game and its address instead of the menu. `summary` and `report` are its two halves on the screen. */
function poster({ score, fatalWord }: Run, summary: Element, report: Element): HTMLElement {
  const sheet = document.createElement('div');
  sheet.className = 'poster';
  const banner = add(sheet, 'header');
  add(add(banner, 'h1', 'Type'), 'em', 'Shooter');
  add(banner, 'div').className = 'tape';
  add(banner, 'strong', 'Can you type faster?');
  add(banner, 'span', ADDRESS.replace('https://', ''));
  const [left, right] = [summary, report].map((half) => half.cloneNode(true) as HTMLElement);
  left!.querySelector('.menu')?.remove();
  // It may still be counting up. A million has to fit as well.
  const points = left!.querySelector<HTMLElement>('.points')!;
  points.textContent = score.points.toLocaleString('en-US');
  points.style.fontSize = `${Math.min(112, 690 / points.textContent.length)}px`;
  if (fatalWord) {
    const facts = left!.querySelector('dl')!;
    add(facts, 'dt', 'Killed by');
    add(facts, 'dd', fatalWord);
  }
  sheet.append(left!, right!);
  return sheet;
}

export async function showShare(page: Page, run: Run, summary: Element, report: Element): Promise<void> {
  const { body, isOpen } = page;
  body.classList.add('share');
  const frame = add(body, 'figure');
  const sheet = add(frame, 'div');
  sheet.className = 'developing';
  sheet.append(poster(run, summary, report));
  const text = shareText(run);
  let picture: File;
  try {
    picture = new File([await photograph(sheet.firstElementChild as HTMLElement)], `typeshooter-${run.score.points}.png`, { type: 'image/png' });
  } catch (error) {
    console.error(error);
  }
  if (!isOpen()) return;
  sheet.remove();
  const row = add(body, 'div');
  row.className = 'row';
  const tell = (message: string, wrong = false) => say(body, message, wrong);
  const copyText = async () => {
    const copied = (await send(text)) === 'copied';
    tell(copied ? 'Text and link copied.' : 'Could not copy.', !copied);
  };
  if (!picture!) {
    frame.remove();
    tell('The picture could not be made.', true);
    button(row, 'Copy text and link', copyText).focus();
    return;
  }
  const address = URL.createObjectURL(picture);
  Object.assign(add(frame, 'img'), { src: address, alt: `Your score board. ${text}`, onload: () => URL.revokeObjectURL(address) });
  const copy = async () => {
    const copied = await copyPicture(picture);
    tell(copied ? 'Picture copied. Paste it into your post.' : 'Could not copy. Save the picture instead.', !copied);
  };
  const first = canSend(picture)
    ? button(row, 'Share', async () => {
        if (!(await sendPicture(picture, text))) tell('Could not share. Copy the picture instead.', true);
      })
    : button(row, 'Copy picture', copy);
  for (const [name, post] of Object.entries(POSTS)) {
    button(row, name, async () => {
      await copy();
      open(post(text), '_blank', 'noopener');
    }, 'quiet');
  }
  if (canSend(picture)) button(row, 'Copy picture', copy, 'quiet');
  button(row, 'Copy text and link', copyText, 'quiet');
  button(row, 'Save picture', () => {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(picture), download: picture.name });
    link.click();
    tell('Picture saved.');
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }, 'quiet');
  first.focus();
}
