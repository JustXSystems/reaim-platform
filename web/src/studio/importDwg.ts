import {
  arcPoints,
  assembleCadDrawing,
  cleanCadText,
  fixtureForBlock,
  hatchRings,
  isClutterLayer,
  isDoorLayer,
  isWallHatchLayer,
  markPath,
  pathFrom,
  type CadHatchRing,
  type CadLabel,
  type CadPath,
  type CadSymbol,
  type Point,
  type Vertex,
} from "./cadDraw";

type DwgPoint = { x: number; y: number };
type DwgEntity = {
  type: string;
  layer: string;
  isInPaperSpace?: boolean;
  isVisible?: boolean;
};
type DwgInsert = DwgEntity & {
  type: "INSERT";
  name: string;
  insertionPoint: DwgPoint;
  xScale?: number;
  yScale?: number;
  rotation?: number;
};
type DwgLine = DwgEntity & { startPoint: DwgPoint; endPoint: DwgPoint };
type DwgLwPolyline = DwgEntity & { flag: number; vertices: Array<DwgPoint & { bulge?: number }> };
type DwgPolyline = DwgEntity & { flag: number; vertices: Array<DwgPoint & { bulge?: number }> };
type DwgArc = DwgEntity & { center: DwgPoint; radius: number; startAngle: number; endAngle: number };
type DwgCircle = DwgEntity & { center: DwgPoint; radius: number };
type DwgSpline = DwgEntity & { controlPoints?: DwgPoint[]; fitPoints?: DwgPoint[] };
type DwgText = DwgEntity & { text: string; startPoint?: DwgPoint; insertionPoint?: DwgPoint; endPoint?: DwgPoint; textHeight?: number; rotation?: number; halign?: number; valign?: number; attachmentPoint?: number; extentsWidth?: number };
type DwgHatch = DwgEntity & { boundaryPaths?: Array<{ edges?: Array<{ type?: number; start?: DwgPoint; end?: DwgPoint; center?: DwgPoint; radius?: number; startAngle?: number; endAngle?: number; isCCW?: number }>; vertices?: Array<DwgPoint & { bulge?: number }>; isClosed?: number }> };
type DwgBlock = { name: string; basePoint: DwgPoint; entities: DwgEntity[] };
type DwgDatabase = {
  header: { INSUNITS?: number };
  entities: DwgEntity[];
  tables: { BLOCK_RECORD: { entries: DwgBlock[] } };
};

type LibreDwgInstance = {
  dwg_read_data(fileContent: string | ArrayBuffer, fileType: number): number | undefined;
  convert(data: number): DwgDatabase;
  dwg_free(data: number): void;
};

type LibreDwgModule = {
  LibreDwg: {
    create(filepath?: string): Promise<LibreDwgInstance>;
  };
};

let loading: Promise<LibreDwgInstance> | null = null;

function wasmDirectory() {
  if (typeof process !== "undefined" && process.versions?.node) {
    return `${process.cwd().replace(/\\/g, "/")}/node_modules/@mlightcad/libredwg-web/wasm`;
  }
  return "/vendor/libredwg";
}

function looksLikeDwg(bytes: ArrayBuffer) {
  if (bytes.byteLength < 6) return false;
  const header = String.fromCharCode(...new Uint8Array(bytes, 0, 6));
  return /^AC10\d\d$/.test(header);
}

async function loadLibreDwg() {
  const loaded = (await import("@mlightcad/libredwg-web")) as LibreDwgModule & { default?: LibreDwgModule };
  const LibreDwg = loaded.LibreDwg ?? loaded.default?.LibreDwg;
  if (!LibreDwg?.create) {
    throw new Error("This DWG could not be opened. Export it as DXF or PDF, then import that.");
  }
  return LibreDwg.create(wasmDirectory());
}

async function libreDwg() {
  if (!loading) {
    loading = loadLibreDwg().catch((error) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

function layerOf(entity: DwgEntity, fallback: string) {
  return entity.layer && entity.layer !== "0" ? entity.layer : fallback;
}

function textPoint(entity: DwgText): Point {
  const point = entity.startPoint ?? entity.insertionPoint ?? { x: 0, y: 0 };
  return [point.x, point.y];
}

function drawingFromDatabase(db: DwgDatabase) {
  const blocks = new Map(db.tables.BLOCK_RECORD.entries.map((entry) => [entry.name, entry]));
  const paths: CadPath[] = [];
  const labels: CadLabel[] = [];
  const symbols: CadSymbol[] = [];
  const hatches: CadHatchRing[] = [];
  let count = 0;

  const walk = (items: DwgEntity[], transform: (point: Point) => Point, depth: number, layer = "0", inFixture = false) => {
    for (let index = 0; index < items.length && count < 180000; index += 1) {
      const entity = items[index];
      if (entity.isInPaperSpace || entity.isVisible === false) continue;
      const name = layerOf(entity, layer);
      const clutter = isClutterLayer(name);
      const put = (points: Point[]) => {
        if (points.length < 2 || clutter) return;
        paths.push(markPath(points.map(transform), name));
        count += 1;
      };

      if (entity.type === "LINE") {
        const line = entity as DwgLine;
        put([
          [line.startPoint.x, line.startPoint.y],
          [line.endPoint.x, line.endPoint.y],
        ]);
      } else if (entity.type === "LWPOLYLINE" || entity.type === "POLYLINE2D" || entity.type === "POLYLINE3D") {
        const polyline = entity as DwgLwPolyline | DwgPolyline;
        const vertices: Vertex[] = (polyline.vertices ?? []).map((vertex) => [vertex.x, vertex.y, vertex.bulge ?? 0]);
        put(pathFrom(vertices, Boolean(polyline.flag & 1)));
      } else if (entity.type === "CIRCLE") {
        const circle = entity as DwgCircle;
        put(arcPoints(circle.center.x, circle.center.y, circle.radius, 0, Math.PI * 2, true));
      } else if (entity.type === "ARC") {
        const arc = entity as DwgArc;
        const points = arcPoints(arc.center.x, arc.center.y, arc.radius, arc.startAngle, arc.endAngle, true);
        put(points);
        if (isDoorLayer(name) && points.length >= 2) put([points[0], points[points.length - 1]]);
      } else if (entity.type === "HATCH") {
        if (!clutter && isWallHatchLayer(name)) {
          for (const ring of hatchRings((entity as DwgHatch).boundaryPaths)) {
            hatches.push({ layer: name, ring: ring.map(transform) });
            count += 1;
          }
        }
      } else if (entity.type === "SPLINE") {
        const spline = entity as DwgSpline;
        const points = (spline.fitPoints?.length ? spline.fitPoints : spline.controlPoints) ?? [];
        put(points.map((point) => [point.x, point.y]));
      } else if (entity.type === "TEXT" || entity.type === "MTEXT" || entity.type === "ATTRIB") {
        const text = entity as DwgText;
        const point = textPoint(text);
        const height = text.textHeight || 1;
        const mapped = transform(point);
        const top = transform([point[0], point[1] + height]);
        const value = cleanCadText(String(text.text ?? ""));
        if (value) {
          const item: CadLabel = [mapped, Math.hypot(mapped[0] - top[0], mapped[1] - top[1]), value, entity.type];
          item.rotation = text.rotation ?? 0;
          item.width = text.extentsWidth;
          item.attachment = text.attachmentPoint ?? (text.halign === 1 || text.halign === 4 ? 5 : text.halign === 2 ? 3 : 1);
          labels.push(item);
        }
      } else if (entity.type === "INSERT" && depth < 8) {
        const insert = entity as DwgInsert;
        if (clutter && !fixtureForBlock(insert.name)) continue;
        const block = blocks.get(insert.name);
        if (!block) continue;
        const sx = insert.xScale || 1;
        const sy = insert.yScale || 1;
        const rotation = insert.rotation || 0;
        const cosine = Math.cos(rotation);
        const sine = Math.sin(rotation);
        const fixture = inFixture ? null : fixtureForBlock(insert.name);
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
          symbols.push([drawn.length ? [middle(0), middle(1)] : transform([insert.insertionPoint.x, insert.insertionPoint.y]), fixture]);
        }
      }
    }
  };

  walk(db.entities, (point) => point, 0);
  return assembleCadDrawing(paths, labels, symbols, db.header.INSUNITS ?? 0, hatches);
}

export async function readDwg(bytes: ArrayBuffer) {
  if (!looksLikeDwg(bytes)) {
    throw new Error("This DWG could not be opened. Export it as DXF or PDF, then import that.");
  }
  try {
    const libredwg = await libreDwg();
    const pointer = libredwg.dwg_read_data(bytes, 0);
    if (!pointer) {
      throw new Error("This DWG could not be opened. Export it as DXF or PDF, then import that.");
    }
    try {
      return drawingFromDatabase(libredwg.convert(pointer));
    } finally {
      libredwg.dwg_free(pointer);
    }
  } catch (error) {
    if (error instanceof Error && /DWG could not be opened|No lines were found/.test(error.message)) throw error;
    throw new Error("This DWG could not be opened. Export it as DXF or PDF, then import that.");
  }
}
