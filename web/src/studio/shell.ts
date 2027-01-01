import { pointInPolygon, polygonPerimeter, type Ring } from "./roomShape";
import type { Entity, LayoutDoc, RoomKind } from "./types";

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

type Floor = Pick<LayoutDoc, "W" | "D" | "shell">;

/** Floor area: inside the outer face of a drawn building, or the plain rectangle without one. */
export const floorArea = (doc: Floor) => doc.shell?.gross ?? doc.W * doc.D;
export const floorPerimeter = (doc: Floor) => (doc.shell ? doc.shell.outline.reduce((sum, ring) => sum + polygonPerimeter(ring), 0) : 2 * (doc.W + doc.D));

/** Doors that lead out of the building. */
export const outsideDoors = (shell: Shell | undefined) => (shell?.doors ?? []).filter((door) => door.kind === "entry" || door.kind === "exit");

export const inOutline = (shell: Shell, point: Pt) => shell.outline.some((ring) => pointInPolygon(point, ring));

/** Which way is out, seen from an outside door. */
export function outward(shell: Shell, door: ShellDoor): Pt {
  const [nx, ny] = [-Math.sin(door.angle), Math.cos(door.angle)];
  return inOutline(shell, [door.at[0] + nx * 0.6, door.at[1] + ny * 0.6]) ? [-nx, -ny] : [nx, ny];
}

/** The drawn space a room still matches. A room that was reshaped or added has none. */
export function shellRoomOf(shell: Shell | undefined, room: Entity): ShellRoom | undefined {
  const poly = room.poly;
  if (!shell || !poly) return undefined;
  return shell.rooms.find((item) => item.ring.length === poly.length && item.ring.every(([x, y], index) => Math.abs(x - poly[index][0]) < 0.002 && Math.abs(y - poly[index][1]) < 0.002));
}

/** The doors of a drawn room, each with the direction that leads out of it. */
export function doorsOf(shell: Shell, room: ShellRoom): Array<{ door: ShellDoor; out: Pt }> {
  return shell.doors.flatMap((door) => {
    if (door.kind === "shaft") return [];
    const [nx, ny] = [-Math.sin(door.angle), Math.cos(door.angle)];
    const holds = (side: number) => [0.3, 0.5].some((reach) => pointInPolygon([door.at[0] + nx * reach * side, door.at[1] + ny * reach * side], room.ring));
    const [front, back] = [holds(1), holds(-1)];
    return front === back ? [] : [{ door, out: front ? ([-nx, -ny] as Pt) : ([nx, ny] as Pt) }];
  });
}

/** Marks the cells nobody can stand on: outside the building, and in its walls, columns, and glazing. */
export function shellBlocked(shell: Shell, g: number, nx: number, ny: number) {
  const blocked = new Uint8Array(nx * ny).fill(1);
  const sweep = (rings: Ring[], value: number) => {
    for (let j = 0; j < ny; j += 1) {
      const y = (j + 0.5) * g;
      const cuts: number[] = [];
      for (const ring of rings) {
        ring.forEach(([x1, y1], index) => {
          const [x2, y2] = ring[(index + 1) % ring.length];
          if (y1 > y !== y2 > y) cuts.push(x1 + ((x2 - x1) * (y - y1)) / (y2 - y1));
        });
      }
      cuts.sort((left, right) => left - right);
      for (let index = 0; index + 1 < cuts.length; index += 2) {
        for (let i = Math.max(0, Math.ceil(cuts[index] / g - 0.5)); i < nx && (i + 0.5) * g < cuts[index + 1]; i += 1) blocked[j * nx + i] = value;
      }
    }
  };
  const mark = (x: number, y: number, value: number) => {
    const [i, j] = [Math.floor(x / g), Math.floor(y / g)];
    if (i >= 0 && j >= 0 && i < nx && j < ny) blocked[j * nx + i] = value;
  };
  const along = (a: Pt, b: Pt, value: number) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (g / 3)));
    for (let step = 0; step <= steps; step += 1) mark(a[0] + ((b[0] - a[0]) * step) / steps, a[1] + ((b[1] - a[1]) * step) / steps, value);
  };
  for (const ring of shell.outline) sweep([ring], 0);
  for (const room of shell.rooms) if (room.kind === "lift" || room.kind === "shaft") sweep([room.ring], 1);
  // Thin walls can slip between cell centres, so their edges count as well.
  for (const rings of [...shell.walls.map((wall) => [wall.ring, ...wall.holes]), ...shell.columns.map((ring) => [ring]), ...shell.glass.map((ring) => [ring])]) {
    sweep(rings, 1);
    for (const ring of rings) ring.forEach((point, index) => along(point, ring[(index + 1) % ring.length], 1));
  }
  for (const door of shell.doors) {
    if (door.kind === "shaft") continue;
    const reach = Math.max(0.15, door.width / 2 - 0.2);
    const [cx, cy] = [Math.cos(door.angle), Math.sin(door.angle)];
    for (const side of [-0.3, -0.15, 0, 0.15, 0.3]) {
      const at = (part: number): Pt => [door.at[0] + cx * part - cy * side, door.at[1] + cy * part + cx * side];
      along(at(-reach), at(reach), 0);
    }
  }
  return blocked;
}

const number = (value: unknown) => typeof value === "number" && Number.isFinite(value);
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
