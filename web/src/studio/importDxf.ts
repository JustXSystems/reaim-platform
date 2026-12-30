import { assembleCadDrawing, cleanCadText, fixtureForBlock, isClutterLayer, isDoorLayer, markPath, pathFrom, type CadLabel, type CadPath, type CadSymbol, type Point, type Vertex } from "./cadDraw";


type Pair = [number, string];
type Entity = { t: string; g: Pair[] };
type Block = { b: [number, number]; e: Entity[] };

function numberOf(entity: Entity, code: number, fallback = 0) {
  const pair = entity.g.find((item) => item[0] === code);
  return pair ? Number(pair[1]) : fallback;
}

function textOf(entity: Entity, code: number) {
  return entity.g.find((item) => item[0] === code)?.[1] ?? "";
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

  const paths: CadPath[] = [];
  const labels: CadLabel[] = [];
  const symbols: CadSymbol[] = [];
  let count = 0;
  const walk = (items: Entity[], transform: (point: Point) => Point, depth: number, layer = "0", inFixture = false) => {
    for (let index = 0; index < items.length && count < 180000; index += 1) {
      const entity = items[index];
      if (numberOf(entity, 67) === 1) continue;
      const name = textOf(entity, 8) && textOf(entity, 8) !== "0" ? textOf(entity, 8) : layer;
      const clutter = isClutterLayer(name);
      const put = (points: Point[]) => {
        if (points.length < 2 || clutter) return;
        paths.push(markPath(points.map(transform), name));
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
        const arc = Array.from({ length: 33 }, (_, step) => {
          const angle = ((start + ((end - start) * step) / 32) * Math.PI) / 180;
          return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)] as Point;
        });
        put(arc);
        if (entity.t === "ARC" && isDoorLayer(name) && arc.length >= 2) put([arc[0], arc[arc.length - 1]]);
      } else if (entity.t === "TEXT" || entity.t === "MTEXT") {
        const point: Point = [numberOf(entity, 10), numberOf(entity, 20)];
        const height = numberOf(entity, 40, 1);
        const mapped = transform(point);
        const top = transform([point[0], point[1] + height]);
        const item: CadLabel = [mapped, Math.hypot(mapped[0] - top[0], mapped[1] - top[1]), cleanCadText(textOf(entity, 1)), entity.t];
        item.rotation = numberOf(entity, 50);
        item.attachment = entity.t === "MTEXT" ? numberOf(entity, 71, 1) : numberOf(entity, 72) === 1 || numberOf(entity, 72) === 4 ? 5 : numberOf(entity, 72) === 2 ? 3 : 1;
        labels.push(item);
      } else if (entity.t === "INSERT" && depth < 8) {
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
  return assembleCadDrawing(paths, labels, symbols, unit);
}
