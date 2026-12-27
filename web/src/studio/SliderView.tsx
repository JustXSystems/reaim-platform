"use client";

import { useState } from "react";
import { OPTIONS } from "./catalog";
import { drawPlan } from "./draw";
import type { LayoutDoc, Look, OptionId, StudioState } from "./types";

export function SliderView({ state }: { state: StudioState }) {
  const [left, setLeft] = useState<OptionId>("A");
  const [right, setRight] = useState<OptionId>("B");
  const [split, setSplit] = useState(50);
  const plan = (option: OptionId, doc: LayoutDoc, look: Look) =>
    `<svg viewBox="-${2.4} -${2.4} ${doc.W + 4.8} ${doc.D + 6.2}" aria-label="Option ${option}">${drawPlan(doc, look, { dimensions: true })}</svg>`;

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
      <div className="studio-wipe-stage">
        <div className="studio-wipe-layer" dangerouslySetInnerHTML={{ __html: plan(right, state.opt[right], state.look) }} />
        <div className="studio-wipe-layer" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }} dangerouslySetInnerHTML={{ __html: plan(left, state.opt[left], state.look) }} />
        <div className="studio-wipe-handle" style={{ left: `${split}%` }} />
      </div>
    </div>
  );
}
