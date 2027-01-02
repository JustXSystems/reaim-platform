"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { clamp } from "./catalog";
import { captureTopView } from "./sceneGraph";
import type { PlanUnits } from "./planUnits";
import type { LayoutDoc, OptionId, StudioState } from "./types";
import { VIDIT_OPTIONS } from "./viditEngine";
import { featureOn, featureShown, type ViditFeatureMap } from "./viditFeatures";
import {
  availableSliderLayers,
  bandClip,
  clampSliderPan,
  defaultSliderPair,
  followSliderOption,
  fourSliderLayers,
  moveSliderSplit,
  nearestSliderHandle,
  pickSliderSide,
  sliderBandName,
  sliderKeyMove,
  sliderLayerMarkup,
  type SliderLayer,
} from "./viditSlider";

export type ViditSliderHandle = {
  zoomBy: (factor: number, origin?: { x: number; y: number }) => void;
  fit: () => void;
  nudge: (key: string, shift: boolean) => void;
};

export const ViditSlider = forwardRef<
  ViditSliderHandle,
  {
    state: StudioState;
    before: LayoutDoc | null;
    units: PlanUnits;
    labels: boolean;
    dimensions: boolean;
    features: ViditFeatureMap;
  }
>(function ViditSlider({ state, before, units, labels, dimensions, features }, ref) {
  const layers = useMemo(() => availableSliderLayers(state, before, features), [before, features, state]);
  const [pair] = useState(() => defaultSliderPair(layers));
  const [left, setLeft] = useState<OptionId>(state.cur);
  const [right, setRight] = useState<OptionId>(state.cur);
  const [leftLayer, setLeftLayer] = useState<SliderLayer>(pair[0]);
  const [rightLayer, setRightLayer] = useState<SliderLayer>(pair[1]);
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
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  zoomRef.current = zoom;
  panRef.current = pan;

  const fourBands = useMemo(() => fourSliderLayers(features), [features]);
  const tools = featureShown(features, "slider.tools");
  const showPlay = tools && featureShown(features, "slider.play");
  const showSwap = tools && featureShown(features, "slider.swap");
  const showFour = tools && featureShown(features, "slider.four") && fourBands.length > 1;
  const showBefore = tools && featureShown(features, "slider.before");
  const showAxis = tools && featureShown(features, "slider.axis");
  const showSides = featureShown(features, "slider.sides");
  const showOptions = featureShown(features, "slider.options");
  const showLabels = featureShown(features, "studio.sliderLabels");
  const keysOn = featureOn(features, "slider.keys");
  const canFour = four && fourBands.length > 1;

  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    let timer = 0;
    const measure = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setStageSize({ width: node.clientWidth, height: node.clientHeight });
      }, 80);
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
    const capture = (layer: SliderLayer, option: OptionId) => {
      if (layer !== "3d" && layer !== "render") return;
      try {
        next[`${layer}-${option}`] = captureTopView(state.opt[option], state.look, layer, width, height);
      } catch {
        next[`${layer}-${option}`] = "";
      }
    };
    if (canFour) {
      if (fourBands.includes("3d")) capture("3d", state.cur);
      if (fourBands.includes("render")) capture("render", state.cur);
    } else {
      capture(leftLayer, left);
      capture(rightLayer, right);
    }
    setShots(next);
  }, [canFour, fourBands, left, leftLayer, right, rightLayer, stageSize.height, stageSize.width, state.cur, state.look, state.opt]);

  useEffect(() => () => cancelAnimationFrame(playFrame.current), []);

  useEffect(() => {
    const previous = followed.current;
    if (previous === state.cur) return;
    followed.current = state.cur;
    const next = followSliderOption(previous, state.cur, left, right, leftLayer, rightLayer);
    setLeft(next.left);
    setRight(next.right);
  }, [left, leftLayer, right, rightLayer, state.cur]);

  useEffect(() => {
    const ids = layers.map((item) => item.id);
    if (!ids.includes(leftLayer)) setLeftLayer(ids[0] ?? "plan");
    if (!ids.includes(rightLayer)) setRightLayer(ids.find((id) => id !== leftLayer) ?? ids[0] ?? "3d");
  }, [layers, leftLayer, rightLayer]);

  useEffect(() => {
    if (canFour && fourBands.length < 2) setFour(false);
    if (!featureOn(features, "slider.four") && four) setFour(false);
    if (!featureOn(features, "slider.play") && playing) {
      cancelAnimationFrame(playFrame.current);
      playFrame.current = 0;
      setPlaying(false);
    }
    if (!featureOn(features, "slider.axis") && vertical) setVertical(false);
  }, [canFour, features, four, fourBands.length, playing, vertical]);

  const stopPlay = () => {
    cancelAnimationFrame(playFrame.current);
    playFrame.current = 0;
    setPlaying(false);
  };

  const play = () => {
    if (!featureOn(features, "slider.play")) return;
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

  const zoomBy = (factor: number, origin?: { x: number; y: number }) => {
    if (!featureOn(features, "studio.zoom")) return;
    const node = stage.current;
    const current = zoomRef.current;
    const next = clamp(current * factor, 1, 6);
    const scale = next / current;
    const originX = origin?.x ?? (node ? node.clientWidth / 2 : 0);
    const originY = origin?.y ?? (node ? node.clientHeight / 2 : 0);
    const size = node ? { width: node.clientWidth, height: node.clientHeight } : null;
    setPan(
      clampSliderPan(
        {
          x: originX - (originX - panRef.current.x) * scale,
          y: originY - (originY - panRef.current.y) * scale,
        },
        next,
        size,
      ),
    );
    setZoom(next);
  };

  const fit = () => {
    stopPlay();
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setSplit(50);
    setFourSplits(fourBands.length === 4 ? [25, 50, 75] : fourBands.length === 3 ? [33, 66] : fourBands.length === 2 ? [50] : [25, 50, 75]);
  };

  const swap = () => {
    if (!featureOn(features, "slider.swap")) return;
    stopPlay();
    setLeft(right);
    setRight(left);
    setLeftLayer(rightLayer);
    setRightLayer(leftLayer);
  };

  const positions = canFour
    ? fourBands.length === 4
      ? fourSplits
      : fourBands.length === 3
        ? fourSplits.slice(0, 2)
        : [fourSplits[1] ?? 50]
    : [split];
  const bands = canFour
    ? fourBands.map((layer) => ({ layer, option: state.cur }))
    : [
        { layer: leftLayer, option: left },
        { layer: rightLayer, option: right },
      ];

  const moveWipe = (clientX: number, clientY: number) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const value = vertical ? ((clientY - box.top) / Math.max(box.height, 1)) * 100 : ((clientX - box.left) / Math.max(box.width, 1)) * 100;
    if (!canFour) {
      setSplit(clamp(value, 0, 100));
      return;
    }
    setFourSplits((current) => moveSliderSplit(value, current, handle.current, true).fourSplits);
  };

  const nudge = (key: string, shift: boolean) => {
    if (!keysOn) return;
    const move = sliderKeyMove(key, vertical, shift);
    if (!move) return;
    const index = handle.current;
    if (!canFour) {
      setSplit("jump" in move ? move.jump : clamp(split + move.delta, 0, 100));
      return;
    }
    setFourSplits((current) => {
      const next = [...current];
      const used = positions.length;
      const at = Math.min(index, used - 1);
      const min = at === 0 ? 0 : next[at - 1];
      const max = at === used - 1 ? 100 : next[at + 1];
      next[at] = clamp("jump" in move ? move.jump : next[at] + ("delta" in move ? move.delta : 0), min, max);
      return next;
    });
  };

  useImperativeHandle(ref, () => ({ zoomBy, fit, nudge }));

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest(".vidit-slider-sides, .vidit-slider-tools")) return;
    event.preventDefault();
    window.getSelection()?.removeAllRanges();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
    stopPlay();
    if (pointers.current.size === 2) {
      dragging.current = "pinch";
      const [a, b] = [...pointers.current.values()];
      pinch.current = Math.hypot(a[0] - b[0], a[1] - b[1]);
      return;
    }
    if (zoom > 1 && !(event.target as HTMLElement).closest(".vidit-slider-handle")) {
      dragging.current = "pan";
      panStart.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
      return;
    }
    const box = stage.current?.getBoundingClientRect();
    if (box && canFour) {
      const value = vertical ? ((event.clientY - box.top) / Math.max(box.height, 1)) * 100 : ((event.clientX - box.left) / Math.max(box.width, 1)) * 100;
      handle.current = nearestSliderHandle(value, positions);
    } else {
      handle.current = 0;
    }
    dragging.current = "wipe";
    moveWipe(event.clientX, event.clientY);
    stage.current?.querySelector<HTMLElement>(`.vidit-slider-handle[data-handle="${handle.current}"]`)?.focus({ preventScroll: true });
  };

  const pickSide = (side: 0 | 1, nextLayer: SliderLayer, nextOption: OptionId) => {
    if (!featureOn(features, "slider.sides") && nextLayer !== (side === 0 ? leftLayer : rightLayer)) return;
    if (!featureOn(features, "slider.options") && nextOption !== (side === 0 ? left : right)) return;
    const next = pickSliderSide(side, nextLayer, nextOption, leftLayer, left, rightLayer, right);
    setLeftLayer(next.leftLayer);
    setLeft(next.left);
    setRightLayer(next.rightLayer);
    setRight(next.right);
  };

  const transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
  const view = { labels, dimensions };
  const sides = [
    { id: 0 as const, title: vertical ? "Top" : "Left", layer: leftLayer, option: left },
    { id: 1 as const, title: vertical ? "Bottom" : "Right", layer: rightLayer, option: right },
  ];

  const showBeforeAfter = () => {
    if (!before || !featureOn(features, "slider.before")) return;
    stopPlay();
    setFour(false);
    setLeftLayer("before");
    setRightLayer("plan");
    setLeft(state.cur);
    setRight(state.cur);
    setSplit(50);
  };

  return (
    <div className={`vidit-slider${vertical ? " vertical" : ""}`}>
      {tools && (showPlay || showSwap || showFour || showBefore || showAxis) ? (
        <div className="vidit-slider-tools">
          {canFour || !showPlay ? null : (
            <button type="button" disabled={!featureOn(features, "slider.play")} onClick={play}>
              {playing ? "Stop" : vertical ? "Play top to bottom" : "Play left to right"}
            </button>
          )}
          {canFour || !showSwap ? null : (
            <button type="button" disabled={!featureOn(features, "slider.swap")} onClick={swap}>
              Swap sides
            </button>
          )}
          {showFour ? (
            <button
              type="button"
              aria-pressed={canFour}
              disabled={!featureOn(features, "slider.four")}
              onClick={() => {
                if (!featureOn(features, "slider.four")) return;
                stopPlay();
                setFour((current) => !current);
              }}
            >
              All four
            </button>
          ) : null}
          {showBefore ? (
            <button type="button" disabled={!before || !featureOn(features, "slider.before")} onClick={showBeforeAfter}>
              Before and after
            </button>
          ) : null}
          {showAxis ? (
            <button
              type="button"
              aria-pressed={vertical}
              disabled={!featureOn(features, "slider.axis")}
              onClick={() => {
                if (!featureOn(features, "slider.axis")) return;
                stopPlay();
                setVertical((current) => !current);
              }}
            >
              {vertical ? "Slide left to right" : "Slide top to bottom"}
            </button>
          ) : null}
        </div>
      ) : null}
      <div
        ref={stage}
        className={`vidit-slider-stage${zoom > 1 ? " zoomed" : ""}`}
        onDragStart={(event) => event.preventDefault()}
        onPointerDown={onPointerDown}
        onPointerMove={(event) => {
          if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
          if (dragging.current === "pinch" && pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
            const box = stage.current?.getBoundingClientRect();
            if (pinch.current && box) zoomBy(length / pinch.current, { x: (a[0] + b[0]) / 2 - box.left, y: (a[1] + b[1]) / 2 - box.top });
            pinch.current = length;
            return;
          }
          if (dragging.current === "pan") {
            setPan(
              clampSliderPan(
                {
                  x: panStart.current.panX + event.clientX - panStart.current.x,
                  y: panStart.current.panY + event.clientY - panStart.current.y,
                },
                zoom,
                stage.current ? { width: stage.current.clientWidth, height: stage.current.clientHeight } : null,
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
          zoomBy(Math.exp(-event.deltaY * 0.0015), box ? { x: event.clientX - box.left, y: event.clientY - box.top } : undefined);
        }}
      >
        {[...bands].reverse().map((band, reverseIndex) => {
          const index = bands.length - 1 - reverseIndex;
          return (
            <div key={`${band.layer}-${band.option}-${index}`} className="vidit-slider-layer" style={{ clipPath: bandClip(index, positions, vertical) }}>
              <div
                className="vidit-slider-inner"
                style={{ transform }}
                dangerouslySetInnerHTML={{
                  __html: sliderLayerMarkup(band.layer, band.option, state, shots[`${band.layer}-${band.option}`] || null, before, units, view),
                }}
              />
            </div>
          );
        })}
        {positions.map((value, index) => (
          <div
            key={`handle-${index}`}
            className="vidit-slider-handle"
            data-handle={index}
            style={vertical ? { top: `${value}%` } : { left: `${value}%` }}
            role="slider"
            tabIndex={0}
            aria-label={`Slider between ${sliderBandName(bands[index].layer, bands[index].option, canFour, left, right)} and ${sliderBandName(bands[index + 1].layer, bands[index + 1].option, canFour, left, right)}`}
            aria-orientation={vertical ? "vertical" : "horizontal"}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(value)}
            onKeyDown={(event) => {
              if (!keysOn) return;
              if (!sliderKeyMove(event.key, vertical, event.shiftKey)) return;
              event.preventDefault();
              event.stopPropagation();
              handle.current = index;
              nudge(event.key, event.shiftKey);
            }}
          />
        ))}
        {showLabels
          ? bands.map((band, index) => {
              const edges = [0, ...positions, 100];
              const mid = (edges[index] + edges[index + 1]) / 2;
              const span = ((edges[index + 1] - edges[index]) / 100) * (vertical ? stageSize.height : stageSize.width);
              const cramped = stageSize.width > 0 && span < (vertical ? 70 : 56);
              return (
                <div
                  key={`label-${index}`}
                  className="vidit-slider-label"
                  style={{ ...(vertical ? { top: `${mid}%` } : { left: `${mid}%` }), visibility: cramped ? "hidden" : "visible" }}
                >
                  {sliderBandName(band.layer, band.option, canFour, left, right)}
                </div>
              );
            })
          : null}
        {canFour || !showSides ? null : (
          <div className="vidit-slider-sides">
            {sides.map((side) => (
              <fieldset key={side.id}>
                <legend>{side.title}</legend>
                <select
                  aria-label={`${side.title} side view`}
                  value={side.layer}
                  disabled={!featureOn(features, "slider.sides")}
                  onChange={(event) => pickSide(side.id, event.target.value as SliderLayer, side.option)}
                >
                  {layers.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                {showOptions ? (
                  <select
                    aria-label={`${side.title} side layout option`}
                    value={side.option}
                    disabled={!featureOn(features, "slider.options") || side.layer === "orig" || side.layer === "before" || side.layer === "base"}
                    onChange={(event) => pickSide(side.id, side.layer, event.target.value as OptionId)}
                  >
                    {(["A", "B", "C"] as OptionId[]).map((option) => (
                      <option key={option} value={option}>
                        {option} · {VIDIT_OPTIONS[option].name}
                      </option>
                    ))}
                  </select>
                ) : null}
              </fieldset>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});
