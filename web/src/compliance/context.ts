import { clamp, isRoom } from "@/studio/catalog";
import { rect } from "@/studio/geometry";
import { pointInPolygon } from "@/studio/roomShape";
import { doorsOf, outsideDoors, type Shell } from "@/studio/shell";
import type { DoorSide, DoorSwing, Entity, LayoutDoc } from "@/studio/types";
import { DEFAULT_JURISDICTION, jurisdictionForCity, publishedPacks } from "./resolve";
import type { BuildingContext, ConstructionType, CoreArea, CoreKind, ExitKind, ExitPoint, Occupancy } from "./types";

export const OCCUPANCIES: Record<Occupancy, string> = {
  "E-1": "E-1 Office",
  "E-2": "E-2 Laboratory or research",
  "E-3": "E-3 IT park, data centre, or call centre",
  "E-4": "E-4 Telephone exchange",
  "E-5": "E-5 Broadcasting",
};

export const DEFAULT_DOOR_WIDTH = 0.9;
export const DEFAULT_EXIT_WIDTH = 1.2;
export const PERSONS_PER_STAIR = 150;
const STAIR_NAME = /stair/i;

const round2 = (value: number) => Math.round(value * 100) / 100;

export function defaultContext(city?: string): BuildingContext {
  return {
    jurisdiction: city ? jurisdictionForCity(city) : DEFAULT_JURISDICTION,
    occupancy: "E-1",
    construction: "1",
    airConditioned: true,
    sharedToilets: false,
    exits: [],
    core: [],
  };
}

function optional(value: unknown, min: number, max: number) {
  if (value === null || value === undefined || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? clamp(number, min, max) : undefined;
}

function pick<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

export function sanitizeContext(value: unknown, city?: string): BuildingContext {
  const base = defaultContext(city);
  if (!value || typeof value !== "object") return base;
  const input = value as Partial<BuildingContext>;
  const jurisdiction = typeof input.jurisdiction === "string" && publishedPacks().has(input.jurisdiction) ? input.jurisdiction : base.jurisdiction;
  const context: BuildingContext = {
    jurisdiction,
    occupancy: pick(input.occupancy, Object.keys(OCCUPANCIES) as Occupancy[], base.occupancy),
    construction: pick<ConstructionType>(input.construction, ["1", "2", "3", "4"], base.construction),
    airConditioned: input.airConditioned !== false,
    sharedToilets: input.sharedToilets === true,
    exits: (Array.isArray(input.exits) ? input.exits : []).slice(0, 12).flatMap((exit, index): ExitPoint[] => {
      const x = optional(exit?.x, 0, 200);
      const y = optional(exit?.y, 0, 200);
      if (x === undefined || y === undefined) return [];
      return [{
        id: typeof exit.id === "string" && exit.id ? exit.id.slice(0, 24) : `x${index + 1}`,
        x,
        y,
        width: optional(exit.width, 0.5, 6) ?? DEFAULT_EXIT_WIDTH,
        kind: pick<ExitKind>(exit.kind, ["door", "stair", "horizontal"], "door"),
        swing: pick(exit.swing, ["out", "in", "slide"] as const, "out"),
      }];
    }),
    core: (Array.isArray(input.core) ? input.core : []).slice(0, 80).flatMap((area, index): CoreArea[] => {
      const x = optional(area?.x, 0, 200);
      const y = optional(area?.y, 0, 200);
      const w = optional(area?.w, 0.1, 100);
      const d = optional(area?.d, 0.1, 100);
      if (x === undefined || y === undefined || w === undefined || d === undefined) return [];
      return [{
        id: typeof area.id === "string" && area.id ? area.id.slice(0, 24) : `c${index + 1}`,
        kind: pick<CoreKind>(area.kind, ["stair", "lift", "shaft", "column", "core"], "core"),
        x,
        y,
        w,
        d,
      }];
    }),
  };
  const height = optional(input.buildingHeight, 0, 500);
  const floor = optional(input.floorLevel, -5, 150);
  const ceiling = optional(input.ceilingHeight, 1.5, 20);
  if (height !== undefined) context.buildingHeight = height;
  if (floor !== undefined) context.floorLevel = Math.round(floor);
  if (ceiling !== undefined) context.ceilingHeight = ceiling;
  if (typeof input.sprinklered === "boolean") context.sprinklered = input.sprinklered;
  const staircases = optional(input.staircases, 0, 40);
  if (staircases !== undefined) context.staircases = Math.round(staircases);
  const headcount = optional(input.headcount, 0, 800);
  if (headcount !== undefined) context.headcount = Math.round(headcount);
  const femaleShare = optional(input.femaleShare, 0, 100);
  if (femaleShare !== undefined) context.femaleShare = Math.round(femaleShare);
  const fixtures = counts(input.fixtures, ["wc", "ewc", "basins", "accessible"]);
  if (fixtures) context.fixtures = fixtures;
  const drawn = counts(input.drawn, ["wc", "ewc", "basins", "accessible", "stairs"]);
  if (drawn) context.drawn = drawn;
  return context;
}

function counts<K extends string>(value: Partial<Record<K, number>> | undefined, keys: K[]) {
  if (!value || typeof value !== "object") return undefined;
  const out: Partial<Record<K, number>> = {};
  for (const key of keys) {
    const count = optional(value[key], 0, 200);
    if (count !== undefined) out[key] = Math.round(count);
  }
  return Object.keys(out).length ? out : undefined;
}

/** Replaces the counts read from an earlier drawing. */
export function withDrawnCounts(context: BuildingContext, drawn: NonNullable<BuildingContext["drawn"]>): BuildingContext {
  const next = { ...context };
  delete next.drawn;
  if (Object.keys(drawn).length) next.drawn = drawn;
  return next;
}

export function withPlanningHeadcount(context: BuildingContext, headcount: number): BuildingContext {
  const count = Math.round(Number(headcount));
  return Number.isFinite(count) && count > 0 ? { ...context, headcount: count } : context;
}

/** Counts tenant staircases from the entered value, or from stair cores, stair exits, and named stair rooms. Assumed door exits are ignored. */
export function tenantStairCount(context: BuildingContext, doc: LayoutDoc): number | undefined {
  if (context.staircases !== undefined && Number.isFinite(context.staircases)) return Math.max(0, Math.round(context.staircases));
  const cores = context.core.filter((area) => area.kind === "stair").length;
  const exits = context.exits.filter((exit) => exit.kind === "stair" && !exit.assumed).length;
  const rooms = doc.ents.filter((entity) => isRoom(entity) && STAIR_NAME.test(entity.name || "")).length;
  const counted = Math.max(cores, exits, rooms, context.drawn?.stairs ?? 0);
  return counted > 0 ? counted : undefined;
}

export function doorWidth(room: Entity) {
  return room.dw ?? DEFAULT_DOOR_WIDTH;
}

export function doorSwing(room: Entity): DoorSwing {
  return room.ds ?? "in";
}

export function sideOf(x: number, y: number, W: number, D: number): DoorSide | undefined {
  const edges: Array<[DoorSide, number]> = [["n", y], ["s", D - y], ["w", x], ["e", W - x]];
  const [side, gap] = edges.sort((a, b) => a[1] - b[1])[0];
  return gap <= 0.6 ? side : undefined;
}

/** Snaps a point near the perimeter onto the nearest edge. */
export function placeExit(x: number, y: number, W: number, D: number, id: string, width = DEFAULT_EXIT_WIDTH): ExitPoint {
  const px = clamp(x, 0, W);
  const py = clamp(y, 0, D);
  const edges: Array<[DoorSide, number]> = [["n", py], ["s", D - py], ["w", px], ["e", W - px]];
  const [side, gap] = edges.sort((a, b) => a[1] - b[1])[0];
  let ex = px;
  let ey = py;
  if (gap <= 1.5) {
    if (side === "n") ey = 0;
    if (side === "s") ey = D;
    if (side === "w") ex = 0;
    if (side === "e") ex = W;
  }
  return { id, x: round2(ex), y: round2(ey), width, kind: "door", swing: "out" };
}

export function nextExitId(exits: ExitPoint[]) {
  let index = exits.length + 1;
  while (exits.some((exit) => exit.id === `x${index}`)) index += 1;
  return `x${index}`;
}

export function inward(exit: ExitPoint, W: number, D: number): [number, number] {
  const side = exit.side ?? sideOf(exit.x, exit.y, W, D);
  if (side === "n") return [0, 1];
  if (side === "s") return [0, -1];
  if (side === "w") return [1, 0];
  if (side === "e") return [-1, 0];
  return [0, 0];
}

function perimeter(W: number, D: number, step = 0.5) {
  const points: Array<{ x: number; y: number; side: DoorSide }> = [];
  for (let x = 1; x <= W - 1; x += step) points.push({ x, y: D, side: "s" }, { x, y: 0, side: "n" });
  for (let y = 1; y <= D - 1; y += step) points.push({ x: 0, y, side: "w" }, { x: W, y, side: "e" });
  return points;
}

/** Chooses remote exits on open stretches of the perimeter when none were placed. */
export function assumedExits(doc: LayoutDoc, count = 2, width = DEFAULT_EXIT_WIDTH): ExitPoint[] {
  const { W, D } = doc;
  const enclosed = doc.ents.filter((entity) => isRoom(entity) && entity.wall !== "open").map(rect);
  const open = perimeter(W, D).filter(({ x, y, side }) => {
    const [ix, iy] = side === "s" ? [0, -1] : side === "n" ? [0, 1] : side === "w" ? [1, 0] : [-1, 0];
    for (const along of [-width / 2, 0, width / 2]) {
      for (const depth of [0.2, 1.2]) {
        const px = x + ix * depth + (iy ? along : 0);
        const py = y + iy * depth + (ix ? along : 0);
        if (enclosed.some((box) => px > box.x && px < box.x + box.w && py > box.y && py < box.y + box.d)) return false;
      }
    }
    return true;
  });
  const reception = doc.ents.find((entity) => entity.k === "reception");
  const anchor = { x: reception?.x ?? W / 2, y: D };
  const candidates = open.length ? open : perimeter(W, D);
  const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
  const chosen = [candidates.reduce((best, point) => (distance(point, anchor) < distance(best, anchor) ? point : best), candidates[0] ?? { x: W / 2, y: D, side: "s" as DoorSide })];
  const samples: Array<{ x: number; y: number }> = [];
  const step = Math.max(2, Math.sqrt((W * D) / 150));
  for (let x = step / 2; x < W; x += step) for (let y = step / 2; y < D; y += step) samples.push({ x, y });
  const walkTo = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const reach = samples.map((sample) => walkTo(sample, chosen[0]));
  const pool = candidates.filter((_, index) => index % 2 === 0);
  while (chosen.length < count) {
    let best: (typeof candidates)[number] | undefined;
    let score = Infinity;
    for (const point of pool) {
      if (chosen.some((other) => distance(point, other) < Math.min(8, Math.hypot(W, D) / 3))) continue;
      let worst = 0;
      let sum = 0;
      samples.forEach((sample, index) => {
        const value = Math.min(reach[index], walkTo(sample, point));
        worst = Math.max(worst, value);
        sum += value;
      });
      const total = worst * 4 + sum / samples.length;
      if (total < score) {
        score = total;
        best = point;
      }
    }
    if (!best) break;
    chosen.push(best);
    const picked = best;
    samples.forEach((sample, index) => (reach[index] = Math.min(reach[index], walkTo(sample, picked))));
  }
  return chosen.map((point, index) => ({ id: `a${index + 1}`, x: round2(point.x), y: round2(point.y), side: point.side, width, kind: "door", swing: "out", assumed: true }));
}

export function assumedExitCount(W: number, D: number) {
  return clamp(Math.ceil((W + D) / 36), 2, 8);
}

/**
 * Staircases with a drawn door, one exit each. They lead out of an upper floor.
 * On the floor with the street entrance they only lead up, so they are not counted there.
 */
function stairExits(shell: Shell | undefined, context: BuildingContext): ExitPoint[] {
  if (!shell || (context.floorLevel ?? (outsideDoors(shell).some((door) => door.kind === "entry") ? 0 : 1)) === 0) return [];
  return shell.rooms.filter((room) => room.kind === "staircase").flatMap((room) => {
    const best = doorsOf(shell, room).filter(({ door }) => door.kind !== "entry" && door.kind !== "exit").sort((a, b) => b.door.width - a.door.width)[0];
    return best ? [{ door: best.door, ring: room.ring }] : [];
  }).map(({ door, ring }, index) => ({
    id: `s${index + 1}`,
    x: door.at[0],
    y: door.at[1],
    width: door.width,
    kind: "stair" as const,
    swing: !door.leaves.length ? ("slide" as const) : pointInPolygon(door.leaves[0].tip, ring) ? ("out" as const) : ("in" as const),
    assumed: false,
  }));
}

/** The ways out that a drawing shows: outside doors, then staircases. */
export function drawnExits(doc: LayoutDoc, context: BuildingContext): ExitPoint[] {
  return [
    ...outsideDoors(doc.shell).map((door, index): ExitPoint => ({ id: `d${index + 1}`, x: door.at[0], y: door.at[1], width: door.width, kind: "door", swing: "out", side: sideOf(door.at[0], door.at[1], doc.W, doc.D), assumed: false })),
    ...stairExits(doc.shell, context),
  ];
}

/** Where people arrive. On a drawn building these are the outside doors, when it has any. */
export function entrances(context: BuildingContext, doc: LayoutDoc): ExitPoint[] {
  const exits = effectiveExits(context, doc);
  if (context.exits.length) return exits;
  const doors = exits.filter((exit) => exit.kind !== "stair");
  return doors.length ? doors : exits;
}

export function effectiveExits(context: BuildingContext, doc: LayoutDoc, width = DEFAULT_EXIT_WIDTH): ExitPoint[] {
  if (!context.exits.length) {
    // The drawing shows the real doors, so none are assumed.
    const drawn = drawnExits(doc, context);
    if (drawn.length) return drawn;
    if (doc.exits?.length) {
      return doc.exits.map((exit, index) => ({ id: `a${index + 1}`, x: exit.x, y: exit.y, width: Math.max(exit.width, width), kind: "door", swing: "out", side: sideOf(exit.x, exit.y, doc.W, doc.D), assumed: true }));
    }
    return assumedExits(doc, assumedExitCount(doc.W, doc.D), width);
  }
  return context.exits.map((exit) => {
    const x = clamp(exit.x, 0, doc.W);
    const y = clamp(exit.y, 0, doc.D);
    return { ...exit, x, y, side: sideOf(x, y, doc.W, doc.D) };
  });
}
