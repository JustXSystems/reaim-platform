import { countFixtures, FIXTURE_KINDS, fixtureForBlock } from "./fixtures";
import { classifyLabel } from "./planLabels";
import { buildShell } from "./cadShell";
import { inferLayers, inferUnit } from "./cadInfer";
import { moveCadModel, type CadModel } from "./cadModel";
import { pointInPolygon, polygonArea, polygonPerimeter } from "./roomShape";
import { paintShell } from "./shellDraw";

export type Point = [number, number];
export type CadArc = { x: number; y: number; r: number };
export type CadPath = Point[] & { wl?: boolean; layer?: string; kind?: "wall" | "open" | "fine"; arc?: CadArc; group?: number };
export type CadLabel = [Point, number, string, string] & { rotation?: number; width?: number; attachment?: number; layer?: string };
export type CadSymbol = [Point, string];
/**
 * Outline of one block that matters to the building: a sanitary fixture or a glass door set.
 * A seat is one point. It shows that whatever it stands around is a table and not a wall.
 */
export type CadFitting = { kind: "fixture" | "glassdoor" | "seat"; name: string | null; points: Point[] };
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Vertex = [number, number, number];

export const CAD_UNITS: Record<number, number> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 };

const WALL_LAYER = /wall|partition|partn|prtn|part[-_ ]?gyp|shell|brick|masonry|col(?:umn)?|existing|(?:^|[-_ .])(?:part|mur[os]?|muros|wand|w(?:ä|ae)nde|pared(?:es)?|parede|tabique|cloison)(?:$|[-_ .])/i;
const WALL_SKIP = /hatch|patt|text|name|tag|dim|area|furn|light|speaker|cctv|camera|smoke|(?:^|[-_ .])pa$/i;
const PRIMARY_WALL = /(?:^|[-_$])A-WALL(?:$|[-_./])|(?:^|[-_])WALL(?:$|[-_./0-9])/i;
const OCCUPY_LAYER = /wall|door|partn|prtn|part-gyp|partition|glaz|col(?:umn)?|existing/i;
const OCCUPY_SKIP = /hatch|patt|legend|detail|furn|text|name|tag|dim|area|light/i;
const OPEN_LAYER = /door|glaz|glass/i;
const CLUTTER_LAYER =
  /light|lite|sprinkl|hvac|vrf|elect|cable|legend|ceil|grid|detector|speaker|furn|busbar|power.?point|switch.?board|patt|hatch|detail|finish|schedule|coding|door type|title|railing|ovhd|anno|note|^symbol$|^dim$|^ll$|plant|human|char|signage|plnt|wks|elev/i;

/** Drawings bound into another file carry its name in front, such as `FURNITURE PLAN$0$WALL`. Only the last part is the layer. */
export const ownName = (name: string) => name.split(/\$\d+\$|\|/).pop()!;

/** Remembers the answer for each layer, because a large drawing asks about the same few names millions of times. */
function perLayer(test: (name: string) => boolean) {
  const known = new Map<string, boolean>();
  return (name: string) => {
    let answer = known.get(name);
    if (answer === undefined) known.set(name, (answer = test(name)));
    return answer;
  };
}

export const isClutterLayer = perLayer((name) => CLUTTER_LAYER.test(ownName(name)));

export const isStairLayer = perLayer((name) => /stair|(?:^|[-_ ])strs?(?:$|[-_ ])|treppe|escalera|escalier/i.test(ownName(name)) && !/text|dim|anno|rail/i.test(ownName(name)));

export const isWallLayer = perLayer((name) => {
  const own = ownName(name);
  return WALL_LAYER.test(own) && !WALL_SKIP.test(own) && !isClutterLayer(own);
});

export function isWallHatchLayer(name: string) {
  const own = ownName(name);
  return (/glaz|glass|hatch|struct|rcc|concrete/i.test(own) || WALL_LAYER.test(own)) && !/furn|plnt|equip|title|text/i.test(own) && !isClutterLayer(own);
}

export const isOccupyLayer = perLayer((name) => {
  const own = ownName(name);
  return OCCUPY_LAYER.test(own) && !OCCUPY_SKIP.test(own) && !isClutterLayer(own);
});

export const isOpenLayer = perLayer((name) => OPEN_LAYER.test(ownName(name)) && !isClutterLayer(name));

export const isDoorLayer = perLayer((name) => /door/i.test(ownName(name)) && !isClutterLayer(name));

export function isSanitaryLayer(name: string) {
  return /sanit|plumb|toilet|urinal|basin|(?:^|[-_ ])wc(?:$|[-_ ])/i.test(name) && !/text|dim|anno/i.test(name);
}

/** Pairs each hatch boundary with the islands cut out of it. */
export function nestRings(rings: Point[][]) {
  const sorted = rings.map((ring) => ({ ring, area: polygonArea(ring), holes: [] as Point[][] })).filter((item) => item.area > 0).sort((left, right) => right.area - left.area);
  const outer: typeof sorted = [];
  for (const item of sorted) {
    const host = outer.find((other) => item.ring.every((point) => pointInPolygon(point, other.ring, Math.sqrt(other.area) * 1e-3)));
    if (!host) outer.push(item);
    else if (item.area < host.area * 0.98) host.holes.push(item.ring);
  }
  return outer.map(({ ring, holes }) => ({ ring, holes }));
}

export function cadLabelCenter(label: CadLabel): Point {
  const [point, height, text] = label;
  const size = Math.max(height, 1e-6);
  const width = label.width && label.width > 0 ? label.width : Math.min(Math.max(text.length, 1), 28) * size * 0.62;
  const span = Math.max(size, size * 1.15);
  const attachment = label.attachment ?? 1;
  const localX = attachment === 2 || attachment === 5 || attachment === 8 ? 0 : attachment === 3 || attachment === 6 || attachment === 9 ? -width / 2 : width / 2;
  const localY = attachment <= 3 ? -span / 2 : attachment <= 6 ? 0 : span / 2;
  let rotation = label.rotation ?? 0;
  if (Math.abs(rotation) > Math.PI * 2) rotation = (rotation * Math.PI) / 180;
  const cosine = Math.cos(rotation);
  const sine = Math.sin(rotation);
  return [point[0] + localX * cosine - localY * sine, point[1] + localX * sine + localY * cosine];
}

export function cleanCadText(text: string) {
  return text
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
    // A capital P starts a new line. A small p sets the paragraph and carries its settings up to the semicolon.
    .replace(/\\[PXN~]/g, " ")
    .replace(/\\S([^;]*);/g, (_, stacked: string) => stacked.replace(/[\^#]/g, "/"))
    .replace(/\\[LlOoKk]/g, "")
    .replace(/\\[A-Za-z][^;\\]*;/g, "")
    .replace(/\\([\\{}])/g, "$1")
    .replace(/%%[uok]/gi, "")
    .replace(/%%c/gi, "\u00d8")
    .replace(/%%d/gi, "\u00b0")
    .replace(/%%p/gi, "\u00b1")
    .replace(/(?:^|[\s{;])(?:\\)?p?[it]-?\d+(?:\.\d+)?;/gi, " ")
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

/** `unknown` marks a fill whose layer name does not say what it is. */
export type CadHatchRing = { layer: string; ring: Point[]; holes?: Point[][]; solid?: boolean; unknown?: boolean };

type HatchEdge = {
  type?: number;
  start?: { x: number; y: number };
  end?: { x: number; y: number };
  center?: { x: number; y: number };
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  isCCW?: number | boolean;
  lengthOfMinorAxis?: number;
  controlPoints?: Array<{ x: number; y: number }>;
  fitDatum?: Array<{ x: number; y: number }>;
};

type HatchPath = {
  edges?: HatchEdge[];
  vertices?: Array<{ x: number; y: number; bulge?: number }>;
  isClosed?: number | boolean;
};

export function hatchRings(boundaryPaths: HatchPath[] | undefined): Point[][] {
  const rings: Point[][] = [];
  for (const path of boundaryPaths ?? []) {
    const ring: Point[] = [];
    if (path.vertices?.length) {
      const vertices: Vertex[] = path.vertices.map((vertex) => [vertex.x, vertex.y, vertex.bulge ?? 0]);
      ring.push(...pathFrom(vertices, path.isClosed !== 0 && path.isClosed !== false));
    } else {
      const runs = (path.edges ?? []).map(hatchEdge).filter((run) => run.length > 1);
      runs.forEach((run, index) => {
        // Edges may be stored back to front, so follow whichever end continues the loop.
        const gap = (point: Point, other: Point) => Math.hypot(point[0] - other[0], point[1] - other[1]);
        const [first, last] = [run[0], run[run.length - 1]];
        const at = ring[ring.length - 1];
        const next = runs[index + 1];
        const flip = at ? gap(at, last) < gap(at, first) : next ? Math.min(gap(first, next[0]), gap(first, next[next.length - 1])) < Math.min(gap(last, next[0]), gap(last, next[next.length - 1])) : false;
        const points = flip ? [...run].reverse() : run;
        ring.push(...(at && gap(at, points[0]) < 1e-6 ? points.slice(1) : points));
      });
    }
    if (ring.length >= 3) {
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 1e-6) ring.push([first[0], first[1]]);
      rings.push(ring);
    }
  }
  return rings;
}

function hatchEdge(edge: HatchEdge): Point[] {
  const angles = edge.startAngle != null && edge.endAngle != null;
  if ((edge.type === 2 || edge.type === 3) && edge.center && angles) {
    // CAD stores clockwise boundary arcs with mirrored angles.
    const turn = edge.isCCW === 0 || edge.isCCW === false ? -1 : 1;
    let sweep = edge.endAngle! - edge.startAngle!;
    while (sweep <= 1e-9) sweep += Math.PI * 2;
    while (sweep > Math.PI * 2 + 1e-9) sweep -= Math.PI * 2;
    const steps = Math.max(8, Math.ceil(sweep / 0.16));
    const at = (step: number) => turn * (edge.startAngle! + (sweep * step) / steps);
    const { x, y } = edge.center;
    if (edge.type === 2) {
      const radius = edge.radius ?? 0;
      return Array.from({ length: steps + 1 }, (_, step) => [x + radius * Math.cos(at(step)), y + radius * Math.sin(at(step))] as Point);
    }
    const [mx, my] = [edge.end?.x ?? 0, edge.end?.y ?? 0];
    const major = Math.hypot(mx, my);
    const ratio = (edge.lengthOfMinorAxis ?? 1) > 1 ? edge.lengthOfMinorAxis! / (major || 1) : (edge.lengthOfMinorAxis ?? 1);
    return Array.from({ length: steps + 1 }, (_, step) => {
      const [c, s] = [Math.cos(at(step)), Math.sin(at(step)) * ratio];
      return [x + mx * c - my * s, y + my * c + mx * s] as Point;
    });
  }
  if (edge.type === 4) return ((edge.fitDatum?.length ? edge.fitDatum : edge.controlPoints) ?? []).map((point) => [point.x, point.y] as Point);
  return edge.start && edge.end ? [[edge.start.x, edge.start.y], [edge.end.x, edge.end.y]] : [];
}

export function pathFrom(vertices: Vertex[], closed: boolean): Point[] {
  if (vertices.length < 2) return [];
  const points: Point[] = [[vertices[0][0], vertices[0][1]]];
  const last = vertices.length + (closed ? 1 : 0);
  for (let index = 1; index < last; index += 1) {
    const start = vertices[index - 1];
    const end = vertices[index % vertices.length];
    points.push(...bulgePoints(start, end));
  }
  return points;
}

export function arcPoints(cx: number, cy: number, radius: number, start: number, end: number, radians: boolean): Point[] {
  let from = start;
  let to = end;
  if (!radians) {
    from = (start * Math.PI) / 180;
    to = (end * Math.PI) / 180;
  }
  if (to <= from) to += Math.PI * 2;
  return Array.from({ length: 33 }, (_, step) => {
    const angle = from + ((to - from) * step) / 32;
    return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)] as Point;
  });
}

function bulgePoints(start: Vertex, end: Vertex): Point[] {
  const bulge = start[2];
  if (!bulge) return [[end[0], end[1]]];
  const theta = 4 * Math.atan(bulge);
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = Math.hypot(dx, dy);
  if (!length) return [[end[0], end[1]]];
  const offset = (1 - bulge * bulge) / (4 * bulge);
  const cx = (start[0] + end[0]) / 2 - dy * offset;
  const cy = (start[1] + end[1]) / 2 + dx * offset;
  const angle = Math.atan2(start[1] - cy, start[0] - cx);
  const radius = Math.hypot(start[0] - cx, start[1] - cy);
  return Array.from({ length: 12 }, (_, index) => [
    cx + radius * Math.cos(angle + (theta * (index + 1)) / 12),
    cy + radius * Math.sin(angle + (theta * (index + 1)) / 12),
  ]);
}

/** A white sheet. Large drawings are read in a worker, which has no page to make a canvas from. */
function blank(width: number, height: number) {
  const [w, h] = [Math.max(1, Math.round(width)), Math.max(1, Math.round(height))];
  const canvas = typeof document === "undefined" ? (new OffscreenCanvas(w, h) as unknown as HTMLCanvasElement) : document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, w, h);
  return canvas;
}

function percentile(sorted: ArrayLike<number>, share: number) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * share)))];
}

export function spanOf(points: Point[]): Box | null {
  if (!points.length) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}

function plateBox(points: Point[]): Box | null {
  const full = spanOf(points);
  if (!full || points.length < 8) return full;
  const xs = points.map((point) => point[0]).sort((left, right) => left - right);
  const ys = points.map((point) => point[1]).sort((left, right) => left - right);
  const core = {
    x0: percentile(xs, 0.02),
    y0: percentile(ys, 0.02),
    x1: percentile(xs, 0.98),
    y1: percentile(ys, 0.98),
  };
  const padX = Math.max((core.x1 - core.x0) * 0.04, 0.001);
  const padY = Math.max((core.y1 - core.y0) * 0.04, 0.001);
  const inliers = points.filter(
    ([x, y]) => x >= core.x0 - padX && x <= core.x1 + padX && y >= core.y0 - padY && y <= core.y1 + padY,
  );
  const boxed = spanOf(inliers.length >= 8 ? inliers : points) ?? core;
  const fullW = full.x1 - full.x0;
  const fullH = full.y1 - full.y0;
  const boxW = Math.max(boxed.x1 - boxed.x0, 0.001);
  const boxH = Math.max(boxed.y1 - boxed.y0, 0.001);
  if (fullW <= boxW * 1.18 && fullH <= boxH * 1.18) return full;
  return boxed;
}

function overlaps(path: CadPath, box: Box, pad: number) {
  return path.some(([x, y]) => x >= box.x0 - pad && x <= box.x1 + pad && y >= box.y0 - pad && y <= box.y1 + pad);
}

function clusterPoints(points: Point[], join: number) {
  const used = new Set<number>();
  const clusters: Point[][] = [];
  for (let index = 0; index < points.length; index += 1) {
    if (used.has(index)) continue;
    const stack = [index];
    const cluster = [points[index]];
    used.add(index);
    while (stack.length) {
      const current = stack.pop()!;
      for (let other = 0; other < points.length; other += 1) {
        if (used.has(other)) continue;
        if (Math.hypot(points[current][0] - points[other][0], points[current][1] - points[other][1]) > join) continue;
        used.add(other);
        stack.push(other);
        cluster.push(points[other]);
      }
    }
    clusters.push(cluster);
  }
  return clusters.sort((left, right) => right.length - left.length);
}

function occupyRun(points: Point[], seed: Box, metre: number): Box | null {
  if (points.length < 8) return spanOf(points);
  const bin = Math.max(metre, 0.001);
  const counts = new Map<number, number>();
  for (const [x] of points) {
    const key = Math.floor(x / bin);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let peak = 1;
  for (const count of counts.values()) peak = Math.max(peak, count);
  const dense = [...counts.entries()]
    .filter(([, count]) => count >= Math.max(4, peak * 0.02))
    .map(([key]) => key)
    .sort((left, right) => left - right);
  const reach = spanOf(points)!;
  const spanBins = Math.max(1, Math.ceil((reach.x1 - reach.x0) / bin));
  if (!dense.length || dense.length <= 6 || dense.length < spanBins * 0.28) return spanOf(points);
  const runs: Array<{ x0: number; x1: number; n: number }> = [];
  let start = dense[0];
  let prev = dense[0];
  let n = counts.get(dense[0]) ?? 0;
  for (let index = 1; index < dense.length; index += 1) {
    if (dense[index] - prev <= 3) {
      prev = dense[index];
      n += counts.get(dense[index]) ?? 0;
      continue;
    }
    runs.push({ x0: start * bin, x1: (prev + 1) * bin, n });
    start = prev = dense[index];
    n = counts.get(dense[index]) ?? 0;
  }
  runs.push({ x0: start * bin, x1: (prev + 1) * bin, n });
  const overlapping = runs.filter((run) => run.x1 >= seed.x0 - bin * 2 && run.x0 <= seed.x1 + bin * 2);
  const chosen = (overlapping.length ? overlapping : runs).sort((left, right) => right.n - left.n)[0];
  const kept = points.filter(([x]) => x >= chosen.x0 - bin && x <= chosen.x1 + bin);
  return spanOf(kept.length >= 8 ? kept : points);
}

function pathSpan(path: CadPath) {
  return spanOf(path);
}

function pathsNearSeed(paths: CadPath[], seed: Box, padX: number) {
  return paths.filter((path) => {
    const box = pathSpan(path);
    return Boolean(box && box.x1 >= seed.x0 - padX && box.x0 <= seed.x1 + padX);
  });
}

function inside(point: Point, box: Box, pad: number) {
  return point[0] >= box.x0 - pad && point[0] <= box.x1 + pad && point[1] >= box.y0 - pad && point[1] <= box.y1 + pad;
}

function unionBox(left: Box, right: Box): Box {
  return {
    x0: Math.min(left.x0, right.x0),
    y0: Math.min(left.y0, right.y0),
    x1: Math.max(left.x1, right.x1),
    y1: Math.max(left.y1, right.y1),
  };
}

function covers(inner: Box, outer: Box, share: number) {
  return inner.x1 - inner.x0 >= (outer.x1 - outer.x0) * share && inner.y1 - inner.y0 >= (outer.y1 - outer.y0) * share;
}

function floorPlate(wallPaths: CadPath[], occupyPaths: CadPath[], seeds: Point[], metre: number): Box | null {
  const wallPoints = wallPaths.flatMap((path) => path);
  const structural = wallPoints.length >= 8 ? plateBox(wallPoints) : spanOf(wallPoints);
  const onPlate = structural ? seeds.filter((point) => inside(point, structural, 8 * metre)) : seeds;
  const used = onPlate.length ? onPlate : seeds;
  if (used.length) {
    const join = Math.max(12 * metre, structural ? Math.max(structural.x1 - structural.x0, structural.y1 - structural.y0) * 0.28 : 12 * metre);
    const main = clusterPoints(used, join)[0];
    const seed = spanOf(main);
    if (seed) {
      const padX = Math.max(12 * metre, (seed.x1 - seed.x0) * 0.2);
      const nearby = pathsNearSeed(wallPaths, seed, padX).flatMap((path) => path);
      const band = spanOf(nearby.length >= 4 ? nearby : main) ?? seed;
      const yPad = 4 * metre;
      const occupy = occupyPaths
        .filter((path) => {
          const box = pathSpan(path);
          return Boolean(box && box.y1 >= band.y0 - yPad && box.y0 <= band.y1 + yPad);
        })
        .flatMap((path) => path);
      const run = occupyRun(occupy.length >= 4 ? occupy : nearby, seed, metre);
      if (run && run.x1 - run.x0 >= 2 * metre && run.y1 - run.y0 >= 2 * metre) {
        if (structural && covers(seed, structural, 0.62) && !covers(run, structural, 0.88)) return unionBox(run, structural);
        return run;
      }
    }
  }
  return structural ?? (wallPoints.length >= 8 ? plateBox(wallPoints) : spanOf(wallPoints));
}

/**
 * Finds the floor plan on a sheet that may also hold elevations, details, or plans of other floors.
 * Walls that stand within a few metres of each other belong together, and the group with the most walls and room names wins.
 */
function mainPlan(paths: CadPath[], seeds: Point[], metre: number): { box: Box; others: number } | null {
  const size = 2 * metre;
  const reach = (path: CadPath) => {
    const box = spanOf(path)!;
    return Math.max(box.x1 - box.x0, box.y1 - box.y0);
  };
  const cells = new Map<string, { x: number; y: number; length: number; box: Box }>();
  for (const path of paths) {
    for (let index = 1; index < path.length; index += 1) {
      const [a, b] = [path[index - 1], path[index]];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // Symbols and hatching are made of tiny strokes. Curved walls are too, but they come as one long path.
      if (length < 0.5 * metre && (path.length < 12 || reach(path) < 2 * metre)) continue;
      if (length > 500 * metre) continue;
      const steps = Math.max(1, Math.ceil(length / (size / 2)));
      for (let step = 0; step < steps; step += 1) {
        const part = (at: number): Point => [a[0] + ((b[0] - a[0]) * at) / steps, a[1] + ((b[1] - a[1]) * at) / steps];
        const piece = spanOf([part(step), part(step + 1)])!;
        const [x, y] = [Math.floor(part(step + 0.5)[0] / size), Math.floor(part(step + 0.5)[1] / size)];
        const cell = cells.get(`${x}:${y}`);
        if (cell) {
          cell.length += length / steps;
          cell.box = unionBox(cell.box, piece);
        } else cells.set(`${x}:${y}`, { x, y, length: length / steps, box: piece });
      }
    }
  }
  const groups: Array<{ box: Box; score: number }> = [];
  const seen = new Set<string>();
  for (const [key, first] of cells) {
    if (seen.has(key)) continue;
    seen.add(key);
    const stack = [first];
    const group = { box: first.box, score: 0 };
    while (stack.length) {
      const cell = stack.pop()!;
      group.box = unionBox(group.box, cell.box);
      group.score += cell.length / metre;
      for (let dx = -3; dx <= 3; dx += 1) {
        for (let dy = -3; dy <= 3; dy += 1) {
          const next = `${cell.x + dx}:${cell.y + dy}`;
          if (seen.has(next) || !cells.has(next)) continue;
          seen.add(next);
          stack.push(cells.get(next)!);
        }
      }
    }
    group.score += 8 * seeds.filter((point) => inside(point, group.box, 0)).length;
    groups.push(group);
  }
  groups.sort((left, right) => right.score - left.score);
  const [best] = groups;
  if (!best || best.box.x1 - best.box.x0 < 2 * metre || best.box.y1 - best.box.y0 < 2 * metre) return null;
  return { box: best.box, others: groups.filter((group) => group !== best && group.score > best.score * 0.25).length };
}

function plateSource(wallPaths: CadPath[]) {
  const primary = wallPaths.filter((path) => PRIMARY_WALL.test(path.layer || ""));
  if (primary.length < 4) return wallPaths;
  const primaryBox = spanOf(primary.flatMap((path) => path));
  const allBox = spanOf(wallPaths.flatMap((path) => path));
  if (primaryBox && allBox && covers(primaryBox, allBox, 0.85)) return primary;
  return wallPaths;
}

function strokeKind(path: CadPath): "wall" | "open" | "fine" {
  if (path.kind) return path.kind;
  if (path.wl) return "wall";
  if (isOpenLayer(path.layer || "")) return "open";
  return "fine";
}

/** The size of the drawing without the few stray items that often sit far away from it. */
function coreSpan(paths: CadPath[]) {
  const along = (axis: 0 | 1) => {
    const sorted = new Float64Array(paths.length * 2);
    paths.forEach((path, index) => sorted.set([path[0][axis], path[path.length - 1][axis]], index * 2));
    sorted.sort();
    return percentile(sorted, 0.95) - percentile(sorted, 0.05);
  };
  return Math.max(along(0), along(1), 0.001);
}

type Assembled = ReturnType<typeof assembleOnce>;

/** How much of a building a reading explains: its floor, and the printed rooms found inside it. */
function readingScore({ cad: { shell } }: Assembled) {
  return shell ? (shell.gross * (1 + shell.rooms.filter((room) => room.printed).length)) / shell.outline.length : 0;
}

/** Reads a drawing by its layer names first, then by the shape of its lines when the names do not lead to a building. */
export function assembleCadDrawing(paths: CadPath[], labels: CadLabel[], symbols: CadSymbol[], unit: number, hatches: CadHatchRing[] = [], fittings: CadFitting[] = []) {
  const { paint, ...drawing } = bestReading(paths, labels, symbols, unit, hatches, fittings);
  return { ...drawing, canvas: paint() };
}

function bestReading(paths: CadPath[], labels: CadLabel[], symbols: CadSymbol[], unit: number, hatches: CadHatchRing[], fittings: CadFitting[]): Assembled {
  if (!paths.length) {
    throw new Error("No lines were found in this drawing. Export the plan view from model space and import it again.");
  }
  const unitScale = inferUnit(paths, coreSpan(paths), CAD_UNITS[unit]);
  const metre = 1 / unitScale;
  const named = assembleOnce(paths, labels, symbols, unitScale, hatches.filter((hatch) => !hatch.unknown), fittings);
  const walls = paths.reduce((sum, path) => sum + (path.wl ? path.slice(1).reduce((length, point, index) => length + Math.hypot(point[0] - path[index][0], point[1] - path[index][1]), 0) : 0), 0);
  if (named.cad.shell && named.cad.shell.outline.length < 3 && walls > 20 * metre) return named;
  let shaped = named;
  for (const found of inferLayers(paths, hatches, metre)) {
    const next = assembleOnce(found.paths, labels, symbols, unitScale, found.hatches, fittings);
    if (readingScore(next) > readingScore(shaped)) shaped = next;
  }
  if (shaped === named) return named;
  shaped.cad.shell!.issues.unshift("The layer names in this file do not say which lines are walls, so walls and doors were recognised by their shape. Check them against the drawing.");
  return shaped;
}

function assembleOnce(paths: CadPath[], labels: CadLabel[], symbols: CadSymbol[], unitScale: number, hatches: CadHatchRing[], fittings: CadFitting[]) {
  const wallPaths = paths.filter((path) => path.wl);
  const occupyPaths = paths.filter((path) => isOccupyLayer(path.layer || ""));
  const metre = 1 / Math.max(unitScale, 1e-9);
  const seeds = labels
    .filter(([, , label]) => {
      const found = label.length <= 36 ? classifyLabel(label) : null;
      return Boolean(found && found.kind !== "other");
    })
    .map(([point]) => point);
  const source = plateSource(wallPaths);
  const plan = mainPlan(paths.filter((path) => path.wl || path.kind === "open"), seeds, metre);
  const plate =
    plan?.box ??
    floorPlate(source.length ? source : wallPaths, occupyPaths.length >= 4 ? occupyPaths : source, seeds, metre) ??
    plateBox(paths.flatMap((path) => [path[0], path[path.length - 1]])) ??
    spanOf(paths.flatMap((path) => path))!;
  const x0 = plate.x0;
  const y0 = plate.y0;
  const x1 = plate.x1;
  const y1 = plate.y1;
  const width = Math.max(x1 - x0, 0.001);
  const height = Math.max(y1 - y0, 0.001);
  const pad = Math.max(width, height) * 0.03;
  const drawn = paths.filter((path) => overlaps(path, plate, pad));
  const visible = drawn.length ? drawn : paths;
  const scale = 3000 / Math.max(width, height, 0.001);
  const project = ([x, y]: Point): Point => [36 + (x - x0) * scale, 36 + (y1 - y) * scale];
  // Walls can run the whole length of a building, so a floor finish is told apart by its thickness and not its reach.
  const solids = hatches.filter((hatch) => {
    if (!isWallHatchLayer(hatch.layer) || hatch.ring.length < 3 || !overlaps(hatch.ring as CadPath, plate, pad)) return false;
    const box = spanOf(hatch.ring)!;
    if (box.x1 - box.x0 <= width * 0.45 && box.y1 - box.y0 <= height * 0.45) return true;
    const rings = [hatch.ring, ...(hatch.holes ?? [])];
    const area = polygonArea(hatch.ring) - rings.slice(1).reduce((sum, hole) => sum + polygonArea(hole), 0);
    return (2 * area) / Math.max(rings.reduce((sum, ring) => sum + polygonPerimeter(ring), 0), 1e-9) < 0.8 * metre;
  });
  const plateLabels = labels.filter(([point]) => inside(point, plate, pad));
  const plateSymbols = symbols.filter(([point]) => inside(point, plate, pad));
  /** The sheet as drawn. It takes seconds on a large file, so it is only painted when no structure was recognised. */
  const paintSheet = () => {
    const canvas = blank(width * scale + 72, height * scale + 72);
    const context = canvas.getContext("2d")!;
    const wallWidth = Math.max(5.2, (0.14 * scale) / unitScale);
    const openWidth = Math.max(2.4, wallWidth * 0.42);
    context.lineCap = "square";
    context.lineJoin = "miter";
    context.fillStyle = "#101722";
    for (const hatch of solids) {
      context.beginPath();
      for (const ring of [hatch.ring, ...(hatch.holes ?? [])]) {
        ring.forEach((point, index) => {
          const [px, py] = project(point);
          if (index) context.lineTo(px, py);
          else context.moveTo(px, py);
        });
        context.closePath();
      }
      context.fill("evenodd");
    }
    for (const kind of ["fine", "open", "wall"] as const) {
      context.strokeStyle = kind === "fine" ? "#5b6570" : "#101722";
      context.lineWidth = kind === "wall" ? wallWidth : kind === "open" ? openWidth : 1.15;
      context.beginPath();
      let pending = 0;
      for (const path of visible) {
        if (strokeKind(path) !== kind) continue;
        path.forEach((point, index) => {
          const [px, py] = project(point);
          if (index) context.lineTo(px, py);
          else context.moveTo(px, py);
        });
        // One stroke through a very long path is far slower than the same lines in several strokes.
        if ((pending += 1) % 5000) continue;
        context.stroke();
        context.beginPath();
      }
      context.stroke();
    }
    context.fillStyle = "#101722";
    for (const [point, size, label, kind] of plateLabels) {
      const found = classifyLabel(label);
      if (!found || (found.kind === "other" && !found.wall)) continue;
      const pixels = size * scale;
      if (pixels <= 4 || pixels >= 220) continue;
      context.font = `${Math.max(11, pixels * 1.15)}px sans-serif`;
      const [x, y] = project(point);
      context.fillText(label, x, y + (kind === "MTEXT" ? pixels : 0));
    }
    return canvas;
  };

  const at = (point: Point, text: string) => {
    const [x, y] = project(point);
    return { text, x: Math.round(x), y: Math.round(y) };
  };
  const byText = countFixtures(plateLabels.map(([, , label]) => label));
  const byBlock = countFixtures(plateSymbols.map(([, label]) => label));
  const closets = (counts: typeof byText) => counts.wc + counts.ewc;
  const preferBlocks = (kind: (typeof FIXTURE_KINDS)[number]) => (kind === "wc" || kind === "ewc" ? closets(byBlock) > closets(byText) : byBlock[kind] > byText[kind]);
  const kindOf = (label: string) => {
    const counts = countFixtures([label]);
    return FIXTURE_KINDS.find((kind) => counts[kind] > 0);
  };
  const read = [
    ...plateLabels
      .filter(([, , label]) => label.trim())
      .filter(([, , label]) => {
        const kind = kindOf(label);
        return !kind || !preferBlocks(kind);
      })
      .map(([point, size, label]) => at([point[0] + Math.min(label.length, 20) * size * 0.3, point[1] + size / 2], label.trim())),
    ...plateSymbols.filter(([, label]) => preferBlocks(kindOf(label)!)).map(([point, label]) => at(point, label)),
  ];

  const toStudio = ([x, y]: Point): Point => [(x - x0) * unitScale, (y1 - y) * unitScale];
  const doorBlocks = new Set<number | undefined>();
  for (const path of visible) if (path.group && strokeKind(path) !== "fine") doorBlocks.add(path.group);
  const toModel = (path: CadPath) => ({
    kind: strokeKind(path),
    layer: path.layer || "0",
    points: path.map(toStudio),
    ...(path.arc ? { arc: { x: toStudio([path.arc.x, path.arc.y])[0], y: toStudio([path.arc.x, path.arc.y])[1], r: path.arc.r * unitScale } } : {}),
    ...(path.group ? { group: path.group } : {}),
  });
  const cad: CadModel = {
    W: width * unitScale,
    D: height * unitScale,
    // The structure is read from walls, openings, and stairs, and a door leaf may be any line in the block of its swing.
    paths: visible.filter((path) => strokeKind(path) !== "fine" || isStairLayer(path.layer || "0") || doorBlocks.has(path.group)).map(toModel),
    labels: plateLabels
      .filter(([, , label]) => label.trim())
      .map((entry) => {
        const [x, y] = toStudio(cadLabelCenter(entry));
        return { text: entry[2].trim(), x, y, size: entry[1] * unitScale, ...(entry.layer ? { layer: entry.layer } : {}) };
      }),
    hatches: solids.map((hatch) => ({ layer: hatch.layer, ring: hatch.ring.map(toStudio), holes: (hatch.holes ?? []).map((hole) => hole.map(toStudio)), solid: hatch.solid })),
    fittings: fittings.filter((fitting) => fitting.points.some((point) => inside(point, plate, pad))).map((fitting) => ({ ...fitting, points: fitting.points.map(toStudio) })),
  };

  const built = buildShell(cad);
  if (built && plan?.others) built.shell.issues.unshift(`This file holds ${plan.others + 1} separate plans. The largest one was imported.`);
  if (!built) return { paint: paintSheet, widthMetres: width * unitScale, labels: read, cad, plate: [36, 36, width * scale, height * scale] as Plate };
  // Once the structure is known its lines are only a record, so the furniture around them is not saved with the project.
  const moved: CadModel = { ...moveCadModel({ ...cad, paths: cad.paths.filter((path) => path.kind !== "fine"), fittings: cad.fittings?.filter((fitting) => fitting.kind !== "seat") }, -built.x, -built.y), W: built.shell.W, D: built.shell.D, shell: built.shell };
  const size = 3000 / Math.max(moved.W, moved.D);
  return {
    // The import preview shows the structure that will be converted, at the same crop.
    paint: () => {
      const preview = blank(moved.W * size + 72, moved.D * size + 72);
      paintShell(preview.getContext("2d")!, built.shell, size, 36, 36);
      return preview;
    },
    widthMetres: moved.W,
    labels: read.map((label) => ({
      ...label,
      x: Math.round(36 + (((label.x - 36) / scale) * unitScale - built.x) * size),
      y: Math.round(36 + (((label.y - 36) / scale) * unitScale - built.y) * size),
    })),
    cad: moved,
    plate: [36, 36, moved.W * size, moved.D * size] as Plate,
  };
}

/** Where the measured floor sits on the drawn sheet, in pixels. */
type Plate = [number, number, number, number];

export function markPath(points: Point[], layer: string): CadPath {
  const path = points as CadPath;
  path.layer = layer;
  path.wl = isWallLayer(layer);
  path.kind = path.wl ? "wall" : isOpenLayer(layer) ? "open" : "fine";
  return path;
}

export { fixtureForBlock };
