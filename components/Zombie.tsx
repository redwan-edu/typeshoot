"use client";

import { useRef, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { Billboard, Text } from "@react-three/drei";
import * as THREE from "three";
import { ZombieData, useGameStore } from "../store/gameStore";

// ─── Zombie colors by type ───
const COLORS = {
  easy: {
    skin: "#5a7a5a",
    shirt: "#4a3a2a",
    pants: "#2a2a3a",
    eyes: "#ff3333",
    eyeEmit: "#ff0000",
  },
  medium: {
    skin: "#5a7a5a",
    shirt: "#4a3a2a",
    pants: "#2a2a3a",
    eyes: "#ff6600",
    eyeEmit: "#ff4400",
  },
  hard: {
    skin: "#4a5a4a",
    shirt: "#3a2a1a",
    pants: "#1a1a2a",
    eyes: "#ff0000",
    eyeEmit: "#cc0000",
  },
  boss: {
    skin: "#3a2020",
    shirt: "#1a0a0a",
    pants: "#0a0a1a",
    eyes: "#ff00ff",
    eyeEmit: "#cc00cc",
  },
};

interface ZombieProps {
  data: ZombieData;
}

export default function Zombie({ data }: ZombieProps) {
  const groupRef = useRef<THREE.Group>(null);
  const activeZombieId = useGameStore((s) => s.activeZombieId);
  const isTargeted = activeZombieId === data.id;
  const isBoss = data.difficulty === "boss";
  const s = data.scale; // scale multiplier (1 for normal, 1.8 for boss)

  // Difficulty-based colors for the word label
  const difficultyColor = useMemo(() => {
    switch (data.difficulty) {
      case "easy":
        return "#ffffff";
      case "medium":
        return "#ffcc44";
      case "hard":
        return "#ff5555";
      case "boss":
        return "#ff44ff";
    }
  }, [data.difficulty]);

  const difficultyOutline = useMemo(() => {
    switch (data.difficulty) {
      case "easy":
        return "#333333";
      case "medium":
        return "#553300";
      case "hard":
        return "#550000";
      case "boss":
        return "#550055";
    }
  }, [data.difficulty]);

  const col = COLORS[data.difficulty];

  // Wobble animation
  const wobbleOffset = useMemo(() => Math.random() * Math.PI * 2, []);

  useFrame((state) => {
    if (!groupRef.current || !data.active) return;

    // Position
    groupRef.current.position.set(
      data.position[0],
      data.position[1],
      data.position[2],
    );

    const time = state.clock.elapsedTime;

    if (data.frozen) {
      // Frozen: slight shiver instead of walk
      groupRef.current.rotation.z = Math.sin(time * 20 + wobbleOffset) * 0.015;
      groupRef.current.rotation.x = 0;
    } else {
      // Walking wobble
      groupRef.current.rotation.z = Math.sin(time * 3 + wobbleOffset) * 0.08;
      groupRef.current.rotation.x = Math.sin(time * 2 + wobbleOffset) * 0.03;
    }

    // Face toward camera position
    const cam = state.camera.position;
    const dx = cam.x - groupRef.current.position.x;
    const dz = cam.z - groupRef.current.position.z;
    groupRef.current.rotation.y = Math.atan2(dx, dz);
  });

  if (!data.active) return null;

  const typed = data.word.slice(0, data.typedCount);
  const remaining = data.word.slice(data.typedCount);

  // Word label dimensions scale with word length
  const charWidth = 0.22;
  const wordWidth = data.word.length * charWidth;

  return (
    <group ref={groupRef} castShadow>
      {/* ── ZOMBIE BODY (scaled) ── */}
      <group scale={[s, s, s]}>
        {/* Torso */}
        <mesh position={[0, 1.1, 0]} castShadow>
          <boxGeometry args={[0.7, 0.9, 0.4]} />
          <meshStandardMaterial color={col.shirt} roughness={0.9} />
        </mesh>

        {/* Head */}
        <mesh position={[0, 1.85, 0]} castShadow>
          <boxGeometry args={[0.45, 0.5, 0.45]} />
          <meshStandardMaterial color={col.skin} roughness={0.8} />
        </mesh>

        {/* Eyes */}
        <mesh position={[-0.1, 1.9, 0.23]}>
          <sphereGeometry args={[0.06, 8, 8]} />
          <meshStandardMaterial
            color={col.eyes}
            emissive={col.eyeEmit}
            emissiveIntensity={isBoss ? 1.5 : 0.8}
          />
        </mesh>
        <mesh position={[0.1, 1.9, 0.23]}>
          <sphereGeometry args={[0.06, 8, 8]} />
          <meshStandardMaterial
            color={col.eyes}
            emissive={col.eyeEmit}
            emissiveIntensity={isBoss ? 1.5 : 0.8}
          />
        </mesh>

        {/* Boss horns */}
        {isBoss && (
          <>
            <mesh position={[-0.18, 2.2, 0]} rotation={[0, 0, 0.3]} castShadow>
              <coneGeometry args={[0.06, 0.3, 6]} />
              <meshStandardMaterial color="#220000" roughness={0.7} />
            </mesh>
            <mesh position={[0.18, 2.2, 0]} rotation={[0, 0, -0.3]} castShadow>
              <coneGeometry args={[0.06, 0.3, 6]} />
              <meshStandardMaterial color="#220000" roughness={0.7} />
            </mesh>
          </>
        )}

        {/* Left arm */}
        <group position={[-0.55, 1.2, 0.2]} rotation={[1.2, 0, -0.2]}>
          <mesh castShadow>
            <boxGeometry args={[0.2, 0.7, 0.2]} />
            <meshStandardMaterial color={col.skin} roughness={0.9} />
          </mesh>
        </group>

        {/* Right arm */}
        <group position={[0.55, 1.2, 0.2]} rotation={[1.2, 0, 0.2]}>
          <mesh castShadow>
            <boxGeometry args={[0.2, 0.7, 0.2]} />
            <meshStandardMaterial color={col.skin} roughness={0.9} />
          </mesh>
        </group>

        {/* Left leg */}
        <mesh position={[-0.18, 0.4, 0]} castShadow>
          <boxGeometry args={[0.25, 0.8, 0.25]} />
          <meshStandardMaterial color={col.pants} roughness={0.9} />
        </mesh>

        {/* Right leg */}
        <mesh position={[0.18, 0.4, 0]} castShadow>
          <boxGeometry args={[0.25, 0.8, 0.25]} />
          <meshStandardMaterial color={col.pants} roughness={0.9} />
        </mesh>
      </group>

      {/* ── FROZEN INDICATOR ── */}
      {data.frozen && (
        <Billboard position={[0, 2.1 * s + 0.1, 0]}>
          <Text
            fontSize={0.2}
            color="#66ccff"
            anchorX="center"
            anchorY="middle"
          >
            ❄ FROZEN
          </Text>
        </Billboard>
      )}

      {/* ── FLOATING WORD ── */}
      <Billboard
        position={[0, 2.3 * s + 0.5, 0]}
        follow
        lockX={false}
        lockY={false}
        lockZ={false}
      >
        {/* Boss label */}
        {isBoss && (
          <Text
            position={[0, 0.35, 0]}
            fontSize={0.18}
            color="#ff44ff"
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.008}
            outlineColor="#330033"
          >
            ☠ BOSS ☠
          </Text>
        )}

        {/* Background plate */}
        <mesh position={[0, 0, -0.01]}>
          <planeGeometry args={[wordWidth + 0.5, isBoss ? 0.65 : 0.55]} />
          <meshBasicMaterial
            color={isBoss ? "#1a001a" : isTargeted ? "#1a0a00" : "#000000"}
            transparent
            opacity={0.8}
          />
        </mesh>

        {/* Typed (hit) letters - green */}
        {typed.length > 0 && (
          <Text
            position={[-(remaining.length * charWidth * 0.5), 0, 0]}
            fontSize={0.35}
            color="#00ff66"
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.01}
            outlineColor="#003300"
          >
            {typed}
          </Text>
        )}

        {/* Remaining letters */}
        {remaining.length > 0 && (
          <Text
            position={[typed.length * charWidth * 0.5, 0, 0]}
            fontSize={0.35}
            color={isTargeted ? "#ff6644" : difficultyColor}
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.01}
            outlineColor={isTargeted ? "#330000" : difficultyOutline}
          >
            {remaining}
          </Text>
        )}

        {/* Targeting indicator */}
        {isTargeted && (
          <mesh position={[0, -0.35, 0]}>
            <planeGeometry args={[wordWidth + 0.2, 0.04]} />
            <meshBasicMaterial color={isBoss ? "#ff44ff" : "#ff6644"} />
          </mesh>
        )}
      </Billboard>

      {/* Ground shadow circle */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <circleGeometry args={[0.5 * s, 16]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.3} />
      </mesh>

      {/* Boss ground glow */}
      {isBoss && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0]}>
          <circleGeometry args={[1.2, 24]} />
          <meshBasicMaterial color="#ff00ff" transparent opacity={0.12} />
        </mesh>
      )}
    </group>
  );
}
