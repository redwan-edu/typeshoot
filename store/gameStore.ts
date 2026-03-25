"use client";

import { create } from "zustand";

// ─── Word pools by difficulty ───
const EASY_WORDS = [
  "run",
  "die",
  "eat",
  "rot",
  "bit",
  "gut",
  "arm",
  "leg",
  "rib",
  "jaw",
  "fog",
  "mud",
  "axe",
  "bat",
  "web",
  "pit",
  "dig",
  "ash",
  "hex",
  "cob",
];

const MEDIUM_WORDS = [
  "brain",
  "flesh",
  "crawl",
  "grave",
  "skull",
  "decay",
  "horde",
  "swarm",
  "crypt",
  "ghoul",
  "haunt",
  "blood",
  "feral",
  "dread",
  "blight",
  "virus",
  "toxic",
  "wound",
  "spine",
  "risen",
  "chaos",
  "fangs",
  "venom",
  "realm",
];

const HARD_WORDS = [
  "undead",
  "zombie",
  "infect",
  "plague",
  "coffin",
  "hunger",
  "wander",
  "devour",
  "corpse",
  "sinister",
  "mutation",
  "outbreak",
  "survival",
  "rampage",
  "necrosis",
  "gruesome",
  "cemetery",
  "darkness",
  "infected",
];

const BOSS_WORDS = [
  "apocalypse",
  "necromancer",
  "gravedigger",
  "annihilate",
  "catastrophe",
  "obliterate",
  "reanimation",
  "putrefaction",
  "abomination",
  "pestilence",
  "supernatural",
  "exterminate",
  "decomposition",
  "pandemonium",
];

// ─── Zombie type speeds (base values, scaled by wave) ───
const TYPE_SPEED: Record<ZombieType, number> = {
  easy: 1.2,
  medium: 1.8,
  hard: 2.5,
  boss: 0.9,
};

// ─── Wave configuration ───
export interface WaveConfig {
  wave: number;
  zombieCount: number; // total zombies to spawn this wave
  spawnInterval: number; // seconds between spawns
  speedMultiplier: number; // multiplied into base type speed
  hasBoss: boolean;
  bossCount: number;
  difficultyPool: ZombieType[];
}

function getWaveConfig(wave: number): WaveConfig {
  const base = {
    wave,
    zombieCount: 5 + wave * 3, // 8, 11, 14, 17…
    spawnInterval: Math.max(0.6, 2.8 - wave * 0.15), // gets faster
    speedMultiplier: 1 + (wave - 1) * 0.12, // +12% per wave
    hasBoss: wave % 3 === 0 || wave >= 8, // every 3rd wave & always after 8
    bossCount: wave >= 10 ? 2 : 1,
    difficultyPool: getDifficultyPool(wave),
  };
  return base;
}

function getDifficultyPool(wave: number): ZombieType[] {
  if (wave <= 2) return ["easy", "easy", "easy", "medium"];
  if (wave <= 4) return ["easy", "medium", "medium"];
  if (wave <= 6) return ["easy", "medium", "medium", "hard"];
  if (wave <= 8) return ["medium", "medium", "hard", "hard"];
  return ["medium", "hard", "hard", "hard"];
}

// ─── Types ───
export type ZombieType = "easy" | "medium" | "hard" | "boss";

export interface ZombieData {
  id: string;
  word: string;
  difficulty: ZombieType;
  typedCount: number;
  position: [number, number, number];
  speed: number;
  health: number;
  active: boolean;
  spawnTime: number;
  frozen: boolean; // paused because player is typing this zombie's word
  scale: number; // visual scale (boss = bigger)
  modelVariant: 0 | 1; // which zombie model to use
}

export interface DeathEvent {
  id: string;
  position: [number, number, number];
  word: string;
  timestamp: number;
  isBoss: boolean;
}

export interface TypeFeedback {
  letter: string;
  correct: boolean;
  timestamp: number;
  id: string;
}

export type SoundEvent =
  | "hit"
  | "kill"
  | "miss"
  | "wave"
  | "gameover"
  | "boss_kill"
  | "boss_spawn";

interface GameState {
  zombies: ZombieData[];
  activeZombieId: string | null;
  score: number;
  kills: number;
  wave: number;
  gameOver: boolean;
  typedLetters: TypeFeedback[];
  combo: number;
  maxCombo: number;
  deathEvents: DeathEvent[];
  pendingSounds: SoundEvent[];
  lastWave: number;

  // Active word display (for HUD)
  activeWord: string;
  activeWordTyped: number;

  // Wave system
  waveConfig: WaveConfig;
  waveZombiesSpawned: number; // how many have been spawned this wave
  waveZombiesKilled: number; // how many killed this wave
  waveActive: boolean; // is a wave currently running
  waveTimer: number; // countdown between waves (seconds)
  waveBossesSpawned: number;

  // Actions
  spawnZombie: (
    playerPos: [number, number, number],
    playerDir: [number, number, number],
  ) => void;
  spawnBoss: (
    playerPos: [number, number, number],
    playerDir: [number, number, number],
  ) => void;
  typeLetter: (letter: string) => void;
  updateZombies: (delta: number, playerPos: [number, number, number]) => void;
  removeZombie: (id: string) => void;
  removeDeathEvent: (id: string) => void;
  consumeSounds: () => SoundEvent[];
  resetGame: () => void;
  clearOldFeedback: () => void;
  advanceWave: () => void;
  tickWaveTimer: (delta: number) => void;
}

let zombieIdCounter = 0;

function getRandomWord(pool: ZombieType): {
  word: string;
  difficulty: ZombieType;
} {
  let wordPool: string[];
  switch (pool) {
    case "easy":
      wordPool = EASY_WORDS;
      break;
    case "medium":
      wordPool = MEDIUM_WORDS;
      break;
    case "hard":
      wordPool = HARD_WORDS;
      break;
    case "boss":
      wordPool = BOSS_WORDS;
      break;
  }
  return {
    word: wordPool[Math.floor(Math.random() * wordPool.length)],
    difficulty: pool,
  };
}

function pickDifficulty(diffPool: ZombieType[]): ZombieType {
  return diffPool[Math.floor(Math.random() * diffPool.length)];
}

function generateId(): string {
  return `zombie_${++zombieIdCounter}_${Date.now()}`;
}

function createSpawnPosition(
  playerPos: [number, number, number],
  playerDir: [number, number, number],
  minDist: number,
  maxDist: number,
  existingZombies: ZombieData[],
): [number, number, number] {
  // Spawn straight ahead along playerDir, spread into lanes to avoid overlap
  const dirX = playerDir[0];
  const dirZ = playerDir[2];
  const perpX = -dirZ;
  const perpZ = dirX;

  // Use lanes: -6, -3, 0, 3, 6 (5 lanes across the alley width)
  const lanes = [-6, -3, 0, 3, 6];

  // Try to pick a lane that doesn't have a nearby active zombie
  const shuffledLanes = [...lanes].sort(() => Math.random() - 0.5);
  let bestLane = shuffledLanes[0];
  let bestMinDist = 0;

  for (const lane of shuffledLanes) {
    const candidateX = playerPos[0] + perpX * lane;
    const candidateZ = playerPos[2] + perpZ * lane;
    // Find closest active zombie to this lane
    let closestDist = Infinity;
    for (const z of existingZombies) {
      if (!z.active) continue;
      const dx = z.position[0] - candidateX;
      const dz = z.position[2] - candidateZ;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < closestDist) closestDist = d;
    }
    if (closestDist > bestMinDist) {
      bestMinDist = closestDist;
      bestLane = lane;
    }
  }

  // Stagger depth with some randomness
  const distance = minDist + Math.random() * (maxDist - minDist);
  const x = playerPos[0] + dirX * distance + perpX * bestLane;
  const z = playerPos[2] + dirZ * distance + perpZ * bestLane;
  return [x, 0, z];
}

const INITIAL_WAVE_CONFIG = getWaveConfig(1);

export const useGameStore = create<GameState>((set, get) => ({
  zombies: [],
  activeZombieId: null,
  score: 0,
  kills: 0,
  wave: 1,
  gameOver: false,
  typedLetters: [],
  combo: 0,
  maxCombo: 0,
  deathEvents: [],
  pendingSounds: [],
  lastWave: 1,
  activeWord: "",
  activeWordTyped: 0,

  // Wave system
  waveConfig: INITIAL_WAVE_CONFIG,
  waveZombiesSpawned: 0,
  waveZombiesKilled: 0,
  waveActive: true,
  waveTimer: 0,
  waveBossesSpawned: 0,

  // ─── Spawn a regular zombie ───
  spawnZombie: (playerPos, playerDir) => {
    const state = get();
    if (state.gameOver) return;

    const diff = pickDifficulty(state.waveConfig.difficultyPool);
    const { word } = getRandomWord(diff);
    const position = createSpawnPosition(
      playerPos,
      playerDir,
      70,
      100,
      state.zombies,
    );

    const baseSpeed = TYPE_SPEED[diff];
    const speed =
      baseSpeed * state.waveConfig.speedMultiplier + Math.random() * 0.3;

    const zombie: ZombieData = {
      id: generateId(),
      word: word.toUpperCase(),
      difficulty: diff,
      typedCount: 0,
      position,
      speed,
      health: word.length,
      active: true,
      spawnTime: Date.now(),
      frozen: false,
      scale: 1,
      modelVariant: (Math.random() < 0.5 ? 0 : 1) as 0 | 1,
    };

    set((s) => ({
      zombies: [...s.zombies, zombie],
      waveZombiesSpawned: s.waveZombiesSpawned + 1,
    }));
  },

  // ─── Spawn a boss zombie ───
  spawnBoss: (playerPos, playerDir) => {
    const state = get();
    if (state.gameOver) return;

    const { word } = getRandomWord("boss");
    const position = createSpawnPosition(
      playerPos,
      playerDir,
      80,
      110,
      state.zombies,
    );

    const baseSpeed = TYPE_SPEED.boss;
    const speed = baseSpeed * state.waveConfig.speedMultiplier;

    const zombie: ZombieData = {
      id: generateId(),
      word: word.toUpperCase(),
      difficulty: "boss",
      typedCount: 0,
      position,
      speed,
      health: word.length,
      active: true,
      spawnTime: Date.now(),
      frozen: false,
      scale: 1.8,
      modelVariant: (Math.random() < 0.5 ? 0 : 1) as 0 | 1,
    };

    set((s) => ({
      zombies: [...s.zombies, zombie],
      waveBossesSpawned: s.waveBossesSpawned + 1,
      pendingSounds: [...s.pendingSounds, "boss_spawn"],
    }));
  },

  // ─── Type a letter ───
  typeLetter: (letter: string) => {
    const state = get();
    if (state.gameOver) return;

    const upperLetter = letter.toUpperCase();
    let targetZombie: ZombieData | undefined;

    // If we have an active target, continue typing its word
    if (state.activeZombieId) {
      targetZombie = state.zombies.find(
        (z) => z.id === state.activeZombieId && z.active,
      );
    }

    // If no active target, find a zombie whose next letter matches (prefer closest)
    if (!targetZombie) {
      targetZombie = state.zombies
        .filter((z) => z.active && z.word[z.typedCount] === upperLetter)
        .sort((a, b) => {
          const distA = Math.sqrt(a.position[0] ** 2 + a.position[2] ** 2);
          const distB = Math.sqrt(b.position[0] ** 2 + b.position[2] ** 2);
          return distA - distB;
        })[0];
    }

    const now = Date.now();
    const feedbackId = `fb_${now}_${Math.random()}`;

    if (targetZombie) {
      const expectedLetter = targetZombie.word[targetZombie.typedCount];

      if (expectedLetter === upperLetter) {
        // ── CORRECT HIT ──
        const newTypedCount = targetZombie.typedCount + 1;
        const isKilled = newTypedCount >= targetZombie.word.length;
        const isBoss = targetZombie.difficulty === "boss";

        // Freeze the zombie we're typing at, unfreeze the previously frozen one
        const updatedZombies = state.zombies.map((z) => {
          if (z.id === targetZombie!.id) {
            return {
              ...z,
              typedCount: newTypedCount,
              health: z.word.length - newTypedCount,
              active: !isKilled,
              frozen: !isKilled, // freeze while being typed
            };
          }
          // Unfreeze any other zombie that was previously frozen
          if (z.frozen && z.id !== targetZombie!.id) {
            return { ...z, frozen: false };
          }
          return z;
        });

        const newCombo = state.combo + 1;
        const killBonus = isBoss
          ? targetZombie.word.length * 25 * newCombo
          : targetZombie.word.length * 10 * newCombo;
        const sounds: SoundEvent[] = isKilled
          ? [isBoss ? "boss_kill" : "kill"]
          : ["hit"];

        const newDeathEvents = isKilled
          ? [
              ...state.deathEvents,
              {
                id: targetZombie.id,
                position: [...targetZombie.position] as [
                  number,
                  number,
                  number,
                ],
                word: targetZombie.word,
                timestamp: now,
                isBoss,
              },
            ]
          : state.deathEvents;

        set({
          zombies: updatedZombies,
          activeZombieId: isKilled ? null : targetZombie.id,
          activeWord: isKilled ? "" : targetZombie.word,
          activeWordTyped: isKilled ? 0 : newTypedCount,
          score: state.score + (isKilled ? killBonus : 1),
          kills: state.kills + (isKilled ? 1 : 0),
          waveZombiesKilled: state.waveZombiesKilled + (isKilled ? 1 : 0),
          combo: newCombo,
          maxCombo: Math.max(state.maxCombo, newCombo),
          deathEvents: newDeathEvents,
          pendingSounds: [...state.pendingSounds, ...sounds],
          typedLetters: [
            ...state.typedLetters,
            {
              letter: upperLetter,
              correct: true,
              timestamp: now,
              id: feedbackId,
            },
          ],
        });
      } else {
        // ── WRONG LETTER ── unfreeze the targeted zombie, break combo
        const updatedZombies = state.zombies.map((z) =>
          z.frozen ? { ...z, frozen: false } : z,
        );
        set({
          zombies: updatedZombies,
          combo: 0,
          activeZombieId: null,
          activeWord: "",
          activeWordTyped: 0,
          pendingSounds: [...state.pendingSounds, "miss"],
          typedLetters: [
            ...state.typedLetters,
            {
              letter: upperLetter,
              correct: false,
              timestamp: now,
              id: feedbackId,
            },
          ],
        });
      }
    } else {
      // ── NO MATCHING ZOMBIE ──
      const updatedZombies = state.zombies.map((z) =>
        z.frozen ? { ...z, frozen: false } : z,
      );
      set({
        zombies: updatedZombies,
        combo: 0,
        activeZombieId: null,
        activeWord: "",
        activeWordTyped: 0,
        pendingSounds: [...state.pendingSounds, "miss"],
        typedLetters: [
          ...state.typedLetters,
          {
            letter: upperLetter,
            correct: false,
            timestamp: now,
            id: feedbackId,
          },
        ],
      });
    }
  },

  // ─── Update zombie movement ───
  updateZombies: (delta, playerPos) => {
    const state = get();
    if (state.gameOver) return;

    let gameOver = false;

    const updatedZombies = state.zombies
      .filter((z) => z.active)
      .map((z) => {
        // FROZEN: zombie paused because player is typing its word
        if (z.frozen) return z;

        const dx = playerPos[0] - z.position[0];
        const dz = playerPos[2] - z.position[2];
        const dist = Math.sqrt(dx * dx + dz * dz);

        if (dist < 2) {
          gameOver = true;
          return z;
        }

        const moveX = (dx / dist) * z.speed * delta;
        const moveZ = (dz / dist) * z.speed * delta;

        return {
          ...z,
          position: [
            z.position[0] + moveX,
            z.position[1],
            z.position[2] + moveZ,
          ] as [number, number, number],
        };
      });

    const newSounds: SoundEvent[] = [];
    if (gameOver && !state.gameOver) {
      newSounds.push("gameover");
    }

    set({
      zombies: updatedZombies,
      gameOver,
      pendingSounds: [...state.pendingSounds, ...newSounds],
    });
  },

  // ─── Wave management ───
  advanceWave: () => {
    const state = get();
    const nextWave = state.wave + 1;
    const config = getWaveConfig(nextWave);
    set({
      wave: nextWave,
      waveConfig: config,
      waveZombiesSpawned: 0,
      waveZombiesKilled: 0,
      waveActive: true,
      waveTimer: 0,
      waveBossesSpawned: 0,
      lastWave: nextWave,
      pendingSounds: [...state.pendingSounds, "wave"],
    });
  },

  tickWaveTimer: (delta) => {
    const state = get();
    if (state.gameOver || state.waveActive) return;
    const newTimer = state.waveTimer - delta;
    if (newTimer <= 0) {
      get().advanceWave();
    } else {
      set({ waveTimer: newTimer });
    }
  },

  removeZombie: (id) => {
    set((s) => ({
      zombies: s.zombies.filter((z) => z.id !== id),
    }));
  },

  removeDeathEvent: (id) => {
    set((s) => ({
      deathEvents: s.deathEvents.filter((d) => d.id !== id),
    }));
  },

  consumeSounds: () => {
    const sounds = get().pendingSounds;
    if (sounds.length > 0) {
      set({ pendingSounds: [] });
    }
    return sounds;
  },

  resetGame: () => {
    const config = getWaveConfig(1);
    set({
      zombies: [],
      activeZombieId: null,
      score: 0,
      kills: 0,
      wave: 1,
      gameOver: false,
      typedLetters: [],
      combo: 0,
      maxCombo: 0,
      deathEvents: [],
      pendingSounds: [],
      lastWave: 1,
      activeWord: "",
      activeWordTyped: 0,
      waveConfig: config,
      waveZombiesSpawned: 0,
      waveZombiesKilled: 0,
      waveActive: true,
      waveTimer: 0,
      waveBossesSpawned: 0,
    });
  },

  clearOldFeedback: () => {
    const now = Date.now();
    set((s) => ({
      typedLetters: s.typedLetters.filter((f) => now - f.timestamp < 2000),
    }));
  },
}));
