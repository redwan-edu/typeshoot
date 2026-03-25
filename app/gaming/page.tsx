"use client";

import { Canvas } from "@react-three/fiber";
import GameScene from "../../components/GameScene";
import FPSController from "../../components/FPSController";
import ZombieSpawner from "../../components/ZombieSpawner";
import WeaponView from "../../components/WeaponView";
import BulletTracer from "../../components/BulletTracer";
import Crosshair, { HUD } from "../../components/HUD";
import TypingHandler from "../../components/TypingHandler";

export default function Home() {
  return (
    <div className="w-screen h-screen overflow-hidden bg-black cursor-crosshair">
      <Canvas
        shadows
        gl={{ antialias: true, alpha: false }}
        camera={{ fov: 120, near: 0.1, far: 1000 }}
      >
        <GameScene />
        <FPSController />
        <ZombieSpawner />

        <WeaponView />
        <BulletTracer />
      </Canvas>
      <Crosshair />
      <HUD />
      <TypingHandler />
    </div>
  );
}
