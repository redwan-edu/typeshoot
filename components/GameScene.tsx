"use client";

import { useRef, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

/* ─── Dark destroyed city street environment ─── */

function Building({
  position,
  width,
  height,
  depth,
  color,
}: {
  position: [number, number, number];
  width: number;
  height: number;
  depth: number;
  color: string;
}) {
  const windowsData = useMemo(() => {
    const wins: { x: number; y: number; lit: boolean; color: string }[] = [];
    const cols = Math.floor(width / 1.8);
    const rows = Math.floor(height / 2);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        wins.push({
          x: (c - (cols - 1) / 2) * 1.8,
          y: (r - (rows - 1) / 2) * 2 + 0.5,
          lit: Math.random() > 0.5,
          color: Math.random() > 0.6 ? "#aa7722" : "#334455",
        });
      }
    }
    return wins;
  }, [width, height]);

  return (
    <group position={position}>
      {/* Main building body */}
      <mesh position={[0, height / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[width, height, depth]} />
        <meshStandardMaterial color={color} roughness={0.95} metalness={0} />
      </mesh>
      {/* Windows */}
      {windowsData.map((w, i) =>
        w.lit ? (
          <mesh key={i} position={[w.x, height / 2 + w.y, depth / 2 + 0.01]}>
            <planeGeometry args={[0.8, 1.2]} />
            <meshStandardMaterial
              color={w.color}
              emissive={w.color}
              emissiveIntensity={0.4}
              transparent
              opacity={0.7}
            />
          </mesh>
        ) : null,
      )}
    </group>
  );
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

function FireEffect({ position }: { position: [number, number, number] }) {
  const lightRef = useRef<THREE.PointLight>(null);

  useFrame((state) => {
    if (lightRef.current) {
      const t = state.clock.elapsedTime;
      lightRef.current.intensity =
        3 + Math.sin(t * 8) * 1.5 + Math.random() * 0.5;
      lightRef.current.position.y = position[1] + 1 + Math.sin(t * 6) * 0.3;
    }
  });

  return (
    <group position={position}>
      <pointLight
        ref={lightRef}
        color="#ff5500"
        intensity={3}
        distance={12}
        decay={2}
      />
      {/* Fire glow planes */}
      {[0, 0.5, 1].map((yOff, i) => (
        <mesh key={i} position={[0, yOff + 0.5, 0]}>
          <planeGeometry args={[0.8, 1.2]} />
          <meshBasicMaterial
            color={i === 0 ? "#ff8800" : "#ff4400"}
            transparent
            opacity={0.3}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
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

export default function GameScene() {
  return (
    <>
      {/* ── LIGHTING ── */}
      <ambientLight intensity={0.08} color="#223344" />

      {/* Moon/key light — dim cold from above-left */}
      <directionalLight
        position={[-20, 40, -10]}
        intensity={0.3}
        color="#667788"
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-60}
        shadow-camera-right={60}
        shadow-camera-top={60}
        shadow-camera-bottom={-60}
      />

      {/* Slight warm fill from street level (fire reflections) */}
      <hemisphereLight args={["#111122", "#110800", 0.15]} />

      {/* ── DARK SKY ── */}
      <fog attach="fog" args={["#050510", 30, 120]} />
      <color attach="background" args={["#050510"]} />

      {/* ── GROUND: destroyed asphalt street ── */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[200, 200]} />
        <meshStandardMaterial color="#0e0d0a" roughness={0.98} metalness={0} />
      </mesh>

      {/* Street center markings */}
      {Array.from({ length: 30 }, (_, i) => (
        <mesh
          key={`line-${i}`}
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.01, -i * 4 + 10]}
        >
          <planeGeometry args={[0.15, 2]} />
          <meshStandardMaterial color="#1a1a12" transparent opacity={0.3} />
        </mesh>
      ))}

      {/* ── BUILDINGS: LEFT SIDE ── */}
      <Building
        position={[-18, 0, -25]}
        width={10}
        height={35}
        depth={8}
        color="#0c0c14"
      />
      <Building
        position={[-10, 0, -20]}
        width={8}
        height={28}
        depth={6}
        color="#0e0e18"
      />
      <Building
        position={[-14, 0, -40]}
        width={12}
        height={40}
        depth={10}
        color="#0a0a12"
      />
      <Building
        position={[-8, 0, -55]}
        width={9}
        height={32}
        depth={7}
        color="#0d0d16"
      />

      {/* ── BUILDINGS: RIGHT SIDE ── */}
      <Building
        position={[18, 0, -25]}
        width={10}
        height={30}
        depth={8}
        color="#0c0c14"
      />
      <Building
        position={[12, 0, -35]}
        width={8}
        height={38}
        depth={6}
        color="#0e0e18"
      />
      <Building
        position={[16, 0, -50]}
        width={11}
        height={34}
        depth={9}
        color="#0b0b14"
      />
      <Building
        position={[22, 0, -45]}
        width={9}
        height={42}
        depth={7}
        color="#0a0a12"
      />

      {/* ── BUILDINGS: FAR BACKGROUND ── */}
      <Building
        position={[-5, 0, -70]}
        width={14}
        height={45}
        depth={10}
        color="#080810"
      />
      <Building
        position={[8, 0, -65]}
        width={12}
        height={38}
        depth={8}
        color="#090912"
      />
      <Building
        position={[0, 0, -80]}
        width={20}
        height={50}
        depth={12}
        color="#070710"
      />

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

      {/* ── FIRE EFFECTS ── */}
      <FireEffect position={[-8, 0, -15]} />
      <FireEffect position={[-12, 0, -22]} />
      <FireEffect position={[10, 0, -40]} />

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
