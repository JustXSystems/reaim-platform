"use client";

import { useRef, type PointerEvent } from "react";
import { clamp } from "./catalog";
import type { CropBox, ImportedPlan } from "./importPlan";
import { classifyLabel } from "./planLabels";

export function ImportDialog({
  plan,
  width,
  onWidth,
  onCrop,
  onRotate,
  onPage,
  onConvert,
  onBackground,
  onCancel,
}: {
  plan: ImportedPlan;
  width: number;
  onWidth: (value: number) => void;
  onCrop: (crop: CropBox) => void;
  onRotate: () => void;
  onPage: (page: number) => void;
  onConvert: () => void;
  onBackground: () => void;
  onCancel: () => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ handle: string; x: number; y: number; crop: CropBox } | null>(null);
  const [x, y, w, h] = plan.crop;
  const handle = Math.max(plan.width, plan.height) / 60;
  const depth = width >= 2 && width <= 200 ? (width * h) / Math.max(w, 1) : null;
  const ready = width >= 2 && width <= 200 && w > 8 && h > 8;
  const labels = [
    ...new Set(
      (plan.labels || [])
        .map((label) => classifyLabel(label.text))
        .filter((label) => label && (label.kind !== "other" || /open|shop|hall|desk|floor/i.test(label.name)))
        .map((label) => label!.name),
    ),
  ];
  const suggested = plan.suggestedWidth && plan.suggestedWidth >= 2 ? plan.suggestedWidth : null;

  const point = (event: PointerEvent<SVGSVGElement>) => {
    const node = svgRef.current;
    if (!node) return [0, 0] as const;
    const matrix = node.getScreenCTM();
    if (!matrix) return [0, 0] as const;
    return [(event.clientX - matrix.e) / matrix.a, (event.clientY - matrix.f) / matrix.d] as const;
  };

  return (
    <div className="studio-import" role="dialog" aria-modal="true" aria-labelledby="import-title">
      <svg
        ref={svgRef}
        className="studio-import-view"
        viewBox={`-20 -20 ${plan.width + 40} ${plan.height + 40}`}
        aria-label="Imported drawing. Drag the amber corners onto the outside corners of the floor."
        onPointerDown={(event) => {
          const handleId = (event.target as SVGElement).getAttribute("data-c");
          if (!handleId) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const [px, py] = point(event);
          drag.current = { handle: handleId, x: px, y: py, crop: [...plan.crop] };
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          const [px, py] = point(event);
          const dx = px - drag.current.x;
          const dy = py - drag.current.y;
          const [cx, cy, cw, ch] = drag.current.crop;
          if (drag.current.handle === "m") {
            onCrop([clamp(cx + dx, 0, plan.width - cw), clamp(cy + dy, 0, plan.height - ch), cw, ch]);
            return;
          }
          let left = cx;
          let top = cy;
          let right = cx + cw;
          let bottom = cy + ch;
          const index = Number(drag.current.handle);
          if (index === 0 || index === 3) left = clamp(cx + dx, 0, right - 20);
          else right = clamp(right + dx, left + 20, plan.width);
          if (index < 2) top = clamp(cy + dy, 0, bottom - 20);
          else bottom = clamp(bottom + dy, top + 20, plan.height);
          onCrop([left, top, right - left, bottom - top]);
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <image href={plan.src} width={plan.width} height={plan.height} />
        <rect data-c="m" x={x} y={y} width={w} height={h} fill="#e8a44e" fillOpacity={0.12} stroke="#c97f1f" strokeWidth={handle / 6} />
        {(
          [
            [x, y],
            [x + w, y],
            [x + w, y + h],
            [x, y + h],
          ] as const
        ).map(([cx, cy], index) => (
          <g key={index}>
            <circle data-c={String(index)} cx={cx} cy={cy} r={handle * 2.6} fill="transparent" />
            <circle cx={cx} cy={cy} r={handle} fill="#e8a44e" fillOpacity={0.75} stroke="#101722" strokeWidth={handle / 7} pointerEvents="none" />
          </g>
        ))}
      </svg>
      <div className="studio-import-side">
        <h2 id="import-title">Set the scale</h2>
        <p className="studio-muted">{plan.name}</p>
        <p>Drag the amber corners onto the outside corners of the floor. Then enter its real width.</p>
        {plan.scaleNote ? <p className="studio-muted">{plan.scaleNote}</p> : null}
        <div className="studio-import-report" aria-label="Import reading report">
          <p>
            Scale:{" "}
            <strong>
              {suggested
                ? `${suggested.toFixed(2)} m from the ${plan.scaleNote ? "catalog or title block" : "title block"}`
                : "type the floor width"}
            </strong>
            {plan.suggestedDepth ? ` · depth ${plan.suggestedDepth.toFixed(2)} m` : ""}
          </p>
          <p>{plan.cropLocked ? "Crop locked onto the floor plate." : "Crop is using the sheet bounds. Check the amber corners."}</p>
          <p>{labels.length ? `Labels: ${labels.join(", ")}` : "No room labels were read from this sheet."}</p>
          {plan.unread ? <p className="studio-import-warn">This sheet looks unread. Confirm the crop and width before converting.</p> : null}
          {plan.cad && !plan.cad.shell ? (
            <p className="studio-import-warn">
              No closed building outline was found in this drawing. Check that the floor plan is in model space, that its wall layers are switched on, and that linked drawings (xrefs) are bound into the file.
            </p>
          ) : null}
          {plan.cad?.shell?.issues.filter((issue) => /^(?:The layer names in this file|This file holds)/.test(issue)).map((issue) => (
            <p key={issue} className="studio-import-warn">
              {issue}
            </p>
          ))}
        </div>
        {plan.pages > 1 ? (
          <label>
            PDF page
            <select aria-label="PDF page" value={plan.page} onChange={(event) => onPage(Number(event.target.value))}>
              {Array.from({ length: plan.pages }, (_, index) => (
                <option key={index + 1} value={index + 1}>
                  Page {index + 1}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label>
          Real floor width, m
          <input type="number" min={2} max={200} step={0.01} value={width} onChange={(event) => onWidth(Number(event.target.value))} />
        </label>
        <p>
          Floor depth: <strong>{depth ? `${depth.toFixed(2)} m` : "enter a width"}</strong>
          {plan.catalogDepth ? ` · catalog ${plan.catalogDepth.toFixed(2)} m` : ""}
        </p>
        <button type="button" onClick={onRotate}>
          Rotate 90°
        </button>
        <button type="button" className="studio-go" disabled={!ready} onClick={onConvert}>
          Convert to 2D and 3D
        </button>
        <button type="button" disabled={!ready} onClick={onBackground}>
          Use as background
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
