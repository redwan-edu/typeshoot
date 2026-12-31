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
  /** Whoever has been kept out of reach by the others for this many seconds leans over, and reaches this much further. */
  patience: 2,
  stretch: 0.45,
  /** Someone held up behind the others strikes over their shoulders, from this many metres further back. */
  over: 1,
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
  /** The end of a tall master. What comes after it is slowed down by the train itself: see EXPRESS. Until then nothing can hurt you, and for `safe` seconds more. */
  master: { slowest: 0.42, lasts: 0.6, safe: 1.2 },
  /** The Hive takes longer: it swells, bursts, and everything it was made of has to come down again. */
  hive: { slowest: 0.24, lasts: 4.6, safe: 5.4 },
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
 * until it is dead or `after` seconds have passed. So many others come before the next new type.
 */
export const FIRST_MEETING = { before: 5, after: 5, between: 3 } as const;

/** Seconds of warning before each attack, and then until it lands. `width` is how much of the walkway it covers. */
export const ATTACKS = {
  /** Long enough to type the word of a shield. */
  spit: { warning: 1.9, travel: 0.45, width: 1.2, cooldown: 5 },
  lunge: { warning: 1.5, travel: 0.42, width: 1.2, cooldown: 7 },
  /** Sweeps the half of the walkway you stand on, and a little beyond the middle. Long enough for a long word. */
  swing: { warning: 2.3, travel: 0.4, width: 4, cooldown: 7 },
} as const;
export type AttackKind = keyof typeof ATTACKS;

/** How the lamp goes round over his head, in radians per second: from this speed, and so much faster every second. */
export const WHIRL = { from: 2.4, faster: 4 } as const;

export const ATTACK_FIRST_DELAY = 1.5;
/** Where the lamp's sweep ends, past the end of the walkway. */
export const SWING_END = 3.6;
/** The Brute lunges from between these distances, and The Conductor swings his lamp from this close. */
export const LUNGE_RANGE = [4, 9] as const;
export const SWING_RANGE = 8.5;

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
  /** Words to type before it dies. The Hive has one on each of its heads, all at once. */
  readonly words: number;
  /** Its words can only be read from this close. */
  readonly wordsFrom?: number;
  /** Comes out of the tunnel at this speed until it is this close. */
  readonly hurry?: { readonly until: number; readonly speed: number };
  /** Level from which it arrives, and how often compared to the others. When masters come is in levels.ts. */
  readonly level: number;
  readonly share: number;
  /** Most of its kind on the platform at once. */
  readonly most?: number;
  /** Length of its words, if not simply what suits the level. */
  readonly wordSize?: 'short' | 'longest';
}

export const ZOMBIES: Record<ZombieKind, ZombieRules> = {
  walker: { speed: 1.2, stopAt: 0, headHeight: 1.65, radius: 0.36, words: 1, level: 1, share: 5 },
  runner: { speed: 3.5, stopAt: 0, headHeight: 1.6, radius: 0.36, words: 1, level: 2, share: 2.5, wordSize: 'short' },
  spitter: { speed: 1.2, stopAt: 12, headHeight: 1.95, radius: 0.38, attack: 'spit', words: 1, level: 2, share: 2, most: 2 },
  crawler: { speed: 1.6, stopAt: 0, headHeight: 0.6, radius: 0.36, tail: 0.75, words: 1, level: 3, share: 2 },
  armoured: { speed: 1.8, stopAt: 0, headHeight: 1.7, radius: 0.42, words: 2, level: 3, share: 1.6 },
  bloater: { speed: 1.0, stopAt: 0, headHeight: 1.7, radius: 0.55, words: 1, level: 4, share: 1.6 },
  screamer: { speed: 1.2, stopAt: 0, headHeight: 1.6, radius: 0.36, words: 1, level: 4, share: 1.2, most: 1, wordSize: 'longest' },
  brute: { speed: 1.0, stopAt: 0, headHeight: 2.1, radius: 0.6, attack: 'lunge', words: 3, level: 5, share: 1, most: 2 },
  conductor: { speed: 0.32, stopAt: 0, headHeight: 2.6, radius: 0.7, attack: 'swing', master: true, words: 4, wordsFrom: 16, hurry: { until: 9, speed: 2.4 }, level: 3, share: 0 },
  hive: { speed: 0.5, stopAt: 0, headHeight: 1.2, radius: 1.3, master: true, words: 10, wordsFrom: 21, hurry: { until: 20, speed: 1.4 }, level: 5, share: 0 },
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
  /** Seconds of silence before the first of a level appears. */
  hush: 1.6,
  /** It comes once this few of the others are left, or after this many seconds. */
  company: 3,
  patience: 8,
  /** Most of each at the same time, and the seconds between two that come. */
  together: { conductor: 2, hive: 1 } satisfies Record<MasterKind, number>,
  apart: 5,
  /** The station goes dark after each section of The Conductor's sentence. */
  blackout: 2,
} as const;

/** What holds The Conductor up on his way to you, in metres and seconds. */
export const CONDUCTOR = {
  /** Each section of his sentence throws him back a little. */
  recoil: { by: 0.8, lasts: 0.9 },
  /** So does his own lamp, when it bounces off your shield. */
  rebound: { by: 1.2, lasts: 1.2 },
} as const;

/**
 * Once The Conductor has reached the barricade, a foot away from it, he brings his lamp down on your head. No shield,
 * no step aside and no last word can save you then, whatever health you have left. Times are in seconds.
 */
export const BLOW = {
  /** He raises the lamp over you first, and it strikes at this moment. */
  lands: 1.25,
  /** He steps in front of you meanwhile: at most so far to the side, and up to here. */
  aside: 1.6,
  stands: 0.7,
  /** When the others stand in his way there, he strikes over their heads, from this many metres further back. */
  over: 2.4,
  /** You reel, your knees give way, and your back hits the walkway. */
  floor: 2.75,
} as const;

const degrees = (all: readonly number[]): readonly number[] => all.map((angle) => (angle * Math.PI) / 180);

/** The Hive is a ring of ten bodies that rolls towards you, round and round. Angles are in radians. */
export const HIVE = {
  /** Which way each body looks, next to the first one: six that walk on their hands, and four on top. As the model was built. */
  turns: degrees([0, 61, 119, 181, 242, 300, 31, 118, 212, 301]),
  /** How fast it turns, each second. Faster when it has to bring a living head round to you. */
  spin: 0.55,
  hurry: 1.6,
  /** A word can be read as long as its head is turned no further away from you than this. */
  reads: 1.75,
  /** It never hides so many of its heads that you see fewer than this. */
  shows: 3,
  /** Each body it loses throws it back a little, and swings it round. In metres, seconds, and radians per second. */
  recoil: { by: 0.5, lasts: 0.8, swing: 0.9 },
  /** The shockwave of a canister throws it back this far, but only away from the barricade. */
  shoved: 2.5,
} as const;

/** The Hive throws lumps of poison at the walkway, several bodies at the same time. */
export const POISON = {
  /** From raising an arm until the lump leaves the hand, and from there until it lands. */
  warning: 1.6,
  travel: 0.7,
  /** Four of them side by side cover the whole walkway. */
  width: 1.56,
  lanes: [-2.25, -0.75, 0.75, 2.25],
  /** The closer it is, the more lumps at once and the shorter the rest between them. From near to far. */
  volleys: [
    { within: 4.5, lumps: 4, every: 2.9 },
    { within: 8, lumps: 3, every: 3.4 },
    { within: 14, lumps: 2, every: 4 },
    { within: 21, lumps: 1, every: 4.8 },
  ],
  /** Longer than that after a shield has stopped them, and so many metres back. */
  daunted: 1.8,
  shrinks: 0.8,
} as const;

/** Seconds the shield still stands after the last of the poison has hit it, while that runs down the outside. */
export const SHIELD = {
  stands: 1.15,
  /**
   * How long you get to type its word depends on how fast you type yourself: so many seconds to see it, and then your
   * own time for each letter with some to spare. The warning is never shorter than for everyone else, nor longer than
   * `most` times that. The word against the lamp is a long one, so there it can be more.
   */
  look: 0.9, spare: 1.25, most: 1.9, mostLong: 2.6,
} as const;

/** What The Hive does once it reaches the barricade. Whatever health you have left, this is the end. Times are in seconds. */
export const BREACH = {
  /** It rears up over the barricade first: your last chance to shoot it. */
  rears: 2.4,
  /** Each head it loses then holds it up for this long. */
  flinch: 0.9,
  /** While your gun is being reloaded, it only rears up at this share of its speed. */
  waits: 0.35,
  /** Then it bursts through the barricade and comes down on top of you, with its middle so far behind the barricade. */
  leap: 0.8,
  lands: 1.42,
  /** All its mouths empty themselves over you: from when, and until nothing can be seen any more. */
  vomits: 1.6,
  drowns: 4.4,
  /** Seconds between two gushes. */
  heaves: 1.02,
  /** When your back hits the walkway. */
  floor: 0.74,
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

/** The two tracks left of it: the middle of the one that is free and of the one where the wreck stands. Must match tools/station.py. */
export const TRACK = {
  free: -6.95,
  wreck: -11.05,
  /** Heights of the water, of the stones the rails lie on, and of the ditch along the platform. */
  water: -0.42,
  stones: -0.47,
  ditch: -1.25,
  /** Where the stones end and the ditch begins. */
  edge: -5.72,
} as const;

/** Height of the ground at a place across the station: the platform, the ditch along it, and the stones under the rails. */
export function groundAt(x: number): number {
  if (x >= PLATFORM.left) return 0;
  const slope = Math.min(1, Math.max(0, (x - TRACK.edge) / 0.35));
  return TRACK.stones + (TRACK.ditch - TRACK.stones) * slope;
}

/** The train on the free track. It comes when a tall zombie has died, and takes the body along. */
export const EXPRESS = {
  /** Seconds after the death until it sets out: at least so many, and so many more for each metre he is away from the track. */
  waits: [0.5, 0.15],
  /** From here on the platform is over, for someone who stands on it. */
  edge: PLATFORM.left + 0.3,
  /** Two who die within so many seconds are taken by the same train. */
  together: 0.5,
  /** It sets out this far behind the barricade, at this many metres per second. */
  from: -14,
  speed: 30,
  /** The number of carriages, and the length of one with its coupling. */
  carriages: 5,
  long: 16.6,
  /** Half the width of a carriage. */
  half: 1.35,
  /** This far behind its nose it strikes: the front corner of the third carriage, in the middle of the train. */
  strikes: 33.2,
  /** Its last lamp has gone out in the dark, this far ahead. */
  gone: 62,
  /** All of it is shown in slow motion. Speed of the world while the ground shakes, while the train comes and passes, and when it strikes. */
  slow: { quake: 0.66, passes: 0.58, strikes: 0.19 },
} as const;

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

export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
/** How fast new words come, compared to normal. */
export const WORD_PACE: Record<Difficulty, number> = { easy: 0.75, normal: 1, hard: 1.25 };
