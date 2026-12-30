import { evaluateLayout, type IntelligenceReport } from "@/knowledge/evaluate";
import { kbHas, kbNum } from "@/knowledge/runtime";
import { isRoom } from "./catalog";
import { doorAt, hit, rect } from "./geometry";
import { floorArea } from "./shell";
import type { Entity, LayoutDoc, Rect } from "./types";

export type ReviewCriterion = {
  key: string;
  name: string;
  score: number;
  weight: number;
  note: string;
};

export type DesignReview = {
  score: number;
  criteria: ReviewCriterion[];
  notes: string[];
};

const NAMES: Record<string, string> = {
  arrival: "Arrival sequence",
  privacy: "Visitor privacy",
  adjacency: "Adjacency",
  acoustics: "Acoustics",
  zoning: "Zoning",
  daylight: "Daylight",
  services: "Wet and dry services",
  walking: "Walking distance",
  escape: "Escape distance",
  proportion: "Proportion",
  walls: "Shared walls",
};

const clamp = (value: number) => Math.max(0, Math.min(1, value));

function roomsOf(doc: LayoutDoc) {
  return doc.ents.filter(isRoom);
}

function gap(a: Rect, b: Rect) {
  const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(0, a.y - (b.y + b.d), b.y - (a.y + a.d));
  return Math.hypot(dx, dy);
}

function depth(room: Entity, D: number) {
  return 1 - room.y / Math.max(D, 0.1);
}

function onFacade(room: Entity, W: number, D: number) {
  const box = rect(room);
  return box.x <= 0.2 || box.y <= 0.2 || box.x + box.w >= W - 0.2 || box.y + box.d >= D - 0.2;
}

function shareWall(a: Entity, b: Entity) {
  const left = rect(a);
  const right = rect(b);
  const overlapX = Math.min(left.x + left.w, right.x + right.w) - Math.max(left.x, right.x);
  const overlapY = Math.min(left.y + left.d, right.y + right.d) - Math.max(left.y, right.y);
  const touchX = Math.abs(left.x + left.w - right.x) < 0.18 || Math.abs(right.x + right.w - left.x) < 0.18;
  const touchY = Math.abs(left.y + left.d - right.y) < 0.18 || Math.abs(right.y + right.d - left.y) < 0.18;
  return (touchX && overlapY > 0.6) || (touchY && overlapX > 0.6);
}

function weightOf(key: string) {
  if (!kbHas("design_map", "review", key)) return 1;
  return Math.max(0, kbNum("design_map", "review", key));
}

function mean(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 1;
}

/** Scores a drawn floor the way a civil architect reviews arrival, privacy, services, and escape. */
export function designReview(doc: LayoutDoc, intelligence: IntelligenceReport = evaluateLayout(doc)): DesignReview {
  const rooms = roomsOf(doc);
  const reception = rooms.find((room) => room.k === "reception");
  const meetings = rooms.filter((room) => room.k === "meeting" || room.k === "board");
  const cabins = rooms.filter((room) => room.k === "cabin" || room.k === "focus");
  const pantry = rooms.find((room) => room.k === "pantry");
  const lounge = rooms.find((room) => room.k === "lounge");
  const wet = rooms.filter((room) => room.k === "menwc" || room.k === "womenwc" || room.k === "accessible" || room.k === "pantry");
  const dry = rooms.filter((room) => room.k === "it" || room.k === "electrical" || room.k === "storeroom");

  const arrival = reception
    ? clamp((reception.y / doc.D - 0.45) / 0.4) * (meetings.length ? mean(meetings.map((room) => clamp(1 - Math.abs(room.y - reception.y) / (doc.D * 0.55)))) : 1)
    : 0.4;
  const commercial = floorArea(doc) >= 160;
  const privacy = cabins.length && reception
    ? mean(cabins.map((room) => clamp((reception.y - room.y) / Math.max(4, doc.D * 0.28))))
    : cabins.length
      ? mean(cabins.map((room) => depth(room, doc.D)))
      : commercial
        ? 0.42
        : 1;
  const loud = [pantry, lounge, reception].filter(Boolean) as Entity[];
  const quiet = rooms.filter((room) => room.k === "cabin" || room.k === "focus" || room.k === "wellness");
  const acoustics = quiet.length && loud.length
    ? mean(quiet.flatMap((room) => loud.map((source) => clamp(gap(rect(room), rect(source)) / 3.2))))
    : quiet.length
      ? 1
      : commercial
        ? 0.5
        : 1;
  const daylightRooms = rooms.filter((room) => room.wall !== "open" && !["menwc", "womenwc", "accessible", "storeroom", "it", "electrical", "housekeep", "staircase"].includes(room.k));
  const daylight = daylightRooms.length ? daylightRooms.filter((room) => onFacade(room, doc.W, doc.D)).length / daylightRooms.length : 1;
  const wetCluster = wet.length > 1 ? mean(wet.map((room) => clamp(1 - Math.min(...wet.filter((other) => other.id !== room.id).map((other) => gap(rect(room), rect(other)))) / 8))) : 1;
  const dryAway = dry.length && wet.length ? mean(dry.map((room) => clamp(Math.min(...wet.map((source) => gap(rect(room), rect(source)))) / 2.4))) : 1;
  const services = (wetCluster + dryAway) / 2;
  const seats = doc.ents.filter((entity) => entity.k === "desk" || entity.k === "bench");
  const exits = doc.exits ?? [];
  const walking = seats.length && exits.length
    ? mean(seats.map((seat) => clamp(1 - Math.max(0, Math.min(...exits.map((exit) => Math.hypot(seat.x - exit.x, seat.y - exit.y))) - 12) / 18)))
    : 1;
  const escape = cabins.length && exits.length
    ? mean(cabins.map((room) => {
        const door = doorAt(room);
        return clamp(1 - Math.max(0, Math.min(...exits.map((exit) => Math.hypot(door.x - exit.x, door.y - exit.y))) - 14) / 8);
      }))
    : cabins.length
      ? 0.7
      : commercial
        ? 0.5
        : 1;
  const proportion = rooms.length
    ? mean(rooms.map((room) => {
        const ratio = Math.min(room.w ?? 1, room.d ?? 1) / Math.max(room.w ?? 1, room.d ?? 1);
        return clamp((ratio - 0.28) / 0.5);
      }))
    : 1;
  let shared = 0;
  let pairs = 0;
  for (let i = 0; i < rooms.length; i += 1) {
    for (let j = i + 1; j < rooms.length; j += 1) {
      if (gap(rect(rooms[i]), rect(rooms[j])) > 0.2) continue;
      pairs += 1;
      if (shareWall(rooms[i], rooms[j])) shared += 1;
    }
  }
  const walls = pairs ? shared / pairs : 1;

  const raw: Array<[string, number, string]> = [
    ["arrival", arrival, reception ? "Reception and visitor rooms sit toward the entry." : "This floor has no reception."],
    ["privacy", privacy, "Quiet rooms sit deeper than the visitor arrival."],
    ["adjacency", intelligence.adjacency.score, "Rooms keep the knowledge-base adjacency distances."],
    ["acoustics", acoustics, "Cabins and focus rooms stay off the pantry and lounge."],
    ["zoning", intelligence.zoning.score, "Arrival, work, and quiet zones follow the planned depths."],
    ["daylight", daylight, "Occupied rooms take a facade for daylight."],
    ["services", services, "Wet rooms cluster together and stay off IT and electrical rooms."],
    ["walking", walking, "Workstations keep a short walk to an exit."],
    ["escape", escape, "Cabins stay within the cabin-to-exit travel limit."],
    ["proportion", proportion, "Rooms keep a usable width-to-depth ratio."],
    ["walls", walls, "Neighbouring rooms share walls instead of leaving leftover gaps."],
  ];

  const criteria = raw.map(([key, score, note]) => ({ key, name: NAMES[key], score: clamp(score), weight: weightOf(key), note }));
  const total = criteria.reduce((sum, item) => sum + item.weight, 0) || 1;
  const score = criteria.reduce((sum, item) => sum + item.score * item.weight, 0) / total;
  const notes = criteria.filter((item) => item.score < 0.72).map((item) => `${item.name} is ${Math.round(item.score * 100)}%. ${item.note}`);
  return { score, criteria, notes };
}

export function reviewNote(review: DesignReview) {
  return `Design review ${Math.round(review.score * 100)}%: ${review.criteria.map((item) => `${item.name} ${Math.round(item.score * 100)}`).join(", ")}.`;
}

const FILLER = new Set(["plant", "coat", "bin", "pedestal"]);

function doorLane(room: Entity, gap = 0.9): Rect {
  const door = doorAt(room);
  const width = room.dw ?? 0.9;
  return door.h
    ? { x: door.x - width / 2, y: room.door === "s" ? door.y : door.y - gap, w: width, d: gap }
    : { x: room.door === "e" ? door.x : door.x - gap, y: door.y - width / 2, w: gap, d: width };
}

/** Aligns furniture with room doors and clears filler pieces from passages. */
export function tidyFurniture(doc: LayoutDoc): LayoutDoc {
  const next: LayoutDoc = { ...doc, ents: doc.ents.map((entity) => ({ ...entity })), notes: [...doc.notes] };
  const rooms = next.ents.filter((entity) => isRoom(entity) && entity.wall !== "open");
  const gone = new Set<string>();
  for (const room of rooms) {
    const lane = doorLane(room);
    const host = rect(room);
    for (const item of next.ents) {
      if (isRoom(item) || item.on) continue;
      const box = rect(item);
      if (FILLER.has(item.k) && hit(box, lane, 0.02)) gone.add(item.id);
      if (!insideRoom(item, host)) continue;
      if (!["meet8", "meet4", "huddle", "exec", "desk"].includes(item.k)) continue;
      const door = doorAt(room);
      const dx = door.x - item.x;
      const dy = door.y - item.y;
      const shift = 0.18;
      const moved = {
        ...item,
        x: item.x + Math.sign(dx) * Math.min(shift, Math.abs(dx) * 0.15),
        y: item.y + Math.sign(dy) * Math.min(shift, Math.abs(dy) * 0.15),
      };
      if (insideBox(rect(moved), host, 0.12) && !next.ents.some((other) => other.id !== item.id && !isRoom(other) && hit(rect(moved), rect(other), 0.04))) {
        item.x = Math.round(moved.x * 100) / 100;
        item.y = Math.round(moved.y * 100) / 100;
      }
    }
  }
  if (gone.size) next.ents = next.ents.filter((entity) => !gone.has(entity.id) && !(entity.on && gone.has(entity.on)));
  return next;
}

function insideRoom(item: Entity, room: Rect) {
  return item.x > room.x && item.x < room.x + room.w && item.y > room.y && item.y < room.y + room.d;
}

function insideBox(box: Rect, room: Rect, pad: number) {
  return box.x >= room.x + pad && box.y >= room.y + pad && box.x + box.w <= room.x + room.w - pad && box.y + box.d <= room.y + room.d - pad;
}
