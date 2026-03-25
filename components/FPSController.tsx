"use client";

import { useRef, useEffect, useCallback } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

const LOOK_SPEED = 0.002;
const PLAYER_HEIGHT = 16;

export default function FPSController() {
  const { camera, gl } = useThree();
  const euler = useRef(new THREE.Euler(0, 0, 0, "YXZ"));
  const isLocked = useRef(false);

  // Initialize camera position — player stands still in the street
  useEffect(() => {
    camera.position.set(0, PLAYER_HEIGHT, 5);
    euler.current.setFromQuaternion(camera.quaternion);
  }, [camera]);

  // Pointer lock
  const requestLock = useCallback(() => {
    gl.domElement.requestPointerLock();
  }, [gl]);

  useEffect(() => {
    const canvas = gl.domElement;
    canvas.addEventListener("click", requestLock);

    const onLockChange = () => {
      isLocked.current = document.pointerLockElement === canvas;
    };

    document.addEventListener("pointerlockchange", onLockChange);

    return () => {
      canvas.removeEventListener("click", requestLock);
      document.removeEventListener("pointerlockchange", onLockChange);
    };
  }, [gl, requestLock]);

  // Mouse look
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!isLocked.current) return;

      euler.current.y -= e.movementX * LOOK_SPEED;
      euler.current.x -= e.movementY * LOOK_SPEED;
      // Clamp vertical look to ±45°
      euler.current.x = Math.max(
        -Math.PI / 4,
        Math.min(Math.PI / 4, euler.current.x),
      );
      // Clamp horizontal look to ±90° so player can't see behind
      euler.current.y = Math.max(
        -Math.PI / 2,
        Math.min(Math.PI / 2, euler.current.y),
      );
    };

    document.addEventListener("mousemove", onMouseMove);
    return () => document.removeEventListener("mousemove", onMouseMove);
  }, []);

  // Apply rotation each frame
  useFrame(() => {
    camera.quaternion.setFromEuler(euler.current);
    camera.position.y = PLAYER_HEIGHT;
  });

  return null;
}
