"use client";

import { useRef, useMemo, Suspense } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Model as StreetModel } from "./StreetScene";

/* ─── Dark destroyed city street environment ─── */

// 1. Add a prop interface
interface GameSceneProps {
  isDaytime?: boolean;
}

function NeonSign({
  position,
  text,
  color,
  size = 1.5,
}: {
  position: [number, number, number];
  text: string;
  color: string;
  size?: number;
}) {
  const lightRef = useRef<THREE.PointLight>(null);

  useFrame((state) => {
    if (lightRef.current) {
      lightRef.current.intensity =
        1.5 + Math.sin(state.clock.elapsedTime * 3 + position[0]) * 0.5;
    }
  });

  return (
    <group position={position}>
      <pointLight
        ref={lightRef}
        color={color}
        intensity={2}
        distance={15}
        decay={2}
      />
      <mesh>
        <planeGeometry args={[text.length * size * 0.6, size * 1.2]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={2}
          transparent
          opacity={0.15}
        />
      </mesh>
    </group>
  );
}

function Rubble({ position }: { position: [number, number, number] }) {
  const pieces = useMemo(() => {
    return Array.from({ length: 6 }, () => ({
      pos: [
        (Math.random() - 0.5) * 3,
        Math.random() * 0.3,
        (Math.random() - 0.5) * 2,
      ] as [number, number, number],
      size: [
        0.2 + Math.random() * 0.6,
        0.1 + Math.random() * 0.3,
        0.2 + Math.random() * 0.5,
      ] as [number, number, number],
      rot: Math.random() * Math.PI,
    }));
  }, []);

  return (
    <group position={position}>
      {pieces.map((p, i) => (
        <mesh
          key={i}
          position={p.pos}
          rotation={[0, p.rot, Math.random() * 0.3]}
        >
          <boxGeometry args={p.size} />
          <meshStandardMaterial
            color={`hsl(30, 5%, ${10 + Math.random() * 15}%)`}
            roughness={0.95}
          />
        </mesh>
      ))}
    </group>
  );
}

export default function GameScene({ isDaytime = true }: GameSceneProps) {
  const skyColor = isDaytime ? "#87CEEB" : "#0a0a1a"; // Light blue vs Dark navy
  const fogColor = isDaytime ? "#b0d0e0" : "#0a0a1a"; // Lighter fog for day
  const ambientIntensity = isDaytime ? 2.5 : 0.6; // Brighter overall light for day
  const directionalIntensity = isDaytime ? 3.5 : 1.2; // The "Sun" vs the "Moon"

  return (
    <>
      {/* ── LIGHTING ── */}
      <ambientLight intensity={ambientIntensity} />
      <directionalLight
        position={[10, 20, 10]}
        intensity={directionalIntensity}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
      />
      <hemisphereLight args={["#334466", "#222211", 0.8]} />
      <pointLight position={[0, 8, 0]} intensity={3} distance={40} decay={2} />
      <pointLight
        position={[0, 6, -20]}
        intensity={2}
        distance={30}
        decay={2}
        color="#ffaa66"
      />
      <pointLight
        position={[0, 6, -40]}
        intensity={2}
        distance={30}
        decay={2}
        color="#ffaa66"
      />

      {/* ── DARK SKY ── */}
      <fog attach="fog" args={[fogColor, 60, 150]} />
      <color attach="background" args={[skyColor]} />

      {/* ── GROUND: extended beyond model ── */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.05, 0]}
        receiveShadow
      >
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color="#1a1915" roughness={0.95} metalness={0} />
      </mesh>

      {/* ── NEON SIGNS ── */}
      <NeonSign
        position={[-14, 14, -19]}
        text="ZOMBIE"
        color="#ff1a1a"
        size={2}
      />
      <NeonSign
        position={[-13, 12, -19]}
        text="TYPING FPS"
        color="#ff1a1a"
        size={1}
      />
      <NeonSign
        position={[16, 16, -24]}
        text="NIGHTRAID"
        color="#ff3388"
        size={1.8}
      />
      <NeonSign
        position={[21, 12, -24]}
        text="Route 66"
        color="#ffcc00"
        size={1}
      />
      <NeonSign
        position={[14, 10, -34]}
        text="SURVIVE"
        color="#00ff44"
        size={1.2}
      />

      {/* ── RUBBLE / DEBRIS ── */}
      <Rubble position={[-5, 0, -8]} />
      <Rubble position={[4, 0, -12]} />
      <Rubble position={[-8, 0, -18]} />
      <Rubble position={[7, 0, -25]} />
      <Rubble position={[0, 0, -30]} />

      {/* Wrecked car-like boxes */}
      <mesh position={[-5, 0.5, -10]} rotation={[0, 0.3, 0]} castShadow>
        <boxGeometry args={[3.5, 1.2, 1.8]} />
        <meshStandardMaterial color="#1a1a1a" roughness={0.9} />
      </mesh>
      <mesh position={[6, 0.5, -18]} rotation={[0, -0.5, 0.05]} castShadow>
        <boxGeometry args={[3, 1, 1.6]} />
        <meshStandardMaterial color="#151510" roughness={0.9} />
      </mesh>

      {/* Overturned barrel */}
      <mesh position={[-3, 0.3, -6]} rotation={[Math.PI / 2 + 0.2, 0, 0.4]}>
        <cylinderGeometry args={[0.35, 0.35, 0.9, 12]} />
        <meshStandardMaterial color="#222211" roughness={0.85} />
      </mesh>

      {/* ── 3D STREET MODEL ── */}
      <Suspense fallback={null}>
        <StreetModel
          position={[0, 0, -15]}
          scale={[0.55, 0.55, 0.55]}
          rotation={[0, Math.PI, 0]}
        />
      </Suspense>

      {/* Street lamp (broken) */}
      <mesh position={[-6, 3, -14]} castShadow>
        <cylinderGeometry args={[0.08, 0.1, 6, 8]} />
        <meshStandardMaterial color="#333333" metalness={0.5} roughness={0.6} />
      </mesh>
      <pointLight
        position={[-6, 5.5, -14]}
        color="#ffaa44"
        intensity={0.8}
        distance={8}
        decay={2}
      />
    </>
  );
}
