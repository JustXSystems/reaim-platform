import ArrayList from "jsts/java/util/ArrayList.js";
import Coordinate from "jsts/org/locationtech/jts/geom/Coordinate.js";
import GeometryFactory from "jsts/org/locationtech/jts/geom/GeometryFactory.js";
import IntersectionAdder from "jsts/org/locationtech/jts/noding/IntersectionAdder.js";
import MCIndexNoder from "jsts/org/locationtech/jts/noding/MCIndexNoder.js";
import NodedSegmentString from "jsts/org/locationtech/jts/noding/NodedSegmentString.js";
import RobustLineIntersector from "jsts/org/locationtech/jts/algorithm/RobustLineIntersector.js";
import OverlayOp from "jsts/org/locationtech/jts/operation/overlay/OverlayOp.js";
import Polygonizer from "jsts/org/locationtech/jts/operation/polygonize/Polygonizer.js";
import CascadedPolygonUnion from "jsts/org/locationtech/jts/operation/union/CascadedPolygonUnion.js";
import { classifyLabel } from "./planLabels";
import { nextEntityId } from "./ids";
import { closeRing, fitRoomToPoly, pointInPolygon, polygonArea, polygonBox, polygonCentroid, polygonPerimeter, type Ring } from "./roomShape";
import { hatchEdgePaths, scaleCadModel, structuralCadPaths, type CadModel } from "./cadModel";
import type { DoorSide, Entity, RoomKind } from "./types";
import type { Point } from "./cadDraw";

const SNAP = 0.03;
const MIN_ROOM = 1.15;
const MIN_WIDTH = 0.42;

type Face = {
  poly: Ring;
  area: number;
  geom: { getArea(): number; contains(other: unknown): boolean };
};

function keyOf(point: Point) {
  return `${Math.round(point[0] / SNAP)}:${Math.round(point[1] / SNAP)}`;
}

function snapPoint(point: Point): Point {
  return [Math.round(point[0] / SNAP) * SNAP, Math.round(point[1] / SNAP) * SNAP];
}

function swingChord(path: Point[]) {
  if (path.length < 8) return null;
  const chord = Math.hypot(path[0][0] - path[path.length - 1][0], path[0][1] - path[path.length - 1][1]);
  if (chord < 0.5 || chord > 1.7) return null;
  const mid = path[Math.floor(path.length / 2)];
  const rise = projectToSegment(mid, path[0], path[path.length - 1]).dist;
  return rise > 0.15 ? ([path[0], path[path.length - 1]] as Point[]) : null;
}

function circleCenter(a: Point, b: Point, c: Point): Point | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-8) return null;
  const a2 = a[0] * a[0] + a[1] * a[1];
  const b2 = b[0] * b[0] + b[1] * b[1];
  const c2 = c[0] * c[0] + c[1] * c[1];
  return [(a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d, (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d];
}

function distToWalls(point: Point, walls: Point[][]) {
  let best = Infinity;
  for (const path of walls) {
    for (let index = 1; index < path.length; index += 1) {
      best = Math.min(best, projectToSegment(point, path[index - 1], path[index]).dist);
    }
  }
  return best;
}

function doorFrame(path: Point[]) {
  if (path.length < 4 || path.length > 6) return null;
  const box = polygonBox(path as Ring);
  const long = Math.max(box.w, box.d);
  const short = Math.min(box.w, box.d);
  if (long < 0.55 || long > 1.75 || short > 0.48) return null;
  return path;
}

function doorOpening(path: Point[], walls: Point[][]) {
  if (!swingChord(path)) return null;
  const start = path[0];
  const end = path[path.length - 1];
  const mid = path[Math.floor(path.length / 2)];
  const hinge = circleCenter(start, mid, end);
  if (!hinge) return null;
  const radius = Math.hypot(start[0] - hinge[0], start[1] - hinge[1]);
  if (radius < 0.5 || radius > 1.45) return null;
  const closed = distToWalls(start, walls) <= distToWalls(end, walls) ? start : end;
  return [hinge, closed] as Point[];
}

function uniquePoints(points: Point[]) {
  const cleaned: Point[] = [];
  for (const point of points.map(snapPoint)) {
    const last = cleaned[cleaned.length - 1];
    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) >= SNAP * 0.6) cleaned.push(point);
  }
  return cleaned;
}

function projectToSegment(point: Point, start: Point, end: Point) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = dx * dx + dy * dy;
  if (length < 1e-9) return { point: start, dist: Math.hypot(point[0] - start[0], point[1] - start[1]), t: 0 };
  const t = Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / length));
  const hit: Point = [start[0] + dx * t, start[1] + dy * t];
  return { point: hit, dist: Math.hypot(point[0] - hit[0], point[1] - hit[1]), t };
}

function snapEndsToWalls(paths: Point[][], reach: number) {
  const bridges: Point[][] = [];
  for (let index = 0; index < paths.length; index += 1) {
    const path = paths[index];
    if (path.length < 2) continue;
    for (const at of [0, path.length - 1]) {
      const origin = path[at];
      let best: { point: Point; dist: number } | null = null;
      for (let other = 0; other < paths.length; other += 1) {
        if (other === index) continue;
        const line = paths[other];
        for (let step = 1; step < line.length; step += 1) {
          const hit = projectToSegment(origin, line[step - 1], line[step]);
          if (hit.dist < SNAP * 0.4 || hit.dist > reach) continue;
          if (hit.t < 0.02 || hit.t > 0.98) continue;
          if (!best || hit.dist < best.dist) best = hit;
        }
      }
      if (!best) continue;
      bridges.push([origin, best.point]);
      path[at] = best.point;
    }
  }
  return bridges;
}

function raySegment(origin: Point, dir: Point, start: Point, end: Point) {
  const sx = end[0] - start[0];
  const sy = end[1] - start[1];
  const denom = dir[0] * sy - dir[1] * sx;
  if (Math.abs(denom) < 1e-9) return null;
  const qx = start[0] - origin[0];
  const qy = start[1] - origin[1];
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * dir[1] - qy * dir[0]) / denom;
  if (t <= 0.04 || u < 0.02 || u > 0.98) return null;
  return { point: [origin[0] + dir[0] * t, origin[1] + dir[1] * t] as Point, dist: t };
}

function extendTowardWalls(ends: Point[][], walls: Point[][], reach: number) {
  const bridges: Point[][] = [];
  for (const path of ends) {
    if (path.length < 2) continue;
    if (Math.hypot(path[0][0] - path[path.length - 1][0], path[0][1] - path[path.length - 1][1]) < SNAP) continue;
    for (const at of [0, path.length - 1]) {
      const origin = path[at];
      const prev = path[at === 0 ? 1 : path.length - 2];
      const dx = origin[0] - prev[0];
      const dy = origin[1] - prev[1];
      const length = Math.hypot(dx, dy);
      if (length < SNAP) continue;
      const dir: Point = [dx / length, dy / length];
      let best: { point: Point; dist: number } | null = null;
      for (const line of walls) {
        for (let step = 1; step < line.length; step += 1) {
          const hit = raySegment(origin, dir, line[step - 1], line[step]);
          if (!hit || hit.dist > reach) continue;
          if (!best || hit.dist < best.dist) best = hit;
        }
      }
      if (best) bridges.push([origin, best.point]);
    }
  }
  return bridges;
}

function closeDoorGaps(paths: Point[][]) {
  const ends = new Map<string, { point: Point; count: number; dir: Point }>();
  const remember = (point: Point, other: Point) => {
    const key = keyOf(point);
    const current = ends.get(key);
    if (current) current.count += 1;
    else ends.set(key, { point, count: 1, dir: [other[0] - point[0], other[1] - point[1]] });
  };
  for (const path of paths) {
    if (path.length < 2) continue;
    remember(path[0], path[1]);
    remember(path[path.length - 1], path[path.length - 2]);
  }
  const dangling = [...ends.values()].filter((item) => item.count === 1);
  const used = new Set<string>();
  const chords: Point[][] = [];
  for (let i = 0; i < dangling.length; i += 1) {
    const left = dangling[i];
    const leftKey = keyOf(left.point);
    if (used.has(leftKey)) continue;
    let best: { index: number; dist: number } | null = null;
    for (let j = i + 1; j < dangling.length; j += 1) {
      const right = dangling[j];
      if (used.has(keyOf(right.point))) continue;
      const dist = Math.hypot(right.point[0] - left.point[0], right.point[1] - left.point[1]);
      if (dist < 0.55 || dist > 1.35) continue;
      if (!best || dist < best.dist) best = { index: j, dist };
    }
    if (!best) continue;
    const right = dangling[best.index];
    used.add(leftKey);
    used.add(keyOf(right.point));
    chords.push([left.point, right.point]);
  }
  return chords;
}

function nodedLines(paths: Point[][]) {
  const factory = new GeometryFactory();
  const segments = new ArrayList([]);
  for (const path of paths) {
    const cleaned = uniquePoints(path);
    if (cleaned.length < 2) continue;
    segments.add(new NodedSegmentString(cleaned.map(([x, y]) => new Coordinate(x, y)), null));
  }
  if (!segments.size()) return [];
  const noder = new MCIndexNoder();
  noder.setSegmentIntersector(new IntersectionAdder(new RobustLineIntersector()));
  noder.computeNodes(segments);
  const noded = noder.getNodedSubstrings();
  const lines = [];
  for (let cursor = noded.iterator(); cursor.hasNext(); ) {
    const coords = cursor.next().getCoordinates();
    if (coords.length >= 2) lines.push(factory.createLineString(coords));
  }
  return lines;
}

function ringFromGeometry(geometry: { getExteriorRing?: () => { getCoordinates(): Array<{ x: number; y: number }> }; getCoordinates?: () => Array<{ x: number; y: number }> }): Ring {
  const ring = geometry.getExteriorRing?.().getCoordinates?.() ?? geometry.getCoordinates?.() ?? [];
  return closeRing(ring.map((point) => [point.x, point.y] as [number, number]));
}

function geometryList(value: unknown): unknown[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  const collection = value as { toArray?: () => unknown[]; array?: unknown[]; getNumGeometries?: () => number; getGeometryN?: (index: number) => unknown };
  if (typeof collection.toArray === "function") return collection.toArray();
  if (Array.isArray(collection.array)) return collection.array;
  if (typeof collection.getNumGeometries === "function" && collection.getNumGeometries() > 1) {
    return Array.from({ length: collection.getNumGeometries() }, (_, index) => collection.getGeometryN?.(index));
  }
  return [value];
}

function polygonsOf(geometry: unknown): Face[] {
  const faces: Face[] = [];
  for (const item of geometryList(geometry)) {
    const part = item as Face["geom"] & {
      getExteriorRing?: () => { getCoordinates(): Array<{ x: number; y: number }> };
      getCoordinates?: () => Array<{ x: number; y: number }>;
      getArea?: () => number;
      getNumGeometries?: () => number;
    };
    if (!part) continue;
    if (!part.getArea && part.getNumGeometries) {
      faces.push(...polygonsOf(part));
      continue;
    }
    if (!part.getArea) continue;
    const poly = ringFromGeometry(part);
    const area = Math.abs(part.getArea());
    if (poly.length >= 3 && area >= 0.2) faces.push({ poly, area, geom: part });
  }
  return faces;
}

function usableRoom(face: Face, floor: number) {
  if (face.area < MIN_ROOM || face.area > floor * 0.96) return false;
  const width = (2 * face.area) / Math.max(polygonPerimeter(face.poly), 0.001);
  return width >= MIN_WIDTH;
}

function subtractChildren(faces: Face[]) {
  const kept = [...faces].sort((left, right) => left.area - right.area);
  const rooms: Face[] = [];
  for (const face of kept) {
    const children = rooms.filter((room) => pointInPolygon(polygonCentroid(room.poly), face.poly, 0.02));
    if (!children.length) {
      rooms.push(face);
      continue;
    }
    const childArea = children.reduce((sum, child) => sum + child.area, 0);
    if (childArea < face.area * 0.18) {
      rooms.push(face);
      continue;
    }
    try {
      const union =
        children.length === 1
          ? (children[0].geom as never)
          : CascadedPolygonUnion.union(children.map((child) => child.geom) as never);
      const leftover = OverlayOp.difference(face.geom as never, union);
      for (const piece of polygonsOf(leftover as never)) {
        if (usableRoom(piece, face.area / 0.5)) rooms.push(piece);
      }
    } catch {
      // Keep the enclosed child rooms when leftover circulation cannot be cut cleanly.
    }
  }
  return rooms;
}

function doorSide(poly: Ring): DoorSide {
  const box = polygonBox(poly);
  if (box.w >= box.d) return box.y + box.d / 2 > 0 ? "s" : "n";
  return "s";
}

function simplifyRing(poly: Ring, tol: number) {
  if (poly.length < 4) return poly;
  const kept: Ring = [poly[0]];
  for (let index = 1; index < poly.length; index += 1) {
    const prev = kept[kept.length - 1];
    const current = poly[index];
    const next = poly[(index + 1) % poly.length];
    const area = Math.abs((current[0] - prev[0]) * (next[1] - prev[1]) - (current[1] - prev[1]) * (next[0] - prev[0]));
    const span = Math.hypot(next[0] - prev[0], next[1] - prev[1]) || 1;
    if (area / span >= tol || index === poly.length - 1) kept.push(current);
  }
  return closeRing(kept);
}

function snapRingToWalls(poly: Ring, paths: Point[][], reach: number) {
  return poly.map((point) => {
    let best: { point: Point; dist: number } | null = null;
    for (const path of paths) {
      for (let index = 1; index < path.length; index += 1) {
        const hit = projectToSegment(point, path[index - 1], path[index]);
        if (hit.dist > reach) continue;
        if (!best || hit.dist < best.dist) best = hit;
      }
    }
    return (best?.point ?? point) as [number, number];
  });
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point) {
  const orient = (p: Point, q: Point, r: Point) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

function ringSelfIntersects(poly: Ring) {
  const ring = poly.length > 1 && poly[0][0] === poly[poly.length - 1][0] && poly[0][1] === poly[poly.length - 1][1] ? poly.slice(0, -1) : poly;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    for (let j = i + 1; j < ring.length; j += 1) {
      if (Math.abs(i - j) <= 1 || (i === 0 && j === ring.length - 1)) continue;
      const c = ring[j];
      const d = ring[(j + 1) % ring.length];
      if (segmentsCross(a, b, c, d)) return true;
    }
  }
  return false;
}

function safeSnappedRing(simplified: Ring, paths: Point[][], reach: number) {
  const snapped = closeRing(snapRingToWalls(simplified, paths, reach));
  const rawArea = polygonArea(simplified);
  const snappedArea = polygonArea(snapped);
  if (ringSelfIntersects(snapped) || Math.abs(snappedArea - rawArea) > Math.max(1.4, rawArea * 0.14)) return closeRing(simplified);
  return snapped;
}

function fillRing(wall: Uint8Array, width: number, height: number, scale: number, ring: Point[]) {
  if (ring.length < 3) return;
  const pts = ring.map(([x, y]) => [2 + x * scale, 2 + y * scale] as const);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of pts) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(height - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y += 1) {
    const hits: number[] = [];
    for (let index = 0; index < pts.length; index += 1) {
      const [x1, y1p] = pts[index];
      const [x2, y2] = pts[(index + 1) % pts.length];
      if (y1p === y2) continue;
      if (y + 0.5 < Math.min(y1p, y2) || y + 0.5 >= Math.max(y1p, y2)) continue;
      hits.push(x1 + ((y + 0.5 - y1p) * (x2 - x1)) / (y2 - y1p));
    }
    hits.sort((left, right) => left - right);
    for (let index = 0; index + 1 < hits.length; index += 2) {
      const start = Math.max(0, Math.ceil(hits[index]));
      const end = Math.min(width - 1, Math.floor(hits[index + 1]));
      for (let x = start; x <= end; x += 1) wall[y * width + x] = 1;
    }
  }
}

function dilateWalls(wall: Uint8Array, width: number, height: number, radius: number) {
  if (radius <= 0) return wall;
  const next = new Uint8Array(wall);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!wall[y * width + x]) continue;
      for (let oy = -radius; oy <= radius; oy += 1) {
        for (let ox = -radius; ox <= radius; ox += 1) {
          const px = x + ox;
          const py = y + oy;
          if (px >= 0 && py >= 0 && px < width && py < height) next[py * width + px] = 1;
        }
      }
    }
  }
  return next;
}

function rasterFaces(cad: CadModel, paths: Point[][], floor: number): Face[] {
  const hatches = (cad.hatches ?? []).filter((hatch) => hatch.ring.length >= 3);
  const scale = hatches.length ? 40 : 20;
  const width = Math.max(8, Math.ceil(cad.W * scale) + 4);
  const height = Math.max(8, Math.ceil(cad.D * scale) + 4);
  let wall: Uint8Array = new Uint8Array(width * height);
  const mark = (x: number, y: number) => {
    const ix = Math.round(2 + x * scale);
    const iy = Math.round(2 + y * scale);
    for (let oy = -1; oy <= 1; oy += 1) {
      for (let ox = -1; ox <= 1; ox += 1) {
        const px = ix + ox;
        const py = iy + oy;
        if (px >= 0 && py >= 0 && px < width && py < height) wall[py * width + px] = 1;
      }
    }
  };
  for (const hatch of hatches) fillRing(wall, width, height, scale, hatch.ring);
  const stamp = (path: Point[]) => {
    for (let index = 1; index < path.length; index += 1) {
      const [x0, y0] = path[index - 1];
      const [x1, y1] = path[index];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * scale * 2));
      for (let step = 0; step <= steps; step += 1) mark(x0 + ((x1 - x0) * step) / steps, y0 + ((y1 - y0) * step) / steps);
    }
  };
  const wallLines = [...paths, ...hatches.map((hatch) => hatch.ring)];
  for (const path of paths) {
    if (swingChord(path)) continue;
    stamp(path);
  }
  for (const path of cad.paths) {
    if (/door/i.test(path.layer)) {
      const frame = doorFrame(path.points);
      if (frame) fillRing(wall, width, height, scale, frame);
      else if (path.points.length <= 3) stamp(path.points);
    }
    const opening = doorOpening(path.points, wallLines);
    if (opening) stamp(opening);
  }
  wall = dilateWalls(wall, width, height, hatches.length ? 1 : 0);
  const snapPaths = [...paths, ...hatches.map((hatch) => hatch.ring), ...hatchEdgePaths(cad).map((path) => path.points)];
  const seen = new Uint8Array(width * height);
  const faces: Face[] = [];
  const dirs = [
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
  ];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const start = y * width + x;
      if (seen[start] || wall[start]) continue;
      const cells: number[] = [];
      const queue = [start];
      seen[start] = 1;
      let touchesEdge = false;
      while (queue.length) {
        const at = queue.pop()!;
        cells.push(at);
        const cx = at % width;
        const cy = (at / width) | 0;
        if (cx <= 1 || cy <= 1 || cx >= width - 2 || cy >= height - 2) touchesEdge = true;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (seen[next] || wall[next]) continue;
          seen[next] = 1;
          queue.push(next);
        }
      }
      const area = cells.length / (scale * scale);
      if (touchesEdge || area < MIN_ROOM || area > floor * 0.92) continue;
      const inside = new Uint8Array(width * height);
      for (const cell of cells) inside[cell] = 1;
      let sx = x;
      let sy = y;
      for (const cell of cells) {
        const cx = cell % width;
        const cy = (cell / width) | 0;
        if (cy < sy || (cy === sy && cx < sx)) {
          sx = cx;
          sy = cy;
        }
      }
      const ring: Ring = [];
      let px = sx;
      let py = sy;
      let dir = 0;
      for (let step = 0; step < cells.length * 4 + 8; step += 1) {
        ring.push([(px - 2) / scale, (py - 2) / scale]);
        let found = false;
        for (let turn = 0; turn < 8; turn += 1) {
          const nextDir = (dir + 6 + turn) % 8;
          const nx = px + dirs[nextDir][0];
          const ny = py + dirs[nextDir][1];
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || !inside[ny * width + nx]) continue;
          px = nx;
          py = ny;
          dir = nextDir;
          found = true;
          break;
        }
        if (!found || (px === sx && py === sy && ring.length > 8)) break;
      }
      const simplified = simplifyRing(closeRing(ring), hatches.length ? 0.02 : 0.03);
      const poly = safeSnappedRing(simplified, snapPaths, hatches.length ? 0.08 : 0.09);
      const polyArea = polygonArea(poly);
      if (poly.length >= 3 && usableRoom({ poly, area: polyArea, geom: { getArea: () => polyArea, contains: () => false } }, floor)) {
        faces.push({ poly, area: polyArea, geom: { getArea: () => polyArea, contains: () => false } });
      }
    }
  }
  return faces;
}

function labelCoverage(faces: Face[], labels: Array<{ x: number; y: number }>) {
  if (!labels.length) return faces.length ? 1 : 0;
  return labels.filter((label) => faces.some((face) => pointInPolygon([label.x, label.y], face.poly, 0.25))).length / labels.length;
}

export function roomsFromCad(source: CadModel, W: number, D: number) {
  const cad = scaleCadModel(source, W, D);
  const floor = W * D;
  const structural = structuralCadPaths(cad);
  const raw = structural
    .map((path) => uniquePoints(path.points))
    .filter((path) => path.length >= 2)
    .filter((path) => !swingChord(path));
  const dividers = structural
    .map((path) => ({ layer: path.layer, points: uniquePoints(path.points) }))
    .filter((path) => path.points.length >= 2)
    .filter((path) => {
      if (/prtn|partition|partn|gyp/i.test(path.layer)) return true;
      if (!/wall-150/i.test(path.layer)) return false;
      let length = 0;
      for (let index = 1; index < path.points.length; index += 1) {
        length += Math.hypot(path.points[index][0] - path.points[index - 1][0], path.points[index][1] - path.points[index - 1][1]);
      }
      return length <= 4.2;
    })
    .map((path) => path.points);
  const wallLines = [...raw, ...(cad.hatches ?? []).map((hatch) => hatch.ring)];
  const doorChords = cad.paths.map((path) => doorOpening(path.points, wallLines)).filter((path): path is Point[] => Boolean(path && path.length >= 2));
  const paths = [...raw, ...doorChords, ...snapEndsToWalls(raw, 0.16), ...extendTowardWalls(dividers, wallLines, 1.45), ...closeDoorGaps(raw)];
  let faces: Face[] = [];
  try {
    const polygonizer = new Polygonizer();
    for (const line of nodedLines(paths)) polygonizer.add(line);
    faces = polygonsOf(polygonizer.getPolygons() as never).filter((face) => usableRoom(face, floor));
    faces = subtractChildren(faces).filter((face) => usableRoom(face, floor));
  } catch {
    faces = [];
  }

  const labelled = cad.labels
    .map((label) => ({ ...label, classified: classifyLabel(label.text) }))
    .filter((label) => label.classified);
  const occupancy = Boolean(cad.hatches?.length) || labelCoverage(faces, labelled) < 0.45;
  if (occupancy) {
    const traced = rasterFaces(cad, paths, floor);
    if (cad.hatches?.length || labelCoverage(traced, labelled) > labelCoverage(faces, labelled)) faces = traced;
  }

  const entities: Entity[] = [];
  const used = new Set<string>();
  const rankLabel = (label: (typeof labelled)[number]) => {
    const key = label.text.trim().toUpperCase();
    if (/^(EWC|WB|WBN|FHR|COM|UPS|HVAC)$/.test(key) || /HAND WASH|DISHWASH|BAINE|PLATE|WORK TABLE|HOT PLATE|CASH TILL|PLATE RACK/.test(key)) return 3;
    if (label.classified?.kind === "other" && !label.classified.wall) return 2;
    if (/^STORE/.test(key)) return 2;
    if (/CAFE|KITCHEN|TOILET|LOBBY|RECEPTION|TRAINING|GENTS|LADIES|LIFT/.test(key)) return 0;
    if (/SHOWER/.test(key)) return 2;
    if (/ROOM|CHANGE|FACULTY|WELLNESS|\bBMS\b|TRANSPORT/.test(key)) return 1;
    return 2;
  };
  const ranked = [...faces].sort((left, right) => left.area - right.area);
  const assigned = new Map<Face, (typeof labelled)[number]>();
  for (const face of ranked) {
    const [cx, cy] = polygonCentroid(face.poly);
    const hits = labelled
      .filter((label) => !used.has(`${label.text}@${label.x},${label.y}`))
      .filter((label) => pointInPolygon([label.x, label.y], face.poly, 0.28))
      .sort((left, right) => rankLabel(left) - rankLabel(right) || Math.hypot(left.x - cx, left.y - cy) - Math.hypot(right.x - cx, right.y - cy));
    const hit = hits[0];
    if (!hit) continue;
    used.add(`${hit.text}@${hit.x},${hit.y}`);
    assigned.set(face, hit);
  }
  for (const face of ranked) {
    if (assigned.has(face)) continue;
    const [cx, cy] = polygonCentroid(face.poly);
    const nearby = labelled
      .filter((label) => !used.has(`${label.text}@${label.x},${label.y}`) && rankLabel(label) <= 1 && pointInPolygon([label.x, label.y], face.poly, 0.8))
      .filter((label) => !faces.some((candidate) => pointInPolygon([label.x, label.y], candidate.poly, 0.08)))
      .filter((label) => {
        const host = faces
          .filter((candidate) => candidate.area < 30 && pointInPolygon([label.x, label.y], candidate.poly, 0.8))
          .sort((left, right) => left.area - right.area)[0];
        return host === face;
      })
      .sort((left, right) => rankLabel(left) - rankLabel(right) || Math.hypot(left.x - cx, left.y - cy) - Math.hypot(right.x - cx, right.y - cy));
    const hit = nearby[0];
    if (!hit) continue;
    used.add(`${hit.text}@${hit.x},${hit.y}`);
    assigned.set(face, hit);
  }
  for (const face of ranked) {
    const hit = assigned.get(face);
    if (!hit && face.area < 2.2) continue;
    if (hit?.classified?.kind === "other" && !hit.classified.wall && face.area < 8) continue;
    const classified = hit && rankLabel(hit) >= 3 ? undefined : hit?.classified;
    const kind: RoomKind = classified?.kind ?? (face.area >= 24 ? "other" : "other");
    const room: Entity = {
      id: nextEntityId(),
      k: kind,
      x: 0,
      y: 0,
      r: 0,
      poly: face.poly,
      door: doorSide(face.poly),
      wall: classified?.wall ?? (face.area >= 40 ? "open" : "solid"),
      name: classified?.name ?? (face.area >= 24 ? "Open workspace" : `Room ${entities.length + 1}`),
    };
    fitRoomToPoly(room);
    if ((room.w || 0) < 1.05 || (room.d || 0) < 1.05) continue;
    entities.push(room);
  }

  const walls = cad.paths.filter((path) => path.kind === "wall").length;
  return { entities, rooms: entities.length, walls };
}
