import type { CadHatchRing, CadPath, Point } from "./cadDraw";
import { orientedBox } from "./planGeometry";
import { polygonArea, polygonPerimeter } from "./roomShape";

const WALL = "WALL-BY-SHAPE";
const DOOR = "DOOR-BY-SHAPE";
const COLUMN = "COLUMN-BY-SHAPE";
/** Thinnest and thickest gap between the two faces of one wall, in metres. */
const [THIN, THICK] = [0.06, 0.42];

type Edge = { path: CadPath; a: Point; b: Point; ux: number; uy: number; len: number; paired: number };

/** A quarter circle the size of a door leaf. */
export function isDoorSwing(path: CadPath, metre: number) {
  if (path.length < 6) return false;
  const [a, b] = [path[0], path[path.length - 1]];
  const m = path[Math.floor(path.length / 2)];
  const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1]));
  if (Math.abs(d) < 1e-9) return false;
  const [a2, m2, b2] = [a, m, b].map(([x, y]) => x * x + y * y);
  const center: Point = path.arc ? [path.arc.x, path.arc.y] : [(a2 * (m[1] - b[1]) + m2 * (b[1] - a[1]) + b2 * (a[1] - m[1])) / d, (a2 * (b[0] - m[0]) + m2 * (a[0] - b[0]) + b2 * (m[0] - a[0])) / d];
  const r = Math.hypot(a[0] - center[0], a[1] - center[1]);
  if (r < 0.55 * metre || r > 1.3 * metre || path.some(([x, y]) => Math.abs(Math.hypot(x - center[0], y - center[1]) - r) > r * 0.04)) return false;
  const chord = Math.hypot(a[0] - b[0], a[1] - b[1]) / r;
  return chord > 1.2 && chord < 1.6;
}

/** Measures how much of every line runs beside a parallel one at the distance of a wall's thickness. */
function pairEdges(paths: CadPath[], metre: number) {
  const edges: Edge[] = [];
  for (const path of paths) {
    for (let index = 1; index < path.length; index += 1) {
      const [a, b] = [path[index - 1], path[index]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len >= 0.4 * metre && len < 500 * metre) edges.push({ path, a, b, ux: (b[0] - a[0]) / len, uy: (b[1] - a[1]) / len, len, paired: 0 });
    }
  }
  const size = 2 * metre;
  const grid = new Map<string, number[]>();
  const cellsOf = ({ a, ux, uy, len }: Edge) => {
    const keys = new Set<string>();
    for (let at = 0; at <= len + size / 2; at += size / 2) {
      const t = Math.min(at, len);
      keys.add(`${Math.floor((a[0] + ux * t) / size)}:${Math.floor((a[1] + uy * t) / size)}`);
    }
    return keys;
  };
  edges.forEach((edge, index) => cellsOf(edge).forEach((key) => (grid.get(key) ?? grid.set(key, []).get(key)!).push(index)));
  edges.forEach((edge, index) => {
    const near = new Set<number>();
    for (const key of cellsOf(edge)) {
      const [x, y] = key.split(":").map(Number);
      for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) for (const other of grid.get(`${x + dx}:${y + dy}`) ?? []) near.add(other);
    }
    for (const at of near) {
      const other = edges[at];
      if (at === index || Math.abs(edge.ux * other.uy - edge.uy * other.ux) > 0.03) continue;
      const along = ([x, y]: Point) => (x - edge.a[0]) * edge.ux + (y - edge.a[1]) * edge.uy;
      const gap = Math.abs((other.a[1] - edge.a[1]) * edge.ux - (other.a[0] - edge.a[0]) * edge.uy);
      if (gap < THIN * metre || gap > THICK * metre) continue;
      const [from, to] = [along(other.a), along(other.b)].sort((left, right) => left - right);
      edge.paired = Math.max(edge.paired, Math.min(edge.len, to) - Math.max(0, from));
    }
  });
  return edges;
}

/** Starts from the long paired lines and follows the shorter ones joined to them. Paired lines standing alone are furniture. */
function wallNetwork(edges: Edge[], metre: number) {
  const reach = 0.08 * metre;
  const cell = (value: number) => Math.floor(value / reach);
  const ends = new Map<string, Edge[]>();
  const pool = edges.filter((edge) => edge.paired > Math.max(0.3 * metre, edge.len * 0.4));
  for (const edge of pool) for (const [x, y] of [edge.a, edge.b]) (ends.get(`${cell(x)}:${cell(y)}`) ?? ends.set(`${cell(x)}:${cell(y)}`, []).get(`${cell(x)}:${cell(y)}`)!).push(edge);
  const kept = new Set(pool.filter((edge) => edge.paired > 1.5 * metre));
  const queue = [...kept];
  while (queue.length) {
    const edge = queue.pop()!;
    for (const [x, y] of [edge.a, edge.b]) {
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dy = -1; dy <= 1; dy += 1) {
          for (const next of ends.get(`${cell(x) + dx}:${cell(y) + dy}`) ?? []) {
            if (kept.has(next)) continue;
            kept.add(next);
            queue.push(next);
          }
        }
      }
    }
  }
  return new Set([...kept].map((edge) => edge.path));
}

/** What the lines on each layer look like: how long they are, how many run in pairs, and how far they reach. */
export function layerEvidence(paths: CadPath[], metre: number) {
  const doors = new Set(paths.filter((path) => isDoorSwing(path, metre)));
  // A door block holds a few lines. A whole building can also be one block, and its walls are not part of a door.
  const sizes = new Map<number, number>();
  for (const path of paths) if (path.group) sizes.set(path.group, (sizes.get(path.group) ?? 0) + 1);
  const doorGroups = new Set([...doors].flatMap((path) => (path.group && sizes.get(path.group)! < 40 ? [path.group] : [])));
  const isDoor = (path: CadPath) => doors.has(path) || Boolean(path.group && doorGroups.has(path.group) && path.length <= 8);
  const edges = pairEdges(paths.filter((path) => !isDoor(path)), metre);

  const layers = new Map<string, { total: number; paired: number; long: number; span: number; box: [number, number, number, number] }>();
  for (const edge of edges) {
    const layer = layers.get(edge.path.layer ?? "0") ?? { total: 0, paired: 0, long: 0, span: 0, box: [Infinity, Infinity, -Infinity, -Infinity] as [number, number, number, number] };
    layer.total += edge.len / metre;
    layer.box = [Math.min(layer.box[0], edge.a[0], edge.b[0]), Math.min(layer.box[1], edge.a[1], edge.b[1]), Math.max(layer.box[2], edge.a[0], edge.b[0]), Math.max(layer.box[3], edge.a[1], edge.b[1])];
    layer.span = Math.max(layer.box[2] - layer.box[0], layer.box[3] - layer.box[1]) / metre;
    if (edge.paired > edge.len * 0.5) {
      layer.paired += edge.len / metre;
      if (edge.len > 1.5 * metre) layer.long += edge.len / metre;
    }
    layers.set(edge.path.layer ?? "0", layer);
  }
  return { layers, edges, doors, isDoor };
}

/**
 * Finds walls and doors by their shape, for drawings whose layer names say nothing about them.
 * A layer is a wall layer when most of its longer lines run in pairs a wall's thickness apart.
 * When one layer mixes everything there are two readings, first with each line judged alone and then with the layer taken whole.
 */
export function inferLayers(paths: CadPath[], hatches: CadHatchRing[], metre: number): Array<{ paths: CadPath[]; hatches: CadHatchRing[] }> {
  const { layers, edges, doors, isDoor } = layerEvidence(paths, metre);
  const walled = [...layers].filter(([, { total, paired, long, span }]) => long > 6 && span > 5 && paired > total * 0.5 && long > paired * 0.3).map(([name]) => name);
  // A layer that also holds many of the doors was used for everything, so it may hold furniture too.
  const swings = (name: string) => [...doors].filter((path) => (path.layer ?? "0") === name).length;
  const mixed = new Set(walled.filter((name) => swings(name) > doors.size * 0.25));
  const pure = new Set(walled.filter((name) => !mixed.has(name)));
  const alone = pure.size && !mixed.size ? new Set<CadPath>() : wallNetwork(pure.size ? edges.filter((edge) => mixed.has(edge.path.layer ?? "0")) : edges, metre);

  // Each layer stays apart from the others, because one may be filled in and the next drawn in outline.
  const order = [...new Set([...paths, ...hatches].map((item) => item.layer ?? "0"))];
  const wallName = (layer = "0") => `${WALL}-${order.indexOf(layer)}`;
  const relabel = (path: CadPath, layer: string, kind: "wall" | "open" | "fine"): CadPath => {
    const copy = [...path] as CadPath;
    return Object.assign(copy, { layer, kind, wl: kind === "wall", ...(path.arc ? { arc: path.arc } : {}), ...(path.group ? { group: path.group } : {}) });
  };
  const structureOf = (hatch: CadHatchRing, whole: Set<string>) => {
    const area = polygonArea(hatch.ring) - (hatch.holes ?? []).reduce((sum, hole) => sum + polygonArea(hole), 0);
    const rim = [hatch.ring, ...(hatch.holes ?? [])].reduce((sum, ring) => sum + polygonPerimeter(ring), 0);
    const box = orientedBox(hatch.ring);
    const column = hatch.solid && box.short > 0.25 * metre && box.long < 1.6 * metre && box.long < box.short * 1.7;
    // Twice the area over the rim is the thickness of anything long and thin.
    const thickness = (2 * area) / Math.max(rim, 1e-9);
    if (column) return COLUMN;
    return whole.has(hatch.layer) && box.long > 0.6 * metre && thickness > 0.05 * metre && thickness < THICK * metre ? wallName(hatch.layer) : null;
  };
  const reading = (whole: Set<string>, single: Set<CadPath>) => ({
    paths: paths.map((path) => (isDoor(path) ? relabel(path, DOOR, "open") : whole.has(path.layer ?? "0") || single.has(path) ? relabel(path, wallName(path.layer), "wall") : path)),
    hatches: hatches.flatMap((hatch) => {
      if (!hatch.unknown) return [hatch];
      const layer = structureOf(hatch, whole);
      return layer ? [{ ...hatch, layer, unknown: false }] : [];
    }),
  });
  return [...(pure.size || alone.size ? [reading(pure, alone)] : []), ...(mixed.size ? [reading(new Set(walled), new Set())] : [])];
}

const UNITS = [0.001, 1, 0.0254, 0.01, 0.3048];

/** Works out the size of one drawing unit when the file does not say, or says something impossible. */
export function inferUnit(paths: CadPath[], span: number, declared: number | undefined): number {
  const plausible = (unit: number) => span * unit >= 4 && span * unit <= 400;
  // Doors are the one thing drawn at nearly the same size everywhere.
  const doorsAt = (unit: number) => paths.filter((path) => isDoorSwing(path, 1 / unit)).length;
  // A building over 150 m long is rare enough to ask for a door as proof.
  if (declared && plausible(declared) && (span * declared <= 150 || doorsAt(declared))) return declared;
  // A large site can still be what the file says it is, but nothing drawn as one plan is kilometres wide.
  const possible = Boolean(declared && span * declared >= 1 && span * declared <= 2000);
  const scored = UNITS.filter((unit) => plausible(unit) || (unit === declared && possible)).map((unit) => ({ unit, doors: doorsAt(unit) }));
  const best = scored.sort((left, right) => right.doors - left.doors || Number(right.unit === declared) - Number(left.unit === declared))[0];
  if (best && best.doors > 1) return best.unit;
  return declared && possible ? declared : span > 1000 ? 0.001 : 1;
}
