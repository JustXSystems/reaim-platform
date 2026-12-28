import { clone, isRoom } from "@/studio/catalog";
import { hit, inside, rect, solidBox } from "@/studio/geometry";
import { nextEntityId, rememberIds } from "@/studio/ids";
import { doorLane, exitApproach } from "@/studio/reserve";
import type { Entity, LayoutDoc, LayoutLimits, Rect } from "@/studio/types";
import { constraintsFor } from "./constraints";
import { assumedExits, nextExitId, placeExit } from "./context";
import { evaluateCompliance } from "./evaluate";
import { seatCount } from "./facts";
import { isAccessibleToilet } from "./measures/interior";
import { repairLayout } from "./repair";
import type { BuildingContext, ComplianceReport, ExitPoint, RuleResult } from "./types";

const round2 = (value: number) => Math.round(value * 100) / 100;
const APPLY = new Set([
  "egress.exit.count",
  "egress.travel.distance",
  "egress.deadend.length",
  "egress.exit.width",
  "egress.exit.swing",
  "egress.exit.capacity",
  "egress.corridor.width",
  "egress.reachability",
  "access.route.width",
  "access.door.width",
  "access.door.swing",
  "access.turning.space",
  "access.aisle.width",
  "access.facade.clearance",
  "access.toilet.size",
  "space.cabin.area",
  "space.cabin.width",
  "space.cabin.exit",
  "space.toilet.area",
  "space.pantry.area",
  "sanitation.wc.count",
]);

export type ApplyResult = { doc: LayoutDoc; context: BuildingContext; changes: string[] };

export function canApply(result: RuleResult) {
  return APPLY.has(result.topic) && (result.status === "fail" || result.status === "warning");
}

function floorBox(doc: LayoutDoc): Rect {
  return { x: 0, y: 0, w: doc.W, d: doc.D };
}

function enclosed(doc: LayoutDoc) {
  return doc.ents.filter((entity) => isRoom(entity) && entity.wall !== "open");
}

function blocked(doc: LayoutDoc, box: Rect, ignore: string, core: Rect[]) {
  if (!inside(box, floorBox(doc), 0.02)) return true;
  if (core.some((area) => hit(box, area, 0.02))) return true;
  return enclosed(doc).some((room) => room.id !== ignore && hit(rect(room), box, 0.02));
}

function growRoom(doc: LayoutDoc, room: Entity, minW: number, minD: number, core: Rect[]) {
  if (!isRoom(room)) return false;
  const needW = Math.max(room.w, minW);
  const needD = Math.max(room.d, minD);
  if (needW === room.w && needD === room.d) return false;
  const shifts = [0, 0.2, -0.2, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2];
  for (const dx of shifts) {
    for (const dy of shifts) {
      const next = { x: room.x + dx, y: room.y + dy, w: needW, d: needD };
      const box = { x: next.x - next.w / 2, y: next.y - next.d / 2, w: next.w, d: next.d };
      if (blocked(doc, box, room.id, core)) continue;
      room.x = round2(next.x);
      room.y = round2(next.y);
      room.w = round2(next.w);
      room.d = round2(next.d);
      return true;
    }
  }
  return false;
}

function addRoom(doc: LayoutDoc, kind: Entity["k"], name: string, w: number, d: number, door: Entity["door"], swing: Entity["ds"], limits: LayoutLimits) {
  rememberIds(doc.ents.map((entity) => entity.id));
  const tries: Rect[] = [];
  for (let y = d / 2 + 0.2; y <= doc.D - d / 2 - 0.2; y += 0.4) {
    for (let x = w / 2 + 0.2; x <= doc.W - w / 2 - 0.2; x += 0.4) tries.push({ x: x - w / 2, y: y - d / 2, w, d });
  }
  const found = tries.find((box) => !blocked(doc, box, "", limits.core) && !limits.exits.some((exit) => hit(box, exitApproach(exit, doc.W, doc.D, limits.corridor), 0.05)));
  if (!found) return false;
  doc.ents.push({
    id: nextEntityId(),
    k: kind,
    x: round2(found.x + found.w / 2),
    y: round2(found.y + found.d / 2),
    r: 0,
    w: round2(found.w),
    d: round2(found.d),
    wall: "solid",
    door,
    dw: limits.door,
    ds: swing,
    name,
  });
  return true;
}

function seedExits(doc: LayoutDoc, context: BuildingContext, limits: LayoutLimits) {
  if (context.exits.length || doc.exits?.length) return;
  doc.exits = assumedExits(doc, limits.exitCount, limits.exitWidth).map(({ x, y, width }) => ({ x, y, width }));
}

function widenExits(doc: LayoutDoc, context: BuildingContext, width: number): { context: BuildingContext; changed: boolean } {
  let changed = false;
  if (context.exits.length) {
    const exits = context.exits.map((exit) => {
      if (exit.width >= width) return exit;
      changed = true;
      return { ...exit, width };
    });
    return { context: { ...context, exits }, changed };
  }
  seedExits(doc, context, { ...constraintsFor(doc.W, doc.D, seatCount(doc), context), exitWidth: width });
  doc.exits = (doc.exits ?? []).map((exit) => {
    if (exit.width >= width) return exit;
    changed = true;
    return { ...exit, width };
  });
  return { context, changed };
}

function swingExits(context: BuildingContext): { context: BuildingContext; changed: boolean } {
  if (!context.exits.length) return { context, changed: false };
  let changed = false;
  const exits = context.exits.map((exit) => {
    if (exit.swing === "out") return exit;
    changed = true;
    return { ...exit, swing: "out" as const };
  });
  return { context: { ...context, exits }, changed };
}

function addExit(doc: LayoutDoc, context: BuildingContext, report: ComplianceReport, limits: LayoutLimits) {
  seedExits(doc, context, limits);
  if (context.exits.length) {
    const working = { ...doc, exits: context.exits.map(({ x, y, width }) => ({ x, y, width })) };
    const focused = { ...report, results: report.results.map((result) => (result.topic === "egress.travel.distance" || result.topic === "space.cabin.exit" || result.topic === "egress.deadend.length" ? result : { ...result, status: "pass" as const })) };
    if (!addAssumed(working, focused, limits) && working.exits) {
      const last = working.exits.at(-1);
      if (!last || context.exits.some((exit) => Math.hypot(exit.x - last.x, exit.y - last.y) < 1)) return { context, changed: false };
    }
    if ((working.exits?.length ?? 0) <= context.exits.length) return { context, changed: false };
    const added = working.exits!.at(-1)!;
    const exit: ExitPoint = placeExit(added.x, added.y, doc.W, doc.D, nextExitId(context.exits), added.width);
    return { context: { ...context, exits: [...context.exits, exit] }, changed: true };
  }
  const focused = { ...report, results: report.results };
  return { context, changed: addAssumed(doc, focused, limits) };
}

function addAssumed(doc: LayoutDoc, report: ComplianceReport, limits: LayoutLimits) {
  const travel = report.results.find((result) => (result.topic === "egress.travel.distance" || result.topic === "space.cabin.exit" || result.topic === "egress.deadend.length") && (result.status === "fail" || result.status === "warning") && result.geometry.some((mark) => mark.kind === "path"));
  const route = travel?.geometry.find((mark) => mark.kind === "path");
  if (!route || route.kind !== "path" || !doc.exits?.length || doc.exits.length >= 12) return false;
  const [fx, fy] = route.points[0];
  const rooms = enclosed(doc).map(rect);
  const half = Math.max(limits.corridor, limits.exitWidth) / 2;
  let best: { x: number; y: number } | null = null;
  let score = Infinity;
  const consider = (x: number, y: number) => {
    const approach = exitApproach({ x, y, width: limits.exitWidth }, doc.W, doc.D, limits.corridor);
    if (rooms.some((box) => hit(box, approach, 0.02)) || limits.core.some((box) => hit(box, approach, 0.02))) return;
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
  doc.exits = [...doc.exits, { x: round2(x), y: round2(y), width: limits.exitWidth }];
  return true;
}

function overlap(a0: number, a1: number, b0: number, b1: number) {
  return Math.min(a1, b1) - Math.max(a0, b0);
}

function shrinkBand(doc: LayoutDoc, required: number, core: Rect[]) {
  const rooms = enclosed(doc);
  let changed = false;
  const shrink = (room: Entity, axis: "w" | "d", amount: number, keepLow: boolean) => {
    if (!isRoom(room) || amount <= 0) return;
    const size = axis === "w" ? room.w : room.d;
    const next = Math.max(1.2, size - amount);
    if (next >= size) return;
    const box = axis === "w"
      ? { x: keepLow ? room.x - size / 2 : room.x + size / 2 - next, y: room.y - room.d / 2, w: next, d: room.d }
      : { x: room.x - room.w / 2, y: keepLow ? room.y - size / 2 : room.y + size / 2 - next, w: room.w, d: next };
    if (blocked(doc, box, room.id, core)) return;
    if (axis === "w") {
      room.w = round2(next);
      room.x = round2(box.x + next / 2);
    } else {
      room.d = round2(next);
      room.y = round2(box.y + next / 2);
    }
    changed = true;
  };
  for (const room of rooms) {
    const box = rect(room);
    const left = box.x;
    const right = doc.W - box.x - box.w;
    const top = box.y;
    const bottom = doc.D - box.y - box.d;
    if (left > 0.2 && left < required) shrink(room, "w", required - left, false);
    if (right > 0.2 && right < required) shrink(room, "w", required - right, true);
    if (top > 0.2 && top < required) shrink(room, "d", required - top, false);
    if (bottom > 0.2 && bottom < required) shrink(room, "d", required - bottom, true);
  }
  for (let i = 0; i < rooms.length; i += 1) {
    for (let j = i + 1; j < rooms.length; j += 1) {
      const a = rect(rooms[i]);
      const b = rect(rooms[j]);
      if (overlap(a.x, a.x + a.w, b.x, b.x + b.w) > 0.4) {
        const gap = a.y < b.y ? b.y - (a.y + a.d) : a.y - (b.y + b.d);
        if (gap > 0.05 && gap < required) {
          const extra = (required - gap) / 2;
          shrink(rooms[i], "d", extra + 0.02, a.y < b.y);
          shrink(rooms[j], "d", extra + 0.02, a.y > b.y);
        }
      }
      if (overlap(a.y, a.y + a.d, b.y, b.y + b.d) > 0.4) {
        const gap = a.x < b.x ? b.x - (a.x + a.w) : a.x - (b.x + b.w);
        if (gap > 0.05 && gap < required) {
          const extra = (required - gap) / 2;
          shrink(rooms[i], "w", extra + 0.02, a.x < b.x);
          shrink(rooms[j], "w", extra + 0.02, a.x > b.x);
        }
      }
    }
  }
  return changed;
}

function focusedReport(report: ComplianceReport, topic: string): ComplianceReport {
  return {
    ...report,
    results: report.results.map((result) => (result.topic === topic || result.status !== "fail" ? result : { ...result, status: "pass" })),
  };
}

function resultOf(report: ComplianceReport, topic: string) {
  return report.results.find((result) => result.topic === topic);
}

/** Applies one building guideline to the current layout. */
export function applyGuideline(source: LayoutDoc, context: BuildingContext, topic: string): ApplyResult {
  const doc = clone(source);
  let next = clone(context);
  const changes: string[] = [];
  const report = evaluateCompliance(doc, next);
  const result = resultOf(report, topic);
  if (!result || !canApply(result)) return { doc: source, context, changes };
  const limits = constraintsFor(doc.W, doc.D, seatCount(doc), next);
  const rooms = () => doc.ents.filter(isRoom);

  if (topic === "access.door.width") {
    let count = 0;
    for (const room of rooms()) {
      if ((room.dw ?? 0.9) < limits.door) {
        room.dw = limits.door;
        count += 1;
      }
    }
    if (count) changes.push(`Widened ${count} room ${count === 1 ? "door" : "doors"} to ${limits.door.toFixed(2)} m.`);
  }

  if (topic === "access.door.swing") {
    let count = 0;
    for (const room of rooms()) {
      if (isAccessibleToilet(room) || room.ds !== "out") continue;
      room.ds = "in";
      count += 1;
    }
    if (count) changes.push(`Turned ${count} room ${count === 1 ? "door" : "doors"} to swing into the room.`);
  }

  if (topic === "egress.exit.width" || topic === "egress.exit.capacity") {
    const need = topic === "egress.exit.capacity" ? Math.max(limits.exitWidth, (result.required ?? limits.exitWidth) / Math.max(1, limits.exitCount)) : limits.exitWidth;
    const widened = widenExits(doc, next, need);
    next = widened.context;
    if (widened.changed) changes.push(`Widened the exits to ${need.toFixed(2)} m.`);
  }

  if (topic === "egress.exit.swing") {
    const swung = swingExits(next);
    next = swung.context;
    if (swung.changed) changes.push("Set the exit doors to swing outward.");
    else if (!next.exits.length) changes.push("Assumed exits already swing outward.");
  }

  if (topic === "egress.exit.count" || topic === "egress.travel.distance" || topic === "space.cabin.exit" || topic === "egress.deadend.length") {
    if (topic === "egress.exit.count") {
      seedExits(doc, next, limits);
      const have = next.exits.length || doc.exits?.length || 0;
      const need = Math.max(limits.exitCount, result.required ?? 2);
      while ((next.exits.length || doc.exits?.length || 0) < need) {
        const added = addExit(doc, next, evaluateCompliance(doc, next), limits);
        if (!added.changed) break;
        next = added.context;
      }
      const now = next.exits.length || doc.exits?.length || 0;
      if (now > have) changes.push(`Added ${now - have} ${now - have === 1 ? "exit" : "exits"} so the floor has ${now}.`);
    } else {
      const added = addExit(doc, next, report, limits);
      next = added.context;
      if (added.changed) changes.push("Added an exit closer to the remote part of the floor.");
    }
  }

  if (topic === "space.cabin.area" || topic === "space.cabin.width") {
    let count = 0;
    for (const id of result.entityIds) {
      const room = doc.ents.find((entity) => entity.id === id);
      if (!room || !isRoom(room)) continue;
      const area = limits.roomArea;
      const side = limits.roomMin;
      const minW = topic === "space.cabin.width" ? Math.max(room.w, side) : Math.max(room.w, Math.sqrt(area + 0.05), side);
      const minD = topic === "space.cabin.width" ? Math.max(room.d, side) : Math.max(room.d, (area + 0.05) / minW, side);
      if (growRoom(doc, room, minW, minD, limits.core)) count += 1;
    }
    if (count) changes.push(`Enlarged ${count} ${count === 1 ? "cabin" : "cabins"} to the minimum size.`);
  }

  if (topic === "space.toilet.area" || topic === "sanitation.wc.count") {
    const toilets = rooms().filter((room) => room.k === "wc" && !isAccessibleToilet(room));
    const need = topic === "sanitation.wc.count" ? Math.max(limits.toiletArea, 1.1) : 1.1;
    let count = 0;
    if (!toilets.length && addRoom(doc, "wc", "Washroom", Math.max(2.4, Math.sqrt(need)), Math.max(2.2, need / 2.4), "s", "in", limits)) count += 1;
    for (const room of toilets) {
      const depth = room.d;
      const width = Math.max(room.w, need / Math.max(depth, 0.1));
      if (growRoom(doc, room, width, Math.max(depth, need / Math.max(width, 0.1)), limits.core)) count += 1;
    }
    if (count) changes.push("Enlarged the washroom for the required sanitary fixtures.");
  }

  if (topic === "access.toilet.size") {
    const size = limits.accessibleToilet ?? { w: 2.2, d: 2.3 };
    const named = rooms().find((room) => isAccessibleToilet(room));
    if (named) {
      if (growRoom(doc, named, Math.min(size.w, size.d), Math.max(size.w, size.d), limits.core) || growRoom(doc, named, Math.max(size.w, size.d), Math.min(size.w, size.d), limits.core)) {
        named.ds = "out";
        changes.push(`Enlarged the accessible toilet to ${size.w.toFixed(2)} × ${size.d.toFixed(2)} m.`);
      }
    } else if (addRoom(doc, "wc", "Accessible WC", size.w + 0.05, size.d + 0.05, "s", "out", limits)) {
      changes.push(`Added an accessible toilet of ${size.w.toFixed(2)} × ${size.d.toFixed(2)} m.`);
    }
  }

  if (topic === "space.pantry.area") {
    const pantries = rooms().filter((room) => room.k === "pantry");
    const width = 1.8;
    const area = result.required ?? 5;
    let count = 0;
    if (!pantries.length && addRoom(doc, "pantry", "Pantry", Math.max(width, Math.sqrt(area)), Math.max(width, area / Math.max(width, 1)), "s", "in", limits)) count += 1;
    for (const room of pantries) {
      const minW = Math.max(room.w, width, area / Math.max(room.d, width));
      const minD = Math.max(room.d, width, area / Math.max(minW, width));
      if (growRoom(doc, room, minW, minD, limits.core)) count += 1;
    }
    if (count) changes.push("Enlarged the pantry.");
  }

  if (topic === "egress.corridor.width" || topic === "access.route.width") {
    if (shrinkBand(doc, result.required ?? limits.corridor, limits.core)) changes.push("Opened the escape corridor to the required width.");
  }

  if (topic === "access.facade.clearance") {
    const need = Math.max(0.7, result.required ?? 0.65);
    let moved = 0;
    const enclosed = rooms().filter((room) => room.wall !== "open").map(rect);
    for (const entity of doc.ents) {
      if (isRoom(entity) || enclosed.some((room) => inside(solidBox(entity), room, 0.05))) continue;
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
      entity.x = round2(entity.x + dx);
      entity.y = round2(entity.y + dy);
      moved += 1;
    }
    if (moved) changes.push(`Moved ${moved} ${moved === 1 ? "item" : "items"} in from the facade.`);
  }

  const routes = new Set(["egress.corridor.width", "egress.reachability", "access.route.width", "access.turning.space", "access.aisle.width"]);
  if (routes.has(topic)) {
    const repaired = repairLayout(doc, focusedReport(evaluateCompliance(doc, next), topic), next, limits);
    if (repaired.changes.length) {
      doc.ents = repaired.doc.ents;
      if (repaired.doc.exits) doc.exits = repaired.doc.exits;
      changes.push(...repaired.changes);
    }
    for (const room of rooms()) {
      if (result.entityIds.includes(room.id)) {
        const before = doc.ents.length;
        const zone = doorLane(room, limits.corridor + 0.1);
        doc.ents = doc.ents.filter((entity) => isRoom(entity) || !hit(rect(entity), zone, 0.02) || rooms().some((other) => other.id !== room.id && other.wall !== "open" && inside(rect(entity), rect(other), 0.05)));
        if (doc.ents.length < before) changes.push("Cleared furniture from the door approach.");
      }
    }
  }

  if (!changes.length) return { doc: source, context, changes };
  const notes = [...doc.notes.filter((note) => !note.startsWith("Applied ")), `Applied ${result.title}. ${changes[0]}`];
  return { doc: { ...doc, notes }, context: next, changes };
}
