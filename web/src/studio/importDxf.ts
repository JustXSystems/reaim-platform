import { countFixtures, FIXTURE_KINDS, fixtureForBlock } from "./fixtures";

type Pair = [number, string];
type Entity = { t: string; g: Pair[] };
type Block = { b: [number, number]; e: Entity[] };
type Point = [number, number];
type Path = Point[] & { wl?: boolean };
type Vertex = [number, number, number];

const UNITS: Record<number, number> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 };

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
      const name = textOf(entity, 8) && textOf(entity, 8) !== "0" ? textOf(entity, 8) : layer;
      const put = (points: Point[]) => {
        if (points.length < 2) return;
        const mapped = points.map(transform) as Path;
        mapped.wl = /wall|partition|shell|room|brick|masonry/i.test(name) && !/hatch|text|name|tag|dim|area|furn/i.test(name);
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

  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const path of paths) {
    for (const [x, y] of path) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }

  const width = x1 - x0;
  const height = y1 - y0;
  const scale = 2340 / Math.max(width, height, 0.001);
  const canvas = blank(width * scale + 60, height * scale + 60);
  const context = canvas.getContext("2d")!;
  const project = ([x, y]: Point): Point => [30 + (x - x0) * scale, 30 + (y1 - y) * scale];
  const unitScale = UNITS[unit] ?? (width > 1000 ? 0.001 : 1);
  context.strokeStyle = "#101722";
  for (const walls of [false, true]) {
    context.lineWidth = walls ? Math.max(4, (0.1 * scale) / unitScale) : 1.3;
    context.lineCap = walls ? "square" : "butt";
    context.beginPath();
    for (const path of paths) {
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
  for (const [point, size, label, kind] of labels) {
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
  const byText = countFixtures(labels.map(([, , label]) => label));
  const byBlock = countFixtures(symbols.map(([, label]) => label));
  const closets = (counts: typeof byText) => counts.wc + counts.ewc;
  const useBlocks = (kind: (typeof FIXTURE_KINDS)[number]) => (kind === "wc" || kind === "ewc" ? closets(byBlock) > closets(byText) : byBlock[kind] > byText[kind]);
  const kindOf = (label: string) => {
    const counts = countFixtures([label]);
    return FIXTURE_KINDS.find((kind) => counts[kind] > 0);
  };
  const read = [
    ...labels
      .filter(([, , label]) => label.trim())
      .filter(([, , label]) => {
        const kind = kindOf(label);
        return !kind || !useBlocks(kind);
      })
      .map(([point, size, label]) => at([point[0] + Math.min(label.length, 20) * size * 0.3, point[1] + size / 2], label.trim())),
    ...symbols.filter(([, label]) => useBlocks(kindOf(label)!)).map(([point, label]) => at(point, label)),
  ];

  return { canvas, widthMetres: width * unitScale, labels: read };
}
