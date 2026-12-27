"use client";

import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { clamp, OPTIONS } from "./catalog";
import { drawPlan } from "./draw";
import { captureTopView } from "./sceneGraph";
import { floorViewBox, wipeSheetSvg } from "./sheet";
import { underlayVisible } from "./document";
import type { LayoutDoc, OptionId, StudioState } from "./types";

export type WipeLayer = "sheet" | "plan" | "3d" | "render" | "orig" | "before";

const LAYERS: Array<{ id: WipeLayer; name: string }> = [
  { id: "sheet", name: "Blueprint" },
  { id: "plan", name: "2D" },
  { id: "3d", name: "3D" },
  { id: "render", name: "Render" },
  { id: "orig", name: "Imported drawing" },
  { id: "before", name: "Before" },
];
const FOUR: WipeLayer[] = ["sheet", "plan", "3d", "render"];
const LAYER_NAMES = Object.fromEntries(LAYERS.map((item) => [item.id, item.name])) as Record<WipeLayer, string>;

function layerMarkup(layer: WipeLayer, option: OptionId, state: StudioState, shot: string | null, before: LayoutDoc | null) {
  const doc = layer === "before" && before ? before : state.opt[option];
  if (layer === "orig" && underlayVisible(state.under, option, doc) && state.under) {
    const under = state.under;
    return `<svg viewBox="${floorViewBox(doc)}" aria-label="Imported drawing"><rect x="-300" y="-300" width="900" height="900" fill="#fff"/><image href="${under.src}" x="${under.x}" y="${under.y}" width="${under.w}" height="${under.h}" preserveAspectRatio="none"/></svg>`;
  }
  if (layer === "sheet") {
    return wipeSheetSvg(doc, option);
  }
  if ((layer === "3d" || layer === "render") && shot) {
    return `<img src="${shot}" alt="${layer === "render" ? "Render" : "3D"} option ${option}" data-floor-view="${floorViewBox(doc)}" />`;
  }
  return `<svg viewBox="${floorViewBox(doc)}" aria-label="${layer === "before" ? "Before" : `Option ${option}`}">${drawPlan(doc, state.look, { dimensions: true })}</svg>`;
}

function bandClip(index: number, positions: number[], vertical: boolean) {
  const edges = [0, ...positions, 100];
  const start = edges[index];
  const end = edges[index + 1];
  return vertical ? `inset(${start}% 0 ${100 - end}% 0)` : `inset(0 ${100 - end}% 0 ${start}%)`;
}

function sameWipe(leftLayer: WipeLayer, left: OptionId, rightLayer: WipeLayer, right: OptionId) {
  if (leftLayer !== rightLayer) return false;
  return leftLayer === "orig" || left === right;
}

function clampPan(pan: { x: number; y: number }, zoom: number, node: HTMLDivElement | null) {
  if (!node || zoom <= 1) return { x: 0, y: 0 };
  return {
    x: clamp(pan.x, node.clientWidth * (1 - zoom), 0),
    y: clamp(pan.y, node.clientHeight * (1 - zoom), 0),
  };
}

export function SliderView({ state, before }: { state: StudioState; before: LayoutDoc | null }) {
  const [left, setLeft] = useState<OptionId>(state.cur);
  const [right, setRight] = useState<OptionId>(state.cur);
  const [leftLayer, setLeftLayer] = useState<WipeLayer>("plan");
  const [rightLayer, setRightLayer] = useState<WipeLayer>("3d");
  const [split, setSplit] = useState(50);
  const [four, setFour] = useState(false);
  const [fourSplits, setFourSplits] = useState([25, 50, 75]);
  const [vertical, setVertical] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [playing, setPlaying] = useState(false);
  const [shots, setShots] = useState<Record<string, string>>({});
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const dragging = useRef<"wipe" | "pan" | "pinch" | null>(null);
  const handle = useRef(0);
  const panStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const pointers = useRef(new Map<number, [number, number]>());
  const pinch = useRef(0);
  const playFrame = useRef(0);
  const followed = useRef(state.cur);

  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    let timer = 0;
    const measure = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setStageSize({ width: node.clientWidth, height: node.clientHeight });
      }, 120);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const width = Math.max(320, Math.round(stageSize.width || node.clientWidth));
    const height = Math.max(240, Math.round(stageSize.height || node.clientHeight));
    const next: Record<string, string> = {};
    const capture = (layer: WipeLayer, option: OptionId) => {
      if (layer !== "3d" && layer !== "render") return;
      next[`${layer}-${option}`] = captureTopView(state.opt[option], state.look, layer, width, height);
    };
    if (four) {
      capture("3d", state.cur);
      capture("render", state.cur);
    } else {
      capture(leftLayer, left);
      capture(rightLayer, right);
    }
    setShots(next);
  }, [four, left, leftLayer, right, rightLayer, stageSize.height, stageSize.width, state.cur, state.look, state.opt]);

  useEffect(() => () => cancelAnimationFrame(playFrame.current), []);

  useEffect(() => {
    const previous = followed.current;
    if (previous === state.cur) return;
    followed.current = state.cur;
    let nextLeft = left === previous ? state.cur : left;
    let nextRight = right === previous ? state.cur : right;
    if (sameWipe(leftLayer, nextLeft, rightLayer, nextRight)) {
      if (left === previous) nextLeft = previous;
      else if (right === previous) nextRight = previous;
    }
    setLeft(nextLeft);
    setRight(nextRight);
  }, [left, leftLayer, right, rightLayer, state.cur]);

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
    setPan(
      clampPan(
        {
          x: originX - (originX - pan.x) * scale,
          y: originY - (originY - pan.y) * scale,
        },
        next,
        node,
      ),
    );
    setZoom(next);
  };

  const fit = () => {
    stopPlay();
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSplit(50);
    setFourSplits([25, 50, 75]);
  };

  const swap = () => {
    stopPlay();
    setLeft(right);
    setRight(left);
    setLeftLayer(rightLayer);
    setRightLayer(leftLayer);
  };

  const positions = four ? fourSplits : [split];
  const bands = four
    ? FOUR.map((layer) => ({ layer, option: state.cur }))
    : [
        { layer: leftLayer, option: left },
        { layer: rightLayer, option: right },
      ];
  const bandName = (index: number) => {
    const name = LAYER_NAMES[bands[index].layer];
    if (four || left === right) return name;
    return `${name}, option ${bands[index].option}`;
  };

  const moveWipe = (clientX: number, clientY: number) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const value = vertical ? ((clientY - box.top) / Math.max(box.height, 1)) * 100 : ((clientX - box.left) / Math.max(box.width, 1)) * 100;
    if (!four) {
      setSplit(clamp(value, 0, 100));
      return;
    }
    setFourSplits((current) => {
      const next = [...current];
      const min = handle.current === 0 ? 0 : next[handle.current - 1];
      const max = handle.current === next.length - 1 ? 100 : next[handle.current + 1];
      next[handle.current] = clamp(value, min, max);
      return next;
    });
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest(".studio-wipe-sides")) return;
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
    stopPlay();
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      dragging.current = "pinch";
      pinch.current = Math.hypot(a[0] - b[0], a[1] - b[1]);
      return;
    }
    if (zoom > 1 && !(event.target as HTMLElement).closest(".studio-wipe-handle")) {
      dragging.current = "pan";
      panStart.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
      return;
    }
    const box = stage.current?.getBoundingClientRect();
    if (box && four) {
      const value = vertical ? ((event.clientY - box.top) / Math.max(box.height, 1)) * 100 : ((event.clientX - box.left) / Math.max(box.width, 1)) * 100;
      handle.current = fourSplits.reduce((best, item, index) => (Math.abs(item - value) < Math.abs(fourSplits[best] - value) ? index : best), 0);
    } else {
      handle.current = 0;
    }
    dragging.current = "wipe";
    moveWipe(event.clientX, event.clientY);
    stage.current?.querySelector<HTMLElement>(`.studio-wipe-handle[data-handle="${handle.current}"]`)?.focus({ preventScroll: true });
  };

  const pickSide = (side: 0 | 1, nextLayer: WipeLayer, nextOption: OptionId) => {
    const currentLayer = side === 0 ? leftLayer : rightLayer;
    const currentOption = side === 0 ? left : right;
    const otherLayer = side === 0 ? rightLayer : leftLayer;
    const otherOption = side === 0 ? right : left;
    if (side === 0) {
      setLeftLayer(nextLayer);
      setLeft(nextOption);
      if (sameWipe(nextLayer, nextOption, otherLayer, otherOption)) {
        setRightLayer(currentLayer);
        setRight(currentOption);
      }
      return;
    }
    setRightLayer(nextLayer);
    setRight(nextOption);
    if (sameWipe(otherLayer, otherOption, nextLayer, nextOption)) {
      setLeftLayer(currentLayer);
      setLeft(currentOption);
    }
  };

  const transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
  const layers = LAYERS.filter((item) => (item.id !== "orig" || state.under) && (item.id !== "before" || before));

  const showBeforeAfter = () => {
    if (!before) return;
    stopPlay();
    setFour(false);
    setLeftLayer("before");
    setRightLayer("plan");
    setLeft(state.cur);
    setRight(state.cur);
    setSplit(50);
  };

  const sides = [
    { id: 0 as const, title: vertical ? "Top" : "Left", layer: leftLayer, option: left },
    { id: 1 as const, title: vertical ? "Bottom" : "Right", layer: rightLayer, option: right },
  ];

  return (
    <div className={`studio-wipe${vertical ? " vertical" : ""}`}>
      <div className="studio-wipe-picks">
        <div className="studio-wipe-tools">
          {four ? null : (
            <>
              <button type="button" onClick={play}>
                {playing ? "Stop" : vertical ? "Play top to bottom" : "Play left to right"}
              </button>
              <button type="button" onClick={swap}>
                Swap sides
              </button>
            </>
          )}
          <button type="button" aria-pressed={four} onClick={() => setFour((current) => !current)}>
            All four
          </button>
          <button type="button" disabled={!before} onClick={showBeforeAfter}>
            Before and after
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
        className={`studio-wipe-stage${zoom > 1 ? " zoomed" : ""}`}
        onDragStart={(event) => event.preventDefault()}
        onPointerDown={onPointerDown}
        onPointerMove={(event) => {
          if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
          if (dragging.current === "pinch" && pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
            const box = stage.current?.getBoundingClientRect();
            if (pinch.current && box) zoomBy(length / pinch.current, (a[0] + b[0]) / 2 - box.left, (a[1] + b[1]) / 2 - box.top);
            pinch.current = length;
            return;
          }
          if (dragging.current === "pan") {
            setPan(
              clampPan(
                {
                  x: panStart.current.panX + event.clientX - panStart.current.x,
                  y: panStart.current.panY + event.clientY - panStart.current.y,
                },
                zoom,
                stage.current,
              ),
            );
            return;
          }
          if (dragging.current === "wipe") moveWipe(event.clientX, event.clientY);
        }}
        onPointerUp={(event) => {
          pointers.current.delete(event.pointerId);
          if (pointers.current.size < 2) pinch.current = 0;
          if (!pointers.current.size) dragging.current = null;
        }}
        onPointerCancel={(event) => {
          pointers.current.delete(event.pointerId);
          if (pointers.current.size < 2) pinch.current = 0;
          if (!pointers.current.size) dragging.current = null;
        }}
        onWheel={(event: WheelEvent<HTMLDivElement>) => {
          event.preventDefault();
          const box = stage.current?.getBoundingClientRect();
          zoomBy(Math.exp(-event.deltaY * 0.0015), box ? event.clientX - box.left : undefined, box ? event.clientY - box.top : undefined);
        }}
      >
        {[...bands].reverse().map((band, reverseIndex) => {
          const index = bands.length - 1 - reverseIndex;
          return (
            <div key={`${band.layer}-${band.option}-${index}`} className="studio-wipe-layer" style={{ clipPath: bandClip(index, positions, vertical) }}>
              <div
                className="studio-wipe-inner"
                style={{ transform }}
                dangerouslySetInnerHTML={{ __html: layerMarkup(band.layer, band.option, state, shots[`${band.layer}-${band.option}`] ?? null, before) }}
              />
            </div>
          );
        })}
        {positions.map((value, index) => (
          <div
            key={`handle-${index}`}
            className="studio-wipe-handle"
            data-handle={index}
            style={vertical ? { top: `${value}%` } : { left: `${value}%` }}
            role="slider"
            tabIndex={0}
            aria-label={`Slider between ${bandName(index)} and ${bandName(index + 1)}`}
            aria-orientation={vertical ? "vertical" : "horizontal"}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(value)}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 10 : 2;
              const jump = event.key === "Home" ? 0 : event.key === "End" ? 100 : null;
              const delta =
                (!vertical && event.key === "ArrowLeft") || (vertical && event.key === "ArrowUp")
                  ? -step
                  : (!vertical && event.key === "ArrowRight") || (vertical && event.key === "ArrowDown")
                    ? step
                    : 0;
              if (jump == null && !delta) return;
              event.preventDefault();
              if (!four) setSplit(jump ?? clamp(split + delta, 0, 100));
              else {
                setFourSplits((current) => {
                  const next = [...current];
                  const min = index === 0 ? 0 : next[index - 1];
                  const max = index === next.length - 1 ? 100 : next[index + 1];
                  next[index] = clamp(jump ?? next[index] + delta, min, max);
                  return next;
                });
              }
            }}
          />
        ))}
        {bands.map((_, index) => {
          const edges = [0, ...positions, 100];
          const mid = (edges[index] + edges[index + 1]) / 2;
          const span = ((edges[index + 1] - edges[index]) / 100) * (vertical ? stageSize.height : stageSize.width);
          const cramped = stageSize.width > 0 && span < (vertical ? 70 : 56);
          return (
            <div
              key={`label-${index}`}
              className="studio-wipe-label"
              style={{ ...(vertical ? { top: `${mid}%` } : { left: `${mid}%` }), visibility: cramped ? "hidden" : "visible" }}
            >
              {bandName(index)}
            </div>
          );
        })}
        {four ? null : (
          <div className="studio-wipe-sides">
            {sides.map((side) => (
              <fieldset key={side.id}>
                <legend>{side.title}</legend>
                <select
                  aria-label={`${side.title} side view`}
                  value={side.layer}
                  onChange={(event) => pickSide(side.id, event.target.value as WipeLayer, side.option)}
                >
                  {layers.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={`${side.title} side layout option`}
                  value={side.option}
                  disabled={side.layer === "orig" || side.layer === "before"}
                  onChange={(event) => pickSide(side.id, side.layer, event.target.value as OptionId)}
                >
                  {(["A", "B", "C"] as OptionId[]).map((option) => (
                    <option key={option} value={option}>
                      {option} · {OPTIONS[option]}
                    </option>
                  ))}
                </select>
              </fieldset>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
