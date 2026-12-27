"use client";

import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from "react";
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

function layerMarkup(layer: WipeLayer, option: OptionId, state: StudioState, shot: string | null) {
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
  const [vertical, setVertical] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [playing, setPlaying] = useState(false);
  const [shots, setShots] = useState<Record<string, string>>({});
  const stage = useRef<HTMLDivElement>(null);
  const dragging = useRef<"wipe" | "pan" | null>(null);
  const panStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const playFrame = useRef(0);

  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const width = Math.max(320, Math.round(node.clientWidth));
    const height = Math.max(240, Math.round(node.clientHeight));
    const next: Record<string, string> = {};
    const capture = (layer: WipeLayer, option: OptionId) => {
      if (layer !== "3d" && layer !== "render") return;
      next[`${layer}-${option}`] = captureTopView(state.opt[option], state.look, layer, width, height);
    };
    capture(leftLayer, left);
    capture(rightLayer, right);
    setShots(next);
  }, [left, leftLayer, right, rightLayer, state.look, state.opt]);

  useEffect(() => () => cancelAnimationFrame(playFrame.current), []);

  const stopPlay = () => {
    cancelAnimationFrame(playFrame.current);
    playFrame.current = 0;
    setPlaying(false);
  };

  const play = () => {
    if (playing) {
      stopPlay();
      return;
    }
    setPlaying(true);
    const started = performance.now();
    const tick = (now: number) => {
      const progress = clamp((now - started) / 4500, 0, 1);
      const eased = progress < 0.5 ? 2 * progress * progress : 1 - 2 * (1 - progress) * (1 - progress);
      setSplit(eased * 100);
      if (progress < 1) playFrame.current = requestAnimationFrame(tick);
      else {
        playFrame.current = 0;
        setPlaying(false);
      }
    };
    playFrame.current = requestAnimationFrame(tick);
  };

  const zoomBy = (factor: number, cx?: number, cy?: number) => {
    const node = stage.current;
    const next = clamp(zoom * factor, 1, 6);
    const scale = next / zoom;
    const originX = cx ?? (node ? node.clientWidth / 2 : 0);
    const originY = cy ?? (node ? node.clientHeight / 2 : 0);
    setPan({
      x: originX - (originX - pan.x) * scale,
      y: originY - (originY - pan.y) * scale,
    });
    setZoom(next);
  };

  const fit = () => {
    stopPlay();
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSplit(50);
  };

  const swap = () => {
    stopPlay();
    setLeft(right);
    setRight(left);
    setLeftLayer(rightLayer);
    setRightLayer(leftLayer);
  };

  const moveWipe = (clientX: number, clientY: number) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const value = vertical ? ((clientY - box.top) / Math.max(box.height, 1)) * 100 : ((clientX - box.left) / Math.max(box.width, 1)) * 100;
    setSplit(clamp(value, 0, 100));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    stopPlay();
    if (zoom > 1 && !(event.target as HTMLElement).closest(".studio-wipe-handle")) {
      dragging.current = "pan";
      panStart.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
      return;
    }
    dragging.current = "wipe";
    moveWipe(event.clientX, event.clientY);
  };

  const transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
  const layers = LAYERS.filter((item) => item.id !== "orig" || state.under);
  const clip = vertical ? `inset(0 0 ${100 - split}% 0)` : `inset(0 ${100 - split}% 0 0)`;

  return (
    <div className={`studio-wipe${vertical ? " vertical" : ""}`}>
      <div className="studio-wipe-picks">
        <label>
          Left view
          <select aria-label={vertical ? "Top side view" : "Left side view"} value={leftLayer} onChange={(event) => setLeftLayer(event.target.value as WipeLayer)}>
            {layers.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {vertical ? "Top" : "Left"}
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
          <select aria-label={vertical ? "Bottom side view" : "Right side view"} value={rightLayer} onChange={(event) => setRightLayer(event.target.value as WipeLayer)}>
            {layers.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {vertical ? "Bottom" : "Right"}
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
        <div className="studio-wipe-tools">
          <button type="button" onClick={play}>
            {playing ? "Stop" : vertical ? "Play top to bottom" : "Play left to right"}
          </button>
          <button type="button" onClick={swap}>
            Swap sides
          </button>
          <button type="button" aria-pressed={vertical} onClick={() => setVertical((current) => !current)}>
            {vertical ? "Slide left to right" : "Slide top to bottom"}
          </button>
          <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.35)}>
            +
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.35)}>
            −
          </button>
          <button type="button" onClick={fit}>
            Fit
          </button>
        </div>
      </div>
      <div
        ref={stage}
        className="studio-wipe-stage"
        onPointerDown={onPointerDown}
        onPointerMove={(event) => {
          if (dragging.current === "pan") {
            setPan({
              x: panStart.current.panX + event.clientX - panStart.current.x,
              y: panStart.current.panY + event.clientY - panStart.current.y,
            });
            return;
          }
          if (dragging.current === "wipe") moveWipe(event.clientX, event.clientY);
        }}
        onPointerUp={() => {
          dragging.current = null;
        }}
        onPointerCancel={() => {
          dragging.current = null;
        }}
        onWheel={(event: WheelEvent<HTMLDivElement>) => {
          event.preventDefault();
          const box = stage.current?.getBoundingClientRect();
          zoomBy(Math.exp(-event.deltaY * 0.0015), box ? event.clientX - box.left : undefined, box ? event.clientY - box.top : undefined);
        }}
      >
        <div className="studio-wipe-layer">
          <div className="studio-wipe-inner" style={{ transform }} dangerouslySetInnerHTML={{ __html: layerMarkup(rightLayer, right, state, shots[`${rightLayer}-${right}`] ?? null) }} />
        </div>
        <div className="studio-wipe-layer" style={{ clipPath: clip }}>
          <div className="studio-wipe-inner" style={{ transform }} dangerouslySetInnerHTML={{ __html: layerMarkup(leftLayer, left, state, shots[`${leftLayer}-${left}`] ?? null) }} />
        </div>
        <div
          className="studio-wipe-handle"
          style={vertical ? { top: `${split}%` } : { left: `${split}%` }}
          role="slider"
          tabIndex={0}
          aria-label="Comparison slider"
          aria-orientation={vertical ? "vertical" : "horizontal"}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(split)}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 10 : 2;
            if (!vertical && event.key === "ArrowLeft") setSplit((value) => clamp(value - step, 0, 100));
            if (!vertical && event.key === "ArrowRight") setSplit((value) => clamp(value + step, 0, 100));
            if (vertical && event.key === "ArrowUp") setSplit((value) => clamp(value - step, 0, 100));
            if (vertical && event.key === "ArrowDown") setSplit((value) => clamp(value + step, 0, 100));
          }}
        />
      </div>
    </div>
  );
}
