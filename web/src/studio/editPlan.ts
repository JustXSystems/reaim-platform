import { clone, isRoom, ROOMS } from "./catalog";
import { shellBlock } from "./collide";
import { boxRing, doorAt, footprint, spin, turn } from "./geometry";
import { nextEntityId } from "./ids";
import { carried, followHost, settleMount } from "./mounts";
import { wallEdges } from "./planGeometry";
import { fitRoomToPoly, moveRoomPoly, pointInPolygon, polygonArea, polygonBox, type Ring } from "./roomShape";
import { inOutline, shellRoomOf } from "./shell";
import type { DoorSide, Entity, LayoutDoc, RoomKind } from "./types";

type Pt = [number, number];

const QUARTER = Math.PI / 2;
const r3 = (value: number) => Math.round(value * 1000) / 1000;
const NORMAL: Record<DoorSide, Pt> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };

export function swapFurniture(doc: LayoutDoc, firstId: string, secondId: string): LayoutDoc | null {
  if (!firstId || !secondId || firstId === secondId) return null;
  const first = doc.ents.find((item) => item.id === firstId);
  const second = doc.ents.find((item) => item.id === secondId);
  if (!first || !second || isRoom(first) || isRoom(second)) return null;
  if (carried(doc, first).includes(second) || carried(doc, second).includes(first)) return null;
  const next = clone(doc);
  const left = next.ents.find((item) => item.id === firstId)!;
  const right = next.ents.find((item) => item.id === secondId)!;
  const place = { x: left.x, y: left.y, r: left.r };
  left.x = right.x;
  left.y = right.y;
  left.r = right.r;
  right.x = place.x;
  right.y = place.y;
  right.r = place.r;
  followHost(next, first);
  followHost(next, second);
  for (const item of [left, right]) settleMount(next, item, 0);
  return next;
}

/** True for a room of the drawn building. Its walls stay where the drawing has them. */
export const isFixedRoom = (doc: LayoutDoc, entity: Entity | null | undefined) => Boolean(entity && isRoom(entity) && shellRoomOf(doc.shell, entity));

/** Marks a generated room as the user's own, so the next Generate keeps it. */
export function keepRoom(doc: LayoutDoc, id: string) {
  if (doc.made?.includes(id)) doc.made = doc.made.filter((item) => item !== id);
  return doc;
}

/** Moves one item or room, with its outline. */
export function shiftEntity(entity: Entity, dx: number, dy: number) {
  const [x, y] = [entity.x, entity.y];
  entity.x = Math.round((x + dx) * 100) / 100;
  entity.y = Math.round((y + dy) * 100) / 100;
  moveRoomPoly(entity, entity.x - x, entity.y - y);
}

const side = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** True when a ring encloses a usable room and never crosses itself. */
export function isSoundRing(ring: Ring) {
  if (ring.length < 3 || ring.length > 200 || polygonArea(ring) < 1) return false;
  const touches = (a: Pt, b: Pt, c: Pt) => Math.abs(side(a, b, c)) < 1e-9 && c[0] >= Math.min(a[0], b[0]) && c[0] <= Math.max(a[0], b[0]) && c[1] >= Math.min(a[1], b[1]) && c[1] <= Math.max(a[1], b[1]);
  for (let i = 0; i < ring.length; i += 1) {
    const [a, b, after] = [ring[i], ring[(i + 1) % ring.length], ring[(i + 2) % ring.length]];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.05) return false;
    // A wall that folds straight back on the one before it encloses nothing.
    if (Math.abs(side(a, b, after)) < 1e-6 && (b[0] - a[0]) * (after[0] - b[0]) + (b[1] - a[1]) * (after[1] - b[1]) < 0) return false;
    for (let j = i + 2; j < ring.length; j += 1) {
      if (i === 0 && j === ring.length - 1) continue;
      const [c, d] = [ring[j], ring[(j + 1) % ring.length]];
      if (side(a, b, c) > 0 !== side(a, b, d) > 0 && side(c, d, a) > 0 !== side(c, d, b) > 0) return false;
      if (touches(a, b, c) || touches(a, b, d) || touches(c, d, a) || touches(c, d, b)) return false;
    }
  }
  return true;
}

/** Keeps the door of a room as near as possible to a point on the plan. */
function placeDoor(room: Entity, x: number, y: number) {
  const box = polygonBox(footprint(room));
  const part = room.door === "e" || room.door === "w" ? (y - box.y) / box.d : (x - box.x) / box.w;
  room.dp = Math.round(Math.min(0.98, Math.max(0.02, part)) * 1e4) / 1e4;
}

/** Gives a room a new outline. Returns null when the outline is not usable or the room belongs to the building. */
export function reshapeRoom(doc: LayoutDoc, id: string, ring: Ring): LayoutDoc | null {
  const before = doc.ents.find((item) => item.id === id);
  if (!before || !isRoom(before) || isFixedRoom(doc, before)) return null;
  const poly = ring.map(([x, y]): Pt => [r3(x), r3(y)]);
  if (!isSoundRing(poly)) return null;
  const door = doorAt(before);
  const next = clone(doc);
  const room = next.ents.find((item) => item.id === id)!;
  room.poly = poly;
  fitRoomToPoly(room);
  placeDoor(room, door.x, door.y);
  return keepRoom(next, id);
}

export const moveCorner = (doc: LayoutDoc, id: string, index: number, x: number, y: number) => {
  const room = doc.ents.find((item) => item.id === id);
  return room && reshapeRoom(doc, id, footprint(room).map((point, at): Pt => (at === index ? [x, y] : point)));
};

/** Adds a corner after the given one. */
export const addCorner = (doc: LayoutDoc, id: string, index: number, x: number, y: number) => {
  const room = doc.ents.find((item) => item.id === id);
  if (!room) return null;
  const ring = footprint(room);
  return reshapeRoom(doc, id, [...ring.slice(0, index + 1), [x, y], ...ring.slice(index + 1)]);
};

export const removeCorner = (doc: LayoutDoc, id: string, index: number) => {
  const room = doc.ents.find((item) => item.id === id);
  return room ? reshapeRoom(doc, id, footprint(room).filter((_, at) => at !== index)) : null;
};

/** Turns an item or a room, with everything in it, by any part of a quarter turn. */
export function turnEntity(doc: LayoutDoc, id: string, q: number): LayoutDoc | null {
  const before = doc.ents.find((item) => item.id === id);
  if (!before || isFixedRoom(doc, before)) return null;
  const next = clone(doc);
  const entity = next.ents.find((item) => item.id === id)!;
  if (!isRoom(entity)) {
    entity.r = spin(entity.r + q);
    followHost(next, before);
    return next;
  }
  const around = ([x, y]: Pt): Pt => {
    const [dx, dy] = turn(x - before.x, y - before.y, q);
    return [r3(before.x + dx), r3(before.y + dy)];
  };
  const kids = carried(next, entity);
  const door = doorAt(before);
  const [nx, ny] = turn(...NORMAL[before.door ?? "s"], q + door.tilt / QUARTER);
  if (entity.poly || !Number.isInteger(spin(q))) {
    entity.poly = footprint(before).map(around);
    fitRoomToPoly(entity);
  } else if (spin(q) % 2) [entity.w, entity.d] = [entity.d, entity.w];
  entity.door = Math.abs(ny) > Math.abs(nx) - 1e-6 ? (ny > 0 ? "s" : "n") : nx > 0 ? "e" : "w";
  placeDoor(entity, ...around([door.x, door.y]));
  for (const item of kids) {
    [item.x, item.y] = around([item.x, item.y]);
    item.r = spin(item.r + q);
  }
  return keepRoom(next, id);
}

/** Lines a free angle up with the walls around an item, or with the nearest 5 degrees. */
export function snapTurn(doc: LayoutDoc, entity: Entity, r: number) {
  let best = Math.round(r * 18) / 18;
  let least = 0.045;
  for (const room of doc.ents) {
    if (!isRoom(room) || room.id === entity.id || !pointInPolygon([entity.x, entity.y], footprint(room))) continue;
    for (const edge of wallEdges(footprint(room))) {
      const wall = Math.atan2(edge.u[1], edge.u[0]) / QUARTER;
      const near = wall + Math.round(r - wall);
      if (Math.abs(near - r) >= least) continue;
      least = Math.abs(near - r);
      best = near;
    }
  }
  return spin(best);
}

/** Snaps a point to a nearby room corner, then to a wall, then to 5 cm. */
export function snapPoint(doc: LayoutDoc, x: number, y: number, reach: number, skip?: string): Pt {
  let corner: Pt | null = null;
  let wall: Pt | null = null;
  let [near, close] = [reach, reach];
  for (const room of doc.ents) {
    if (!isRoom(room) || room.id === skip) continue;
    const box = polygonBox(footprint(room));
    if (x < box.x - reach || y < box.y - reach || x > box.x + box.w + reach || y > box.y + box.d + reach) continue;
    const ring = footprint(room);
    ring.forEach((a, index) => {
      const b = ring[(index + 1) % ring.length];
      const gap = Math.hypot(a[0] - x, a[1] - y);
      if (gap < near) [near, corner] = [gap, a];
      const length = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1;
      const t = Math.min(1, Math.max(0, ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1])) / length));
      const on: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const away = Math.hypot(on[0] - x, on[1] - y);
      if (away < close) [close, wall] = [away, on];
    });
  }
  const [px, py] = corner ?? wall ?? [Math.round(x * 20) / 20, Math.round(y * 20) / 20];
  return [r3(px), r3(py)];
}

/** Adds a room of any shape, with its door on the longest wall that opens onto clear floor. */
export function addPolygonRoom(doc: LayoutDoc, ring: Ring, k: RoomKind = "meeting"): { doc: LayoutDoc; id: string } | null {
  const poly = ring.map(([x, y]): Pt => [r3(x), r3(y)]);
  if (!isSoundRing(poly)) return null;
  const next = clone(doc);
  const room = fitRoomToPoly({ id: nextEntityId(), k, x: 0, y: 0, r: 0, poly, door: "s", wall: ROOMS[k].wall, name: ROOMS[k].n });
  for (const edge of wallEdges(poly)) {
    const middle: Pt = [edge.a[0] + (edge.u[0] * edge.length) / 2, edge.a[1] + (edge.u[1] * edge.length) / 2];
    const front: Pt = [middle[0] - edge.n[0] * 0.6, middle[1] - edge.n[1] * 0.6];
    const free = doc.shell ? inOutline(doc.shell, front) && !shellBlock(doc.shell, boxRing(...front, 0.7, 0.7, 0), ["door"]) : front[0] > 0 && front[1] > 0 && front[0] < doc.W && front[1] < doc.D;
    if (!free || edge.length < 1) continue;
    room.door = Math.abs(edge.n[1]) >= Math.abs(edge.n[0]) ? (edge.n[1] > 0 ? "n" : "s") : edge.n[0] > 0 ? "w" : "e";
    placeDoor(room, ...middle);
    const at = doorAt(room);
    if (Math.hypot(at.x - middle[0], at.y - middle[1]) < 0.15) break;
  }
  // Rooms are drawn before furniture, so a new one never covers what already stands there.
  next.ents.splice(next.ents.findLastIndex(isRoom) + 1, 0, room);
  return { doc: next, id: room.id };
}
