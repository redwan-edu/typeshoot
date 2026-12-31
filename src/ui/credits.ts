/** Whose work is in the game. The licences ask for this wherever it is shown. CREDITS.md in the project has all details. */
interface Credit {
  readonly work: string;
  readonly by: string;
  readonly from: string;
}

const ON_SKETCHFAB = 'https://sketchfab.com/3d-models/';
const sketch = (work: string, by: string, page: string): Credit => ({ work, by, from: ON_SKETCHFAB + page });

export const CREDITS: readonly { readonly title: string; readonly licence: string; readonly terms: string; readonly items: readonly Credit[] }[] = [
  {
    title: 'Zombies', licence: 'CC BY 4.0, changed for this game', terms: 'https://creativecommons.org/licenses/by/4.0/',
    items: [
      sketch('Zombie (Rigged & Animated)', 'Aiden Studios', 'zombie-rigged-animated-131688807ad444609ed9b2ed572dc4aa'),
      sketch('Zombie (Male 1)', 'LokitoBlu', 'zombie-male-1-f40dda49b8b94f2faedf58679f676763'),
      sketch('Zombie (Female 1)', 'LokitoBlu', 'zombie-female-1-ce037bf3c08e40eea92df46e4ec32b16'),
      sketch('Zombie_Smoke_Mummy_Character_12_MB', 'Mehdi Shahsavan', 'zombie-smoke-mummy-character-12-mb-ce5457cbfd9543ee913f823db5b748b6'),
      sketch('Zombie_Smoke_Mummy_Character_12_MB', 'Mehdi Shahsavan', 'zombie-smoke-mummy-character-12-mb-855ade268167415e954f4377ed4519c5'),
      sketch('The Bloated One', 'khirdanreza', 'the-bloated-one-012916b79a7f424cbf4bee5d7d380143'),
      sketch('creature ( rigged)', 'aziz', 'creature-rigged-7e2e11ee98e340349c9f726dd34f7ffe'),
      sketch('Zombie Mutant', 'L.', 'zombie-mutant-795f6432ebcb4c39a2aa5039752be92a'),
      sketch('Tactical Gear', 'drcrazzie', 'tactical-gear-2211ca194dbc4cf68065fb370aee24c7'),
      sketch('Police 3D Model', 'Aayush.Bhattarai', 'police-3d-model-c02d07f380f74bd485a4820f0f5f7541'),
    ],
  },
  {
    title: 'Weapons and hands', licence: 'CC BY 4.0, changed for this game', terms: 'https://creativecommons.org/licenses/by/4.0/',
    items: [
      sketch('PEACEMAKER - SCI FI GUN', 'Kerem Kavalci', 'peacemaker-sci-fi-gun-b8f093b4356c48c1b1aaacc54fdd4e28'),
      sketch('Fallout - Laser Rifle', 'Solar Wayfarer', 'fallout-laser-rifle-f3ed423b373d4ff1bc4f0e0a8580deae'),
      sketch('Pistol', 'SINNIK', 'pistol-54c52df11e164b42992a7d418d99cd3f'),
      sketch('knife Animated', 'DJMaesen', 'knife-animated-f3140db917cc43389c14b5b2536c1dc8'),
    ],
  },
  {
    title: 'Movement', licence: 'CC BY 4.0, changed for this game', terms: 'https://creativecommons.org/licenses/by/4.0/',
    items: [{ work: '100STYLE dataset', by: 'Ian Mason, Sebastian Starke and Taku Komura', from: 'https://zenodo.org/records/8127870' }],
  },
  {
    title: 'Station', licence: 'CC0', terms: 'https://polyhaven.com/license',
    items: [{ work: 'Surfaces and props', by: 'the artists of Poly Haven', from: 'https://polyhaven.com' }],
  },
  {
    title: 'Music', licence: 'CC0', terms: 'https://creativecommons.org/publicdomain/zero/1.0/',
    items: [
      { work: 'VSCO 2 Community Edition, recordings of an orchestra', by: 'Versilian Studios', from: 'https://github.com/sgossner/VSCO-2-CE' },
      { work: 'Versilian Community Sample Library, gongs, glass and iron', by: 'Versilian Studios', from: 'https://github.com/sgossner/VCSL' },
    ],
  },
  {
    title: 'Letters', licence: 'SIL Open Font License 1.1', terms: 'https://openfontlicense.org',
    items: [
      { work: 'Big Shoulders Stencil', by: 'the Big Shoulders project', from: 'https://fontsource.org/fonts/big-shoulders-stencil' },
      { work: 'Chakra Petch', by: 'the Chakra Petch project', from: 'https://fontsource.org/fonts/chakra-petch' },
    ],
  },
  {
    title: 'Software', licence: 'MIT', terms: 'https://opensource.org/license/mit',
    items: [
      { work: 'Three.js', by: 'its authors', from: 'https://threejs.org' },
      { work: 'Signing in', by: 'Clerk', from: 'https://github.com/clerk/javascript' },
    ],
  },
];

function link(parent: HTMLElement, text: string, to: string): void {
  const a = document.createElement('a');
  Object.assign(a, { href: to, target: '_blank', rel: 'noreferrer', textContent: text });
  parent.append(a);
}

export function showCredits(body: HTMLElement): void {
  const frame = document.createElement('div');
  frame.className = 'credits';
  for (const { title, licence, terms, items } of CREDITS) {
    const part = document.createElement('section');
    const head = document.createElement('h2');
    head.textContent = title;
    const under = document.createElement('p');
    link(under, licence, terms);
    const list = document.createElement('ul');
    for (const { work, by, from } of items) {
      const line = document.createElement('li');
      link(line, work, from);
      line.append(` by ${by}`);
      list.append(line);
    }
    part.append(head, under, list);
    frame.append(part);
  }
  const own = document.createElement('p');
  own.textContent = 'The music was composed for this game from these recordings. All other sounds are made by the game itself while you play.';
  frame.append(own);
  body.append(frame);
}
