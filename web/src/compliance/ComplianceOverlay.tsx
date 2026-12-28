"use client";

import { rect } from "@/studio/geometry";
import type { LayoutDoc } from "@/studio/types";
import { inward } from "./context";
import { STATUS_COLORS } from "./present";
import type { CoreArea, ExitPoint, RuleResult } from "./types";

export type ComplianceLayer = {
  exits: ExitPoint[];
  core: CoreArea[];
  focus: RuleResult | null;
  issues: RuleResult[];
};

export function ComplianceOverlay({ doc, layer }: { doc: LayoutDoc; layer: ComplianceLayer }) {
  const scale = Math.max(0.7, Math.min(2.2, Math.max(doc.W, doc.D) / 30));
  const shown = layer.focus ? [layer.focus] : layer.issues;
  const boxes = new Map(doc.ents.map((entity) => [entity.id, entity]));
  return (
    <g className="compliance-overlay" pointerEvents="none">
      {layer.core.map((area) => (
        <g key={area.id}>
          <rect x={area.x} y={area.y} width={area.w} height={area.d} fill="#5b6878" fillOpacity={0.35} stroke="#3f4d5b" strokeWidth={0.08 * scale} strokeDasharray={`${0.3 * scale} ${0.2 * scale}`} />
          <text x={area.x + area.w / 2} y={area.y + area.d / 2} fontSize={0.4 * scale} textAnchor="middle" dominantBaseline="middle" fill="#101722">
            {area.kind}
          </text>
        </g>
      ))}
      {shown.map((result) => {
        const color = STATUS_COLORS[result.status];
        return (
          <g key={result.topic} data-highlight={result.topic}>
            {result.entityIds.map((id) => {
              const entity = boxes.get(id);
              if (!entity) return null;
              const box = rect(entity);
              return <rect key={id} x={box.x} y={box.y} width={box.w} height={box.d} fill={color} fillOpacity={0.18} stroke={color} strokeWidth={0.12 * scale} />;
            })}
            {layer.focus
              ? result.geometry.map((mark, index) => {
                  if (mark.kind === "rect") {
                    return <rect key={index} x={mark.rect.x} y={mark.rect.y} width={mark.rect.w} height={mark.rect.d} fill={color} fillOpacity={0.2} stroke={color} strokeWidth={0.1 * scale} />;
                  }
                  if (mark.kind === "path") {
                    return (
                      <polyline
                        key={index}
                        points={mark.points.map(([x, y]) => `${x},${y}`).join(" ")}
                        fill="none"
                        stroke={color}
                        strokeWidth={0.22 * scale}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={`${0.5 * scale} ${0.3 * scale}`}
                      />
                    );
                  }
                  return <circle key={index} cx={mark.x} cy={mark.y} r={mark.r ?? 0.8} fill={color} fillOpacity={0.2} stroke={color} strokeWidth={0.1 * scale} />;
                })
              : null}
          </g>
        );
      })}
      {layer.exits.map((exit, index) => {
        const [ix, iy] = inward(exit, doc.W, doc.D);
        const half = exit.width / 2;
        const [ax, ay] = ix ? [0, half] : [half, 0];
        const lx = exit.x + ix * 0.9 * scale;
        const ly = exit.y + iy * 0.9 * scale + (ix || iy ? 0 : -0.8 * scale);
        return (
          <g key={exit.id} data-exit={exit.id}>
            <line x1={exit.x - ax} y1={exit.y - ay} x2={exit.x + ax} y2={exit.y + ay} stroke="#1f8a5b" strokeWidth={0.3 * scale} strokeLinecap="round" strokeDasharray={exit.assumed ? `${0.25 * scale} ${0.2 * scale}` : undefined} />
            <rect x={lx - 0.75 * scale} y={ly - 0.3 * scale} width={1.5 * scale} height={0.6 * scale} rx={0.12 * scale} fill="#1f8a5b" fillOpacity={exit.assumed ? 0.75 : 1} />
            <text x={lx} y={ly} fontSize={0.36 * scale} fontWeight={700} textAnchor="middle" dominantBaseline="central" fill="#fff">
              EXIT {index + 1}
            </text>
          </g>
        );
      })}
    </g>
  );
}
