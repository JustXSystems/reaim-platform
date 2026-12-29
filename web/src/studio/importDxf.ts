import { countFixtures, FIXTURE_KINDS, fixtureForBlock } from "./fixtures";
import { classifyLabel } from "./planLabels";

type Pair = [number, string];
type Entity = { t: string; g: Pair[] };
type Block = { b: [number, number]; e: Entity[] };
type Point = [number, number];
type Path = Point[] & { wl?: boolean; layer?: string };
type Vertex = [number, number, number];
type Box = { x0: number; y0: number; x1: number; y1: number };

const UNITS: Record<number, number> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 };
const WALL_LAYER = /wall|partition|part[-_ ]?gyp|shell|room|brick|masonry/i;
const WALL_SKIP = /hatch|patt|text|name|tag|dim|area|furn/i;
const PRIMARY_WALL = /(?:^|[-_$])A-WALL$|^(?:I-)?WALL$/i;
const OUTER_WALL = /wall/i;
const OCCUPY_LAYER = /wall|door|part-gyp|partition|glaz-curt/i;
const OCCUPY_SKIP = /hatch|patt|legend|detail|furn|text|name|tag|dim|area/i;
const CLUTTER_LAYER =
  /light|lite|sprinkl|hvac|vrf|elect|cable|legend|ceil|grid|detector|speaker|furn|busbar|power.?point|switch.?board|patt|hatch|detail|finish|schedule|coding|door type|title|railing|ovhd|anno|note|^symbol$|^dim$|^ll$/i;

function blank(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
}

function numberOf(entity: Entity, code: number, fallback = 0) {
  const pair = entity.g.find((item) => item[0] === code);
  return pair ? Number(pair[1]) : fallback;
}

function textOf(entity: Entity, code: number) {
  return entity.g.find((item) => item[0] === code)?.[1] ?? "";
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

function pathFrom(vertices: Vertex[], closed: boolean): Point[] {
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

function percentile(sorted: number[], share: number) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * share)))];
}

function spanOf(points: Point[]): Box | null {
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

function overlaps(path: Path, box: Box, pad: number) {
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
  const peak = Math.max(...counts.values(), 1);
  const dense = [...counts.entries()]
    .filter(([, count]) => count >= Math.max(4, peak * 0.02))
    .map(([key]) => key)
    .sort((left, right) => left - right);
  const xs = points.map(([x]) => x);
  const spanBins = Math.max(1, Math.ceil((Math.max(...xs) - Math.min(...xs)) / bin));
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

function pathSpan(path: Path) {
  return spanOf(path);
}

function pathsNearSeed(paths: Path[], seed: Box, padX: number) {
  return paths.filter((path) => {
    const box = pathSpan(path);
    return Boolean(box && box.x1 >= seed.x0 - padX && box.x0 <= seed.x1 + padX);
  });
}

function floorPlate(wallPaths: Path[], occupyPaths: Path[], seeds: Point[], metre: number): Box | null {
  const wallPoints = wallPaths.flatMap((path) => path);
  if (seeds.length) {
    const main = clusterPoints(seeds, 12 * metre)[0];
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
      if (run && run.x1 - run.x0 >= 2 * metre && run.y1 - run.y0 >= 2 * metre) return run;
    }
  }
  return wallPoints.length >= 8 ? plateBox(wallPoints) : spanOf(wallPoints);
}

function isWallLayer(name: string) {
  return WALL_LAYER.test(name) && !WALL_SKIP.test(name);
}

function isOccupyLayer(name: string) {
  return OCCUPY_LAYER.test(name) && !OCCUPY_SKIP.test(name);
}

function isClutterLayer(name: string) {
  return CLUTTER_LAYER.test(name);
}

export function readDxf(text: string) {
  if (text.startsWith("AutoCAD Binary")) {
    throw new Error("This is a binary DXF. Save it as an ASCII DXF and import it again.");
  }

  const lines = text.split(/\r?\n/);
  const pairs: Pair[] = [];
  for (let index = 0; index + 1 < lines.length; index += 2) {
    pairs.push([Number(lines[index]), lines[index + 1].trim()]);
  }

  let unit = 0;
  let section = "";
  const blocks: Record<string, Block> = {};
  const entities: Entity[] = [];
  let block: Block | null = null;
  let current: Entity | null = null;

  for (let index = 0; index < pairs.length; index += 1) {
    const [code, value] = pairs[index];
    if (code === 9 && value === "$INSUNITS") unit = Number(pairs[index + 1]?.[1]) || 0;
    if (code === 0) {
      current = null;
      if (value === "SECTION") {
        section = pairs[index + 1]?.[1] ?? "";
        continue;
      }
      if (value === "ENDSEC") {
        section = "";
        continue;
      }
      if (value === "BLOCK") {
        block = { b: [0, 0], e: [] };
        current = { t: "BLOCK", g: [] };
        continue;
      }
      if (value === "ENDBLK") {
        block = null;
        continue;
      }
      if (section === "ENTITIES" || (section === "BLOCKS" && block)) {
        current = { t: value, g: [] };
        (section === "ENTITIES" ? entities : block!.e).push(current);
      }
    } else if (current) {
      current.g.push([code, value]);
      if (current.t === "BLOCK" && block) {
        if (code === 2) blocks[value] = block;
        if (code === 10) block.b[0] = Number(value);
        if (code === 20) block.b[1] = Number(value);
      }
    }
  }

  const paths: Path[] = [];
  const labels: Array<[Point, number, string, string]> = [];
  const symbols: Array<[Point, string]> = [];
  let count = 0;
  const walk = (items: Entity[], transform: (point: Point) => Point, depth: number, layer = "0", inFixture = false) => {
    for (let index = 0; index < items.length && count < 150000; index += 1) {
      const entity = items[index];
      if (numberOf(entity, 67) === 1) continue;
      const name = textOf(entity, 8) && textOf(entity, 8) !== "0" ? textOf(entity, 8) : layer;
      const clutter = isClutterLayer(name);
      const put = (points: Point[]) => {
        if (points.length < 2 || clutter) return;
        const mapped = points.map(transform) as Path;
        mapped.wl = isWallLayer(name);
        mapped.layer = name;
        paths.push(mapped);
        count += 1;
      };

      if (entity.t === "LINE") {
        put([
          [numberOf(entity, 10), numberOf(entity, 20)],
          [numberOf(entity, 11), numberOf(entity, 21)],
        ]);
      } else if (entity.t === "LWPOLYLINE") {
        const vertices: Vertex[] = [];
        for (const [itemCode, itemValue] of entity.g) {
          if (itemCode === 10) vertices.push([Number(itemValue), 0, 0]);
          if (!vertices.length) continue;
          if (itemCode === 20) vertices[vertices.length - 1][1] = Number(itemValue);
          if (itemCode === 42) vertices[vertices.length - 1][2] = Number(itemValue);
        }
        put(pathFrom(vertices, Boolean(numberOf(entity, 70) & 1)));
      } else if (entity.t === "POLYLINE") {
        const vertices: Vertex[] = [];
        while (items[index + 1]?.t === "VERTEX") {
          const vertex = items[++index];
          vertices.push([numberOf(vertex, 10), numberOf(vertex, 20), numberOf(vertex, 42)]);
        }
        put(pathFrom(vertices, Boolean(numberOf(entity, 70) & 1)));
      } else if (entity.t === "CIRCLE" || entity.t === "ARC") {
        const x = numberOf(entity, 10);
        const y = numberOf(entity, 20);
        const radius = numberOf(entity, 40);
        const start = entity.t === "ARC" ? numberOf(entity, 50) : 0;
        let end = entity.t === "ARC" ? numberOf(entity, 51) : 360;
        if (end <= start) end += 360;
        put(
          Array.from({ length: 33 }, (_, step) => {
            const angle = ((start + ((end - start) * step) / 32) * Math.PI) / 180;
            return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)] as Point;
          }),
        );
      } else if (entity.t === "TEXT" || entity.t === "MTEXT") {
        const point: Point = [numberOf(entity, 10), numberOf(entity, 20)];
        const height = numberOf(entity, 40, 1);
        const mapped = transform(point);
        const top = transform([point[0], point[1] + height]);
        labels.push([
          mapped,
          Math.hypot(mapped[0] - top[0], mapped[1] - top[1]),
          textOf(entity, 1).replace(/\\P/g, " ").replace(/\\[A-Za-z][^;]*;|[{}]/g, "").slice(0, 60),
          entity.t,
        ]);
      } else if (entity.t === "INSERT" && depth < 6) {
        if (clutter && !fixtureForBlock(textOf(entity, 2))) continue;
        const inserted = blocks[textOf(entity, 2)];
        if (!inserted) continue;
        const x = numberOf(entity, 10);
        const y = numberOf(entity, 20);
        const sx = numberOf(entity, 41, 1);
        const sy = numberOf(entity, 42, 1);
        const rotation = (numberOf(entity, 50) * Math.PI) / 180;
        const cosine = Math.cos(rotation);
        const sine = Math.sin(rotation);
        const fixture = inFixture ? null : fixtureForBlock(textOf(entity, 2));
        const firstPath = paths.length;
        const firstLabel = labels.length;
        walk(
          inserted.e,
          ([a, b]) => {
            const u = (a - inserted.b[0]) * sx;
            const v = (b - inserted.b[1]) * sy;
            return transform([x + u * cosine - v * sine, y + u * sine + v * cosine]);
          },
          depth + 1,
          name,
          inFixture || Boolean(fixture),
        );
        if (fixture) {
          const drawn = paths.slice(firstPath).flat();
          labels.splice(firstLabel);
          const middle = (axis: 0 | 1) => {
            let low = Infinity;
            let high = -Infinity;
            for (const point of drawn) {
              low = Math.min(low, point[axis]);
              high = Math.max(high, point[axis]);
            }
            return (low + high) / 2;
          };
          symbols.push([drawn.length ? [middle(0), middle(1)] : transform([x, y]), fixture]);
        }
      }
    }
  };

  walk(entities, (point) => point, 0);
  if (!paths.length) {
    throw new Error("No lines were found in this DXF. Export the plan view from model space and import it again.");
  }

  const wallPaths = paths.filter((path) => path.wl);
  const primaryPaths = wallPaths.filter((path) => PRIMARY_WALL.test(path.layer || ""));
  const outerPaths = wallPaths.filter((path) => OUTER_WALL.test(path.layer || "") && !/patt|hatch/i.test(path.layer || ""));
  const platePaths = primaryPaths.length >= 4 ? primaryPaths : outerPaths.length >= 4 ? outerPaths : wallPaths;
  const occupyPaths = paths.filter((path) => isOccupyLayer(path.layer || ""));
  const raw = spanOf(paths.flatMap((path) => path))!;
  const rawWidth = Math.max(raw.x1 - raw.x0, 0.001);
  const unitScale = UNITS[unit] ?? (rawWidth > 1000 ? 0.001 : 1);
  const metre = 1 / Math.max(unitScale, 1e-9);
  const seeds = labels
    .filter(([, , label]) => {
      const found = label.length <= 36 ? classifyLabel(label) : null;
      return Boolean(found && found.kind !== "other");
    })
    .map(([point]) => point);
  const plate =
    floorPlate(platePaths.length ? platePaths : wallPaths, occupyPaths.length >= 4 ? occupyPaths : platePaths, seeds, metre) ??
    plateBox(paths.flatMap((path) => [path[0], path[path.length - 1]])) ??
    raw;
  const x0 = plate.x0;
  const y0 = plate.y0;
  const x1 = plate.x1;
  const y1 = plate.y1;
  const width = Math.max(x1 - x0, 0.001);
  const height = Math.max(y1 - y0, 0.001);
  const pad = Math.max(width, height) * 0.03;
  const drawn = paths.filter((path) => overlaps(path, plate, pad));
  const visible = drawn.length ? drawn : paths;
  const scale = 2340 / Math.max(width, height, 0.001);
  const canvas = blank(width * scale + 60, height * scale + 60);
  const context = canvas.getContext("2d")!;
  const project = ([x, y]: Point): Point => [30 + (x - x0) * scale, 30 + (y1 - y) * scale];
  context.strokeStyle = "#101722";
  for (const walls of [false, true]) {
    context.lineWidth = walls ? Math.max(4, (0.1 * scale) / unitScale) : 1.3;
    context.lineCap = walls ? "square" : "butt";
    context.beginPath();
    for (const path of visible) {
      if (Boolean(path.wl) !== walls) continue;
      path.forEach((point, index) => {
        const [x, y] = project(point);
        if (index) context.lineTo(x, y);
        else context.moveTo(x, y);
      });
    }
    context.stroke();
  }
  context.fillStyle = "#101722";
  const plateLabels = labels.filter(([point]) => point[0] >= x0 - pad && point[0] <= x1 + pad && point[1] >= y0 - pad && point[1] <= y1 + pad);
  const plateSymbols = symbols.filter(([point]) => point[0] >= x0 - pad && point[0] <= x1 + pad && point[1] >= y0 - pad && point[1] <= y1 + pad);
  for (const [point, size, label, kind] of plateLabels) {
    const found = classifyLabel(label);
    if (!found || (found.kind === "other" && !found.wall)) continue;
    const pixels = size * scale;
    if (pixels <= 4 || pixels >= 200) continue;
    context.font = `${pixels * 1.2}px sans-serif`;
    const [x, y] = project(point);
    context.fillText(label, x, y + (kind === "MTEXT" ? pixels : 0));
  }

  const at = (point: Point, text: string) => {
    const [x, y] = project(point);
    return { text, x: Math.round(x), y: Math.round(y) };
  };
  // Blocks and written counts often describe the same fixtures, so only the fuller source of each is kept.
  const byText = countFixtures(plateLabels.map(([, , label]) => label));
  const byBlock = countFixtures(plateSymbols.map(([, label]) => label));
  const closets = (counts: typeof byText) => counts.wc + counts.ewc;
  const useBlocks = (kind: (typeof FIXTURE_KINDS)[number]) => (kind === "wc" || kind === "ewc" ? closets(byBlock) > closets(byText) : byBlock[kind] > byText[kind]);
  const kindOf = (label: string) => {
    const counts = countFixtures([label]);
    return FIXTURE_KINDS.find((kind) => counts[kind] > 0);
  };
  const read = [
    ...plateLabels
      .filter(([, , label]) => label.trim())
      .filter(([, , label]) => {
        const kind = kindOf(label);
        return !kind || !useBlocks(kind);
      })
      .map(([point, size, label]) => at([point[0] + Math.min(label.length, 20) * size * 0.3, point[1] + size / 2], label.trim())),
    ...plateSymbols.filter(([, label]) => useBlocks(kindOf(label)!)).map(([point, label]) => at(point, label)),
  ];

  return { canvas, widthMetres: width * unitScale, labels: read };
}
