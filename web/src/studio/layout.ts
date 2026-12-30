import { alloc, aisleOf, band, circ, clearanceOf, facilityKit, facilityNum, facilityOn, facilityWall, frontZone, isCompact, orderByAdjacency, roomWidth, STRATEGY, stratBool, stratNum, topo, triggered } from "@/knowledge/rules";
import { kbChanged, kbList, kbStr, knowledgeRevision } from "@/knowledge/runtime";
import { FURNITURE, furnitureSpec, isRoom, ROOMS, round1 } from "./catalog";
import { nameAndFurnish } from "./furnishPlan";
import { doorAt, hit, inside, rect } from "./geometry";
import { nextEntityId, rememberIds, resetIds } from "./ids";
import { architectFor, schemeLabel, type ArchitectScheme } from "./architects";
import { architectProgram, conceptNotes, type ArchitectProgram } from "./program";
import { blockedBy, doorLane, exitApproach, fixedZones, freeSpans, roomLanes } from "./reserve";
import { designReview, tidyFurniture } from "./review";
import type { Brief, DoorSide, Entity, FinishId, FurnitureKind, LayoutDoc, LayoutLimits, OptionId, Rect, RoomKind, WallKind } from "./types";

const round2 = (value: number) => Math.round(value * 100) / 100;
let arrange = { mirror: false, reverse: false };

type Topology = "compact" | "wide" | "deep" | "square" | "campus";

type Floor = {
  W: number;
  D: number;
  area: number;
  topology: Topology;
};

type Strategy = {
  option: OptionId;
  name: "Optimized" | "Balanced" | "Premium";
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
  campusGap: number;
  campusShare: number;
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
  campusGap: 1.8,
  campusShare: 0,
};

let program: ArchitectProgram = architectProgram({ W: 30, D: 18, ws: 60, meet: 3, cab: 3, booth: 3, budget: 16_000_000, density: 140 }, { W: 30, D: 18, area: 540 }, "B");

let limits: LayoutLimits | undefined;
let fixed: Rect[] = [];
let lanes: Rect[] = [];
let assumed: Array<{ x: number; y: number; width: number }> = [];

function assumeExit(x: number, y: number) {
  if (!limits || limits.exits.length || assumed.some((exit) => Math.hypot(exit.x - x, exit.y - y) < 1)) return;
  assumed.push({ x: round2(x), y: round2(y), width: limits.exitWidth });
}

const reserving = () => Boolean(limits?.reserve);
const lane = () => (limits ? limits.corridor + 0.1 : 0);

function facade() {
  return Math.max(0.7, circ("wall_offset"), limits?.facade ?? 0);
}

function edge(fallback: number) {
  return reserving() ? Math.max(fallback, lane(), facade()) : Math.max(fallback, facade());
}

function strategyFor(option: OptionId, floor: Floor, variation: number): Strategy {
  const strategy = plannedStrategy(option, floor, variation);
  const next = {
    ...strategy,
    spineEast: arrange.mirror ? !strategy.spineEast : strategy.spineEast,
    reverseBand: arrange.reverse ? !strategy.reverseBand : strategy.reverseBand,
  };
  if (!limits) return next;
  return {
    ...next,
    aisle: Math.max(next.aisle, limits.aisle),
    gap: Math.max(next.gap, limits.aisle),
    campusGap: Math.max(next.campusGap, limits.corridor),
  };
}

function plannedStrategy(option: OptionId, floor: Floor, variation: number): Strategy {
  const architect: ArchitectScheme = architectFor(option, variation);
  const wideLike = floor.topology === "wide" || floor.topology === "square" || floor.topology === "campus";
  const name = option === "A" ? "Optimized" : option === "C" ? "Premium" : "Balanced";
  return {
    option,
    name,
    variation,
    seatFactor: option === "A" ? 1.12 : option === "C" ? 0.78 : 1,
    aisle: aisleOf(option),
    cluster: Math.max(stratNum(option, "cluster_min"), architect.cluster + stratNum(option, "cluster_delta")),
    gap: Math.max(stratNum(option, "gap_min"), round2(architect.gap + stratNum(option, "gap_delta"))),
    benches: stratBool(option, "benches") && floor.area >= stratNum(option, "benches_from"),
    extraMeet: option === "C" ? 1 : 0,
    wrapRooms: architect.wrap || floor.topology === "square" || (option === "C" && wideLike),
    spineEast: architect.spineEast,
    reverseBand: architect.reverseBand,
    loungeShare: option === "A" ? 0.2 : option === "C" ? 0.32 : 0.24,
    fillCollab: stratBool(option, "collaboration_fill"),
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
    campusGap: architect.campusGap,
    campusShare: architect.campusShare,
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

function ordered(items: BandRoom[]) {
  return orderByAdjacency(items);
}

function meetingBand() {
  const rooms = meetingRooms();
  if (plan.meetingLead === "program") return orderByAdjacency(rooms, false);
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
  const edge = Math.max(0.7, circ("wall_offset"), limits?.facade ?? 0);
  if (box.x < edge || box.y < edge || box.x + box.w > W - edge || box.y + box.d > D - edge) return false;
  const strict = reserving();
  if (host && !inside(box, rect(host), strict ? 0.03 : 0.1)) return false;
  if (strict) {
    if (blockedBy(limits!.core, box)) return false;
    if ((!host || host.wall === "open") && (blockedBy(fixed, box) || blockedBy(lanes, box))) return false;
  }
  return !entities.some((entity) => {
    if (host && entity.id === host.id) return false;
    if (isRoom(entity) && entity.wall === "open") return false;
    if (isRoom(entity)) return hit(box, rect(entity), strict ? 0.02 : 0.04);
    return hit(box, rect(entity), strict ? 0.02 : 0.06);
  });
}

function tryAdd(entities: Entity[], kind: FurnitureKind, x: number, y: number, rotation: number, W: number, D: number, host?: Entity) {
  if (!canPlace(entities, kind, x, y, rotation, W, D, host)) return false;
  add(entities, kind, x, y, rotation);
  return true;
}

export function analyzeFloor(W: number, D: number): Floor {
  const area = W * D;
  const ratio = W / Math.max(D, 0.01);
  let topology: Topology = "wide";
  if (isCompact(W, D)) topology = "compact";
  else if (area >= topo("campus_area") || Math.max(W, D) >= topo("campus_long")) topology = "campus";
  else if (ratio >= topo("wide_ratio")) topology = "wide";
  else if (ratio <= topo("deep_ratio")) topology = "deep";
  else topology = "square";
  return { W, D, area, topology };
}

function nbcNote() {
  if (!limits) return "";
  const toilet = limits.accessibleToilet ? `, accessible toilet ${limits.accessibleToilet.w.toFixed(2)} × ${limits.accessibleToilet.d.toFixed(2)} m` : "";
  return `Planned with ${limits.exitCount} exits, ${limits.travel.toFixed(1)} m travel, ${limits.deadEnd.toFixed(1)} m dead-end, ${limits.corridor.toFixed(1)} m escape corridors, ${limits.door.toFixed(2)} m doors, ${limits.aisle.toFixed(2)} m aisles, cabins of at least ${limits.roomArea.toFixed(1)} m², and a pantry of at least ${limits.pantryArea.toFixed(1)} m²${toilet}.`;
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
  if (limits?.toiletArea && room.k === "wc") return room.name === ACCESSIBLE_WC ? -2 : -1;
  return room.k === "other" ? 3 : facilityNum(room.k, "priority");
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

function furnishKit(entities: Entity[], room: Entity & { k: RoomKind }, W: number, D: number) {
  const box = rect(room);
  const kit = facilityKit(room.k);
  kit.forEach((kind, index) => {
    const spec = FURNITURE[kind];
    const clear = clearanceOf(kind);
    const spots: Array<[number, number, number]> = [];
    if (index === 0) spots.push([room.x, room.y, 0], [room.x, room.y, 1]);
    const insetX = spec.w / 2 + Math.max(0.15, clear.side * 0.5);
    const insetY = spec.d / 2 + Math.max(0.15, clear.back * 0.5);
    for (let y = box.y + insetY; y <= box.y + box.d - insetY + 0.001; y += 0.3) {
      for (let x = box.x + insetX; x <= box.x + box.w - insetX + 0.001; x += 0.3) spots.push([x, y, 0]);
    }
    for (const [x, y, r] of spots) if (tryAdd(entities, kind, x, y, r, W, D, room)) break;
  });
}

function furnishRoom(entities: Entity[], room: Entity, option: OptionId, W: number, D: number) {
  const w = room.w ?? 4;
  const d = room.d ?? 4;
  if (isRoom(room) && (room.k === "training" || kbChanged("facilities", room.k, "kit"))) {
    furnishKit(entities, room, W, D);
    return;
  }
  if (room.k === "meeting" || room.k === "board") {
    tryAdd(entities, w >= 4.4 && d >= 3.4 ? "meet8" : "meet4", room.x, room.y + 0.08, 0, W, D, room);
    if (Math.min(w, d) >= 3.2) tryAdd(entities, "display", room.x, room.y - d / 2 + 0.18, 0, W, D, room);
  } else if (room.k === "cabin") {
    tryAdd(entities, "exec", room.x, room.y + 0.05, 0, W, D, room);
    if (w > 3.2 && d > 3.2) tryAdd(entities, "plant", room.x + w / 2 - 0.45, room.y - d / 2 + 0.45, 0, W, D, room);
  } else if (room.k === "pantry") {
    tryAdd(entities, "counter", room.x, room.y + Math.min(d / 2 - 0.5, d / 2 - 0.4), 2, W, D, room);
    if (d >= 3.3) {
      const tables = w > 5.2 ? 2 : 1;
      for (let i = 0; i < tables; i += 1) tryAdd(entities, "cafe", room.x - w / 2 + ((i + 0.5) * w) / tables, room.y - 0.1, 0, W, D, room);
    }
  } else if (room.k === "reception") {
    const desk = FURNITURE.recep;
    const approach = clearanceOf("recep").front;
    const deskY = Math.max(room.y - d / 2 + desk.d / 2, Math.min(room.y - 0.1, room.y + d / 2 - desk.d / 2 - approach));
    tryAdd(entities, "recep", room.x, deskY, 0, W, D, room);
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
  } else if (limits && room.k === "wc") {
    return;
  } else if (room.k === "wc" || room.k === "storeroom") {
    tryAdd(entities, "store", room.x, room.y, 0, W, D, room);
  }
  if (option === "C" && (room.k === "meeting" || room.k === "lounge") && w > 4) {
    tryAdd(entities, "plant", room.x - w / 2 + 0.45, room.y + d / 2 - 0.45, 0, W, D, room);
  }
}

export const ACCESSIBLE_WC = "Accessible WC";

function accessibleRoom(): BandRoom[] {
  const size = limits?.accessibleToilet;
  if (!size || !limits?.toiletArea) return [];
  const side = round2(Math.min(size.w, size.d));
  return [{ k: "wc", name: ACCESSIBLE_WC, min: side, target: side, max: side, wall: "solid" }];
}

/** Keeps a door clear of the room corners and centres it on long walls. */
function doorSpot(span: number, width: number) {
  if (span > 6) return 0.5;
  const margin = Math.min(0.5, (width / 2 + 0.15) / Math.max(span, 0.1));
  return round2(Math.min(0.8, 1 - margin));
}

function doorway(room: Entity): Rect {
  const door = doorAt(room);
  const width = room.dw ?? 0.9;
  const reach = 0.7;
  return door.h
    ? { x: door.x - width / 2, y: room.door === "s" ? door.y - reach : door.y, w: width, d: reach }
    : { x: room.door === "e" ? door.x - reach : door.x, y: door.y - width / 2, w: reach, d: width };
}

/** Moves a door along its wall to avoid furniture, or removes what still blocks it. */
function clearDoorway(entities: Entity[], room: Entity, from: number) {
  const inside = entities.slice(from).map(rect);
  const start = room.dp ?? 0.8;
  const span = room.door === "s" || room.door === "n" ? room.w ?? 4 : room.d ?? 4;
  const margin = Math.min(0.5, ((room.dw ?? 0.9) / 2 + 0.15) / span);
  const spots = [start, round2(1 - start), 0.5, round2(margin), round2(1 - margin)].filter((spot) => spot >= margin - 0.01 && spot <= 1 - margin + 0.01);
  const free = spots.find((spot) => {
    room.dp = spot;
    const zone = doorway(room);
    return !inside.some((box) => hit(box, zone, 0.02));
  });
  if (free !== undefined) return;
  room.dp = start;
  const zone = doorway(room);
  for (let index = entities.length - 1; index >= from; index -= 1) {
    if (hit(rect(entities[index]), zone, 0.02)) entities.splice(index, 1);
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
  if (!reserving()) return placeRun(entities, rooms, origin, cross, span, depth, alongX, door, option, W, D);
  const spans = freeSpans(origin, span, cross, depth, alongX, [...fixed, ...lanes]);
  if (spans.length === 1 && Math.abs(spans[0][1] - spans[0][0] - span) < 0.01) return placeRun(entities, rooms, origin, cross, span, depth, alongX, door, option, W, D);
  const total = spans.reduce((sum, [a, b]) => sum + b - a, 0);
  const queue = [...rooms].sort((a, b) => roomRank(a) - roomRank(b));
  const groups = spans.map(() => [] as BandRoom[]);
  const used = spans.map(() => 0);
  const exits = limits!.exits.length ? limits!.exits : assumed;
  const front = cross + (door === "s" || door === "e" ? depth / 2 : -depth / 2);
  const toExit = (at: number) => {
    const [x, y] = alongX ? [at, front] : [front, at];
    return Math.min(...exits.map((exit) => Math.abs(exit.x - x) + Math.abs(exit.y - y)), Infinity);
  };
  const load = (i: number) => used[i] / (spans[i][1] - spans[i][0]);
  const near = (i: number) => Math.min(toExit(spans[i][0]), toExit(spans[i][1])) + used[i];
  for (const room of queue) {
    let best = -1;
    for (let i = 0; i < spans.length; i += 1) {
      const left = spans[i][1] - spans[i][0] - used[i];
      const score = room.k === "cabin" && exits.length ? near : load;
      if (left >= room.min && (best < 0 || score(i) < score(best))) best = i;
    }
    if (best < 0 || total <= 0) continue;
    groups[best].push(room);
    used[best] += room.min;
  }
  return spans.reduce((count, [a, b], i) => {
    const group = rooms.filter((room) => groups[i].includes(room));
    return count + (group.length ? placeRun(entities, group, a, cross, b - a, depth, alongX, door, option, W, D) : 0);
  }, 0);
}

function placeRun(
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
  const bound = limits;
  const allowed = rooms.filter((room) => (bound && room.k === "wc" && bound.toiletArea > 0) || (facilityOn(room.k) && triggered(room.k, program.seats, plan.area, true)));
  const sized = bound
    ? allowed.map((room) => {
        const floorMin = Math.max(bound.roomMin, bound.roomArea / Math.max(depth, 0.1));
        const toilet = bound.accessibleToilet;
        const access = room.name === ACCESSIBLE_WC && toilet
          ? (depth >= Math.max(toilet.w, toilet.d) ? Math.min(toilet.w, toilet.d) : Math.max(toilet.w, toilet.d)) + 0.05
          : 0;
        const need = access || (room.k === "wc" && room.name !== ACCESSIBLE_WC ? Math.min(span * (reserving() ? 0.6 : 0.45), Math.max(bound.toiletMin, bound.toiletArea) / Math.max(depth, 0.1) + 0.02) : 0);
        const pantry = room.k === "pantry" ? Math.max(bound.pantryWidth, bound.pantryArea / Math.max(depth, 0.1)) : 0;
        const min = round2(Math.max(room.min, floorMin, need, pantry));
        const target = Math.max(room.target, min);
        const cap = reserving() ? round2(Math.max(target * 1.6, 7)) : undefined;
        const max = room.max ? Math.max(room.max, target) : cap;
        return { ...room, min, target, ...(max ? { max } : {}) };
      })
    : allowed;
  const fitted = allocate(span, sized);
  let placed = plan.reverseBand ? [...fitted].reverse() : fitted;
  if (reserving() && placed.some((room) => room.k === "cabin")) {
    const exits = limits!.exits.length ? limits!.exits : assumed;
    const front = cross + (door === "s" || door === "e" ? depth / 2 : -depth / 2);
    const toExit = (at: number) => {
      const [x, y] = alongX ? [at, front] : [front, at];
      return Math.min(...exits.map((exit) => Math.abs(exit.x - x) + Math.abs(exit.y - y)));
    };
    if (exits.length) {
      const cabins = placed.filter((room) => room.k === "cabin");
      const rest = placed.filter((room) => room.k !== "cabin");
      const head = toExit(origin);
      const tail = toExit(origin + span);
      if (head <= limits!.cabinTravel && tail <= limits!.cabinTravel) {
        const half = Math.ceil(cabins.length / 2);
        placed = [...cabins.slice(0, half), ...rest, ...cabins.slice(half)];
      } else placed = head <= tail ? [...cabins, ...rest] : [...rest, ...cabins];
    }
  }
  let cursor = origin;
  for (const room of placed) {
    const w = alongX ? room.size : depth;
    const d = alongX ? depth : room.size;
    const entity = add(entities, room.k, alongX ? cursor + w / 2 : cross, alongX ? cross : cursor + d / 2, 0, {
      w: round2(w),
      d: round2(d),
      door,
      wall: facilityWall(room.k),
      name: room.name,
      ...(bound ? { dw: bound.door, ds: room.name === ACCESSIBLE_WC ? ("out" as const) : ("in" as const) } : {}),
      ...(reserving() ? { dp: doorSpot(room.size, bound!.door) } : {}),
    });
    const before = entities.length;
    furnishRoom(entities, entity, option, W, D);
    if (reserving() && entity.wall !== "open") {
      clearDoorway(entities, entity, before);
      lanes.push(doorLane(entity, lane()));
    }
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

function bandRoom(k: RoomKind, name: string = ROOMS[k].n, target?: number): BandRoom {
  const size = roomWidth(k);
  const width = Math.max(size.min, target ?? size.target);
  return { k, name, min: size.min, target: width, ...(size.max ? { max: Math.max(width, size.max) } : {}), wall: facilityWall(k) };
}

function cabinPitch() {
  return round2(roomWidth("cabin").min + 0.1);
}

function cabinRooms(): BandRoom[] {
  return Array.from({ length: Math.max(0, program.cabins) }, (_, index) => bandRoom("cabin", `Cabin ${index + 1}`, program.cabinTarget));
}

function supportRooms(floor: Floor): BandRoom[] {
  const rooms: BandRoom[] = [];
  if (program.wc) {
    const size = roomWidth("wc");
    const grown = round2(Math.min(size.max ?? Infinity, size.min + floor.W * 0.02));
    const target = kbChanged("allocation", "wc", "target_width") ? size.target : grown;
    rooms.push({ k: "wc", name: "Washroom", min: size.min, target, wall: facilityWall("wc") }, ...accessibleRoom());
  }
  if (program.store) rooms.push(bandRoom("storeroom"));
  if (program.it) rooms.push(bandRoom("it"));
  if (program.training) rooms.push(bandRoom("training"));
  return rooms;
}

function fillBandProgram(rooms: BandRoom[], span: number): BandRoom[] {
  const next = [...rooms];
  const used = () => next.reduce((sum, room) => sum + room.min, 0);
  let focus = next.filter((room) => room.k === "focus").length;
  const focusMin = roomWidth("focus").min;
  while (focus < program.focus && span - used() >= focusMin) {
    focus += 1;
    next.push(bandRoom("focus", focus === 1 ? "Focus room" : `Focus room ${focus}`));
  }
  const store = roomWidth("storeroom");
  if (program.store && span - used() >= store.min + 0.2 && !next.some((room) => room.k === "storeroom")) {
    next.push(bandRoom("storeroom", "Store", round2(store.target - 0.2)));
  }
  return next;
}

function amenityCap(W: number) {
  return Math.max(12, round2(W * 0.42));
}

function amenityRooms(W: number): BandRoom[] {
  const reception = round2(Math.min(amenityCap(W), program.receptionWidth * plan.arrivalBias));
  const lounge = round2(Math.min(amenityCap(W), program.loungeWidth * plan.arrivalBias));
  const rooms: BandRoom[] = [bandRoom("reception", "Reception", reception)];
  rooms.push(bandRoom("pantry", "Pantry", Math.max(program.pantryWidth, limits?.pantryWidth ?? 0)));
  if (W >= alloc("amenities", "lounge_from_width")) rooms.push(bandRoom("lounge", "Lounge", lounge));
  if (plan.arrivalBias >= 1.12 && rooms.length === 3) return orderByAdjacency([rooms[2], rooms[0], rooms[1]]);
  return orderByAdjacency(rooms);
}

function quietRooms(floor: Floor): BandRoom[] {
  return fillBandProgram([...cabinRooms(), ...supportRooms(floor)], floor.W);
}

function zoneDepths(floor: Floor) {
  const hasBoard = program.meetings.some((room) => room.k === "board");
  const p = plan.option === "C" ? "premium_" : "";
  const meetMin = hasBoard ? band(`board_${p}min`) : band("meet_min");
  const quietMin = band("quiet_min");
  const amenityMin = band(`amenity_${p}min`);
  let quiet = Math.min(band(`quiet_${p}max`), Math.max(quietMin, floor.D * band("quiet_share") * plan.quietScale));
  let meet = Math.min(band(`meet_${p}max`), Math.max(meetMin, floor.D * band("meet_share") * plan.meetScale));
  let amenity = Math.min(band(`amenity_${p}max`), Math.max(amenityMin, floor.D * band(`amenity_${p}share`) * plan.amenityScale));
  const openNeed = band("open_min");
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
  const aisle = Math.max(plan.aisle, clearanceOf("bench").front);
  let seats = 0;
  const alongX = x1 - x0 >= y1 - y0;
  const spec = FURNITURE.bench;
  const each = spec.seats || 4;
  const pitch = round2(spec.w + clearanceOf("bench").side);
  const half = round2(spec.d + 0.1);
  const pair = round2(half * 2);
  const lead = round2(spec.d / 2 + 0.15);
  const head = round2(spec.w / 2 + 0.1);
  const tail = round2(spec.w / 2 + 0.2);
  if (alongX) {
    for (const y of scanValues(y0 + lead, y1 - pair - 0.3, pair + aisle)) {
      if (seats >= want) break;
      for (const x of scanValues(x0 + head, x1 - tail, pitch)) {
        if (seats >= want) break;
        if (tryAdd(entities, "bench", x, y, 2, W, D)) seats += each;
        if (seats < want && tryAdd(entities, "bench", x, y + half, 0, W, D)) seats += each;
      }
    }
    if (!seats && y1 - y0 >= 2.2) {
      const y = (y0 + y1) / 2;
      for (const x of scanValues(x0 + head, x1 - tail, pitch)) {
        if (seats >= want) break;
        if (tryAdd(entities, "bench", x, y, 0, W, D)) seats += each;
      }
    }
  } else {
    for (const x of scanValues(x0 + lead, x1 - pair - 0.3, pair + aisle)) {
      if (seats >= want) break;
      for (const y of scanValues(y0 + head, y1 - tail, pitch)) {
        if (seats >= want) break;
        if (tryAdd(entities, "bench", x, y, 1, W, D)) seats += each;
        if (seats < want && tryAdd(entities, "bench", x + half, y, 3, W, D)) seats += each;
      }
    }
    if (!seats && x1 - x0 >= 2.2) {
      const x = (x0 + x1) / 2;
      for (const y of scanValues(y0 + head, y1 - tail, pitch)) {
        if (seats >= want) break;
        if (tryAdd(entities, "bench", x, y, 1, W, D)) seats += each;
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
  const aisle = Math.max(plan.aisle, clearanceOf("desk").front);
  const openW = x1 - x0;
  const openD = y1 - y0;
  if (split && openW >= circ("primary_from_width") && openD >= 3.2 && want > 0) {
    const spine = primaryAisle();
    const mid = (x0 + x1) / 2;
    const left = packDesks(entities, x0, y0, mid - spine / 2, y1, Math.ceil(want / 2), option, notes, W, D, false);
    const right = packDesks(entities, mid + spine / 2, y0, x1, y1, Math.floor(want / 2), option, notes, W, D, false);
    if (plan.fillCollab) {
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
  const desk = FURNITURE.desk;
  const clear = clearanceOf("desk");
  const pitch = round2(desk.w + clear.side);
  const pair = round2(desk.d * 2 + clear.back);
  const half = pair / 4;
  const each = desk.seats || 1;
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
  const spread = plan.option === "A" ? 0 : circ(plan.option === "C" ? "row_spread_premium" : "row_spread_balanced");
  const rowPitch = rows > 1 ? Math.min((depth - pair - 0.4) / (rows - 1), pair + aisle + spread) : 0;
  const used = pair + (rows - 1) * rowPitch;
  const startSpan = (alongX ? x0 : y0) + (span - widthOf(cols)) / 2 + (plan.reverseBand ? -0.28 : 0.28) + (plan.spineEast ? 0.16 : -0.16) + (plan.cluster - 4) * 0.03 + (plan.arrivalBias - 1) * 0.18;
  const startDepth = (alongX ? y0 : x0) + (depth - used) / 2 + half;
  let left = want;
  let placed = 0;
  for (let row = 0; row < rows; row += 1) {
    const mid = startDepth + row * rowPitch;
    for (let col = 0; col < cols; col += 1) {
      const offset = startSpan + col * pitch + Math.floor(col / cluster) * gap + pitch / 2;
      for (const side of [1, -1] as const) {
        if (left <= 0) break;
        left -= each;
        const ok = alongX
          ? tryAdd(entities, "desk", offset, mid + side * half, side > 0 ? 0 : 2, W, D)
          : tryAdd(entities, "desk", mid + side * half, offset, side > 0 ? 1 : 3, W, D);
        if (ok) placed += each;
      }
    }
    if (plan.fillCollab) {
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
  if (!facilityOn("booth")) return;
  let left = Math.max(0, brief.booth + stratNum(option, "booth_drawn_delta"));
  const front = clearanceOf("booth").front * circ("enforcement");
  const nudges: Array<[number, number]> = [[0, 0], [0, 0.6], [0, -0.6], [0.6, 0], [-0.6, 0], [0, 1.2], [0, -1.2], [1.2, 0], [-1.2, 0]];
  for (const [sx, sy] of spots) {
    if (left <= 0) break;
    for (const [dx, dy] of nudges) {
      const x = sx + dx;
      const y = sy + dy;
      const facing = [0, 1, 2, 3].find((r) => {
        if (!canPlace(entities, "booth", x, y, r, W, D)) return false;
        if (front <= 0.1) return true;
        const zone = frontZone(itemBox("booth", x, y, r), "booth", r, front);
        if (!inside(zone, { x: 0, y: 0, w: W, d: D }, 0.05)) return false;
        return !entities.some((entity) => !(isRoom(entity) && entity.wall === "open") && hit(zone, rect(entity), 0.05));
      });
      if (facing !== undefined && tryAdd(entities, "booth", x, y, facing, W, D)) {
        left -= 1;
        break;
      }
    }
  }
  if (left > 0) notes.push(`${left} phone booths did not fit beside reception.`);
}

function primaryAisle() {
  return Math.max(1.5, circ("primary_aisle"), plan.aisle, limits?.corridor ?? 0);
}

function seatTarget() {
  return program.seats;
}

/** Runs a corridor from each placed exit to the nearest reserved escape corridor. */
function connectExits(W: number, D: number, top: number, bottom: number) {
  const gap = lane();
  for (const exit of limits?.exits ?? []) {
    const x = Math.min(W, Math.max(0, exit.x));
    const y = Math.min(D, Math.max(0, exit.y));
    if (y < top) fixed.push({ x: x - gap / 2, y, w: gap, d: top - y + gap });
    else if (y > bottom) fixed.push({ x: x - gap / 2, y: bottom - gap, w: gap, d: y - bottom + gap });
    else fixed.push({ x: x - gap / 2, y: top, w: gap, d: bottom - top });
  }
}

/** Two room bands facing one open work floor, joined by reserved escape corridors. */
function layoutFacing(brief: Brief, option: OptionId, floor: Floor, notes: string[], campus = false) {
  const entities: Entity[] = [];
  const { W, D } = floor;
  const zones = zoneDepths(floor);
  const north = round2(Math.max(2.8, Math.min(zones.quiet, D * 0.24)));
  const south = round2(Math.max(3, Math.min(Math.max(zones.meet, zones.amenity), D * 0.28)));
  const gap = lane();
  const spineX = round2(plan.spineEast ? W * 0.62 : W * 0.38);
  fixed.push({ x: spineX - gap / 2, y: north, w: gap, d: D - north });
  fixed.push({ x: 0, y: north, w: W, d: gap });
  fixed.push({ x: 0, y: D - south - gap, w: W, d: gap });
  assumeExit(spineX, D);
  const travel = limits!.travel;
  const spacing = Math.max(14, travel * 0.7);
  if (W > 28) {
    const through = D > travel * 1.1 || D > limits!.deadEnd;
    const spines = Math.min(through ? 4 : 5, Math.max(1, Math.ceil(W / spacing) - (through ? 0 : 1)));
    for (let i = 0; i < spines; i += 1) {
      const x = round2(((i + 0.5) / spines) * W);
      const at = Math.abs(x - spineX) < 5 ? round2(x + (x < W / 2 ? -5 : 5)) : x;
      const northward = i % 2 === 0;
      if (through) {
        fixed.push({ x: at - gap / 2, y: 0, w: gap, d: D });
        assumeExit(at, 0);
        assumeExit(at, D);
      } else {
        fixed.push(northward ? { x: at - gap / 2, y: 0, w: gap, d: D - south } : { x: at - gap / 2, y: north, w: gap, d: D - north });
        assumeExit(at, northward ? 0 : D);
      }
    }
    if (!through) {
      assumeExit(plan.spineEast ? 0 : W, north + gap / 2);
      if (W > 40 || D > 24) assumeExit(plan.spineEast ? W : 0, D - south - gap / 2);
    } else if (D > travel * 1.5) {
      assumeExit(0, north + gap / 2);
      assumeExit(W, D - south - gap / 2);
    }
  } else {
    assumeExit(plan.spineEast ? 0 : W, north + gap / 2);
    if (limits!.exitCount > 2) assumeExit(plan.spineEast ? W : 0, D - south - gap / 2);
  }
  if (W > 40 && program.cabins > 0 && !limits!.exits.length) {
    const xs = [0, ...assumed.filter((exit) => exit.y <= north + gap).map((exit) => exit.x), W].sort((a, b) => a - b);
    for (let i = 1; i < xs.length && assumed.length < 11; i += 1) {
      if (xs[i] - xs[i - 1] <= limits!.cabinTravel * 1.2) continue;
      const x = round2((xs[i] + xs[i - 1]) / 2);
      fixed.push({ x: x - gap / 2, y: 0, w: gap, d: north });
      assumeExit(x, 0);
    }
  }
  connectExits(W, D, north, D - south);

  const meetings = meetingBand();
  const amenities = amenityRooms(W);
  const arrival = [...amenities.filter((room) => room.k === "reception" || room.k === "pantry"), ...meetings, ...amenities.filter((room) => room.k !== "reception" && room.k !== "pantry")];
  const placedSouth = placeBand(entities, arrival, 0, D - south / 2, W, south, true, "n", option, W, D);
  const drawn = new Set(entities.filter(isRoom).map((room) => room.name));
  const overflow = meetings.filter((room) => !drawn.has(room.name));
  if (placedSouth < arrival.length && !overflow.length) notes.push(`Only ${placedSouth} arrival rooms fit along the ${round1(W)} m wall.`);

  const cabins = cabinRooms();
  const sideSpan = D - north - south - gap * 2;
  const side = round2(Math.min(4.6, Math.max(3, W * 0.14)));
  const wrap = plan.wrapRooms && cabins.length > 0 && sideSpan >= cabins.length * cabinPitch() + gap && W > 18;
  const east = plan.spineEast;
  const back = [...overflow, ...(wrap ? supportRooms(floor) : [...cabins, ...supportRooms(floor)])];
  const northRooms = ordered(fillBandProgram(back, W));
  const placedNorth = placeBand(entities, northRooms, 0, north / 2, W, north, true, "s", option, W, D);
  if (placedNorth < northRooms.length) notes.push(`Only ${placedNorth} quiet or support rooms fit along the ${round1(W)} m wall.`);
  if (wrap) {
    const wall = east ? W : 0;
    const length = Math.min(sideSpan, cabins.reduce((sum, room) => sum + room.target, 0));
    if (length > limits!.cabinTravel * 0.6) {
      for (const y of [north + gap / 2, D - south - gap / 2]) {
        if (assumed.length < 12 && !assumed.some((exit) => exit.x === wall && Math.abs(exit.y - y) < 1)) assumeExit(wall, y);
      }
    }
    placeBand(entities, ordered(cabins), north + gap, east ? W - side / 2 : side / 2, sideSpan, side, false, east ? "w" : "e", option, W, D);
  }

  const westUsed = wrap && !east;
  const eastUsed = wrap && east;
  const x0 = westUsed ? side + gap : facade();
  const x1 = W - (eastUsed ? side + gap : facade());
  const y0 = north + gap;
  const y1 = D - south - gap;
  const want = seatTarget();
  const cuts = fixed.filter((zone) => zone.d > zone.w && zone.x > x0 && zone.x + zone.w < x1).sort((a, b) => a.x - b.x);
  const blocks: Array<[number, number]> = [];
  let from = x0;
  for (const cut of cuts) {
    blocks.push([from, cut.x]);
    from = cut.x + cut.w;
  }
  blocks.push([from, x1]);
  const total = blocks.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0) || 1;
  let left = want;
  const packed: string[] = [];
  blocks.forEach(([a, b], index) => {
    const share = index === blocks.length - 1 ? left : Math.round((want * Math.max(0, b - a)) / total);
    left -= packDesks(entities, a, y0, b, y1, Math.max(0, share), option, packed, W, D, campus && b - a > 30);
  });
  notes.push(...new Set(packed.filter((note) => !note.includes("workstations"))));
  if (left > 0) notes.push(`${want - left} of ${want} workstations fit with ${plan.aisle.toFixed(1)} m aisles.`);
  placeBooths(entities, brief, option, [[x0 + 0.8, y0 + 0.8], [x1 - 0.8, y0 + 0.8], [x0 + 0.8, y1 - 0.8], [x1 - 0.8, y1 - 0.8]], notes, W, D);
  notes.push(`Kept ${limits!.corridor.toFixed(1)} m escape corridors clear between the arrival band, the work floor, and the quiet band.`);
  return entities;
}

function layoutWide(brief: Brief, option: OptionId, floor: Floor, notes: string[]) {
  if (reserving()) return layoutFacing(brief, option, floor, notes);
  const entities: Entity[] = [];
  const { quiet, meet, amenity } = zoneDepths(floor);
  const cabins = cabinRooms();
  const sideSpan = floor.D - quiet - meet - amenity;
  const wrapCabins = plan.wrapRooms && cabins.length > 0 && sideSpan >= cabins.length * cabinPitch();
  const northRooms = wrapCabins ? ordered(fillBandProgram([...supportRooms(floor)], floor.W)) : quietRooms(floor);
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
    (wrapCabins && !wrapEast ? side : 0) + facade(),
    quiet + circ("room_edge"),
    floor.W - (wrapCabins && wrapEast ? side : 0) - facade(),
    floor.D - amenity - meet - circ("room_edge"),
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
  const side = round2(Math.min(reserving() ? 5 : 6.6, Math.max(3.3, floor.W * (reserving() ? 0.32 : 0.4) * plan.quietScale)));
  const amenity = round2(Math.min(5.0, Math.max(3.1, floor.D * 0.16 * plan.amenityScale)));
  const stack = fillBandProgram(
    [
      ...cabinRooms(),
      ...supportRooms(floor),
      ...meetingBand(),
      { k: "pantry", name: "Pantry", min: Math.max(roomWidth("pantry").min, limits?.pantryWidth ?? 0), target: round2(Math.min(5.4, Math.max(roomWidth("pantry").min + 0.4, floor.D * 0.14, limits?.pantryWidth ?? 0))), wall: "solid" },
    ],
    floor.D - amenity,
  );
  const east = plan.spineEast;
  if (reserving()) {
    const gap = lane();
    const x = east ? floor.W - side - gap : side;
    fixed.push({ x, y: 0, w: gap, d: floor.D });
    assumeExit(x + gap / 2, floor.D);
    assumeExit(x + gap / 2, 0);
    const crossings = Math.max(limits!.exitCount - 2, Math.ceil(floor.D / (limits!.travel * 1.6)) - 1, 0);
    for (let i = 0; i < Math.min(crossings, 6); i += 1) {
      const y = round2(((i + 1) / (Math.min(crossings, 6) + 1)) * (floor.D - amenity));
      fixed.push({ x: east ? 0 : side, y: y - gap / 2, w: floor.W - side, d: gap });
      assumeExit(east ? 0 : floor.W, y);
    }
    for (const exit of limits!.exits) {
      const ex = Math.min(floor.W, Math.max(0, exit.x));
      const y = Math.min(floor.D, Math.max(0, exit.y));
      const a = Math.min(ex, x + gap / 2);
      const b = Math.max(ex, x + gap / 2);
      fixed.push({ x: a - gap / 2, y: y - gap / 2, w: b - a + gap, d: gap });
    }
  }
  const placed = placeBand(entities, ordered(stack), 0, east ? floor.W - side / 2 : side / 2, floor.D - amenity - (reserving() ? lane() : 0), side, false, east ? "w" : "e", option, floor.W, floor.D);
  if (placed < stack.length) notes.push(`Only ${placed} rooms fit along the ${round1(floor.D)} m spine.`);
  notes.push("Zoned reception at the entry, meetings and pantry toward arrival, and cabins deeper along the spine.");
  placeBand(
    entities,
    [
      { k: "reception", name: "Reception", min: roomWidth("reception").min, target: Math.max(roomWidth("reception").min + 0.2, floor.W * 0.55), wall: "open" },
      ...(entities.some((entity) => entity.k === "pantry") ? [] : [{ k: "pantry" as const, name: "Pantry", min: Math.max(roomWidth("pantry").min, limits?.pantryWidth ?? 0), target: Math.max(program.pantryWidth, limits?.pantryWidth ?? 0), wall: "solid" as const }]),
      { k: "lounge", name: "Lounge", min: round2(roomWidth("lounge").min - 0.2), target: Math.max(roomWidth("lounge").min, floor.W * 0.4), wall: "open" },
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
    east ? facade() : side + edge(1.2),
    facade(),
    east ? floor.W - side - edge(1.2) : floor.W - facade(),
    floor.D - amenity - (reserving() && !entities.some((entity) => isRoom(entity) && entity.wall !== "open" && entity.y > floor.D - amenity) ? 0.6 : edge(1.2)),
    seatTarget(),
    option,
    notes,
    floor.W,
    floor.D,
    !reserving(),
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
  const need = cabinRooms().length * cabinPitch();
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
  if (reserving()) return layoutFacing(brief, option, floor, notes);
  const entities: Entity[] = [];
  const { quiet, meet, amenity } = squareZones(floor);
  const side = round2(Math.min(5.6, Math.max(3.2, floor.W * 0.24)));
  placeBand(entities, ordered(fillBandProgram([...supportRooms(floor)], floor.W)), 0, quiet / 2, floor.W, quiet, true, "s", option, floor.W, floor.D);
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
    floor.W - (cabins.length && east ? side : 0) - facade(),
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
  if (canEnclose && program.cabins && floor.W >= 10.2) top.push(bandRoom("cabin", "Cabin 1", Math.min(program.cabinTarget, floor.W * 0.34)));
  if (canEnclose && program.focus && floor.W >= 11) top.push(bandRoom("focus", "Focus room"));
  if (canEnclose && limits?.toiletArea) top.push(bandRoom("wc", "Washroom"), ...accessibleRoom());
  if (reserving()) {
    fixed.push({ x: floor.W - lane(), y: 0, w: lane(), d: floor.D });
    assumeExit(floor.W - lane() / 2, floor.D);
    assumeExit(floor.W - lane() / 2, 0);
    for (const exit of limits!.exits) {
      const ex = Math.min(floor.W, Math.max(0, exit.x));
      const y = Math.min(floor.D, Math.max(0, exit.y));
      fixed.push({ x: ex - lane() / 2, y: y - lane() / 2, w: floor.W - ex + lane() / 2, d: lane() });
    }
    if (floor.D - room - amenity - lane() * 2 < 3) top.length = 0;
  }
  if (top.length) placeBand(entities, ordered(top), 0, room / 2, floor.W, room, true, "s", option, floor.W, floor.D);
  else notes.push("The compact floor kept collaboration open because the plate cannot hold extra enclosed rooms.");
  const amenities: BandRoom[] = [{ k: "reception", name: "Reception", min: 3.4, target: Math.max(3.4, floor.W * 0.4 * plan.arrivalBias), wall: "open" }];
  if (floor.W >= 12 || plan.option === "C") amenities.push({ k: "lounge", name: "Lounge", min: 3, target: Math.max(3, floor.W * (plan.option === "C" ? 0.3 : 0.26) * plan.arrivalBias), wall: "open" });
  amenities.push({ k: "pantry", name: "Pantry", min: Math.max(2.8, limits?.pantryWidth ?? 0), target: Math.max(2.8, floor.W * 0.32, limits?.pantryWidth ?? 0), wall: "solid" });
  if (reserving() && !top.length && limits!.toiletArea) amenities.unshift(bandRoom("wc", "Washroom"), ...accessibleRoom());
  placeBand(entities, plan.arrivalBias >= 1.12 && amenities.length === 3 ? [amenities[1], amenities[0], amenities[2]] : amenities, 0, floor.D - amenity / 2, floor.W, amenity, true, "n", option, floor.W, floor.D);
  const topUsed = top.length ? room : 0;
  if (reserving()) packDesks(entities, facade(), topUsed ? topUsed + lane() : facade(), floor.W - Math.max(lane(), facade()), floor.D - amenity - Math.max(lane(), facade()), seatTarget(), option, notes, floor.W, floor.D, false);
  else packDesks(entities, facade(), topUsed + 1.05, floor.W - facade(), floor.D - amenity - 1.05, seatTarget(), option, notes, floor.W, floor.D);
  if (brief.booth) placeBooths(entities, brief, option, [[floor.W - 1, topUsed + 1.3]], notes, floor.W, floor.D);
  return entities;
}

function layoutCampus(brief: Brief, option: OptionId, floor: Floor, notes: string[]) {
  if (reserving()) return layoutFacing(brief, option, floor, notes, true);
  const entities: Entity[] = [];
  const { quiet, meet, amenity } = zoneDepths(floor);
  const cabins = cabinRooms();
  const side = round2(Math.min(5.4, Math.max(3.2, floor.W * 0.12)));
  const sideSpan = floor.D - quiet - meet - amenity;
  const wrapCabins = plan.wrapRooms && cabins.length > 0 && sideSpan >= cabins.length * cabinPitch();
  const east = plan.spineEast;
  placeBand(
    entities,
    ordered(wrapCabins ? fillBandProgram([...supportRooms(floor)], floor.W) : quietRooms(floor)),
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
  const midGap = plan.campusGap;
  const share = plan.campusShare || (plan.reverseBand ? 0.42 : 0.58);
  const firstShare = Math.max(4, Math.round(want * share));
  const secondShare = want - firstShare;
  const x0 = (wrapCabins && !east ? side : 0) + facade();
  const x1 = floor.W - (wrapCabins && east ? side : 0) - facade();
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

/** Adds assumed exits near cabins that would otherwise be too far from one. */
function coverCabins(entities: Entity[], floor: Floor) {
  if (!limits || limits.exits.length || !assumed.length) return;
  const { W, D } = floor;
  const reach = limits.cabinTravel - 2;
  const walk = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const rooms = entities.filter((entity) => isRoom(entity) && entity.wall !== "open").map(rect);
  const gap = lane();
  const candidates: Array<{ x: number; y: number }> = [];
  for (let x = gap; x <= W - gap; x += 0.5) candidates.push({ x, y: 0 }, { x, y: D });
  for (let y = gap; y <= D - gap; y += 0.5) candidates.push({ x: 0, y }, { x: W, y });
  const open = candidates.filter((point) => {
    const approach = exitApproach({ ...point, width: limits!.exitWidth }, W, D, gap);
    return !rooms.some((box) => hit(box, approach, 0.01)) && !blockedBy(limits!.core, approach);
  });
  for (const cabin of entities.filter((entity) => entity.k === "cabin" && entity.wall !== "open")) {
    const door = doorAt(cabin);
    if (assumed.some((exit) => walk(exit, door) <= reach) || assumed.length >= 12) continue;
    const best = open
      .filter((point) => assumed.every((exit) => walk(exit, point) >= 6))
      .sort((a, b) => walk(a, door) - walk(b, door))[0];
    if (!best || walk(best, door) > reach) continue;
    assumeExit(best.x, best.y);
    const approach = exitApproach({ ...best, width: limits.exitWidth }, W, D, gap);
    fixed.push(approach);
    for (let index = entities.length - 1; index >= 0; index -= 1) {
      if (!isRoom(entities[index]) && hit(rect(entities[index]), approach, 0.01)) entities.splice(index, 1);
    }
  }
}

/** Moves a far cabin into a nearer enclosed room so the NBC cabin-to-exit route holds. */
function pullCabins(entities: Entity[], exits: Array<{ x: number; y: number }>, travel = 18.5) {
  if (!exits.length) return;
  const walk = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const reach = (room: Entity) => {
    const door = doorAt(room);
    const box = rect(room);
    const inner = Math.hypot(Math.max(door.x - box.x, box.x + box.w - door.x), Math.max(door.y - box.y, box.y + box.d - door.y));
    return Math.min(...exits.map((exit) => walk(exit, door))) + inner + 0.4;
  };
  const aimDoor = (room: Entity) => {
    const start = { door: room.door, dp: room.dp };
    let best = { ...start, length: reach(room) };
    for (const door of ["n", "s", "e", "w"] as const) {
      for (const dp of [0.3, 0.5, 0.7]) {
        room.door = door;
        room.dp = dp;
        const length = reach(room);
        if (length + 0.05 < best.length) best = { door, dp, length };
      }
    }
    room.door = best.door;
    room.dp = best.dp;
  };
  const preferred = new Set(["meeting", "focus", "storeroom", "it", "board"]);
  const fallback = new Set(["pantry"]);
  const hold = Math.max(14.2, travel - 2.2);
  const pick = (cabin: Entity, kinds: Set<string>) => {
    const size = (cabin.w ?? 0) * (cabin.d ?? 0);
    return entities
      .filter((room) => isRoom(room) && kinds.has(room.k) && room.wall !== "open" && (room.w ?? 0) * (room.d ?? 0) >= Math.max(3, size * 0.55) && reach(room) + 0.4 < reach(cabin))
      .sort((a, b) => reach(a) - reach(b) || Math.abs((a.w ?? 0) * (a.d ?? 0) - size) - Math.abs((b.w ?? 0) * (b.d ?? 0) - size))[0];
  };
  for (const cabin of entities.filter((entity) => entity.k === "cabin" && entity.wall !== "open")) {
    aimDoor(cabin);
    if (reach(cabin) <= hold) continue;
    const target = pick(cabin, preferred) ?? (reach(cabin) > travel ? pick(cabin, fallback) : undefined);
    if (!target) continue;
    const cabinItems = entities.filter((entity) => !isRoom(entity) && inside(rect(entity), rect(cabin), 0.2));
    const targetItems = entities.filter((entity) => !isRoom(entity) && inside(rect(entity), rect(target), 0.2));
    for (const item of cabinItems) {
      item.x = round2(item.x + target.x - cabin.x);
      item.y = round2(item.y + target.y - cabin.y);
    }
    for (const item of targetItems) {
      item.x = round2(item.x + cabin.x - target.x);
      item.y = round2(item.y + cabin.y - target.y);
    }
    const kept = { k: cabin.k, name: cabin.name, wall: cabin.wall };
    cabin.k = target.k;
    cabin.name = target.name;
    cabin.wall = target.wall;
    target.k = kept.k;
    target.name = kept.name;
    target.wall = kept.wall;
    aimDoor(target);
  }
}

/** Pulls cabins toward the exits after service rooms have been placed. */
export function pullFarCabins(doc: LayoutDoc, exits: Array<{ x: number; y: number }>, travel = 18.5): LayoutDoc {
  const next: LayoutDoc = { ...doc, ents: doc.ents.map((entity) => ({ ...entity })), notes: [...doc.notes] };
  pullCabins(next.ents, exits.length ? exits : next.exits ?? [], travel);
  return next;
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
  const doorGap = circ("door_clearance");
  const enforce = circ("enforcement");
  const refresh = () => {
    blocked.fill(0);
    for (const entity of entities) {
      if (isRoom(entity)) {
        markBox(blocked, nx, ny, cell, rect(entity), 0.08);
        if (entity.wall !== "open") {
          const door = doorAt(entity);
          markBox(blocked, nx, ny, cell, { x: door.x - doorGap, y: door.y - doorGap, w: doorGap * 2, d: doorGap * 2 }, 0);
        }
      } else {
        const kind = entity.k as FurnitureKind;
        const clear = clearanceOf(kind);
        const box = rect(entity);
        markBox(blocked, nx, ny, cell, box, Math.max(0.08, clear.side * enforce, reserving() ? limits!.aisle * 0.5 : 0));
        if (enforce > 0 && clear.front > 0.1 && kind !== "plant") markBox(blocked, nx, ny, cell, frontZone(box, kind, entity.r, clear.front * enforce), 0);
      }
    }
    if (reserving()) for (const zone of [...fixed, ...lanes, ...limits!.core]) markBox(blocked, nx, ny, cell, zone, 0);
    const reception = entities.find((entity) => entity.k === "reception");
    if (reception) {
      const spine = primaryAisle();
      markBox(blocked, nx, ny, cell, { x: floor.W / 2 - spine / 2, y: 0.3, w: spine, d: Math.max(1, reception.y - (reception.d ?? 4) / 2 - 0.3) }, 0);
    }
  };
  refresh();
  const want = seatTarget();
  const seatCount = () => drawnSeats(entities);
  let desks = seatCount();
  const trySpot = (kind: FurnitureKind, rotation: number) => {
    const spec = FURNITURE[kind];
    const w = rotation & 1 ? spec.d : spec.w;
    const d = rotation & 1 ? spec.w : spec.d;
    const front = kind === "plant" ? 0 : clearanceOf(kind).front * enforce;
    for (const y of scanValues(facade(), floor.D - d - facade(), 0.2)) {
      for (const x of scanValues(facade(), floor.W - w - facade(), 0.2)) {
        const box = { x, y, w, d };
        if (!boxFree(blocked, nx, ny, cell, box)) continue;
        const facing = front > 0.1 ? [rotation, (rotation + 2) & 3].find((r) => boxFree(blocked, nx, ny, cell, frontZone(box, kind, r, front))) : rotation;
        if (facing === undefined) continue;
        if (!tryAdd(entities, kind, x + w / 2, y + d / 2, facing, floor.W, floor.D)) continue;
        refresh();
        return true;
      }
    }
    return false;
  };
  if (plan.benches) {
    while (desks + (FURNITURE.bench.seats || 4) <= want && trySpot("bench", floor.W >= floor.D ? 0 : 1)) desks = seatCount();
  }
  while (desks < want && trySpot("desk", floor.W >= floor.D ? 0 : 1)) desks = seatCount();
  const fillers = kbList<FurnitureKind>("design_map", STRATEGY[option], "fillers").map((kind): [FurnitureKind, number] => [kind, 0]);
  const budget = Math.min(72, Math.max(3, Math.round(floor.area / stratNum(option, "filler_area"))));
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
  return entities.reduce((sum, entity) => sum + (entity.k === "desk" || entity.k === "bench" ? FURNITURE[entity.k].seats || 1 : 0), 0);
}

export function strategyFinish(option: OptionId) {
  return kbStr<FinishId>("design_map", STRATEGY[option], "finish");
}

function knowledgeNote() {
  return `Planned from knowledge base revision ${knowledgeRevision()}.`;
}

function reconcileNotes(notes: string[], entities: Entity[]) {
  const seats = drawnSeats(entities);
  const rooms = entities.filter(isRoom);
  const meetings = rooms.filter((room) => room.k === "meeting" || room.k === "board").length;
  const cabins = rooms.filter((room) => room.k === "cabin").length;
  const keptAisle = Math.max(1.5, primaryAisle());
  const filled = seats >= program.seats;
  const next = notes
    .filter((note) => !(filled && (note.includes("workstations fit") || note.includes("workstations did not fit"))))
    .map((note) =>
      note
        .replace(/a \d\.\d m primary aisle/g, `a ${keptAisle.toFixed(1)} m primary aisle`)
        .replace(/Kept a \d\.\d m primary aisle/g, `Kept a ${keptAisle.toFixed(1)} m primary aisle`),
    );
  next.push(knowledgeNote());
  next.push(`The drawn plan places ${seats} seats, ${meetings} meeting rooms, and ${cabins} cabins.`);
  notes.length = 0;
  notes.push(...next);
}

function bounded<T>(next: LayoutLimits | undefined, run: () => T): T {
  const previous = limits;
  limits = next;
  fixed = [];
  lanes = [];
  assumed = [];
  try {
    return run();
  } finally {
    limits = previous;
    arrange = { mirror: false, reverse: false };
    fixed = [];
    lanes = [];
    assumed = [];
  }
}

function programCover(doc: LayoutDoc) {
  return doc.ents.filter((entity) => isRoom(entity) && ["cabin", "meeting", "board", "focus", "storeroom", "it", "training"].includes(entity.k)).length;
}

function rankLayout(doc: LayoutDoc) {
  const seats = doc.ents.filter((entity) => entity.k === "desk" || entity.k === "bench").length;
  return programCover(doc) * 8 + designReview(doc).score * 100 + seats * 0.02;
}

function drawCandidates(brief: Brief, option: OptionId, variation: number) {
  const drawn: LayoutDoc[] = [];
  try {
    for (const candidate of [
      { mirror: false, reverse: false },
      { mirror: true, reverse: false },
      { mirror: false, reverse: true },
    ]) {
      arrange = candidate;
      drawn.push(drawBrief(brief, option, variation));
    }
  } finally {
    arrange = { mirror: false, reverse: false };
  }
  return drawn;
}

export function layoutCandidatesFromBrief(brief: Brief, option: OptionId, variation = 0, bound?: LayoutLimits): LayoutDoc[] {
  return bounded(bound, () => drawCandidates(brief, option, variation));
}

export function layoutFromBrief(brief: Brief, option: OptionId, variation = 0, bound?: LayoutLimits): LayoutDoc {
  return layoutCandidatesFromBrief(brief, option, variation, bound).sort((a, b) => rankLayout(b) - rankLayout(a) || 0)[0];
}

function drawBrief(brief: Brief, option: OptionId, variation: number): LayoutDoc {
  const floor = analyzeFloor(brief.W, brief.D);
  if (limits?.reserve) fixed = fixedZones(limits, floor.W, floor.D);
  plan = strategyFor(option, floor, variation);
  program = architectProgram(brief, floor, option, limits);
  plan.aisle = program.aisle;
  plan.benches = program.benches;
  const notes: string[] = [`Architect scheme: ${plan.architect} · ${plan.scheme}.`, plan.intent, ...conceptNotes(brief, floor, option, limits), topologyNote(floor), nbcNote()].filter(Boolean);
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
      ? "Optimized concept: bench neighbourhoods, compact arrival, and fewer enclosed cabins."
      : option === "C"
        ? "Premium concept: hospitality arrival, larger lounge, boardroom, and wider aisles."
        : "Balanced concept: assigned desks, mixed meetings, and focus rooms around the brief.",
  );
  if (reserving()) coverCabins(entities, floor);
  if (reserving()) pullCabins(entities, limits!.exits.length ? limits!.exits : assumed, limits!.cabinTravel + 4.2);
  packLeftovers(entities, brief, option, floor, notes);
  reconcileNotes(notes, entities);
  return tidyFurniture({
    W: brief.W,
    D: brief.D,
    ents: entities,
    fin: strategyFinish(option),
    notes,
    ...(assumed.length ? { exits: assumed.slice(0, 12) } : {}),
  });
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

export function layoutFromPlan(brief: Brief, option: OptionId, doc: LayoutDoc, variation = 0, bound?: LayoutLimits): LayoutDoc {
  const drawn = bounded(bound, () => drawPlan(brief, option, doc, variation));
  return doc.shell ? { ...drawn, shell: doc.shell } : drawn;
}

function drawPlan(brief: Brief, option: OptionId, doc: LayoutDoc, variation: number): LayoutDoc {
  const floor = analyzeFloor(doc.W, doc.D);
  plan = strategyFor(option, floor, variation);
  program = architectProgram({ ...brief, W: doc.W, D: doc.D }, floor, option, limits);
  plan.aisle = program.aisle;
  plan.benches = program.benches;
  const structure = doc.ents.filter((entity) => isRoom(entity) || furnitureSpec(entity)?.part);
  if (!structure.some(isRoom)) return drawBrief({ ...brief, W: doc.W, D: doc.D }, option, variation);
  const optionBrief = briefForOption({ ...brief, W: doc.W, D: doc.D });
  const furnished = nameAndFurnish(structure, doc.W, doc.D, optionBrief, option, variation);
  const source = doc.notes.find((note) => note.startsWith("Converted from")) ?? `Converted from the uploaded floor plan.`;
  const notes = [source, `Architect scheme: ${plan.architect} · ${plan.scheme}.`, plan.intent, ...conceptNotes({ ...brief, W: doc.W, D: doc.D }, floor, option, limits), nbcNote(), `${plan.name} strategy kept the uploaded rooms and walls, then named and furnished them from the brief.`].filter(Boolean);
  if (limits?.reserve) {
    if (!limits.exits.length) for (const exit of doc.exits ?? []) assumeExit(exit.x, exit.y);
    const exits = limits.exits.length ? limits.exits : assumed;
    fixed = [...limits.core, ...exits.map((exit) => exitApproach(exit, doc.W, doc.D, lane()))];
    lanes = roomLanes(furnished.entities, lane());
    for (const room of furnished.entities) {
      if (!isRoom(room)) continue;
      room.dw = Math.max(room.dw ?? 0, limits.door);
      room.ds ??= "in";
    }
    furnished.entities = furnished.entities.filter((entity) => {
      if (isRoom(entity) || furnitureSpec(entity)?.part) return true;
      const box = rect(entity);
      if (blockedBy(limits!.core, box)) return false;
      return !blockedBy(fixed, box) || furnished.entities.some((room) => isRoom(room) && room.wall !== "open" && inside(box, rect(room), 0.05));
    });
  }
  packLeftovers(furnished.entities, optionBrief, option, floor, notes);
  reconcileNotes(notes, furnished.entities);
  return tidyFurniture({
    W: doc.W,
    D: doc.D,
    ents: furnished.entities,
    fin: strategyFinish(option),
    notes,
    ...(assumed.length ? { exits: assumed.slice(0, 12) } : {}),
  });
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
