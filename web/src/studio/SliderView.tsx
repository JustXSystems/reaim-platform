"use client";

import { useRef, useState, type PointerEvent } from "react";
import { clamp, OPTIONS } from "./catalog";
import { drawPlan } from "./draw";
import type { LayoutDoc, Look, OptionId, StudioState } from "./types";

export function SliderView({ state }: { state: StudioState }) {
  const [left, setLeft] = useState<OptionId>("A");
  const [right, setRight] = useState<OptionId>("B");
  const [split, setSplit] = useState(50);
  const stage = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const plan = (option: OptionId, doc: LayoutDoc, look: Look) =>
    `<svg viewBox="-${2.4} -${2.4} ${doc.W + 4.8} ${doc.D + 6.2}" aria-label="Option ${option}">${drawPlan(doc, look, { dimensions: true })}</svg>`;

  const moveTo = (clientX: number) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    setSplit(clamp(((clientX - box.left) / Math.max(box.width, 1)) * 100, 0, 100));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = true;
    moveTo(event.clientX);
  };

  return (
    <div className="studio-wipe">
      <div className="studio-wipe-picks">
        <label>
          Left
          <select value={left} onChange={(event) => setLeft(event.target.value as OptionId)}>
            {(["A", "B", "C"] as OptionId[]).map((option) => (
              <option key={option} value={option}>
                {option} · {OPTIONS[option]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Right
          <select value={right} onChange={(event) => setRight(event.target.value as OptionId)}>
            {(["A", "B", "C"] as OptionId[]).map((option) => (
              <option key={option} value={option}>
                {option} · {OPTIONS[option]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Slider
          <input type="range" min={0} max={100} value={split} onChange={(event) => setSplit(Number(event.target.value))} />
        </label>
      </div>
      <div
        ref={stage}
        className="studio-wipe-stage"
        onPointerDown={onPointerDown}
        onPointerMove={(event) => {
          if (dragging.current) moveTo(event.clientX);
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      >
        <div className="studio-wipe-layer" dangerouslySetInnerHTML={{ __html: plan(right, state.opt[right], state.look) }} />
        <div className="studio-wipe-layer" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} dangerouslySetInnerHTML={{ __html: plan(left, state.opt[left], state.look) }} />
        <div
          className="studio-wipe-handle"
          style={{ left: `${split}%` }}
          role="slider"
          tabIndex={0}
          aria-label="Comparison slider"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(split)}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") setSplit((value) => clamp(value - (event.shiftKey ? 10 : 2), 0, 100));
            if (event.key === "ArrowRight") setSplit((value) => clamp(value + (event.shiftKey ? 10 : 2), 0, 100));
          }}
        />
      </div>
    </div>
  );
}
