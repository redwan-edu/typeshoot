"use client";

import { useRef, useEffect } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useGameStore } from "../store/gameStore";

/* ─── Bullet tracer lines: fires from weapon toward targeted zombie ─── */

interface Tracer {
  active: boolean;
  start: THREE.Vector3;
  end: THREE.Vector3;
  life: number;
}

const MAX_TRACERS = 10;

export default function BulletTracer() {
  const { camera, scene } = useThree();
  const linesRef = useRef<THREE.Line[]>([]);
  const tracers = useRef<Tracer[]>(
    Array.from({ length: MAX_TRACERS }, () => ({
      active: false,
      start: new THREE.Vector3(),
      end: new THREE.Vector3(),
      life: 0,
    })),
  );
  const prevTypedLen = useRef(0);
  const groupRef = useRef<THREE.Group>(null);

  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const lines: THREE.Line[] = [];
    for (let i = 0; i < MAX_TRACERS; i++) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute(
        "position",
        new THREE.BufferAttribute(new Float32Array(6), 3),
      );
      const mat = new THREE.LineBasicMaterial({
        color: 0xffcc44,
        transparent: true,
        opacity: 1,
        linewidth: 2,
      });
      const line = new THREE.Line(geom, mat);
      line.visible = false;
      line.frustumCulled = false;
      group.add(line);
      lines.push(line);
    }
    linesRef.current = lines;
    return () => {
      lines.forEach((l) => {
        l.geometry.dispose();
        (l.material as THREE.LineBasicMaterial).dispose();
        group.remove(l);
      });
    };
  }, []);

  useFrame((_, delta) => {
    const store = useGameStore.getState();
    const typed = store.typedLetters;

    // Check for new correct hit → spawn tracer
    if (typed.length > prevTypedLen.current) {
      const latest = typed[typed.length - 1];
      if (latest.correct && store.activeZombieId) {
        const zombie = store.zombies.find(
          (z) => z.id === store.activeZombieId && z.active,
        );
        if (zombie) {
          const free = tracers.current.find((t) => !t.active);
          if (free) {
            const muzzle = new THREE.Vector3(0.35, -0.2, -1.0);
            muzzle.applyQuaternion(camera.quaternion);
            muzzle.add(camera.position);

            free.start.copy(muzzle);
            free.end.set(
              zombie.position[0],
              zombie.position[1] + 1.2,
              zombie.position[2],
            );
            free.active = true;
            free.life = 0;
          }
        }
      }
      prevTypedLen.current = typed.length;
    }

    // Update tracers
    tracers.current.forEach((t, i) => {
      const line = linesRef.current[i];
      if (!line) return;

      if (!t.active) {
        line.visible = false;
        return;
      }

      t.life += delta;
      if (t.life > 0.12) {
        t.active = false;
        line.visible = false;
        return;
      }

      line.visible = true;
      const positions = line.geometry.getAttribute("position");
      (positions as THREE.BufferAttribute).setXYZ(
        0,
        t.start.x,
        t.start.y,
        t.start.z,
      );
      (positions as THREE.BufferAttribute).setXYZ(1, t.end.x, t.end.y, t.end.z);
      positions.needsUpdate = true;

      const mat = line.material as THREE.LineBasicMaterial;
      mat.opacity = 1 - t.life / 0.12;
    });
  });

  return <group ref={groupRef} />;
}
