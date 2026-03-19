"use client";

import { useRef, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "../store/gameStore";

/* ─── First-Person Weapon (assault rifle + muzzle flash + shell casings) ─── */

export default function WeaponView() {
  const { camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const flashRef = useRef<THREE.Group>(null);
  const flashTimer = useRef(0);
  const bobTimer = useRef(0);
  const prevKills = useRef(0);
  const prevTypedLen = useRef(0);

  // Shell casings state
  const casings = useMemo(() => {
    return Array.from({ length: 8 }, () => ({
      mesh: null as THREE.Mesh | null,
      active: false,
      vel: new THREE.Vector3(),
      rotVel: new THREE.Vector3(),
      life: 0,
    }));
  }, []);

  const casingRefs = useRef<(THREE.Mesh | null)[]>([]);

  useFrame((state, delta) => {
    if (!groupRef.current) return;

    const store = useGameStore.getState();
    const time = state.clock.elapsedTime;

    // ── Attach weapon to camera ──
    groupRef.current.position.copy(camera.position);
    groupRef.current.quaternion.copy(camera.quaternion);

    // Idle weapon bob
    bobTimer.current += delta;
    const bobX = Math.sin(bobTimer.current * 1.5) * 0.003;
    const bobY = Math.sin(bobTimer.current * 2) * 0.002;
    groupRef.current.position.add(
      new THREE.Vector3(bobX, bobY, 0).applyQuaternion(camera.quaternion),
    );

    // ── Check for new hit → trigger muzzle flash ──
    const typed = store.typedLetters;
    if (typed.length > prevTypedLen.current) {
      const latest = typed[typed.length - 1];
      if (latest.correct) {
        flashTimer.current = 0.08; // flash duration

        // Spawn a shell casing
        const inactive = casings.find((c) => !c.active);
        if (inactive) {
          inactive.active = true;
          inactive.life = 0;
          inactive.vel.set(
            0.8 + Math.random() * 0.5,
            1.5 + Math.random() * 1,
            -0.2 + Math.random() * 0.4,
          );
          inactive.rotVel.set(
            (Math.random() - 0.5) * 15,
            (Math.random() - 0.5) * 15,
            (Math.random() - 0.5) * 15,
          );
        }
      }
      prevTypedLen.current = typed.length;
    }

    // ── Muzzle flash decay ──
    if (flashRef.current) {
      if (flashTimer.current > 0) {
        flashTimer.current -= delta;
        flashRef.current.visible = true;
        const intensity = flashTimer.current / 0.08;
        flashRef.current.scale.setScalar(0.6 + Math.random() * 0.4);
        flashRef.current.rotation.z = Math.random() * Math.PI * 2;
      } else {
        flashRef.current.visible = false;
      }
    }

    // ── Update shell casings ──
    casings.forEach((c, i) => {
      const mesh = casingRefs.current[i];
      if (!mesh || !c.active) {
        if (mesh) mesh.visible = false;
        return;
      }

      c.life += delta;
      if (c.life > 1.2) {
        c.active = false;
        mesh.visible = false;
        return;
      }

      mesh.visible = true;
      // Physics
      c.vel.y -= 9.8 * delta;
      mesh.position.x = c.vel.x * c.life;
      mesh.position.y =
        c.vel.y * c.life * 0.3 + 1.5 * c.life - 4.9 * c.life * c.life;
      mesh.position.z = c.vel.z * c.life;
      mesh.rotation.x += c.rotVel.x * delta;
      mesh.rotation.y += c.rotVel.y * delta;
      mesh.rotation.z += c.rotVel.z * delta;

      // Fade out
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = Math.max(0, 1 - c.life / 1.2);
    });
  });

  return (
    <group ref={groupRef}>
      {/* ── RIFLE ── positioned relative to camera */}
      <group position={[0.35, -0.25, -0.6]} rotation={[0, Math.PI, 0]}>
        {/* Barrel */}
        <mesh position={[0, 0.01, 0.55]} castShadow>
          <boxGeometry args={[0.025, 0.025, 0.5]} />
          <meshStandardMaterial
            color="#2a2a2a"
            metalness={0.7}
            roughness={0.3}
          />
        </mesh>

        {/* Barrel tip / flash hider */}
        <mesh position={[0, 0.01, 0.82]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.02, 0.015, 0.06, 8]} />
          <meshStandardMaterial
            color="#1a1a1a"
            metalness={0.8}
            roughness={0.2}
          />
        </mesh>

        {/* Handguard */}
        <mesh position={[0, 0.01, 0.35]} castShadow>
          <boxGeometry args={[0.042, 0.042, 0.28]} />
          <meshStandardMaterial color="#222222" roughness={0.8} />
        </mesh>

        {/* Handguard rails */}
        {[-0.024, 0.024].map((x, i) => (
          <mesh key={`rail-${i}`} position={[x, 0.01, 0.35]}>
            <boxGeometry args={[0.004, 0.048, 0.28]} />
            <meshStandardMaterial
              color="#333333"
              roughness={0.6}
              metalness={0.4}
            />
          </mesh>
        ))}

        {/* Upper receiver */}
        <mesh position={[0, 0.02, 0.12]} castShadow>
          <boxGeometry args={[0.038, 0.04, 0.22]} />
          <meshStandardMaterial
            color="#2a2a2a"
            metalness={0.5}
            roughness={0.4}
          />
        </mesh>

        {/* Carry handle / optic */}
        <mesh position={[0, 0.05, 0.1]} castShadow>
          <boxGeometry args={[0.03, 0.025, 0.1]} />
          <meshStandardMaterial color="#1a1a1a" roughness={0.7} />
        </mesh>
        {/* Optic lens */}
        <mesh position={[0, 0.05, 0.06]}>
          <boxGeometry args={[0.012, 0.012, 0.004]} />
          <meshStandardMaterial
            color="#113322"
            emissive="#113322"
            emissiveIntensity={0.3}
            transparent
            opacity={0.6}
          />
        </mesh>

        {/* Lower receiver */}
        <mesh position={[0, -0.005, 0.05]} castShadow>
          <boxGeometry args={[0.036, 0.03, 0.16]} />
          <meshStandardMaterial
            color="#252525"
            metalness={0.4}
            roughness={0.5}
          />
        </mesh>

        {/* Magazine */}
        <mesh position={[0, -0.05, 0.06]} rotation={[0.1, 0, 0]} castShadow>
          <boxGeometry args={[0.028, 0.07, 0.035]} />
          <meshStandardMaterial
            color="#1a1a1a"
            metalness={0.3}
            roughness={0.6}
          />
        </mesh>

        {/* Pistol grip */}
        <mesh position={[0, -0.04, -0.01]} rotation={[0.35, 0, 0]} castShadow>
          <boxGeometry args={[0.03, 0.06, 0.028]} />
          <meshStandardMaterial color="#1a1a1a" roughness={0.9} />
        </mesh>

        {/* Trigger guard */}
        <mesh position={[0, -0.025, 0.02]}>
          <boxGeometry args={[0.024, 0.003, 0.04]} />
          <meshStandardMaterial color="#222222" />
        </mesh>

        {/* Stock */}
        <mesh position={[0, 0.005, -0.1]} castShadow>
          <boxGeometry args={[0.032, 0.045, 0.14]} />
          <meshStandardMaterial color="#222218" roughness={0.85} />
        </mesh>
        {/* Stock butt */}
        <mesh position={[0, 0, -0.18]}>
          <boxGeometry args={[0.036, 0.055, 0.03]} />
          <meshStandardMaterial color="#1c1c14" roughness={0.9} />
        </mesh>

        {/* ── HANDS ── */}
        {/* Right hand (grip) */}
        <mesh position={[0.01, -0.06, -0.01]} rotation={[0.3, 0, 0]}>
          <boxGeometry args={[0.04, 0.05, 0.04]} />
          <meshStandardMaterial color="#8b7355" roughness={0.9} />
        </mesh>
        {/* Right wrist / sleeve */}
        <mesh position={[0.02, -0.09, -0.04]} rotation={[0.2, 0, 0]}>
          <boxGeometry args={[0.06, 0.04, 0.08]} />
          <meshStandardMaterial color="#2a2a22" roughness={0.9} />
        </mesh>

        {/* Left hand (handguard) */}
        <mesh position={[0, -0.01, 0.35]}>
          <boxGeometry args={[0.055, 0.035, 0.05]} />
          <meshStandardMaterial color="#8b7355" roughness={0.9} />
        </mesh>
        {/* Left fingers */}
        <mesh position={[0, -0.025, 0.34]}>
          <boxGeometry args={[0.05, 0.015, 0.04]} />
          <meshStandardMaterial color="#8b7355" roughness={0.9} />
        </mesh>

        {/* ── MUZZLE FLASH ── */}
        <group ref={flashRef} position={[0, 0.01, 0.86]} visible={false}>
          {/* Core bright flash */}
          <mesh>
            <sphereGeometry args={[0.04, 8, 8]} />
            <meshBasicMaterial color="#ffffcc" transparent opacity={0.9} />
          </mesh>
          {/* Outer glow */}
          <mesh>
            <sphereGeometry args={[0.1, 8, 8]} />
            <meshBasicMaterial color="#ff8800" transparent opacity={0.4} />
          </mesh>
          {/* Star spikes */}
          <mesh rotation={[0, 0, 0]}>
            <planeGeometry args={[0.25, 0.02]} />
            <meshBasicMaterial
              color="#ffffaa"
              transparent
              opacity={0.7}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]}>
            <planeGeometry args={[0.2, 0.015]} />
            <meshBasicMaterial
              color="#ffffaa"
              transparent
              opacity={0.5}
              side={THREE.DoubleSide}
            />
          </mesh>
          {/* Flash light source */}
          <pointLight color="#ff8800" intensity={8} distance={6} decay={2} />
        </group>

        {/* ── SHELL CASINGS ── */}
        {Array.from({ length: 8 }, (_, i) => (
          <mesh
            key={`casing-${i}`}
            ref={(el) => {
              casingRefs.current[i] = el;
            }}
            visible={false}
            position={[0.04, 0.03, 0.12]}
          >
            <cylinderGeometry args={[0.003, 0.003, 0.015, 6]} />
            <meshStandardMaterial
              color="#cc9933"
              emissive="#886622"
              emissiveIntensity={0.2}
              metalness={0.8}
              roughness={0.3}
              transparent
              opacity={1}
            />
          </mesh>
        ))}
      </group>
    </group>
  );
}
