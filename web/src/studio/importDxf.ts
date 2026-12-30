import { drawingFromDatabase, type CadBlock, type CadEntity } from "./cadDatabase";

type Pair = [number, string];
type Entity = { t: string; g: Pair[] };
type Block = { name: string; b: [number, number]; e: Entity[] };
type XY = { x: number; y: number };

const RADIANS = Math.PI / 180;

function textOf(entity: Entity, code: number) {
  return entity.g.find((item) => item[0] === code)?.[1] ?? "";
}

function numberOf(entity: Entity, code: number, fallback = 0) {
  const value = Number(textOf(entity, code) || fallback);
  return Number.isFinite(value) ? value : fallback;
}

const pointOf = (entity: Entity, code = 10): XY => ({ x: numberOf(entity, code), y: numberOf(entity, code + 10) });

/** Every point stored under one group code, in order. */
function pointsOf(pairs: Pair[], code: number) {
  const points: Array<XY & { bulge: number }> = [];
  for (const [item, value] of pairs) {
    if (item === code) points.push({ x: Number(value), y: 0, bulge: 0 });
    else if (points.length && item === code + 10) points[points.length - 1].y = Number(value);
    else if (points.length && item === 42) points[points.length - 1].bulge = Number(value);
  }
  return points;
}

/** Reads a hatch outline, which is a list of loops made of either corners or separate edges. */
function boundaryOf(entity: Entity) {
  const start = entity.g.findIndex(([code]) => code === 91);
  if (start < 0) return [];
  const pairs = entity.g;
  let at = start + 1;
  const loops: Array<Record<string, unknown>> = [];
  /** Takes pairs up to the next one that begins another loop, edge, or the pattern settings. */
  const take = (stops: number[]) => {
    const from = at;
    while (at < pairs.length && !stops.includes(pairs[at][0])) at += 1;
    return pairs.slice(from, at);
  };
  for (let loop = 0; loop < Number(pairs[start][1]) && at < pairs.length; loop += 1) {
    while (at < pairs.length && pairs[at][0] !== 92) at += 1;
    if (at >= pairs.length) break;
    const kind = Number(pairs[at][1]);
    at += 1;
    if (kind & 2) {
      const body = take([92, 97, 75]);
      loops.push({ vertices: pointsOf(body, 10), isClosed: true });
      continue;
    }
    const edges: Array<Record<string, unknown>> = [];
    take([72, 92, 75]);
    while (pairs[at]?.[0] === 72) {
      const type = Number(pairs[at][1]);
      at += 1;
      const body: Entity = { t: "EDGE", g: take(type === 4 ? [72, 92, 75] : [72, 92, 97, 75]) };
      if (type === 1) edges.push({ type, start: pointOf(body), end: pointOf(body, 11) });
      else if (type === 2) edges.push({ type, center: pointOf(body), radius: numberOf(body, 40), startAngle: numberOf(body, 50) * RADIANS, endAngle: numberOf(body, 51) * RADIANS, isCCW: numberOf(body, 73, 1) });
      else if (type === 3) edges.push({ type, center: pointOf(body), end: pointOf(body, 11), lengthOfMinorAxis: numberOf(body, 40, 1), startAngle: numberOf(body, 50) * RADIANS, endAngle: numberOf(body, 51) * RADIANS, isCCW: numberOf(body, 73, 1) });
      else if (type === 4) edges.push({ type, controlPoints: pointsOf(body.g, 10), fitDatum: pointsOf(body.g, 11) });
    }
    loops.push({ edges });
  }
  return loops;
}

/** Turns DXF records into the same entities the DWG reader produces, so both formats share one engine. */
function convert(items: Entity[]): CadEntity[] {
  const out: CadEntity[] = [];
  const add = (source: Entity, type: string, rest: Record<string, unknown>) =>
    out.push({ type, layer: textOf(source, 8), isInPaperSpace: numberOf(source, 67) === 1, isVisible: numberOf(source, 60) !== 1, ...rest } as CadEntity);
  for (let index = 0; index < items.length; index += 1) {
    const entity = items[index];
    if (entity.t === "LINE") add(entity, "LINE", { startPoint: pointOf(entity), endPoint: pointOf(entity, 11) });
    else if (entity.t === "LWPOLYLINE") add(entity, "LWPOLYLINE", { flag: numberOf(entity, 70), vertices: pointsOf(entity.g, 10) });
    else if (entity.t === "POLYLINE") {
      const vertices: Array<XY & { bulge: number }> = [];
      while (items[index + 1]?.t === "VERTEX") {
        const vertex = items[(index += 1)];
        vertices.push({ ...pointOf(vertex), bulge: numberOf(vertex, 42) });
      }
      add(entity, "POLYLINE2D", { flag: numberOf(entity, 70), vertices });
    } else if (entity.t === "CIRCLE") add(entity, "CIRCLE", { center: pointOf(entity), radius: numberOf(entity, 40) });
    else if (entity.t === "ARC") add(entity, "ARC", { center: pointOf(entity), radius: numberOf(entity, 40), startAngle: numberOf(entity, 50) * RADIANS, endAngle: numberOf(entity, 51) * RADIANS });
    else if (entity.t === "SPLINE") add(entity, "SPLINE", { controlPoints: pointsOf(entity.g, 10), fitPoints: pointsOf(entity.g, 11) });
    else if (entity.t === "HATCH") add(entity, "HATCH", { solidFill: numberOf(entity, 70), boundaryPaths: boundaryOf(entity) });
    else if (entity.t === "TEXT" || entity.t === "ATTRIB") {
      add(entity, entity.t, { text: textOf(entity, 1), startPoint: pointOf(entity), textHeight: numberOf(entity, 40, 1), rotation: numberOf(entity, 50) * RADIANS, halign: numberOf(entity, 72) });
    } else if (entity.t === "MTEXT") {
      // Long notes are stored in 250-character pieces that come before the last one.
      const text = entity.g.filter(([code]) => code === 3).map(([, value]) => value).join("") + textOf(entity, 1);
      const [dx, dy] = [numberOf(entity, 11), numberOf(entity, 21)];
      add(entity, "MTEXT", { text, insertionPoint: pointOf(entity), textHeight: numberOf(entity, 40, 1), rotation: dx || dy ? Math.atan2(dy, dx) : numberOf(entity, 50) * RADIANS, attachmentPoint: numberOf(entity, 71, 1), extentsWidth: numberOf(entity, 42) });
    } else if (entity.t === "INSERT") {
      add(entity, "INSERT", { name: textOf(entity, 2), insertionPoint: pointOf(entity), xScale: numberOf(entity, 41, 1), yScale: numberOf(entity, 42, 1), rotation: numberOf(entity, 50) * RADIANS });
    }
  }
  return out;
}

/** The group codes read from anything but a hatch, whose outline depends on the order of all of them. */
const USED = new Set([1, 2, 3, 8, 10, 11, 20, 21, 40, 41, 42, 50, 51, 60, 67, 70, 71, 72]);

export function readDxf(text: string, onStage: (stage: "building") => void = () => {}) {
  if (text.startsWith("AutoCAD Binary")) {
    throw new Error("This is a binary DXF. Save it as an ASCII DXF and import it again.");
  }

  let unit = 0;
  let section = "";
  let before = "";
  const blocks: Block[] = [];
  const entities: Entity[] = [];
  let block: Block | null = null;
  let current: Entity | null = null;

  // A large file holds tens of millions of lines, so they are read in place and never all kept at once.
  for (let at = 0; at < text.length; ) {
    const middle = text.indexOf("\n", at);
    if (middle < 0) break;
    const stop = text.indexOf("\n", middle + 1);
    const code = Number(text.slice(at, middle));
    const value = text.slice(middle + 1, stop < 0 ? text.length : stop).trim();
    at = stop < 0 ? text.length : stop + 1;

    if (before === "$INSUNITS") unit = Number(value) || 0;
    else if (before === "SECTION") section = value;
    before = (code === 9 && value === "$INSUNITS") || (code === 0 && value === "SECTION") ? value : "";
    if (code === 0) {
      current = null;
      if (value === "SECTION") continue;
      if (value === "ENDSEC") {
        section = "";
        continue;
      }
      if (value === "BLOCK") {
        block = { name: "", b: [0, 0], e: [] };
        blocks.push(block);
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
      if (USED.has(code) || current.t === "HATCH") current.g.push([code, value]);
      if (current.t === "BLOCK" && block) {
        if (code === 2) block.name = value;
        if (code === 10) block.b[0] = Number(value);
        if (code === 20) block.b[1] = Number(value);
      }
    }
  }

  onStage("building");
  const entries: CadBlock[] = blocks.map((item) => ({ name: item.name, basePoint: { x: item.b[0], y: item.b[1] }, entities: convert(item.e) }));
  return drawingFromDatabase({ header: { INSUNITS: unit }, entities: convert(entities), tables: { BLOCK_RECORD: { entries } } });
}
