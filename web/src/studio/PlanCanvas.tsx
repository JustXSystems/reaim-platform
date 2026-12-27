"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { clone, isRoom } from "./catalog";
import { drawPlan } from "./draw";
import { inside, rect } from "./geometry";
import type { LayoutDoc, Look, WalkResult } from "./types";

type ViewBox = { x: number; y: number; w: number; h: number; k: number };

export function PlanCanvas({
  doc,
  look,
  selected,
  clashes,
  walk,
  underlay,
  onSelect,
  onChange,
}: {
  doc: LayoutDoc;
  look: Look;
  selected: string | null;
  clashes: string[];
  walk: WalkResult | false;
  underlay?: { src: string; x: number; y: number; w: number; h: number; op: number } | null;
  onSelect: (id: string | null) => void;
  onChange: (next: LayoutDoc, commit: boolean) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<ViewBox | null>(null);
  const drag = useRef<{
    type: "pan" | "move" | "size";
    x: number;
    y: number;
    start: LayoutDoc;
    ids: string[];
    view: ViewBox;
  } | null>(null);

  const markup = useMemo(
    () =>
      drawPlan(doc, look, {
        selected,
        clashes,
        dimensions: true,
        walk,
        underlay: Boolean(underlay),
      }),
    [doc, look, selected, clashes, walk, underlay],
  );

  useEffect(() => {
    const node = svgRef.current;
    if (!node) return;
    const fit = () => {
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
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [doc.W, doc.D]);

  const point = (event: PointerEvent<SVGSVGElement> | WheelEvent<SVGSVGElement>) => {
    const node = svgRef.current;
    if (!node || !view) return [0, 0] as const;
    const box = node.getBoundingClientRect();
    return [view.x + (event.clientX - box.left) * view.k, view.y + (event.clientY - box.top) * view.k] as const;
  };

  return (
    <svg
      ref={svgRef}
      viewBox={view ? `${view.x} ${view.y} ${view.w} ${view.h}` : `-${2.4} -${2.4} ${doc.W + 4.8} ${doc.D + 6.2}`}
      role="application"
      aria-label="Floor plan"
      tabIndex={0}
      onWheel={(event) => {
        event.preventDefault();
        if (!view) return;
        const [cx, cy] = point(event);
        const nextScale = Math.min(0.2, Math.max(0.006, view.k * Math.exp(Math.min(120, Math.max(-120, event.deltaY)) * 0.002)));
        const factor = nextScale / view.k;
        setView({
          k: nextScale,
          w: view.w * factor,
          h: view.h * factor,
          x: cx - (cx - view.x) * factor,
          y: cy - (cy - view.y) * factor,
        });
      }}
      onPointerDown={(event) => {
        if (!view) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const target = event.target as SVGElement;
        const group = target.closest("[data-id]");
        const [x, y] = point(event);
        if (target.getAttribute("data-h")) {
          drag.current = { type: "size", x, y, start: clone(doc), ids: selected ? [selected] : [], view };
          return;
        }
        if (group) {
          const id = group.getAttribute("data-id");
          onSelect(id);
          const entity = doc.ents.find((item) => item.id === id);
          const kids =
            entity && isRoom(entity)
              ? doc.ents.filter((item) => !isRoom(item) && inside(rect(item), rect(entity), 0.1)).map((item) => item.id)
              : [];
          drag.current = { type: "move", x, y, start: clone(doc), ids: id ? [id, ...kids] : [], view };
        } else {
          onSelect(null);
          drag.current = { type: "pan", x: event.clientX, y: event.clientY, start: clone(doc), ids: [], view };
        }
      }}
      onPointerMove={(event) => {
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
          }
        } else {
          const dx = Math.round((x - drag.current.x) * 10) / 10;
          const dy = Math.round((y - drag.current.y) * 10) / 10;
          for (const id of drag.current.ids) {
            const entity = next.ents.find((item) => item.id === id);
            const original = drag.current.start.ents.find((item) => item.id === id);
            if (entity && original) {
              entity.x = Math.round((original.x + dx) * 100) / 100;
              entity.y = Math.round((original.y + dy) * 100) / 100;
            }
          }
        }
        onChange(next, false);
      }}
      onPointerUp={() => {
        if (drag.current && drag.current.type !== "pan") onChange(doc, true);
        drag.current = null;
      }}
    >
      {underlay ? (
        <image href={underlay.src} x={underlay.x} y={underlay.y} width={underlay.w} height={underlay.h} opacity={underlay.op} />
      ) : null}
      <g dangerouslySetInnerHTML={{ __html: markup }} />
    </svg>
  );
}
