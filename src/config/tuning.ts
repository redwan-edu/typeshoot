/** Every tunable gameplay number lives here. Distances are metres, times are seconds. */

export const PLAYER = {
  halfWidth: 3,
  maxSpeed: 4,
  accelTime: 0.15,
  eyeHeight: 1.7,
  /** Height of the walkway the player stands on, above the platform. */
  walkwayHeight: 0.3,
  /** How far behind the barricade the player stands. */
  standBack: 1.5,
  fov: 70,
} as const;

export type Floor = 'metal' | 'water';
/** What you walk on, from left to right: each part runs up to `to`. */
export const WALKWAY: readonly { readonly to: number; readonly floor: Floor }[] = [
  { to: -1.7, floor: 'water' }, { to: 0.6, floor: 'metal' }, { to: 1.9, floor: 'water' }, { to: Infinity, floor: 'metal' },
];
export const floorAt = (x: number): Floor => WALKWAY.find((part) => x < part.to)!.floor;

/** Feel only. None of this changes the rules. Angles are in radians. */
export const CAMERA = {
  /** Metres covered by one sideways step, standing still and at top speed. */
  step: [0.42, 1.0],
  /** How far the view dips when a foot comes down, and how far it rocks from side to side. */
  stepDip: 0.026,
  stepRock: 0.0065,
  /** Lean into the movement at top speed. */
  lean: 0.036,
  /** Breaths per second when unhurt. */
  breathRate: 0.24,
  breathRatePerStrike: 0.045,
  breathLift: 0.007,
  breathTilt: 0.0016,
  /** Extra depth of breathing for each strike. */
  breathPerStrike: 0.38,
  /** Share of the way the view turns towards the target, and the most it may turn. */
  lookShare: 0.2,
  lookYaw: 0.09,
  lookPitch: 0.03,
  lookTime: 0.45,
  /** What is left of breathing and shaking with "Less camera movement" on. */
  calm: 0.3,
} as const;

/** Aiming with the mouse, the scope, and the kick of the gun. Angles are in radians. */
export const AIM = {
  /** How far the view turns along when the crosshair is at the edge of the window: sideways, and up or down. */
  pan: [0.36, 0.17],
  panTime: 0.2,
  /** Furthest you can look through the scope. */
  most: [1.0, 0.42],
  /** Seconds to raise the scope to your eye. */
  scopeTime: 0.22,
  /** Height of what you see through it, in degrees. */
  scopeFov: 30,
  /** What each shot adds to the climb of the crosshair, upwards and to a random side, and how far that can go. */
  climb: 0.011,
  climbAside: 0.006,
  mostClimb: 0.075,
  /** How quickly your arm brings it back down. */
  settle: 4.2,
  /** The jerk of a single shot, and how much harder the last letter kicks. */
  punch: 0.011,
  finalKick: 2.4,
} as const;

export const GUN = {
  /** Seconds to turn to a new target. */
  aimTime: 0.1,
  /** The gun stays on the zombie it shot this long, then returns to where the mouse points. */
  holdTarget: 0.45,
  /** Furthest the gun turns from straight ahead. Beyond this only the beam bends. */
  maxYaw: 0.85,
  maxPitch: 0.5,
  /** Heat lost per second, from 1 down to 0. */
  coolPerSecond: 0.36,
  /** Seconds to put a weapon away before the next one comes up. */
  stowTime: 0.12,
} as const;

export const STRIKES = {
  max: 5,
  /** You can't be hurt again within this time. */
  invulnerable: 1.5,
  /** No new zombies for this long after a strike. */
  spawnPause: 2.5,
} as const;

/** A zombie at the barricade strikes you with its hand, again and again, until you shoot it. */
export const SWIPE = {
  /** Wait after reaching the barricade. */
  first: 0.3,
  /** From raising the hand until it lands. Killing it in this time still saves you. */
  lands: 0.55,
  lasts: 1.05,
  /** Rest between two swipes of the same zombie. */
  rest: [1.1, 2],
  /** How far to the side it can reach you, in metres. */
  reach: 1.3,
  /** Metres per second it shuffles along the barricade to stay in front of you. */
  shuffle: 0.7,
} as const;

/** The last moments of a run. Times are in seconds. */
export const DEATH = {
  lasts: 6.9,
  /** From then on Enter goes straight to the results. */
  skipAfter: 1,
  /** Speed of everything around you at the last strike, and until when. */
  slowest: 0.3,
  slowUntil: 0.5,
  /** The last strike knocks you back this far: two feet. */
  back: 0.6,
  /** When your back hits the walkway, and how far behind the barricade your head lies then. */
  floor: 1.35,
  lies: 2.75,
  /** This many zombies jump on you. How fast they come. */
  mob: 6,
  hurry: 6,
  /** Seconds a leap over the barricade takes. */
  leap: 0.62,
  /** When their hands land, and how long before that each is raised. */
  blows: [1.6, 2.05, 2.4, 2.85, 3.2, 3.75],
  windUp: 0.24,
  /** From here on everything is black. */
  black: 5.4,
} as const;

/** Where the mob ends up around you: metres to the side of your head, metres behind the barricade, and when each may leap. */
export const AROUND_YOU = [
  { x: 0.08, behind: 1.62, from: 0.3 }, { x: -0.74, behind: 2.0, from: 0.42 }, { x: 0.78, behind: 1.95, from: 0.55 },
  { x: -0.5, behind: 1.12, from: 0.85 }, { x: 0.62, behind: 1.08, from: 1.0 }, { x: 0.05, behind: 0.62, from: 1.25 },
] as const;

/** Thrown back by the shockwave of a canister. */
export const THROWN = {
  /** Metres from the barricade that everyone is thrown back to, and the gap kept between them. */
  to: 12,
  spacing: 1.5,
  /** Shortest and longest flight. */
  flight: [0.55, 1.4],
  /** Time on the floor and getting up again. */
  rise: 2.6,
} as const;

/** Time slows down after some kills. `slowest` is the speed of everything around you; the rest is in seconds of your own time. */
export const SLOW = {
  /** Shot this close to the barricade, in metres. `rest` keeps a crowd at the barricade from slowing everything down for good. */
  close: { within: 2, slowest: 0.3, lasts: 0.5, rest: 3 },
  /** The end of a master. Nothing can hurt you for `safe` seconds. */
  master: { slowest: 0.3, lasts: 3, safe: 3.8 },
  /** Time to get back to normal, at the end. */
  eases: 0.28,
} as const;

/** This many kills within so many seconds make the lights pulse. */
export const SPREE = { kills: 3, within: 2 } as const;

/** The dead stay where they fall. Others climb over them. */
export const BODIES = {
  /** Beyond this the oldest one burns away. */
  most: 14,
  /** Within this distance of one, in metres, a zombie is slowed down to this share of its speed. */
  near: 0.65,
  slow: 0.68,
  /** Chance that someone on two legs trips over it. */
  trip: 0.3,
} as const;

export const SPAWN = {
  distance: 30,
  maxZombies: 10,
  firstDelay: 1,
  /** With nobody left to shoot, the next one comes at least this soon. */
  idle: 1.2,
  /** Wait before trying again when no zombie could be placed. */
  retry: 0.5,
  /** Chance that a zombie comes from somewhere other than the tunnel, and how far off everyone else must be for that. */
  sideChance: 0.3,
  sideClear: 14,
} as const;

/**
 * A new type steps out of the tunnel alone: nobody arrives in the `before` seconds ahead of it, and nobody follows
 * until it is dead or `after` seconds have passed.
 */
export const FIRST_MEETING = { before: 5, after: 5, killsBetween: 5 } as const;

/** Seconds of warning before each attack, and then until it lands. `width` is how much of the walkway it covers. */
export const ATTACKS = {
  spit: { warning: 1.5, travel: 0.45, width: 1.2, cooldown: 5 },
  lunge: { warning: 1.5, travel: 0.42, width: 1.2, cooldown: 7 },
  /** Sweeps the half of the walkway you stand on, and a little beyond the middle. */
  swing: { warning: 1.5, travel: 0.4, width: 4, cooldown: 8 },
} as const;
export type AttackKind = keyof typeof ATTACKS;

export const ATTACK_FIRST_DELAY = 1.5;
/** Where the lamp's sweep ends, past the end of the walkway. */
export const SWING_END = 3.6;
/** The Brute lunges from between these distances. */
export const LUNGE_RANGE = [4, 9] as const;

/** Zombies that come this close to the barricade can strike you. */
export const ARRIVED = 0.62;

export type MasterKind = 'conductor' | 'hive';
export type ZombieKind = 'walker' | 'runner' | 'spitter' | 'crawler' | 'armoured' | 'bloater' | 'screamer' | 'brute' | MasterKind;

export interface ZombieRules {
  /** Metres per second. */
  readonly speed: number;
  /** Where it stops, measured from the barricade. */
  readonly stopAt: number;
  readonly headHeight: number;
  /** Room it takes up on the floor. */
  readonly radius: number;
  /** Length of the body behind it, for those that crawl. */
  readonly tail?: number;
  readonly attack?: AttackKind;
  readonly master?: true;
  /** Words to type before it dies. The Hive shows all of them at once, one on each head. */
  readonly words: number;
  /** Its words can only be read from this close. */
  readonly wordsFrom?: number;
  /** Comes out of the tunnel at this speed until it is this close. */
  readonly hurry?: { readonly until: number; readonly speed: number };
  /** Tier from which it arrives, counted from 0, and how often compared to the others. Masters have their own moments. */
  readonly tier: number;
  readonly share: number;
  /** Most of its kind on the platform at once. */
  readonly most?: number;
  /** Length of its words, if not simply what suits the tier. */
  readonly wordSize?: 'short' | 'longest';
}

export const ZOMBIES: Record<ZombieKind, ZombieRules> = {
  walker: { speed: 1.2, stopAt: 0, headHeight: 1.65, radius: 0.36, words: 1, tier: 0, share: 5 },
  runner: { speed: 3.5, stopAt: 0, headHeight: 1.6, radius: 0.36, words: 1, tier: 1, share: 2.5, wordSize: 'short' },
  spitter: { speed: 1.2, stopAt: 12, headHeight: 1.95, radius: 0.38, attack: 'spit', words: 1, tier: 1, share: 2, most: 2 },
  crawler: { speed: 1.6, stopAt: 0, headHeight: 0.6, radius: 0.36, tail: 0.75, words: 1, tier: 2, share: 2 },
  armoured: { speed: 1.8, stopAt: 0, headHeight: 1.7, radius: 0.42, words: 2, tier: 2, share: 1.6 },
  bloater: { speed: 1.0, stopAt: 0, headHeight: 1.7, radius: 0.55, words: 1, tier: 3, share: 1.6 },
  screamer: { speed: 1.2, stopAt: 0, headHeight: 1.6, radius: 0.36, words: 1, tier: 3, share: 1.2, most: 1, wordSize: 'longest' },
  brute: { speed: 1.0, stopAt: 0, headHeight: 2.1, radius: 0.6, attack: 'lunge', words: 3, tier: 4, share: 1, most: 2 },
  conductor: { speed: 0.8, stopAt: 8, headHeight: 2.6, radius: 0.7, attack: 'swing', master: true, words: 4, wordsFrom: 16, hurry: { until: 9, speed: 2.4 }, tier: 2, share: 0 },
  hive: { speed: 0.5, stopAt: 0, headHeight: 1.2, radius: 1.25, master: true, words: 6, wordsFrom: 21, hurry: { until: 20, speed: 1.4 }, tier: 4, share: 0 },
};

/** How close to the barricade a zombie gets: thick bodies stop a little earlier. */
export const nearest = (kind: ZombieKind): number => Math.max(ZOMBIES[kind].stopAt, ARRIVED, ZOMBIES[kind].radius + 0.15);

/** Everyone else moves this much faster while a Screamer lives. */
export const SCREAM_BOOST = 1.3;
/** Runners trip now and then. Seconds between two stumbles, how long one lasts, and how slow it gets. */
export const STUMBLE = { every: [2.5, 5.5], lasts: 0.9, slowest: 0.4 } as const;

/** With one word left, the Brute goes down on one knee for so many seconds. */
export const KNEELS = 2.3;

/** The two masters. */
export const MASTERS = {
  /** Kills at which each one comes for the first time. */
  first: [35, 90],
  /** From then on they take turns. */
  thenFrom: 140,
  every: 50,
  /** Seconds of silence before one appears. */
  hush: 1.6,
  /** Regular zombies stop arriving, and the master comes once this few are left, or after this many seconds. */
  company: 3,
  patience: 8,
  /** The station goes dark after each section of The Conductor's sentence. */
  blackout: 2,
  /** How far The Hive is thrown back when it loses a head, in metres. */
  recoil: 2,
  /** Rest after a master's death before the next zombie. */
  rest: 3,
} as const;

/** A dying Bloater takes a word from everyone this close, in metres. */
export const BURST_RADIUS = 3.6;

export type PowerKind = 'freeze' | 'chain' | 'shockwave';

/** The canister that is sometimes let down from the ceiling. */
export const CANISTER = {
  fromKills: 10,
  /** Seconds between two of them. */
  every: [26, 44],
  /** Only comes when at least this many zombies are there. */
  crowd: 3,
  lower: 1.3,
  stays: 12,
  /** In front of the first pillars, so nothing ever hides it. */
  distance: 6.6,
  places: [-2.6, -1.3, 1.3, 2.6],
  height: 3.05,
} as const;

export const POWERS = {
  /** Zombies move and act at this share of their speed. */
  freeze: { lasts: 5, pace: 0.4 },
  chain: { kills: 3 },
} as const;

/** A word that vanished under your fingers swallows its letters for this long, so they don't count as typos. */
export const VANISHED_FOR = 0.8;

export const SCORE = {
  letter: 10,
  /** Multiplied by the word length when a word is finished. */
  wordPerLetter: 10,
  kill: {
    walker: 50, crawler: 50, runner: 75, spitter: 75, bloater: 75, armoured: 100, screamer: 100, brute: 200, conductor: 1000, hive: 1000,
  } satisfies Record<ZombieKind, number>,
  /** Correct letters in a row needed for x1, x2, x3, x4 and x5. */
  comboFrom: [0, 20, 50, 100, 150],
} as const;

/** The platform zombies can walk on, from its edge by the track to the right wall. */
export const PLATFORM = { left: -4.75, right: 5.3 } as const;

/** Things along the right wall that zombies walk around: how far they stick out, and from which distance to which. */
export const WALL_CLUTTER = [{ right: 4.62, from: 4.6, to: 7.2 }, { right: 4.9, from: 19.4, to: 21.2 }] as const;

/** Lanes zombies prefer to walk down. They leave the pillars clear. */
export const LANES = [-4, -3.3, -1.6, -0.8, 0, 0.8, 1.6, 3.3, 4] as const;

export interface Pillar {
  x: number;
  /** Distance from the barricade. */
  distance: number;
  halfSize: number;
}

export const PILLARS: readonly Pillar[] = [
  { x: -2.4, distance: 9, halfSize: 0.35 },
  { x: 2.4, distance: 9, halfSize: 0.35 },
  { x: -2.4, distance: 18, halfSize: 0.35 },
  { x: 2.4, distance: 18, halfSize: 0.35 },
];

export interface Tier {
  readonly fromKills: number;
  /** Seconds for each new word. */
  readonly interval: number;
  /** Words are drawn this many times, keeping the most awkward one. */
  readonly draws: number;
}

export const TIERS: readonly Tier[] = [
  { fromKills: 0, interval: 3.5, draws: 1 },
  { fromKills: 15, interval: 3.0, draws: 1 },
  { fromKills: 35, interval: 2.7, draws: 1 },
  { fromKills: 60, interval: 2.4, draws: 2 },
  { fromKills: 90, interval: 2.3, draws: 2 },
  { fromKills: 130, interval: 2.2, draws: 3 },
];
/** In the last tier words keep coming a little faster: `by` for every ten kills, down to `least` seconds. */
export const LAST_TIER = { by: 0.94, least: 1 } as const;

export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
/** How fast new words come, compared to normal. */
export const WORD_PACE: Record<Difficulty, number> = { easy: 0.75, normal: 1, hard: 1.25 };
