import { facilityKit, facilityOn, facilityWall, isCompact, roomWidth } from "@/knowledge/rules";
import { fixtureRates } from "@/compliance/constraints";
import { occupantLoad } from "@/compliance/facts";
import type { BuildingContext } from "@/compliance/types";
import { FURNITURE, furnitureSpec, isRoom, onFloor, ROOMS } from "./catalog";
import { boxRing, hit, inside, rect } from "./geometry";
import { nextEntityId } from "./ids";
import { architectProgram } from "./program";
import { doorLane, exitApproach, exitLane } from "./reserve";
import { designReview, reviewNote, tidyFurniture } from "./review";
import { plannedServiceRooms } from "./serviceRooms";
import { shellBlock } from "./collide";
import { floorArea, inOutline } from "./shell";
import type { Brief, DoorSide, Entity, LayoutDoc, OptionId, Rect, RoomKind } from "./types";

const round2 = (value: number) => Math.round(value * 100) / 100;

type Need = { k: RoomKind; name: string; w: number; d: number; wall: Entity["wall"]; door?: DoorSide; ds?: Entity["ds"]; dw?: number };
type Wall = { side: "s" | "n" | "w" | "e"; door: DoorSide };
type ExitSpot = { x: number; y: number; width: number };

const WALLS: Wall[] = [
  { side: "s", door: "s" },
  { side: "n", door: "n" },
  { side: "w", door: "e" },
  { side: "e", door: "w" },
];

const SERVICE_RANK: Partial<Record<RoomKind, number>> = {
  staircase: 0,
  fireexit: 1,
  lobby: 2,
  menwc: 3,
  womenwc: 4,
  accessible: 5,
  wellness: 6,
  housekeep: 7,
  electrical: 8,
  sitout: 9,
};

function roomOf(need: Need, x: number, y: number, door: DoorSide): Entity {
  return {
    id: nextEntityId(),
    k: need.k,
    x: round2(x),
    y: round2(y),
    r: 0,
    w: need.w,
    d: need.d,
    wall: need.wall,
    door,
    name: need.name,
    dw: need.dw ?? 0.9,
    ds: need.ds ?? (need.k === "accessible" || need.k === "fireexit" ? "out" : "in"),
  };
}

function overlapsRoom(doc: LayoutDoc, box: Rect, ignore?: string) {
  return doc.ents.some((entity) => entity.id !== ignore && isRoom(entity) && hit(box, rect(entity), 0.04));
}

function clearFurniture(doc: LayoutDoc, box: Rect) {
  const gone = new Set<string>();
  for (const entity of doc.ents) {
    if (isRoom(entity) || !onFloor(entity) || furnitureSpec(entity)?.part) continue;
    if (hit(box, rect(entity), -0.04)) gone.add(entity.id);
  }
  doc.ents = doc.ents.filter((entity) => !gone.has(entity.id) && !(entity.on && gone.has(entity.on)));
}

function approachOf(room: Entity, gap: number): Rect {
  const box = rect(room);
  if (room.door === "s") return { x: box.x, y: box.y + box.d, w: box.w, d: gap };
  if (room.door === "n") return { x: box.x, y: box.y - gap, w: box.w, d: gap };
  if (room.door === "e") return { x: box.x + box.w, y: box.y, w: gap, d: box.d };
  return { x: box.x - gap, y: box.y, w: gap, d: box.d };
}

function floorExits(doc: LayoutDoc, context: BuildingContext): ExitSpot[] {
  const seen = new Set<string>();
  const spots: ExitSpot[] = [];
  for (const exit of [...(doc.exits ?? []), ...context.exits]) {
    const key = `${exit.x.toFixed(2)},${exit.y.toFixed(2)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    spots.push({ x: exit.x, y: exit.y, width: exit.width });
  }
  return spots;
}

function blockedByBuilding(box: Rect, doc: LayoutDoc, context: BuildingContext, corridor: number) {
  if (context.core.some((core) => hit(box, core, 0.05))) return true;
  const gap = Math.max(1.5, corridor);
  return floorExits(doc, context).some((exit) => hit(box, exitApproach(exit, doc.W, doc.D, gap), 0.02) || hit(box, exitLane(exit, doc.W, doc.D, gap, Math.max(gap, 2.4)), 0.02));
}

function blocksDoor(doc: LayoutDoc, box: Rect, gap: number) {
  return doc.ents.some((entity) => isRoom(entity) && entity.wall !== "open" && hit(box, doorLane(entity, gap), 0.04));
}

function tryRoom(doc: LayoutDoc, need: Need, wall: Wall, along: number, context: BuildingContext, corridor: number): Entity | null {
  const alongX = wall.side === "s" || wall.side === "n";
  const w = alongX ? need.w : need.d;
  const d = alongX ? need.d : need.w;
  const x = alongX ? along + w / 2 : wall.side === "w" ? w / 2 + 0.08 : doc.W - w / 2 - 0.08;
  const y = alongX ? (wall.side === "s" ? d / 2 + 0.08 : doc.D - d / 2 - 0.08) : along + d / 2;
  const room = roomOf({ ...need, w, d }, x, y, wall.door);
  const box = rect(room);
  const gap = Math.max(1.5, corridor);
  const approach = approachOf(room, gap);
  if (!inside(box, { x: 0, y: 0, w: doc.W, d: doc.D }, 0.02)) return null;
  if (!inside(approach, { x: 0, y: 0, w: doc.W, d: doc.D }, 0.05)) return null;
  if (doc.shell && (!onPlate(doc, box) || !onPlate(doc, approach))) return null;
  if (blockedByBuilding(box, doc, context, corridor) || blockedByBuilding(approach, doc, context, corridor)) return null;
  if (overlapsRoom(doc, box) || overlapsRoom(doc, approach)) return null;
  if (blocksDoor(doc, box, gap)) return null;
  clearFurniture(doc, box);
  clearFurniture(doc, approach);
  doc.ents.push(room);
  return room;
}

function occupied(doc: LayoutDoc, wall: Wall): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  for (const room of doc.ents.filter(isRoom)) {
    const box = rect(room);
    if (wall.side === "s" && box.y <= 0.35) spans.push([box.x, box.x + box.w]);
    if (wall.side === "n" && box.y + box.d >= doc.D - 0.35) spans.push([box.x, box.x + box.w]);
    if (wall.side === "w" && box.x <= 0.35) spans.push([box.y, box.y + box.d]);
    if (wall.side === "e" && box.x + box.w >= doc.W - 0.35) spans.push([box.y, box.y + box.d]);
  }
  return spans.sort((a, b) => a[0] - b[0]);
}

function placeNeed(doc: LayoutDoc, need: Need, context: BuildingContext, corridor: number): Entity | null {
  for (const wall of WALLS) {
    const alongX = wall.side === "s" || wall.side === "n";
    const along = alongX ? need.w : need.d;
    const length = alongX ? doc.W : doc.D;
    const taken = occupied(doc, wall);
    let cursor = 0.12;
    const tryAt = (at: number) => tryRoom(doc, need, wall, at, context, corridor);
    for (const [a, b] of taken) {
      if (a - cursor >= along + 0.04) {
        for (let at = cursor; at + along <= a - 0.04; at += 0.2) {
          const placed = tryAt(at);
          if (placed) return placed;
        }
      }
      cursor = Math.max(cursor, b + 0.12);
    }
    if (length - 0.12 - cursor >= along) {
      for (let at = cursor; at + along <= length - 0.12; at += 0.2) {
        const placed = tryAt(at);
        if (placed) return placed;
      }
    }
  }
  if (doc.shell) return placeInside(doc, need, context, corridor);
  return null;
}

function onPlate(doc: LayoutDoc, box: Rect) {
  if (!doc.shell) return true;
  const ring = boxRing(box.x + box.w / 2, box.y + box.d / 2, box.w, box.d, 0);
  return ring.every(([x, y]) => inOutline(doc.shell!, [x, y])) && !shellBlock(doc.shell, ring, ["door"]);
}

function tryRoomAt(doc: LayoutDoc, need: Need, x: number, y: number, door: DoorSide, context: BuildingContext, corridor: number): Entity | null {
  const room = roomOf(need, x, y, door);
  const box = rect(room);
  const gap = Math.max(1.5, corridor);
  const approach = approachOf(room, gap);
  if (!inside(box, { x: 0, y: 0, w: doc.W, d: doc.D }, 0.02)) return null;
  if (!inside(approach, { x: 0, y: 0, w: doc.W, d: doc.D }, 0.05)) return null;
  if (doc.shell && (!onPlate(doc, box) || !onPlate(doc, approach))) return null;
  if (blockedByBuilding(box, doc, context, corridor) || blockedByBuilding(approach, doc, context, corridor)) return null;
  if (overlapsRoom(doc, box) || overlapsRoom(doc, approach)) return null;
  if (blocksDoor(doc, box, gap)) return null;
  clearFurniture(doc, box);
  clearFurniture(doc, approach);
  doc.ents.push(room);
  return room;
}

/** When a shaped floor has no bounding-box wall to build against, rooms stand inside the outline. */
function placeInside(doc: LayoutDoc, need: Need, context: BuildingContext, corridor: number): Entity | null {
  const doors: DoorSide[] = ["s", "n", "e", "w"];
  for (const size of [need, { ...need, w: need.d, d: need.w }]) {
    for (let y = size.d / 2 + 0.4; y <= doc.D - size.d / 2 - 0.4; y += 0.45) {
      for (let x = size.w / 2 + 0.4; x <= doc.W - size.w / 2 - 0.4; x += 0.45) {
        for (const door of doors) {
          const placed = tryRoomAt(doc, size, x, y, door, context, corridor);
          if (placed) return placed;
        }
      }
    }
  }
  return null;
}

function depthFor(kind: RoomKind, W: number, D: number) {
  if (kind === "training") return Math.min(6.2, Math.max(4.8, Math.min(W, D) * 0.22));
  if (kind === "meeting" || kind === "board") return Math.min(4.4, Math.max(3.4, Math.min(W, D) * 0.2));
  if (kind === "cabin") return Math.min(4.2, Math.max(3.2, Math.min(W, D) * 0.18));
  if (kind === "sitout" || kind === "lobby") return Math.min(3.2, Math.max(2.6, Math.min(W, D) * 0.16));
  if (kind === "wellness") return 3.4;
  if (kind === "fireexit") return 2.6;
  if (kind === "electrical") return 2.4;
  if (kind === "housekeep") return 2.2;
  return Math.min(3.4, Math.max(2.6, Math.min(W, D) * 0.16));
}

function needOf(k: RoomKind, name: string, W: number, D: number, width?: number): Need {
  const size = roomWidth(k);
  return { k, name, w: round2(Math.max(size.min, width ?? size.target)), d: round2(depthFor(k, W, D)), wall: facilityWall(k) };
}

function missingProgram(doc: LayoutDoc, brief: Brief, option: OptionId): Need[] {
  const program = architectProgram(brief, { W: doc.W, D: doc.D, area: floorArea(doc) }, option);
  const rooms = doc.ents.filter(isRoom);
  const count = (kind: RoomKind) => rooms.filter((room) => room.k === kind).length;
  const needs: Need[] = [];
  if (facilityOn("reception") && !count("reception")) needs.push(needOf("reception", "Reception", doc.W, doc.D, program.receptionWidth));
  if (facilityOn("pantry") && !count("pantry")) needs.push(needOf("pantry", "Pantry", doc.W, doc.D, program.pantryWidth));
  if (facilityOn("lounge") && !count("lounge")) needs.push(needOf("lounge", "Lounge", doc.W, doc.D, program.loungeWidth));
  const meetings = rooms.filter((room) => room.k === "meeting" || room.k === "board");
  for (const meeting of program.meetings) {
    if (meetings.some((room) => room.name === meeting.name)) continue;
    if (meeting.k === "board" && count("board")) continue;
    needs.push(needOf(meeting.k, meeting.name, doc.W, doc.D, meeting.target));
  }
  const cabinNames = new Set(rooms.filter((room) => room.k === "cabin").map((room) => room.name));
  for (let i = 1; i <= program.cabins; i += 1) {
    if (![...cabinNames].some((name) => name === `Cabin ${i}`)) needs.push(needOf("cabin", `Cabin ${i}`, doc.W, doc.D, program.cabinTarget));
  }
  if (program.store && !count("storeroom")) needs.push(needOf("storeroom", "Store", doc.W, doc.D));
  if (program.it && !count("it")) needs.push(needOf("it", "IT room", doc.W, doc.D));
  if (program.training && !count("training")) needs.push(needOf("training", "Training room", doc.W, doc.D));
  for (let i = count("focus") + 1; i <= program.focus; i += 1) needs.push(needOf("focus", i === 1 ? "Focus room" : `Focus room ${i}`, doc.W, doc.D));
  return needs;
}

function missingServices(doc: LayoutDoc, context: BuildingContext, seats: number): Need[] {
  const planned = plannedServiceRooms(doc.W, doc.D, context, seats);
  const needs: Need[] = [];
  for (const spec of planned) {
    if (!facilityOn(spec.k === "storeroom" ? "storeroom" : spec.k)) continue;
    if (spec.k === "staircase") {
      if (doc.ents.filter((entity) => entity.k === "staircase").length >= planned.filter((item) => item.k === "staircase").length) continue;
    } else if (doc.ents.some((entity) => entity.k === spec.k)) continue;
    needs.push({ k: spec.k, name: spec.name, w: spec.w, d: spec.d, wall: spec.wall, ds: spec.ds, dw: spec.dw });
  }
  return needs.sort((a, b) => (SERVICE_RANK[a.k] ?? 20) - (SERVICE_RANK[b.k] ?? 20));
}

function furnishRoom(doc: LayoutDoc, room: Entity) {
  if (!isRoom(room) || !room.w || !room.d) return;
  if (doc.ents.some((entity) => !isRoom(entity) && onFloor(entity) && inside(rect(entity), rect(room), 0.15))) return;
  const kit = facilityKit(room.k as RoomKind);
  const items = kit.length ? kit : room.k === "storeroom" ? (["store"] as const) : room.k === "it" ? (["rack"] as const) : [];
  items.forEach((kind, index) => {
    const spec = FURNITURE[kind];
    if (!spec) return;
    const spots: Array<[number, number]> = index === 0 ? [[room.x, room.y]] : [];
    const box = rect(room);
    for (let y = box.y + spec.d / 2 + 0.2; y <= box.y + box.d - spec.d / 2 - 0.2; y += 0.3) {
      for (let x = box.x + spec.w / 2 + 0.2; x <= box.x + box.w - spec.w / 2 - 0.2; x += 0.3) spots.push([x, y]);
    }
    for (const [x, y] of spots) {
      const item: Entity = { id: nextEntityId(), k: kind, x: round2(x), y: round2(y), r: 0 };
      if (!inside(rect(item), box, 0.05)) continue;
      if (doc.ents.some((entity) => entity.id !== item.id && onFloor(entity) && hit(rect(item), rect(entity), 0.04))) continue;
      doc.ents.push(item);
      break;
    }
  });
}

function blockedLoose(doc: LayoutDoc, box: Rect, context: BuildingContext, corridor: number, kind: Entity["k"]) {
  if (doc.ents.some((entity) => onFloor(entity) && hit(box, rect(entity), 0.08))) return true;
  if (kind !== "water" && doc.ents.some((entity) => isRoom(entity) && entity.wall !== "open" && hit(box, rect(entity), 0.08))) return true;
  if (kind === "water" && doc.ents.some((entity) => isRoom(entity) && entity.wall !== "open" && entity.k !== "pantry" && entity.k !== "lounge" && hit(box, rect(entity), 0.08))) return true;
  if (blocksDoor(doc, box, Math.max(1.2, corridor))) return true;
  return blockedByBuilding(box, doc, context, corridor);
}

function placeLoose(doc: LayoutDoc, kind: Entity["k"], spots: Array<[number, number]>, context: BuildingContext, corridor: number): boolean {
  const spec = FURNITURE[kind as keyof typeof FURNITURE];
  if (!spec) return false;
  for (const [x, y] of spots) {
    const item: Entity = { id: nextEntityId(), k: kind, x: round2(x), y: round2(y), r: 0 };
    const box = rect(item);
    if (!inside(box, { x: 0.2, y: 0.2, w: doc.W - 0.4, d: doc.D - 0.4 }, 0)) continue;
    if (doc.shell && !onPlate(doc, box)) continue;
    if (blockedLoose(doc, box, context, corridor, kind)) continue;
    doc.ents.push(item);
    return true;
  }
  return false;
}

function fillBooths(doc: LayoutDoc, want: number, context: BuildingContext, corridor: number) {
  if (!facilityOn("booth") || want <= 0) return;
  let have = doc.ents.filter((entity) => entity.k === "booth").length;
  const reception = doc.ents.find((entity) => entity.k === "reception");
  const spots: Array<[number, number]> = [];
  const originX = reception ? reception.x : doc.W / 2;
  const originY = reception ? reception.y - (reception.d ?? 4) / 2 - 1.4 : doc.D / 2;
  for (let i = 0; i < 18 && have < want; i += 1) {
    spots.length = 0;
    for (let y = 1.2; y <= doc.D - 1.2; y += 0.6) {
      for (let x = 1.2; x <= doc.W - 1.2; x += 0.6) spots.push([x, y]);
    }
    spots.sort((a, b) => Math.hypot(a[0] - originX, a[1] - originY) - Math.hypot(b[0] - originX, b[1] - originY));
    if (!placeLoose(doc, "booth", spots, context, corridor)) break;
    have += 1;
  }
}

function fillWater(doc: LayoutDoc, seats: number, context: BuildingContext, corridor: number) {
  const people = occupantLoad(floorArea(doc), Math.max(seats, context.headcount ?? 0));
  const want = Math.max(1, Math.ceil(people / fixtureRates(doc.W, doc.D, Math.max(seats, context.headcount ?? 0), context).perWater));
  let have = doc.ents.filter((entity) => entity.k === "water").length;
  const pantry = doc.ents.find((entity) => entity.k === "pantry");
  while (have < want) {
    const spots: Array<[number, number]> = [];
    if (pantry) {
      const box = rect(pantry);
      spots.push(
        [pantry.x, pantry.y],
        [box.x + 0.4, box.y + 0.4],
        [box.x + box.w - 0.4, box.y + 0.4],
        [pantry.x, box.y - 0.6],
        [pantry.x + 0.8, box.y - 0.6],
      );
    }
    for (let y = 1.2; y <= doc.D - 1.2; y += 0.8) for (let x = 1.2; x <= doc.W - 1.2; x += 0.8) spots.push([x, y]);
    if (!placeLoose(doc, "water", spots, context, corridor)) break;
    have += 1;
  }
}

function pendingNeeds(doc: LayoutDoc, brief: Brief, option: OptionId, context: BuildingContext, seats: number, modest: boolean): Need[] {
  const programNeeds = missingProgram(doc, brief, option);
  const rooms = doc.ents.filter(isRoom);
  const anchors = programNeeds.filter((need) => need.k === "reception" || need.k === "pantry" || need.k === "lounge");
  const meetings = programNeeds.filter((need) => need.k === "meeting" || need.k === "board");
  const cabins = programNeeds.filter((need) => need.k === "cabin");
  const support = programNeeds.filter((need) => need.k === "storeroom" || need.k === "it" || need.k === "training");
  const focus = programNeeds.filter((need) => need.k === "focus");
  const services = missingServices(doc, context, seats).filter((need) => !modest || !["sitout", "wellness"].includes(need.k));
  const core = services.filter((need) => need.k === "staircase" || need.k === "fireexit" || need.k === "lobby");
  const sitout = services.filter((need) => need.k === "sitout");
  const wellness = services.filter((need) => need.k === "wellness");
  const rest = services.filter((need) => !["staircase", "fireexit", "lobby", "sitout", "wellness"].includes(need.k));
  const cabinCount = rooms.filter((room) => room.k === "cabin").length;
  const meetingCount = rooms.filter((room) => room.k === "meeting" || room.k === "board").length;
  const neededCabins = cabins.slice(0, Math.max(0, 3 - cabinCount));
  const neededMeetings = meetings.slice(0, Math.max(0, 2 - meetingCount));
  return [
    ...anchors,
    ...core,
    ...neededCabins,
    ...neededMeetings,
    ...support,
    ...rest,
    ...focus.slice(0, 1),
    ...sitout,
    ...wellness,
    ...cabins.filter((need) => !neededCabins.includes(need)),
    ...meetings.filter((need) => !neededMeetings.includes(need)),
    ...focus.slice(1),
  ];
}

function shiftWithRoom(doc: LayoutDoc, room: Entity, dx: number) {
  if (Math.abs(dx) < 0.01) return;
  const before = rect(room);
  room.x = round2(room.x + dx);
  for (const entity of doc.ents) {
    if (entity.id === room.id || isRoom(entity)) continue;
    if (entity.on === room.id || inside(rect(entity), before, 0.2)) entity.x = round2(entity.x + dx);
  }
}

function packBand(doc: LayoutDoc, side: "n" | "s", fromRight: boolean, limit: number) {
  const rooms = doc.ents.filter(isRoom).filter((room) => {
    const box = rect(room);
    return side === "n" ? box.y + box.d >= doc.D - 0.35 : box.y <= 0.35;
  }).sort((a, b) => a.x - b.x);
  if (!rooms.length) return;
  if (fromRight) {
    let cursor = limit;
    for (const room of [...rooms].reverse()) {
      const width = room.w ?? 0;
      const next = cursor - width / 2;
      if (next > room.x) shiftWithRoom(doc, room, next - room.x);
      cursor = room.x - width / 2 - 0.12;
    }
    return;
  }
  let cursor = limit;
  for (const room of rooms) {
    const width = room.w ?? 0;
    const next = cursor + width / 2;
    if (next < room.x) shiftWithRoom(doc, room, next - room.x);
    cursor = room.x + width / 2 + 0.12;
  }
}

function freeSideStrip(doc: LayoutDoc) {
  const strip = 4.4;
  const eastRooms = doc.ents.filter((entity) => isRoom(entity) && rect(entity).x + (entity.w ?? 0) >= doc.W - 0.35).length;
  const westRooms = doc.ents.filter((entity) => isRoom(entity) && rect(entity).x <= 0.35).length;
  const east = eastRooms <= westRooms;
  if (east) {
    packBand(doc, "n", false, 0.08);
    packBand(doc, "s", false, 0.08);
    const overflow = doc.ents.filter(isRoom).filter((room) => rect(room).x + (room.w ?? 0) > doc.W - strip && (rect(room).y <= 0.35 || rect(room).y + (room.d ?? 0) >= doc.D - 0.35));
    for (const room of overflow) shiftWithRoom(doc, room, doc.W - strip - (room.w ?? 0) / 2 - room.x);
  } else {
    packBand(doc, "n", true, doc.W - 0.08);
    packBand(doc, "s", true, doc.W - 0.08);
    const overflow = doc.ents.filter(isRoom).filter((room) => rect(room).x < strip && (rect(room).y <= 0.35 || rect(room).y + (room.d ?? 0) >= doc.D - 0.35));
    for (const room of overflow) shiftWithRoom(doc, room, strip + (room.w ?? 0) / 2 - room.x);
  }
}

function fitNeed(doc: LayoutDoc, need: Need, context: BuildingContext, corridor: number) {
  const min = roomWidth(need.k).min || need.w;
  return (
    placeNeed(doc, { ...need, w: Math.min(need.w, min) }, context, corridor) ??
    placeNeed(doc, need, context, corridor) ??
    placeNeed(doc, { ...need, w: Math.min(need.w, min), d: round2(Math.max(2, need.d - 0.6)) }, context, corridor)
  );
}

/** Places any brief, knowledge-base, or NBC facilities the first draw left out, then furnishes empty rooms. */
export function completeFacilities(doc: LayoutDoc, brief: Brief, option: OptionId, context: BuildingContext, seats: number, corridor = 1.5, modest = false): LayoutDoc {
  if (doc.notes.some((note) => note.startsWith("Converted from"))) return doc;
  const next: LayoutDoc = { ...doc, ents: doc.ents.map((entity) => ({ ...entity })), notes: [...doc.notes] };
  const added: string[] = [];
  const compact = isCompact(next.W, next.D);
  const compactKeep = new Set(["reception", "pantry", "lounge", "lobby", "staircase", "fireexit", "menwc", "womenwc", "accessible", "housekeep", "electrical"]);
  if (!compact && next.W >= next.D * 1.25 && !context.core.length && !context.exits.length) freeSideStrip(next);
  for (const need of pendingNeeds(next, brief, option, context, seats, modest || compact)) {
    if (compact && !compactKeep.has(need.k)) continue;
    if (!facilityOn(need.k) && need.k !== "fireexit" && need.k !== "staircase" && need.k !== "lobby") continue;
    const room = fitNeed(next, need, context, corridor);
    if (room) added.push(room.name ?? ROOMS[need.k].n);
  }
  const program = architectProgram(brief, { W: next.W, D: next.D, area: next.W * next.D }, option);
  fillBooths(next, program.booths, context, corridor);
  fillWater(next, seats || program.seats, context, corridor);
  for (const room of next.ents.filter(isRoom)) furnishRoom(next, room);
  if (added.length && !next.notes.some((note) => note.startsWith("Completed facilities:"))) {
    next.notes.splice(Math.max(0, next.notes.length - 1), 0, `Completed facilities: ${added.join(", ")}.`);
  }
  const tidied = tidyFurniture(next);
  const note = reviewNote(designReview(tidied));
  if (!tidied.notes.some((item) => item.startsWith("Design review "))) tidied.notes.splice(Math.max(0, tidied.notes.length - 1), 0, note);
  return tidied;
}
