import { defaultContext } from "@/compliance/context";
import { fixtureRates } from "@/compliance/constraints";
import { genderSplit, urinalsFor, waterClosets } from "@/compliance/measures/interior";
import { occupantLoad } from "@/compliance/facts";
import type { BuildingContext } from "@/compliance/types";
import { facilityOn } from "@/knowledge/rules";
import { furnitureSpec, isRoom, onFloor, ROOMS } from "./catalog";
import { hit, inside, rect } from "./geometry";
import { nextEntityId } from "./ids";
import { isWashroomKind, type DoorSide, type Entity, type LayoutDoc, type LayoutLimits, type Rect, type RoomKind } from "./types";

const round2 = (value: number) => Math.round(value * 100) / 100;
const SERVICE: RoomKind[] = ["menwc", "womenwc", "accessible", "lobby", "staircase", "fireexit", "sitout", "housekeep", "electrical", "wellness"];
const KEEP: RoomKind[] = ["menwc", "womenwc", "accessible", "staircase", "lobby", "fireexit", "housekeep", "electrical", "sitout", "wellness"];

type Spec = { k: RoomKind; name: string; w: number; d: number; wall: Entity["wall"]; door: DoorSide; ds?: Entity["ds"]; dw?: number };
type Bay = { side: DoorSide; rooms: Rect; walk: Rect; specs: Spec[]; rows: Spec[][] };

function roomOf(spec: Spec, x: number, y: number): Entity {
  return { id: nextEntityId(), k: spec.k, x: round2(x), y: round2(y), r: 0, w: spec.w, d: spec.d, wall: spec.wall, door: spec.door, name: spec.name, dw: spec.dw ?? 0.9, ds: spec.ds ?? (spec.k === "accessible" || spec.k === "fireexit" ? "out" : "in") };
}

function item(k: Entity["k"], x: number, y: number, r = 0): Entity {
  return { id: nextEntityId(), k, x: round2(x), y: round2(y), r };
}

function overlaps(box: Rect, doc: LayoutDoc, ignore: Set<string>) {
  return doc.ents.some((entity) => {
    if (ignore.has(entity.id)) return false;
    if (isRoom(entity)) return hit(box, rect(entity), 0.02);
    return onFloor(entity) && !furnitureSpec(entity)?.part && hit(box, rect(entity), 0.04);
  });
}

function clear(doc: LayoutDoc, box: Rect) {
  const gone = new Set<string>();
  for (const entity of doc.ents) {
    if (isRoom(entity) || !onFloor(entity) || furnitureSpec(entity)?.part) continue;
    if (hit(box, rect(entity), -0.05)) gone.add(entity.id);
  }
  const hosts = new Set(gone);
  doc.ents = doc.ents.filter((entity) => !gone.has(entity.id) && !(entity.on && hosts.has(entity.on)));
}

function sanitary(W: number, D: number, context: BuildingContext, seats: number) {
  const rates = fixtureRates(W, D, Math.max(seats, context.headcount ?? 0), context);
  const people = occupantLoad(W * D, Math.max(seats, context.headcount ?? 0));
  const { men, women } = genderSplit(people, context.femaleShare ?? 50);
  return {
    people,
    rates,
    menClosets: Math.max(1, Math.ceil(men / rates.perMale)),
    womenClosets: Math.max(1, Math.ceil(women / rates.perFemale)),
    menBasins: Math.max(1, Math.ceil(men / rates.perBasin)),
    womenBasins: Math.max(1, Math.ceil(women / rates.perBasin)),
    urinals: urinalsFor(men),
    closets: waterClosets(people, rates.perMale, rates.perFemale, context.femaleShare ?? 50),
  };
}

function washroomWidth(closets: number, basins: number, urinals: number, depth: number, areaPerCloset: number) {
  const fixtures = 1.1 + closets * 1.05 + urinals * 0.7;
  const basinRun = 0.5 + basins * 0.7;
  const area = (Math.max(1, closets) * areaPerCloset) / Math.max(depth, 0.1);
  return round2(Math.max(2.8, fixtures, basinRun, area));
}

/** Service rooms a commercial floor should hold when toilets are not in the building core. */
export function plannedServiceRooms(W: number, D: number, context: BuildingContext, seats: number, converted = false): Spec[] {
  const area = W * D;
  const rooms: Spec[] = [];
  if (!converted && facilityOn("staircase") && area >= 140 && Math.min(W, D) >= 12) {
    const people = occupantLoad(area, Math.max(seats, context.headcount ?? 0));
    const stairs = Math.max(1, Math.ceil(people / 150));
    for (let i = 0; i < stairs; i += 1) {
      rooms.push({ k: "staircase", name: stairs > 1 ? `Stairwell ${i + 1}` : "Stairwell", w: Math.min(3, Math.max(2.4, W * 0.18)), d: Math.min(4.6, Math.max(3.6, D * 0.28)), wall: "solid", door: "s" });
    }
  }
  if (!converted && facilityOn("fireexit") && area >= 180) {
    rooms.push({ k: "fireexit", name: "Emergency exit", w: 2.4, d: Math.min(3, Math.max(2.4, D * 0.18)), wall: "solid", door: "s", ds: "out", dw: 1.2 });
  }
  if (!converted && facilityOn("lobby") && area >= 120) {
    rooms.push({ k: "lobby", name: "Lift lobby", w: Math.min(4.2, Math.max(3.2, W * 0.16)), d: Math.min(3.2, Math.max(2.8, D * 0.2)), wall: "open", door: "s" });
  }
  if (!context.sharedToilets && area >= 100) {
    const plan = sanitary(W, D, context, seats);
    const depth = Math.min(3.6, Math.max(2.8, D * 0.28, plan.rates.accessible?.d ?? 0));
    const menW = washroomWidth(plan.menClosets, plan.menBasins, plan.urinals, depth, plan.rates.areaPerCloset);
    const womenW = washroomWidth(plan.womenClosets, plan.womenBasins, 0, depth, plan.rates.areaPerCloset);
    rooms.push({ k: "menwc", name: `${plan.menClosets} WC${plan.urinals ? `, ${plan.urinals} UR` : ""}, ${plan.menBasins} WB`, w: menW, d: depth, wall: "solid", door: "s" });
    rooms.push({ k: "womenwc", name: `${plan.womenClosets} WC, ${plan.womenBasins} WB`, w: womenW, d: depth, wall: "solid", door: "s" });
    if (plan.rates.accessible) {
      rooms.push({ k: "accessible", name: "Accessible WC", w: plan.rates.accessible.w, d: plan.rates.accessible.d, wall: "solid", door: "s", ds: "out", dw: 0.9 });
    }
  }
  if (!converted && facilityOn("housekeep") && area >= 160) rooms.push({ k: "housekeep", name: "Housekeeping", w: 2, d: 2, wall: "solid", door: "s" });
  if (!converted && facilityOn("electrical") && area >= 160) rooms.push({ k: "electrical", name: "Electrical room", w: 2.4, d: 2.4, wall: "solid", door: "s" });
  if (!converted && facilityOn("sitout") && area >= 180) rooms.push({ k: "sitout", name: "Sit-out", w: Math.min(4.6, Math.max(3.2, W * 0.16)), d: Math.min(3, Math.max(2.4, D * 0.16)), wall: "open", door: "s" });
  if (!converted && facilityOn("wellness") && area >= 280) rooms.push({ k: "wellness", name: "Wellness room", w: 3.4, d: 3.4, wall: "solid", door: "s" });
  return rooms;
}

function runLength(specs: Spec[]) {
  return specs.reduce((sum, spec) => sum + spec.w, 0) + Math.max(0, specs.length - 1) * 0.12 + 0.3;
}

function minDepth(spec: Spec) {
  if (spec.k === "accessible") return Math.min(spec.w, spec.d);
  if (spec.k === "housekeep") return 2;
  if (spec.k === "electrical") return 2.2;
  if (spec.k === "staircase") return 2.4;
  if (spec.k === "lobby") return 2.8;
  if (spec.k === "fireexit") return 2.4;
  return 2.8;
}

/** Keep the long side along the wall so a core stays shallow enough for a door walk. */
function compactSpec(spec: Spec): Spec {
  if (spec.d > spec.w + 0.05 && spec.w + 1e-6 >= minDepth(spec)) return { ...spec, w: spec.d, d: spec.w };
  return spec;
}

function bayDepth(specs: Spec[]) {
  const accessible = specs.find((spec) => spec.k === "accessible");
  return Math.max(...specs.map((spec) => spec.d), accessible ? Math.min(accessible.w, accessible.d) : 2.3);
}

function clusterSpan(W: number, D: number, side: DoorSide) {
  const alongX = side === "n" || side === "s";
  const wall = (alongX ? W : D) - 3.2;
  // Compact plates use the wall for washrooms; larger floors keep a workplace stretch.
  if (Math.min(W, D) < 12 || W * D < 160) return wall;
  const workplace = Math.min(10, Math.max(7.2, wall * 0.34));
  return Math.max(8.4, wall - workplace);
}

function packRows(specs: Spec[], span: number) {
  const rows: Spec[][] = [];
  let row: Spec[] = [];
  for (const spec of specs) {
    const next = spec.w > span - 0.3 ? { ...spec, w: round2(Math.max(2.1, span - 0.3)) } : spec;
    if (row.length && runLength([...row, next]) > span + 0.01) {
      rows.push(row);
      row = [next];
    } else row.push(next);
  }
  if (row.length) rows.push(row);
  return rows;
}

function stackedDepth(rows: Spec[][], walk = 0.12) {
  const gap = rows.length > 1 ? Math.max(1.5, walk) : 0.12;
  return rows.reduce((sum, row) => sum + bayDepth(row), 0) + Math.max(0, rows.length - 1) * gap;
}

function packBay(specs: Spec[], span: number): Spec[][] {
  const single = packRows(specs, span);
  if (single.length <= 1) return single;
  const groups: RoomKind[][] = [
    ["staircase", "fireexit", "lobby"],
    ["menwc", "womenwc", "accessible"],
    ["housekeep", "electrical", "sitout", "wellness"],
  ];
  const rows: Spec[][] = [];
  const seen = new Set<RoomKind>();
  for (const group of groups) {
    let items = specs.filter((spec) => group.includes(spec.k));
    if (!items.length) continue;
    items.forEach((spec) => seen.add(spec.k));
    if (runLength(items) > span + 0.01) items = fitSpecs(items, span);
    rows.push(...packRows(items, span));
  }
  const rest = specs.filter((spec) => !seen.has(spec.k));
  if (rest.length) rows.push(...packRows(rest, span));
  return rows.length ? rows : single;
}

function sideOrder(W: number, D: number): DoorSide[] {
  return W >= D ? ["n", "e", "w", "s"] : ["e", "w", "n", "s"];
}

function sameRect(a: Rect, b: Rect) {
  return Math.abs(a.x - b.x) < 0.03 && Math.abs(a.y - b.y) < 0.03 && Math.abs(a.w - b.w) < 0.03 && Math.abs(a.d - b.d) < 0.03;
}

function blocked(box: Rect, cores: Rect[]) {
  return cores.some((core) => hit(box, core, 0.05));
}

function keepOuts(W: number, D: number, cores: Rect[], exits: Array<{ x: number; y: number; width: number }>) {
  const inset = 1.6;
  const corners = [
    { x: 0, y: 0, w: inset, d: inset },
    { x: W - inset, y: 0, w: inset, d: inset },
    { x: 0, y: D - inset, w: inset, d: inset },
    { x: W - inset, y: D - inset, w: inset, d: inset },
  ];
  const lanes = exits.map((exit) => {
    const half = Math.max(exit.width, 1.2) / 2 + 0.3;
    if (exit.y <= 0.6) return { x: exit.x - half, y: 0, w: half * 2, d: Math.min(D, 2.4) };
    if (exit.y >= D - 0.6) return { x: exit.x - half, y: D - Math.min(D, 2.4), w: half * 2, d: Math.min(D, 2.4) };
    if (exit.x <= 0.6) return { x: 0, y: exit.y - half, w: Math.min(W, 2.4), d: half * 2 };
    if (exit.x >= W - 0.6) return { x: W - Math.min(W, 2.4), y: exit.y - half, w: Math.min(W, 2.4), d: half * 2 };
    return { x: exit.x - half, y: exit.y - half, w: half * 2, d: half * 2 };
  });
  return [...cores, ...corners, ...lanes];
}

function fitSpecs(specs: Spec[], span: number): Spec[] {
  const next = specs.map((spec) => ({ ...spec }));
  const drop = [...KEEP].reverse();
  while (next.length && runLength(next) > span + 0.01) {
    const kind = drop.find((item) => next.some((spec) => spec.k === item) && !["menwc", "womenwc", "accessible", "staircase", "lobby"].includes(item));
    if (kind) {
      next.splice(next.findIndex((spec) => spec.k === kind), 1);
      continue;
    }
    const floor = (kind: RoomKind) => (kind === "lobby" ? 3.2 : kind === "staircase" ? 2.4 : kind === "accessible" ? Math.min(...next.filter((spec) => spec.k === "accessible").map((spec) => Math.max(spec.w, spec.d)), 2.2) : 2.6);
    const shrink = next.find((spec) => spec.w > floor(spec.k) && spec.k !== "accessible");
    if (!shrink) break;
    shrink.w = round2(Math.max(floor(shrink.k), shrink.w - 0.2));
  }
  return next.filter((spec) => spec.w >= 2.1 || spec.k === "accessible" || spec.k === "housekeep" || spec.k === "electrical");
}

function sideBay(W: number, D: number, side: DoorSide, specs: Spec[], walk: number, cores: Rect[], strict = true): Bay | null {
  const alongX = side === "n" || side === "s";
  const inset = 1.6;
  const wall = (alongX ? W : D) - inset * 2;
  const across = alongX ? D : W;
  const span = Math.min(wall, clusterSpan(W, D, side));
  let fitted = specs.filter((spec) => spec.k !== "sitout" && spec.k !== "wellness").map((spec) => compactSpec({ ...spec }));
  if (runLength(fitted) > span + 0.01) fitted = fitSpecs(fitted, span);
  const shortWall = W >= D ? side === "e" || side === "w" : side === "n" || side === "s";
  const packSpan = shortWall ? Math.max(8.4, Math.min(span, wall * 0.48)) : span;
  let rows = packBay(fitted, packSpan);
  const tooDeep = () => rows.length > 1 && across - (stackedDepth(rows, walk) + walk) < Math.max(7.2, across * 0.42);
  // Compact plates keep a single service row so washrooms still fit beside the work floor.
  while (fitted.length && (tooDeep() || stackedDepth(rows, walk) + walk > across * 0.52 || rows.some((row) => runLength(row) > wall + 0.01))) {
    const before = fitted.length;
    fitted = fitSpecs(fitted, Math.max(span, wall * 0.7));
    if (fitted.length === before) {
      const drop = fitted.findIndex((spec) => !["menwc", "womenwc", "accessible"].includes(spec.k));
      fitted = drop >= 0 ? fitted.filter((_, index) => index !== drop) : fitted.slice(0, -1);
    }
    rows = tooDeep() ? packRows(fitted, wall) : packBay(fitted, packSpan);
  }
  if (!fitted.length) return null;
  if (strict && specs.some((spec) => spec.k === "staircase") && !fitted.some((spec) => spec.k === "staircase")) return null;
  if (strict && specs.some((spec) => spec.k === "lobby") && !fitted.some((spec) => spec.k === "lobby")) return null;
  const door = side === "n" ? "s" : side === "s" ? "n" : side === "w" ? "e" : "w";
  const length = Math.min(wall, Math.max(...rows.map((row) => runLength(row))));
  const depth = Math.min(stackedDepth(rows, walk), across * 0.52);
  const tries = alongX
    ? [inset, Math.max(inset, W - length - inset)]
    : [inset, Math.max(inset, D - length - inset)];
  for (const origin of tries) {
    const rooms = alongX
      ? { x: origin, y: side === "n" ? 0.08 : D - depth - 0.08, w: length, d: depth }
      : { x: side === "w" ? 0.08 : W - depth - 0.08, y: origin, w: depth, d: length };
    const corridor = side === "n"
      ? { x: rooms.x, y: rooms.y + rooms.d, w: rooms.w, d: walk }
      : side === "s"
        ? { x: rooms.x, y: rooms.y - walk, w: rooms.w, d: walk }
        : side === "w"
          ? { x: rooms.x + rooms.w, y: rooms.y, w: walk, d: rooms.d }
          : { x: rooms.x - walk, y: rooms.y, w: walk, d: rooms.d };
    if (!inside(rooms, { x: 0, y: 0, w: W, d: D }, 0) || !inside(corridor, { x: 0, y: 0, w: W, d: D }, 0.05)) continue;
    if (blocked(rooms, cores) || blocked(corridor, cores)) continue;
    return { side, rooms, walk: corridor, specs: fitted.map((spec) => ({ ...spec, door })), rows: rows.map((row) => row.map((spec) => ({ ...spec, door }))) };
  }
  return null;
}

function clipRect(box: Rect, W: number, D: number): Rect | null {
  const x = Math.max(0, box.x);
  const y = Math.max(0, box.y);
  const right = Math.min(W, box.x + box.w);
  const top = Math.min(D, box.y + box.d);
  if (right - x < 0.2 || top - y < 0.2) return null;
  return { x, y, w: right - x, d: top - y };
}

/** Keep a walking strip at both open ends of the service core. */
function bayZones(bay: Bay, W: number, D: number, walk: number): Rect[] {
  const pad = Math.max(1.5, walk);
  const alongX = bay.side === "n" || bay.side === "s";
  const zones: Rect[] = [bay.rooms, bay.walk];
  if (alongX) {
    const y = Math.min(bay.rooms.y, bay.walk.y);
    const d = Math.max(bay.rooms.y + bay.rooms.d, bay.walk.y + bay.walk.d) - y;
    const left = clipRect({ x: bay.rooms.x - pad, y, w: pad, d }, W, D);
    const right = clipRect({ x: bay.rooms.x + bay.rooms.w, y, w: pad, d }, W, D);
    if (left) zones.push(left);
    if (right) zones.push(right);
  } else {
    const x = Math.min(bay.rooms.x, bay.walk.x);
    const w = Math.max(bay.rooms.x + bay.rooms.w, bay.walk.x + bay.walk.w) - x;
    const near = clipRect({ x, y: bay.rooms.y - pad, w, d: pad }, W, D);
    const far = clipRect({ x, y: bay.rooms.y + bay.rooms.d, w, d: pad }, W, D);
    if (near) zones.push(near);
    if (far) zones.push(far);
  }
  return zones;
}

/** Reserved strip used while a generated floor is drawn. */
export function serviceReserve(W: number, D: number, context: BuildingContext, seats: number, corridor: number, cores: Rect[] = [], exits: Array<{ x: number; y: number; width: number }> = []): Rect[] {
  const specs = plannedServiceRooms(W, D, context, seats);
  if (!specs.length) return [];
  const walk = Math.max(1.2, corridor);
  const blockedZones = exits.length ? keepOuts(W, D, cores, exits) : cores;
  const order = sideOrder(W, D);
  for (const strict of [true, false]) {
    for (const side of order) {
      const bay = sideBay(W, D, side, specs, walk, blockedZones, strict);
      if (bay) return bayZones(bay, W, D, walk);
    }
  }
  return [];
}

export function withServiceReserve(limits: LayoutLimits, W: number, D: number, context: BuildingContext, seats: number): LayoutLimits {
  const extra = serviceReserve(W, D, context, seats, limits.corridor, limits.core, limits.exits);
  if (!extra.length) return limits;
  if (extra.every((zone) => limits.core.some((core) => sameRect(core, zone)))) return limits;
  return { ...limits, core: [...limits.core, ...extra] };
}

function locateBay(doc: LayoutDoc, context: BuildingContext, seats: number, corridor: number, cores: Rect[], exits: Array<{ x: number; y: number; width: number }>): Bay | null {
  const specs = plannedServiceRooms(doc.W, doc.D, context, seats, doc.notes.some((note) => note.startsWith("Converted from")));
  if (!specs.length) return null;
  const walk = Math.max(1.2, corridor);
  const blockedZones = exits.length ? keepOuts(doc.W, doc.D, cores, exits) : cores;
  const order = sideOrder(doc.W, doc.D);
  for (const strict of [true, false]) {
    for (const side of order) {
      const bay = sideBay(doc.W, doc.D, side, specs, walk, blockedZones, strict);
      if (bay) return bay;
    }
  }
  return null;
}

function placeInBay(doc: LayoutDoc, bay: Bay) {
  const alongX = bay.side === "n" || bay.side === "s";
  const placed: Entity[] = [];
  const gap = bay.rows.length > 1 ? Math.max(1.5, alongX ? bay.walk.d : bay.walk.w) : 0.12;
  let stacked = 0;
  for (const [index, row] of bay.rows.entries()) {
    if (index) {
      const strip = alongX
        ? bay.side === "n"
          ? { x: bay.rooms.x, y: bay.rooms.y + stacked, w: bay.rooms.w, d: gap }
          : { x: bay.rooms.x, y: bay.rooms.y + bay.rooms.d - stacked - gap, w: bay.rooms.w, d: gap }
        : bay.side === "w"
          ? { x: bay.rooms.x + stacked, y: bay.rooms.y, w: gap, d: bay.rooms.d }
          : { x: bay.rooms.x + bay.rooms.w - stacked - gap, y: bay.rooms.y, w: gap, d: bay.rooms.d };
      clear(doc, strip);
      stacked += gap;
    }
    let cursor = alongX ? bay.rooms.x + 0.12 : bay.rooms.y + 0.12;
    const rowDepth = bayDepth(row);
    for (const spec of row) {
      if (spec.k !== "staircase" && doc.ents.some((entity) => entity.k === spec.k)) continue;
      if (spec.k === "staircase" && doc.ents.filter((entity) => entity.k === "staircase").length >= bay.specs.filter((item) => item.k === "staircase").length) continue;
      const along = spec.w;
      const across = Math.min(spec.d, rowDepth);
      const inward = stacked + across / 2;
      const door: DoorSide = bay.side === "n" ? "s" : bay.side === "s" ? "n" : bay.side === "w" ? "e" : "w";
      const x = alongX ? cursor + along / 2 : bay.side === "w" ? bay.rooms.x + inward : bay.rooms.x + bay.rooms.w - inward;
      const y = alongX ? (bay.side === "n" ? bay.rooms.y + inward : bay.rooms.y + bay.rooms.d - inward) : cursor + along / 2;
      const room = roomOf({ ...spec, door, w: alongX ? along : across, d: alongX ? across : along }, x, y);
      const box = rect(room);
      if (!inside(box, { x: 0, y: 0, w: doc.W, d: doc.D }, 0.02)) {
        cursor += along + 0.12;
        continue;
      }
      clear(doc, box);
      doc.ents.push(room);
      placed.push(room);
      cursor += along + 0.12;
    }
    stacked += rowDepth;
  }
  clear(doc, bay.walk);
  return placed;
}

function keptClear(box: Rect, doc: LayoutDoc, corridor: number) {
  const keep = Math.max(1.5, corridor);
  const padded = {
    x: box.x <= 0.2 ? box.x : box.x - keep,
    y: box.y <= 0.2 ? box.y : box.y - keep,
    w: (box.x <= 0.2 ? 0 : keep) + box.w + (box.x + box.w >= doc.W - 0.2 ? 0 : keep),
    d: (box.y <= 0.2 ? 0 : keep) + box.d + (box.y + box.d >= doc.D - 0.2 ? 0 : keep),
  };
  return !doc.ents.some((entity) => isRoom(entity) && hit(padded, rect(entity), 0.02));
}

function tryPlace(doc: LayoutDoc, spec: Spec, x: number, y: number, door: DoorSide, context: BuildingContext, corridor: number): Entity | null {
  const room = roomOf({ ...spec, door }, x, y);
  const box = rect(room);
  const gap = Math.max(1.5, corridor);
  const approach = door === "s" ? { x: box.x, y: box.y + box.d, w: box.w, d: gap } : door === "n" ? { x: box.x, y: box.y - gap, w: box.w, d: gap } : door === "e" ? { x: box.x + box.w, y: box.y, w: gap, d: box.d } : { x: box.x - gap, y: box.y, w: gap, d: box.d };
  const onEdge = box.x <= 0.2 || box.y <= 0.2 || box.x + box.w >= doc.W - 0.2 || box.y + box.d >= doc.D - 0.2;
  if (!onEdge || !inside(box, { x: 0, y: 0, w: doc.W, d: doc.D }, 0.02)) return null;
  if (context.core.some((core) => hit(box, core, 0.05))) return null;
  if (keepOuts(doc.W, doc.D, context.core, context.exits).some((zone) => hit(box, zone, 0.05) || hit(approach, zone, 0.02))) return null;
  if (overlaps(box, doc, new Set()) || overlaps(approach, doc, new Set()) || !keptClear(box, doc, corridor)) return null;
  clear(doc, box);
  doc.ents.push(room);
  return room;
}

function placeBesideBay(doc: LayoutDoc, spec: Spec, bay: Bay | null, context: BuildingContext, corridor: number): Entity | null {
  if (!bay) return null;
  const alongX = bay.side === "n" || bay.side === "s";
  const door: DoorSide = bay.side === "n" ? "s" : bay.side === "s" ? "n" : bay.side === "w" ? "e" : "w";
  const margin = 0.12;
  if (alongX) {
    const y = bay.side === "n" ? spec.d / 2 + margin : doc.D - spec.d / 2 - margin;
    for (let x = spec.w / 2 + margin; x <= doc.W - spec.w / 2 - margin; x += 0.4) {
      const placed = tryPlace(doc, spec, x, y, door, context, corridor);
      if (placed) return placed;
    }
  } else {
    const x = bay.side === "w" ? spec.d / 2 + margin : doc.W - spec.d / 2 - margin;
    for (let y = spec.w / 2 + margin; y <= doc.D - spec.w / 2 - margin; y += 0.4) {
      const placed = tryPlace(doc, { ...spec, w: spec.d, d: spec.w }, x, y, door, context, corridor);
      if (placed) return placed;
    }
  }
  return null;
}

function placeOn(doc: LayoutDoc, spec: Spec, context: BuildingContext, corridor: number, bay: Bay | null = null): Entity | null {
  const beside = placeBesideBay(doc, spec, bay, context, corridor);
  if (beside) return beside;
  const sides: Array<{ door: DoorSide; spots: Array<[number, number]> }> = [
    { door: "s", spots: [] },
    { door: "n", spots: [] },
    { door: "e", spots: [] },
    { door: "w", spots: [] },
  ];
  const margin = 0.12;
  for (let x = spec.w / 2 + margin; x <= doc.W - spec.w / 2 - margin; x += 0.4) {
    sides[0].spots.push([x, spec.d / 2 + margin]);
    sides[1].spots.push([x, doc.D - spec.d / 2 - margin]);
  }
  for (let y = spec.w / 2 + margin; y <= doc.D - spec.w / 2 - margin; y += 0.4) {
    sides[2].spots.push([spec.d / 2 + margin, y]);
    sides[3].spots.push([doc.W - spec.d / 2 - margin, y]);
  }
  const order = spec.k === "sitout" || spec.k === "lobby" ? [1, 2, 3, 0] : [0, 2, 3, 1];
  for (const index of order) {
    const side = sides[index];
    for (const [x, y] of side.spots) {
      const oriented = side.door === "e" || side.door === "w" ? { ...spec, w: spec.d, d: spec.w } : spec;
      const placed = tryPlace(doc, oriented, x, y, side.door, context, corridor);
      if (placed) return placed;
    }
  }
  return null;
}

function local(room: Entity, lx: number, ly: number, r = 0) {
  const q = room.door === "s" ? 0 : room.door === "n" ? 2 : room.door === "e" ? 1 : 3;
  const turn = (x: number, y: number): [number, number] => ([[x, y], [-y, x], [-x, -y], [y, -x]] as [number, number][])[q];
  const [x, y] = turn(lx, ly);
  return item("toilet", room.x + x, room.y + y, (r + q) & 3);
}

function put(doc: LayoutDoc, room: Entity, k: Entity["k"], lx: number, ly: number, r = 0) {
  const made = local(room, lx, ly, r);
  made.k = k;
  const box = rect(made);
  if (!inside(box, rect(room), 0.04)) return;
  if (doc.ents.some((entity) => onFloor(entity) && entity.id !== made.id && hit(box, rect(entity), 0.03))) return;
  doc.ents.push(made);
}

function furnishWashroom(doc: LayoutDoc, room: Entity, closets: number, basins: number, urinals: number) {
  const w = room.w ?? 3.6;
  const d = room.d ?? 3.6;
  const back = -d / 2 + 0.85;
  const n = Math.max(1, closets);
  const span = Math.min(w - 0.4, n * 1.05);
  for (let i = 0; i < n; i += 1) {
    const x = -span / 2 + (span * (i + 0.5)) / n;
    put(doc, room, "cubicle", x, back, 0);
    put(doc, room, "toilet", x, back - 0.25, 0);
  }
  for (let i = 0; i < urinals; i += 1) put(doc, room, "urinal", w / 2 - 0.28, -d / 2 + 1.3 + i * 0.7, 1);
  const count = Math.max(1, basins);
  for (let i = 0; i < count; i += 1) put(doc, room, "basin", -w / 2 + 0.45 + i * 0.7, d / 2 - 0.4, 2);
}

function furnishAccessible(doc: LayoutDoc, room: Entity) {
  put(doc, room, "toilet", -0.35, -0.45, 0);
  put(doc, room, "basin", 0.55, 0.35, 1);
}

function furnishRoom(doc: LayoutDoc, room: Entity) {
  const w = room.w ?? 3;
  const d = room.d ?? 3;
  if (room.k === "staircase") put(doc, room, "stair", 0, 0, room.door === "e" || room.door === "w" ? 1 : 0);
  if (room.k === "lobby") {
    put(doc, room, "sofa2", 0, -d / 2 + 0.7, 0);
    put(doc, room, "plant", w / 2 - 0.45, d / 2 - 0.45, 0);
  }
  if (room.k === "sitout") {
    put(doc, room, "cafe", -0.8, 0, 0);
    put(doc, room, "cafe", 0.8, 0, 0);
    put(doc, room, "benchseat", 0, d / 2 - 0.45, 2);
    put(doc, room, "plant", -w / 2 + 0.4, -d / 2 + 0.4, 0);
  }
  if (room.k === "housekeep") put(doc, room, "janitor", 0, 0, 0);
  if (room.k === "electrical") put(doc, room, "ltpanel", 0, -d / 2 + 0.45, 0);
  if (room.k === "wellness") {
    put(doc, room, "daybed", 0, -0.2, 0);
    put(doc, room, "arm", w / 2 - 0.6, d / 2 - 0.6, 2);
  }
}

function furnishExisting(next: LayoutDoc) {
  for (const room of next.ents.filter((entity) => isRoom(entity) && SERVICE.includes(entity.k as RoomKind))) {
    if (isWashroomKind(room.k) && room.k !== "accessible" && !next.ents.some((entity) => entity.k === "toilet" && inside(rect(entity), rect(room), 0.2))) {
      const label = room.name ?? "";
      const closets = Number(label.match(/(\d+)\s*WC/i)?.[1] ?? 1);
      const basins = Number(label.match(/(\d+)\s*WB/i)?.[1] ?? 1);
      const urinals = Number(label.match(/(\d+)\s*UR/i)?.[1] ?? 0);
      furnishWashroom(next, room, closets, basins, urinals);
    } else if (room.k === "accessible" && !next.ents.some((entity) => entity.k === "toilet" && inside(rect(entity), rect(room), 0.2))) {
      furnishAccessible(next, room);
    } else if (!isWashroomKind(room.k) && !next.ents.some((entity) => !isRoom(entity) && inside(rect(entity), rect(room), 0.15))) {
      furnishRoom(next, room);
    }
  }
}

/** Adds the service rooms a commercial floor needs and furnishes empty washrooms. */
export function fitServiceRooms(doc: LayoutDoc, context: BuildingContext = defaultContext(), seats = 0, corridor = 1.5): LayoutDoc {
  const next: LayoutDoc = { ...doc, ents: doc.ents.map((entity) => ({ ...entity })), notes: [...doc.notes] };
  const drawn = next.notes.some((note) => note.startsWith("Converted from"));
  const count = seats || next.ents.filter((entity) => entity.k === "desk" || entity.k === "bench").length;
  const added: string[] = [];
  const have = (kind: RoomKind) => next.ents.some((entity) => entity.k === kind);

  if (!drawn) {
    const bay = locateBay(next, context, count, corridor, context.core, context.exits);
    if (bay) {
      for (const room of placeInBay(next, bay)) added.push(room.name ?? ROOMS[room.k as RoomKind].n);
      for (const zone of bayZones(bay, next.W, next.D, corridor)) clear(next, zone);
    }
    for (const spec of plannedServiceRooms(next.W, next.D, context, count)) {
      if (spec.k !== "staircase" && have(spec.k)) continue;
      if (spec.k === "staircase" && next.ents.filter((entity) => entity.k === "staircase").length >= plannedServiceRooms(next.W, next.D, context, count).filter((item) => item.k === "staircase").length) continue;
      if (spec.k === "menwc" || spec.k === "womenwc") {
        if ([...next.ents].some((entity) => isWashroomKind(entity.k) && entity.k !== "wc" && entity.k !== "accessible")) continue;
      }
      const room = placeOn(next, spec, context, corridor, bay);
      if (room) added.push(room.name ?? ROOMS[spec.k].n);
    }
  } else if (!context.sharedToilets) {
    for (const room of next.ents.filter((entity) => isWashroomKind(entity.k))) {
      if (room.k === "accessible") furnishAccessible(next, room);
    }
  }

  if (!context.sharedToilets) {
    const plan = sanitary(next.W, next.D, context, count);
    const men = next.ents.find((entity) => entity.k === "menwc");
    const women = next.ents.find((entity) => entity.k === "womenwc");
    if (men && !next.ents.some((entity) => entity.k === "toilet" && inside(rect(entity), rect(men), 0.2))) furnishWashroom(next, men, plan.menClosets, plan.menBasins, plan.urinals);
    if (women && !next.ents.some((entity) => entity.k === "toilet" && inside(rect(entity), rect(women), 0.2))) furnishWashroom(next, women, plan.womenClosets, plan.womenBasins, 0);
    const access = next.ents.find((entity) => entity.k === "accessible");
    if (access && !next.ents.some((entity) => entity.k === "toilet" && inside(rect(entity), rect(access), 0.2))) furnishAccessible(next, access);
  }

  furnishExisting(next);

  if (added.length && !next.notes.some((note) => note.startsWith("Service rooms:"))) {
    next.notes.splice(Math.max(0, next.notes.length - 1), 0, `Service rooms: ${added.join(", ")}.`);
  }
  return next;
}
