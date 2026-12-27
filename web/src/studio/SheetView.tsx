"use client";

import { useMemo, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { clamp } from "./catalog";
import { sheetSvg } from "./sheet";
import type { LayoutDoc, Look, OptionId } from "./types";

type Box = { x: number; y: number; w: number; h: number };

export function SheetView({
  doc,
  look,
  meta,
  option,
  wide,
  onWide,
}: {
  doc: LayoutDoc;
  look: Look;
  meta: { proj: string; by: string };
  option: OptionId;
  wide: boolean;
  onWide: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [white, setWhite] = useState(false);
  const [box, setBox] = useState<Box>({ x: 0, y: 0, w: 420, h: 297 });
  const drag = useRef<{ x: number; y: number; box: Box } | null>(null);
  const markup = useMemo(() => sheetSvg(doc, look, meta, option, white), [doc, look, meta, option, white]);
  const view = markup.replace('viewBox="0 0 420 297"', `viewBox="${box.x} ${box.y} ${box.w} ${box.h}"`);

  const zoom = (factor: number, cx = box.x + box.w / 2, cy = box.y + box.h / 2) => {
    const width = clamp(box.w * factor, 80, 900);
    const scale = width / box.w;
    setBox({
      w: width,
      h: box.h * scale,
      x: cx - (cx - box.x) * scale,
      y: cy - (cy - box.y) * scale,
    });
  };

  const point = (event: PointerEvent<HTMLDivElement> | WheelEvent<HTMLDivElement>) => {
    const svg = host.current?.querySelector("svg");
    const matrix = svg?.getScreenCTM();
    if (!matrix) return [box.x + box.w / 2, box.y + box.h / 2] as const;
    return [(event.clientX - matrix.e) / matrix.a, (event.clientY - matrix.f) / matrix.d] as const;
  };

  return (
    <>
      <div
        ref={host}
        className={`studio-sheet${white ? " white" : ""}`}
        onWheel={(event) => {
          event.preventDefault();
          const [cx, cy] = point(event);
          zoom(Math.exp(Math.min(120, Math.max(-120, event.deltaY)) * 0.002), cx, cy);
        }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, box };
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const svg = host.current?.querySelector("svg");
          const scale = svg?.getScreenCTM()?.a || 1;
          setBox({
            ...drag.current.box,
            x: drag.current.box.x - (event.clientX - drag.current.x) / scale,
            y: drag.current.box.y - (event.clientY - drag.current.y) / scale,
          });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        dangerouslySetInnerHTML={{ __html: view }}
      />
      <div className="studio-tools">
        <button type="button" aria-label="Zoom in" onClick={() => zoom(0.75)}>
          +
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => zoom(1.33)}>
          −
        </button>
        <button type="button" onClick={() => setBox({ x: 0, y: 0, w: 420, h: 297 })}>
          Fit
        </button>
        <button type="button" aria-pressed={white} onClick={() => setWhite((current) => !current)}>
          White print
        </button>
        <button type="button" aria-pressed={wide} onClick={onWide}>
          Full width
        </button>
      </div>
    </>
  );
}
