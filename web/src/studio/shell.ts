import type { Ring } from "./roomShape";
import type { RoomKind } from "./types";

type Pt = [number, number];

export type ShellSpaceKind = RoomKind | "lift" | "shaft" | "ramp";

/** One enclosed space, measured to the faces of the walls around it. */
export type ShellRoom = {
  name: string;
  kind: ShellSpaceKind;
  ring: Ring;
  /** Columns and cores standing inside the space. */
  holes: Ring[];
  /** Clear floor area in square metres. */
  area: number;
  /** Clear length and width along the space's own axis. */
  size: [number, number];
  /** Direction of the long side in radians. */
  angle: number;
  /** Where the name sits, clear of walls. */
  at: Pt;
  /** True when the drawing prints this name. */
  printed: boolean;
  /** Other names printed in the same open space. */
  zones?: Array<{ name: string; at: Pt }>;
};

export type ShellDoor = {
  kind: "door" | "glass" | "entry" | "exit" | "shaft";
  /** One or two leaves. The leaf runs from the hinge to the tip and closes on the jamb. */
  leaves: Array<{ hinge: Pt; jamb: Pt; tip: Pt }>;
  /** Centre of the opening. */
  at: Pt;
  width: number;
  /** Direction of the opening in radians. */
  angle: number;
};

export type ShellWall = { ring: Ring; holes: Ring[]; kind: "base" | "partition" };
export type ShellFixture = { kind: "wc" | "basin" | "urinal" | "other"; ring: Ring; at: Pt };
export type ShellStair = { ring: Ring; treads: Array<[Pt, Pt]> };

/** The building read from a CAD drawing, in studio metres with y down. */
export type Shell = {
  W: number;
  D: number;
  /** Outer face of the building. It can have any shape, and more than one part. */
  outline: Ring[];
  walls: ShellWall[];
  columns: Ring[];
  glass: Ring[];
  doors: ShellDoor[];
  stairs: ShellStair[];
  fixtures: ShellFixture[];
  rooms: ShellRoom[];
  /** Area inside the outer face, walls included. */
  gross: number;
  /** Clear area of every space. */
  net: number;
  /** Anything the reader could not settle. Shown to the user, never hidden. */
  issues: string[];
};

export function mapShell(shell: Shell, move: (point: Pt) => Pt, size: { W: number; D: number; area: number; length: number; turn: number }): Shell {
  const ring = (points: Ring) => points.map(move);
  const turned = (angle: number) => (((angle + size.turn) % Math.PI) + Math.PI) % Math.PI;
  return {
    ...shell,
    W: size.W,
    D: size.D,
    outline: shell.outline.map(ring),
    walls: shell.walls.map((wall) => ({ ...wall, ring: ring(wall.ring), holes: wall.holes.map(ring) })),
    columns: shell.columns.map(ring),
    glass: shell.glass.map(ring),
    doors: shell.doors.map((door) => ({
      ...door,
      leaves: door.leaves.map((leaf) => ({ hinge: move(leaf.hinge), jamb: move(leaf.jamb), tip: move(leaf.tip) })),
      at: move(door.at),
      width: door.width * size.length,
      angle: turned(door.angle),
    })),
    stairs: shell.stairs.map((stair) => ({ ring: ring(stair.ring), treads: stair.treads.map(([a, b]) => [move(a), move(b)]) })),
    fixtures: shell.fixtures.map((fixture) => ({ ...fixture, ring: ring(fixture.ring), at: move(fixture.at) })),
    rooms: shell.rooms.map((room) => ({
      ...room,
      ring: ring(room.ring),
      holes: room.holes.map(ring),
      at: move(room.at),
      angle: turned(room.angle),
      area: room.area * size.area,
      size: [room.size[0] * size.length, room.size[1] * size.length],
      ...(room.zones ? { zones: room.zones.map((zone) => ({ ...zone, at: move(zone.at) })) } : {}),
    })),
    gross: shell.gross * size.area,
    net: shell.net * size.area,
  };
}

export const moveShell = (shell: Shell, dx: number, dy: number, W = shell.W, D = shell.D) =>
  mapShell(shell, ([x, y]) => [x + dx, y + dy], { W, D, area: 1, length: 1, turn: 0 });

export const scaleShell = (shell: Shell, sx: number, sy: number) =>
  mapShell(shell, ([x, y]) => [x * sx, y * sy], { W: shell.W * sx, D: shell.D * sy, area: sx * sy, length: Math.sqrt(sx * sy), turn: 0 });

/** Turns the plan a quarter clockwise. */
export const turnShell = (shell: Shell) =>
  mapShell(shell, ([x, y]) => [shell.D - y, x], { W: shell.D, D: shell.W, area: 1, length: 1, turn: Math.PI / 2 });

const number = (value: unknown) => Number.isFinite(Number(value));
const isPoint = (value: unknown): value is Pt => Array.isArray(value) && value.length === 2 && number(value[0]) && number(value[1]);
const isRing = (value: unknown): value is Ring => Array.isArray(value) && value.length >= 3 && value.length <= 5000 && value.every(isPoint);
const isRings = (value: unknown) => Array.isArray(value) && value.length <= 5000 && value.every(isRing);
const every = (value: unknown, test: (item: Record<string, unknown>) => boolean) => Array.isArray(value) && value.length <= 5000 && value.every((item) => item && typeof item === "object" && test(item));

/** Accepts a structure from a saved project only when every part is well formed. */
export function cleanShell(value: unknown): Shell | undefined {
  const shell = value as Partial<Shell> | undefined;
  if (!shell || typeof shell !== "object") return undefined;
  const valid =
    number(shell.W) && number(shell.D) && number(shell.gross) && number(shell.net) &&
    isRings(shell.outline) && isRings(shell.columns) && isRings(shell.glass) &&
    every(shell.walls, (wall) => isRing(wall.ring) && isRings(wall.holes)) &&
    every(shell.doors, (door) => isPoint(door.at) && number(door.width) && number(door.angle) && every(door.leaves, (leaf) => isPoint(leaf.hinge) && isPoint(leaf.jamb) && isPoint(leaf.tip))) &&
    every(shell.stairs, (stair) => isRing(stair.ring) && Array.isArray(stair.treads) && stair.treads.every((tread) => Array.isArray(tread) && tread.length === 2 && tread.every(isPoint))) &&
    every(shell.fixtures, (fixture) => isRing(fixture.ring) && isPoint(fixture.at)) &&
    every(shell.rooms, (room) => typeof room.name === "string" && typeof room.kind === "string" && isRing(room.ring) && isRings(room.holes) && number(room.area) && number(room.angle) && isPoint(room.size) && isPoint(room.at) && (room.zones === undefined || every(room.zones, (zone) => typeof zone.name === "string" && isPoint(zone.at)))) &&
    Array.isArray(shell.issues);
  return valid ? ({ ...shell, issues: shell.issues!.map(String).slice(0, 40) } as Shell) : undefined;
}
