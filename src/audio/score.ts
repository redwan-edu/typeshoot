import type { MasterKind } from '../config/tuning';
import type { WeaponKind } from '../config/weapons';

/** The recordings the score is made of: loops that fit on top of each other. `tools/score/compose.py` makes them. */
export type LayerName = 'menu' | 'bed' | 'tension' | 'danger' | WeaponKind | MasterKind;
/** What plays while you hold each weapon, while a master lives, and on the menus. */
export type ThemeName = WeaponKind | MasterKind | 'menu';
/** Themes of one scene pass into each other in the middle of a bar. Another scene starts from its beginning. */
export type Scene = 'menu' | 'run' | MasterKind;

/** Seconds of a bar: 76 beats per minute, on a whole number of samples. */
export const BAR = (4 * 25264) / 32000;
const BARS: Partial<Record<LayerName, number>> = { menu: 16, bed: 16 };
export const longOf = (layer: LayerName): number => (BARS[layer] ?? 8) * BAR;
/** Seconds of the file before the loop begins. A half of it is left over on either side, because MP3 is never exact. */
export const LEAD = 0.25;

/** In the order in which they are needed. */
export const LAYERS: readonly LayerName[] = ['menu', 'bed', 'sniper', 'blaster', 'pistol', 'tension', 'danger', 'conductor', 'hive'];
export const fileOf = (name: LayerName | 'arrives'): string => `/assets/score/${name}.mp3`;

export const sceneOf = (theme: ThemeName): Scene => (theme === 'menu' || theme === 'conductor' || theme === 'hive' ? theme : 'run');

/** A layer comes in between `from` and `from` + 0.35. */
const rises = (heat: number, from: number): number => Math.min(1, Math.max(0, (heat - from) / 0.35));

/** How loud each layer is. `heat` from 0, calm, to 1, surrounded. What is left out is silent. */
export function levels(theme: ThemeName, heat: number): Partial<Record<LayerName, number>> {
  switch (theme) {
    case 'menu':
      return { menu: 1 };
    case 'conductor':
    case 'hive':
      return { bed: 0.5, [theme]: 1, danger: 0.5 * rises(heat, 0.45) };
    default:
      return { bed: 1, [theme]: 0.8 + 0.2 * heat, tension: 0.9 * rises(heat, 0.12), danger: 0.75 * rises(heat, 0.5) };
  }
}
