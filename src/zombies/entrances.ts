import { TRACK } from '../config/tuning';

/** Where zombies come from, besides the tunnel. Used by the rules for their place and by the graphics for their pose. */
export type Entrance = 'train' | 'stairs' | 'water';

interface Mark {
  /** Seconds after it appeared. */
  readonly at: number;
  readonly x: number;
  readonly distance: number;
  /** Height of the floor it stands on. */
  readonly height: number;
}

interface Route {
  readonly marks: readonly Mark[];
  /** From when its word can be seen and typed. */
  readonly shownFrom: number;
}

const mark = (at: number, x: number, distance: number, height = 0): Mark => ({ at, x, distance, height });

export const ROUTES: Record<Entrance, Route> = {
  /** Gets up from the floor of the lit carriage, steps out through its half-open doors, wades across the free track and climbs onto the platform. */
  train: {
    shownFrom: 1.9,
    marks: [
      mark(0, -10.75, 13.95), mark(1.55, -10.72, 13.9), mark(2.4, -9.72, 13.25), mark(2.86, -9.1, 13.18, TRACK.stones),
      mark(4.65, -5.85, 13.02, TRACK.stones), mark(4.95, -5.45, 13, -0.4), mark(5.6, -4.75, 12.92), mark(6.2, -4.25, 12.85),
    ],
  },
  /** Comes over the rubble of the collapsed stairs and drops to the platform. */
  stairs: { shownFrom: 0.9, marks: [mark(0, 7.4, 14.5, 1.05), mark(1.2, 6.15, 14.3, 0.95), mark(1.75, 4.95, 14.05), mark(2.9, 4.7, 13.9)] },
  /** Surfaces beside the rails and climbs onto the platform. */
  water: { shownFrom: 1.3, marks: [mark(0, -5.45, 25.9, -2.3), mark(1.7, -5.4, 25.9, -1.3), mark(2.5, -5.3, 25.9, -1.3), mark(3.3, -5.22, 25.9, -0.62), mark(4.3, -4.62, 25.85, 0), mark(5.7, -4.15, 25.6)] },
};

export const lastsFor = (way: Entrance): number => ROUTES[way].marks.at(-1)!.at;

export interface Place {
  x: number;
  distance: number;
  height: number;
}

/** Where a zombie is, some seconds after it appeared. */
export function follow(way: Entrance, time: number, out: Place): Place {
  const { marks } = ROUTES[way];
  let i = 1;
  while (i < marks.length - 1 && time > marks[i]!.at) i++;
  const [a, b] = [marks[i - 1]!, marks[i]!];
  const t = Math.min(1, Math.max(0, (time - a.at) / (b.at - a.at)));
  out.x = a.x + (b.x - a.x) * t;
  out.distance = a.distance + (b.distance - a.distance) * t;
  // Nothing holds it up on the way down, so it falls faster and faster.
  out.height = a.height + (b.height - a.height) * (b.height < a.height - 0.5 ? t * t : t);
  return out;
}
