"use client";

import { useRef, useMemo, Suspense } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "../store/gameStore";
import { Model as RifleModel } from "./AssaultRifle";

/* ─── First-Person Weapon (GLB assault rifle + muzzle flash + shell casings) ─── */

export default function WeaponView() {
  const { camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const flashRef = useRef<THREE.Group>(null);
  const flashTimer = useRef(0);
  const bobTimer = useRef(0);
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

    // ── Idle breathing sway (sine wave on Y-axis) ──
    bobTimer.current += delta;
    const swayX = Math.sin(bobTimer.current * 1.5) * 0.002;
    const swayY = Math.sin(bobTimer.current * 2.0) * 0.003;
    groupRef.current.position.add(
      new THREE.Vector3(swayX, swayY, 0).applyQuaternion(camera.quaternion),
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
      {/* ── GLB RIFLE MODEL ── positioned relative to camera */}
      {/* Offset: right (+X), down (-Y), forward (-Z) to look like held weapon */}
      <group position={[1, -1, -2]} rotation={[0, Math.PI, 0]}>
        <Suspense fallback={null}>
          <RifleModel scale={[0.1, 0.1, 0.1]} />
        </Suspense>

        {/* ── MUZZLE FLASH ── */}
        <group ref={flashRef} position={[0, 0.01, 0.45]} visible={false}>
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
            position={[0.04, 0.03, 0.2]}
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
