import { clone, furnitureSpec, isRoom, LIMITS } from "@/studio/catalog";
import { doorAt, entityName, hit, inside, rect } from "@/studio/geometry";
import { hasPlanGeometry } from "@/studio/layout";
import { doorFront, exitApproach } from "@/studio/reserve";
import { outsideDoors } from "@/studio/shell";
import type { DoorSide, Entity, LayoutDoc, LayoutLimits, Rect, RoomKind } from "@/studio/types";
import { constraintsFor } from "./constraints";
import { assumedExits, DEFAULT_EXIT_WIDTH, effectiveExits, nextExitId, placeExit } from "./context";
import { evaluateCompliance, rulesFor } from "./evaluate";
import { occupantLoad, seatCount } from "./facts";
import { countedWidth } from "./measures/egress";
import { innerReach } from "./measures/interior";
import { param } from "./measures/types";
import { clearFacade, isMovable, repairLayout } from "./repair";
import type { BuildingContext, ComplianceReport, ExitPoint, RuleResult } from "./types";

const round2 = (value: number) => Math.round(value * 100) / 100;
const up = (value: number) => Math.ceil(value * 100 - 1e-6) / 100;
type Room = Entity & { k: RoomKind; w: number; d: number };
type Spot = { x: number; y: number; width: number };

/** Guidelines the studio can change, in the order they are best fixed. */
export const FIX_ORDER = [
  "egress.exit.count",
  "egress.exit.width",
  "egress.exit.capacity",
  "egress.exit.swing",
  "access.door.width",
  "access.door.swing",
  "space.cabin.width",
  "space.cabin.area",
  "space.pantry.area",
  "egress.travel.distance",
  "egress.deadend.length",
  "space.cabin.exit",
  "egress.corridor.width",
  "egress.reachability",
  "access.route.width",
  "access.turning.space",
  "access.facade.clearance",
  "access.aisle.width",
];
const APPLY = new Set(FIX_ORDER);
const ROUTES = new Set(["egress.corridor.width", "egress.reachability", "access.route.width", "access.turning.space", "access.aisle.width"]);
const SIDES: DoorSide[] = ["s", "n", "e", "w"];

export type ApplyResult = { doc: LayoutDoc; context: BuildingContext; changes: string[]; report?: ComplianceReport };

export function canApply(result: RuleResult) {
  // A drawn building is never edited in place.
  return !result.cause && APPLY.has(result.topic) && (result.status === "fail" || result.status === "warning");
}

/** Failures no layout change can settle, such as ceiling height, building stairs, and washrooms. */
export function isBuildingLimit(result: RuleResult) {
  return result.cause ? result.cause === "building" : !APPLY.has(result.topic);
}

export function fixable(report: ComplianceReport) {
  return report.results.filter((result) => result.status === "fail" && !result.cause && APPLY.has(result.topic));
}

export function penalty(report: ComplianceReport) {
  return report.results.reduce((sum, result) => sum + (result.status === "fail" ? 10 + Math.min(5, result.entityIds.length) : 0), 0) + report.counts.warning;
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const roomsOf = (doc: LayoutDoc) => doc.ents.filter(isRoom) as Room[];
const enclosed = (doc: LayoutDoc) => roomsOf(doc).filter((room) => room.wall !== "open");
const contents = (doc: LayoutDoc, room: Room) => {
  const box = rect(room);
  return doc.ents.filter((entity) => isMovable(entity) && entity.x > box.x && entity.x < box.x + box.w && entity.y > box.y && entity.y < box.y + box.d);
};

/** The lower headcount that tenant staircases can carry, when reducing it settles the check. */
export function feasibleHeadcount(report: ComplianceReport, floor: { W: number; D: number }) {
  const stair = report.results.find((result) => result.topic === "egress.stair.capacity");
  if (stair?.status !== "fail" || !stair.required) return null;
  const count = Math.floor(stair.required);
  if (count < LIMITS.ws[0] || count > LIMITS.ws[1]) return null;
  // The code occupant load of the floor area stays even when headcount drops.
  return occupantLoad(floor.W * floor.D, count) <= count ? count : null;
}

/** Existing structure that repairs leave alone. */
type Guard = { locked: boolean; core: Rect[]; exits: Rect[] };

export function isFixedRoom(room: Entity) {
  return room.k === "wc" || room.k === "menwc" || room.k === "womenwc" || room.k === "accessible" || room.k === "staircase" || room.k === "fireexit" || room.k === "lobby" || /stair|\blift|elevator|shaft|\bcore\b|toilet|washroom|restroom/i.test(room.name ?? "");
}

const editable = (room: Entity, guard: Guard) => !guard.locked && !isFixedRoom(room);

function guardFor(doc: LayoutDoc, context: BuildingContext, limits: LayoutLimits): Guard {
  return { locked: hasPlanGeometry(doc), core: limits.core, exits: effectiveExits(context, doc).map((exit) => exitApproach(exit, doc.W, doc.D, limits.corridor)) };
}

function blocked(doc: LayoutDoc, box: Rect, ignore: string[], guard: Guard) {
  if (!inside(box, { x: 0, y: 0, w: doc.W, d: doc.D }, 0.02)) return true;
  if ([...guard.core, ...guard.exits].some((area) => hit(box, area, 0.02))) return true;
  return roomsOf(doc).some((room) => !ignore.includes(room.id) && hit(rect(room), box, 0.02));
}

/** Resizes a room, keeps its furniture inside, and slides out anything its new walls cut through. */
function reshape(doc: LayoutDoc, room: Room, box: Rect) {
  const items = contents(doc, room);
  const own = new Set(items.map((item) => item.id));
  room.x = round2(box.x + box.w / 2);
  room.y = round2(box.y + box.d / 2);
  room.w = round2(box.w);
  room.d = round2(box.d);
  const next = rect(room);
  const drop = new Set<string>();
  for (const item of items) {
    const foot = rect(item);
    if (foot.w > next.w || foot.d > next.d) {
      drop.add(item.id);
      continue;
    }
    item.x = round2(Math.min(next.x + next.w - foot.w / 2, Math.max(next.x + foot.w / 2, item.x)));
    item.y = round2(Math.min(next.y + next.d - foot.d / 2, Math.max(next.y + foot.d / 2, item.y)));
  }
  doc.ents = doc.ents.filter((entity) => !drop.has(entity.id) && (own.has(entity.id) || !isMovable(entity) || !hit(rect(entity), next, 0.02)));
}

/** Candidate footprints anchored to each corner and the centre of the room. */
function footprints(box: Rect, options: Array<[number, number]>): Rect[] {
  const out: Rect[] = [];
  for (const [w, d] of options) {
    for (const fx of [0, 1, 0.5]) for (const fy of [0, 1, 0.5]) out.push({ x: box.x + (box.w - w) * fx, y: box.y + (box.d - d) * fy, w, d });
  }
  return out;
}

/** Whether a larger footprint would close off a door. */
function closesDoor(doc: LayoutDoc, room: Room, next: Rect, depth: number) {
  const moved = { ...room, x: next.x + next.w / 2, y: next.y + next.d / 2, w: next.w, d: next.d };
  const floor = { x: 0, y: 0, w: doc.W, d: doc.D };
  if (room.wall !== "open" && inside(doorFront(room, depth), floor, 0.05) && !inside(doorFront(moved, depth), floor, 0.05)) return true;
  return enclosed(doc).some((other) => {
    if (other.id === room.id) return false;
    const front = doorFront(other, depth);
    return hit(front, next, 0.05) && !hit(front, rect(room), 0.05);
  });
}

function growRoom(doc: LayoutDoc, room: Room, area: number, side: number, guard: Guard, limits: LayoutLimits) {
  if (!editable(room, guard)) return false;
  const box = rect(room);
  const w = up(Math.max(room.w, side));
  const d = up(Math.max(room.d, side));
  const options: Array<[number, number]> = [[up(Math.max(w, area / d)), d]];
  if (area / w > d) options.push([w, up(area / w)]);
  if (w * d < area && Math.sqrt(area) > Math.max(w, d)) options.push([up(Math.sqrt(area)), up(Math.sqrt(area))]);
  options.sort((a, b) => a[0] * a[1] - b[0] * b[1]);
  const tries = footprints(box, options).filter((next) => !closesDoor(doc, room, next, limits.corridor));
  const free = tries.find((next) => !blocked(doc, next, [room.id], guard));
  if (free) {
    reshape(doc, room, free);
    return true;
  }
  // Borrow the strip from one neighbour that stays large enough.
  for (const next of tries) {
    const hitRooms = roomsOf(doc).filter((other) => other.id !== room.id && hit(rect(other), next, 0.02));
    const other = hitRooms[0];
    if (hitRooms.length !== 1 || !editable(other, guard) || blocked(doc, next, [room.id, other.id], guard)) continue;
    const o = rect(other);
    let rest: Rect;
    if (next.x + next.w < o.x + o.w && next.x < o.x) rest = { ...o, x: next.x + next.w, w: o.x + o.w - next.x - next.w };
    else if (next.x > o.x && next.x + next.w > o.x + o.w) rest = { ...o, w: next.x - o.x };
    else if (next.y + next.d < o.y + o.d && next.y < o.y) rest = { ...o, y: next.y + next.d, d: o.y + o.d - next.y - next.d };
    else if (next.y > o.y && next.y + next.d > o.y + o.d) rest = { ...o, d: next.y - o.y };
    else continue;
    if (Math.min(rest.w, rest.d) < Math.max(2.2, limits.roomMin) || rest.w * rest.d < Math.max(limits.roomArea, limits.pantryArea, o.w * o.d * 0.6)) continue;
    reshape(doc, other, rest);
    reshape(doc, room, next);
    return true;
  }
  return false;
}

function seedExits(doc: LayoutDoc, context: BuildingContext, limits: LayoutLimits) {
  if (context.exits.length || doc.exits?.length || outsideDoors(doc.shell).length) return;
  doc.exits = assumedExits(doc, limits.exitCount, limits.exitWidth).map(({ x, y, width }) => ({ x, y, width }));
}

/** Widens exits just enough, in the 250 mm steps that count toward capacity. */
function widenForCapacity(doc: LayoutDoc, context: BuildingContext, required: number): { context: BuildingContext; width: number } {
  const rule = rulesFor(doc, context).rules.rules.find((item) => item.topic === "egress.exit.capacity");
  const level = rule?.limit?.per?.factor ?? 0.0065;
  const stair = rule ? param(rule, "stairFactor", 0.01) : 0.01;
  const exits = effectiveExits(context, doc);
  const total = (floor: number) => exits.reduce((sum, exit) => sum + countedWidth(Math.max(exit.width, floor)) * (exit.kind === "stair" ? level / stair : 1), 0);
  let width = 1;
  while (width < 6 && total(width) < required - 1e-6) width += 0.25;
  return { context: setExitWidth(doc, context, width), width };
}

function setExitWidth(doc: LayoutDoc, context: BuildingContext, width: number): BuildingContext {
  const widen = <T extends { width: number }>(list: T[]) => list.map((exit) => ({ ...exit, width: Math.max(exit.width, width) }));
  if (context.exits.length) return { ...context, exits: widen(context.exits) };
  doc.exits = widen(doc.exits ?? []);
  return context;
}

const walk = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/** Adds an exit near a point, or as far as possible from the others when no point is given. */
function addExit(doc: LayoutDoc, context: BuildingContext, near: { x: number; y: number } | null, limits: LayoutLimits): BuildingContext | null {
  seedExits(doc, context, limits);
  const exits: Spot[] = context.exits.length ? context.exits : (doc.exits ?? []);
  if (exits.length >= 12) return null;
  const rooms = enclosed(doc).map(rect);
  const parts = doc.ents.filter((entity) => !isRoom(entity) && furnitureSpec(entity)?.part).map(rect);
  const half = Math.max(limits.corridor, limits.exitWidth) / 2;
  const spacing = Math.min(6, Math.hypot(doc.W, doc.D) / 4);
  const spots: Array<{ x: number; y: number }> = [];
  for (let x = half; x <= doc.W - half + 1e-6; x += 0.5) spots.push({ x, y: 0 }, { x, y: doc.D });
  for (let y = half; y <= doc.D - half + 1e-6; y += 0.5) spots.push({ x: 0, y }, { x: doc.W, y });
  let best: { x: number; y: number } | null = null;
  let score = Infinity;
  for (const loose of [false, true]) {
    for (const spot of spots) {
      const approach = exitApproach({ ...spot, width: limits.exitWidth }, doc.W, doc.D, limits.corridor);
      if (!loose && rooms.some((box) => hit(box, approach, 0.02))) continue;
      if (limits.core.some((box) => hit(box, approach, 0.02))) continue;
      const away = Math.min(...exits.map((exit) => Math.hypot(exit.x - spot.x, exit.y - spot.y)), 1e3);
      if (away < spacing) continue;
      const cost = (near ? walk(spot, near) : -away) + (parts.some((box) => hit(box, approach, 0.05)) ? 4 : 0);
      if (cost < score) {
        score = cost;
        best = spot;
      }
    }
    // A placed exit may sit behind rooms only because the layout is rebuilt around it.
    if (best || !context.exits.length || hasPlanGeometry(doc)) break;
  }
  if (!best) return null;
  const width = Math.min(limits.exitWidth, Math.max(DEFAULT_EXIT_WIDTH, ...exits.map((exit) => exit.width)));
  const approach = exitApproach({ ...best, width }, doc.W, doc.D, limits.corridor);
  doc.ents = doc.ents.filter((entity) => !isMovable(entity) || !hit(rect(entity), approach, 0.02) || rooms.some((room) => inside(rect(entity), room, 0.05)));
  if (context.exits.length) {
    const exit: ExitPoint = placeExit(best.x, best.y, doc.W, doc.D, nextExitId(context.exits), width);
    return { ...context, exits: [...context.exits, exit] };
  }
  doc.exits = [...(doc.exits ?? []), { x: round2(best.x), y: round2(best.y), width }];
  return context;
}

function remotePoint(result: RuleResult | undefined) {
  const route = result?.geometry.find((mark) => mark.kind === "path");
  return route?.kind === "path" && route.points[0] ? { x: route.points[0][0], y: route.points[0][1] } : null;
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);

function shrinkBand(doc: LayoutDoc, required: number, guard: Guard, limits: LayoutLimits) {
  const rooms = enclosed(doc);
  let changed = false;
  const shrink = (room: Room, axis: "w" | "d", amount: number, keepLow: boolean) => {
    if (amount <= 0 || !editable(room, guard)) return false;
    const size = room[axis];
    const next = Math.floor(Math.max(1.5, limits.roomMin, size - amount) * 100 + 1e-6) / 100;
    if (next >= size) return false;
    const box = rect(room);
    const other = axis === "w" ? box.d : box.w;
    if (next * other < limits.roomArea) return false;
    if (axis === "w") reshape(doc, room, { ...box, x: keepLow ? box.x : box.x + size - next, w: next });
    else reshape(doc, room, { ...box, y: keepLow ? box.y : box.y + size - next, d: next });
    changed = true;
    return true;
  };
  for (const room of rooms) {
    const box = rect(room);
    const [left, right, top, bottom] = [box.x, doc.W - box.x - box.w, box.y, doc.D - box.y - box.d];
    if (left > 0.2 && left < required) shrink(room, "w", required - left, false);
    if (right > 0.2 && right < required) shrink(room, "w", required - right, true);
    if (top > 0.2 && top < required) shrink(room, "d", required - top, false);
    if (bottom > 0.2 && bottom < required) shrink(room, "d", required - bottom, true);
  }
  for (let i = 0; i < rooms.length; i += 1) {
    for (let j = i + 1; j < rooms.length; j += 1) {
      const a = rect(rooms[i]);
      const b = rect(rooms[j]);
      const pair = (axis: "w" | "d", first: boolean, gap: number) => {
        if (gap <= 0.05 || gap >= required) return;
        const extra = required - gap + 0.04;
        const both = editable(rooms[i], guard) && editable(rooms[j], guard);
        shrink(rooms[i], axis, both ? extra / 2 : extra, first);
        shrink(rooms[j], axis, both ? extra / 2 : extra, !first);
      };
      if (overlap(a.x, a.x + a.w, b.x, b.x + b.w) > 0.4) pair("d", a.y < b.y, a.y < b.y ? b.y - (a.y + a.d) : a.y - (b.y + b.d));
      if (overlap(a.y, a.y + a.d, b.y, b.y + b.d) > 0.4) pair("w", a.x < b.x, a.x < b.x ? b.x - (a.x + a.w) : a.x - (b.x + b.w));
    }
  }
  return changed;
}

function doorClear(doc: LayoutDoc, room: Room, depth: number, core: Rect[]) {
  const front = doorFront(room, depth);
  if (!inside(front, { x: 0, y: 0, w: doc.W, d: doc.D }, 0.05)) return false;
  return !core.some((box) => hit(front, box, 0.05)) && !enclosed(doc).some((other) => other.id !== room.id && hit(front, rect(other), 0.05));
}

/** Clears furniture standing just inside or outside a door. */
function clearDoor(doc: LayoutDoc, room: Room, depth: number) {
  const door = doorAt(room);
  const zone = { x: door.x - 0.5, y: door.y - 0.5, w: 1, d: 1 };
  const front = doorFront(room, depth);
  const own = new Set(contents(doc, room).map((item) => item.id));
  const others = enclosed(doc).filter((other) => other.id !== room.id).map(rect);
  doc.ents = doc.ents.filter((entity) => {
    if (!isMovable(entity)) return true;
    const box = rect(entity);
    if (own.has(entity.id)) return !hit(box, zone, 0.02) || Boolean(furnitureSpec(entity).meet) || entity.k === "exec";
    return !hit(box, front, 0.02) || others.some((other) => inside(box, other, 0.05));
  });
}

/** Turns a blocked door, and slides it along its wall, until it opens onto a clear route. */
function reopenDoors(doc: LayoutDoc, ids: string[], guard: Guard, limits: LayoutLimits) {
  if (guard.locked) return 0;
  let moved = 0;
  for (const room of enclosed(doc)) {
    if (!ids.includes(room.id) || !editable(room, guard) || doorClear(doc, room, limits.corridor, guard.core)) continue;
    const { door, dp } = room;
    const found = [door ?? "s", ...SIDES].some((side) =>
      [dp ?? 0.8, 0.5, 0.25, 0.75].some((spot) => {
        room.door = side;
        room.dp = spot;
        return doorClear(doc, room, limits.corridor, guard.core);
      }),
    );
    if (found) {
      clearDoor(doc, room, limits.corridor);
      moved += 1;
    } else {
      room.door = door;
      room.dp = dp;
    }
  }
  return moved;
}

/** Swaps what two rooms are used for and carries their furniture across. */
function swapUse(doc: LayoutDoc, a: Room, b: Room, depth: number) {
  const carry = (items: Entity[], from: Room, to: Room) => items.map((item) => ({ ...item, x: round2(item.x + to.x - from.x), y: round2(item.y + to.y - from.y) })).filter((item) => inside(rect(item), rect(to), 0.02));
  const inA = contents(doc, a);
  const inB = contents(doc, b);
  const gone = new Set([...inA, ...inB].map((item) => item.id));
  doc.ents = [...doc.ents.filter((entity) => !gone.has(entity.id)), ...carry(inA, a, b), ...carry(inB, b, a)];
  const kept = { k: a.k, name: a.name, wall: a.wall };
  Object.assign(a, { k: b.k, name: b.name, wall: b.wall });
  Object.assign(b, kept);
  clearDoor(doc, a, depth);
  clearDoor(doc, b, depth);
}

/** Brings far cabins closer to an exit by moving the door or swapping with a nearer room. */
function moveCabinsCloser(doc: LayoutDoc, ids: string[], context: BuildingContext, required: number, guard: Guard, limits: LayoutLimits) {
  if (guard.locked) return 0;
  const exits = effectiveExits(context, doc);
  const reach = (room: Room) => {
    const door = doorAt(room);
    return Math.min(...exits.map((exit) => walk(exit, door))) + innerReach(room);
  };
  let moved = 0;
  const done = new Set<string>();
  for (const cabin of enclosed(doc)) {
    if (!ids.includes(cabin.id) || cabin.k !== "cabin") continue;
    const start = { door: cabin.door, dp: cabin.dp };
    let best = { ...start, length: reach(cabin) };
    for (const side of SIDES) {
      for (const dp of [0.3, 0.5, 0.7]) {
        Object.assign(cabin, { door: side, dp });
        const length = reach(cabin);
        if (length < best.length - 0.05 && doorClear(doc, cabin, limits.corridor, guard.core)) best = { door: side, dp, length };
      }
    }
    if (best.length <= required && (best.door !== start.door || best.dp !== start.dp)) {
      Object.assign(cabin, { door: best.door, dp: best.dp });
      clearDoor(doc, cabin, limits.corridor);
      moved += 1;
      continue;
    }
    Object.assign(cabin, start);
    const size = cabin.w * cabin.d;
    const target = enclosed(doc)
      .filter((other) => ["meeting", "focus", "storeroom", "it", "other", "board"].includes(other.k) && !done.has(other.id) && editable(other, guard) && other.w * other.d >= Math.max(limits.roomArea, size * 0.55) && other.w * other.d <= size * 1.8 && reach(other) <= required && reach(other) + 0.2 < reach(cabin))
      .sort((p, q) => Math.abs(p.w * p.d - size) - Math.abs(q.w * q.d - size))[0];
    if (!target) continue;
    swapUse(doc, cabin, target, limits.corridor);
    done.add(target.id);
    moved += 1;
  }
  return moved;
}

/** Drops filler pieces beside tight desks first and the desks themselves only as a last step. */
function thinAisles(doc: LayoutDoc, ids: string[], limits: LayoutLimits, desks: boolean) {
  const targets = doc.ents.filter((entity) => ids.includes(entity.id) && isMovable(entity));
  const rooms = enclosed(doc).map(rect);
  const before = doc.ents.length;
  if (desks) {
    const gone = new Set(targets.slice(0, Math.max(1, Math.ceil(targets.length / 2))).map((entity) => entity.id));
    doc.ents = doc.ents.filter((entity) => !gone.has(entity.id));
  } else {
    const pad = limits.aisle;
    const zones = targets.map((entity) => {
      const box = rect(entity);
      return { x: box.x - pad, y: box.y - pad, w: box.w + pad * 2, d: box.d + pad * 2 };
    });
    doc.ents = doc.ents.filter((entity) => {
      if (!isMovable(entity) || entity.k === "desk" || entity.k === "bench" || entity.k === "booth") return true;
      const box = rect(entity);
      return !zones.some((zone) => hit(box, zone, 0)) || rooms.some((room) => inside(box, room, 0.05));
    });
  }
  return before - doc.ents.length;
}

type Attempt = { doc: LayoutDoc; context: BuildingContext; changes: string[]; report: ComplianceReport };

function focusedReport(report: ComplianceReport, topic: string): ComplianceReport {
  return { ...report, results: report.results.map((result) => (result.topic === topic ? { ...result, status: "fail" } : result.status === "fail" ? { ...result, status: "pass" } : result)) };
}

type Strategy = (doc: LayoutDoc, context: BuildingContext, result: RuleResult) => { changes: string[]; context?: BuildingContext };

function strategies(topic: string, source: LayoutDoc, report: ComplianceReport, context: BuildingContext, limits: LayoutLimits): Strategy[] {
  const guard = guardFor(source, context, limits);
  const rooms = (doc: LayoutDoc, result: RuleResult) => roomsOf(doc).filter((room) => result.entityIds.includes(room.id));
  const one = (ok: unknown, text: string) => ({ changes: ok ? [text] : [] });
  const exitNear = (far: boolean): Strategy => (doc, ctx, result) => {
    const next = addExit(doc, ctx, far ? remotePoint(result) : null, limits);
    return next ? { changes: [far ? "Added an exit closer to the remote part of the floor." : "Added an exit away from the others."], context: next } : { changes: [] };
  };
  const repair: Strategy = (doc, ctx) => {
    const repaired = repairLayout(doc, focusedReport(report, topic), ctx, limits, guard.locked);
    doc.ents = repaired.doc.ents;
    if (repaired.doc.exits) doc.exits = repaired.doc.exits;
    return { changes: repaired.changes };
  };

  switch (topic) {
    case "access.door.width":
      return [(doc, _ctx, result) => {
        const list = rooms(doc, result).filter((room) => !isFixedRoom(room));
        for (const room of list) room.dw = Math.max(limits.door, result.required ?? 0);
        return one(list.length, `Widened ${plural(list.length, "room door")} to ${limits.door.toFixed(2)} m.`);
      }];
    case "access.door.swing":
      return [(doc, _ctx, result) => {
        const list = rooms(doc, result).filter((room) => !isFixedRoom(room));
        for (const room of list) room.ds = "in";
        return one(list.length, `Turned ${plural(list.length, "room door")} to swing into the room.`);
      }];
    case "egress.exit.width":
      return [(doc, ctx, result) => {
        seedExits(doc, ctx, limits);
        const width = Math.max(DEFAULT_EXIT_WIDTH, result.required ?? 1);
        return { context: setExitWidth(doc, ctx, width), changes: [`Widened the exits to ${width.toFixed(2)} m.`] };
      }];
    case "egress.exit.capacity":
      return [(doc, ctx, result) => {
        seedExits(doc, ctx, limits);
        const widened = widenForCapacity(doc, ctx, result.required ?? 0);
        return { context: widened.context, changes: [`Widened the exits to ${widened.width.toFixed(2)} m to carry the occupant load.`] };
      }, exitNear(false)];
    case "egress.exit.swing":
      return [(_doc, ctx) => ({ context: { ...ctx, exits: ctx.exits.map((exit) => ({ ...exit, swing: "out" as const })) }, changes: ctx.exits.length ? ["Set the exit doors to swing outward."] : [] })];
    case "egress.exit.count":
      return [(doc, ctx, result) => {
        seedExits(doc, ctx, limits);
        const count = (current: BuildingContext) => current.exits.length || doc.exits?.length || 0;
        const have = count(ctx);
        const travel = report.results.find((item) => item.topic === "egress.travel.distance" && item.status === "fail");
        let next = ctx;
        for (let i = have; i < (result.required ?? 2); i += 1) {
          const added = addExit(doc, next, i === have ? remotePoint(travel) : null, limits);
          if (!added) break;
          next = added;
        }
        const now = count(next);
        return now > have ? { context: next, changes: [`Added ${plural(now - have, "exit")} so the floor has ${now}.`] } : { changes: [] };
      }];
    case "egress.travel.distance":
    case "egress.deadend.length":
    case "space.cabin.exit": {
      // Furniture can force a long detour. Opening a direct line avoids asking for a new exit.
      const direct: Strategy = (doc, ctx, result) => {
        const path = result.geometry.find((mark) => mark.kind === "path");
        const from = remotePoint(result);
        if (!from || path?.kind !== "path" || result.measured === undefined) return { changes: [] };
        const [ex, ey] = path.points.at(-1)!;
        if (result.measured < walk(from, { x: ex, y: ey }) + 1) return { changes: [] };
        const repaired = repairLayout(doc, focusedReport(report, topic), ctx, limits, guard.locked, [from.x, from.y]);
        doc.ents = repaired.doc.ents;
        return { changes: repaired.changes };
      };
      if (topic !== "space.cabin.exit") return [direct, exitNear(true)];
      return [(doc, ctx, result) => {
        const moved = moveCabinsCloser(doc, result.entityIds, ctx, result.required ?? limits.cabinTravel, guard, limits);
        return one(moved, `Brought ${plural(moved, "cabin")} closer to an exit.`);
      }, direct, exitNear(true)];
    }

    case "space.cabin.area":
    case "space.cabin.width":
      return [(doc, _ctx, result) => {
        const area = (topic === "space.cabin.area" ? (result.required ?? limits.roomArea) : limits.roomArea) + 0.02;
        const grown = rooms(doc, result).filter((room) => growRoom(doc, room, area, limits.roomMin, guard, limits));
        return one(grown.length, `Enlarged ${plural(grown.length, "cabin")} to the minimum size.`);
      }];
    case "space.pantry.area":
      return [(doc, _ctx, result) => {
        const grown = rooms(doc, result).filter((room) => growRoom(doc, room, (result.required ?? 5) + 0.05, Math.max(limits.pantryWidth, 1.82), guard, limits));
        return { changes: grown.map((room) => `Enlarged ${entityName(room)} to the minimum size.`) };
      }];
    case "access.facade.clearance":
      return [(doc, _ctx, result) => ({ changes: clearFacade(doc, Math.max(limits.facade, result.required ?? 0), limits.core, guard.exits) })];
  }
  if (!ROUTES.has(topic)) return [];
  const list: Strategy[] = [repair];
  const reopen: Strategy = (doc, _ctx, result) => {
    const moved = reopenDoors(doc, result.entityIds, guard, limits);
    return one(moved, `Turned ${plural(moved, "room door")} toward a clear route.`);
  };
  const corridors: Strategy = (doc, _ctx, result) => {
    if (!shrinkBand(doc, result.required ?? limits.corridor, guard, limits)) return { changes: [] };
    const moved = reopenDoors(doc, result.entityIds, guard, limits);
    return { changes: ["Opened the escape corridor to the required width.", ...(moved ? [`Turned ${plural(moved, "room door")} toward a clear route.`] : [])] };
  };
  const thin = (desks: boolean): Strategy => (doc, _ctx, result) => {
    const gone = thinAisles(doc, result.entityIds, limits, desks);
    return one(gone, desks ? `Removed ${plural(gone, "workstation")} with no clear passage.` : `Removed ${plural(gone, "loose item")} from narrow passages.`);
  };
  if (topic === "access.aisle.width") return [thin(false), repair, thin(true)];
  list.push(reopen, (doc, ctx, result) => {
    // A turned door can still face blocked furniture.
    const out = reopen(doc, ctx, result);
    if (!out.changes.length) return out;
    const repaired = repairLayout(doc, focusedReport(report, topic), ctx, limits, true);
    doc.ents = repaired.doc.ents;
    return { changes: [...out.changes, ...repaired.changes] };
  });
  if (topic === "egress.corridor.width" || topic === "access.route.width") list.push(corridors);
  if (topic === "egress.reachability") list.push(thin(true));
  list.push((doc, _ctx, result) => {
    const before = doc.ents.length;
    for (const room of rooms(doc, result)) clearDoor(doc, room, limits.corridor + 0.6);
    return one(before > doc.ents.length, "Cleared furniture around a blocked door.");
  });
  return list;
}

function improved(before: RuleResult, after: RuleResult) {
  if (!canApply(after)) return true;
  if (before.measured === undefined || after.measured === undefined || before.measured === after.measured) return false;
  return before.op === ">=" ? after.measured > before.measured : after.measured < before.measured;
}

/**
 * Applies one building guideline to the current layout. Each candidate change is measured again,
 * and only a change that improves the layout is kept.
 */
export function applyGuideline(source: LayoutDoc, context: BuildingContext, topic: string, known?: ComplianceReport): ApplyResult {
  const nothing = { doc: source, context, changes: [] };
  // These fixes move rooms and walls, which a drawn building does not allow.
  if (source.shell) return nothing;
  const report = known ?? evaluateCompliance(source, context);
  const result = report.results.find((item) => item.topic === topic);
  if (!result || !canApply(result)) return nothing;
  const limits = constraintsFor(source.W, source.D, seatCount(source), context);
  let fallback: Attempt | null = null;
  let fallbackScore = Infinity;
  const start = penalty(report);
  for (const strategy of strategies(topic, source, report, context, limits)) {
    const doc = clone(source);
    const out = strategy(doc, context, result);
    if (!out.changes.length) continue;
    const next = evaluateCompliance(doc, out.context ?? context);
    const attempt = { doc, context: out.context ?? context, changes: out.changes, report: next };
    const after = next.results.find((item) => item.topic === topic);
    if (!after) continue;
    const score = penalty(next);
    const settled = !canApply(after);
    if (settled && score < start) return finish(attempt, result);
    const gain = improved(result, after) || score < start;
    // A changed exit list may need the layout redrawn around it, so it is still offered to the caller.
    const exitsChanged = attempt.context !== context;
    if ((gain && score <= start) || exitsChanged || (settled && score < start + 10)) {
      if (score < fallbackScore) {
        fallback = attempt;
        fallbackScore = score;
      }
    }
  }
  return fallback ? finish(fallback, result) : nothing;
}

function finish(attempt: Attempt, result: RuleResult): ApplyResult {
  const notes = [...attempt.doc.notes.filter((note) => !note.startsWith("Applied ")), `Applied ${result.title}. ${attempt.changes[0]}`];
  return { ...attempt, doc: { ...attempt.doc, notes } };
}
