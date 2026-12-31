"use client";

import { useMemo, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { clamp } from "./catalog";
import { Feature, FeatureButton } from "./StudioFeature";
import { sheetSvg, type SheetCompliance } from "./sheet";
import type { LayoutDoc, Look, OptionId, Underlay } from "./types";

type Box = { x: number; y: number; w: number; h: number };

export function SheetView({
  doc,
  look,
  meta,
  option,
  wide,
  underlay,
  compliance,
  fullscreen = false,
  onWide,
}: {
  compliance?: SheetCompliance;
  doc: LayoutDoc;
  look: Look;
  meta: { proj: string; by: string };
  option: OptionId;
  wide: boolean;
  underlay?: Underlay | null;
  fullscreen?: boolean;
  onWide: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [white, setWhite] = useState(false);
  const [orig, setOrig] = useState(false);
  const [box, setBox] = useState<Box>({ x: 0, y: 0, w: 420, h: 297 });
  const [floorBox, setFloorBox] = useState<Box>({ x: -2.4, y: -2.4, w: doc.W + 4.8, h: doc.D + 6.2 });
  const drag = useRef<{ x: number; y: number; box: Box } | null>(null);
  const markup = useMemo(() => sheetSvg(doc, look, meta, option, white, compliance), [doc, look, meta, option, white, compliance]);
  const showingOrig = Boolean(orig && underlay);
  const active = showingOrig ? floorBox : box;
  const view = showingOrig
    ? `<svg viewBox="${floorBox.x} ${floorBox.y} ${floorBox.w} ${floorBox.h}" aria-label="Imported drawing"><rect x="-300" y="-300" width="900" height="900" fill="#fff"/><image href="${underlay!.src}" x="${underlay!.x}" y="${underlay!.y}" width="${underlay!.w}" height="${underlay!.h}" preserveAspectRatio="none"/></svg>`
    : markup.replace('viewBox="0 0 420 297"', `viewBox="${box.x} ${box.y} ${box.w} ${box.h}"`);

  const setActive = (next: Box) => {
    if (showingOrig) setFloorBox(next);
    else setBox(next);
  };

  const zoom = (factor: number, cx = active.x + active.w / 2, cy = active.y + active.h / 2) => {
    const width = showingOrig ? clamp(active.w * factor, 6, 220) : clamp(active.w * factor, 80, 900);
    const scale = width / active.w;
    setActive({
      w: width,
      h: active.h * scale,
      x: cx - (cx - active.x) * scale,
      y: cy - (cy - active.y) * scale,
    });
  };

  const point = (event: PointerEvent<HTMLDivElement> | WheelEvent<HTMLDivElement>) => {
    const svg = host.current?.querySelector("svg");
    const matrix = svg?.getScreenCTM();
    if (!matrix) return [active.x + active.w / 2, active.y + active.h / 2] as const;
    return [(event.clientX - matrix.e) / matrix.a, (event.clientY - matrix.f) / matrix.d] as const;
  };

  return (
    <>
      <div
        ref={host}
        className={`studio-sheet${white && !showingOrig ? " white" : ""}`}
        onWheel={(event) => {
          event.preventDefault();
          const [cx, cy] = point(event);
          zoom(Math.exp(Math.min(120, Math.max(-120, event.deltaY)) * 0.002), cx, cy);
        }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, box: active };
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const svg = host.current?.querySelector("svg");
          const scale = svg?.getScreenCTM()?.a || 1;
          setActive({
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
        {underlay ? (
          <FeatureButton
            feature="sheet.imported"
            type="button"
            aria-pressed={showingOrig}
            onClick={() => {
              setOrig((current) => {
                if (!current) setFloorBox({ x: -2.4, y: -2.4, w: doc.W + 4.8, h: doc.D + 6.2 });
                return !current;
              });
            }}
          >
            Imported drawing
          </FeatureButton>
        ) : null}
        <Feature id="sheet.zoom">
          <FeatureButton feature="sheet.zoom" type="button" aria-label="Zoom in" onClick={() => zoom(0.75)}>
            +
          </FeatureButton>
          <FeatureButton feature="sheet.zoom" type="button" aria-label="Zoom out" onClick={() => zoom(1.33)}>
            −
          </FeatureButton>
        </Feature>
        <FeatureButton
          feature="sheet.fit"
          type="button"
          onClick={() => {
            if (showingOrig) setFloorBox({ x: -2.4, y: -2.4, w: doc.W + 4.8, h: doc.D + 6.2 });
            else setBox({ x: 0, y: 0, w: 420, h: 297 });
          }}
        >
          Fit
        </FeatureButton>
        <FeatureButton feature="sheet.white" type="button" aria-pressed={white} onClick={() => setWhite((current) => !current)}>
          White print
        </FeatureButton>
        {fullscreen ? null : (
        <FeatureButton feature="sheet.wide" type="button" aria-pressed={wide} onClick={onWide}>
          Full width
        </FeatureButton>
        )}
      </div>
    </>
  );
}
