import { clone, furnitureSpec, isRoom } from "@/studio/catalog";
import { hit, inside, rect, solidBox } from "@/studio/geometry";
import { doorFront, doorLane, exitApproach } from "@/studio/reserve";
import type { DoorSide, Entity, LayoutDoc, LayoutLimits, Rect } from "@/studio/types";
import { buildFacts, cellAt, centre, exitCell, INF, nearestFree, type Facts, type Room } from "./facts";
import type { BuildingContext, ComplianceReport } from "./types";

const SIDES: DoorSide[] = ["s", "n", "e", "w"];

function movable(entity: Entity) {
  return !isRoom(entity) && !furnitureSpec(entity)?.part;
}

function clearZone(doc: LayoutDoc, zone: Rect) {
  const before = doc.ents.length;
  const enclosed = doc.ents.filter((room) => isRoom(room) && room.wall !== "open").map(rect);
  doc.ents = doc.ents.filter((entity) => !(movable(entity) && hit(solidBox(entity), zone, 0.02) && !enclosed.some((room) => inside(rect(entity), room, 0.05))));
  return before - doc.ents.length;
}

function doorOpens(doc: LayoutDoc, room: Room, depth: number) {
  const front = doorFront(room, depth);
  if (!inside(front, { x: 0, y: 0, w: doc.W, d: doc.D }, 0.05)) return false;
  return !doc.ents.some((other) => other.id !== room.id && isRoom(other) && other.wall !== "open" && hit(front, rect(other), 0.05));
}

function turnDoor(doc: LayoutDoc, room: Room, depth: number) {
  if (doorOpens(doc, room, depth)) return false;
  const original = room.door;
  for (const side of SIDES) {
    room.door = side;
    if (doorOpens(doc, room, depth)) return true;
  }
  room.door = original;
  return false;
}

/** Finds a route from a point to the nearest exit through furniture, then clears it. */
function carve(doc: LayoutDoc, facts: Facts, from: [number, number], width: number) {
  const { grid } = facts;
  const walls = new Uint8Array(grid.nx * grid.ny);
  for (let c = 0; c < walls.length; c += 1) if (grid.owner[c] >= 0) walls[c] = 1;
  for (const core of facts.context.core) {
    for (let y = core.y; y < core.y + core.d; y += grid.g) for (let x = core.x; x < core.x + core.w; x += grid.g) walls[cellAt(grid, x, y)] = 1;
  }
  const start = cellAt(grid, from[0], from[1]);
  const goals = new Set<number>();
  for (const exit of facts.exits) {
    const c = exitCell(grid, exit, doc);
    if (c >= 0) goals.add(c);
  }
  const previous = new Int32Array(walls.length).fill(-1);
  const cost = new Int32Array(walls.length).fill(INF);
  const buckets: number[][] = [[start]];
  cost[start] = 0;
  let found = -1;
  const need = width / 2;
  search: for (let c = 0; c < buckets.length; c += 1) {
    for (const node of buckets[c] ?? []) {
      if (cost[node] !== c) continue;
      if (goals.has(node)) {
        found = node;
        break search;
      }
      const x = node % grid.nx;
      const y = (node - x) / grid.nx;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const X = x + dx;
        const Y = y + dy;
        if (X < 0 || Y < 0 || X >= grid.nx || Y >= grid.ny) continue;
        const next = Y * grid.nx + X;
        if (walls[next]) continue;
        const value = c + (grid.blocked[next] ? 8 : grid.clear[next] < need ? 3 : 1);
        if (value < cost[next]) {
          cost[next] = value;
          previous[next] = node;
          (buckets[value] ??= []).push(next);
        }
      }
    }
  }
  if (found < 0) return 0;
  const half = width / 2 + grid.g;
  const path: Array<[number, number]> = [];
  for (let node = found; node >= 0; node = previous[node]) path.push(centre(grid, node));
  const before = doc.ents.length;
  const enclosed = doc.ents.filter((room) => isRoom(room) && room.wall !== "open").map(rect);
  const stride = path.filter((_, index) => index % 2 === 0);
  doc.ents = doc.ents.filter((entity) => {
    if (!movable(entity)) return true;
    const box = solidBox(entity);
    if (!stride.some(([x, y]) => x > box.x - half && x < box.x + box.w + half && y > box.y - half && y < box.y + box.d + half)) return true;
    const footprint = rect(entity);
    return enclosed.some((room) => inside(footprint, room, 0.05));
  });
  return before - doc.ents.length;
}

/** Adds an assumed exit near the farthest point when travel distance is too long. */
function addAssumedExit(doc: LayoutDoc, report: ComplianceReport, limits: LayoutLimits) {
  const travel = report.results.find((result) => (result.topic === "egress.travel.distance" || result.topic === "space.cabin.exit") && result.status === "fail" && result.geometry.some((mark) => mark.kind === "path"));
  const route = travel?.geometry.find((mark) => mark.kind === "path");
  if (!route || route.kind !== "path" || !doc.exits?.length || doc.exits.length >= 12) return false;
  const [fx, fy] = route.points[0];
  const enclosed = doc.ents.filter((room) => isRoom(room) && room.wall !== "open").map(rect);
  const half = Math.max(limits.corridor, limits.exitWidth) / 2;
  let best: { x: number; y: number } | null = null;
  let score = Infinity;
  const consider = (x: number, y: number) => {
    const approach = exitApproach({ x, y, width: limits.exitWidth }, doc.W, doc.D, limits.corridor);
    if (enclosed.some((box) => hit(box, approach, 0.02)) || limits.core.some((box) => hit(box, approach, 0.02))) return;
    if (doc.exits!.some((exit) => Math.hypot(exit.x - x, exit.y - y) < 6)) return;
    const distance = Math.abs(x - fx) + Math.abs(y - fy);
    if (distance < score) {
      score = distance;
      best = { x, y };
    }
  };
  for (let x = half; x <= doc.W - half; x += 0.5) {
    consider(x, 0);
    consider(x, doc.D);
  }
  for (let y = half; y <= doc.D - half; y += 0.5) {
    consider(0, y);
    consider(doc.W, y);
  }
  if (!best) return false;
  const { x, y } = best as { x: number; y: number };
  doc.exits = [...doc.exits, { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, width: limits.exitWidth }];
  return true;
}

export type RepairResult = { doc: LayoutDoc; changes: string[] };

export function repairLayout(source: LayoutDoc, report: ComplianceReport, context: BuildingContext, limits: LayoutLimits, keepDoors = false): RepairResult {
  const doc = clone(source);
  const changes: string[] = [];
  const failed = new Map(report.results.filter((result) => result.status === "fail").map((result) => [result.topic, result]));
  const rooms = () => doc.ents.filter(isRoom).filter((room) => room.wall !== "open");

  let doors = 0;
  for (const room of rooms()) {
    if ((room.dw ?? 0.9) < limits.door) {
      room.dw = limits.door;
      doors += 1;
    }
  }
  if (doors) changes.push(`Widened ${doors} room doors to ${limits.door.toFixed(2)} m.`);

  if (failed.has("access.facade.clearance")) {
    const need = Math.max(0.7, limits.facade);
    let moved = 0;
    const enclosedRooms = rooms().map(rect);
    for (const entity of doc.ents) {
      if (!movable(entity) || enclosedRooms.some((room) => inside(solidBox(entity), room, 0.05))) continue;
      const box = rect(entity);
      const left = box.x;
      const right = doc.W - box.x - box.w;
      const top = box.y;
      const bottom = doc.D - box.y - box.d;
      let dx = 0;
      let dy = 0;
      if (left < need) dx += need - left;
      if (right < need) dx -= need - right;
      if (top < need) dy += need - top;
      if (bottom < need) dy -= need - bottom;
      if (!dx && !dy) continue;
      entity.x = Math.round((entity.x + dx) * 100) / 100;
      entity.y = Math.round((entity.y + dy) * 100) / 100;
      moved += 1;
    }
    if (moved) changes.push(`Moved ${moved} ${moved === 1 ? "item" : "items"} in from the facade.`);
  }

  let turned = 0;
  if (!keepDoors) for (const room of rooms()) if (turnDoor(doc, room, 1)) turned += 1;
  if (turned) changes.push(`Turned ${turned} room doors toward the open floor.`);

  const added = !context.exits.length && addAssumedExit(doc, report, limits);
  if (added) changes.push("Assumed one more exit to shorten the longest escape route.");

  let cleared = 0;
  for (const core of context.core) cleared += clearZone(doc, core);
  const facts = buildFacts(doc, context, 10, limits.exitWidth);
  for (const exit of facts.exits) cleared += clearZone(doc, exitApproach(exit, doc.W, doc.D, limits.corridor));

  const corridor = failed.get("egress.corridor.width") ?? failed.get("access.route.width");
  const blocked = failed.get("egress.reachability");
  const turning = failed.get("access.turning.space");
  const affected = new Set([...(corridor?.entityIds ?? []), ...(blocked?.entityIds ?? []), ...(turning?.entityIds ?? [])]);
  for (const room of rooms()) {
    if (!affected.has(room.id)) continue;
    cleared += clearZone(doc, doorLane(room, limits.corridor + 0.1));
  }

  if (corridor || blocked || turning || turned || failed.has("access.aisle.width")) {
    const next = buildFacts(doc, context, 10, limits.exitWidth);
    for (const door of next.doors) {
      if (!affected.has(door.room.id)) continue;
      cleared += carve(doc, next, [door.x + door.nx * (limits.corridor / 2), door.y + door.ny * (limits.corridor / 2)], limits.corridor);
    }
    const links = corridor && corridor.geometry.some((mark) => mark.kind === "point" && next.exits.some((exit) => exit.x === mark.x && exit.y === mark.y));
    const nearest = [...next.exits.slice(1)].sort((a, b) => Math.hypot(a.x - next.exits[0].x, a.y - next.exits[0].y) - Math.hypot(b.x - next.exits[0].x, b.y - next.exits[0].y));
    for (const exit of links ? nearest.slice(0, 1) : []) {
      const c = exitCell(next.grid, exit, doc);
      if (c < 0) continue;
      const [x, y] = centre(next.grid, c);
      const only = { ...next, exits: next.exits.slice(0, 1) };
      cleared += carve(doc, only, [x, y], limits.corridor);
    }
    for (const id of [...(blocked?.entityIds ?? []), ...(failed.get("access.aisle.width")?.entityIds ?? []).slice(0, 6)]) {
      const entity = doc.ents.find((item) => item.id === id);
      if (!entity || isRoom(entity)) continue;
      const cell = nearestFree(next.grid, cellAt(next.grid, entity.x, entity.y), 1.5);
      if (cell >= 0) cleared += carve(doc, next, centre(next.grid, cell), limits.aisle);
    }
  }
  if (added) {
    const next = buildFacts(doc, context, 10, limits.exitWidth);
    const exit = next.exits.at(-1)!;
    const c = exitCell(next.grid, exit, doc);
    if (c >= 0) cleared += carve(doc, { ...next, exits: next.exits.slice(0, -1) }, centre(next.grid, c), limits.corridor);
  }
  if (cleared) changes.push(`Removed ${cleared} furniture ${cleared === 1 ? "item" : "items"} that blocked escape routes.`);
  return { doc, changes };
}
