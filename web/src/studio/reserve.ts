import { isRoom } from "./catalog";
import { doorAt, hit, rect } from "./geometry";
import type { Entity, LayoutLimits, Rect } from "./types";

const OUT = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] } as const;

/** Space kept clear in front of an exit. */
export function exitApproach(exit: { x: number; y: number; width: number }, W: number, D: number, corridor: number): Rect {
  const size = Math.max(corridor, exit.width);
  const half = size / 2;
  if (exit.y >= D - 0.6) return { x: exit.x - half, y: D - size, w: size, d: size };
  if (exit.y <= 0.6) return { x: exit.x - half, y: 0, w: size, d: size };
  if (exit.x <= 0.6) return { x: 0, y: exit.y - half, w: size, d: size };
  if (exit.x >= W - 0.6) return { x: W - size, y: exit.y - half, w: size, d: size };
  return { x: exit.x - half, y: exit.y - half, w: size, d: size };
}

/** A corridor from an exit straight into the floor. */
export function exitLane(exit: { x: number; y: number; width: number }, W: number, D: number, corridor: number, depth: number): Rect {
  const size = Math.max(corridor, exit.width);
  const half = size / 2;
  if (exit.y >= D - 0.6) return { x: exit.x - half, y: D - depth, w: size, d: depth };
  if (exit.y <= 0.6) return { x: exit.x - half, y: 0, w: size, d: depth };
  if (exit.x <= 0.6) return { x: 0, y: exit.y - half, w: depth, d: size };
  if (exit.x >= W - 0.6) return { x: W - depth, y: exit.y - half, w: depth, d: size };
  return exitApproach(exit, W, D, corridor);
}

/** The corridor strip that runs along the door side of a room. */
export function doorLane(room: Entity, corridor: number): Rect {
  const box = rect(room);
  const side = room.door ?? "s";
  if (side === "s") return { x: box.x, y: box.y + box.d, w: box.w, d: corridor };
  if (side === "n") return { x: box.x, y: box.y - corridor, w: box.w, d: corridor };
  if (side === "e") return { x: box.x + box.w, y: box.y, w: corridor, d: box.d };
  return { x: box.x - corridor, y: box.y, w: corridor, d: box.d };
}

export function doorFront(room: Entity, depth: number): Rect {
  const door = doorAt(room);
  const [nx, ny] = OUT[room.door ?? "s"];
  const width = Math.max(room.dw ?? 0.9, 1);
  if (ny) return { x: door.x - width / 2, y: ny > 0 ? door.y : door.y - depth, w: width, d: depth };
  return { x: nx > 0 ? door.x : door.x - depth, y: door.y - width / 2, w: depth, d: width };
}

export function fixedZones(limits: LayoutLimits, W: number, D: number): Rect[] {
  return [...limits.core, ...limits.exits.map((exit) => exitLane(exit, W, D, limits.corridor, Math.min(Math.max(limits.corridor * 2, 4), Math.min(W, D) / 2)))];
}

export function roomLanes(entities: Entity[], corridor: number): Rect[] {
  return entities.filter((entity) => isRoom(entity) && entity.wall !== "open").map((room) => doorLane(room, corridor));
}

export function blockedBy(zones: Rect[], box: Rect) {
  return zones.some((zone) => hit(zone, box, 0.01));
}

/** Splits a band into the stretches left free by reserved zones. */
export function freeSpans(origin: number, span: number, cross: number, depth: number, alongX: boolean, zones: Rect[]): Array<[number, number]> {
  let spans: Array<[number, number]> = [[origin, origin + span]];
  const band = alongX ? { x: origin, y: cross - depth / 2, w: span, d: depth } : { x: cross - depth / 2, y: origin, w: depth, d: span };
  for (const zone of zones) {
    if (!hit(zone, band, 0.01)) continue;
    const a = alongX ? zone.x : zone.y;
    const b = a + (alongX ? zone.w : zone.d);
    spans = spans.flatMap(([s, e]): Array<[number, number]> => {
      if (b <= s || a >= e) return [[s, e]];
      const out: Array<[number, number]> = [];
      if (a > s) out.push([s, a]);
      if (b < e) out.push([b, e]);
      return out;
    });
  }
  return spans.filter(([s, e]) => e - s >= 1.5);
}
