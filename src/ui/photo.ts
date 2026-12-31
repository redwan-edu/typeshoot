/** Turns a piece of the page into a PNG. The browser draws it once more inside an SVG, with everything it needs packed into that. */
import { readFile } from '../data/files';

/** Pixels of the picture for every pixel of the page, so that small print stays readable. */
const SHARPNESS = 1.5;

const asText = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** Whatever a style sheet loads. */
const ADDRESSES = /url\(["']?(?!data:)([^"')]+)["']?\)/g;

/** An SVG can't load anything by itself, so fonts and textures go inside. */
async function packed(text: string, base: string): Promise<string> {
  const addresses = new Set([...text.matchAll(ADDRESSES)].map((found) => found[1]!));
  const files = new Map(
    await Promise.all(
      [...addresses].map(async (address) => [address, await asText(await readFile(new URL(address, base).href, (answer) => answer.blob()))] as const),
    ),
  );
  return text.replace(ADDRESSES, (_, address: string) => `url("${files.get(address)}")`);
}

let looks: Promise<string> | null = null;
/** The style sheet of the game, as it was written: Chrome leaves things out when it is asked for the rules. */
function ownLooks(): Promise<string> {
  looks ??= (async () => {
    for (const sheet of document.querySelectorAll<HTMLStyleElement | HTMLLinkElement>('style, link[rel="stylesheet"]')) {
      const href = sheet instanceof HTMLLinkElement ? sheet.href : null;
      if (href && new URL(href).origin !== location.origin) continue;
      const text = href ? await readFile(href, (answer) => answer.text()) : sheet.textContent;
      if (text.includes('#screen')) return packed(text, href ?? document.baseURI);
    }
    throw new Error('The style sheet is missing');
  })();
  // Without the internet for a moment. The next picture may work.
  looks.catch(() => (looks = null));
  return looks;
}

/** `piece` has to be on the page while this starts, because its size is measured there. */
export async function photograph(piece: HTMLElement): Promise<Blob> {
  const { offsetWidth: width, offsetHeight: height } = piece;
  const frame = document.createElement('main');
  frame.id = 'screen';
  frame.className = 'settled';
  frame.style.cssText = 'position: static; display: block; padding: 0; overflow: visible';
  frame.append(piece.cloneNode(true));
  const page = new XMLSerializer().serializeToString(frame);
  const style = new XMLSerializer().serializeToString(Object.assign(document.createElement('style'), { textContent: await ownLooks() }));
  const picture = new Image();
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${style}${page}</foreignObject></svg>`)}`;
  await picture.decode();
  // Safari says it is ready a moment before the fonts are.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const canvas = Object.assign(document.createElement('canvas'), { width: width * SHARPNESS, height: height * SHARPNESS });
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png'));
}
