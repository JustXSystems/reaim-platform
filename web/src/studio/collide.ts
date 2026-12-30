import { pointInPolygon, polygonBox, type Ring } from "./roomShape";
import { inOutline, type Shell, type ShellDoor, type ShellRoom } from "./shell";
import type { Rect } from "./types";

type Pt = [number, number];

/** What an item runs into in a drawn building. */
export type ShellBlock = "outside" | "wall" | "column" | "glazing" | "fixture" | "stairs" | "lift" | "door";

const boxesMeet = (a: Rect, b: Rect) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.d && b.y <= a.y + a.d;

/** How deep two convex outlines overlap in metres. Zero or less means they are apart. */
export function overlapDepth(a: Ring, b: Ring) {
  let depth = Infinity;
  for (const ring of [a, b]) {
    for (let index = 0; index < ring.length; index += 1) {
      const p = ring[index];
      const q = ring[(index + 1) % ring.length];
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (length < 1e-9) continue;
      const nx = (q[1] - p[1]) / length;
      const ny = (p[0] - q[0]) / length;
      let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
      for (const point of a) {
        const value = point[0] * nx + point[1] * ny;
        if (value < a0) a0 = value;
        if (value > a1) a1 = value;
      }
      for (const point of b) {
        const value = point[0] * nx + point[1] * ny;
        if (value < b0) b0 = value;
        if (value > b1) b1 = value;
      }
      depth = Math.min(depth, Math.min(a1, b1) - Math.max(a0, b0));
      if (depth <= 0) return depth;
    }
  }
  return depth;
}

/** True when a line passes through a convex outline whose corners run clockwise on the plan. */
function enters(a: Pt, b: Pt, ring: Ring) {
  let from = 0;
  let to = 1;
  for (let index = 0; index < ring.length; index += 1) {
    const p = ring[index];
    const q = ring[index + 1 < ring.length ? index + 1 : 0];
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const start = dx * (a[1] - p[1]) - dy * (a[0] - p[0]);
    const end = dx * (b[1] - p[1]) - dy * (b[0] - p[0]);
    if (start <= 0 && end <= 0) return false;
    if (start < 0) from = Math.max(from, start / (start - end));
    else if (end < 0) to = Math.min(to, start / (start - end));
    if (from >= to) return false;
  }
  return true;
}

/** True when a convex outline crosses the line of a ring of any shape. */
export function crossesRing(item: Ring, ring: Ring) {
  const { x, y, w, d } = polygonBox(item);
  for (let index = 0; index < ring.length; index += 1) {
    const a = ring[index];
    const b = ring[index + 1 < ring.length ? index + 1 : 0];
    if ((a[0] < x && b[0] < x) || (a[0] > x + w && b[0] > x + w) || (a[1] < y && b[1] < y) || (a[1] > y + d && b[1] > y + d)) continue;
    if (enters(a, b, item)) return true;
  }
  return false;
}

/** True when a convex outline lies fully inside a ring of any shape. */
export const insideRing = (item: Ring, ring: Ring) => pointInPolygon(item[0], ring) && !crossesRing(item, ring);

type Solid = { kind: ShellBlock; ring: Ring; holes: Ring[]; box: Rect };
type Edge = { solid: number; a: Pt; b: Pt };
type ShellIndex = { solids: Solid[]; cells: Map<string, Edge[]> };

const CELL = 1;
const indexes = new WeakMap<Shell, ShellIndex>();

/** The floor a door needs: its swing, and room to walk through it from both sides. */
export function doorSpace(door: ShellDoor): Ring[] {
  const rings: Ring[] = door.leaves.map(({ hinge, jamb, tip }) => {
    const angle = ([x, y]: Pt) => Math.atan2(y - hinge[1], x - hinge[0]);
    const reach = Math.hypot(tip[0] - hinge[0], tip[1] - hinge[1]);
    const start = angle(jamb);
    const sweep = Math.atan2(Math.sin(angle(tip) - start), Math.cos(angle(tip) - start));
    return [hinge, ...Array.from({ length: 7 }, (_, step): Pt => [hinge[0] + Math.cos(start + (sweep * step) / 6) * reach, hinge[1] + Math.sin(start + (sweep * step) / 6) * reach])];
  });
  if (door.kind === "shaft") return rings;
  const [ux, uy] = [Math.cos(door.angle), Math.sin(door.angle)];
  const half = Math.max(0.35, door.width / 2 - 0.05);
  const deep = door.kind === "entry" || door.kind === "exit" ? 1.5 : 0.9;
  const at = (along: number, across: number): Pt => [door.at[0] + ux * along - uy * across, door.at[1] + uy * along + ux * across];
  rings.push([at(-half, -deep), at(half, -deep), at(half, deep), at(-half, deep)]);
  return rings;
}

function indexOf(shell: Shell): ShellIndex {
  const known = indexes.get(shell);
  if (known) return known;
  const solids: Solid[] = [];
  const add = (kind: ShellBlock, ring: Ring, holes: Ring[] = []) => solids.push({ kind, ring, holes, box: polygonBox(ring) });
  shell.outline.forEach((ring) => add("outside", ring));
  shell.columns.forEach((ring) => add("column", ring));
  shell.walls.forEach((wall) => add("wall", wall.ring, wall.holes));
  shell.glass.forEach((ring) => add("glazing", ring));
  shell.fixtures.forEach((fixture) => add("fixture", fixture.ring));
  shell.stairs.forEach((stair) => add("stairs", stair.ring));
  shell.rooms.filter((room) => room.kind === "lift" || room.kind === "shaft").forEach((room) => add("lift", room.ring));
  shell.doors.forEach((door) => doorSpace(door).forEach((ring) => add("door", ring)));
  const cells = new Map<string, Edge[]>();
  solids.forEach((solid, index) => {
    for (const ring of [solid.ring, ...solid.holes]) {
      ring.forEach((a, corner) => {
        const b = ring[(corner + 1) % ring.length];
        const edge: Edge = { solid: index, a, b };
        for (let x = Math.floor(Math.min(a[0], b[0]) / CELL); x <= Math.floor(Math.max(a[0], b[0]) / CELL); x += 1) {
          for (let y = Math.floor(Math.min(a[1], b[1]) / CELL); y <= Math.floor(Math.max(a[1], b[1]) / CELL); y += 1) {
            const key = `${x},${y}`;
            const list = cells.get(key);
            if (list) list.push(edge);
            else cells.set(key, [edge]);
          }
        }
      });
    }
  });
  const index = { solids, cells };
  indexes.set(shell, index);
  return index;
}

/** The first thing a convex outline runs into, or null when it stands on clear floor. */
export function shellBlock(shell: Shell, item: Ring, ignore: ShellBlock[] = []): ShellBlock | null {
  const { solids, cells } = indexOf(shell);
  const box = polygonBox(item);
  const centre: Pt = [box.x + box.w / 2, box.y + box.d / 2];
  if (!ignore.includes("outside") && !inOutline(shell, centre)) return "outside";
  let worst = solids.length;
  for (let x = Math.floor(box.x / CELL); x <= Math.floor((box.x + box.w) / CELL); x += 1) {
    for (let y = Math.floor(box.y / CELL); y <= Math.floor((box.y + box.d) / CELL); y += 1) {
      for (const edge of cells.get(`${x},${y}`) ?? []) {
        if (edge.solid < worst && !ignore.includes(solids[edge.solid].kind) && enters(edge.a, edge.b, item)) worst = edge.solid;
      }
    }
  }
  // An item can also stand wholly within something solid without touching its edge.
  for (let index = 0; index < worst; index += 1) {
    const solid = solids[index];
    if (solid.kind === "outside" || ignore.includes(solid.kind) || !boxesMeet(solid.box, box)) continue;
    if (pointInPolygon(centre, solid.ring) && !solid.holes.some((hole) => pointInPolygon(centre, hole))) worst = index;
  }
  return worst < solids.length ? solids[worst].kind : null;
}

/** True when an item stands on the clear floor of one drawn room. */
export const inShellRoom = (room: ShellRoom, item: Ring) => insideRing(item, room.ring) && !room.holes.some((hole) => crossesRing(item, hole) || pointInPolygon(item[0], hole) || pointInPolygon(hole[0], item));
