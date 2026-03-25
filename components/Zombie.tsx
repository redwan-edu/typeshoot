"use client";

import { useRef, useMemo, Suspense } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { ZombieData, useGameStore } from "../store/gameStore";
import { Model as ZombieGLB } from "./ZombieModel";
import { Model as ZombieWalkGLB } from "./ZombieWalkModel";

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

  // Stagger label height to avoid overlap when zombies cluster together.
  // Hash the zombie id to pick one of several Y-offset tiers.
  const labelYOffset = useMemo(() => {
    let hash = 0;
    for (let i = 0; i < data.id.length; i++) {
      hash = (hash * 31 + data.id.charCodeAt(i)) | 0;
    }
    const tiers = [17, 19, 21, 23]; // 4 height tiers
    return tiers[Math.abs(hash) % tiers.length];
  }, [data.id]);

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
      // Frozen: slight shiver
      groupRef.current.rotation.z = Math.sin(time * 20 + wobbleOffset) * 0.015;
      groupRef.current.rotation.x = 0;
    } else {
      // No manual wobble — GLB walk animations handle it
      groupRef.current.rotation.z = 0;
      groupRef.current.rotation.x = 0;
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

  return (
    <group ref={groupRef} castShadow>
      {/* ── GLB ZOMBIE MODEL (scaled) ── */}
      <group scale={[s, s, s]}>
        <Suspense fallback={null}>
          {data.modelVariant === 0 ? (
            <ZombieGLB scale={[1, 1, 1]} position={[0, 0, 0]} />
          ) : (
            <ZombieWalkGLB scale={[1, 1, 1]} position={[0, 0, 0]} />
          )}
        </Suspense>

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
      </group>

      {/* ── FROZEN INDICATOR ── */}
      {data.frozen && (
        <group position={[0, 9.2 * s, 0]}>
          <Html
            center
            transform
            sprite
            distanceFactor={25}
            zIndexRange={[100, 0]}
          >
            <div
              style={{
                color: "#66ccff",
                fontSize: "20px",
                fontWeight: "bold",
                textShadow: "1px 1px 2px #000",
                whiteSpace: "nowrap",
                pointerEvents: "none",
              }}
            >
              ❄ FROZEN
            </div>
          </Html>
        </group>
      )}

      {/* ── FLOATING WORD ── */}
      <group position={[0, labelYOffset * s, 0]}>
        <Html
          center
          transform
          sprite
          distanceFactor={35}
          occlude={false}
          zIndexRange={isTargeted ? [200, 150] : [100, 0]}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              pointerEvents: "none",
              whiteSpace: "nowrap",
            }}
          >
            {/* Boss label */}
            {isBoss && (
              <div
                style={{
                  color: "#ff44ff",
                  fontSize: "20px", // Adjusted for 3D scale
                  fontWeight: "bold",
                  textShadow: "2px 2px 0px #000", // Stronger shadow for readability without a box
                  marginBottom: "4px",
                }}
              >
                ☠ BOSS ☠
              </div>
            )}

            {/* Word container */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0px",
                background: "rgba(0, 0, 0, 0.55)",
                padding: "2px 8px",
                borderRadius: "4px",
                border: isTargeted
                  ? `2px solid ${isBoss ? "#ff44ff" : "#ff6644"}`
                  : "2px solid transparent",
              }}
            >
              {/* Typed (hit) letters - green */}
              {typed.length > 0 && (
                <span
                  style={{
                    color: "#00ff66",
                    fontSize: "36px", // Increased for better 3D visibility
                    fontWeight: "bold",
                    fontFamily: "monospace",
                    textShadow: "2px 2px 0px #000, 0px 0px 8px #00ff66", // Glow effect + solid drop shadow
                  }}
                >
                  {typed}
                </span>
              )}

              {/* Remaining letters */}
              {remaining.length > 0 && (
                <span
                  style={{
                    color: isTargeted ? "#ff6644" : difficultyColor,
                    fontSize: "32px",
                    fontWeight: "bold",
                    fontFamily: "monospace",
                    textShadow: "2px 2px 0px #000", // Hard drop shadow to read against complex backgrounds
                  }}
                >
                  {remaining}
                </span>
              )}
            </div>

            {/* Targeting indicator (Optional: Keep or remove. I kept it but made it float just under the word) */}
            {isTargeted && (
              <div
                style={{
                  width: "100%",
                  height: "4px",
                  background: isBoss ? "#ff44ff" : "#ff6644",
                  marginTop: "4px",
                  borderRadius: "2px",
                  boxShadow: "0px 2px 0px #000", // Shadow matches the text
                }}
              />
            )}
          </div>
        </Html>
      </group>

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
