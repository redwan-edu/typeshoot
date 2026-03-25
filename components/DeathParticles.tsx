"use client";

import { useRef, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

const FALL_DURATION = 1.5; // seconds for the body to fall and fade

interface DeathParticlesProps {
  position: [number, number, number];
  color?: string;
  onComplete: () => void;
}

export default function DeathParticles({
  position,
  color = "#88ff44",
  onComplete,
}: DeathParticlesProps) {
  const groupRef = useRef<THREE.Group>(null);
  const elapsed = useRef(0);
  const fallDirection = useMemo(() => (Math.random() > 0.5 ? 1 : -1), []);

  // Small blood splatter particles (subtle, not grenade-like)
  const splatterParts = useMemo(() => {
    return Array.from({ length: 6 }, () => ({
      offset: new THREE.Vector3(
        (Math.random() - 0.5) * 0.5,
        Math.random() * 1.5 + 0.5,
        (Math.random() - 0.5) * 0.5,
      ),
      scale: 0.05 + Math.random() * 0.08,
    }));
  }, []);

  useFrame((_, delta) => {
    if (!groupRef.current) return;

    elapsed.current += delta;

    if (elapsed.current >= FALL_DURATION) {
      onComplete();
      return;
    }

    const t = elapsed.current / FALL_DURATION; // 0→1 progress

    // Body tilts forward/sideways and drops to the ground
    const fallAngle = Math.min(t * 3, 1) * (Math.PI / 2); // tip over 90°
    groupRef.current.rotation.x = fallAngle * fallDirection;

    // Slight Y descent as body crumples
    groupRef.current.position.y = position[1] - t * 0.5;

    // Fade out all children
    groupRef.current.traverse((child) => {
      if (child instanceof THREE.Mesh && child.material) {
        const mat = child.material as THREE.MeshStandardMaterial;
        if (mat.opacity !== undefined) {
          mat.opacity = Math.max(0, 1 - t * 1.2);
        }
      }
    });
  });

  return (
    <group ref={groupRef} position={[position[0], position[1], position[2]]}>
      {/* Falling body silhouette */}
      <mesh position={[0, 1.5, 0]} castShadow>
        <capsuleGeometry args={[0.3, 1.5, 4, 8]} />
        <meshStandardMaterial
          color={color}
          transparent
          opacity={1}
          roughness={0.8}
        />
      </mesh>

      {/* Small blood splatter dots */}
      {splatterParts.map((sp, i) => (
        <mesh key={i} position={sp.offset.toArray()}>
          <sphereGeometry args={[sp.scale, 6, 6]} />
          <meshStandardMaterial
            color="#880000"
            emissive="#440000"
            emissiveIntensity={0.3}
            transparent
            opacity={1}
          />
        </mesh>
      ))}
    </group>
  );
}
