import {
  arcPoints,
  assembleCadDrawing,
  cleanCadText,
  fixtureForBlock,
  hatchRings,
  isClutterLayer,
  isOpenLayer,
  isWallLayer,
  isSanitaryLayer,
  isWallHatchLayer,
  markPath,
  nestRings,
  ownName,
  pathFrom,
  spanOf,
  type CadArc,
  type CadFitting,
  type CadHatchRing,
  type CadLabel,
  type CadPath,
  type CadSymbol,
  type Point,
  type Vertex,
} from "./cadDraw";

type EntityPoint = { x: number; y: number };
export type CadEntity = {
  type: string;
  layer: string;
  isInPaperSpace?: boolean;
  isVisible?: boolean;
};
type EntityInsert = CadEntity & {
  type: "INSERT";
  name: string;
  insertionPoint: EntityPoint;
  xScale?: number;
  yScale?: number;
  rotation?: number;
};
type EntityLine = CadEntity & { startPoint: EntityPoint; endPoint: EntityPoint };
type EntityLwPolyline = CadEntity & { flag: number; vertices: Array<EntityPoint & { bulge?: number }> };
type EntityPolyline = CadEntity & { flag: number; vertices: Array<EntityPoint & { bulge?: number }> };
type EntityArc = CadEntity & { center: EntityPoint; radius: number; startAngle: number; endAngle: number };
type EntityCircle = CadEntity & { center: EntityPoint; radius: number };
type EntitySpline = CadEntity & { controlPoints?: EntityPoint[]; fitPoints?: EntityPoint[] };
type EntityText = CadEntity & { text: string; startPoint?: EntityPoint; insertionPoint?: EntityPoint; endPoint?: EntityPoint; textHeight?: number; rotation?: number; halign?: number; valign?: number; attachmentPoint?: number; extentsWidth?: number };
type EntityHatch = CadEntity & { solidFill?: number; boundaryPaths?: Parameters<typeof hatchRings>[0] };
export type CadLayer = { name: string; off?: boolean; frozen?: boolean };
/** `skipped` counts entities the DWG reader left out because their layers are never drawn. */
export type CadBlock = { name: string; basePoint: EntityPoint; entities: CadEntity[]; skipped?: number };
/** What either file format is read into. Angles are in radians. */
export type CadDatabase = {
  header: { INSUNITS?: number };
  entities: CadEntity[];
  tables: { BLOCK_RECORD: { entries: CadBlock[] }; LAYER?: { entries: CadLayer[] } };
};

function layerOf(entity: CadEntity, fallback: string) {
  return entity.layer && entity.layer !== "0" ? entity.layer : fallback;
}

function textPoint(entity: EntityText): Point {
  const point = entity.startPoint ?? entity.insertionPoint ?? { x: 0, y: 0 };
  return [point.x, point.y];
}

/** Lines that are neither walls nor openings beyond this many add minutes of reading and nothing to the building. */
const MOST_DETAIL = 400_000;
/** A few nested blocks can repeat each other into billions of lines, so reading has to end somewhere. */
const MOST_LINES = 4_000_000;

/** Layers and blocks that hold chairs. */
const SEAT = /chair|stool/i;

/** Keeps every wall and opening and the largest of the other lines. */
function withoutSpecks(paths: CadPath[], most: number) {
  const fine = paths.reduce((sum, path) => sum + Number(path.kind === "fine"), 0);
  if (fine <= most) return paths;
  const sizeOf = (path: CadPath) => {
    const box = spanOf(path)!;
    return Math.max(box.x1 - box.x0, box.y1 - box.y0);
  };
  const sizes = new Float64Array(fine);
  let at = 0;
  for (const path of paths) if (path.kind === "fine") sizes[(at += 1) - 1] = sizeOf(path);
  sizes.sort();
  const least = sizes[fine - most];
  let room = most;
  return paths.filter((path) => path.kind !== "fine" || (sizeOf(path) >= least && (room -= 1) >= 0));
}

/** Explodes blocks and sorts model space into walls, doors, fixtures, hatches, and names. */
export function drawingFromDatabase(db: CadDatabase, limits = { detail: MOST_DETAIL, lines: MOST_LINES }) {
  const blocks = new Map(db.tables.BLOCK_RECORD.entries.map((entry) => [entry.name, entry]));
  const paths: CadPath[] = [];
  const labels: CadLabel[] = [];
  const symbols: CadSymbol[] = [];
  const hatches: CadHatchRing[] = [];
  const fittings: CadFitting[] = [];
  let count = 0;
  let groups = 0;
  let cut = false;
  const off = new Set<string>();
  const frozen = new Set<string>();
  for (const layer of db.tables.LAYER?.entries ?? []) {
    if (layer.off) off.add(layer.name);
    if (layer.frozen) frozen.add(layer.name);
  }

  const wallCounts = new Map<string, number>();
  /** How many wall lines a block holds, with everything placed inside it. */
  const wallsIn = (name: string, depth = 0): number => {
    const known = wallCounts.get(name);
    if (known !== undefined || depth > 7) return known ?? 0;
    wallCounts.set(name, 0);
    const total = (blocks.get(name)?.entities ?? []).reduce((sum, entity) => sum + (entity.type === "INSERT" ? wallsIn((entity as EntityInsert).name, depth + 1) : Number(isWallLayer(entity.layer ?? ""))), 0);
    wallCounts.set(name, total);
    return total;
  };

  const walk = (items: CadEntity[], transform: (point: Point) => Point, depth: number, layer = "0", inFixture = false, group = 0) => {
    for (let index = 0; index < items.length; index += 1) {
      if (count >= limits.lines) {
        cut = true;
        return;
      }
      const entity = items[index];
      if (entity.isInPaperSpace || entity.isVisible === false) continue;
      const name = layerOf(entity, layer);
      if (frozen.has(name)) continue;
      const clutter = isClutterLayer(name) || off.has(name);
      const put = (points: Point[], arc?: CadArc) => {
        if (points.length < 2 || clutter) return;
        const path = markPath(points.map(transform), name);
        if (group) path.group = group;
        if (arc) {
          const [x, y] = transform([arc.x, arc.y]);
          path.arc = { x, y, r: Math.hypot(path[0][0] - x, path[0][1] - y) };
        }
        paths.push(path);
        count += 1;
      };

      if (entity.type === "LINE") {
        const line = entity as EntityLine;
        put([
          [line.startPoint.x, line.startPoint.y],
          [line.endPoint.x, line.endPoint.y],
        ]);
      } else if (entity.type === "LWPOLYLINE" || entity.type === "POLYLINE2D" || entity.type === "POLYLINE3D") {
        const polyline = entity as EntityLwPolyline | EntityPolyline;
        const vertices: Vertex[] = (polyline.vertices ?? []).map((vertex) => [vertex.x, vertex.y, vertex.bulge ?? 0]);
        put(pathFrom(vertices, Boolean(polyline.flag & 1)));
      } else if (entity.type === "CIRCLE") {
        const circle = entity as EntityCircle;
        put(arcPoints(circle.center.x, circle.center.y, circle.radius, 0, Math.PI * 2, true), { ...circle.center, r: circle.radius });
      } else if (entity.type === "ARC") {
        const arc = entity as EntityArc;
        put(arcPoints(arc.center.x, arc.center.y, arc.radius, arc.startAngle, arc.endAngle, true), { ...arc.center, r: arc.radius });
      } else if (entity.type === "HATCH") {
        if (!clutter) {
          const unknown = !isWallHatchLayer(name);
          const hatch = entity as EntityHatch;
          for (const { ring, holes } of nestRings(hatchRings(hatch.boundaryPaths).map((item) => item.map(transform)))) {
            hatches.push({ layer: name, ring, holes, solid: Boolean(hatch.solidFill), ...(unknown ? { unknown } : {}) });
            if (!unknown) count += 1;
          }
        }
      } else if (entity.type === "SPLINE") {
        const spline = entity as EntitySpline;
        const points = (spline.fitPoints?.length ? spline.fitPoints : spline.controlPoints) ?? [];
        put(points.map((point) => [point.x, point.y]));
      } else if (entity.type === "TEXT" || entity.type === "MTEXT" || entity.type === "ATTRIB") {
        const text = entity as EntityText;
        const point = textPoint(text);
        const height = text.textHeight || 1;
        const mapped = transform(point);
        const top = transform([point[0], point[1] + height]);
        const value = cleanCadText(String(text.text ?? ""));
        if (value && !off.has(name)) {
          const size = Math.hypot(mapped[0] - top[0], mapped[1] - top[1]);
          const item: CadLabel = [mapped, size, value, entity.type];
          item.layer = name;
          item.rotation = Math.atan2(top[1] - mapped[1], top[0] - mapped[0]) - Math.PI / 2 + (text.rotation ?? 0);
          item.width = text.extentsWidth && (text.extentsWidth * size) / height;
          item.attachment = text.attachmentPoint ?? (text.halign === 1 || text.halign === 4 ? 5 : text.halign === 2 ? 3 : 1);
          labels.push(item);
        }
      } else if (entity.type === "INSERT" && depth < 8) {
        const insert = entity as EntityInsert;
        const seat = !inFixture && SEAT.test(`${ownName(name)} ${ownName(insert.name)}`);
        const firstDrawn = paths.length;
        /** Notes where a chair stands: the middle of what was drawn, or its insertion point when its lines are left out. */
        const sit = () => {
          const box = spanOf(paths.slice(firstDrawn).flat());
          fittings.push({ kind: "seat", name: null, points: [box ? [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2] : transform([insert.insertionPoint.x, insert.insertionPoint.y])] });
        };
        // A whole building is often placed as one block on whatever layer was current, and its own layers still show.
        if (clutter && !fixtureForBlock(insert.name) && wallsIn(insert.name) < 40) {
          if (seat) sit();
          continue;
        }
        const block = blocks.get(insert.name);
        if (!block) continue;
        const sx = insert.xScale || 1;
        const sy = insert.yScale || 1;
        const rotation = insert.rotation || 0;
        const cosine = Math.cos(rotation);
        const sine = Math.sin(rotation);
        const fixture = inFixture ? null : fixtureForBlock(insert.name);
        const sanitary = !inFixture && (Boolean(fixture) || (isSanitaryLayer(name) && block.entities.length + (block.skipped ?? 0) < 900));
        const glass = !inFixture && isOpenLayer(name) && block.entities.some((item) => item.type === "INSERT" && /handle|pivot|patch/i.test((item as EntityInsert).name));
        const firstPath = paths.length;
        const firstLabel = labels.length;
        walk(
          block.entities,
          ([a, b]) => {
            const u = (a - block.basePoint.x) * sx;
            const v = (b - block.basePoint.y) * sy;
            return transform([insert.insertionPoint.x + u * cosine - v * sine, insert.insertionPoint.y + u * sine + v * cosine]);
          },
          depth + 1,
          name,
          inFixture || sanitary || glass,
          (groups += 1),
        );
        if (seat) sit();
        if (sanitary || glass) {
          const outline = paths.slice(firstPath).flatMap((path) => [...path]);
          if (outline.length > 2) fittings.push({ kind: glass ? "glassdoor" : "fixture", name: fixture, points: outline });
        }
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
          symbols.push([drawn.length ? [middle(0), middle(1)] : transform([insert.insertionPoint.x, insert.insertionPoint.y]), fixture]);
        }
      }
    }
  };

  walk(db.entities, (point) => point, 0);
  const kept = withoutSpecks(paths, limits.detail);
  const drawing = assembleCadDrawing(kept, labels, symbols, db.header.INSUNITS ?? 0, hatches, fittings);
  const issues = drawing.cad.shell?.issues;
  if (kept.length < paths.length) issues?.unshift(`This file holds ${paths.length.toLocaleString("en-US")} lines. The smallest ${(paths.length - kept.length).toLocaleString("en-US")} on layers that are not named as walls, doors, or glass were left out.`);
  if (cut) issues?.unshift(`This file holds more than ${limits.lines.toLocaleString("en-US")} lines once its blocks are opened. The rest were not read, so check the plan for missing parts.`);
  return drawing;
}
