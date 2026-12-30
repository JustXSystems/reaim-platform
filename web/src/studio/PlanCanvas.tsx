"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent, type WheelEvent } from "react";
import { ComplianceOverlay, type ComplianceLayer } from "@/compliance/ComplianceOverlay";
import { clone, furnitureSpec, isRoom } from "./catalog";
import { drawPlan } from "./draw";
import { addCorner, isFixedRoom, keepRoom, moveCorner, removeCorner, shiftEntity, snapPoint, snapTurn, turnEntity } from "./editPlan";
import { boxRing, footprint, rect, ringText, turn } from "./geometry";
import { resizeRoomPoly, type Ring } from "./roomShape";
import { carried, settleMount } from "./mounts";
import type { Entity, LayoutDoc, Look, PlanLayers, WalkResult } from "./types";

type ViewBox = { x: number; y: number; w: number; h: number; k: number };

export type PlanCanvasHandle = {
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  worldPoint: (clientX: number, clientY: number) => [number, number] | null;
};

export const PlanCanvas = forwardRef<
  PlanCanvasHandle,
  {
    doc: LayoutDoc;
    look: Look;
    selected: string | null;
    extra?: string | null;
    swapPick?: boolean;
    clashes: string[];
    walk: WalkResult | false;
    dimensions: boolean;
    layers?: PlanLayers;
    underlay?: { src: string; x: number; y: number; w: number; h: number; op: number } | null;
    onSelect: (id: string | null) => void;
    onChange: (next: LayoutDoc, commit: boolean) => void;
    onDropItem?: (kind: string, x: number, y: number) => void;
    onSwapPick?: (id: string) => void;
    compliance?: ComplianceLayer | null;
    onPick?: ((x: number, y: number) => void) | null;
    /** Commits a room whose outline changed. */
    onReshape: (next: LayoutDoc) => void;
    /** While on, each click adds a corner of a new room. */
    sketching?: boolean;
    onSketch?: (ring: Ring) => void;
    onSketchCancel?: () => void;
  }
>(function PlanCanvas({ doc, look, selected, extra, swapPick, clashes, walk, dimensions, layers, underlay, onSelect, onChange, onDropItem, onSwapPick, compliance, onPick, onReshape, sketching, onSketch, onSketchCancel }, ref) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<ViewBox | null>(null);
  const viewRef = useRef<ViewBox | null>(null);
  useLayoutEffect(() => {
    viewRef.current = view;
  }, [view]);
  const drag = useRef<{
    type: "pan" | "move" | "size" | "corner" | "edge" | "turn";
    index?: number;
    x: number;
    y: number;
    start: LayoutDoc;
    ids: string[];
    view: ViewBox;
  } | null>(null);
  const pointers = useRef(new Map<number, [number, number]>());
  const pinch = useRef(0);
  const [live, setLive] = useState<LayoutDoc | null>(null);
  const liveRef = useRef<LayoutDoc | null>(null);
  const shown = live ?? doc;
  const lastCorner = useRef({ id: "", index: -1, time: 0 });
  const [sketch, setSketch] = useState<Ring>([]);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const chosen = shown.ents.find((item) => item.id === selected);
  const editable = chosen && !isFixedRoom(shown, chosen) ? chosen : null;
  /** Metres that cover a number of screen pixels at the current zoom. */
  const px = (count: number) => count * (view?.k ?? 0.05);
  // Zoom in close to pick single accessories off their furniture.
  const passive = (view?.k ?? 1) > 0.016;

  const markup = useMemo(
    () =>
      drawPlan(shown, look, {
        selected,
        extra,
        clashes,
        dimensions,
        layers,
        passive,
        walk,
        underlay: Boolean(underlay),
      }),
    [shown, look, selected, extra, clashes, walk, dimensions, underlay, layers, passive],
  );

  const fit = useCallback(() => {
    const node = svgRef.current;
    if (!node) return;
    const box = node.getBoundingClientRect();
    const width = doc.W + 4.8;
    const height = doc.D + 6.2;
    const scale = Math.max(width / box.width, height / box.height) || 0.05;
    setView({
      k: scale,
      x: doc.W / 2 - (box.width * scale) / 2,
      y: doc.D / 2 - 0.1 - (box.height * scale) / 2,
      w: box.width * scale,
      h: box.height * scale,
    });
  }, [doc.D, doc.W]);

  const zoom = useCallback((factor: number) => {
    const current = viewRef.current;
    if (!current) return;
    const nextScale = Math.min(0.2, Math.max(0.006, current.k * factor));
    const scale = nextScale / current.k;
    const cx = current.x + current.w / 2;
    const cy = current.y + current.h / 2;
    setView({
      k: nextScale,
      w: current.w * scale,
      h: current.h * scale,
      x: cx - (cx - current.x) * scale,
      y: cy - (cy - current.y) * scale,
    });
  }, []);

  const worldPoint = useCallback((clientX: number, clientY: number) => {
    const node = svgRef.current;
    const current = viewRef.current;
    if (!node || !current) return null;
    const box = node.getBoundingClientRect();
    const ctm = node.getScreenCTM();
    if (ctm) {
      const point = node.createSVGPoint();
      point.x = clientX;
      point.y = clientY;
      const mapped = point.matrixTransform(ctm.inverse());
      return [mapped.x, mapped.y] as [number, number];
    }
    return [current.x + (clientX - box.left) * current.k, current.y + (clientY - box.top) * current.k] as [number, number];
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => zoom(0.8),
      zoomOut: () => zoom(1.25),
      fit,
      worldPoint,
    }),
    [fit, worldPoint, zoom],
  );

  useEffect(() => {
    const node = svgRef.current;
    if (!node) return;
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [fit]);

  const point = (event: PointerEvent<SVGSVGElement> | WheelEvent<SVGSVGElement>) => {
    const node = svgRef.current;
    if (!node || !view) return [0, 0] as const;
    const box = node.getBoundingClientRect();
    return [view.x + (event.clientX - box.left) * view.k, view.y + (event.clientY - box.top) * view.k] as const;
  };

  /** The next corner of a new room, straight from the last one while Shift is held. */
  const sketchPoint = (event: PointerEvent<SVGSVGElement>): [number, number] => {
    const [x, y] = point(event);
    const last = sketch.at(-1);
    const [sx, sy] = event.altKey ? [Math.round(x * 100) / 100, Math.round(y * 100) / 100] : snapPoint(doc, x, y, px(12));
    if (!event.shiftKey || !last) return [sx, sy];
    return Math.abs(x - last[0]) > Math.abs(y - last[1]) ? [sx, last[1]] : [last[0], sy];
  };

  useEffect(() => {
    if (!sketching) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement | null)?.closest?.("input, select, textarea")) return;
      if (!["Escape", "Enter", "Backspace"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Backspace") {
        setSketch((current) => current.slice(0, -1));
        return;
      }
      if (event.key === "Enter" && sketch.length < 3) return;
      setSketch([]);
      if (event.key === "Enter") onSketch?.(sketch);
      else onSketchCancel?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sketching, sketch, onSketch, onSketchCancel]);

  // Corners left over from an unfinished room never carry into the next one.
  useEffect(() => {
    if (!sketching) return;
    return () => {
      setSketch([]);
      setCursor(null);
    };
  }, [sketching]);

  const zoomAt = (nextScale: number, cx: number, cy: number, current: ViewBox) => {
    const scale = Math.min(0.2, Math.max(0.006, nextScale));
    const factor = scale / current.k;
    setView({
      k: scale,
      w: current.w * factor,
      h: current.h * factor,
      x: cx - (cx - current.x) * factor,
      y: cy - (cy - current.y) * factor,
    });
  };

  return (
    <svg
      ref={svgRef}
      viewBox={view ? `${view.x} ${view.y} ${view.w} ${view.h}` : `-${2.4} -${2.4} ${doc.W + 4.8} ${doc.D + 6.2}`}
      role="application"
      aria-label="Floor plan"
      tabIndex={0}
      style={onPick || sketching ? { cursor: "crosshair" } : undefined}
      onDragOver={(event: DragEvent<SVGSVGElement>) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDrop={(event: DragEvent<SVGSVGElement>) => {
        event.preventDefault();
        const kind = event.dataTransfer.getData("text/plain");
        const mapped = worldPoint(event.clientX, event.clientY);
        if (!kind || !mapped || !onDropItem) return;
        onDropItem(kind, mapped[0], mapped[1]);
      }}
      onWheel={(event) => {
        event.preventDefault();
        if (!view) return;
        const [cx, cy] = point(event);
        zoomAt(view.k * Math.exp(Math.min(120, Math.max(-120, event.deltaY)) * 0.002), cx, cy, view);
      }}
      onPointerDown={(event) => {
        if (!view) return;
        if (onPick) {
          const [x, y] = point(event);
          onPick(x, y);
          return;
        }
        if (sketching) {
          const next = sketchPoint(event);
          const [first, last] = [sketch[0], sketch.at(-1)];
          const near = (other: [number, number] | undefined, reach: number) => Boolean(other && Math.hypot(other[0] - next[0], other[1] - next[1]) < reach);
          if (sketch.length > 2 && (near(first, px(12)) || near(last, px(4)))) {
            setSketch([]);
            onSketch?.(sketch);
          } else if (!near(last, px(4))) setSketch([...sketch, next]);
          return;
        }
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // Synthetic pointer events used in tests may not be active pointers.
        }
        pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
        if (pointers.current.size === 2) {
          const [a, b] = [...pointers.current.values()];
          pinch.current = Math.hypot(a[0] - b[0], a[1] - b[1]);
          drag.current = null;
          return;
        }
        const target = event.target as SVGElement;
        const group = target.closest("[data-id]");
        const [x, y] = point(event);
        const handle = (["corner", "edge", "turn"] as const).find((type) => target.hasAttribute(`data-${type}`));
        if (handle && editable) {
          const index = Number(target.getAttribute(`data-${handle}`));
          const last = lastCorner.current;
          if (handle === "corner" && last.id === editable.id && last.index === index && event.timeStamp - last.time < 350) {
            lastCorner.current = { id: "", index: -1, time: 0 };
            drag.current = null;
            const next = removeCorner(doc, editable.id, index);
            if (next) onReshape(next);
            return;
          }
          if (handle === "corner") lastCorner.current = { id: editable.id, index, time: event.timeStamp };
          drag.current = { type: handle, index, x, y, start: doc, ids: [editable.id], view };
          return;
        }
        if (target.getAttribute("data-h")) {
          drag.current = { type: "size", x, y, start: clone(doc), ids: selected ? [selected] : [], view };
          return;
        }
        if (group) {
          const id = group.getAttribute("data-id");
          if (id && onSwapPick && selected && id !== selected && (swapPick || event.shiftKey)) {
            onSwapPick(id);
            drag.current = null;
            return;
          }
          onSelect(id);
          const entity = doc.ents.find((item) => item.id === id);
          // Rooms of the drawn building stay between their walls, so dragging one pans the plan.
          if (isFixedRoom(doc, entity)) {
            drag.current = { type: "pan", x: event.clientX, y: event.clientY, start: doc, ids: [], view };
            return;
          }
          const kids = entity ? carried(doc, entity).map((item) => item.id) : [];
          drag.current = { type: "move", x, y, start: clone(doc), ids: id ? [id, ...kids] : [], view };
        } else {
          onSelect(null);
          drag.current = { type: "pan", x: event.clientX, y: event.clientY, start: clone(doc), ids: [], view };
        }
      }}
      onPointerMove={(event) => {
        if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, [event.clientX, event.clientY]);
        if (pointers.current.size === 2 && pinch.current && view) {
          const [a, b] = [...pointers.current.values()];
          const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
          const box = svgRef.current?.getBoundingClientRect();
          if (box && length) {
            const cx = view.x + ((a[0] + b[0]) / 2 - box.left) * view.k;
            const cy = view.y + ((a[1] + b[1]) / 2 - box.top) * view.k;
            zoomAt(view.k * (pinch.current / length), cx, cy, view);
            pinch.current = length;
          }
          return;
        }
        if (sketching) {
          setCursor(sketchPoint(event));
          return;
        }
        if (!drag.current || !view) return;
        if (drag.current.type === "pan") {
          setView({
            ...view,
            x: drag.current.view.x - (event.clientX - drag.current.x) * view.k,
            y: drag.current.view.y - (event.clientY - drag.current.y) * view.k,
          });
          return;
        }
        const [x, y] = point(event);
        if (drag.current.type === "corner" || drag.current.type === "edge" || drag.current.type === "turn") {
          const { start, ids, type, index = 0 } = drag.current;
          const [id] = ids;
          // A click that barely moves is not a drag.
          if (!liveRef.current && Math.hypot(x - drag.current.x, y - drag.current.y) < px(3)) return;
          let shaped: LayoutDoc | null | undefined;
          if (type === "turn") {
            const entity = start.ents.find((item) => item.id === id)!;
            const from = isRoom(entity) ? 0 : entity.r;
            const free = Math.atan2(y - entity.y, x - entity.x) / (Math.PI / 2) + 1;
            shaped = turnEntity(start, id, (event.altKey ? free : snapTurn(start, entity, free)) - from);
          } else {
            const [cx, cy] = event.altKey ? [x, y] : snapPoint(start, x, y, px(10), id);
            shaped = type === "corner" ? moveCorner(start, id, index, cx, cy) : addCorner(start, id, index, cx, cy);
          }
          // An outline that would cross itself is held at the last good position.
          if (!shaped) return;
          liveRef.current = shaped;
          setLive(shaped);
          return;
        }
        const next = clone(drag.current.start);
        if (drag.current.type === "size" && selected) {
          const entity = next.ents.find((item) => item.id === selected);
          if (entity && isRoom(entity)) {
            const box = rect(drag.current.start.ents.find((item) => item.id === selected)!);
            const width = Math.max(1.5, Math.round((x - box.x) * 10) / 10);
            const depth = Math.max(1.5, Math.round((y - box.y) * 10) / 10);
            entity.w = width;
            entity.d = depth;
            entity.x = box.x + width / 2;
            entity.y = box.y + depth / 2;
            if (entity.poly) resizeRoomPoly(entity, width, depth);
          }
        } else {
          const moving = new Map(next.ents.map((item) => [item.id, item]));
          const originals = new Map(drag.current.start.ents.map((item) => [item.id, item]));
          const lead = moving.get(drag.current.ids[0]);
          const steps = lead && furnitureSpec(lead)?.mount ? 50 : 10;
          const dx = Math.round((x - drag.current.x) * steps) / steps;
          const dy = Math.round((y - drag.current.y) * steps) / steps;
          for (const id of drag.current.ids) {
            const entity = moving.get(id);
            const original = originals.get(id);
            if (entity && original) {
              shiftEntity(entity, dx, dy);
            }
          }
        }
        if (selected) keepRoom(next, selected);
        liveRef.current = next;
        setLive(next);
      }}
      onPointerUp={(event) => {
        pointers.current.delete(event.pointerId);
        if (pointers.current.size < 2) pinch.current = 0;
        if (drag.current && drag.current.type !== "pan" && liveRef.current) {
          const lead = liveRef.current.ents.find((item) => item.id === drag.current!.ids[0]);
          const start = drag.current.start.ents.find((item) => item.id === lead?.id);
          if (lead && start && drag.current.type === "move" && furnitureSpec(lead)?.mount && (lead.x !== start.x || lead.y !== start.y)) settleMount(liveRef.current, lead);
          if (lead && isRoom(lead) && drag.current.type !== "move") onReshape(liveRef.current);
          else onChange(liveRef.current, true);
        }
        liveRef.current = null;
        setLive(null);
        drag.current = null;
      }}
      onPointerCancel={(event) => {
        pointers.current.delete(event.pointerId);
        pinch.current = 0;
        liveRef.current = null;
        setLive(null);
        drag.current = null;
      }}
    >
      {underlay ? (
        <image href={underlay.src} x={underlay.x} y={underlay.y} width={underlay.w} height={underlay.h} opacity={underlay.op} />
      ) : null}
      <g dangerouslySetInnerHTML={{ __html: markup }} />
      {editable && !sketching ? <EditHandles entity={editable} px={px} /> : null}
      {sketching && sketch.length ? (
        <g pointerEvents="none">
          <polyline points={ringText(cursor ? [...sketch, cursor] : sketch)} fill="#e8a44e" fillOpacity={0.15} stroke="#d08a35" strokeWidth={px(2)} />
          {sketch.map(([x, y], index) => (
            <circle key={index} cx={x} cy={y} r={px(index ? 4 : 7)} fill={index ? "#d08a35" : "#fff"} stroke="#d08a35" strokeWidth={px(2)} />
          ))}
          {cursor ? (
            <text x={cursor[0] + px(12)} y={cursor[1] - px(10)} fontSize={px(13)} fontWeight={600} fill="#24323e" stroke="#fff" strokeWidth={px(3)} paintOrder="stroke">
              {Math.hypot(cursor[0] - sketch.at(-1)![0], cursor[1] - sketch.at(-1)![1]).toFixed(2)} m
            </text>
          ) : null}
        </g>
      ) : null}
      {compliance ? <ComplianceOverlay doc={shown} layer={compliance} /> : null}
    </svg>
  );
});

/** Handles that stay the same size on screen: one per corner, one between corners, and one to turn. */
function EditHandles({ entity, px }: { entity: Entity; px: (count: number) => number }) {
  const spec = isRoom(entity) ? null : furnitureSpec(entity);
  const ring = footprint(entity);
  const top = spec ? turn(0, -(entity.dep || spec.d) / 2 - px(22), entity.r) : [0, -(entity.d ?? 0) / 2 - px(26)];
  const [tx, ty] = [entity.x + top[0], entity.y + top[1]];
  return (
    <g>
      {spec ? <polygon points={ringText(boxRing(entity.x, entity.y, (entity.len || spec.w) + px(6), (entity.dep || spec.d) + px(6), entity.r))} fill="none" stroke="#d08a35" strokeWidth={px(1)} strokeDasharray={`${px(4)} ${px(3)}`} pointerEvents="none" /> : null}
      <circle cx={tx} cy={ty} r={px(6)} fill="#fff" stroke="#d08a35" strokeWidth={px(2)} pointerEvents="none" />
      <circle data-turn="0" cx={tx} cy={ty} r={px(12)} fill="transparent" style={{ cursor: "grab" }}>
        <title>Drag to turn</title>
      </circle>
      {entity.poly
        ? ring.map(([x, y], index) => {
            const [bx, by] = ring[(index + 1) % ring.length];
            if (Math.hypot(bx - x, by - y) < px(36)) return null;
            return (
              <g key={`e${index}`}>
                <circle cx={(x + bx) / 2} cy={(y + by) / 2} r={px(4)} fill="#fff" stroke="#d08a35" strokeWidth={px(1.5)} pointerEvents="none" />
                <circle data-edge={index} cx={(x + bx) / 2} cy={(y + by) / 2} r={px(11)} fill="transparent" style={{ cursor: "copy" }}>
                  <title>Drag to add a corner</title>
                </circle>
              </g>
            );
          })
        : null}
      {entity.poly
        ? ring.map(([x, y], index) => (
            <g key={`c${index}`}>
              <rect x={x - px(5)} y={y - px(5)} width={px(10)} height={px(10)} fill="#e8a44e" stroke="#101722" strokeWidth={px(1.2)} pointerEvents="none" />
              <circle data-corner={index} cx={x} cy={y} r={px(13)} fill="transparent" style={{ cursor: "move" }}>
                <title>Drag to move, double-click to remove</title>
              </circle>
            </g>
          ))
        : null}
    </g>
  );
}
