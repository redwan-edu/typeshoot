/** Small signs, drawn on a grid of 24 by 24. */
const SHAPES = {
  health: 'M9 2h6v7h7v6h-7v7H9v-7H2V9h7z',
  // Holes for the eyes and the nose run the other way round.
  skull: 'M12 1.5C6.2 1.5 2 5.6 2 11c0 3.300 1.500 5.700 3.800 7.200L6.300 22h3v-2.400h1.400V22h2.600v-2.400h1.400V22h3l.5-3.800C20.500 16.700 22 14.300 22 11c0-5.400-4.200-9.500-10-9.500zM8.200 14.600a2.600 2.600 0 1 1 0-5.200 2.600 2.600 0 0 1 0 5.200zm7.600 0a2.600 2.600 0 1 1 0-5.200 2.600 2.600 0 0 1 0 5.200zM12 14.400l1.400 2.700h-2.800z',
  bolt: 'M14 1 4 14h6l-2 9L19 9h-7z',
  burst: 'M12 1l2.300 6L20 4l-2.700 5.700L23 12l-5.700 2.300L20 20l-5.700-3L12 23l-2.300-6L4 20l2.700-5.700L1 12l5.700-2.300L4 4l5.700 3z',
} as const;

export function icon(name: keyof typeof SHAPES): SVGSVGElement {
  const picture = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  picture.setAttribute('viewBox', '0 0 24 24');
  picture.setAttribute('aria-hidden', 'true');
  picture.setAttribute('fill-rule', 'evenodd');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', SHAPES[name]);
  picture.append(path);
  return picture;
}
