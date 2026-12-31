import { ADDRESS, send } from '../score/share';

/** A phone or a tablet. Some phones with a pen claim to have a mouse, so their name counts as well. */
export function isHandheld(): boolean {
  return navigator.maxTouchPoints > 0 && (!matchMedia('(any-pointer: fine)').matches || /Android|iPhone|iPad|iPod/.test(navigator.userAgent));
}

/** You can't type on glass and see the zombies too. Nothing is loaded until somebody says that they have a keyboard. */
export function askForKeyboard(): Promise<void> {
  const root = document.getElementById('screen')!;
  root.dataset.screen = 'handheld';
  root.innerHTML = `
    <h1>Type<em>Shooter</em></h1>
    <div class="tape"></div>
    <picture><source srcset="/preview.jpg" media="(prefers-reduced-motion: reduce)"><img src="/assets/ui/typing.webp" width="480" height="270" alt="A zombie with the word station on its forehead. Every letter typed is a shot."></picture>
    <p>You shoot by typing, so you need a real keyboard.</p>
    <button type="button">Send it to my computer</button>
    <button type="button" class="quiet">I have a keyboard</button>
    <small>${ADDRESS.replace('https://', '')}</small>`;
  const [sendIt, goOn] = root.querySelectorAll('button');
  sendIt!.addEventListener('click', async () => {
    const how = await send(`TypeShooter, to play on a computer: ${ADDRESS}`, true);
    if (how !== 'sent') sendIt!.textContent = how === 'copied' ? 'Address copied' : 'Open this address there:';
  });
  return new Promise((resolve) => goOn!.addEventListener('click', () => resolve()));
}
