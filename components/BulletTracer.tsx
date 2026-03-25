"use client";

import { useRef, useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "../store/gameStore";

interface Bullet {
  active: boolean;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
}

const MAX_BULLETS = 15;
const BULLET_SPEED = 250;
const BULLET_LIFETIME = 1.0;

export default function BulletTracer() {
  const { camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const flashLightRef = useRef<THREE.PointLight>(null);
  const flashVisualRef = useRef<THREE.Group>(null);

  const prevTypedLen = useRef(0);
  const flashDecay = useRef(0);

  // Cache the target so we can shoot it even if its ID drops from the store on the final hit
  const lastTargetPos = useRef(new THREE.Vector3());
  const lastWordLength = useRef(0);

  // --- Audio Pool ---
  const gunshotSounds = useMemo(() => {
    if (typeof window === "undefined") return [];
    return Array.from({ length: 5 }, () => {
      const audio = new Audio("/sound/laser-gunshot.mp3");
      audio.volume = 0.5;
      return audio;
    });
  }, []);
  const currentSoundIndex = useRef(0);

  // --- Bullet State ---
  const bullets = useRef<Bullet[]>(
    Array.from({ length: MAX_BULLETS }, () => ({
      active: false,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      life: 0,
    })),
  );

  const bulletMeshes = useRef<(THREE.Mesh | null)[]>([]);

  const playGunshot = () => {
    if (gunshotSounds.length === 0) return;
    const sound = gunshotSounds[currentSoundIndex.current];
    sound.currentTime = 0;
    sound.play().catch(() => {});
    currentSoundIndex.current =
      (currentSoundIndex.current + 1) % gunshotSounds.length;
  };

  useFrame((_, delta) => {
    const store = useGameStore.getState();
    const typed = store.typedLetters;

    // --- 1. ALWAYS CACHE THE ACTIVE ZOMBIE'S POSITION ---
    // We do this so the final bullet knows where to go, even if the zombie is "dead" in the store
    if (store.activeZombieId) {
      const zombie = store.zombies.find(
        (z) => z.id === store.activeZombieId && z.active,
      );
      if (zombie) {
        const spreadX = (Math.random() - 0.5) * 0.3;
        const spreadY = (Math.random() - 0.5) * 0.3;
        // Zombie models are ~8-9 units tall at scale 1; aim at upper chest/head
        const bodyHeight = 7.0 * zombie.scale;
        lastTargetPos.current.set(
          zombie.position[0] + spreadX,
          zombie.position[1] + bodyHeight + spreadY,
          zombie.position[2],
        );
        lastWordLength.current = zombie.word.length;
      }
    }

    let shouldFire = false;
    let isKillShot = false;

    // --- 2. BULLET TRIGGER LOGIC ---
    if (typed.length < prevTypedLen.current) {
      // THE FIX: 1 second after death, the store clears the array.
      // We silently reset our tracker here. NO FIRING.
      prevTypedLen.current = typed.length;
    }

    if (typed.length > prevTypedLen.current) {
      // Normal Keystroke
      const latest = typed[typed.length - 1];
      if (latest && latest.correct) {
        shouldFire = true;

        // Check if this keystroke finishes the word naturally
        if (typed.length === lastWordLength.current) {
          isKillShot = true;
        }
      }
      // Update tracker so we don't fire again for this letter
      prevTypedLen.current = typed.length;
    }

    // --- 3. FIRE THE BULLET ---
    if (shouldFire) {
      const freeBullet = bullets.current.find((b) => !b.active);

      if (freeBullet) {
        // Muzzle Position (Fixed to bottom right of screen)
        const muzzlePos = new THREE.Vector3(0.4, -0.25, -1.2);
        muzzlePos.applyQuaternion(camera.quaternion);
        muzzlePos.add(camera.position);

        freeBullet.active = true;
        freeBullet.life = 0;
        freeBullet.position.copy(muzzlePos);

        // Shoot at our CACHED target position
        freeBullet.velocity
          .subVectors(lastTargetPos.current, muzzlePos)
          .normalize()
          .multiplyScalar(BULLET_SPEED);

        playGunshot();

        // --- DRAMATIC MUZZLE FLASH LOGIC ---
        const shouldFlash = isKillShot || Math.random() > 0.8;

        if (shouldFlash && flashLightRef.current && flashVisualRef.current) {
          // Double the intensity for the final kill shot
          flashLightRef.current.intensity = isKillShot ? 300 : 150;

          flashVisualRef.current.visible = true;
          flashVisualRef.current.rotation.z = Math.random() * Math.PI * 2;

          const baseScale = isKillShot ? 2.0 : 1.0;
          const randomScale = baseScale + Math.random() * 0.5;
          flashVisualRef.current.scale.set(
            randomScale,
            randomScale,
            randomScale,
          );

          flashDecay.current = isKillShot ? 0.12 : 0.05;
        }
      }
    }

    // --- 4. ANIMATE MUZZLE FLASH DECAY ---
    if (flashDecay.current > 0) {
      flashDecay.current -= delta;
      const fadeRatio = Math.max(0, flashDecay.current / 0.12);

      if (flashLightRef.current) {
        flashLightRef.current.intensity = fadeRatio * 300;
      }

      if (flashVisualRef.current) {
        flashVisualRef.current.scale.setScalar(fadeRatio * 2.0);
      }
    } else {
      if (flashVisualRef.current) flashVisualRef.current.visible = false;
      if (flashLightRef.current) flashLightRef.current.intensity = 0;
    }

    // --- 5. ANIMATE BULLETS ---
    bullets.current.forEach((bullet, i) => {
      const mesh = bulletMeshes.current[i];
      if (!mesh) return;

      if (!bullet.active) {
        mesh.visible = false;
        return;
      }

      bullet.life += delta;

      if (bullet.life > BULLET_LIFETIME) {
        bullet.active = false;
        mesh.visible = false;
        return;
      }

      bullet.position.addScaledVector(bullet.velocity, delta);
      mesh.position.copy(bullet.position);

      const lookAtPos = bullet.position.clone().add(bullet.velocity);
      mesh.lookAt(lookAtPos);
      mesh.rotateX(Math.PI / 2);

      mesh.visible = true;
    });
  });

  return (
    <group ref={groupRef}>
      {/* ── DRAMATIC MUZZLE FLASH LIGHT ── */}
      <pointLight
        ref={flashLightRef}
        color="#ffaa00"
        distance={80}
        decay={1.5}
        intensity={0}
        position={[0.4, -0.25, -1.2]}
      />

      {/* ── DRAMATIC MUZZLE FLASH VISUALS ── */}
      <group ref={flashVisualRef} visible={false}>
        <mesh position={[0.4, -0.25, -1.2]}>
          <sphereGeometry args={[0.15, 8, 8]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.9} />
        </mesh>
        <mesh position={[0.4, -0.25, -1.2]}>
          <sphereGeometry args={[0.3, 8, 8]} />
          <meshBasicMaterial color="#ff6600" transparent opacity={0.6} />
        </mesh>
        <mesh position={[0.4, -0.25, -1.2]} rotation={[0, 0, Math.PI / 4]}>
          <planeGeometry args={[0.8, 0.05]} />
          <meshBasicMaterial
            color="#ffaa00"
            transparent
            opacity={0.8}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh position={[0.4, -0.25, -1.2]} rotation={[0, 0, -Math.PI / 4]}>
          <planeGeometry args={[0.8, 0.05]} />
          <meshBasicMaterial
            color="#ffaa00"
            transparent
            opacity={0.8}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* ── THE TRACERS (Bullets) ── */}
      {bullets.current.map((_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            bulletMeshes.current[i] = el;
          }}
          visible={false}
        >
          <cylinderGeometry args={[0.06, 0.06, 3.0, 8]} />
          <meshBasicMaterial color="#ffcc00" transparent opacity={0.9} />
        </mesh>
      ))}
    </group>
  );
}
