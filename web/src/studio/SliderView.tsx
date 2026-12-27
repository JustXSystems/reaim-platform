"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { clamp, OPTIONS } from "./catalog";
import { drawPlan } from "./draw";
import { captureTopView } from "./sceneGraph";
import { sheetSvg } from "./sheet";
import type { OptionId, StudioState } from "./types";

export type WipeLayer = "sheet" | "plan" | "3d" | "render" | "orig";

const LAYERS: Array<{ id: WipeLayer; name: string }> = [
  { id: "sheet", name: "Blueprint" },
  { id: "plan", name: "2D" },
  { id: "3d", name: "3D" },
  { id: "render", name: "Render" },
  { id: "orig", name: "Imported drawing" },
];

function layerMarkup(
  layer: WipeLayer,
  option: OptionId,
  state: StudioState,
  shot: string | null,
) {
  const doc = state.opt[option];
  if (layer === "orig" && state.under) {
    const under = state.under;
    return `<svg viewBox="-${2.4} -${2.4} ${doc.W + 4.8} ${doc.D + 6.2}" aria-label="Imported drawing"><rect x="-300" y="-300" width="900" height="900" fill="#fff"/><image href="${under.src}" x="${under.x}" y="${under.y}" width="${under.w}" height="${under.h}" preserveAspectRatio="none"/></svg>`;
  }
  if (layer === "sheet") {
    return sheetSvg(doc, state.look, state.meta, option).replace("<svg ", `<svg aria-label="Blueprint option ${option}" `);
  }
  if ((layer === "3d" || layer === "render") && shot) {
    return `<img src="${shot}" alt="${layer === "render" ? "Render" : "3D"} option ${option}" />`;
  }
  return `<svg viewBox="-${2.4} -${2.4} ${doc.W + 4.8} ${doc.D + 6.2}" aria-label="Option ${option}">${drawPlan(doc, state.look, { dimensions: true })}</svg>`;
}

export function SliderView({ state }: { state: StudioState }) {
  const [left, setLeft] = useState<OptionId>("A");
  const [right, setRight] = useState<OptionId>("B");
  const [leftLayer, setLeftLayer] = useState<WipeLayer>("plan");
  const [rightLayer, setRightLayer] = useState<WipeLayer>("plan");
  const [split, setSplit] = useState(50);
  const [shots, setShots] = useState<Record<string, string>>({});
  const stage = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const width = Math.max(320, Math.round(node.clientWidth));
    const height = Math.max(240, Math.round(node.clientHeight));
    const next: Record<string, string> = {};
    const capture = (layer: WipeLayer, option: OptionId) => {
      if (layer !== "3d" && layer !== "render") return;
      const key = `${layer}-${option}`;
      next[key] = captureTopView(state.opt[option], state.look, layer, width, height);
    };
    capture(leftLayer, left);
    capture(rightLayer, right);
    setShots(next);
  }, [left, leftLayer, right, rightLayer, state.look, state.opt]);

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

  const layers = LAYERS.filter((item) => item.id !== "orig" || state.under);

  return (
    <div className="studio-wipe">
      <div className="studio-wipe-picks">
        <label>
          Left view
          <select aria-label="Left side view" value={leftLayer} onChange={(event) => setLeftLayer(event.target.value as WipeLayer)}>
            {layers.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Left
          <select value={left} onChange={(event) => setLeft(event.target.value as OptionId)} disabled={leftLayer === "orig"}>
            {(["A", "B", "C"] as OptionId[]).map((option) => (
              <option key={option} value={option}>
                {option} · {OPTIONS[option]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Right view
          <select aria-label="Right side view" value={rightLayer} onChange={(event) => setRightLayer(event.target.value as WipeLayer)}>
            {layers.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Right
          <select value={right} onChange={(event) => setRight(event.target.value as OptionId)} disabled={rightLayer === "orig"}>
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
        <div
          className="studio-wipe-layer"
          dangerouslySetInnerHTML={{ __html: layerMarkup(rightLayer, right, state, shots[`${rightLayer}-${right}`] ?? null) }}
        />
        <div
          className="studio-wipe-layer"
          style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
          dangerouslySetInnerHTML={{ __html: layerMarkup(leftLayer, left, state, shots[`${leftLayer}-${left}`] ?? null) }}
        />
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
