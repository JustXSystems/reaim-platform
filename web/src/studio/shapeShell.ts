import { roomsFromShell } from "./cadRooms";
import { grow, labelPoint, orientedBox, region, shapeArea, shapesOf, strip } from "./planGeometry";
import { closeRing, pointInPolygon, polygonArea, type Ring } from "./roomShape";
import type { Shell, ShellDoor, ShellRoom, ShellWall } from "./shell";
import { hasPlanGeometry } from "./layout";
import type { Brief, LayoutDoc } from "./types";
import { FLOOR_SHAPES, floorShapeOf, type FloorShapeId } from "./viditShapes";
import { isRoom } from "./catalog";

type Pt = [number, number];

const WALL = 0.2;
const ENTRY = 1.8;
const EXIT = 1.8;
const BOX: FloorShapeId[] = ["rect", "square", "long"];

const snap = (value: number) => Math.round(value * 1000) / 1000;
const snapRing = (ring: Ring): Ring => closeRing(ring).map(([x, y]) => [snap(x), snap(y)]);

/** Rectangles keep the brief planner. Every other outline is planned as a drawn building. */
export function boxShape(id: string) {
  return !id || BOX.includes(floorShapeOf(id));
}

export function courtyardVoids(shell: Shell | undefined) {
  return (shell?.rooms ?? []).filter((room) => room.kind === "shaft" && /courtyard/i.test(room.name)).map((room) => room.ring);
}

function scaleLoops(id: FloorShapeId, W: number, D: number) {
  return FLOOR_SHAPES[id].loops.map((loop) => snapRing(loop.map(([x, y]) => [x * W, y * D])));
}

function walk(ring: Ring) {
  const edges: Array<{ a: Pt; b: Pt; len: number; start: number }> = [];
  let total = 0;
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index];
    const b = ring[(index + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    edges.push({ a, b, len, start: total });
    total += len;
  }
  return { edges, total: Math.max(total, 1e-6) };
}

function pointAlong(ring: Ring, along: number): Pt {
  const { edges, total } = walk(ring);
  let left = ((along % total) + total) % total;
  for (const edge of edges) {
    if (left <= edge.len || edge === edges.at(-1)) {
      const t = edge.len ? left / edge.len : 0;
      return [edge.a[0] + (edge.b[0] - edge.a[0]) * t, edge.a[1] + (edge.b[1] - edge.a[1]) * t];
    }
    left -= edge.len;
  }
  return ring[0];
}

function wrapDist(a: number, b: number, total: number) {
  const gap = Math.abs(a - b) % total;
  return Math.min(gap, total - gap);
}

function inOpening(along: number, openings: Array<{ along: number; width: number }>, total: number) {
  return openings.some((opening) => wrapDist(along, opening.along, total) <= opening.width / 2 + 0.02);
}

function wallsAlong(ring: Ring, openings: Array<{ along: number; width: number }> = []): ShellWall[] {
  const { edges, total } = walk(ring);
  const walls: ShellWall[] = [];
  for (const edge of edges) {
    const cuts = [0, edge.len];
    for (const opening of openings) {
      for (const side of [-1, 1]) {
        const mark = opening.along + (side * opening.width) / 2;
        const local = ((mark - edge.start) % total + total) % total;
        if (local > 0.02 && local < edge.len - 0.02) cuts.push(local);
      }
    }
    cuts.sort((left, right) => left - right);
    for (let index = 0; index < cuts.length - 1; index += 1) {
      const from = cuts[index];
      const to = cuts[index + 1];
      if (to - from < 0.04) continue;
      const mid = edge.start + (from + to) / 2;
      if (inOpening(mid, openings, total)) continue;
      const a = pointAlong(ring, edge.start + from);
      const b = pointAlong(ring, edge.start + to);
      const openA = inOpening(edge.start + from, openings, total);
      const openB = inOpening(edge.start + to, openings, total);
      walls.push({ ring: snapRing(strip(a, b, WALL, openA || openB ? 0 : WALL / 2)), holes: [], kind: "base" });
    }
  }
  return walls;
}

function farthest(ring: Ring, from: number | number[]) {
  const starts = Array.isArray(from) ? from : [from];
  const { edges, total } = walk(ring);
  let best = starts[0];
  let score = -Infinity;
  const steps = Math.max(24, Math.round(total / 0.4));
  for (let index = 0; index < steps; index += 1) {
    const along = (index / steps) * total;
    if (starts.some((start) => wrapDist(along, start, total) < EXIT + 2.4)) continue;
    const edge = edges.find((item) => along >= item.start && along <= item.start + item.len) ?? edges.at(-1)!;
    const corner = Math.min(along - edge.start, edge.start + edge.len - along);
    if (corner < EXIT / 2 + 0.4 && edge.len > 3) continue;
    const dist = Math.min(...starts.map((start) => wrapDist(along, start, total)));
    const at = pointAlong(ring, along);
    const xs = ring.map((point) => point[0]);
    const ys = ring.map((point) => point[1]);
    const outer = Math.min(at[0] - Math.min(...xs), Math.max(...xs) - at[0], at[1] - Math.min(...ys), Math.max(...ys) - at[1]);
    // Prefer a far door on an outer facade, not in a corner or an inner notch.
    const value = dist + Math.min(corner, 2.4) * 2 + Math.min(edge.len, 8) * 0.15 - outer * 4;
    if (value > score) {
      score = value;
      best = along;
    }
  }
  return best;
}

/** Puts the next door beside the outline point that is still farthest from every existing door. */
function serveFar(ring: Ring, starts: number[]) {
  const { edges, total } = walk(ring);
  const doors = starts.map((along) => pointAlong(ring, along));
  let farAlong = 0;
  let farDist = -1;
  const steps = Math.max(24, Math.round(total / 0.4));
  for (let index = 0; index < steps; index += 1) {
    const along = (index / steps) * total;
    const point = pointAlong(ring, along);
    const nearest = Math.min(...doors.map((door) => Math.hypot(point[0] - door[0], point[1] - door[1])));
    if (nearest > farDist) {
      farDist = nearest;
      farAlong = along;
    }
  }
  let best = farAlong;
  let score = -Infinity;
  for (let index = 0; index < steps; index += 1) {
    const along = (index / steps) * total;
    if (starts.some((start) => wrapDist(along, start, total) < EXIT + 2.4)) continue;
    const edge = edges.find((item) => along >= item.start && along <= item.start + item.len) ?? edges.at(-1)!;
    const corner = Math.min(along - edge.start, edge.start + edge.len - along);
    if (corner < EXIT / 2 + 0.4 && edge.len > 3) continue;
    const at = pointAlong(ring, along);
    const xs = ring.map((point) => point[0]);
    const ys = ring.map((point) => point[1]);
    const outer = Math.min(at[0] - Math.min(...xs), Math.max(...xs) - at[0], at[1] - Math.min(...ys), Math.max(...ys) - at[1]);
    const value = -wrapDist(along, farAlong, total) + Math.min(corner, 2.4) * 0.4 - outer * 4;
    if (value > score) {
      score = value;
      best = along;
    }
  }
  return best;
}

function doorAt(kind: "entry" | "exit", ring: Ring, along: number, width: number): ShellDoor {
  const at = pointAlong(ring, along);
  const ahead = pointAlong(ring, along + 0.08);
  const angle = Math.atan2(ahead[1] - at[1], ahead[0] - at[0]);
  const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
  const hinge: Pt = [at[0] - ux * (width / 2), at[1] - uy * (width / 2)];
  const jamb: Pt = [at[0] + ux * (width / 2), at[1] + uy * (width / 2)];
  let [nx, ny] = [-uy, ux];
  if (!pointInPolygon([at[0] + nx * 0.45, at[1] + ny * 0.45], ring)) {
    nx = -nx;
    ny = -ny;
  }
  const tip: Pt = [hinge[0] + nx * width, hinge[1] + ny * width];
  return {
    kind,
    at: [snap(at[0]), snap(at[1])],
    width,
    angle,
    leaves: [{ hinge: [snap(hinge[0]), snap(hinge[1])], jamb: [snap(jamb[0]), snap(jamb[1])], tip: [snap(tip[0]), snap(tip[1])] }],
  };
}

function southAlong(ring: Ring) {
  const { edges, total } = walk(ring);
  // The front door sits in the middle of a long wall, preferring the south facade and staying clear of corners.
  const midY = (edge: (typeof edges)[0]) => (edge.a[1] + edge.b[1]) / 2;
  const ranked = edges.filter((edge) => edge.len >= ENTRY + 1.2).sort((left, right) => right.len + midY(right) * 0.2 - (left.len + midY(left) * 0.2));
  if (ranked[0]) return (ranked[0].start + ranked[0].len / 2) % total;
  const south = [...edges].sort((left, right) => midY(right) - midY(left) || right.len - left.len)[0];
  if (south) return (south.start + south.len / 2) % total;
  return 0;
}

function spaceOf(name: string, kind: ShellRoom["kind"], ring: Ring, holes: Ring[]): ShellRoom {
  const box = orientedBox(ring);
  const area = Math.max(0, polygonArea(ring) - holes.reduce((sum, hole) => sum + polygonArea(hole), 0));
  const spot = labelPoint({ ring, holes });
  return {
    name,
    kind,
    ring,
    holes,
    area,
    size: [box.long, box.short],
    angle: box.angle,
    at: [snap(spot.x), snap(spot.y)],
    printed: false,
  };
}

/** Builds a drawn building from a studio floor shape, scaled to the length and width box. */
export function shellFromFloorShape(id: string, W: number, D: number): Shell {
  const shape = floorShapeOf(id);
  const loops = scaleLoops(shape, W, D);
  const outer = loops[0];
  const holes = loops.slice(1);
  const inset = shapesOf(grow(region([{ ring: outer, holes }]), -WALL / 2)).sort((left, right) => shapeArea(right) - shapeArea(left))[0];
  const roomRing = inset?.ring?.length ? snapRing(inset.ring) : outer;
  const roomHoles = (inset?.holes ?? holes).map(snapRing);
  const entryAlong = southAlong(outer);
  const openings = [{ along: entryAlong, width: ENTRY }];
  const doors: ShellDoor[] = [doorAt("entry", outer, entryAlong, ENTRY)];
  if (walk(outer).total > 36) {
    const exitAlong = farthest(outer, entryAlong);
    openings.push({ along: exitAlong, width: EXIT });
    doors.push(doorAt("exit", outer, exitAlong, EXIT));
    if (Math.max(W, D) > 36) {
      const thirdAlong = serveFar(outer, [entryAlong, exitAlong]);
      if (thirdAlong !== entryAlong && thirdAlong !== exitAlong) {
        openings.push({ along: thirdAlong, width: EXIT });
        doors.push(doorAt("exit", outer, thirdAlong, EXIT));
      }
    }
  }
  const walls = [...wallsAlong(outer, openings), ...holes.flatMap((hole) => wallsAlong(hole))];
  const rooms: ShellRoom[] = [spaceOf("Open workspace", "other", roomRing, roomHoles)];
  for (const hole of holes) rooms.push(spaceOf("Courtyard", "shaft", hole, []));
  return {
    W,
    D,
    outline: [outer],
    walls,
    columns: [],
    glass: [],
    doors,
    stairs: [],
    fixtures: [],
    rooms,
    gross: polygonArea(outer),
    net: rooms[0].area,
    issues: [],
  };
}

/** A plan source for a non-rectangular floor shape. Rectangles stay on the brief planner. */
export function shapedFloor(brief: Pick<Brief, "W" | "D">, shape?: string | null): LayoutDoc | null {
  if (!shape || boxShape(shape)) return null;
  const shell = shellFromFloorShape(shape, brief.W, brief.D);
  return {
    W: brief.W,
    D: brief.D,
    ents: roomsFromShell(shell),
    fin: "signature",
    notes: [`Planned inside the ${FLOOR_SHAPES[floorShapeOf(shape)].name} outline.`],
    shell,
  };
}

export function floorSource(brief: Pick<Brief, "W" | "D">, source: LayoutDoc | null | undefined, shape?: string | null) {
  if (source && (source.shell || hasPlanGeometry(source) || source.ents.some(isRoom))) return source;
  return shapedFloor(brief, shape);
}

/** True when a converted drawing, not a chosen floor shape, should drive planning. */
export function drawingOwnsFloor(source: LayoutDoc | null | undefined) {
  return Boolean(source && (source.shell || hasPlanGeometry(source) || source.ents.some(isRoom)));
}
