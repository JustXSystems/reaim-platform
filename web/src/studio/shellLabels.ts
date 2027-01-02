import { formatPlanArea, formatPlanSize, type PlanUnits } from "./planUnits";
import { polygonBox, pointInPolygon, type Ring } from "./roomShape";
import { inOutline, outward, type Shell, type ShellRoom } from "./shell";

type Pt = [number, number];
type Box = { x0: number; y0: number; x1: number; y1: number };

export type LabelLine = { text: string; bold: boolean };
/** A block of centred lines. The size is the height of the bold text in metres. */
export type PlacedLabel = { x: number; y: number; size: number; lines: LabelLine[] };
export type LabelStyle = {
  /** Largest and smallest text in metres. */
  max: number;
  min: number;
  /** Prints this in front of the room name, and alone where the name cannot fit. */
  number?: (room: ShellRoom) => string | undefined;
  /** The current name of a room, or null to leave it out. */
  name?: (room: ShellRoom) => string | null;
  /** Display units for the area and size under the name. */
  units?: PlanUnits;
};

export const NOTE_SCALE = 0.8;
export const LINE_STEP = 1.18;

const metres = (value: number) => value.toFixed(value < 10 ? 2 : 1);

/** Splits a name over lines no longer than the limit. A longer word keeps its own line. */
export function wrapName(name: string, limit: number) {
  const lines: string[] = [];
  for (const word of name.split(" ")) {
    const last = lines[lines.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= limit) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

export function roomNote(room: ShellRoom, units?: PlanUnits) {
  if (!units) return [`${room.area.toFixed(1)} m²`, `${metres(room.size[0])} × ${metres(room.size[1])} m`];
  return [formatPlanArea(room.area, units), formatPlanSize(room.size[0], room.size[1], units)];
}

/** Text width in Arial, a little on the wide side so names never touch a wall. */
const lineWidth = (line: LabelLine, size: number) => {
  let ems = 0;
  for (const char of line.text) ems += /[MWmw]/.test(char) ? 0.88 : /[A-Z&×]/.test(char) ? 0.74 : /[ .,'ijltfI-]/.test(char) ? 0.34 : 0.6;
  return ems * size * (line.bold ? 1 : 0.94 * NOTE_SCALE);
};

export function labelBox({ x, y, size, lines }: PlacedLabel): Box {
  const half = Math.max(...lines.map((line) => lineWidth(line, size))) / 2;
  const tall = (lines.length * size * LINE_STEP) / 2;
  return { x0: x - half, y0: y - tall, x1: x + half, y1: y + tall };
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const holds = (box: Box, [x, y]: Pt) => x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1;

/** True when the whole block sits on clear floor of its own room. */
function fits(box: Box, room: ShellRoom, solids: Array<{ ring: Ring; box: Box }>) {
  const [mx, my] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
  const rim: Pt[] = [[box.x0, box.y0], [mx, box.y0], [box.x1, box.y0], [box.x1, my], [box.x1, box.y1], [mx, box.y1], [box.x0, box.y1], [box.x0, my]];
  if (room.ring.some((point) => holds(box, point)) || !rim.every((point) => pointInPolygon(point, room.ring))) return false;
  if (room.holes.some((hole) => hole.some((point) => holds(box, point)) || pointInPolygon([mx, my], hole))) return false;
  return !solids.some((solid) => overlaps(solid.box, box) && (solid.ring.some((point) => holds(box, point)) || rim.some((point) => pointInPolygon(point, solid.ring))));
}

const boxOf = (ring: Ring): Box => {
  const box = polygonBox(ring);
  return { x0: box.x, y0: box.y, x1: box.x + box.w, y1: box.y + box.d };
};

const SHIFTS: Pt[] = [[0, 0], [0, 0.5], [0, -0.5], [0.7, 0], [-0.7, 0], [0, 1], [0, -1], [1.4, 0], [-1.4, 0], [1, 1], [-1, -1], [1, -1], [-1, 1], [2.4, 0], [-2.4, 0], [0, 2], [0, -2]];

/** Places every room name inside its own room, clear of columns, stairs, and other names. */
export function shellLabels(shell: Shell, style: LabelStyle): PlacedLabel[] {
  const placed: PlacedLabel[] = [];
  const taken: Box[] = [];
  const solids = [...shell.columns, ...shell.fixtures.map((fixture) => fixture.ring)].map((ring) => ({ ring, box: boxOf(ring) }));
  const sizes: number[] = [];
  for (let size = style.max; size > style.min; size *= 0.86) sizes.push(size);
  sizes.push(style.min);

  const place = (room: ShellRoom, at: Pt, contents: LabelLine[][][], last: LabelLine[] | null) => {
    const span = Math.max(room.size[0], room.size[1]);
    const roomBox = boxOf(room.ring);
    const near = solids.filter((solid) => overlaps(solid.box, roomBox));
    for (const wraps of contents) {
      for (const size of sizes) {
        for (const lines of wraps) {
          if (Math.max(...lines.map((line) => lineWidth(line, size))) > span) continue;
          for (const [dx, dy] of SHIFTS) {
            const label = { x: at[0] + dx, y: at[1] + dy, size, lines };
            const box = labelBox(label);
            if (taken.some((other) => overlaps(other, box)) || !fits(box, room, near)) continue;
            placed.push(label);
            taken.push(box);
            return;
          }
        }
      }
    }
    if (!last) return;
    const label = { x: at[0], y: at[1], size: style.min, lines: last };
    placed.push(label);
    taken.push(labelBox(label));
  };

  // Small rooms have one place for their name. Large ones can move it.
  for (const room of [...shell.rooms].sort((left, right) => left.area - right.area)) {
    const name = style.name ? style.name(room) : room.name;
    if (name === null) continue;
    const mark = style.number?.(room);
    const bold = (text: string): LabelLine => ({ text, bold: true });
    const full = mark ? `${mark} ${name}` : name;
    const wraps = [...new Map([40, 16, 11, 7].map((limit) => wrapName(full, limit)).map((lines) => [lines.join("\n"), lines.map(bold)])).values()];
    const [area, size] = roomNote(room, style.units).map((text): LabelLine => ({ text, bold: false }));
    const plain = room.kind === "lift" || room.kind === "shaft";
    const contents = plain ? [wraps] : [wraps.map((lines) => [...lines, area, size]), wraps.map((lines) => [...lines, area]), wraps];
    if (mark) contents.push([[bold(mark)]]);
    place(room, room.at, contents, mark ? [bold(mark)] : plain ? null : wraps[wraps.length - 1]);
    for (const zone of room.zones ?? []) place(room, zone.at, [[40, 16, 11].map((limit) => wrapName(zone.name, limit).map(bold))], [bold(zone.name)]);
  }
  return placed;
}

/** ENTRY and EXIT marks, standing just outside their doors with the way in or out. */
export function doorMarks(shell: Shell) {
  return shell.doors.flatMap((door) => {
    if (door.kind !== "entry" && door.kind !== "exit") return [];
    const out = outward(shell, door);
    const at = (reach: number): Pt => [door.at[0] + out[0] * reach, door.at[1] + out[1] * reach];
    const [from, to] = door.kind === "entry" ? [at(1.15), at(0.35)] : [at(0.35), at(1.15)];
    const text = at(1.15 + 0.35 + Math.abs(out[0]) * 0.75);
    return [{ kind: door.kind, text, from, to }];
  });
}

export type EdgeDimension = { a: Pt; b: Pt; text: Pt; angle: number; metres: number; curved: boolean };

type Side = { a: Pt; b: Pt; metres: number; curved: boolean; points: Pt[]; edge: [Pt, Pt] };
const gap = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const heading = (a: Pt, b: Pt) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const turnBetween = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** The deepest door recess or pier that interrupts a wall without ending it, in metres. */
const RECESS = 0.8;
const RECESS_WIDTH = 2.5;

/** True when two straight sides are one wall with a recess or pier between them. */
function sameWall(left: Side, right: Side) {
  if (left.curved || right.curved || left.metres < RECESS || right.metres < RECESS || gap(left.b, right.a) > RECESS_WIDTH) return false;
  const dir = heading(left.a, left.b);
  const drift = (right.b[1] - left.a[1]) * Math.cos(dir) - (right.b[0] - left.a[0]) * Math.sin(dir);
  const ahead = (right.a[0] - left.b[0]) * Math.cos(dir) + (right.a[1] - left.b[1]) * Math.sin(dir);
  return ahead > 0.05 && Math.abs(turnBetween(dir, heading(right.a, right.b))) < 0.03 && Math.abs(drift) < 0.35;
}

const joinSides = (left: Side, right: Side): Side => ({ ...left, b: right.b, metres: gap(left.a, right.b), points: [left.a, right.b] });

/** Walks around a ring and joins its edges into straight or gently curved sides. */
function sidesOf(ring: Ring): Side[] {
  const count = ring.length;
  const dirs = ring.map((a, index) => heading(a, ring[(index + 1) % count]));
  const bend = (index: number) => turnBetween(dirs[index], dirs[(index + 1) % count]);
  // Start at a real corner so a curve is never cut in two.
  const first = Math.max(0, ring.findIndex((_, index) => Math.abs(bend((index + count - 1) % count)) > 0.3));
  const sides: Side[] = [];
  for (let step = 0; step < count; ) {
    const points: Pt[] = [ring[(first + step) % count]];
    let way = 0;
    for (;;) {
      const index = (first + step) % count;
      points.push(ring[(index + 1) % count]);
      step += 1;
      const turn = bend(index);
      if (step >= count || Math.abs(turn) > 0.14 || (Math.abs(turn) > 0.03 && turn * way < 0)) break;
      if (Math.abs(turn) > 0.03) way = turn;
    }
    const [a, b] = [points[0], points[points.length - 1]];
    const metres = points.slice(1).reduce((sum, point, index) => sum + gap(points[index], point), 0);
    sides.push({ a, b, metres, curved: metres - gap(a, b) > 0.02, points, edge: [points[0], points[1]] });
  }
  const walls: Side[] = [];
  for (const side of sides) {
    const last = walls[walls.length - 1];
    if (last && sameWall(last, side)) walls[walls.length - 1] = joinSides(last, side);
    // The short returns of a recess are passed over, so the wall after it can join the wall before.
    else if (!last || side.metres >= RECESS || side.curved) {
      const before = walls[walls.length - 2];
      if (before && gap(last.a, last.b) <= RECESS_WIDTH && sameWall(before, side)) walls.splice(-2, 2, joinSides(before, side));
      else walls.push(side);
    }
  }
  if (walls.length > 2 && sameWall(walls[walls.length - 1], walls[0])) walls[0] = joinSides(walls.pop()!, walls[0]);
  return walls;
}

/** Lengths along the outer face: each long straight side, and each curved side along its curve. */
export function outlineDimensions(shell: Shell, offset = 0.9): EdgeDimension[] {
  const out: EdgeDimension[] = [];
  const marks = doorMarks(shell).flatMap((mark) => [mark.text, mark.from]);
  const upright = (angle: number) => (Math.cos(angle) < -1e-6 ? angle + Math.PI : angle);
  for (const { a, b, metres, curved, points, edge } of shell.outline.flatMap(sidesOf)) {
    if (metres < 3) continue;
    const spot = (share: number) => {
      let left = metres * share;
      let index = 0;
      while (index < points.length - 2 && left > gap(points[index], points[index + 1])) {
        left -= gap(points[index], points[index + 1]);
        index += 1;
      }
      const [from, to] = [points[index], points[index + 1]];
      const part = left / Math.max(gap(from, to), 1e-9);
      return { at: [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part] as Pt, dir: heading(from, to) };
    };
    // The figure slides along its side when an entry or exit mark stands in the middle.
    const { at, dir } = [0.5, 0.25, 0.75].map(spot).find((item) => !marks.some((mark) => gap(mark, item.at) < 2.4)) ?? spot(0.5);
    const face = heading(...edge);
    const middle: Pt = [(edge[0][0] + edge[1][0]) / 2, (edge[0][1] + edge[1][1]) / 2];
    const side = inOutline(shell, [middle[0] - Math.sin(face) * 0.05, middle[1] + Math.cos(face) * 0.05]) ? -1 : 1;
    const angle = heading(a, b);
    const [nx, ny] = [-Math.sin(angle) * offset * side, Math.cos(angle) * offset * side];
    const lean = curved ? dir : angle;
    const text: Pt = [at[0] - Math.sin(lean) * offset * side, at[1] + Math.cos(lean) * offset * side];
    // Lengths deep in a notch would land on another part of the building.
    if (inOutline(shell, text) || out.some((other) => gap(other.text, text) < 1.6)) continue;
    out.push({ a: [a[0] + nx, a[1] + ny], b: [b[0] + nx, b[1] + ny], text, angle: upright(lean), metres, curved });
  }
  return out;
}
