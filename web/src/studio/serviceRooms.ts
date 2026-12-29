import { defaultContext } from "@/compliance/context";
import { genderSplit, urinalsFor, waterClosets } from "@/compliance/measures/interior";
import { occupantLoad } from "@/compliance/facts";
import type { BuildingContext } from "@/compliance/types";
import { furnitureSpec, isRoom, onFloor, ROOMS } from "./catalog";
import { hit, inside, rect } from "./geometry";
import { nextEntityId } from "./ids";
import { isWashroomKind, type DoorSide, type Entity, type LayoutDoc, type LayoutLimits, type Rect, type RoomKind } from "./types";

const round2 = (value: number) => Math.round(value * 100) / 100;
const SERVICE: RoomKind[] = ["menwc", "womenwc", "accessible", "lobby", "staircase", "fireexit", "sitout", "housekeep", "electrical", "wellness"];
const KEEP: RoomKind[] = ["menwc", "womenwc", "accessible", "staircase", "fireexit", "lobby", "housekeep", "electrical", "sitout", "wellness"];

type Spec = { k: RoomKind; name: string; w: number; d: number; wall: Entity["wall"]; door: DoorSide; ds?: Entity["ds"]; dw?: number };
type Bay = { side: DoorSide; rooms: Rect; walk: Rect; specs: Spec[] };

function roomOf(spec: Spec, x: number, y: number): Entity {
  return { id: nextEntityId(), k: spec.k, x: round2(x), y: round2(y), r: 0, w: spec.w, d: spec.d, wall: spec.wall, door: spec.door, name: spec.name, dw: spec.dw ?? 0.9, ds: spec.ds ?? (spec.k === "accessible" || spec.k === "fireexit" ? "out" : "in") };
}

function item(k: Entity["k"], x: number, y: number, r = 0): Entity {
  return { id: nextEntityId(), k, x: round2(x), y: round2(y), r };
}

function overlaps(box: Rect, doc: LayoutDoc, ignore: Set<string>) {
  return doc.ents.some((entity) => {
    if (ignore.has(entity.id)) return false;
    if (isRoom(entity)) return entity.wall !== "open" && hit(box, rect(entity), 0.02);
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
  const people = occupantLoad(W * D, Math.max(seats, context.headcount ?? 0));
  const { men, women } = genderSplit(people, context.femaleShare ?? 50);
  return {
    people,
    menClosets: Math.max(1, Math.ceil(men / 25)),
    womenClosets: Math.max(1, Math.ceil(women / 15)),
    menBasins: Math.max(1, Math.ceil(men / 25)),
    womenBasins: Math.max(1, Math.ceil(women / 25)),
    urinals: urinalsFor(men),
    closets: waterClosets(people, 25, 15, context.femaleShare ?? 50),
  };
}

/** Service rooms a commercial floor should hold when toilets are not in the building core. */
export function plannedServiceRooms(W: number, D: number, context: BuildingContext, seats: number, converted = false): Spec[] {
  const area = W * D;
  const rooms: Spec[] = [];
  if (!converted && area >= 140 && Math.min(W, D) >= 12) {
    const people = occupantLoad(area, Math.max(seats, context.headcount ?? 0));
    const stairs = Math.max(1, Math.ceil(people / 150));
    for (let i = 0; i < stairs; i += 1) {
      rooms.push({ k: "staircase", name: stairs > 1 ? `Stairwell ${i + 1}` : "Stairwell", w: Math.min(3, Math.max(2.4, W * 0.18)), d: Math.min(4.6, Math.max(3.6, D * 0.28)), wall: "solid", door: "s" });
    }
  }
  if (!converted && area >= 180) {
    rooms.push({ k: "fireexit", name: "Emergency exit", w: 2.4, d: Math.min(3, Math.max(2.4, D * 0.18)), wall: "solid", door: "s", ds: "out", dw: 1.2 });
  }
  if (!converted && area >= 120) {
    rooms.push({ k: "lobby", name: "Lift lobby", w: Math.min(4.2, Math.max(3.2, W * 0.16)), d: Math.min(3.2, Math.max(2.8, D * 0.2)), wall: "open", door: "s" });
  }
  if (!context.sharedToilets && area >= 100) {
    const plan = sanitary(W, D, context, seats);
    const menW = round2(Math.max(2.8, 1.1 + plan.menClosets * 1.05 + (plan.urinals ? 0.7 : 0)));
    const womenW = round2(Math.max(2.8, 1.1 + plan.womenClosets * 1.05));
    const depth = Math.min(3.6, Math.max(2.8, D * 0.28));
    rooms.push({ k: "menwc", name: `${plan.menClosets} WC${plan.urinals ? `, ${plan.urinals} UR` : ""}, ${plan.menBasins} WB`, w: menW, d: depth, wall: "solid", door: "s" });
    rooms.push({ k: "womenwc", name: `${plan.womenClosets} WC, ${plan.womenBasins} WB`, w: womenW, d: depth, wall: "solid", door: "s" });
    rooms.push({ k: "accessible", name: "Accessible WC", w: 2.2, d: 2.3, wall: "solid", door: "s", ds: "out", dw: 0.9 });
  }
  if (!converted && area >= 160) rooms.push({ k: "housekeep", name: "Housekeeping", w: 2, d: 2, wall: "solid", door: "s" });
  if (!converted && area >= 160) rooms.push({ k: "electrical", name: "Electrical room", w: 2.4, d: 2.4, wall: "solid", door: "s" });
  if (!converted && area >= 180) rooms.push({ k: "sitout", name: "Sit-out", w: Math.min(4.6, Math.max(3.2, W * 0.16)), d: Math.min(3, Math.max(2.4, D * 0.16)), wall: "open", door: "s" });
  if (!converted && area >= 280) rooms.push({ k: "wellness", name: "Wellness room", w: 3.4, d: 3.4, wall: "solid", door: "s" });
  return rooms;
}

function runLength(specs: Spec[]) {
  return specs.reduce((sum, spec) => sum + spec.w, 0) + Math.max(0, specs.length - 1) * 0.12 + 0.3;
}

function bayDepth(specs: Spec[]) {
  return Math.max(...specs.map((spec) => spec.d), 2.3);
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
    const kind = drop.find((item) => next.some((spec) => spec.k === item) && !["menwc", "womenwc", "accessible"].includes(item));
    if (kind) {
      next.splice(next.findIndex((spec) => spec.k === kind), 1);
      continue;
    }
    const shrink = next.find((spec) => spec.w > 2.2 && spec.k !== "accessible");
    if (!shrink) break;
    shrink.w = round2(Math.max(2.2, shrink.w - 0.2));
  }
  return next.filter((spec) => spec.w >= 2.1 || spec.k === "accessible" || spec.k === "housekeep" || spec.k === "electrical");
}

function sideBay(W: number, D: number, side: DoorSide, specs: Spec[], walk: number, cores: Rect[]): Bay | null {
  const alongX = side === "n" || side === "s";
  const inset = 1.6;
  const span = (alongX ? W : D) - inset * 2;
  const fitted = fitSpecs(specs, span);
  if (!fitted.length) return null;
  const length = Math.min(span, runLength(fitted));
  const depth = Math.min(bayDepth(fitted), (alongX ? D : W) * 0.42);
  const tries = alongX
    ? [inset, Math.max(inset, W - length - inset), Math.max(inset, (W - length) / 2)]
    : [inset, Math.max(inset, D - length - inset), Math.max(inset, (D - length) / 2)];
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
    return { side, rooms, walk: corridor, specs: fitted.map((spec) => ({ ...spec, door: side === "n" ? "s" : side === "s" ? "n" : side === "w" ? "e" : "w" })) };
  }
  return null;
}

/** Reserved strip used while a generated floor is drawn. */
export function serviceReserve(W: number, D: number, context: BuildingContext, seats: number, corridor: number, cores: Rect[] = [], exits: Array<{ x: number; y: number; width: number }> = []): Rect[] {
  const specs = plannedServiceRooms(W, D, context, seats);
  if (!specs.length) return [];
  const walk = Math.max(1.2, corridor);
  const blockedZones = exits.length ? keepOuts(W, D, cores, exits) : cores;
  const order: DoorSide[] = W >= D ? ["n", "s", "e", "w"] : ["e", "w", "n", "s"];
  for (const side of order) {
    const bay = sideBay(W, D, side, specs, walk, blockedZones);
    if (bay) return [bay.rooms, bay.walk];
  }
  return [];
}

export function withServiceReserve(limits: LayoutLimits, W: number, D: number, context: BuildingContext, seats: number): LayoutLimits {
  const extra = serviceReserve(W, D, context, seats, limits.corridor, limits.core, limits.exits);
  return extra.length ? { ...limits, core: [...limits.core, ...extra] } : limits;
}

function locateBay(doc: LayoutDoc, context: BuildingContext, seats: number, corridor: number, cores: Rect[], exits: Array<{ x: number; y: number; width: number }>): Bay | null {
  const specs = plannedServiceRooms(doc.W, doc.D, context, seats, doc.notes.some((note) => note.startsWith("Converted from")));
  if (!specs.length) return null;
  const walk = Math.max(1.2, corridor);
  const blockedZones = exits.length ? keepOuts(doc.W, doc.D, cores, exits) : cores;
  const order: DoorSide[] = doc.W >= doc.D ? ["n", "s", "e", "w"] : ["e", "w", "n", "s"];
  for (const side of order) {
    const bay = sideBay(doc.W, doc.D, side, specs, walk, blockedZones);
    if (bay) return bay;
  }
  return null;
}

function placeInBay(doc: LayoutDoc, bay: Bay) {
  const alongX = bay.side === "n" || bay.side === "s";
  let cursor = alongX ? bay.rooms.x + 0.12 : bay.rooms.y + 0.12;
  const placed: Entity[] = [];
  for (const spec of bay.specs) {
    if (spec.k !== "staircase" && doc.ents.some((entity) => entity.k === spec.k)) continue;
    if (spec.k === "staircase" && doc.ents.filter((entity) => entity.k === "staircase").length >= bay.specs.filter((item) => item.k === "staircase").length) continue;
    const along = spec.w;
    const across = Math.min(spec.d, alongX ? bay.rooms.d : bay.rooms.w);
    const x = alongX ? cursor + along / 2 : bay.side === "w" ? bay.rooms.x + across / 2 : bay.rooms.x + bay.rooms.w - across / 2;
    const y = alongX ? (bay.side === "n" ? bay.rooms.y + across / 2 : bay.rooms.y + bay.rooms.d - across / 2) : cursor + along / 2;
    const room = roomOf({ ...spec, w: alongX ? along : across, d: alongX ? across : along }, x, y);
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
  clear(doc, bay.walk);
  return placed;
}

function placeOn(doc: LayoutDoc, spec: Spec, context: BuildingContext): Entity | null {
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
  for (let y = spec.d / 2 + margin; y <= doc.D - spec.d / 2 - margin; y += 0.4) {
    sides[2].spots.push([spec.w / 2 + margin, y]);
    sides[3].spots.push([doc.W - spec.w / 2 - margin, y]);
  }
  const order = spec.k === "sitout" || spec.k === "lobby" ? [1, 2, 3, 0] : [0, 2, 3, 1];
  for (const index of order) {
    const side = sides[index];
    for (const [x, y] of side.spots) {
      const room = roomOf({ ...spec, door: side.door }, x, y);
      const box = rect(room);
      const approach = side.door === "s" ? { x: box.x, y: box.y + box.d, w: box.w, d: 1.2 } : side.door === "n" ? { x: box.x, y: box.y - 1.2, w: box.w, d: 1.2 } : side.door === "e" ? { x: box.x + box.w, y: box.y, w: 1.2, d: box.d } : { x: box.x - 1.2, y: box.y, w: 1.2, d: box.d };
      if (!inside(box, { x: 0, y: 0, w: doc.W, d: doc.D }, 0.02)) continue;
      if (context.core.some((core) => hit(box, core, 0.05))) continue;
      if (overlaps(box, doc, new Set()) || overlaps(approach, doc, new Set())) continue;
      clear(doc, box);
      doc.ents.push(room);
      return room;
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
    } else {
      for (const spec of plannedServiceRooms(next.W, next.D, context, count)) {
        if (spec.k !== "staircase" && have(spec.k)) continue;
        if (spec.k === "staircase" && next.ents.filter((entity) => entity.k === "staircase").length >= plannedServiceRooms(next.W, next.D, context, count).filter((item) => item.k === "staircase").length) continue;
        if (spec.k === "menwc" || spec.k === "womenwc") {
          if ([...next.ents].some((entity) => isWashroomKind(entity.k) && entity.k !== "wc" && entity.k !== "accessible")) continue;
        }
        const room = placeOn(next, spec, context);
        if (room) added.push(room.name ?? ROOMS[spec.k].n);
      }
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
