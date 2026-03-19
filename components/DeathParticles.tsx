"use client";

import { useRef, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

const PARTICLE_COUNT = 30;
const PARTICLE_LIFETIME = 1.2; // seconds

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
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const elapsed = useRef(0);
  const dummy = useMemo(() => new THREE.Object3D(), []);

  // Generate random velocities and properties for each particle
  const particles = useMemo(() => {
    return Array.from({ length: PARTICLE_COUNT }, () => ({
      velocity: new THREE.Vector3(
        (Math.random() - 0.5) * 8,
        Math.random() * 6 + 2,
        (Math.random() - 0.5) * 8,
      ),
      rotationSpeed: new THREE.Vector3(
        Math.random() * 10,
        Math.random() * 10,
        Math.random() * 10,
      ),
      scale: 0.08 + Math.random() * 0.15,
    }));
  }, []);

  useFrame((_, delta) => {
    if (!meshRef.current) return;

    elapsed.current += delta;

    if (elapsed.current >= PARTICLE_LIFETIME) {
      onComplete();
      return;
    }

    const t = elapsed.current / PARTICLE_LIFETIME; // 0→1 progress

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = particles[i];

      // Position: initial + velocity * time + gravity
      const x = position[0] + p.velocity.x * elapsed.current;
      const y =
        position[1] +
        1.0 + // start at zombie center height
        p.velocity.y * elapsed.current -
        9.8 * elapsed.current * elapsed.current * 0.5;
      const z = position[2] + p.velocity.z * elapsed.current;

      dummy.position.set(x, Math.max(y, 0.05), z);

      // Rotation
      dummy.rotation.set(
        p.rotationSpeed.x * elapsed.current,
        p.rotationSpeed.y * elapsed.current,
        p.rotationSpeed.z * elapsed.current,
      );

      // Scale: shrink over time
      const s = p.scale * (1 - t * 0.8);
      dummy.scale.set(s, s, s);

      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    }

    meshRef.current.instanceMatrix.needsUpdate = true;

    // Fade out the material
    const mat = meshRef.current.material as THREE.MeshStandardMaterial;
    mat.opacity = 1 - t;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, PARTICLE_COUNT]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.5}
        transparent
        opacity={1}
        roughness={0.5}
      />
    </instancedMesh>
  );
}
