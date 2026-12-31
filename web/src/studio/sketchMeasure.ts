import { polygonArea, polygonBox, polygonCentroid, type Ring } from "./roomShape";

type Pt = [number, number];

export type SketchSide = {
  a: Pt;
  b: Pt;
  metres: number;
  live: boolean;
  close: boolean;
};

export type SketchReading = {
  ring: Ring;
  sides: SketchSide[];
  live: number | null;
  area: number | null;
  width: number | null;
  depth: number | null;
  close: number | null;
};

/** Screen pixels that cover one metre at the current zoom. */
export const pixelsPerMetre = (k: number) => (k > 1e-9 ? 1 / k : 1);

/** Corners already clicked, plus the pointer while a side is being drawn. */
export function liveRing(sketch: Ring, cursor: Pt | null): Ring {
  if (!cursor || !sketch.length) return sketch;
  const last = sketch.at(-1)!;
  if (Math.hypot(cursor[0] - last[0], cursor[1] - last[1]) < 1e-6) return sketch;
  return [...sketch, cursor];
}

/** Lengths, area, and overall size of the room as it is being drawn. */
export function sketchReading(sketch: Ring, cursor: Pt | null): SketchReading {
  const ring = liveRing(sketch, cursor);
  const sides: SketchSide[] = [];
  for (let index = 1; index < ring.length; index += 1) {
    const [a, b] = [ring[index - 1], ring[index]];
    sides.push({
      a,
      b,
      metres: Math.hypot(b[0] - a[0], b[1] - a[1]),
      live: Boolean(cursor) && index === ring.length - 1,
      close: false,
    });
  }
  let close: number | null = null;
  if (ring.length >= 3) {
    const [a, b] = [ring.at(-1)!, ring[0]];
    close = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (close >= 0.08) sides.push({ a, b, metres: close, live: false, close: true });
  }
  const box = ring.length >= 2 ? polygonBox(ring) : null;
  return {
    ring,
    sides,
    live: sides.find((side) => side.live)?.metres ?? null,
    area: ring.length >= 3 ? polygonArea(ring) : null,
    width: box ? box.w : null,
    depth: box ? box.d : null,
    close,
  };
}

/** Metres at a fitted view; millimetres once the plan is zoomed in like a ruler. */
export function formatLength(metres: number, k: number) {
  if (pixelsPerMetre(k) >= 90) return `${Math.round(metres * 1000).toLocaleString("en-IN")} mm`;
  const decimals = pixelsPerMetre(k) >= 40 || metres < 10 ? 2 : 1;
  return `${metres.toFixed(decimals)} m`;
}

export function formatArea(area: number, k: number) {
  return `${area.toFixed(pixelsPerMetre(k) >= 40 ? 2 : 1)} m²`;
}

export function formatSize(width: number, depth: number, k: number) {
  return `${formatLength(width, k)} × ${formatLength(depth, k)}`;
}

export function zoomHint(k: number) {
  const ppm = pixelsPerMetre(k);
  if (ppm >= 90) return "Ruler view · millimetres";
  if (ppm >= 40) return "Zoom in for millimetres";
  return "Metres at this zoom";
}

/** Tick spacing in metres. Zero means the side is too small on screen for a ruler. */
export function rulerStep(k: number) {
  const ppm = pixelsPerMetre(k);
  if (ppm >= 110) return 0.1;
  if (ppm >= 55) return 0.5;
  if (ppm >= 28) return 1;
  return 0;
}

export function rulerTicks(a: Pt, b: Pt, step: number) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!step || length < step * 1.2) return [];
  const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const ticks: Array<{ x: number; y: number; major: boolean }> = [];
  for (let distance = step; distance < length - step * 0.35; distance += step) {
    const metres = Math.round(distance * 1000) / 1000;
    ticks.push({
      x: a[0] + ux * distance,
      y: a[1] + uy * distance,
      major: step >= 1 || Math.abs(metres - Math.round(metres)) < 1e-6,
    });
  }
  return ticks;
}

export function sideFitsLabel(metres: number, k: number) {
  return metres * pixelsPerMetre(k) >= 36;
}

/** Mid-point of a side, shifted off the room so the length stays readable. */
export function sideLabelPoint(a: Pt, b: Pt, ring: Ring, gap: number): Pt {
  const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let [nx, ny] = [-(b[1] - a[1]), b[0] - a[0]];
  const length = Math.hypot(nx, ny) || 1;
  nx /= length;
  ny /= length;
  if (ring.length >= 3) {
    const [cx, cy] = polygonCentroid(ring);
    if ((mx - cx) * nx + (my - cy) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
  }
  return [mx + nx * gap, my + ny * gap];
}
