"use client";

import { useEffect } from "react";

export function useStudioKeys({
  enabled,
  onUndo,
  onRedo,
  onSave,
  onDuplicate,
  onRotate,
  onDelete,
  onDeselect,
  onNudge,
}: {
  enabled: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onDuplicate: () => void;
  /** `fine` turns by 15 degrees instead of a quarter turn. */
  onRotate: (fine: boolean) => void;
  onDelete: () => void;
  onDeselect: () => void;
  onNudge: (dx: number, dy: number) => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /INPUT|SELECT|TEXTAREA/.test(target.tagName)) return;
      const command = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (command && key === "z") {
        event.preventDefault();
        if (event.shiftKey) onRedo();
        else onUndo();
        return;
      }
      if (command && key === "y") {
        event.preventDefault();
        onRedo();
        return;
      }
      if (command && key === "s") {
        event.preventDefault();
        onSave();
        return;
      }
      if (!enabled) return;
      if (command && key === "d") {
        event.preventDefault();
        onDuplicate();
        return;
      }
      if (command) return;
      if (key === "r") onRotate(event.shiftKey);
      if (key === "delete" || key === "backspace") {
        event.preventDefault();
        onDelete();
      }
      if (key === "escape") onDeselect();
      const step = event.shiftKey ? 1 : 0.1;
      const nudge: Record<string, [number, number]> = {
        arrowleft: [-step, 0],
        arrowright: [step, 0],
        arrowup: [0, -step],
        arrowdown: [0, step],
      };
      const move = nudge[key];
      if (move && target?.closest("[aria-label='Floor plan']")) {
        event.preventDefault();
        onNudge(move[0], move[1]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, onDelete, onDeselect, onDuplicate, onNudge, onRedo, onRotate, onSave, onUndo]);
}
