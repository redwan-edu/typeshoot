"use client";

import { useEffect, useRef, useState } from "react";
import { useGameStore, TypeFeedback } from "../store/gameStore";
import {
  playHitSound,
  playKillSound,
  playMissSound,
  playWaveSound,
  playGameOverSound,
  playBossSpawnSound,
  playBossKillSound,
} from "../lib/sounds";

const hud = "font-mono font-bold tracking-wide select-none";

/* ═══════════════════════════════════════════════════════════════════
   Crosshair
   ═══════════════════════════════════════════════════════════════════ */
export function Crosshair() {
  return (
    <div className="fixed inset-0 pointer-events-none flex items-center justify-center z-50">
      <div className="relative w-8 h-8">
        <div className="absolute top-1/2 left-0 w-full h-[2px] bg-white/70 -translate-y-1/2" />
        <div className="absolute left-1/2 top-0 h-full w-[2px] bg-white/70 -translate-x-1/2" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-red-500/60" />
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   Typing Prompt — bottom center
   Shows the word currently being typed
   ═══════════════════════════════════════════════════════════════════ */

export default function TypingPrompt() {
  const activeWord = useGameStore((s) => s.activeWord);
  const activeWordTyped = useGameStore((s) => s.activeWordTyped);

  const typed = activeWord ? activeWord.slice(0, activeWordTyped) : "";
  const remaining = activeWord ? activeWord.slice(activeWordTyped) : "";
  const hasWord = activeWord.length > 0;

  return (
    <div className="absolute bottom-10 left-1/2 -translate-x-1/2 select-none z-50">
      <div
        className="relative flex items-center gap-4 px-6 py-3 bg-zinc-950/70 backdrop-blur-md border border-white/10 rounded-lg shadow-[0_10px_40px_-10px_rgba(0,0,0,0.8)] overflow-hidden transition-all duration-300"
        style={{ minWidth: "320px" }}
      >
        {/* Bottom glowing accent line that activates when locked on */}
        <div
          className={`absolute bottom-0 left-0 h-[2px] transition-all duration-300 ${
            hasWord
              ? "w-full bg-emerald-500 shadow-[0_0_12px_#10b981]"
              : "w-0 bg-transparent"
          }`}
        />

        {/* HUD Status Indicator */}
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] w-[100px] shrink-0">
          {hasWord ? (
            <>
              <div className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_#10b981] animate-pulse" />
              <span className="text-emerald-400">Locked</span>
            </>
          ) : (
            <>
              <div className="w-2 h-2 rounded-full bg-zinc-600" />
              <span className="text-zinc-500">Scanning</span>
            </>
          )}
        </div>

        {/* Vertical Divider */}
        <div className="w-[1px] h-8 bg-white/10" />

        {/* Typing Word Area */}
        <div className="flex-1 flex items-center h-8 font-mono text-2xl font-bold tracking-[0.15em]">
          {hasWord ? (
            <div className="flex items-end">
              {/* Typed Portion (Neon Green) */}
              <span
                className="text-emerald-400 transition-all duration-75"
                style={{ textShadow: "0 0 12px rgba(52, 211, 113, 0.6)" }}
              >
                {typed}
              </span>

              {/* Remaining Portion (Crisp White) */}
              <span className="text-white drop-shadow-md">{remaining}</span>

              {/* Blinking block cursor */}
              <span className="inline-block w-3 h-[4px] bg-white/80 animate-pulse ml-1 mb-[2px]" />
            </div>
          ) : (
            <span className="text-zinc-600 text-lg tracking-[0.3em] font-sans mx-auto">
              WAITING
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   Letter feedback (floating hit/miss indicators)
   ═══════════════════════════════════════════════════════════════════ */
function LetterFeedback({ fb }: { fb: TypeFeedback }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setVisible(false), 500);
    return () => clearTimeout(t);
  }, []);
  if (!visible) return null;
  return (
    <span
      className="inline-block text-2xl font-black mx-px animate-bounce"
      style={{
        color: fb.correct ? "#00ff66" : "#ff3333",
        textShadow: fb.correct
          ? "0 0 10px #00ff66, 0 0 25px #00ff6633"
          : "0 0 10px #ff3333, 0 0 25px #ff333333",
        animationDuration: "0.25s",
      }}
    >
      {fb.letter}
    </span>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   Top-Left HUD: Combo, Wave
   ═══════════════════════════════════════════════════════════════════ */
function TopLeftHUD() {
  const combo = useGameStore((s) => s.combo);
  const wave = useGameStore((s) => s.wave);
  const waveConfig = useGameStore((s) => s.waveConfig);

  return (
    <div className={`absolute top-3 left-4 ${hud} space-y-0.5`}>
      <div className="flex items-center gap-3 text-white/70 text-lg">
        <span className="cursor-pointer">⏸</span>
        <span className="cursor-pointer">⚙</span>
      </div>
      {combo > 0 && (
        <div
          className="text-lg"
          style={{
            color: "#ffcc00",
            textShadow: combo > 3 ? "0 0 12px #ff880088" : "none",
          }}
        >
          COMBO: x{combo}
        </div>
      )}
      <div className="text-white/80 text-sm">
        WAVES: {wave}/{waveConfig.zombieCount > 0 ? Math.min(wave + 5, 15) : 15}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   Top-Right HUD: Score, Kills, Lives, Level
   ═══════════════════════════════════════════════════════════════════ */
function TopRightHUD() {
  const score = useGameStore((s) => s.score);
  const kills = useGameStore((s) => s.kills);
  const wave = useGameStore((s) => s.wave);

  return (
    <div
      className={`absolute top-3 right-4 ${hud} text-right space-y-0.5 text-sm text-white/85`}
    >
      <div>SCORE: {score.toLocaleString()}</div>
      <div>KILLS: {kills}</div>
      <div>LIVES: 3 / 3</div>
      <div>LEVEL: {wave}</div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   Bottom-Left HUD: Health, Ammo
   ═══════════════════════════════════════════════════════════════════ */
function BottomLeftHUD() {
  const zombies = useGameStore((s) => s.zombies);
  // Health decreases as zombies get closer
  const activeZombies = zombies.filter((z) => z.active);
  const closestDist =
    activeZombies.length > 0
      ? Math.min(
          ...activeZombies.map((z) =>
            Math.sqrt(z.position[0] ** 2 + z.position[2] ** 2),
          ),
        )
      : 50;
  const health = Math.max(
    10,
    Math.min(100, Math.round((closestDist / 50) * 100)),
  );
  const healthColor =
    health > 50 ? "#00cc44" : health > 25 ? "#ccaa00" : "#ff3333";

  return (
    <div className={`absolute bottom-14 left-4 ${hud} space-y-1`}>
      <div style={{ color: healthColor }} className="text-sm">
        HEALTH: {health}%
      </div>
      {/* Health bar */}
      <div
        className="rounded-sm overflow-hidden"
        style={{
          width: 150,
          height: 12,
          background: "rgba(20,20,20,0.85)",
          border: "1px solid rgba(60,60,60,0.5)",
        }}
      >
        <div
          className="h-full rounded-sm transition-all duration-300"
          style={{
            width: `${health}%`,
            background: `linear-gradient(90deg, ${healthColor}, ${healthColor}cc)`,
            boxShadow: `0 0 6px ${healthColor}44`,
          }}
        />
      </div>
      {/* Ammo */}
      <div className="flex items-center gap-2 text-white/80 text-sm pt-1">
        <svg
          width="20"
          height="12"
          viewBox="0 0 20 12"
          fill="white"
          opacity={0.7}
        >
          <rect x="0" y="3" width="14" height="6" rx="1" />
          <rect x="12" y="1" width="8" height="10" rx="1" />
        </svg>
        <span>AMMO: 18/90</span>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   Wave announcement
   ═══════════════════════════════════════════════════════════════════ */
function WaveAnnouncement() {
  const wave = useGameStore((s) => s.wave);
  const waveActive = useGameStore((s) => s.waveActive);
  const waveTimer = useGameStore((s) => s.waveTimer);
  const waveConfig = useGameStore((s) => s.waveConfig);
  const [showWave, setShowWave] = useState(0);

  useEffect(() => {
    if (wave > 1) {
      setShowWave(wave);
      const t = setTimeout(() => setShowWave(0), 3000);
      return () => clearTimeout(t);
    }
  }, [wave]);

  if (!waveActive && waveTimer > 0) {
    return (
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 select-none pointer-events-none">
        <div
          className="text-5xl font-black text-cyan-400 tracking-wider text-center"
          style={{ textShadow: "0 0 30px #00ccff, 0 0 60px #00ccff44" }}
        >
          NEXT WAVE IN
        </div>
        <div
          className="text-7xl font-black text-white text-center mt-2"
          style={{ textShadow: "0 0 40px #ffffff88" }}
        >
          {Math.ceil(waveTimer)}
        </div>
      </div>
    );
  }

  if (showWave === 0) return null;

  return (
    <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 select-none pointer-events-none">
      <div
        className="text-5xl font-black text-red-500 tracking-wider animate-pulse"
        style={{ textShadow: "0 0 30px #ff0000, 0 0 60px #ff000066" }}
      >
        WAVE {showWave}
      </div>
      <div className="text-center text-white/50 text-sm mt-2">
        {waveConfig.hasBoss ? "⚠ BOSS INCOMING" : "Zombies incoming..."}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   Game Over screen
   ═══════════════════════════════════════════════════════════════════ */
function GameOverScreen() {
  const gameOver = useGameStore((s) => s.gameOver);
  const score = useGameStore((s) => s.score);
  const kills = useGameStore((s) => s.kills);
  const maxCombo = useGameStore((s) => s.maxCombo);
  const wave = useGameStore((s) => s.wave);
  const resetGame = useGameStore((s) => s.resetGame);

  if (!gameOver) return null;

  return (
    <div className="absolute inset-0 bg-black/85 flex items-center justify-center z-[60] pointer-events-auto">
      <div className="text-center space-y-5">
        <h1
          className="text-6xl font-black text-red-600 tracking-wider"
          style={{ textShadow: "0 0 40px #ff0000" }}
        >
          GAME OVER
        </h1>
        <div className="text-white/80 font-mono text-lg space-y-1.5">
          <p>
            Score:{" "}
            <span className="text-yellow-400 font-bold">
              {score.toLocaleString()}
            </span>
          </p>
          <p>
            Kills: <span className="text-red-400">{kills}</span>
          </p>
          <p>
            Wave: <span className="text-cyan-400">{wave}</span>
          </p>
          <p>
            Max Combo: <span className="text-orange-400">{maxCombo}</span>
          </p>
        </div>
        <button
          onClick={() => {
            if (document.pointerLockElement) document.exitPointerLock();
            resetGame();
          }}
          className="mt-4 px-8 py-3 bg-red-700 hover:bg-red-600 text-white font-bold text-xl rounded-lg transition-colors cursor-pointer"
        >
          TRY AGAIN
        </button>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   Start Screen — click to begin
   ═══════════════════════════════════════════════════════════════════ */
function StartScreen() {
  return (
    <div className="absolute inset-0 flex items-center justify-center z-[55] pointer-events-none select-none">
      <div className="text-center">
        <div className="text-lg font-mono text-white/50 animate-pulse">
          Click to lock mouse, then type to shoot
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   Top / Bottom dark border bars
   ═══════════════════════════════════════════════════════════════════ */
function Borders() {
  return (
    <>
      {/* Top border */}
      <div
        className="absolute top-0 left-0 right-0 pointer-events-none"
        style={{
          height: 3,
          background:
            "linear-gradient(180deg, rgba(10,10,10,0.9), transparent)",
        }}
      />
      {/* Bottom border bar (contains typing prompt area) */}
      <div
        className="absolute bottom-0 left-0 right-0 pointer-events-none"
        style={{
          height: 52,
          background:
            "linear-gradient(0deg, rgba(6,6,6,0.95), rgba(6,6,6,0.7) 50%, transparent)",
        }}
      />
    </>
  );
}

/* ═══════════════════════════════════════════════════════════════════
   Main HUD — assembles all pieces
   ═══════════════════════════════════════════════════════════════════ */
export function HUD() {
  const typedLetters = useGameStore((s) => s.typedLetters);
  const consumeSounds = useGameStore((s) => s.consumeSounds);
  const gameOver = useGameStore((s) => s.gameOver);
  const zombies = useGameStore((s) => s.zombies);

  // Sound effect handler
  useEffect(() => {
    const interval = setInterval(() => {
      const sounds = consumeSounds();
      sounds.forEach((s) => {
        switch (s) {
          case "hit":
            playHitSound();
            break;
          case "kill":
            playKillSound();
            break;
          case "miss":
            playMissSound();
            break;
          case "wave":
            playWaveSound();
            break;
          case "gameover":
            playGameOverSound();
            break;
          case "boss_spawn":
            playBossSpawnSound();
            break;
          case "boss_kill":
            playBossKillSound();
            break;
        }
      });
    }, 50);
    return () => clearInterval(interval);
  }, [consumeSounds]);

  const recentLetters = typedLetters.filter(
    (f) => Date.now() - f.timestamp < 1200,
  );

  const hasZombies = zombies.some((z) => z.active);

  return (
    <div className="fixed inset-0 pointer-events-none z-40">
      <Borders />
      <TopLeftHUD />
      <TopRightHUD />
      <BottomLeftHUD />

      {/* Typed letters feedback - center screen */}
      <div className="absolute top-[45%] left-1/2 -translate-x-1/2 flex items-center justify-center">
        {recentLetters.slice(-12).map((fb) => (
          <LetterFeedback key={fb.id} fb={fb} />
        ))}
      </div>

      <TypingPrompt />
      <WaveAnnouncement />
      <GameOverScreen />

      {!gameOver && !hasZombies && <StartScreen />}
    </div>
  );
}
