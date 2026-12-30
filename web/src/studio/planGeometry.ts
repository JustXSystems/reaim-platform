import { area, booleanOpWithPolyTree, ClipType, difference, EndType, FillRule, inflatePaths, intersect as overlap, JoinType, PolyTree64, rectClip, union as merge, type Path64, type Paths64, type PolyPath64 } from "clipper2-ts";
import { closeRing, polygonArea, polygonBox, type Ring } from "./roomShape";

/** A polygon of any shape. Holes are free-standing cores, columns, or rooms inside it. */
export type Shape = { ring: Ring; holes: Ring[] };

/** An opaque polygon set used between operations. */
export type Region = { readonly paths: Paths64 };

// Coordinates are metres on a tenth-of-a-millimetre grid. Whole-number clipping never fails on
// edges that nearly coincide, which CAD drawings are full of.
const GRID = 10_000;
const MITRE = 4;

const wrap = (paths: Paths64): Region => ({ paths });
const toPath = (ring: Ring): Path64 => closeRing(ring).map(([x, y]) => ({ x: Math.round(x * GRID), y: Math.round(y * GRID) }));
const toRing = (path: Path64): Ring => path.map((point) => [point.x / GRID, point.y / GRID] as [number, number]);

export const EMPTY: Region = wrap([]);

/** Untangles a ring that touches or crosses itself, then turns every loop the requested way. */
function loops(ring: Ring, hole: boolean): Paths64 {
  const path = toPath(ring);
  if (path.length < 3) return [];
  const clean = path.length > 4 ? merge([path], FillRule.EvenOdd) : [area(path) < 0 ? [...path].reverse() : path];
  return hole ? clean.map((item) => [...item].reverse()) : clean;
}

export function region(shapes: Shape[]): Region {
  const paths: Paths64 = [];
  for (const shape of shapes) {
    const outer = loops(shape.ring, false);
    const holes = shape.holes.flatMap((hole) => loops(hole, false));
    paths.push(...(holes.length ? difference(outer, holes, FillRule.NonZero) : outer));
  }
  return paths.length ? wrap(merge(paths, FillRule.NonZero)) : EMPTY;
}

export const fromRings = (rings: Ring[]) => region(rings.map((ring) => ({ ring, holes: [] })));

export const isEmpty = (item: Region) => item.paths.length === 0;

export function union(...items: Region[]): Region {
  const paths = items.flatMap((item) => item.paths);
  return paths.length ? wrap(merge(paths, FillRule.NonZero)) : EMPTY;
}

export function subtract(left: Region, right: Region): Region {
  return isEmpty(left) || isEmpty(right) ? left : wrap(difference(left.paths, right.paths, FillRule.NonZero));
}

export function intersect(left: Region, right: Region): Region {
  return isEmpty(left) || isEmpty(right) ? EMPTY : wrap(overlap(left.paths, right.paths, FillRule.NonZero));
}

export function grow(item: Region, distance: number, round = false): Region {
  if (isEmpty(item) || !distance) return item;
  return wrap(inflatePaths(item.paths, distance * GRID, round ? JoinType.Round : JoinType.Miter, EndType.Polygon, MITRE, round ? 10 : 0));
}

/** Bridges gaps up to twice the reach and leaves every other edge where it was. */
export const seal = (item: Region, reach: number) => union(item, grow(grow(item, reach), -reach));

/** The part of a region inside a rectangle. Much quicker than a full overlay. */
export const within = (item: Region, box: { x: number; y: number; w: number; d: number }): Region =>
  wrap(rectClip({ left: Math.floor(box.x * GRID), top: Math.floor(box.y * GRID), right: Math.ceil((box.x + box.w) * GRID), bottom: Math.ceil((box.y + box.d) * GRID) }, item.paths));

/** Removes slivers thinner than twice the reach. */
export const open = (item: Region, reach: number) => intersect(item, grow(grow(item, -reach), reach));

export function shapesOf(item: Region): Shape[] {
  if (isEmpty(item)) return [];
  const tree = new PolyTree64();
  booleanOpWithPolyTree(ClipType.Union, item.paths, null, tree, FillRule.NonZero);
  const out: Shape[] = [];
  const visit = (node: PolyPath64) => {
    for (let index = 0; index < node.count; index += 1) {
      const outer = node.child(index);
      const holes: Ring[] = [];
      for (let inner = 0; inner < outer.count; inner += 1) {
        const hole = outer.child(inner);
        if (hole.poly) holes.push(toRing(hole.poly));
        visit(hole);
      }
      if (outer.poly && outer.poly.length > 2) out.push({ ring: toRing(outer.poly), holes });
    }
  };
  visit(tree);
  return out;
}

/** Fills every hole, which turns a closed wall loop into the floor it encloses. */
export const filled = (item: Region) => fromRings(shapesOf(item).map((shape) => shape.ring));

export const shapeArea = (shape: Shape) => polygonArea(shape.ring) - shape.holes.reduce((sum, hole) => sum + polygonArea(hole), 0);
export const regionArea = (item: Region) => shapesOf(item).reduce((sum, shape) => sum + shapeArea(shape), 0);
type RingIndex = { x0: number; y0: number; x1: number; y1: number; band: number; rows: number[][] };
const indexes = new WeakMap<Ring, RingIndex>();

/** Sorts the edges of a ring into horizontal bands, so a point is only tested against the few beside it. */
function indexOf(ring: Ring): RingIndex {
  const box = polygonBox(ring);
  const count = Math.max(1, Math.ceil(ring.length / 3));
  const band = box.d / count || 1;
  const rows: number[][] = Array.from({ length: count }, () => []);
  const row = (y: number) => Math.max(0, Math.min(count - 1, Math.floor((y - box.y) / band)));
  ring.forEach(([, y], at) => {
    const other = ring[(at + ring.length - 1) % ring.length][1];
    for (let index = row(Math.min(y, other)); index <= row(Math.max(y, other)); index += 1) rows[index].push(at);
  });
  return { x0: box.x, y0: box.y, x1: box.x + box.w, y1: box.y + box.d, band, rows };
}

/** Shapes never change after they are made, so each ring is indexed once. */
function ringHas(ring: Ring, x: number, y: number) {
  let index = indexes.get(ring);
  if (!index) indexes.set(ring, (index = indexOf(ring)));
  if (x < index.x0 || y < index.y0 || x > index.x1 || y > index.y1) return false;
  let inside = false;
  for (const at of index.rows[Math.max(0, Math.min(index.rows.length - 1, Math.floor((y - index.y0) / index.band)))]) {
    const a = ring[at];
    const b = ring[at ? at - 1 : ring.length - 1];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1] + 1e-12) + a[0]) inside = !inside;
  }
  return inside;
}
export const shapeHas = (shape: Shape, x: number, y: number) => ringHas(shape.ring, x, y) && !shape.holes.some((hole) => ringHas(hole, x, y));

export function strip(from: [number, number], to: [number, number], width: number, extend = 0): Ring {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  const ux = (to[0] - from[0]) / length;
  const uy = (to[1] - from[1]) / length;
  const [nx, ny] = [(-uy * width) / 2, (ux * width) / 2];
  const a = [from[0] - ux * extend, from[1] - uy * extend];
  const b = [to[0] + ux * extend, to[1] + uy * extend];
  return [
    [a[0] + nx, a[1] + ny],
    [b[0] + nx, b[1] + ny],
    [b[0] - nx, b[1] - ny],
    [a[0] - nx, a[1] - ny],
  ];
}

export function convexHull(points: Ring): Ring {
  const sorted = [...points].sort((left, right) => left[0] - right[0] || left[1] - right[1]);
  if (sorted.length < 3) return sorted;
  const half = (list: Ring) => {
    const out: Ring = [];
    for (const point of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]];
        if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(point);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

export type OrientedBox = { x: number; y: number; long: number; short: number; angle: number };

/** Smallest rectangle around a shape. The angle is that of its long side, from 0 up to pi. */
export function orientedBox(points: Ring): OrientedBox {
  const hull = convexHull(points);
  let best: OrientedBox & { area: number } = { x: hull[0]?.[0] ?? 0, y: hull[0]?.[1] ?? 0, long: 0, short: 0, angle: 0, area: Infinity };
  for (let index = 0; index < hull.length; index += 1) {
    const [a, b] = [hull[index], hull[(index + 1) % hull.length]];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of hull) {
      const [u, v] = [x * c + y * s, -x * s + y * c];
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const [w, d] = [u1 - u0, v1 - v0];
    if (w * d >= best.area - 1e-9) continue;
    const [u, v] = [(u0 + u1) / 2, (v0 + v1) / 2];
    const turned = w >= d ? angle : angle + Math.PI / 2;
    best = { x: u * c - v * s, y: u * s + v * c, long: Math.max(w, d), short: Math.min(w, d), angle: ((turned % Math.PI) + Math.PI) % Math.PI, area: w * d };
  }
  return { x: best.x, y: best.y, long: best.long, short: best.short, angle: best.angle };
}

export function edgeDistance(shape: Shape, x: number, y: number) {
  let best = Infinity;
  for (const ring of [shape.ring, ...shape.holes]) {
    for (let index = 0; index < ring.length; index += 1) {
      const a = ring[index];
      const b = ring[index + 1 < ring.length ? index + 1 : 0];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      const ox = x - a[0] - t * dx;
      const oy = y - a[1] - t * dy;
      best = Math.min(best, ox * ox + oy * oy);
    }
  }
  return Math.sqrt(best);
}

/** The point with the most clear space around it, so a label never sits on a wall. */
export function labelPoint(shape: Shape): { x: number; y: number; clear: number } {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of shape.ring) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  let best = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, clear: -1 };
  let step = Math.max(x1 - x0, y1 - y0) / 24;
  const scan = (cx0: number, cy0: number, cx1: number, cy1: number, by: number) => {
    for (let y = cy0; y <= cy1 + 1e-9; y += by) {
      for (let x = cx0; x <= cx1 + 1e-9; x += by) {
        if (!shapeHas(shape, x, y)) continue;
        const clear = edgeDistance(shape, x, y);
        if (clear > best.clear) best = { x, y, clear };
      }
    }
  };
  scan(x0 + step / 2, y0 + step / 2, x1, y1, step);
  if (best.clear < 0) {
    step /= 4;
    scan(x0 + step / 2, y0 + step / 2, x1, y1, step);
  }
  for (let pass = 0; pass < 3; pass += 1) {
    const { x, y } = best;
    scan(x - step, y - step, x + step, y + step, step / 3);
    step /= 3;
  }
  return best;
}

/** Drops points on straight runs. Every dropped point stays within the tolerance, so corners made of tiny steps survive. */
export function tidyRing(ring: Ring, tolerance = 0.002): Ring {
  const points = closeRing(ring);
  if (points.length < 4) return points;
  // Start at the point farthest from another one, which is always a real corner.
  const farthest = (from: [number, number]) => points.reduce((best, point, index) => (Math.hypot(point[0] - from[0], point[1] - from[1]) > Math.hypot(points[best][0] - from[0], points[best][1] - from[1]) ? index : best), 0);
  const first = farthest(points[0]);
  const loop = [...points.slice(first), ...points.slice(0, first), points[first]];
  const keep = new Set([0, loop.length - 1]);
  const second = (farthest(points[first]) - first + points.length) % points.length;
  const stack: Array<[number, number]> = [[0, second], [second, loop.length - 1]];
  keep.add(second);
  while (stack.length) {
    const [from, to] = stack.pop()!;
    const [[ax, ay], [bx, by]] = [loop[from], loop[to]];
    const [dx, dy] = [bx - ax, by - ay];
    let [worst, off] = [-1, tolerance];
    for (let index = from + 1; index < to; index += 1) {
      const [x, y] = loop[index];
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      const gap = Math.hypot(x - ax - t * dx, y - ay - t * dy);
      if (gap > off) [worst, off] = [index, gap];
    }
    if (worst < 0) continue;
    keep.add(worst);
    stack.push([from, worst], [worst, to]);
  }
  const out = loop.filter((_, index) => index < loop.length - 1 && keep.has(index));
  return out.length < 3 ? points : out;
}

/** One straight wall of a room. `n` points into the room. */
export type WallEdge = { a: [number, number]; u: [number, number]; n: [number, number]; length: number };

const signed = (ring: Ring) => ring.reduce((sum, [x, y], index) => sum + x * ring[(index + 1) % ring.length][1] - ring[(index + 1) % ring.length][0] * y, 0);
export const clockwise = (ring: Ring): Ring => (signed(ring) < 0 ? [...ring].reverse() : ring);

/** The straight walls of a room, longest first. Small steps in a drawn wall are ignored. */
export function wallEdges(source: Ring): WallEdge[] {
  const ring = clockwise(tidyRing(source, 0.08));
  return ring
    .map((a, index): WallEdge => {
      const b = ring[(index + 1) % ring.length];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const u: [number, number] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      return { a, u, n: [-u[1], u[0]], length };
    })
    .filter((edge) => edge.length > 0.3)
    .sort((left, right) => right.length - left.length);
}
