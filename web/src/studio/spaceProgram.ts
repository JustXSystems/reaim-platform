import { densitySqftOf } from "@/knowledge/rules";
import { furnitureSpec, isRoom, SQFT_PER_M2 } from "./catalog";
import { boxRing } from "./geometry";
import { edgeDistance } from "./planGeometry";
import { architectProgram } from "./program";
import { polygonArea } from "./roomShape";
import { shellRoomOf, type Shell } from "./shell";
import type { Brief, Entity, LayoutDoc, OptionId, RoomKind } from "./types";

/** What a room is for, as far as the space plan is concerned. */
export type RoomUse = "work" | "meeting" | "cabin" | "focus" | "arrival" | "social" | "support" | "core" | "unknown";

const CORE = /lift|elevator|stair|ramp|shaft|duct|riser|toilet|wash ?room|rest ?room|\bw\.?c\b|shower|electric|\belec\b|\bups\b|battery|\bpanel|\bmeter|\bahu\b|a\.? ?h\.? ?u\b|hvac|\bphe\b|\bfhr\b|pump|\bdg\b|plant room|outdoor unit|terrace|balcony|corridor|passage/i;
const CORE_KINDS = new Set<RoomKind>(["wc", "menwc", "womenwc", "accessible", "staircase", "fireexit", "electrical", "housekeep", "lobby"]);
const MEETING = /meeting|\bmtg\b|\bboard ?room|conference(?! prod)|\bv ?\.?c\b|discussion|huddle|interview|collab|train|\brm\b/i;
const NOT_DESKS = /cafe|dining|canteen|recept|lobby|lounge|breakout|recreation|store|storage|locker|wellness|doctor|cabin|kitchen|pantry|prayer|tuck ?shop|luggage|ante ?room|serv|wash|change/i;
const OPEN = /work ?(station|space|area|bay)|open (office|plan|area)|office area|\bbay\b|\bhall\b|staff area|team area|bpo|production/i;

/** The number of people or seats printed in a room name. */
export function peopleNamed(name: string) {
  const found = name.match(/(\d{1,4})\s*-?\s*(?:pax|seat|person|people|ppl|heads?\b)/i);
  if (found) return Number(found[1]);
  const after = name.match(/\bseats?\s*-\s*(\d{1,4})\b/i);
  return after ? Number(after[1]) : 0;
}

/** True for a room a team works in, such as "Dell - ODC 56 Seats". A plain "10 Pax" is a meeting room. */
export function isTeamRoom(room: Entity) {
  const name = room.name ?? "";
  const people = peopleNamed(name);
  if (!people || NOT_DESKS.test(name) || CORE.test(name)) return false;
  const words = name.replace(/\d+\s*-?\s*(?:pax|seats?|person|people|ppl|heads?)/gi, "").replace(/[^a-z]/gi, "");
  if (/\bseats?\b|\bodc\b/i.test(name)) return !/meeting|\bmtg\b|board|train/i.test(name) && words.length > 1;
  return !MEETING.test(name) && words.length > 2 && people >= 10;
}

/** A nameless space beside the stairs or lifts is a landing, not a workplace. */
function landing(room: Entity, shell: Shell) {
  const poly = room.poly;
  if (!poly) return false;
  return shell.rooms.filter((item) => item.kind === "staircase" || item.kind === "lift").some((item) => poly.some(([x, y]) => edgeDistance({ ring: item.ring, holes: [] }, x, y) < 0.5));
}

export function roomUse(room: Entity, area: number, shell: Shell): RoomUse {
  const name = room.name ?? "";
  const k = room.k as RoomKind;
  if (isTeamRoom(room)) return "work";
  if (CORE_KINDS.has(k) || CORE.test(name)) return "core";
  if (/bubble|booth/i.test(name) || k === "focus") return "focus";
  if (k === "cabin") return "cabin";
  if (k === "reception" || /ante ?room|waiting/i.test(name)) return "arrival";
  if (k === "pantry" || k === "lounge" || /cafe|dining|canteen|breakout|recreation|tuck ?shop|baine? ?marie|dish ?wash|hand ?wash|kitchen/i.test(name)) return "social";
  if (k === "meeting" || k === "board" || k === "training" || (peopleNamed(name) > 0 && !OPEN.test(name)) || MEETING.test(name)) return "meeting";
  if (k === "storeroom" || k === "it" || k === "wellness" || NOT_DESKS.test(name)) return "support";
  if (OPEN.test(name)) return "work";
  if (/unnamed/i.test(name)) return area >= 30 && !landing(room, shell) ? "work" : "unknown";
  if (k === "other" && area >= 30) return "work";
  return "unknown";
}

export type RoomNeed = { k: RoomKind; name: string; w: number; d: number; near: boolean };
export type SpaceProgram = {
  /** Clear floor area inside the walls, in square metres. */
  carpet: number;
  desks: number;
  /** Seats printed in the names of team rooms. */
  labelled: number;
  meetings: number;
  cabins: number;
  /** Rooms the program needs that the drawing does not have, most important first. */
  missing: RoomNeed[];
};

/** How many people a floor holds at the density of the brief. */
export function peopleAt(carpet: number, densitySqft: number) {
  return Math.max(1, Math.floor((carpet * SQFT_PER_M2) / Math.max(1, densitySqft)));
}

const areaOf = (room: Entity, shell: Shell) => shellRoomOf(shell, room)?.area ?? (room.poly ? polygonArea(room.poly) : (room.w ?? 0) * (room.d ?? 0));

/** Works out the rooms and desks a drawn floor needs, and which of them it already has. */
export function shellProgram(brief: Brief, shell: Shell, option: OptionId, rooms: Entity[]): SpaceProgram {
  const carpet = shell.net;
  const asked = { ...brief, density: brief.density || densitySqftOf(option), cab: brief.cab || 0, meet: brief.meet || 0, booth: brief.booth || 0 };
  const program = architectProgram(asked, { W: shell.W, D: shell.D, area: carpet }, option);
  const uses = rooms.filter(isRoom).map((room) => ({ room, use: roomUse(room, areaOf(room, shell), shell) }));
  const has = (use: RoomUse, test: (room: Entity) => boolean = () => true) => uses.filter((item) => item.use === use && test(item.room)).length;
  const scale = option === "C" ? 1.1 : option === "A" ? 0.94 : 1;
  const missing: RoomNeed[] = [];
  const add = (k: RoomKind, name: string, w: number, d: number, near = false) => missing.push({ k, name, w: w * scale, d: d * scale, near });
  if (!has("arrival")) add("reception", "Reception", 6, 4.4, true);
  if (!has("social") && carpet > 150) add("pantry", "Pantry", carpet > 700 ? 7 : 5, 4.2);
  const drawn = has("meeting", (room) => room.k !== "training");
  const meetings = Math.max(program.meetings.length, asked.meet);
  // Client meetings sit by the entrance. Every other room goes deeper into the floor.
  for (let index = drawn; index < meetings; index += 1) {
    const board = option === "C" && index === 0;
    const seats = board ? 12 : (program.meetings[index]?.seats ?? 6);
    add(board ? "board" : "meeting", board ? "Boardroom" : `Meeting ${index + 1}`, board ? 6.4 : seats >= 8 ? 5.2 : seats >= 6 ? 4.4 : 3.2, seats >= 8 ? 4.2 : seats >= 6 ? 3.8 : 3.4, index === 0);
  }
  const cabins = Math.max(program.cabins, asked.cab);
  for (let index = has("cabin"); index < cabins; index += 1) add("cabin", `Cabin ${index + 1}`, 3.2, 3.6);
  if (!has("support", (room) => room.k === "it") && carpet > 300) add("it", "IT room", 3.4, 3);
  if (!has("support", (room) => room.k === "storeroom") && carpet > 200) add("storeroom", "Store", 3, 3);
  return { carpet, desks: brief.ws, labelled: uses.filter((item) => isTeamRoom(item.room)).reduce((sum, item) => sum + peopleNamed(item.room.name ?? ""), 0), meetings, cabins, missing };
}

export type SpaceLine = {
  use: RoomUse | "aisles";
  label: string;
  /** How many rooms or desks the brief needs, where it says so. */
  asked?: number;
  placed: number;
  unit: string;
  /** Square metres of one unit. */
  each: number;
  area: number;
};

const LABELS: Record<RoomUse, string> = { work: "Open floor and team rooms", meeting: "Meeting and training", cabin: "Cabins", focus: "Focus and phone rooms", arrival: "Reception", social: "Pantry and social", support: "Stores, IT, wellness", core: "Lifts, stairs, toilets, services", unknown: "No use on the drawing" };

/** Where every square metre of a drawn floor goes, next to what the brief asks for. */
export function spaceReport(doc: LayoutDoc, brief: Brief, option: OptionId): { lines: SpaceLine[]; carpet: number; desks: number; perPerson: number; asked: number; holds: number } | null {
  const { shell } = doc;
  if (!shell) return null;
  const made = new Set(doc.made ?? []);
  const program = shellProgram(brief, shell, option, doc.ents.filter((entity) => isRoom(entity) && !made.has(entity.id)));
  const desks = doc.ents.filter((entity) => entity.k === "desk" || entity.k === "bench");
  const seats = desks.reduce((sum, desk) => sum + (furnitureSpec(desk).seats ?? 1), 0);
  const deskArea = desks.reduce((sum, desk) => sum + polygonArea(boxRing(0, 0, desk.len || furnitureSpec(desk).w, furnitureSpec(desk).d, 0)), 0);
  const groups = new Map<RoomUse, { rooms: number; area: number }>();
  const note = (use: RoomUse, area: number) => {
    const entry = groups.get(use) ?? { rooms: 0, area: 0 };
    groups.set(use, { rooms: entry.rooms + 1, area: entry.area + area });
  };
  let added = 0;
  for (const room of doc.ents.filter(isRoom)) {
    const area = areaOf(room, shell);
    if (!shellRoomOf(shell, room)) added += area;
    note(roomUse(room, area, shell), area);
  }
  for (const room of shell.rooms) if (room.kind === "lift" || room.kind === "shaft" || room.kind === "ramp") note("core", room.area);
  // Rooms built inside the open floor take their area from it.
  const work = Math.max(0, (groups.get("work")?.area ?? 0) - added);
  // A few desks stand in offices and cabins, whose area is counted with those rooms.
  const standing = Math.min(deskArea, work);
  const lines: SpaceLine[] = [
    { use: "work", label: "Workstations", asked: brief.ws, placed: seats, unit: "desk", each: seats ? deskArea / seats : 0, area: standing },
    { use: "aisles", label: "Aisles and open floor", placed: 0, unit: "", each: seats ? (work - standing) / seats : 0, area: work - standing },
  ];
  for (const use of ["meeting", "cabin", "focus", "arrival", "social", "support", "core", "unknown"] as const) {
    const group = groups.get(use);
    const asked = use === "meeting" ? program.meetings : use === "cabin" ? program.cabins : undefined;
    if (!group && !asked) continue;
    lines.push({ use, label: LABELS[use], asked, placed: group?.rooms ?? 0, unit: "room", each: group ? group.area / group.rooms : 0, area: group?.area ?? 0 });
  }
  return { lines, carpet: shell.net, desks: seats, perPerson: seats ? (shell.net * SQFT_PER_M2) / seats : 0, asked: brief.density || densitySqftOf(option), holds: peopleAt(shell.net, brief.density || densitySqftOf(option)) };
}
