"use client";

import { useEffect } from "react";
import { useGameStore } from "../store/gameStore";

// Keys that should NOT trigger typing (movement & system keys)
const IGNORED_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ShiftLeft",
  "ShiftRight",
  "ControlLeft",
  "ControlRight",
  "AltLeft",
  "AltRight",
  "MetaLeft",
  "MetaRight",
  "Tab",
  "CapsLock",
  "Escape",
  "Enter",
  "Backspace",
  "Delete",
  "Space",
  "F1",
  "F2",
  "F3",
  "F4",
  "F5",
  "F6",
  "F7",
  "F8",
  "F9",
  "F10",
  "F11",
  "F12",
]);

export default function TypingHandler() {
  const typeLetter = useGameStore((s) => s.typeLetter);
  const gameOver = useGameStore((s) => s.gameOver);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (gameOver) return;
      if (IGNORED_KEYS.has(e.code)) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      // Only handle single printable characters
      if (e.key.length === 1 && /^[a-zA-Z]$/.test(e.key)) {
        e.preventDefault();
        typeLetter(e.key);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [typeLetter, gameOver]);

  return null;
}
