"use client";

import { ringText } from "./geometry";
import { polygonCentroid, type Ring } from "./roomShape";
import { formatArea, formatLength, formatSize, rulerStep, rulerTicks, sideFitsLabel, sideLabelPoint, sketchReading, zoomHint } from "./sketchMeasure";

type Pt = [number, number];

export function SketchMeasureHud({
  sketch,
  cursor,
  k,
}: {
  sketch: Ring;
  cursor: Pt | null;
  k: number;
}) {
  const reading = sketchReading(sketch, cursor);
  const live = reading.live != null ? formatLength(reading.live, k) : sketch.length ? "Move to the next corner" : "Click the first corner";
  return (
    <div className="studio-measure-hud" aria-live="polite" aria-label="Live room measurement">
      <strong>{live}</strong>
      {reading.ring.length >= 3 && reading.width != null && reading.depth != null && reading.width > 0.05 && reading.depth > 0.05 ? <span>{formatSize(reading.width, reading.depth, k)}</span> : null}
      {reading.area != null && reading.area > 0.01 ? <span>{formatArea(reading.area, k)}</span> : null}
      {reading.close != null && reading.close >= 0.08 ? <small>Close {formatLength(reading.close, k)}</small> : <small>{zoomHint(k)}</small>}
      {reading.close != null && reading.close >= 0.08 ? <small>{zoomHint(k)}</small> : null}
    </div>
  );
}

export function SketchMeasureOverlay({
  sketch,
  cursor,
  k,
  px,
}: {
  sketch: Ring;
  cursor: Pt | null;
  k: number;
  px: (count: number) => number;
}) {
  const reading = sketchReading(sketch, cursor);
  const step = rulerStep(k);
  const centre = reading.ring.length >= 3 ? polygonCentroid(reading.ring) : null;
  return (
    <g pointerEvents="none">
      <polyline points={ringText(reading.ring)} fill="#e8a44e" fillOpacity={reading.ring.length >= 3 ? 0.15 : 0} stroke="#d08a35" strokeWidth={px(2)} />
      {reading.close != null && reading.close >= 0.08 ? (
        <line x1={reading.ring.at(-1)![0]} y1={reading.ring.at(-1)![1]} x2={reading.ring[0][0]} y2={reading.ring[0][1]} stroke="#d08a35" strokeWidth={px(1.4)} strokeDasharray={`${px(6)} ${px(4)}`} />
      ) : null}
      {reading.sides.map((side, index) => {
        const [ux, uy] = [side.b[0] - side.a[0], side.b[1] - side.a[1]];
        const length = Math.hypot(ux, uy) || 1;
        const [nx, ny] = [-uy / length, ux / length];
        const ticks = side.close ? [] : rulerTicks(side.a, side.b, step);
        const label = sideFitsLabel(side.metres, k) ? sideLabelPoint(side.a, side.b, reading.ring, px(side.live ? 16 : 13)) : null;
        return (
          <g key={`${index}-${side.close ? "close" : "side"}`}>
            {ticks.map((tick, tickIndex) => {
              const reach = px(tick.major ? 7 : 4);
              return <line key={tickIndex} x1={tick.x - nx * reach} y1={tick.y - ny * reach} x2={tick.x + nx * reach} y2={tick.y + ny * reach} stroke="#8a5208" strokeWidth={px(tick.major ? 1.4 : 1)} />;
            })}
            {label ? (
              <text
                x={label[0]}
                y={label[1]}
                fontSize={px(side.live ? 13 : 11)}
                fontWeight={side.live ? 700 : 600}
                fill={side.live ? "#8a5208" : "#24323e"}
                stroke="#fff"
                strokeWidth={px(3)}
                paintOrder="stroke"
                textAnchor="middle"
                dominantBaseline="middle"
              >
                {formatLength(side.metres, k)}
              </text>
            ) : null}
          </g>
        );
      })}
      {sketch.map(([x, y], index) => (
        <circle key={index} cx={x} cy={y} r={px(index ? 4 : 7)} fill={index ? "#d08a35" : "#fff"} stroke="#d08a35" strokeWidth={px(2)} />
      ))}
      {cursor ? <circle cx={cursor[0]} cy={cursor[1]} r={px(5)} fill="#fff" stroke="#8a5208" strokeWidth={px(2)} /> : null}
      {centre && reading.area != null && reading.area > 0.2 ? (
        <text x={centre[0]} y={centre[1]} fontSize={px(14)} fontWeight={700} fill="#24323e" stroke="#fff" strokeWidth={px(3.2)} paintOrder="stroke" textAnchor="middle" dominantBaseline="middle">
          {formatArea(reading.area, k)}
        </text>
      ) : null}
    </g>
  );
}
