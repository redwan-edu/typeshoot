"use client";

import { useRef, useCallback } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "../store/gameStore";
import Zombie from "../components/Zombie";
import DeathParticles from "../components/DeathParticles";

const MAX_ZOMBIES = 20;
const BETWEEN_WAVE_DELAY = 5.0; // seconds between waves

export default function ZombieSpawner() {
  const { camera } = useThree();
  const spawnTimer = useRef(1.5); // first spawn after 1.5s

  const zombies = useGameStore((s) => s.zombies);
  const gameOver = useGameStore((s) => s.gameOver);
  const spawnZombie = useGameStore((s) => s.spawnZombie);
  const spawnBoss = useGameStore((s) => s.spawnBoss);
  const updateZombies = useGameStore((s) => s.updateZombies);
  const clearOldFeedback = useGameStore((s) => s.clearOldFeedback);
  const deathEvents = useGameStore((s) => s.deathEvents);
  const removeDeathEvent = useGameStore((s) => s.removeDeathEvent);
  const waveConfig = useGameStore((s) => s.waveConfig);
  const waveZombiesSpawned = useGameStore((s) => s.waveZombiesSpawned);
  const waveZombiesKilled = useGameStore((s) => s.waveZombiesKilled);
  const waveActive = useGameStore((s) => s.waveActive);
  const waveBossesSpawned = useGameStore((s) => s.waveBossesSpawned);
  const tickWaveTimer = useGameStore((s) => s.tickWaveTimer);

  useFrame((_, delta) => {
    if (gameOver) return;

    // ── Between-wave countdown ──
    if (!waveActive) {
      tickWaveTimer(delta);
      // Still update existing zombie positions & cleanup
      updateZombies(delta, [camera.position.x, 0, camera.position.z]);
      clearOldFeedback();
      return;
    }

    // ── Wave spawning logic ──
    const activeZombies = zombies.filter((z) => z.active).length;
    const allSpawned = waveZombiesSpawned >= waveConfig.zombieCount;
    const bossesNeeded = waveConfig.hasBoss
      ? waveConfig.bossCount - waveBossesSpawned
      : 0;

    // Check if wave is complete (all spawned AND all killed)
    if (allSpawned && bossesNeeded <= 0 && activeZombies === 0) {
      // Start inter-wave countdown
      useGameStore.setState({
        waveActive: false,
        waveTimer: BETWEEN_WAVE_DELAY,
      });
    }

    // Spawn timer
    spawnTimer.current -= delta;

    if (spawnTimer.current <= 0 && activeZombies < MAX_ZOMBIES) {
      const forward = new THREE.Vector3(0, 0, -1);
      forward.applyQuaternion(camera.quaternion);
      forward.y = 0;
      forward.normalize();

      const pPos: [number, number, number] = [
        camera.position.x,
        0,
        camera.position.z,
      ];
      const pDir: [number, number, number] = [forward.x, 0, forward.z];

      // Spawn boss when ~60% of regular zombies are spawned
      if (
        bossesNeeded > 0 &&
        waveZombiesSpawned >= waveConfig.zombieCount * 0.6
      ) {
        spawnBoss(pPos, pDir);
      } else if (!allSpawned) {
        spawnZombie(pPos, pDir);
      }

      spawnTimer.current = waveConfig.spawnInterval;
    }

    // Update zombie positions
    updateZombies(delta, [camera.position.x, 0, camera.position.z]);
    clearOldFeedback();
  });

  const handleParticleComplete = useCallback(
    (id: string) => {
      removeDeathEvent(id);
    },
    [removeDeathEvent],
  );

  return (
    <>
      {zombies
        .filter((z) => z.active)
        .map((z) => (
          <Zombie key={z.id} data={z} />
        ))}

      {deathEvents.map((de) => (
        <DeathParticles
          key={de.id}
          position={de.position}
          color={de.isBoss ? "#ff4444" : "#88ff44"}
          onComplete={() => handleParticleComplete(de.id)}
        />
      ))}
    </>
  );
}
