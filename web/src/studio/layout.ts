import { FURNITURE, furnitureSpec, isRoom, ROOMS, round1 } from "./catalog";
import { nameAndFurnish } from "./furnishPlan";
import { doorAt, hit, inside, rect } from "./geometry";
import { nextEntityId, rememberIds, resetIds } from "./ids";
import { architectFor, schemeLabel, type ArchitectScheme } from "./architects";
import { architectProgram, conceptNotes, type ArchitectProgram } from "./program";
import type { Brief, DoorSide, Entity, FurnitureKind, LayoutDoc, OptionId, RoomKind, WallKind } from "./types";

const round2 = (value: number) => Math.round(value * 100) / 100;

type Topology = "compact" | "wide" | "deep" | "square" | "campus";

type Floor = {
  W: number;
  D: number;
  area: number;
  topology: Topology;
};

type Strategy = {
  option: OptionId;
  name: "Efficient" | "Balanced" | "Premium";
  variation: number;
  seatFactor: number;
  aisle: number;
  cluster: number;
  gap: number;
  benches: boolean;
  extraMeet: number;
  wrapRooms: boolean;
  spineEast: boolean;
  reverseBand: boolean;
  loungeShare: number;
  fillCollab: boolean;
  area: number;
  architect: string;
  scheme: string;
  intent: string;
  quietScale: number;
  meetScale: number;
  amenityScale: number;
  meetingLead: "board" | "program";
  campusSplit: "long" | "cross";
  arrivalBias: number;
};

let plan: Strategy = {
  option: "B",
  name: "Balanced",
  variation: 0,
  seatFactor: 1,
  aisle: 1.2,
  cluster: 6,
  gap: 1.2,
  benches: false,
  extraMeet: 0,
  wrapRooms: false,
  spineEast: false,
  reverseBand: false,
  loungeShare: 0.24,
  fillCollab: true,
  area: 540,
  architect: "Northline",
  scheme: "Quiet spine",
  intent: "Quiet rooms sit on a deep spine, with visitor meetings held at arrival.",
  quietScale: 1,
  meetScale: 1,
  amenityScale: 1,
  meetingLead: "board",
  campusSplit: "long",
  arrivalBias: 1,
};

let program: ArchitectProgram = architectProgram({ W: 30, D: 18, ws: 60, meet: 3, cab: 3, booth: 3, budget: 16_000_000 }, { W: 30, D: 18, area: 540 }, "B");

function strategyFor(option: OptionId, floor: Floor, variation: number): Strategy {
  const architect: ArchitectScheme = architectFor(option, variation);
  const wideLike = floor.topology === "wide" || floor.topology === "square" || floor.topology === "campus";
  const name = option === "A" ? "Efficient" : option === "C" ? "Premium" : "Balanced";
  return {
    option,
    name,
    variation,
    seatFactor: option === "A" ? 1.12 : option === "C" ? 0.78 : 1,
    aisle: option === "A" ? 1.2 : option === "C" ? 1.55 : 1.25,
    cluster: option === "A" ? Math.max(6, architect.cluster + 2) : option === "C" ? Math.max(3, architect.cluster - 1) : architect.cluster,
    gap: option === "A" ? Math.max(0.95, architect.gap - 0.2) : option === "C" ? architect.gap + 0.25 : architect.gap,
    benches: option === "A" && floor.area >= 160,
    extraMeet: option === "C" ? 1 : 0,
    wrapRooms: architect.wrap || floor.topology === "square" || (option === "C" && wideLike),
    spineEast: architect.spineEast,
    reverseBand: architect.reverseBand,
    loungeShare: option === "A" ? 0.2 : option === "C" ? 0.32 : 0.24,
    fillCollab: option !== "A",
    area: floor.area,
    architect: architect.studio,
    scheme: architect.title,
    intent: architect.intent,
    quietScale: architect.quietScale,
    meetScale: architect.meetScale,
    amenityScale: architect.amenityScale,
    meetingLead: architect.meetingLead,
    campusSplit: architect.campusSplit,
    arrivalBias: architect.arrivalBias,
  };
}

export function optionScheme(option: OptionId, variation: number) {
  return schemeLabel(architectFor(option, variation));
}

type BandRoom = {
  k: RoomKind;
  name: string;
  min: number;
  target: number;
  max?: number;
  wall: WallKind;
};

function ordered<T>(items: T[]) {
  return items;
}

function meetingBand() {
  const rooms = meetingRooms();
  if (plan.meetingLead === "program") return rooms;
  return [...rooms.filter((room) => room.k === "board"), ...rooms.filter((room) => room.k !== "board")];
}

function scanValues(start: number, end: number, step: number) {
  const values: number[] = [];
  for (let index = 0; ; index += 1) {
    const value = round2(start + index * step);
    if (value > end + 0.0001) break;
    values.push(value);
  }
  return plan.reverseBand ? values.reverse() : values;
}

function add(entities: Entity[], kind: Entity["k"], x: number, y: number, rotation = 0, extra: Partial<Entity> = {}) {
  const entity: Entity = {
    id: nextEntityId(),
    k: kind,
    x: round2(x),
    y: round2(y),
    r: rotation,
    ...extra,
  };
  entities.push(entity);
  return entity;
}

function itemBox(kind: FurnitureKind, x: number, y: number, rotation: number) {
  const spec = FURNITURE[kind];
  const w = rotation & 1 ? spec.d : spec.w;
  const d = rotation & 1 ? spec.w : spec.d;
  return { x: x - w / 2, y: y - d / 2, w, d };
}

function canPlace(entities: Entity[], kind: FurnitureKind, x: number, y: number, rotation: number, W: number, D: number, host?: Entity) {
  const box = itemBox(kind, x, y, rotation);
  if (box.x < 0.05 || box.y < 0.05 || box.x + box.w > W - 0.05 || box.y + box.d > D - 0.05) return false;
  if (host && !inside(box, rect(host), 0.1)) return false;
  return !entities.some((entity) => {
    if (host && entity.id === host.id) return false;
    if (isRoom(entity) && entity.wall === "open") return false;
    if (isRoom(entity) && host) return hit(box, rect(entity), 0.04);
    if (isRoom(entity)) return hit(box, rect(entity), 0.04);
    return hit(box, rect(entity), 0.06);
  });
}

function tryAdd(entities: Entity[], kind: FurnitureKind, x: number, y: number, rotation: number, W: number, D: number, host?: Entity) {
  if (!canPlace(entities, kind, x, y, rotation, W, D, host)) return false;
  add(entities, kind, x, y, rotation);
  return true;
}

export function analyzeFloor(W: number, D: number): Floor {
  const area = W * D;
  const short = Math.min(W, D);
  const ratio = W / Math.max(D, 0.01);
  let topology: Topology = "wide";
  if (short < 11.5 || area < 160) topology = "compact";
  else if (area >= 980 || Math.max(W, D) >= 46) topology = "campus";
  else if (ratio >= 1.16) topology = "wide";
  else if (ratio <= 0.86) topology = "deep";
  else topology = "square";
  return { W, D, area, topology };
}

function topologyNote(floor: Floor) {
  const names: Record<Topology, string> = {
    compact: "compact mixed plan",
    wide: "wide-plate plan with rooms on the long walls",
    deep: "deep-plate plan with a side spine",
    square: "square-plate plan with rooms around an open core",
    campus: "campus plan with two work neighbourhoods",
  };
  return `Used a ${names[floor.topology]} on a ${round1(floor.W)} × ${round1(floor.D)} m floor.`;
}

function roomRank(room: BandRoom) {
  if (room.k === "cabin" || room.k === "board") return 0;
  if (room.k === "pantry" || room.k === "reception" || room.k === "lounge") return 1;
  if (room.k === "meeting") return 2;
  return 3;
}

function allocate(span: number, rooms: BandRoom[]) {
  const ranked = rooms
    .map((room, index) => ({ room, index }))
    .sort((left, right) => roomRank(left.room) - roomRank(right.room) || left.index - right.index);
  const kept = new Set<number>();
  let minSum = 0;
  for (const item of ranked) {
    if (minSum + item.room.min > span + 0.001) continue;
    kept.add(item.index);
    minSum += item.room.min;
  }
  const fitted = rooms.filter((_, index) => kept.has(index));
  if (!fitted.length) return [] as Array<BandRoom & { size: number }>;
  const targetSum = fitted.reduce((sum, room) => sum + room.target, 0);
  let used = 0;
  return fitted.map((room, index) => {
    let size: number;
    if (index === fitted.length - 1) size = round2(Math.min(span - used, room.max ?? span - used));
    else if (targetSum <= span) {
      const extra = span - targetSum;
      const grow = fitted.reduce((sum, item) => sum + Math.max(0.01, item.target), 0);
      size = round2(Math.min(room.max ?? span, room.target + extra * (room.target / grow)));
    } else {
      const remain = span - minSum;
      const slack = fitted.reduce((sum, item) => sum + Math.max(0, item.target - item.min), 0) || 1;
      size = round2(room.min + remain * (Math.max(0, room.target - room.min) / slack));
    }
    used = round2(used + size);
    return { ...room, size };
  });
}

function furnishRoom(entities: Entity[], room: Entity, option: OptionId, W: number, D: number) {
  const w = room.w ?? 4;
  const d = room.d ?? 4;
  if (room.k === "meeting" || room.k === "board") {
    tryAdd(entities, w >= 4.4 && d >= 3.4 ? "meet8" : "meet4", room.x, room.y + 0.08, 0, W, D, room);
    if (Math.min(w, d) >= 3.2) tryAdd(entities, "display", room.x, room.y - d / 2 + 0.18, 0, W, D, room);
  } else if (room.k === "cabin") {
    tryAdd(entities, "exec", room.x, room.y + 0.05, 0, W, D, room);
    if (w > 3.2 && d > 3.2) tryAdd(entities, "plant", room.x + w / 2 - 0.45, room.y - d / 2 + 0.45, 0, W, D, room);
  } else if (room.k === "pantry") {
    tryAdd(entities, "counter", room.x, room.y + Math.min(d / 2 - 0.5, d / 2 - 0.4), 0, W, D, room);
    if (d >= 3.3) {
      const tables = w > 5.2 ? 2 : 1;
      for (let i = 0; i < tables; i += 1) tryAdd(entities, "cafe", room.x - w / 2 + ((i + 0.5) * w) / tables, room.y - 0.1, 0, W, D, room);
    }
  } else if (room.k === "reception") {
    tryAdd(entities, "recep", room.x, room.y - 0.1, 0, W, D, room);
    if (w > 6.2 && d > 3.4) tryAdd(entities, "sofa", room.x - w / 2 + 1.15, room.y + d / 2 - 1.15, 1, W, D, room);
    tryAdd(entities, "plant", room.x + w / 2 - 0.5, room.y + d / 2 - 0.5, 0, W, D, room);
  } else if (room.k === "lounge") {
    tryAdd(entities, "sofa", room.x, room.y + Math.min(0.4, d / 2 - 0.7), 0, W, D, room);
    tryAdd(entities, "coffee", room.x, room.y - 0.15, 0, W, D, room);
    if (d > 3.6) {
      tryAdd(entities, "arm", room.x - 0.85, room.y - d / 2 + 1.05, 2, W, D, room);
      tryAdd(entities, "arm", room.x + 0.85, room.y - d / 2 + 1.05, 2, W, D, room);
    }
    tryAdd(entities, "plant", room.x + w / 2 - 0.5, room.y - d / 2 + 0.5, 0, W, D, room);
  } else if (room.k === "focus") {
    tryAdd(entities, "huddle", room.x, room.y, 0, W, D, room);
  } else if (room.k === "it") {
    tryAdd(entities, "rack", room.x, room.y, 0, W, D, room);
  } else if (room.k === "wc" || room.k === "storeroom") {
    tryAdd(entities, "store", room.x, room.y, 0, W, D, room);
  }
  if (option === "C" && (room.k === "meeting" || room.k === "lounge") && w > 4) {
    tryAdd(entities, "plant", room.x - w / 2 + 0.45, room.y + d / 2 - 0.45, 0, W, D, room);
  }
}

function placeBand(
  entities: Entity[],
  rooms: BandRoom[],
  origin: number,
  cross: number,
  span: number,
  depth: number,
  alongX: boolean,
  door: DoorSide,
  option: OptionId,
  W: number,
  D: number,
) {
  const fitted = allocate(span, rooms);
  const placed = plan.reverseBand ? [...fitted].reverse() : fitted;
  let cursor = origin;
  for (const room of placed) {
    const w = alongX ? room.size : depth;
    const d = alongX ? depth : room.size;
    const entity = add(entities, room.k, alongX ? cursor + w / 2 : cross, alongX ? cross : cursor + d / 2, 0, {
      w: round2(w),
      d: round2(d),
      door,
      wall: room.wall,
      name: room.name,
    });
    furnishRoom(entities, entity, option, W, D);
    cursor = round2(cursor + room.size);
  }
  return placed.length;
}

function meetingRooms(): BandRoom[] {
  return program.meetings.map((room) => ({
    k: room.k,
    name: room.name,
    min: room.min,
    target: room.target,
    max: room.max,
    wall: "glass" as const,
  }));
}

function cabinRooms(): BandRoom[] {
  return Array.from({ length: Math.max(0, program.cabins) }, (_, index) => ({
    k: "cabin" as const,
    name: `Cabin ${index + 1}`,
    min: 2.8,
    target: program.cabinTarget,
    wall: "glass" as const,
  }));
}

function supportRooms(floor: Floor): BandRoom[] {
  const rooms: BandRoom[] = [];
  if (program.wc) rooms.push({ k: "wc", name: "Washroom", min: 3.2, target: round2(Math.min(4.4, 3.2 + floor.W * 0.02)), wall: "solid" });
  if (program.store) rooms.push({ k: "storeroom", name: "Store", min: 2.6, target: 3.2, wall: "solid" });
  if (program.it) rooms.push({ k: "it", name: "IT room", min: 3, target: 3.6, wall: "solid" });
  if (program.training) rooms.push({ k: "training", name: "Training room", min: 5.4, target: 6.4, wall: "solid" });
  return rooms;
}

function fillBandProgram(rooms: BandRoom[], span: number): BandRoom[] {
  const next = [...rooms];
  const used = () => next.reduce((sum, room) => sum + room.min, 0);
  let focus = next.filter((room) => room.k === "focus").length;
  while (focus < program.focus && span - used() >= 2.4) {
    focus += 1;
    next.push({ k: "focus", name: focus === 1 ? "Focus room" : `Focus room ${focus}`, min: 2.4, target: 2.6, wall: "glass" });
  }
  if (program.store && span - used() >= 2.8 && !next.some((room) => room.k === "storeroom")) {
    next.push({ k: "storeroom", name: "Store", min: 2.6, target: 3, wall: "solid" });
  }
  return next;
}

function amenityRooms(W: number): BandRoom[] {
  const reception = round2(Math.min(12, program.receptionWidth * plan.arrivalBias));
  const lounge = round2(Math.min(12, program.loungeWidth * plan.arrivalBias));
  const rooms: BandRoom[] = [{ k: "reception", name: "Reception", min: 4, target: reception, max: Math.max(reception, 10.2), wall: "open" }];
  if (W >= 11) rooms.push({ k: "lounge", name: "Lounge", min: 3.4, target: lounge, max: Math.max(lounge, 9.4), wall: "open" });
  rooms.push({ k: "pantry", name: "Pantry", min: 3.2, target: program.pantryWidth, max: Math.max(program.pantryWidth, 8.4), wall: "solid" });
  if (plan.arrivalBias >= 1.12 && rooms.length === 3) return [rooms[1], rooms[0], rooms[2]];
  return rooms;
}

function quietRooms(floor: Floor): BandRoom[] {
  return fillBandProgram([...cabinRooms(), ...supportRooms(floor)], floor.W);
}

function zoneDepths(floor: Floor) {
  const hasBoard = program.meetings.some((room) => room.k === "board");
  const meetMin = hasBoard ? (plan.option === "C" ? 4.6 : 4.2) : 3.6;
  const quietMin = 3.2;
  const amenityMin = plan.option === "C" ? 3.4 : 3.2;
  let quiet = Math.min(plan.option === "C" ? 5.4 : 5.0, Math.max(quietMin, floor.D * 0.2 * plan.quietScale));
  let meet = Math.min(plan.option === "C" ? 5.8 : 5.2, Math.max(meetMin, floor.D * 0.22 * plan.meetScale));
  let amenity = Math.min(plan.option === "C" ? 5.4 : 4.8, Math.max(amenityMin, floor.D * (plan.option === "C" ? 0.22 : 0.18) * plan.amenityScale));
  const openNeed = 4.2;
  const open = floor.D - quiet - meet - amenity;
  if (open >= openNeed) return { quiet: round2(quiet), meet: round2(meet), amenity: round2(amenity) };
  let deficit = openNeed - open;
  const shrink = (value: number, min: number) => {
    const give = Math.min(deficit, Math.max(0, value - min));
    deficit -= give;
    return value - give;
  };
  quiet = shrink(quiet, quietMin);
  amenity = shrink(amenity, amenityMin);
  meet = shrink(meet, meetMin);
  if (deficit > 0) {
    const scale = Math.max(0.82, (floor.D - 3.6) / (quiet + meet + amenity));
    quiet *= scale;
    meet *= scale;
    amenity *= scale;
  }
  return {
    quiet: round2(Math.max(2.8, quiet)),
    meet: round2(Math.max(meetMin, meet)),
    amenity: round2(Math.max(2.8, amenity)),
  };
}

function packBenches(
  entities: Entity[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  want: number,
  W: number,
  D: number,
) {
  const aisle = plan.aisle;
  let seats = 0;
  const alongX = x1 - x0 >= y1 - y0;
  const pitch = 5.8;
  const pair = 3.2;
  if (alongX) {
    for (const y of scanValues(y0 + 0.9, y1 - pair - 0.3, pair + aisle)) {
      if (seats >= want) break;
      for (const x of scanValues(x0 + 2.9, x1 - 3, pitch)) {
        if (seats >= want) break;
        if (tryAdd(entities, "bench", x, y, 2, W, D)) seats += 4;
        if (seats < want && tryAdd(entities, "bench", x, y + 1.6, 0, W, D)) seats += 4;
      }
    }
    if (!seats && y1 - y0 >= 2.2) {
      const y = (y0 + y1) / 2;
      for (const x of scanValues(x0 + 2.9, x1 - 3, pitch)) {
        if (seats >= want) break;
        if (tryAdd(entities, "bench", x, y, 0, W, D)) seats += 4;
      }
    }
  } else {
    for (const x of scanValues(x0 + 0.9, x1 - pair - 0.3, pair + aisle)) {
      if (seats >= want) break;
      for (const y of scanValues(y0 + 2.9, y1 - 3, pitch)) {
        if (seats >= want) break;
        if (tryAdd(entities, "bench", x, y, 1, W, D)) seats += 4;
        if (seats < want && tryAdd(entities, "bench", x + 1.6, y, 3, W, D)) seats += 4;
      }
    }
    if (!seats && x1 - x0 >= 2.2) {
      const x = (x0 + x1) / 2;
      for (const y of scanValues(y0 + 2.9, y1 - 3, pitch)) {
        if (seats >= want) break;
        if (tryAdd(entities, "bench", x, y, 1, W, D)) seats += 4;
      }
    }
  }
  return seats;
}

function packDesks(
  entities: Entity[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  want: number,
  option: OptionId,
  notes: string[],
  W: number,
  D: number,
  split = true,
): number {
  const aisle = plan.aisle;
  const openW = x1 - x0;
  const openD = y1 - y0;
  if (split && openW >= 14 && openD >= 3.2 && want > 0) {
    const spine = Math.max(1.5, aisle);
    const mid = (x0 + x1) / 2;
    const left = packDesks(entities, x0, y0, mid - spine / 2, y1, Math.ceil(want / 2), option, notes, W, D, false);
    const right = packDesks(entities, mid + spine / 2, y0, x1, y1, Math.floor(want / 2), option, notes, W, D, false);
    if (option !== "A") {
      tryAdd(entities, option === "C" ? "huddle" : "high", mid - spine / 2 - 1.4, y0 + 1.3, 0, W, D);
      tryAdd(entities, option === "C" ? "high" : "huddle", mid + spine / 2 + 1.4, y1 - 1.3, 0, W, D);
    }
    notes.push(`Kept a ${spine.toFixed(1)} m primary aisle from reception and packed desks in two neighbourhoods.`);
    return left + right;
  }
  if (openW < 2.2 || openD < 2.4 || want <= 0) {
    if (want > 0) notes.push(`${want} workstations did not fit in the open floor.`);
    return 0;
  }
  let benched = 0;
  if (plan.benches && Math.max(openW, openD) >= 6.4) {
    benched = packBenches(entities, x0, y0, x1, y1, want, W, D);
    want -= benched;
    if (want <= 0) return benched;
    if (openD > 6) y0 += 0.2;
  }
  const alongX = openW >= openD;
  const cluster = plan.cluster;
  const gap = plan.gap;
  const pitch = 1.4;
  const pair = 3;
  const span = alongX ? openW : openD;
  const depth = alongX ? openD : openW;
  const widthOf = (count: number) => count * pitch + (Math.ceil(count / cluster) - 1) * gap;
  const rows = Math.max(1, Math.floor((depth - 0.4 + aisle) / (pair + aisle)));
  let cols = Math.max(1, Math.ceil(want / (2 * rows)));
  while (cols > 1 && widthOf(cols) > span - 0.8) cols -= 1;
  if (widthOf(Math.max(cols, 1)) > span - 0.4) {
    notes.push(`0 of ${want} workstations fit with ${aisle.toFixed(1)} m aisles.`);
    return 0;
  }
  const rowPitch = rows > 1 ? Math.min((depth - pair - 0.4) / (rows - 1), plan.option === "A" ? pair + aisle : pair + aisle + (plan.option === "C" ? 0.8 : 0.45)) : 0;
  const used = pair + (rows - 1) * rowPitch;
  const startSpan = (alongX ? x0 : y0) + (span - widthOf(cols)) / 2 + (plan.reverseBand ? -0.28 : 0.28) + (plan.spineEast ? 0.16 : -0.16);
  const startDepth = (alongX ? y0 : x0) + (depth - used) / 2 + 0.75;
  let left = want;
  let placed = 0;
  for (let row = 0; row < rows; row += 1) {
    const mid = startDepth + row * rowPitch;
    for (let col = 0; col < cols; col += 1) {
      const offset = startSpan + col * pitch + Math.floor(col / cluster) * gap + 0.7;
      for (const side of [1, -1] as const) {
        if (left <= 0) break;
        left -= 1;
        const ok = alongX
          ? tryAdd(entities, "desk", offset, mid + side * 0.75, side > 0 ? 0 : 2, W, D)
          : tryAdd(entities, "desk", mid + side * 0.75, offset, side > 0 ? 1 : 3, W, D);
        if (ok) placed += 1;
      }
    }
    if (plan.option !== "A") {
      for (let col = cluster; col < cols; col += cluster) {
        const gapAt = startSpan + col * pitch + (Math.floor(col / cluster) - 0.5) * gap;
        if (alongX) tryAdd(entities, "plant", gapAt, mid, 0, W, D);
        else tryAdd(entities, "plant", mid, gapAt, 0, W, D);
      }
    }
  }
  if (placed + benched < want + benched) notes.push(`${placed + benched} of ${want + benched} workstations fit with ${aisle.toFixed(1)} m aisles.`);
  return placed + benched;
}

function placeBooths(entities: Entity[], brief: Brief, option: OptionId, spots: Array<[number, number]>, notes: string[], W: number, D: number) {
  let left = brief.booth + (plan.option === "C" ? 1 : plan.option === "A" ? 0 : 0);
  for (const [x, y] of spots) {
    if (left <= 0) break;
    if (tryAdd(entities, "booth", x, y, 0, W, D)) left -= 1;
  }
  if (left > 0) notes.push(`${left} phone booths did not fit beside reception.`);
}

function seatTarget() {
  return program.seats;
}

function layoutWide(brief: Brief, option: OptionId, floor: Floor, notes: string[]) {
  const entities: Entity[] = [];
  const { quiet, meet, amenity } = zoneDepths(floor);
  const cabins = cabinRooms();
  const sideSpan = floor.D - quiet - meet - amenity;
  const wrapCabins = plan.wrapRooms && cabins.length > 0 && sideSpan >= cabins.length * 2.9;
  const northRooms = wrapCabins ? fillBandProgram([...supportRooms(floor)], floor.W) : quietRooms(floor);
  const placedTop = placeBand(entities, ordered(northRooms), 0, quiet / 2, floor.W, quiet, true, "s", option, floor.W, floor.D);
  if (placedTop < northRooms.length) notes.push(`Only ${placedTop} quiet or support rooms fit along the ${round1(floor.W)} m wall.`);
  const meetY = floor.D - amenity - meet / 2;
  const y0 = floor.D - amenity;
  const side = round2(Math.min(5.2, Math.max(3.2, floor.W * 0.16)));
  const wrapEast = plan.spineEast;
  const meetOrigin = wrapCabins && !wrapEast ? side : 0;
  const meetSpan = wrapCabins ? floor.W - side : floor.W;
  const placedMeet = placeBand(entities, meetingBand(), meetOrigin, meetY, meetSpan, meet, true, "n", option, floor.W, floor.D);
  if (placedMeet < meetingRooms().length) notes.push(`Only ${placedMeet} visitor meeting rooms fit beside reception.`);
  if (wrapCabins) {
    placeBand(entities, ordered(cabins), quiet, wrapEast ? floor.W - side / 2 : side / 2, floor.D - quiet - meet - amenity, side, false, wrapEast ? "w" : "e", option, floor.W, floor.D);
  }
  placeBand(entities, amenityRooms(floor.W), 0, floor.D - amenity / 2, floor.W, amenity, true, "n", option, floor.W, floor.D);
  packDesks(
    entities,
    (wrapCabins && !wrapEast ? side : 0) + 0.4,
    quiet + 0.9,
    floor.W - (wrapCabins && wrapEast ? side : 0) - 0.4,
    floor.D - amenity - meet - 0.9,
    seatTarget(),
    option,
    notes,
    floor.W,
    floor.D,
  );
  placeBooths(
    entities,
    brief,
    option,
    [
      [1.1, quiet + 1.5],
      [floor.W - 1.1, quiet + 1.5],
      [floor.W / 2 - 2.4, y0 - meet - 1.4],
      [2.4, y0 - 1.4],
    ],
    notes,
    floor.W,
    floor.D,
  );
  notes.push("Zoned arrival and visitor meetings at the entry, open work in the middle, and quiet rooms deeper in the floor.");
  return entities;
}

function layoutDeep(brief: Brief, option: OptionId, floor: Floor, notes: string[]) {
  const entities: Entity[] = [];
  const side = round2(Math.min(6.6, Math.max(3.3, floor.W * 0.4 * plan.quietScale)));
  const amenity = round2(Math.min(5.0, Math.max(3.1, floor.D * 0.16 * plan.amenityScale)));
  const stack = fillBandProgram(
    [
      ...cabinRooms(),
      ...supportRooms(floor),
      ...meetingBand(),
      { k: "pantry", name: "Pantry", min: 3.2, target: round2(Math.min(5.4, Math.max(3.6, floor.D * 0.14))), wall: "solid" },
    ],
    floor.D - amenity,
  );
  const east = plan.spineEast;
  const placed = placeBand(entities, ordered(stack), 0, east ? floor.W - side / 2 : side / 2, floor.D - amenity, side, false, east ? "w" : "e", option, floor.W, floor.D);
  if (placed < stack.length) notes.push(`Only ${placed} rooms fit along the ${round1(floor.D)} m spine.`);
  notes.push("Zoned reception at the entry, meetings and pantry toward arrival, and cabins deeper along the spine.");
  placeBand(
    entities,
    [
      { k: "reception", name: "Reception", min: 4, target: Math.max(4.2, floor.W * 0.55), wall: "open" },
      { k: "lounge", name: "Lounge", min: 3.2, target: Math.max(3.4, floor.W * 0.4), wall: "open" },
    ],
    0,
    floor.D - amenity / 2,
    floor.W,
    amenity,
    true,
    "n",
    option,
    floor.W,
    floor.D,
  );
  packDesks(
    entities,
    east ? 0.4 : side + 1.2,
    0.4,
    east ? floor.W - side - 1.2 : floor.W - 0.4,
    floor.D - amenity - 1.2,
    seatTarget(),
    option,
    notes,
    floor.W,
    floor.D,
  );
  placeBooths(
    entities,
    brief,
    option,
    east ? [[floor.W - side - 1.5, 1.2], [1.1, 1.2], [floor.W - side - 1.5, floor.D - amenity - 1.5]] : [[side + 1.5, 1.2], [side + 1.5, floor.D - amenity - 1.5], [floor.W - 1.1, 1.2]],
    notes,
    floor.W,
    floor.D,
  );
  return entities;
}

function squareZones(floor: Floor) {
  const zones = zoneDepths(floor);
  const need = cabinRooms().length * 2.9;
  let quiet = zones.quiet;
  let amenity = zones.amenity;
  const meet = zones.meet;
  while (floor.D - quiet - meet - amenity < need && (quiet > 3.2 || amenity > 3.2)) {
    if (amenity > 3.2) amenity = round2(amenity - 0.1);
    else quiet = round2(quiet - 0.1);
  }
  return { quiet, meet, amenity };
}

function layoutSquare(brief: Brief, option: OptionId, floor: Floor, notes: string[]) {
  const entities: Entity[] = [];
  const { quiet, meet, amenity } = squareZones(floor);
  const side = round2(Math.min(5.6, Math.max(3.2, floor.W * 0.24)));
  placeBand(entities, fillBandProgram([...supportRooms(floor)], floor.W), 0, quiet / 2, floor.W, quiet, true, "s", option, floor.W, floor.D);
  const cabins = cabinRooms();
  const east = plan.spineEast;
  const meetOrigin = cabins.length && !east ? side : 0;
  const meetSpan = cabins.length ? floor.W - side : floor.W;
  const meetings = meetingBand();
  const placedMeet = placeBand(entities, meetings, meetOrigin, floor.D - amenity - meet / 2, meetSpan, meet, true, "n", option, floor.W, floor.D);
  if (placedMeet < meetings.length) notes.push(`Only ${placedMeet} visitor meeting rooms fit beside reception.`);
  if (cabins.length) {
    const placed = placeBand(entities, ordered(cabins), quiet, east ? floor.W - side / 2 : side / 2, floor.D - quiet - meet - amenity, side, false, east ? "w" : "e", option, floor.W, floor.D);
    if (placed < cabins.length) notes.push(`Only ${placed} cabins fit on the side wall.`);
  }
  placeBand(entities, amenityRooms(floor.W), 0, floor.D - amenity / 2, floor.W, amenity, true, "n", option, floor.W, floor.D);
  packDesks(
    entities,
    (cabins.length && !east ? side : 0) + 1.2,
    quiet + 1.2,
    floor.W - (cabins.length && east ? side : 0) - 0.4,
    floor.D - amenity - meet - 1.2,
    seatTarget(),
    option,
    notes,
    floor.W,
    floor.D,
  );
  placeBooths(entities, brief, option, east ? [[1.2, quiet + 1.6], [1.2, floor.D - amenity - 1.5]] : [[floor.W - 1.2, quiet + 1.6], [floor.W - 1.2, floor.D - amenity - 1.5]], notes, floor.W, floor.D);
  notes.push("Zoned arrival at the entry, visitor meetings beside reception, and cabins on the quieter side wall.");
  return entities;
}

function layoutCompact(brief: Brief, option: OptionId, floor: Floor, notes: string[]) {
  const entities: Entity[] = [];
  const amenity = round2(Math.min(plan.option === "C" ? 3.4 : 3.1, Math.max(2.6, floor.D * (plan.option === "C" ? 0.3 : 0.26))));
  const room = round2(Math.min(3.4, Math.max(2.6, Math.min(floor.W, floor.D) * 0.27)));
  const canEnclose = room + amenity + 3.6 < floor.D;
  const top: BandRoom[] = [];
  if (canEnclose && program.meetings[0] && floor.W >= 7.2) {
    const meeting = program.meetings[0];
    top.push({ k: meeting.k, name: meeting.name, min: meeting.min, target: Math.min(meeting.target, floor.W * 0.48), wall: "glass" });
  }
  if (canEnclose && program.cabins && floor.W >= 10.2) top.push({ k: "cabin", name: "Cabin 1", min: 2.8, target: Math.min(program.cabinTarget, floor.W * 0.34), wall: "glass" });
  if (canEnclose && program.focus && floor.W >= 11) top.push({ k: "focus", name: "Focus room", min: 2.4, target: 2.6, wall: "glass" });
  if (top.length) placeBand(entities, ordered(top), 0, room / 2, floor.W, room, true, "s", option, floor.W, floor.D);
  else notes.push("The compact floor kept collaboration open because the plate cannot hold extra enclosed rooms.");
  const amenities: BandRoom[] = [{ k: "reception", name: "Reception", min: 3.4, target: Math.max(3.4, floor.W * 0.4 * plan.arrivalBias), wall: "open" }];
  if (floor.W >= 12 || plan.option === "C") amenities.push({ k: "lounge", name: "Lounge", min: 3, target: Math.max(3, floor.W * (plan.option === "C" ? 0.3 : 0.26) * plan.arrivalBias), wall: "open" });
  amenities.push({ k: "pantry", name: "Pantry", min: 2.8, target: Math.max(2.8, floor.W * 0.32), wall: "solid" });
  placeBand(entities, plan.arrivalBias >= 1.12 && amenities.length === 3 ? [amenities[1], amenities[0], amenities[2]] : amenities, 0, floor.D - amenity / 2, floor.W, amenity, true, "n", option, floor.W, floor.D);
  const topUsed = top.length ? room : 0;
  packDesks(entities, 0.35, topUsed + 1.05, floor.W - 0.35, floor.D - amenity - 1.05, seatTarget(), option, notes, floor.W, floor.D);
  if (brief.booth) placeBooths(entities, brief, option, [[floor.W - 1, topUsed + 1.3]], notes, floor.W, floor.D);
  return entities;
}

function layoutCampus(brief: Brief, option: OptionId, floor: Floor, notes: string[]) {
  const entities: Entity[] = [];
  const { quiet, meet, amenity } = zoneDepths(floor);
  const cabins = cabinRooms();
  const side = round2(Math.min(5.4, Math.max(3.2, floor.W * 0.12)));
  const sideSpan = floor.D - quiet - meet - amenity;
  const wrapCabins = plan.wrapRooms && cabins.length > 0 && sideSpan >= cabins.length * 2.9;
  const east = plan.spineEast;
  placeBand(
    entities,
    wrapCabins ? fillBandProgram([...supportRooms(floor)], floor.W) : quietRooms(floor),
    0,
    quiet / 2,
    floor.W,
    quiet,
    true,
    "s",
    option,
    floor.W,
    floor.D,
  );
  const meetOrigin = wrapCabins && !east ? side : 0;
  const meetSpan = wrapCabins ? floor.W - side : floor.W;
  placeBand(entities, meetingBand(), meetOrigin, floor.D - amenity - meet / 2, meetSpan, meet, true, "n", option, floor.W, floor.D);
  if (wrapCabins) {
    placeBand(entities, ordered(cabins), quiet, east ? floor.W - side / 2 : side / 2, sideSpan, side, false, east ? "w" : "e", option, floor.W, floor.D);
  }
  placeBand(entities, amenityRooms(floor.W), 0, floor.D - amenity / 2, floor.W, amenity, true, "n", option, floor.W, floor.D);
  const want = seatTarget();
  const split = plan.campusSplit === "cross" ? false : floor.W >= floor.D;
  const midGap = plan.scheme === "Social court" ? 2.4 : plan.scheme === "Team clusters" ? 2.1 : 1.8;
  const share = plan.scheme === "Team clusters" ? 0.5 : plan.scheme === "Arrival gallery" ? 0.46 : plan.reverseBand ? 0.42 : 0.58;
  const firstShare = Math.max(4, Math.round(want * share));
  const secondShare = want - firstShare;
  const x0 = (wrapCabins && !east ? side : 0) + 0.4;
  const x1 = floor.W - (wrapCabins && east ? side : 0) - 0.4;
  if (split) {
    const half = (x1 - x0 - midGap) / 2;
    packDesks(entities, x0, quiet + 1.2, x0 + half, floor.D - amenity - meet - 1.2, firstShare, option, notes, floor.W, floor.D);
    packDesks(entities, x0 + half + midGap, quiet + 1.2, x1, floor.D - amenity - meet - 1.2, secondShare, option, notes, floor.W, floor.D);
  } else {
    const half = (floor.D - quiet - meet - amenity - midGap) / 2;
    packDesks(entities, x0, quiet + 1.2, x1, quiet + 1.2 + half, firstShare, option, notes, floor.W, floor.D);
    packDesks(entities, x0, quiet + 1.2 + half + midGap, x1, floor.D - amenity - meet - 1.2, secondShare, option, notes, floor.W, floor.D);
  }
  notes.push(
    wrapCabins
      ? "Zoned a campus arrival court, visitor meetings beside reception, and cabins on a side spine."
      : "Zoned a campus arrival court, visitor meetings beside reception, and quieter team rooms on the far wall.",
  );
  placeBooths(
    entities,
    brief,
    option,
    [
      [1.1, quiet + 1.5],
      [floor.W - 1.1, quiet + 1.5],
      [floor.W / 2 - 2.4, (quiet + floor.D - amenity - meet) / 2],
    ],
    notes,
    floor.W,
    floor.D,
  );
  return entities;
}

function markBox(blocked: Uint8Array, nx: number, ny: number, cell: number, box: { x: number; y: number; w: number; d: number }, pad: number) {
  const x0 = Math.max(0, Math.floor((box.x - pad) / cell));
  const y0 = Math.max(0, Math.floor((box.y - pad) / cell));
  const x1 = Math.min(nx, Math.ceil((box.x + box.w + pad) / cell));
  const y1 = Math.min(ny, Math.ceil((box.y + box.d + pad) / cell));
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) blocked[y * nx + x] = 1;
  }
}

function boxFree(blocked: Uint8Array, nx: number, ny: number, cell: number, box: { x: number; y: number; w: number; d: number }) {
  const x0 = Math.floor(box.x / cell);
  const y0 = Math.floor(box.y / cell);
  const x1 = Math.ceil((box.x + box.w) / cell);
  const y1 = Math.ceil((box.y + box.d) / cell);
  if (x0 < 0 || y0 < 0 || x1 > nx || y1 > ny) return false;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) if (blocked[y * nx + x]) return false;
  }
  return true;
}

function packLeftovers(entities: Entity[], brief: Brief, option: OptionId, floor: Floor, notes: string[]) {
  const cell = 0.1;
  const nx = Math.ceil(floor.W / cell);
  const ny = Math.ceil(floor.D / cell);
  const blocked = new Uint8Array(nx * ny);
  const refresh = () => {
    blocked.fill(0);
    for (const entity of entities) {
      if (isRoom(entity)) {
        markBox(blocked, nx, ny, cell, rect(entity), 0.08);
        if (entity.wall !== "open") {
          const door = doorAt(entity);
          markBox(blocked, nx, ny, cell, { x: door.x - 0.7, y: door.y - 0.7, w: 1.4, d: 1.4 }, 0);
        }
      } else {
        markBox(blocked, nx, ny, cell, rect(entity), 0.08);
      }
    }
    const reception = entities.find((entity) => entity.k === "reception");
    if (reception) {
      const spine = Math.max(1.5, plan.aisle);
      markBox(blocked, nx, ny, cell, { x: floor.W / 2 - spine / 2, y: 0.3, w: spine, d: Math.max(1, reception.y - (reception.d ?? 4) / 2 - 0.3) }, 0);
    }
  };
  refresh();
  const want = seatTarget();
  const seatCount = () => entities.reduce((sum, entity) => sum + (entity.k === "desk" ? 1 : entity.k === "bench" ? 4 : 0), 0);
  let desks = seatCount();
  const trySpot = (kind: FurnitureKind, rotation: number) => {
    const spec = FURNITURE[kind];
    const w = rotation & 1 ? spec.d : spec.w;
    const d = rotation & 1 ? spec.w : spec.d;
    for (const y of scanValues(0.2, floor.D - d - 0.2, 0.2)) {
      for (const x of scanValues(0.2, floor.W - w - 0.2, 0.2)) {
        const box = { x, y, w, d };
        if (!boxFree(blocked, nx, ny, cell, box)) continue;
        if (!tryAdd(entities, kind, x + w / 2, y + d / 2, rotation, floor.W, floor.D)) continue;
        refresh();
        return true;
      }
    }
    return false;
  };
  if (plan.benches) {
    while (desks + 4 <= want && trySpot("bench", floor.W >= floor.D ? 0 : 1)) desks = seatCount();
  }
  while (desks < want && trySpot("desk", floor.W >= floor.D ? 0 : 1)) desks = seatCount();
  const fillers: Array<[FurnitureKind, number]> =
    plan.option === "A"
      ? [
          ["locker", 0],
          ["printer", 0],
          ["plant", 0],
        ]
      : plan.option === "C"
        ? [
            ["huddle", 0],
            ["high", 0],
            ["sofa", 0],
            ["plant", 0],
          ]
        : [
            ["huddle", 0],
            ["locker", 0],
            ["printer", 0],
            ["plant", 0],
          ];
  const budget = Math.min(72, Math.max(3, Math.round(floor.area / (plan.option === "C" ? 20 : plan.option === "A" ? 26 : 24))));
  let filled = 0;
  for (const [kind, rotation] of fillers) {
    const limit = kind === "plant" ? Math.max(2, Math.round(budget * 0.6)) : kind === "huddle" || kind === "high" ? Math.max(1, Math.round(budget / 4)) : Math.max(1, Math.round(budget / 5));
    for (let i = 0; i < limit && filled < budget; i += 1) {
      if (!trySpot(kind, rotation)) break;
      filled += 1;
    }
  }
  if (filled) notes.push(`Packed ${filled} leftover pieces into unused open-floor strips.`);
}

function drawnSeats(entities: Entity[]) {
  return entities.reduce((sum, entity) => sum + (entity.k === "desk" ? 1 : entity.k === "bench" ? 4 : 0), 0);
}

function reconcileNotes(notes: string[], entities: Entity[]) {
  const seats = drawnSeats(entities);
  const rooms = entities.filter(isRoom);
  const meetings = rooms.filter((room) => room.k === "meeting" || room.k === "board").length;
  const cabins = rooms.filter((room) => room.k === "cabin").length;
  const keptAisle = notes.some((note) => note.includes("two neighbourhoods")) ? Math.max(1.5, plan.aisle) : plan.aisle;
  const filled = seats >= program.seats;
  const next = notes
    .filter((note) => !(filled && (note.includes("workstations fit") || note.includes("workstations did not fit"))))
    .map((note) =>
      note
        .replace(/a \d\.\d m primary aisle/g, `a ${keptAisle.toFixed(1)} m primary aisle`)
        .replace(/Kept a \d\.\d m primary aisle/g, `Kept a ${keptAisle.toFixed(1)} m primary aisle`),
    );
  next.push(`The drawn plan places ${seats} seats, ${meetings} meeting rooms, and ${cabins} cabins.`);
  notes.length = 0;
  notes.push(...next);
}

export function layoutFromBrief(brief: Brief, option: OptionId, variation = 0): LayoutDoc {
  const floor = analyzeFloor(brief.W, brief.D);
  plan = strategyFor(option, floor, variation);
  program = architectProgram(brief, floor, option);
  plan.aisle = program.aisle;
  plan.benches = program.benches;
  const notes: string[] = [`Architect scheme: ${plan.architect} · ${plan.scheme}.`, plan.intent, ...conceptNotes(brief, floor, option), topologyNote(floor)];
  const entities =
    floor.topology === "compact"
      ? layoutCompact(brief, option, floor, notes)
      : floor.topology === "deep"
        ? layoutDeep(brief, option, floor, notes)
        : floor.topology === "square"
          ? layoutSquare(brief, option, floor, notes)
          : floor.topology === "campus"
            ? layoutCampus(brief, option, floor, notes)
            : layoutWide(brief, option, floor, notes);
  notes.push(
    option === "A"
      ? "Efficient concept: bench neighbourhoods, compact arrival, and fewer enclosed cabins."
      : option === "C"
        ? "Premium concept: hospitality arrival, larger lounge, boardroom, and wider aisles."
        : "Balanced concept: assigned desks, mixed meetings, and focus rooms around the brief.",
  );
  packLeftovers(entities, brief, option, floor, notes);
  reconcileNotes(notes, entities);
  return {
    W: brief.W,
    D: brief.D,
    ents: entities,
    fin: option === "A" ? "essential" : option === "C" ? "premium" : "signature",
    notes,
  };
}

export function generateOptions(brief: Brief, variation = 0) {
  resetIds(1);
  return {
    A: layoutFromBrief(brief, "A", variation),
    B: layoutFromBrief(brief, "B", variation),
    C: layoutFromBrief(brief, "C", variation),
  };
}

export function hasPlanGeometry(doc: LayoutDoc) {
  return doc.notes.some((note) => note.startsWith("Converted from")) || doc.ents.some((entity) => entity.k === "psolid" || entity.k === "pglass");
}

function briefForOption(brief: Brief): Brief {
  return {
    ...brief,
    ws: seatTarget(),
    booth: program.booths,
  };
}

export function layoutFromPlan(brief: Brief, option: OptionId, doc: LayoutDoc, variation = 0): LayoutDoc {
  const floor = analyzeFloor(doc.W, doc.D);
  plan = strategyFor(option, floor, variation);
  program = architectProgram({ ...brief, W: doc.W, D: doc.D }, floor, option);
  plan.aisle = program.aisle;
  plan.benches = program.benches;
  const structure = doc.ents.filter((entity) => isRoom(entity) || furnitureSpec(entity)?.part);
  if (!structure.some(isRoom)) return layoutFromBrief({ ...brief, W: doc.W, D: doc.D }, option, variation);
  const optionBrief = briefForOption({ ...brief, W: doc.W, D: doc.D });
  const furnished = nameAndFurnish(structure, doc.W, doc.D, optionBrief, option, variation);
  const source = doc.notes.find((note) => note.startsWith("Converted from")) ?? `Converted from the uploaded floor plan.`;
  const notes = [source, `Architect scheme: ${plan.architect} · ${plan.scheme}.`, plan.intent, ...conceptNotes({ ...brief, W: doc.W, D: doc.D }, floor, option), `${plan.name} strategy kept the uploaded rooms and walls, then named and furnished them from the brief.`];
  packLeftovers(furnished.entities, optionBrief, option, floor, notes);
  reconcileNotes(notes, furnished.entities);
  return {
    W: doc.W,
    D: doc.D,
    ents: furnished.entities,
    fin: option === "A" ? "essential" : option === "C" ? "premium" : "signature",
    notes,
  };
}

export function generateOptionsFromPlan(brief: Brief, doc: LayoutDoc, variation = 0) {
  rememberIds(doc.ents.map((entity) => entity.id));
  return {
    A: layoutFromPlan(brief, "A", doc, variation),
    B: layoutFromPlan(brief, "B", doc, variation),
    C: layoutFromPlan(brief, "C", doc, variation),
  };
}

export function makeLibraryItem(kind: Entity["k"], x: number, y: number): Entity {
  if (kind in ROOMS) {
    const room = ROOMS[kind as keyof typeof ROOMS];
    return { id: nextEntityId(), k: kind, x, y, r: 0, w: room.w, d: room.d, door: "s", wall: room.wall, name: room.n };
  }
  return { id: nextEntityId(), k: kind, x, y, r: 0 };
}
