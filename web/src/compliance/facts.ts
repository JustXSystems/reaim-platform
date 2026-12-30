import { furnitureSpec, isRoom, onFloor } from "@/studio/catalog";
import { doorAt, entityName, rect, solidBox, solidRing } from "@/studio/geometry";
import { edgeDistance } from "@/studio/planGeometry";
import { pointInPolygon } from "@/studio/roomShape";
import { doorsOf, floorArea, shellBlocked, shellRoomOf } from "@/studio/shell";
import type { DoorSwing, Entity, LayoutDoc, Rect, RoomKind } from "@/studio/types";
import { doorSwing, doorWidth, effectiveExits, inward } from "./context";
import type { BuildingContext, ExitPoint } from "./types";

export type Room = Entity & { k: RoomKind; w: number; d: number };

export type DoorFact = {
  room: Room;
  x: number;
  y: number;
  /** Unit vector pointing out of the room. */
  nx: number;
  ny: number;
  width: number;
  swing: DoorSwing;
};

export type Grid = {
  g: number;
  nx: number;
  ny: number;
  blocked: Uint8Array;
  /** Index of the enclosed room containing each cell, or -1. */
  owner: Int16Array;
  /** Distance in metres from each free cell centre to the nearest obstacle. */
  clear: Float32Array;
};

export type Field = Int32Array;

export type Facts = {
  doc: LayoutDoc;
  context: BuildingContext;
  area: number;
  seats: number;
  occupants: number;
  exits: ExitPoint[];
  assumedExits: boolean;
  rooms: Room[];
  doors: DoorFact[];
  grid: Grid;
  toExit: Field;
  perExit: Field[];
};

const OUT: Record<string, [number, number]> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
export const INF = 0x3fffffff;

export function seatCount(doc: LayoutDoc) {
  return doc.ents.reduce((sum, entity) => {
    if (entity.k === "desk" || entity.k === "bench") return sum + (furnitureSpec(entity).seats || 1);
    if (entity.k === "cabin") return sum + 1;
    return sum;
  }, 0);
}

export function occupantLoad(area: number, seats: number, areaPerPerson = 10) {
  return Math.max(seats, Math.ceil(area / areaPerPerson - 1e-9));
}

/** The widest drawn door of a room. A room drawn without a door has none. */
function drawnDoor(doc: LayoutDoc, room: Room): DoorFact[] {
  const drawn = shellRoomOf(doc.shell, room)!;
  const best = doorsOf(doc.shell!, drawn).sort((a, b) => b.door.width - a.door.width)[0];
  if (!best) return [];
  const { at, width, leaves } = best.door;
  const swing = !leaves.length ? "slide" : pointInPolygon(leaves[0].tip, drawn.ring) ? "in" : "out";
  return [{ room, x: at[0], y: at[1], nx: best.out[0], ny: best.out[1], width, swing }];
}

export function doorFact(room: Room): DoorFact {
  const door = doorAt(room);
  const [ox, oy] = OUT[room.door ?? "s"];
  const [cos, sin] = [Math.cos(door.tilt), Math.sin(door.tilt)];
  const [nx, ny] = door.tilt ? [ox * cos - oy * sin, ox * sin + oy * cos] : [ox, oy];
  return { room, x: door.x, y: door.y, nx, ny, width: doorWidth(room), swing: doorSwing(room) };
}

export function cellAt(grid: Grid, x: number, y: number) {
  const i = Math.min(grid.nx - 1, Math.max(0, Math.floor(x / grid.g)));
  const j = Math.min(grid.ny - 1, Math.max(0, Math.floor(y / grid.g)));
  return j * grid.nx + i;
}

export function centre(grid: Grid, cell: number): [number, number] {
  const i = cell % grid.nx;
  return [(i + 0.5) * grid.g, ((cell - i) / grid.nx + 0.5) * grid.g];
}

function fill(grid: Grid, box: Rect, value: (cell: number, x: number, y: number) => void) {
  const { g, nx, ny } = grid;
  const i0 = Math.max(0, Math.floor(box.x / g));
  const j0 = Math.max(0, Math.floor(box.y / g));
  const i1 = Math.min(nx - 1, Math.floor((box.x + box.w) / g));
  const j1 = Math.min(ny - 1, Math.floor((box.y + box.d) / g));
  for (let j = j0; j <= j1; j += 1) {
    for (let i = i0; i <= i1; i += 1) {
      const x = (i + 0.5) * g;
      const y = (j + 0.5) * g;
      if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.d) value(j * nx + i, x, y);
    }
  }
}

/** Two-pass chamfer distance transform to the nearest obstacle or floor edge. */
function clearance(grid: Grid) {
  const { nx, ny, blocked, clear, g } = grid;
  const big = 1e6;
  for (let j = 0; j < ny; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const c = j * nx + i;
      if (blocked[c]) clear[c] = 0;
      else clear[c] = Math.min(big, i + 0.5, j + 0.5, nx - i - 0.5, ny - j - 0.5);
    }
  }
  const d = Math.SQRT2;
  for (let j = 0; j < ny; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const c = j * nx + i;
      let v = clear[c];
      if (!v) continue;
      if (i > 0) v = Math.min(v, clear[c - 1] + 1);
      if (j > 0) {
        v = Math.min(v, clear[c - nx] + 1);
        if (i > 0) v = Math.min(v, clear[c - nx - 1] + d);
        if (i < nx - 1) v = Math.min(v, clear[c - nx + 1] + d);
      }
      clear[c] = v;
    }
  }
  for (let j = ny - 1; j >= 0; j -= 1) {
    for (let i = nx - 1; i >= 0; i -= 1) {
      const c = j * nx + i;
      let v = clear[c];
      if (!v) continue;
      if (i < nx - 1) v = Math.min(v, clear[c + 1] + 1);
      if (j < ny - 1) {
        v = Math.min(v, clear[c + nx] + 1);
        if (i < nx - 1) v = Math.min(v, clear[c + nx + 1] + d);
        if (i > 0) v = Math.min(v, clear[c + nx - 1] + d);
      }
      clear[c] = v;
    }
  }
  for (let c = 0; c < clear.length; c += 1) {
    if (blocked[c]) continue;
    const i = c % nx;
    const j = (c - i) / nx;
    const edge = Math.min(i + 0.5, j + 0.5, nx - i - 0.5, ny - j - 0.5);
    clear[c] = (clear[c] >= edge ? edge : clear[c] - 0.5) * g;
  }
}

export function buildGrid(doc: LayoutDoc, context: BuildingContext, rooms: Room[], doors: DoorFact[]): Grid {
  const area = doc.W * doc.D;
  const g = Math.max(0.2, Math.ceil(Math.sqrt(area / 40000) * 20) / 20);
  const nx = Math.max(1, Math.ceil(doc.W / g));
  const ny = Math.max(1, Math.ceil(doc.D / g));
  const size = nx * ny;
  const grid: Grid = { g, nx, ny, blocked: doc.shell ? shellBlocked(doc.shell, g, nx, ny) : new Uint8Array(size), owner: new Int16Array(size).fill(-1), clear: new Float32Array(size) };
  // Walls sit inside each room so the corridor outside keeps its drawn width.
  const wall = Math.max(0.1, g);
  rooms.forEach((room, index) => {
    if (room.wall === "open") return;
    const box = rect(room);
    const ring = room.poly && room.poly.length >= 3 ? room.poly : null;
    if (ring && shellRoomOf(doc.shell, room)) {
      // The drawn walls are already in the grid.
      fill(grid, box, (c, x, y) => {
        if (pointInPolygon([x, y], ring)) grid.owner[c] = index;
      });
      return;
    }
    const door = doors.find((item) => item.room.id === room.id)!;
    const half = Math.max(door.width / 2, g * 1.1);
    fill(grid, box, (c, x, y) => {
      if (ring && !pointInPolygon([x, y], ring)) return;
      grid.owner[c] = index;
      const inset = ring ? edgeDistance({ ring, holes: [] }, x, y) : Math.min(x - box.x, box.x + box.w - x, y - box.y, box.y + box.d - y);
      if (inset >= wall) return;
      const along = Math.abs((x - door.x) * door.ny - (y - door.y) * door.nx);
      const across = Math.abs((x - door.x) * door.nx + (y - door.y) * door.ny);
      if (along <= half && across <= wall + g) return;
      grid.blocked[c] = 1;
    });
  });
  for (const entity of doc.ents) {
    if (!onFloor(entity)) continue;
    const box = solidBox(entity);
    const grown = { x: box.x, y: box.y, w: Math.max(box.w, g), d: Math.max(box.d, g) };
    const ring = Number.isInteger(entity.r) ? null : solidRing(entity);
    fill(grid, grown, (c, x, y) => {
      if (!ring || pointInPolygon([x, y], ring, g * 0.3)) grid.blocked[c] = 1;
    });
  }
  for (const core of context.core) fill(grid, core, (c) => (grid.blocked[c] = 1));
  clearance(grid);
  return grid;
}

export function exitCell(grid: Grid, exit: ExitPoint, doc: LayoutDoc) {
  const [ix, iy] = inward(exit, doc.W, doc.D);
  const start = cellAt(grid, exit.x + ix * grid.g, exit.y + iy * grid.g);
  if (!grid.blocked[start]) return start;
  return nearestFree(grid, start, 1.2);
}

export function nearestFree(grid: Grid, start: number, radius: number, accept: (cell: number) => boolean = () => true) {
  const r = Math.ceil(radius / grid.g);
  const si = start % grid.nx;
  const sj = (start - si) / grid.nx;
  let best = -1;
  let bestD = Infinity;
  for (let dj = -r; dj <= r; dj += 1) {
    for (let di = -r; di <= r; di += 1) {
      const i = si + di;
      const j = sj + dj;
      if (i < 0 || j < 0 || i >= grid.nx || j >= grid.ny) continue;
      const c = j * grid.nx + i;
      if (grid.blocked[c] || !accept(c)) continue;
      const dist = di * di + dj * dj;
      if (dist < bestD) {
        bestD = dist;
        best = c;
      }
    }
  }
  return best;
}

const STEPS: Array<[number, number, number]> = [[1, 0, 5], [-1, 0, 5], [0, 1, 5], [0, -1, 5], [1, 1, 7], [1, -1, 7], [-1, 1, 7], [-1, -1, 7]];

/** Shortest walking distance from any source, in fifths of a cell. */
export function distanceField(grid: Grid, sources: number[]): Field {
  const { nx, ny, blocked } = grid;
  const cost = new Int32Array(nx * ny).fill(INF);
  const buckets: number[][] = [[]];
  for (const source of sources) {
    if (source < 0) continue;
    cost[source] = 0;
    buckets[0].push(source);
  }
  for (let c = 0; c < buckets.length; c += 1) {
    const bucket = buckets[c];
    if (!bucket) continue;
    for (const node of bucket) {
      if (cost[node] !== c) continue;
      const x = node % nx;
      const y = (node - x) / nx;
      for (const [dx, dy, step] of STEPS) {
        const X = x + dx;
        const Y = y + dy;
        if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
        const next = Y * nx + X;
        if (blocked[next]) continue;
        if (dx && dy && (blocked[y * nx + X] || blocked[Y * nx + x])) continue;
        const value = c + step;
        if (value < cost[next]) {
          cost[next] = value;
          (buckets[value] ??= []).push(next);
        }
      }
    }
    buckets[c] = undefined as unknown as number[];
  }
  return cost;
}

export function metres(grid: Grid, cost: number) {
  return (cost * grid.g) / 5;
}

export function trace(grid: Grid, field: Field, from: number): number[] {
  const path = [from];
  let node = from;
  while (field[node] > 0 && path.length < field.length) {
    const x = node % grid.nx;
    const y = (node - x) / grid.nx;
    let next = node;
    for (const [dx, dy] of STEPS) {
      const X = x + dx;
      const Y = y + dy;
      if (X < 0 || Y < 0 || X >= grid.nx || Y >= grid.ny) continue;
      const c = Y * grid.nx + X;
      if (field[c] < field[next]) next = c;
    }
    if (next === node) break;
    node = next;
    path.push(node);
  }
  return path;
}

export function polyline(grid: Grid, path: number[]): Array<[number, number]> {
  const stride = Math.max(1, Math.round(1 / grid.g));
  const points = path.filter((_, index) => index % stride === 0 || index === path.length - 1).map((cell) => centre(grid, cell));
  return points.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
}

/**
 * For every free cell, the widest clearance that can be kept on a route from the sources.
 * Values are half-widths in metres.
 */
export function widestField(grid: Grid, sources: number[], seedRadius: number): Float32Array {
  const { nx, ny, blocked, clear, g } = grid;
  const best = new Float32Array(nx * ny).fill(-1);
  const scale = 20;
  const buckets: number[][] = [];
  const push = (cell: number, value: number) => {
    best[cell] = value;
    const key = Math.max(0, Math.round(value * scale));
    (buckets[key] ??= []).push(cell);
  };
  const r = Math.ceil(seedRadius / g);
  for (const source of sources) {
    if (source < 0) continue;
    const si = source % nx;
    const sj = (source - si) / nx;
    for (let dj = -r; dj <= r; dj += 1) {
      for (let di = -r; di <= r; di += 1) {
        const i = si + di;
        const j = sj + dj;
        if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
        const c = j * nx + i;
        if (blocked[c] || grid.owner[c] >= 0 || best[c] >= 0) continue;
        push(c, Math.min(clear[c], 5));
      }
    }
  }
  for (let key = buckets.length - 1; key >= 0; key -= 1) {
    const bucket = buckets[key];
    if (!bucket) continue;
    for (let n = 0; n < bucket.length; n += 1) {
      const node = bucket[n];
      const value = best[node];
      if (Math.round(value * scale) !== key) continue;
      const x = node % nx;
      const y = (node - x) / nx;
      for (let s = 0; s < 4; s += 1) {
        const X = x + STEPS[s][0];
        const Y = y + STEPS[s][1];
        if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
        const next = Y * nx + X;
        if (blocked[next] || grid.owner[next] >= 0) continue;
        const candidate = Math.min(value, clear[next]);
        if (candidate > best[next]) push(next, candidate);
      }
    }
  }
  return best;
}

export function buildFacts(doc: LayoutDoc, context: BuildingContext, areaPerPerson = 10, exitWidth?: number): Facts {
  const rooms = doc.ents.filter(isRoom);
  const doors = rooms.filter((room) => room.wall !== "open").flatMap((room) => (shellRoomOf(doc.shell, room) ? drawnDoor(doc, room) : [doorFact(room)]));
  const exits = effectiveExits(context, doc, exitWidth);
  const grid = buildGrid(doc, context, rooms, doors);
  const sources = exits.map((exit) => exitCell(grid, exit, doc));
  const area = floorArea(doc);
  const seats = seatCount(doc);
  return {
    doc,
    context,
    area,
    seats,
    occupants: occupantLoad(area, seats, areaPerPerson),
    exits,
    assumedExits: exits.some((exit) => exit.assumed),
    rooms,
    doors,
    grid,
    toExit: distanceField(grid, sources),
    perExit: sources.map((source) => distanceField(grid, [source])),
  };
}

export function roomCell(facts: Facts, index: number) {
  const { grid, toExit } = facts;
  const room = facts.rooms[index];
  const door = facts.doors.find((item) => item.room.id === room.id);
  const start = door ? cellAt(grid, door.x - door.nx * 0.5, door.y - door.ny * 0.5) : cellAt(grid, room.x, room.y);
  const owned = (c: number) => room.wall === "open" || grid.owner[c] === index;
  const reachable = nearestFree(grid, start, 1.5, (c) => owned(c) && toExit[c] < INF);
  return reachable >= 0 ? reachable : nearestFree(grid, start, 1.5, owned);
}

export function label(entity: Entity) {
  return entityName(entity);
}
