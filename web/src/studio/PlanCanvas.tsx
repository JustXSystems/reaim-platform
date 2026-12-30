"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type DragEvent, type PointerEvent, type WheelEvent } from "react";
import { ComplianceOverlay, type ComplianceLayer } from "@/compliance/ComplianceOverlay";
import { clone, furnitureSpec, isRoom } from "./catalog";
import { drawPlan } from "./draw";
import { rect } from "./geometry";
import { moveRoomPoly, resizeRoomPoly } from "./roomShape";
import { carried, settleMount } from "./mounts";
import { shellRoomOf } from "./shell";
import type { LayoutDoc, Look, PlanLayers, WalkResult } from "./types";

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
  }
>(function PlanCanvas({ doc, look, selected, extra, swapPick, clashes, walk, dimensions, layers, underlay, onSelect, onChange, onDropItem, onSwapPick, compliance, onPick }, ref) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<ViewBox | null>(null);
  const viewRef = useRef<ViewBox | null>(null);
  viewRef.current = view;
  const drag = useRef<{
    type: "pan" | "move" | "size";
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
      style={onPick ? { cursor: "crosshair" } : undefined}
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
          if (entity && shellRoomOf(doc.shell, entity)) {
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
              entity.x = Math.round((original.x + dx) * 100) / 100;
              entity.y = Math.round((original.y + dy) * 100) / 100;
              if (entity.poly && original.poly) {
                entity.poly = original.poly.map(([px, py]) => [px, py]);
                moveRoomPoly(entity, entity.x - original.x, entity.y - original.y);
              }
            }
          }
        }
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
          onChange(liveRef.current, true);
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
      {compliance ? <ComplianceOverlay doc={shown} layer={compliance} /> : null}
    </svg>
  );
});
