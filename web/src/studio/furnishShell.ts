import { fixtureRates } from "@/compliance/constraints";
import { defaultContext, entrances } from "@/compliance/context";
import { buildFacts, cellAt, centre, copyFacts, distanceField, exitCell, INF, metres, nearestFree, occupantLoad, type Grid } from "@/compliance/facts";
import { genderSplit, urinalsFor, WALL_BACKED } from "@/compliance/measures/interior";
import { blockedTurns, closedWays, harmOf, passageNeeds, secondWay, turningKeeps } from "@/compliance/pinch";
import { deskTargets, wayWidths } from "@/compliance/ways";
import type { BuildingContext } from "@/compliance/types";
import { clearanceOf, facilityKit, FRONT_NEGATIVE, frontRing } from "@/knowledge/rules";
import { architectFor, schemeLabel, type ArchitectScheme } from "./architects";
import { FURNITURE, furnitureSpec, isRoom, onFloor, ROOMS, SQFT_PER_M2 } from "./catalog";
import { crossesRing, doorSpace, insideRing, overlapDepth, shellBlock } from "./collide";
import { DESK_DEPTH, FreeFloor, packDesks, wholeBlocks, type DeskPlan, type DeskSpot, type Obstacle, type Spacing } from "./deskBlocks";
import { boxRing, doorAt, footprint, solidRing, spin, turn } from "./geometry";
import { nextEntityId } from "./ids";
import { strategyFinish } from "./layout";
import { clockwise, edgeDistance, fromRings, grow, intersect, labelPoint, orientedBox, region, regionArea, shapeArea, shapesOf, tidyRing, wallEdges, type Shape, type WallEdge as Edge } from "./planGeometry";
import { closeRing, fitRoomToPoly, pointInPolygon, polygonArea, polygonBox, type Ring } from "./roomShape";
import { doorsOf, inOutline, shellRoomOf, type Shell } from "./shell";
import { countFixtures } from "./fixtures";
import { isTeamRoom, peopleNamed, roomUse, shellProgram, type SpaceProgram } from "./spaceProgram";
import type { Brief, Entity, FurnitureKind, LayoutDoc, OptionId, Rect, RoomKind, WallKind } from "./types";

/**
 * Furnishes a building read from a drawing. The walls, columns, doors, and rooms are never touched.
 * Every item follows the direction of its own room or wall, and is kept only when its true outline
 * stands on clear floor, off the walking lanes, and away from every door.
 */

type Pt = [number, number];
type Room = Entity & { k: RoomKind; w: number; d: number };
type Space = Shape & { room: Room; drawn: boolean; area: number; turn: number; doors: Pt[]; edges: Edge[] };
/** One item of a group, placed relative to the group's centre and direction. */
type Part = { k: FurnitureKind; x: number; y: number; q: number };
type Module = { w: number; d: number; parts: Part[] };
type Placed = { ring: Ring; box: Rect; front?: Ring; id?: string };
type Spot = { x: number; y: number; r: number };
type Rules = { pad?: number; front?: number; lanes?: boolean };

const QUARTER = Math.PI / 2;
/** Working clearance kept around a structural column, so a chair is not set against the pillar. */
const COLUMN_CLEAR = 0.35;

const wrapPi = (value: number) => {
  let next = value;
  while (next > Math.PI) next -= Math.PI * 2;
  while (next < -Math.PI) next += Math.PI * 2;
  return next;
};
const quarterOf = (angle: number) => ((((angle / QUARTER) % 1) + 1) % 1);
const snapQuarter = (q: number) => {
  const nearest = Math.round(q);
  return Math.abs(q - nearest) < 0.07 ? ((nearest % 1) + 1) % 1 : ((q % 1) + 1) % 1;
};
const sameQuarter = (left: number, right: number) => Math.min(Math.abs(left - right), 1 - Math.abs(left - right)) < 0.05;

type FacadeRun = { length: number; q: number; curved: boolean };

/** Straight wall runs, and the tessellated curves that should not set the desk grid. */
export function facadeRuns(ring: Ring): FacadeRun[] {
  const pts = closeRing(ring);
  const segs = pts
    .map((a, index) => {
      const b = pts[(index + 1) % pts.length];
      return { length: Math.hypot(b[0] - a[0], b[1] - a[1]), angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    })
    .filter((seg) => seg.length > 0.05);
  if (segs.length < 3) return [];
  const n = segs.length;
  const turns = segs.map((seg, index) => wrapPi(seg.angle - segs[(index - 1 + n) % n].angle));
  const mark = [0];
  for (const seg of segs) mark.push(mark[mark.length - 1] + seg.length);
  const total = mark[n] || 1;
  const headingAt = (distance: number) => {
    let left = ((distance % total) + total) % total;
    for (let index = 0; index < n; index += 1) {
      if (left <= segs[index].length || index === n - 1) return segs[index].angle;
      left -= segs[index].length;
    }
    return segs[0].angle;
  };
  const sharpNear = (mid: number) => {
    for (let index = 0; index < n; index += 1) {
      const gap = Math.min(Math.abs(mark[index] - mid), total - Math.abs(mark[index] - mid));
      if (gap <= 3.2 && Math.abs(turns[index]) > 0.42) return true;
    }
    return false;
  };
  const curvedSeg = segs.map((seg, index) => {
    const mid = mark[index] + seg.length / 2;
    if (sharpNear(mid)) return false;
    return Math.abs(wrapPi(headingAt(mid + 3) - headingAt(mid - 3))) > 0.12;
  });
  const runs: FacadeRun[] = [];
  const push = (length: number, angle: number, curved: boolean) => {
    runs.push({ length, q: snapQuarter(quarterOf(angle)), curved });
  };
  for (let index = 0; index < n; ) {
    const curved = curvedSeg[index];
    let length = segs[index].length;
    let sx = Math.cos(segs[index].angle) * segs[index].length;
    let sy = Math.sin(segs[index].angle) * segs[index].length;
    const angle = segs[index].angle;
    let next = index + 1;
    while (next < n && curvedSeg[next] === curved && (curved || Math.abs(wrapPi(segs[next].angle - angle)) < 0.14)) {
      length += segs[next].length;
      sx += Math.cos(segs[next].angle) * segs[next].length;
      sy += Math.sin(segs[next].angle) * segs[next].length;
      next += 1;
    }
    push(length, Math.atan2(sy, sx), curved);
    index = next;
  }
  if (runs.length > 1) {
    const first = runs[0];
    const last = runs[runs.length - 1];
    if (first.curved === last.curved && (first.curved || sameQuarter(first.q, last.q))) {
      first.length += last.length;
      runs.pop();
    }
  }
  return runs;
}

function curveShare(ring: Ring) {
  const runs = facadeRuns(ring);
  const total = runs.reduce((sum, run) => sum + run.length, 0) || 1;
  return runs.filter((run) => run.curved).reduce((sum, run) => sum + run.length, 0) / total;
}

/** True when the facade is a curve, so rooms gather in a core and loose seating may follow the glass. */
export function curvedPlate(ring: Ring) {
  return curveShare(ring) > 0.22 || !facadeRuns(ring).some((run) => !run.curved && run.length >= 4.8);
}

function clearColumn(ring: Ring): Ring {
  return shapesOf(grow(fromRings([ring]), COLUMN_CLEAR))[0]?.ring ?? ring;
}

/** How far a lane may stray from the middle of an aisle before it counts against a desk. */
const LANE_SLACK = 0.15;
/** The narrowest gap a person walks through at all. */
const SQUEEZE = 0.6;
/** Floor the chairs of two facing rows take between their worktops. */
const CHAIRS = 1.6;
/** Open floor one person needs: the desk, a share of the aisles, and the walk to it. */
const AREA_PER_DESK = 4.2;
/** Floor for meeting rooms and cabins worth giving up for one more desk, in square metres. */
const ROOM_PER_DESK = 20;
const r3 = (value: number) => Math.round(value * 1000) / 1000;
const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d;
const gap = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const single = (k: FurnitureKind, q = 0): Module => {
  const [w, d] = q % 2 ? [FURNITURE[k].d, FURNITURE[k].w] : [FURNITURE[k].w, FURNITURE[k].d];
  return { w, d, parts: [{ k, x: 0, y: 0, q }] };
};

/** Two boardroom tables end to end, for more people than one table seats. */
const LONG_TABLE: Module = { w: FURNITURE.meet12.w * 2, d: FURNITURE.meet12.d, parts: [{ k: "meet12", x: -FURNITURE.meet12.w / 2, y: 0, q: 0 }, { k: "meet12", x: FURNITURE.meet12.w / 2, y: 0, q: 0 }] };
/** A sofa with a table and two chairs facing it. */
const LOUNGE: Module = { w: 2.2, d: 3.2, parts: [{ k: "sofa", x: 0, y: 1.1, q: 0 }, { k: "coffee", x: 0, y: 0, q: 0 }, { k: "arm", x: -0.6, y: -1.1, q: 2 }, { k: "arm", x: 0.6, y: -1.1, q: 2 }] };
const SOFAS: Module = { w: 2.2, d: 3.2, parts: [{ k: "sofa", x: 0, y: 1.1, q: 0 }, { k: "coffee", x: 0, y: 0, q: 0 }, { k: "sofa", x: 0, y: -1.1, q: 2 }] };

const EMPTY = /corridor|passage|lift|elevator|stair|ramp|shaft|duct|riser|toilet|wash ?room|rest ?room|\bw\.?c\b|shower|janitor|house ?keep|electric|\belec\b|\bups\b|battery|\bpanel|\bmeter|\bahu\b|a\.h\.u|hvac|\bphe\b|\bfhr\b|pump|\bdg\b|plant room|prayer|terrace|balcony/i;
const SERVICE = new Set<RoomKind>(["wc", "menwc", "womenwc", "accessible", "staircase", "fireexit", "electrical", "housekeep", "lobby", "sitout"]);
const KEEP = new Set<RoomKind>(["reception", "pantry", "menwc", "womenwc", "accessible"]);
const washroomWidth = (closets: number, basins: number, urinals: number) => Math.round(Math.max(3.2, 1.1 + closets * 1.05 + urinals * 0.7, 0.5 + basins * 0.7) * 100) / 100;
const WORK = /work ?(station|space|area|bay)|open (office|plan|area)|office area|\bbay\b|\bhall\b|staff area|team area|bpo|production/i;
const DESKS = /faculty|\bcell\b|transport|security|admin|\bhr\b|human|finance|account|legal|procure|office|desk|staff|help ?desk|command|control|\bbms\b|\bcctv\b|surveillance|supervisor|coordinator|engineer/i;

/** The number of people or seats printed in a room name. */
export const seatsNamed = peopleNamed;

class Furnisher {
  readonly out: Entity[] = [];
  readonly added: Room[] = [];
  /** Rooms standing inside a drawn space: the user's own, then those added here. */
  private readonly inner: Array<{ room: Room; ring: Ring; box: Rect }> = [];
  readonly spaces: Space[] = [];
  readonly entries: Pt[];
  readonly scheme: ArchitectScheme;
  private readonly placed: Placed[] = [];
  private readonly keep: Array<{ ring: Ring; box: Rect }> = [];
  private grid!: Grid;
  private lane!: Uint8Array;
  seats = 0;
  private measured: { rooms: number; facts: ReturnType<typeof buildFacts>; starts: number[] } | null = null;
  /** Spaces no walk from outside reaches, because the drawing shows no way in. */
  readonly sealed = new Set<Space>();
  readonly program: SpaceProgram;
  /** What was decided about the desk blocks, for the notes. */
  readonly planned: Array<{ space: Space; desks: number; blocks: number; spacing: Spacing; across: boolean }> = [];
  /** True when rooms were gathered in a core because the outline has no long straight wall. */
  cored = false;
  /** Spare rooms a curved plate holds back until the desks have their ring of daylight. */
  private later: Array<{ k: RoomKind; name: string; w: number; d: number; near: boolean }> = [];
  private spareBudget = 0;
  private group: Placed[] | null = null;
  /** Floor that must stay free, because it is the only full-width way to some desk or door. */
  private held: Uint8Array | null = null;
  /** The passages the building guidelines ask for. */
  private readonly needs: ReturnType<typeof passageNeeds>;
  /** Free-floor maps already sampled for a space, reused while the obstacles stay the same. */
  private readonly floors = new Map<string, FreeFloor>();
  /** Bumped whenever the obstacles of the floor change, so a reused map is never out of date. */
  private floorStamp = 0;

  constructor(
    readonly shell: Shell,
    readonly source: LayoutDoc,
    readonly rooms: Room[],
    readonly parts: Entity[],
    readonly brief: Brief,
    readonly option: OptionId,
    readonly variation: number,
    readonly context: BuildingContext,
    /** The most floor the added rooms may take, in square metres. */
    readonly roomLimit = Infinity,
    /** How many of the most generous desk spacings to pass over. */
    readonly closer = 0,
  ) {
    this.needs = passageNeeds(source, context);
    this.scheme = architectFor(option, variation);
    this.program = shellProgram(brief, shell, option, source.ents.filter((entity) => isRoom(entity) && !source.made?.includes(entity.id)));
    for (const part of parts) this.block(footprint(part));
    for (const room of rooms) {
      this.spaces.push(this.spaceOf(room));
      if (!shellRoomOf(shell, room)) this.partition(room);
    }
    this.entries = entrances(context, source).map((exit): Pt => [exit.x, exit.y]);
    if (!this.entries.length) this.entries.push([source.W / 2, source.D / 2]);
    this.layLanes();
    this.keepTurns();
  }

  /** Keeps a turning circle free outside every door the empty building can serve. */
  private keepTurns() {
    const facts = buildFacts({ ...this.source, ents: [...this.rooms, ...this.added, ...this.parts] }, this.context, 10, undefined, true);
    for (const keep of turningKeeps(facts, this.needs.turning)) if (!this.keep.some((other) => other.box.x === keep.box.x && other.box.y === keep.box.y)) this.keep.push(keep);
    this.markFloor();
  }

  private block(ring: Ring) {
    this.placed.push({ ring, box: polygonBox(ring) });
    this.markFloor();
  }

  private partition(room: Room) {
    const ring = footprint(room);
    this.inner.push({ room, ring, box: polygonBox(ring) });
    this.markFloor();
  }

  private spaceOf(room: Room): Space {
    const drawn = shellRoomOf(this.shell, room);
    const shape: Shape = drawn ?? { ring: room.poly && room.poly.length >= 3 ? room.poly : boxRing(room.x, room.y, room.w, room.d, 0), holes: [] };
    const door = doorAt(room);
    if (!drawn && room.wall !== "open") {
      // A room without a drawn door keeps the floor on both sides of its own door clear.
      const [cos, sin] = [Math.cos(door.tilt), Math.sin(door.tilt)];
      const half = (room.dw ?? 0.9) / 2 + 0.05;
      const [a, b] = door.h ? [half, 1.1] : [1.1, half];
      const ring = ([[-a, -b], [a, -b], [a, b], [-a, b]] as Ring).map(([x, y]): Pt => [door.x + x * cos - y * sin, door.y + x * sin + y * cos]);
      this.keep.push({ ring, box: polygonBox(ring) });
      this.markFloor();
    }
    return {
      room,
      ring: shape.ring,
      holes: shape.holes,
      drawn: Boolean(drawn),
      area: drawn?.area ?? polygonArea(shape.ring),
      turn: (drawn?.angle ?? orientedBox(shape.ring).angle) / QUARTER,
      doors: drawn ? doorsOf(this.shell, drawn).map((item) => item.door.at) : room.wall === "open" ? [] : [[door.x, door.y]],
      edges: wallEdges(shape.ring),
    };
  }

  // ---------------- walking lanes ----------------

  /** Keeps a corridor's width clear on the way from every outside door to every room. */
  layLanes() {
    this.lane = this.walkways();
  }

  /** The walking lanes. With desks given, the lanes run through the aisles between them wherever that is possible. */
  private walkways(desks: DeskSpot[] = []) {
    const doc = { ...this.source, ents: [...this.rooms, ...this.added, ...this.parts] };
    // The walls only change when a room is added, so the floor is not measured again for every arrangement.
    if (this.measured?.rooms !== this.added.length) {
      const facts = buildFacts(doc, this.context);
      this.measured = { rooms: this.added.length, facts, starts: this.starts(facts, doc) };
    }
    const { facts, starts } = this.measured;
    const { grid } = facts;
    this.grid = grid;
    const lane = new Uint8Array(grid.nx * grid.ny);
    const width = this.laneWidth;
    const extra = new Float32Array(grid.nx * grid.ny);
    const weigh = (ring: Ring, value: number) => {
      const box = polygonBox(ring);
      for (let y = Math.max(0, Math.floor(box.y / grid.g)); y <= Math.min(grid.ny - 1, (box.y + box.d) / grid.g); y += 1) {
        for (let x = Math.max(0, Math.floor(box.x / grid.g)); x <= Math.min(grid.nx - 1, (box.x + box.w) / grid.g); x += 1) {
          const cell = y * grid.nx + x;
          if (extra[cell] < value && pointInPolygon(centre(grid, cell), ring)) extra[cell] = value;
        }
      }
    };
    if (desks.length) {
      const reach = width / 2 - LANE_SLACK;
      for (const desk of desks) weigh(boxRing(desk.x, desk.y, desk.w + reach * 2, DESK_DEPTH + reach * 2, desk.r), 9);
      for (const item of this.out) weigh(footprint(item, reach), 30);
    }
    const cost = new Float64Array(grid.nx * grid.ny).fill(Infinity);
    const from = new Int32Array(grid.nx * grid.ny).fill(-1);
    const heap = new Heap();
    for (const cell of starts) {
      cost[cell] = 0;
      heap.push(0, cell);
    }
    for (let item = heap.pop(); item; item = heap.pop()) {
      const [value, cell] = item;
      if (value > cost[cell]) continue;
      const x = cell % grid.nx;
      const y = (cell - x) / grid.nx;
      for (let dy = -1; dy < 2; dy += 1) {
        for (let dx = -1; dx < 2; dx += 1) {
          const [X, Y] = [x + dx, y + dy];
          if ((!dx && !dy) || X < 0 || Y < 0 || X >= grid.nx || Y >= grid.ny) continue;
          const next = Y * grid.nx + X;
          if (grid.blocked[next] || (dx && dy && (grid.blocked[y * grid.nx + X] || grid.blocked[Y * grid.nx + x]))) continue;
          // Walking close to a wall costs more, so a lane keeps its full width wherever it can.
          const tight = Math.max(0, 1 - grid.clear[next] / (width / 2));
          // Lanes follow the walls around a large hall instead of cutting across the middle of it.
          const wide = desks.length ? 0 : Math.min(1, Math.max(0, grid.clear[next] - width) / 1.5);
          const total = value + (dx && dy ? Math.SQRT2 : 1) * (1 + tight * 4 + wide * 1.2 + extra[next]);
          if (total >= cost[next]) continue;
          cost[next] = total;
          from[next] = cell;
          heap.push(total, next);
        }
      }
    }
    // The aisles are drawn at full width, so the lane only has to follow them to within a grid step.
    const radius = desks.length ? width / 2 - LANE_SLACK : width / 2;
    const reach = Math.ceil(radius / grid.g);
    const mark = (cell: number) => {
      const x = cell % grid.nx;
      const y = (cell - x) / grid.nx;
      for (let dy = -reach; dy <= reach; dy += 1) {
        for (let dx = -reach; dx <= reach; dx += 1) {
          const [X, Y] = [x + dx, y + dy];
          if (X >= 0 && Y >= 0 && X < grid.nx && Y < grid.ny && Math.hypot(dx, dy) * grid.g <= radius) lane[Y * grid.nx + X] = 1;
        }
      }
    };
    const walkFrom = (cell: number) => {
      for (let at = cell; at >= 0; at = from[at]) mark(at);
    };
    for (const space of [...this.spaces]) {
      if (space.doors.length) {
        for (const [x, y] of space.doors) {
          const cell = nearestFree(grid, cellAt(grid, x, y), 1, (at) => cost[at] < Infinity);
          if (cell >= 0) walkFrom(cell);
        }
        continue;
      }
      // An open space is reached where the walk first enters it.
      let best = -1;
      const box = polygonBox(space.ring);
      for (let y = Math.floor(box.y / grid.g); y <= Math.min(grid.ny - 1, (box.y + box.d) / grid.g); y += 1) {
        for (let x = Math.floor(box.x / grid.g); x <= Math.min(grid.nx - 1, (box.x + box.w) / grid.g); x += 1) {
          const cell = y * grid.nx + x;
          if (y < 0 || x < 0 || cost[cell] === Infinity || (best >= 0 && cost[cell] >= cost[best])) continue;
          if (pointInPolygon(centre(grid, cell), space.ring)) best = cell;
        }
      }
      if (best >= 0) walkFrom(best);
    }
    return lane;
  }

  /** Where people start walking: the outside doors, and one point in every part of the floor those doors do not lead to. */
  private starts(facts: ReturnType<typeof buildFacts>, doc: LayoutDoc) {
    const { grid } = facts;
    const cells = entrances(this.context, this.source).map((exit) => exitCell(grid, exit, doc)).filter((cell) => cell >= 0);
    let reach = distanceField(grid, cells);
    this.sealed.clear();
    for (const space of [...this.spaces].sort((left, right) => right.area - left.area)) {
      const label = labelPoint(space);
      const own = (cell: number) => pointInPolygon(centre(grid, cell), space.ring) && !space.holes.some((hole) => pointInPolygon(centre(grid, cell), hole));
      const near = cellAt(grid, label.x, label.y);
      if (nearestFree(grid, near, 3, (cell) => own(cell) && reach[cell] < INF) >= 0) continue;
      const cell = nearestFree(grid, near, 3, own);
      if (cell < 0) continue;
      this.sealed.add(space);
      cells.push(cell);
      reach = distanceField(grid, cells);
    }
    return cells;
  }

  /** The walk over the floor as it is furnished now, with the item standing on every cell. */
  private walk() {
    const { grid } = this;
    const taken = new Int32Array(grid.nx * grid.ny).fill(-1);
    const blocked = Uint8Array.from(grid.blocked);
    this.out.forEach((item, index) => {
      if (!onFloor(item)) return;
      const ring = solidRing(item);
      const box = polygonBox(ring);
      for (let y = Math.max(0, Math.floor(box.y / grid.g) - 1); y <= Math.min(grid.ny - 1, (box.y + box.d) / grid.g + 1); y += 1) {
        for (let x = Math.max(0, Math.floor(box.x / grid.g) - 1); x <= Math.min(grid.nx - 1, (box.x + box.w) / grid.g + 1); x += 1) {
          const cell = y * grid.nx + x;
          if (blocked[cell] || !pointInPolygon(centre(grid, cell), ring, grid.g * 0.3)) continue;
          blocked[cell] = 1;
          taken[cell] = index;
        }
      }
    });
    return { taken, reach: distanceField({ ...grid, blocked }, this.measured!.starts) };
  }

  /** The cells a person would stand on to use an item. */
  private around(item: Entity) {
    const ring = footprint(item, 0.35);
    return ring.flatMap((a, index) => {
      const b = ring[(index + 1) % ring.length];
      const count = Math.max(1, Math.ceil(gap(a, b) / 0.25));
      return Array.from({ length: count }, (_, step): Pt => [a[0] + ((b[0] - a[0]) * step) / count, a[1] + ((b[1] - a[1]) * step) / count]);
    }).filter(([x, y]) => x > 0 && y > 0 && x < this.source.W && y < this.source.D).map(([x, y]) => cellAt(this.grid, x, y));
  }

  /** Opens an aisle that ends at a wall on both sides, by giving up the fewest desks that let people in. */
  private openAisles() {
    const { grid } = this;
    for (let pass = 0; pass < 12; pass += 1) {
      const { taken, reach } = this.walk();
      const shut = this.out.filter((item) => item.k === "desk" && !this.around(item).some((cell) => reach[cell] < INF));
      if (!shut.length) return;
      const goal = new Set(shut.flatMap((item) => this.around(item)).filter((cell) => !grid.blocked[cell] && taken[cell] < 0));
      const cost = new Float64Array(grid.nx * grid.ny).fill(Infinity);
      const from = new Int32Array(grid.nx * grid.ny).fill(-1);
      const heap = new Heap();
      for (const cell of this.measured!.starts) {
        cost[cell] = 0;
        heap.push(0, cell);
      }
      let end = -1;
      for (let item = heap.pop(); item && end < 0; item = heap.pop()) {
        const [value, cell] = item;
        if (value > cost[cell]) continue;
        if (goal.has(cell)) end = cell;
        const x = cell % grid.nx;
        for (const next of [x ? cell - 1 : -1, x < grid.nx - 1 ? cell + 1 : -1, cell - grid.nx, cell + grid.nx]) {
          if (next < 0 || next >= cost.length || grid.blocked[next]) continue;
          const other = taken[next];
          const total = value + 0.001 + (other < 0 || other === taken[cell] ? 0 : this.out[other].k === "desk" ? 1 : 3);
          if (total >= cost[next]) continue;
          cost[next] = total;
          from[next] = cell;
          heap.push(total, next);
        }
      }
      // Nothing leads there, so the desks go.
      const gone = new Set<Entity>(end < 0 ? shut : []);
      for (let at = end; at >= 0; at = from[at]) if (taken[at] >= 0) gone.add(this.out[taken[at]]);
      if (!gone.size) return;
      for (const item of gone) this.remove(item);
    }
  }

  private remove(item: Entity) {
    this.out.splice(this.out.indexOf(item), 1);
    this.placed.splice(this.placed.findIndex((other) => other.id === item.id), 1);
    this.seats -= furnitureSpec(item).seats ?? 0;
    this.markFloor();
  }

  private get laneWidth() {
    return this.option === "C" ? 1.8 : 1.5;
  }

  /** True when loose furniture on the open floor would close the passage along the facade. */
  private onFacade(space: Space, k: FurnitureKind, ring: Ring) {
    if (space.room.wall !== "open" || WALL_BACKED.has(k)) return false;
    return ring.some(([x, y]) => this.shell.outline.some((outline) => edgeDistance({ ring: outline, holes: [] }, x, y) < this.needs.facade));
  }

  // ---------------- clear passages ----------------

  /**
   * Widens the ways that the furniture made too narrow. A block of desks slides towards one wall first, so the aisle
   * at its other end opens. Only when nothing can slide does the item in the way go.
   */
  ease() {
    const doc = () => ({ ...this.source, ents: [...this.rooms, ...this.added, ...this.parts, ...this.out] });
    const bare = buildFacts({ ...doc(), ents: [...this.rooms, ...this.added, ...this.parts] }, this.context, 10, undefined, true);
    const moved = new Map<string, number>();
    const start = this.seats;
    let branches = 0;
    // Floor that a person can hardly squeeze into takes no desks.
    for (const [id, width] of wayWidths(bare, this.needs.aisle, deskTargets(this.out))) if (width < SQUEEZE) this.remove(this.out.find((item) => item.id === id)!);
    for (let pass = 0; pass < 14; pass += 1) {
      const facts = buildFacts(doc(), this.context, 10, undefined, true);
      const found = closedWays(facts, bare, this.needs.aisle, "desks");
      for (const need of this.needs.doors(facts)) {
        found.push(...closedWays(facts, bare, need, "doors"));
        found.push(...closedWays(facts, bare, need, "links"));
      }
      found.push(...blockedTurns(facts, bare, this.needs.turning));
      const out = secondWay(facts, bare, this.needs.deadEnd, branches >= 6);
      if (out) {
        // It goes first, before the other ways move the same blocks.
        found.unshift(out);
        branches += 1;
      }
      const touched = new Set<string>();
      let changed = false;
      for (const { items, path, half } of found) {
        const own = items.filter(({ item }) => this.out.some((other) => other.id === item.id));
        if (!own.length || own.some(({ item }) => touched.has(item.id))) continue;
        for (const { item: { id }, at, short } of own) {
          const item = this.out.find((other) => other.id === id);
          if (!item || touched.has(id)) continue;
          const block = this.together(item);
          for (const other of block) touched.add(other.id);
          if ((moved.get(id) ?? 0) < 2 && this.slide(item, at, short)) for (const other of block) moved.set(other.id, (moved.get(other.id) ?? 0) + 1);
          else this.remove(item);
        }
        this.hold(path, half);
        changed = true;
      }
      if (!changed) break;
    }
    return start - this.seats;
  }

  /** Stands the desks that are still missing wherever a small block fits, at the closest spacing of the option. */
  refill(floors: Space[]) {
    for (const space of [...floors].sort((left, right) => right.area - left.area)) {
      if (this.seats >= this.brief.ws) return;
      if (this.full.has(space)) continue;
      if (!this.blocks(space, this.brief.ws - this.seats, 2, this.spacings().slice(-1))) this.full.add(space);
    }
  }
  private readonly full = new Set<Space>();

  private hold(path: number[], half: number) {
    const { g, nx, ny } = this.grid;
    this.held ??= new Uint8Array(nx * ny);
    const reach = Math.floor(half / g + 1e-6);
    for (const cell of path) {
      const [x, y] = [cell % nx, Math.floor(cell / nx)];
      for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) {
        if (x + dx >= 0 && y + dy >= 0 && x + dx < nx && y + dy < ny) this.held[(y + dy) * nx + x + dx] = 1;
      }
    }
  }

  /** The desks that stand side by side or back to back with one, or the item alone. */
  private together(item: Entity) {
    if (item.k !== "desk") return [item];
    const block = new Set([item]);
    for (const desk of block) {
      const ring = footprint(desk, 0.04);
      const box = polygonBox(ring);
      for (const other of this.out) if (other.k === "desk" && !block.has(other) && meets(polygonBox(footprint(other)), box) && overlapDepth(footprint(other), ring) > 0.005) block.add(other);
    }
    return [...block];
  }

  /** Moves an item, with its whole block, just far enough from a narrow spot. */
  private slide(item: Entity, from: Pt, short: number) {
    const space = this.spaces.filter((other) => pointInPolygon([item.x, item.y], other.ring)).sort((left, right) => left.area - right.area)[0];
    if (!space) return false;
    const block = this.together(item);
    const ids = new Set(block.map((other) => other.id));
    const own = this.placed.filter((other) => other.id !== undefined && ids.has(other.id));
    const away: Pt = [item.x - from[0], item.y - from[1]];
    const ways = [turn(1, 0, item.r), turn(0, 1, item.r)].flatMap(([x, y]): Pt[] => [[x, y], [-x, -y]]).map((way) => ({ way, gain: way[0] * away[0] + way[1] * away[1] })).filter(({ gain }) => gain > 0.05).sort((left, right) => right.gain - left.gain);
    for (const { way } of ways) {
      for (let step = Math.max(0.05, short); step <= short + 0.25; step += 0.1) {
        const next = block.map((other) => ({ ...other, x: r3(other.x + way[0] * step), y: r3(other.y + way[1] * step) }));
        this.group = own;
        const fits = next.every((other) => this.clear(space, other, { pad: 0, front: 0, lanes: false }));
        this.group = null;
        if (!fits) continue;
        next.forEach((other, index) => {
          Object.assign(block[index], { x: other.x, y: other.y });
          const ring = footprint(other);
          const part = own.find((candidate) => candidate.id === other.id)!;
          Object.assign(part, { ring, box: polygonBox(ring), ...(part.front ? { front: frontRing(other, clearanceOf(other.k as FurnitureKind).front) } : {}) });
        });
        return true;
      }
    }
    return false;
  }

  private onLane(ring: Ring, box: Rect, lane = this.lane) {
    const { g, nx, ny } = this.grid;
    for (let y = Math.max(0, Math.floor(box.y / g)); y <= Math.min(ny - 1, Math.floor((box.y + box.d) / g)); y += 1) {
      for (let x = Math.max(0, Math.floor(box.x / g)); x <= Math.min(nx - 1, Math.floor((box.x + box.w) / g)); x += 1) {
        if ((lane[y * nx + x] || this.held?.[y * nx + x]) && pointInPolygon([(x + 0.5) * g, (y + 0.5) * g], ring)) return true;
      }
    }
    return false;
  }

  // ---------------- placing ----------------

  private shape(k: FurnitureKind, at: Spot): Entity {
    return { id: "", k, x: r3(at.x), y: r3(at.y), r: spin(at.r) };
  }

  /** True when an item stands on clear floor of its own room with room to use it. */
  clear(space: Space, item: Entity, { pad = 0.02, front, lanes = true }: Rules = {}) {
    const ring = footprint(item, pad);
    const box = polygonBox(ring);
    const others = (outline: Ring, around: Rect, fronts: boolean) =>
      this.placed.some((other) => !this.group?.includes(other) && ((meets(other.box, around) && overlapDepth(other.ring, outline) > 0.005) || (fronts && other.front !== undefined && overlapDepth(other.front, outline) > 0.02)));
    // The quick tests come first. Most spots fail one of them.
    if (others(ring, box, true) || (lanes && this.onLane(ring, box)) || !insideRing(ring, space.ring)) return false;
    if (space.holes.some((hole) => crossesRing(ring, hole) || pointInPolygon(ring[0], hole) || pointInPolygon(hole[0], ring))) return false;
    if (this.keep.some((other) => meets(other.box, box) && overlapDepth(other.ring, ring) > 0)) return false;
    if (this.inner.some((other) => other.room !== space.room && meets(other.box, box) && covers(ring, other.ring))) return false;
    if (shellBlock(this.shell, ring) || this.onFacade(space, item.k as FurnitureKind, footprint(item))) return false;
    const depth = front ?? clearanceOf(item.k as FurnitureKind).front;
    if (depth > 0.1) {
      const strip = frontRing(item, depth);
      if (!insideRing(strip, space.ring) && space.room.wall !== "open") return false;
      if (shellBlock(this.shell, strip, ["door"]) || others(strip, polygonBox(strip), false)) return false;
    }
    return true;
  }

  private commit(item: Entity, front?: number) {
    const ring = footprint(item);
    const depth = front ?? clearanceOf(item.k as FurnitureKind).front;
    const id = nextEntityId();
    const placed: Placed = { ring, box: polygonBox(ring), id, ...(depth > 0.1 ? { front: frontRing(item, depth) } : {}) };
    this.placed.push(placed);
    this.out.push({ ...item, id });
    this.seats += furnitureSpec(item).seats ?? 0;
    this.markFloor();
    return placed;
  }

  private partsAt(module: Module, at: Spot) {
    return module.parts.map((part) => {
      const [x, y] = turn(part.x, part.y, at.r);
      return this.shape(part.k, { x: at.x + x, y: at.y + y, r: at.r + part.q });
    });
  }

  /** Places the best spot of a list. A group is placed whole or not at all. */
  private best(space: Space, module: Module, spots: Spot[], score: (spot: Spot) => number, rules: Rules = {}) {
    for (const { spot } of spots.map((spot) => ({ spot, value: score(spot) })).sort((left, right) => right.value - left.value)) {
      const items = this.partsAt(module, spot);
      this.group = [];
      const fits = items.every((item) => this.clear(space, item, items.length > 1 ? { ...rules, front: 0 } : rules));
      this.group = null;
      if (!fits) continue;
      items.forEach((item) => this.commit(item, items.length > 1 ? 0 : rules.front));
      return spot;
    }
    return null;
  }

  /** Spots along the walls with the back of the item to the wall. */
  private wallSpots(module: Module, space: Space, { off = 0.05, step = 0.25, face = 0 } = {}): Array<Spot & { corner: number; edge: Edge }> {
    const spots = [];
    const turned = FRONT_NEGATIVE.has(module.parts[0].k) !== (face === 2) ? 2 : 0;
    for (const edge of space.edges) {
      if (edge.length < module.w) continue;
      const r = Math.atan2(-edge.n[0], edge.n[1]) / QUARTER + turned;
      const steps = Math.max(1, Math.ceil((edge.length - module.w) / step));
      for (let index = 0; index <= steps; index += 1) {
        const along = module.w / 2 + 0.03 + ((edge.length - module.w - 0.06) * index) / steps;
        for (const extra of [0, 0.08, 0.18]) {
          const away = module.d / 2 + off + extra;
          spots.push({ x: edge.a[0] + edge.u[0] * along + edge.n[0] * away, y: edge.a[1] + edge.u[1] * along + edge.n[1] * away, r, corner: Math.min(along, edge.length - along) - module.w / 2 + extra * 4, edge });
        }
      }
    }
    return spots;
  }

  private doorGap(space: Space, [x, y]: Pt) {
    return Math.min(12, ...space.doors.map((door) => gap(door, [x, y])));
  }

  /** Stands one item against a wall, away from the door and close to a corner unless told otherwise. */
  wall(space: Space, k: FurnitureKind, o: { off?: number; score?: (spot: Spot & { corner: number }) => number; front?: number } = {}) {
    const score = o.score ?? ((spot: Spot & { corner: number }) => Math.min(4, this.doorGap(space, [spot.x, spot.y])) * 0.5 - Math.min(3, spot.corner) * 0.6);
    return this.best(space, single(k), this.wallSpots(single(k), space, { off: o.off }), score as (spot: Spot) => number, { front: o.front });
  }

  /** Fills walls with a row of the same item, starting with the wall that takes the most. */
  line(space: Space, k: FurnitureKind, count: number, o: { join?: number; front?: number; off?: number } = {}) {
    const { w, d } = FURNITURE[k];
    const join = o.join ?? 0.02;
    const turned = FRONT_NEGATIVE.has(k) ? 2 : 0;
    let left = count;
    while (left > 0) {
      let run: Entity[] = [];
      let value = 0;
      for (const edge of space.edges) {
        if (edge.length < w + 0.06) continue;
        const r = Math.atan2(-edge.n[0], edge.n[1]) / QUARTER + turned;
        for (const away of [0.05, 0.13, 0.23]) {
          for (let start = 0.03; start < Math.min(edge.length - w, w + 0.6); start += 0.2) {
            const items: Entity[] = [];
            for (let along = start + w / 2; along + w / 2 <= edge.length - 0.02 && items.length < left; ) {
              const reach = d / 2 + away + (o.off ?? 0);
              const item = this.shape(k, { x: edge.a[0] + edge.u[0] * along + edge.n[0] * reach, y: edge.a[1] + edge.u[1] * along + edge.n[1] * reach, r });
              if (this.clear(space, item, { front: o.front })) {
                items.push(item);
                along += w + join;
              } else along += 0.15;
            }
            const total = items.length - away - start * 0.05;
            if (items.length && total > value) [run, value] = [items, total];
          }
        }
      }
      if (!run.length) break;
      run.forEach((item) => this.commit(item, o.front));
      left -= run.length;
    }
    return count - left;
  }

  /** The column grid, when at least three pillars line up. */
  private columnGrid() {
    const centres = this.shell.columns.map((ring) => {
      const box = polygonBox(ring);
      return [box.x + box.w / 2, box.y + box.d / 2] as Pt;
    });
    if (centres.length < 3) return null;
    const votes = new Map<string, { q: number; n: number }>();
    for (const [index, at] of centres.entries()) {
      let best = Infinity;
      let near: Pt | null = null;
      for (const [otherIndex, other] of centres.entries()) {
        if (otherIndex === index) continue;
        const distance = gap(at, other);
        if (distance < best) [best, near] = [distance, other];
      }
      if (!near || best > 12) continue;
      const q = snapQuarter(quarterOf(Math.atan2(near[1] - at[1], near[0] - at[0])));
      const key = q.toFixed(2);
      const vote = votes.get(key) ?? { q, n: 0 };
      vote.n += 1;
      votes.set(key, vote);
    }
    const winner = [...votes.values()].sort((left, right) => right.n - left.n)[0];
    return winner && winner.n >= 2 ? winner.q : null;
  }

  /**
   * Directions for desks and room furniture. Long straight walls and the column grid come first.
   * Curve chords are left out. A round plate with no straight wall keeps one principal axis.
   * `loose` also returns the next straight walls, used only when the aligned grid cannot seat the brief.
   */
  private directions(space: Space, loose = false) {
    const found: Array<{ q: number; length: number }> = [];
    const add = (q: number, length: number) => {
      const key = snapQuarter(q);
      const same = found.find((item) => sameQuarter(item.q, key));
      if (same) same.length += length;
      else found.push({ q: key, length });
    };
    const rings = space.room.wall === "open" && this.shell.outline[0] ? [space.ring, this.shell.outline[0]] : [space.ring];
    for (const ring of rings) for (const run of facadeRuns(ring)) if (!run.curved && run.length >= 2.2) add(run.q, run.length);
    const grid = this.columnGrid();
    if (grid !== null) add(grid, 8);
    if (!found.length) {
      const box = orientedBox(space.ring);
      const q = snapQuarter(box.angle / QUARTER);
      return [box.long / Math.max(box.short, 0.1) < 1.2 ? ((Math.round(q) % 1) + 1) % 1 : q];
    }
    found.sort((left, right) => right.length - left.length);
    if (loose) return found.slice(0, 3).map((item) => item.q);
    const best = found[0].length;
    return found.filter((item) => best - item.length < 0.15).slice(0, 3).map((item) => item.q);
  }

  /** The room's extent along a direction. */
  private frame(space: Space, q: number) {
    const [ux, uy] = turn(1, 0, q);
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of space.ring) {
      const [u, v] = [x * ux + y * uy, -x * uy + y * ux];
      [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
    }
    return { u0, u1, v0, v1, at: (u: number, v: number): Pt => [u * ux - v * uy, u * uy + v * ux] };
  }

  /** Stands an item or group in the middle of a room. */
  middle(space: Space, module: Module, o: { pad?: number; turns?: number[]; step?: number; near?: Pt; front?: number } = {}) {
    const point = labelPoint(space);
    const near = o.near ?? ([point.x, point.y] as Pt);
    const spots: Spot[] = [];
    for (const q of this.directions(space).slice(0, 2)) {
      const { u0, u1, v0, v1, at } = this.frame(space, q);
      const step = o.step ?? Math.max(0.2, Math.sqrt(((u1 - u0) * (v1 - v0)) / 500));
      for (let u = u0 + step / 2; u < u1; u += step) for (let v = v0 + step / 2; v < v1; v += step) for (const add of o.turns ?? [0, 1]) {
        const [x, y] = at(u, v);
        spots.push({ x, y, r: q + add });
      }
    }
    return this.best(space, module, spots, (spot) => -gap([spot.x, spot.y], near), { pad: o.pad ?? 0.3, front: o.front });
  }

  /**
   * Fills a room with straight rows. Every direction, turn, and starting point is tried,
   * and the arrangement that seats the most people wins.
   */
  rows(space: Space, module: Module, o: { gapU: number; gapV: number; limit: number; per: number; pad?: number; turns?: number[]; run?: number; cross?: number; front?: number; toward?: Pt }) {
    let winner: Entity[] = [];
    let value = 0;
    const weight = Math.max(1, Math.ceil(o.limit / o.per));
    for (const base of this.directions(space)) {
      for (const add of o.turns ?? [0, 1]) {
        const q = base + add;
        const { u0, u1, v0, v1, at } = this.frame(space, q);
        const [pitchU, pitchV] = [module.w + o.gapU, module.d + o.gapV];
        const tries = space.area > 250 ? 3 : 5;
        for (let i = 0; i < tries; i += 1) {
          for (let j = 0; j < tries; j += 1) {
            const items: Entity[] = [];
            for (let v = v0 + module.d / 2 + (pitchV * j) / tries; v < v1; v += pitchV) {
              for (let u = u0 + module.w / 2 + (pitchU * i) / tries, n = 0; u < u1; u += pitchU, n += 1) {
                if (o.run && n && n % o.run === 0) u += o.cross ?? 1.2;
                const [x, y] = at(u, v);
                for (const item of this.partsAt(module, { x, y, r: q })) if (this.clear(space, item, { pad: o.pad, front: o.front ?? 0 })) items.push(item);
              }
            }
            const total = Math.min(items.length, weight) + (items.length ? 0.2 / (1 + i + j) : 0);
            if (total > value) [winner, value] = [items, total];
          }
        }
      }
    }
    // One table alone in a far corner looks like a mistake, so it is left out.
    const group = [...winner, ...this.out.filter((item) => item.k !== "plant" && item.k !== "tallplant" && pointInPolygon([item.x, item.y], space.ring))];
    if (group.length > 4) winner = winner.filter((item) => group.some((other) => other !== item && gap([item.x, item.y], [other.x, other.y]) < Math.max(module.w + o.gapU, module.d + o.gapV) * 1.7));
    const near = o.toward;
    if (near) winner.sort((left, right) => gap([left.x, left.y], near) - gap([right.x, right.y], near));
    winner = winner.slice(0, weight);
    winner.forEach((item) => this.commit(item, o.front ?? 0));
    return winner.length;
  }

  /** Greenery in the corners of a room. */
  plants(space: Space, count: number) {
    for (let index = 0; index < count; index += 1) {
      const k: FurnitureKind = this.option === "C" && index % 2 === 0 ? "tallplant" : "plant";
      const spot = this.wall(space, k, { score: (at) => -at.corner * 2 + Math.min(6, ...this.out.filter((item) => item.k === "plant" || item.k === "tallplant").map((item) => gap([item.x, item.y], [at.x, at.y]))) * 0.4 });
      if (!spot) break;
    }
  }

  // ---------------- rooms ----------------

  /** Furnishes a room for its name and kind. Returns false when the use of the room is not known. */
  furnish(space: Space): boolean | "base" {
    const name = space.room.name ?? "";
    const { k } = space.room;
    const people = seatsNamed(name);
    if (/hand ?wash/i.test(name)) return this.line(space, "vanity", 2) > 0;
    if (k === "menwc" || k === "womenwc" || k === "wc" || k === "accessible") return this.washroom(space);
    if (SERVICE.has(k) || EMPTY.test(name)) {
      const kit = facilityKit(k);
      if (kit.length) {
        for (const item of kit) {
          if (!this.wall(space, item)) this.middle(space, single(item), { pad: 0.05, front: 0 });
        }
        return true;
      }
      return "base";
    }
    if (isTeamRoom(space.room)) return this.team(space, people);
    if (/dish ?wash/i.test(name)) return this.kitchen(space, "dishwasher");
    if (/luggage|cloak/i.test(name)) return this.line(space, "lockbank", Math.max(2, Math.floor(space.area / 4)), { front: 0.6 }) > 0;
    if (/breakout|ante ?room|waiting/i.test(name)) return this.lounge(space);
    if (/dining|canteen|cafe/i.test(name) && k !== "pantry") return this.dining(space, people || Math.floor(space.area / 2.6));
    if (/bubble|tele\.? ?booth|phone ?booth/i.test(name)) return Boolean((space.area > 7 && this.middle(space, single("huddle"), { pad: 0.05, front: 0 })) || this.middle(space, single("meet2"), { pad: 0.02, front: 0 }));
    if (/tuck ?shop|kiosk|snack/i.test(name)) return this.shop(space);
    if (/baine? ?marie|serving|servery|buffet/i.test(name)) return this.line(space, "counter", Math.max(2, Math.floor(space.area / 7)), { join: 0.05 }) > 0;
    if (k === "storeroom" || /store|storage|archive|record|mail/i.test(name)) return this.store(space, /mail/i.test(name));
    if (k === "pantry" && /kitchen/i.test(name)) return this.kitchen(space, "fridge");
    if (k === "pantry" && (people > 12 || space.area > 45 || /cafe|dining|canteen/i.test(name))) return this.dining(space, people || Math.floor(space.area / 2.6));
    if (k === "pantry") return this.pantry(space);
    if (k === "it") return /\bbms\b|control|monitor/i.test(name) ? this.desks(space, people || 2) : this.server(space);
    if (/change|locker/i.test(name)) return this.changing(space);
    if (/doctor|medical|clinic|nurse|first ?aid/i.test(name)) return this.doctor(space);
    if (k === "wellness") return this.wellness(space);
    if (k === "training") return this.training(space, people || Math.floor(space.area / 2.6));
    if (k === "reception") return this.arrival(space);
    if (k === "lounge") return /recreation|game|play|sport/i.test(name) ? this.recreation(space) : this.lounge(space);
    if (k === "cabin") return this.cabin(space);
    if (k === "focus") return Boolean(this.middle(space, single("huddle"), { pad: 0.05 }) || this.wall(space, "desk"));
    if (k === "meeting" || k === "board") return this.meeting(space, people || (k === "board" ? 12 : Math.floor(space.area / 2.2)));
    if (WORK.test(name)) return this.work(space);
    if (DESKS.test(name)) return this.desks(space, people || Math.min(8, Math.max(1, Math.floor(space.area / 5))));
    if (people || /interview|discussion|huddle/i.test(name)) return this.meeting(space, people || 4);
    return this.isWork(space) && this.work(space);
  }

  /** True for the spaces that take the workstations of the brief. */
  isWork(space: Space) {
    return roomUse(space.room, space.area, this.shell) === "work";
  }

  /** Occupant-load washrooms for a studio outline, named so the fixture count can be checked. */
  private sanitary() {
    const rates = fixtureRates(this.shell.W, this.shell.D, this.brief.ws, this.context);
    const people = occupantLoad(this.shell.gross, Math.max(this.brief.ws, this.context.headcount ?? 0));
    const { men, women } = genderSplit(people, this.context.femaleShare ?? 50);
    return {
      menClosets: Math.max(1, Math.ceil(men / rates.perMale)),
      womenClosets: Math.max(1, Math.ceil(women / rates.perFemale)),
      menBasins: Math.max(1, Math.ceil(men / rates.perBasin)),
      womenBasins: Math.max(1, Math.ceil(women / rates.perBasin)),
      urinals: urinalsFor(men),
      accessible: rates.accessible,
    };
  }

  /** Fits cubicles, urinals, and basins to the counts written on the washroom. */
  washroom(space: Space) {
    const counts = countFixtures([space.room.name ?? ""]);
    const closets = Math.max(1, counts.wc + counts.ewc + (space.room.k === "accessible" ? 1 : 0));
    this.line(space, "cubicle", closets, { front: 0.8 });
    if (space.room.k === "menwc") this.line(space, "urinal", Math.max(1, this.sanitary().urinals), { front: 0.6 });
    const basins = Math.max(1, counts.basins || (space.room.k === "accessible" ? 1 : 0));
    if (!this.line(space, "basin", basins, { front: 0.6 })) this.wall(space, basins > 1 ? "vanity" : "basin");
    return true;
  }

  meeting(space: Space, people: number) {
    const order: Array<[FurnitureKind, number]> = [["meet12", 12], ["meet8", 8], ["meet6", 6], ["meet4", 4], ["meet2", 2]];
    // The smallest table that seats everyone, then smaller ones when the room is tight.
    const start = Math.max(0, order.findLastIndex(([, seats]) => seats >= people));
    const long = people > 14 && this.middle(space, LONG_TABLE, { pad: 0.25 });
    const table = long ? "meet12" : order.slice(start).find(([k]) => this.middle(space, single(k), { pad: 0.25, front: 0 }))?.[0];
    if (!table) return false;
    const [named, seats] = [peopleNamed(space.room.name ?? ""), order.find(([k]) => k === table)![1] * (long ? 2 : 1)];
    if (seats < named) this.tight.push(`${space.room.name} seats ${seats} of ${named}`);
    const at = this.out.at(-1)!;
    // The screen goes on the wall at the head of the table.
    const [hx, hy] = turn(1, 0, at.r);
    this.wall(space, "display", { front: 0, score: (spot) => Math.abs((spot.x - at.x) * hx + (spot.y - at.y) * hy) / (gap([spot.x, spot.y], [at.x, at.y]) + 0.1) - gap([spot.x, spot.y], [at.x, at.y]) * 0.05 });
    if (this.option !== "A" && space.area > 14) this.wall(space, "wboard", { front: 0 });
    if (this.option === "C" && space.area > 18) this.wall(space, "credenza");
    if (this.option !== "A") this.plants(space, 1);
    return true;
  }

  cabin(space: Space) {
    const desk = this.wall(space, "exec", { off: 0.1, front: 0.2 }) ?? this.middle(space, single("desk16"), { pad: 0.05 }) ?? this.wall(space, "desk");
    if (!desk) return false;
    if (space.area > 9) this.wall(space, "credenza");
    if (this.option === "C" && space.area > 14) this.wall(space, "sofa2");
    if (this.option !== "A") this.plants(space, 1);
    return true;
  }

  training(space: Space, people: number) {
    // The presenter stands at the wall farthest from the doors.
    const front = [...space.edges].filter((edge) => edge.length > 2.4).sort((left, right) => this.doorGap(space, middleOf(right)) + right.length * 0.2 - this.doorGap(space, middleOf(left)) - left.length * 0.2)[0];
    let placed = 0;
    if (front) {
      const r = Math.atan2(-front.n[0], front.n[1]) / QUARTER;
      const [x, y] = middleOf(front);
      const screen = this.best(space, single("display"), this.wallSpots(single("display"), space).filter((spot) => spot.edge === front), (spot) => -gap([spot.x, spot.y], [x, y]), { front: 1 });
      this.best(space, single("lectern"), this.wallSpots(single("lectern"), space, { off: 0.7 }).filter((spot) => spot.edge === front), (spot) => -Math.abs(gap([spot.x, spot.y], screen ? [screen.x, screen.y] : [x, y]) - 1.6), { front: 0 });
      // Everyone faces the screen, so the tables keep the direction of that wall.
      const base = ((r % 1) + 1) % 1;
      const facing = Math.round(r - base);
      const saved = this.directions;
      this.directions = () => [base];
      placed = this.rows(space, single("traintable"), { gapU: 0.35, gapV: 0.45, per: 2, limit: people, pad: 0.05, turns: [facing], run: 2, cross: 0.75, toward: [x, y] });
      this.directions = saved;
    }
    if (!placed) placed = this.rows(space, single("traintable"), { gapU: 0.35, gapV: 0.45, per: 2, limit: people, pad: 0.05, turns: [0, 1, 2, 3] });
    if (this.option !== "A") this.wall(space, "store");
    if (this.option === "C") this.plants(space, 1);
    return placed > 0;
  }

  dining(space: Space, people: number) {
    this.line(space, "water", space.area > 200 ? 2 : 1);
    this.wall(space, "vending");
    let seats = 0;
    const feature = this.option === "A" ? 0 : Math.max(1, Math.round(space.area / (this.option === "C" ? 160 : 300)));
    for (let index = 0; index < feature; index += 1) this.softGroup(space, index % 2 ? SOFAS : LOUNGE);
    const tables: Array<[FurnitureKind, number]> = this.option === "A" ? [["canteen", 8], ["dining", 6], ["dining4", 4]] : this.option === "B" ? [["dining", 6], ["dining4", 4], ["cafe", 2]] : [["dining", 6], ["dining4", 4], ["canteen", 8], ["cafe", 2]];
    // The second pass fills the floor that the first rows left over.
    for (const [k, per] of [...tables, ...tables]) {
      if (people - seats < Math.min(per, 2)) break;
      seats += per * this.rows(space, single(k), { gapU: 0.45, gapV: this.option === "C" ? 0.7 : 0.5, per, limit: people - seats, pad: 0.1 });
    }
    if (seats < people) this.shortfalls.push(`${space.room.name || "The dining hall"} seats ${seats} of the ${people} people ${peopleNamed(space.room.name ?? "") ? "named on the drawing" : "its area allows"} with full walking lanes.`);
    this.plants(space, this.option === "A" ? 2 : Math.min(8, Math.round(space.area / 60)));
    return seats > 0;
  }
  readonly shortfalls: string[] = [];
  /** Meeting rooms whose table seats fewer people than the drawing names. */
  readonly tight: string[] = [];
  /** True once a room was planned as an open workspace. */
  open = false;

  kitchen(space: Space, extra: FurnitureKind) {
    const run = this.line(space, "counter", Math.max(1, Math.min(4, Math.floor(space.area / 5))));
    this.wall(space, extra);
    if (extra === "fridge") this.wall(space, "dishwasher");
    if (space.area > 24) this.middle(space, single("island"), { pad: 0.5 });
    if (!run) this.wall(space, "store");
    return true;
  }

  pantry(space: Space) {
    this.line(space, "counter", 1);
    this.wall(space, "fridge");
    this.wall(space, "water");
    if (space.area > 9) this.rows(space, single(space.area > 24 ? "dining4" : "cafe"), { gapU: 0.4, gapV: 0.5, per: space.area > 24 ? 4 : 2, limit: Math.min(24, Math.floor(space.area / 3)), pad: 0.1 });
    return true;
  }

  shop(space: Space) {
    this.line(space, "counter", 1);
    this.line(space, "bookshelf", space.area > 10 ? 3 : 2);
    this.wall(space, "minifridge");
    return true;
  }

  store(space: Space, mail: boolean) {
    if (mail) this.wall(space, "desk", { off: 0.05 });
    const placed = this.line(space, "racking", Math.max(2, Math.floor(space.area / 1.6)), { front: 0.75 });
    if (!mail && space.area > 14) this.wall(space, "filing");
    return placed > 0 || Boolean(this.wall(space, "store"));
  }

  server(space: Space) {
    const racks = this.rows(space, single("rack"), { gapU: 0, gapV: 1.2, per: 1, limit: Math.max(2, Math.floor(space.area / 3.5)), pad: 0.02, front: 1, turns: [0, 1, 2, 3] });
    this.wall(space, "ups");
    return racks > 0 || this.line(space, "netrack", 2) > 0;
  }

  changing(space: Space) {
    const lockers = this.line(space, "lockbank", Math.max(1, Math.floor(space.area / 3)), { front: 0.6 });
    if (!lockers) this.line(space, "locker", 3, { front: 0.6 });
    this.wall(space, "benchseat", { front: 0.4 });
    return true;
  }

  doctor(space: Space) {
    this.wall(space, "daybed", { front: 0.6 });
    if (!this.wall(space, "exec", { off: 0.1, front: 0.2 })) this.wall(space, "desk");
    this.wall(space, "store");
    this.wall(space, "basin");
    return true;
  }

  wellness(space: Space) {
    const bed = this.wall(space, "daybed", { front: 0.5 });
    this.wall(space, "arm", { front: 0.3 });
    if (this.option !== "A") this.plants(space, 1);
    return Boolean(bed);
  }

  desks(space: Space, people: number) {
    const start = this.seats;
    if (space.area > 18 && people > 4) this.blocks(space, people, 2);
    if (this.seats - start < people) this.line(space, "desk", people - (this.seats - start), { join: 0.05 });
    if (this.seats === start) this.middle(space, single("desk"), { pad: 0.02 });
    if (this.seats - start < people && seatsNamed(space.room.name ?? "")) this.shortfalls.push(`${space.room.name} takes ${this.seats - start} of ${people} desks with a clear passage.`);
    if (/command|surveillance|cctv|control/i.test(space.room.name ?? "")) this.wall(space, "display", { front: 0 });
    this.wall(space, space.area > 8 ? "store" : "filing");
    return this.seats > start;
  }

  softGroup(space: Space, module: Module) {
    // Soft seating belongs near the walls, clear of the other groups.
    const others = this.out.filter((item) => item.k === "sofa");
    return this.best(space, module, this.wallSpots(module, space, { off: 0.3, step: 0.5 }).concat(this.wallSpots(module, space, { off: 0.3, step: 0.5, face: 2 })), (spot) => Math.min(9, ...others.map((item) => gap([item.x, item.y], [spot.x, spot.y]))) + Math.min(4, this.doorGap(space, [spot.x, spot.y])) * 0.3, { pad: 0.05 });
  }

  lounge(space: Space) {
    const groups = Math.max(1, Math.min(5, Math.round(space.area / (this.option === "C" ? 14 : 20))));
    let placed = 0;
    for (let index = 0; index < groups; index += 1) if (this.softGroup(space, (index + this.variation) % 2 ? SOFAS : LOUNGE)) placed += 1;
    if (!placed) placed += this.line(space, "sofa", 1) || this.line(space, "arm", 2);
    this.plants(space, this.option === "A" ? 1 : 2);
    return placed > 0;
  }

  recreation(space: Space) {
    const games: FurnitureKind[] = this.option === "A" ? ["tabletennis", "foosball"] : this.option === "B" ? ["foosball", "tabletennis"] : ["tabletennis", "foosball", "foosball"];
    let placed = 0;
    for (const k of games) if (this.middle(space, single(k), { pad: 0.6, front: 0 })) placed += 1;
    if (this.softGroup(space, LOUNGE)) placed += 1;
    placed += this.line(space, "arm", 2, { join: 0.3 });
    this.plants(space, this.option === "A" ? 1 : 2);
    return placed > 0;
  }

  arrival(space: Space) {
    const main = this.spaces.filter((item) => item.room.k === "reception").sort((left, right) => Number(/recept/i.test(right.room.name ?? "")) - Number(/recept/i.test(left.room.name ?? "")) || right.area - left.area)[0];
    let placed = 0;
    if (main === space) {
      const door = [...space.doors, ...this.entries].sort((left, right) => gap(left, this.entries[0]) - gap(right, this.entries[0]))[0];
      const facing = (spot: Spot) => {
        const [fx, fy] = turn(0, 1, spot.r);
        const away = gap([spot.x, spot.y], door) || 1;
        return ((door[0] - spot.x) * fx + (door[1] - spot.y) * fy) / away - Math.abs(away - 5) * 0.08;
      };
      for (const k of ["recep", "recepsmall"] as const) {
        if (!this.best(space, single(k), this.wallSpots(single(k), space, { off: 0.6 }), facing)) continue;
        placed += 1;
        break;
      }
    }
    const groups = Math.max(1, Math.min(6, Math.round(space.area / (this.option === "A" ? 70 : this.option === "B" ? 45 : 32))));
    for (let index = 0; index < groups; index += 1) if (this.softGroup(space, (index + this.variation) % 2 ? SOFAS : LOUNGE)) placed += 1;
    if (!placed || (main === space && placed < 2)) placed += this.line(space, "sofa", 1) || this.line(space, "arm", 2);
    this.plants(space, Math.max(1, Math.min(6, Math.round(space.area / (this.option === "A" ? 80 : 40)))));
    return placed > 0;
  }

  // ---------------- desks ----------------

  /** Desks for a room whose name says how many people sit in it. */
  private team(space: Space, people: number) {
    const start = this.seats;
    const want = Math.min(people, this.wants.get(space) ?? people);
    this.blocks(space, want, 2);
    if (this.seats - start < want) this.blocks(space, want - (this.seats - start), 1);
    const got = this.seats - start;
    if (got < want) this.shortfalls.push(`${space.room.name} takes ${got} of ${want} desks with clear aisles.`);
    if (space.area > 60) this.wall(space, "printer");
    this.line(space, "store", Math.min(4, Math.floor(space.area / 30)));
    if (this.option !== "A") this.plants(space, Math.min(4, Math.max(1, Math.round(space.area / 50))));
    return got > 0;
  }

  /** The desks each space should take. */
  readonly wants = new Map<Space, number>();
  private readonly holds = new Map<string, number>();

  /** How many desks a space holds with compact aisles, found by laying them out with the walking lanes led through. */
  capacity(space: Space) {
    const key = `${space.room.id}:${this.inner.length}`;
    const known = this.holds.get(key);
    if (known !== undefined) return known;
    const count = this.arrange(space, Infinity, 3, this.spacings().slice(-1))?.desks.length ?? 0;
    this.holds.set(key, count);
    return count;
  }

  /** Shares the workstations of the brief between the team rooms and the open floor, by the room each of them has. */
  share() {
    const spaces = this.spaces.filter((space) => this.isWork(space));
    const teams = spaces.filter((space) => isTeamRoom(space.room));
    const open = spaces.filter((space) => !teams.includes(space));
    // A label can sit in a sliver of floor that holds nobody.
    const marked = (space: Space) => Math.min(peopleNamed(space.room.name ?? ""), Math.floor(space.area / 1.8));
    const labelled = teams.reduce((sum, space) => sum + marked(space), 0);
    const left = Math.max(0, this.brief.ws - this.seats);
    const part = labelled > left ? left / labelled : 1;
    for (const space of teams) this.wants.set(space, Math.round(marked(space) * part));
    if (labelled > left) this.shortfalls.push(`The team rooms on the drawing are marked for ${labelled} seats and the brief leaves ${left} for them, so each room takes its share.`);
    // The largest space comes last and takes whatever the others could not.
    return [...teams, ...open.sort((left, right) => this.capacity(left) - this.capacity(right))];
  }

  /**
   * Aisle and desk sizes from generous to compact. The first that seats everyone is used, so a floor is filled evenly.
   * Premium never goes below its own standard: 1.4 m desks, 0.45 m between chair zones, and 1.9 m cross aisles. On a dense
   * brief it places fewer desks and says so, because closer spacing would only repeat the other two options.
   */
  private spacings(): Array<Omit<Spacing, "run">> {
    const cross = this.laneWidth + 0.1;
    const gaps = this.option === "A" ? [0.9, 0.6, 0.45, 0.3] : this.option === "B" ? [1.2, 0.9, 0.6, 0.45, 0.3] : [1.5, 1.2, 0.9, 0.6, 0.45];
    const list = gaps.map((gap) => ({ gap, cross, width: FURNITURE.desk.w }));
    return (this.option === "C" ? list : [...list, { gap: 0.3, cross: 1.6, width: 1.2 }]).slice(this.closer);
  }

  /** How many closer spacings are left after the one most desks stand at. */
  get slack() {
    const main = [...this.planned].sort((left, right) => right.desks - left.desks)[0]?.spacing;
    return main ? this.spacings().length - 1 - this.spacings().findIndex((item) => item.gap === main.gap && item.width === main.width) : 0;
  }

  private floorOf(space: Space, obstacles: Obstacle[], q: number) {
    const key = `${space.room.id}|${q}|${this.floorStamp}`;
    const known = this.floors.get(key);
    if (known) return known;
    const floor = new FreeFloor(space, obstacles, q);
    this.floors.set(key, floor);
    return floor;
  }

  /** Drops reused free-floor maps after furniture, rooms, or kept passages change. */
  private markFloor() {
    this.floorStamp += 1;
    this.floors.clear();
  }

  private blockers(space: Space): Obstacle[] {
    const { shell } = this;
    const around = polygonBox(space.ring);
    return [
      ...shell.walls,
      ...shell.columns.map((ring) => ({ ring: clearColumn(ring) })),
      ...[...shell.glass, ...shell.fixtures.map((item) => item.ring), ...shell.stairs.map((item) => item.ring), ...shell.doors.flatMap(doorSpace)].map((ring) => ({ ring })),
      ...shell.rooms.filter((room) => room.kind === "lift" || room.kind === "shaft").map((room) => ({ ring: room.ring })),
      ...this.keep,
      ...this.inner.filter((other) => other.room !== space.room).map((other) => {
        // A curved plate needs a walking ring around the core, so desks stand back from those rooms.
        if (!this.source.notes.some((note) => note.startsWith("Planned inside")) || !this.curved(space)) return other;
        const pad = this.option === "C" ? 1.6 : 1.5;
        const ring = boxRing(other.room.x, other.room.y, (other.room.w ?? 0) + pad * 2, (other.room.d ?? 0) + pad * 2, 0);
        return { ring, box: polygonBox(ring) };
      }),
      ...this.placed.flatMap((item) => [{ ring: item.ring }, ...(item.front ? [{ ring: item.front }] : [])]),
      ...(space.room.wall === "open" ? shell.outline.flatMap((ring) => this.strip(ring)) : []),
    ].filter((item) => meets(polygonBox(item.ring), around));
  }

  /** The passage along the facade, one piece for every wall. */
  private strip(ring: Ring): Obstacle[] {
    const wide = this.needs.facade;
    return ring.map((a, index) => {
      const b = ring[(index + 1) % ring.length];
      const length = gap(a, b) || 1;
      const [x, y] = [((b[1] - a[1]) / length) * wide, ((a[0] - b[0]) / length) * wide];
      return { ring: [[a[0] - x, a[1] - y], [b[0] - x, b[1] - y], [b[0] + x, b[1] + y], [a[0] + x, a[1] + y]] as Ring };
    });
  }

  /** The walls of a space that daylight comes through. */
  private windows(space: Space) {
    return space.edges.filter((edge) => {
      const [x, y] = middleOf(edge);
      return edge.length > 1.5 && !inOutline(this.shell, [x - edge.n[0] * 0.9, y - edge.n[1] * 0.9]);
    });
  }

  /**
   * Stands desks in team blocks. Every direction, aisle, and block length is laid out over the whole space
   * and the walking lanes are led through the aisles. The arrangement that seats the people asked for with
   * the most generous spacing wins. Rows at right angles to the windows are preferred, so nobody faces the glare.
   */
  private arrange(space: Space, want: number, least: number, levels = this.spacings(), loose = false) {
    const obstacles = this.blockers(space);
    const windows = this.windows(space);
    const glass = windows.reduce((sum, edge) => sum + edge.length, 0);
    const across = (q: number) => {
      const [ux, uy] = turn(1, 0, q);
      return glass ? windows.reduce((sum, edge) => sum + edge.length * Math.abs(edge.n[0] * ux + edge.n[1] * uy), 0) / glass : 0.5;
    };
    const floors = this.directions(space, loose).flatMap((q) => [q, q + 1]).map((q) => ({ floor: this.floorOf(space, obstacles, q), bonus: (Number.isFinite(want) ? want : 0) * 0.08 * across(q) }));
    const base = Math.max(3, Math.min(6, Math.round(this.scheme.cluster)));
    const runs = space.area < 60 ? [2, 3, 4, 6] : [...new Set([base, base + 1, base + 2])];
    let winner = null as { plan: DeskPlan; desks: DeskSpot[]; lane: Uint8Array; value: number } | null;
    for (const [index, spacing] of levels.entries()) {
      const plans = floors
        .flatMap(({ floor, bonus }) => packDesks(floor, spacing, runs, least).map((plan) => ({ plan, bonus, value: Math.min(plan.desks.length, want * 1.2) + bonus })))
        .sort((left, right) => right.value - left.value);
      if (!plans.length) continue;
      // Tighter aisles are tried at once when even the bare floor cannot hold everyone.
      if (index < levels.length - 1 && Math.max(...plans.map((item) => item.plan.desks.length)) < want) continue;
      const consider = (plan: DeskPlan, bonus: number, lane: Uint8Array) => {
        const desks = wholeBlocks(plan.desks.filter((desk) => {
          const ring = boxRing(desk.x, desk.y, desk.w, DESK_DEPTH, desk.r);
          return !this.onLane(ring, polygonBox(ring), lane);
        }), least);
        const value = Math.min(desks.length, want) + bonus;
        if (!winner || value > winner.value) winner = { plan, desks, lane, value };
        return desks.length;
      };
      for (const { plan, bonus } of plans.slice(0, 3)) {
        const lane = this.walkways(plan.desks);
        if (consider(plan, bonus, lane) >= want) break;
        // The lanes are known now, so the blocks move up to them instead of being cut by them.
        const { g, nx, ny } = this.grid;
        const floor = new FreeFloor(space, obstacles, plan.q, (x, y) => {
          const [i, j] = [Math.floor(x / g), Math.floor(y / g)];
          return i >= 0 && j >= 0 && i < nx && j < ny && lane[j * nx + i] > 0;
        });
        const [next] = packDesks(floor, spacing, runs, least, 1);
        if (next && consider(next, bonus, lane) >= want) break;
      }
      if (winner && winner.desks.length >= want) break;
    }
    return winner && { ...winner, windows, across: glass > 0 && across(winner.plan.q) > 0.7 };
  }

  /** Stands the best arrangement on the floor, and returns how many desks it added. */
  blocks(space: Space, want: number, least: number, levels?: ReturnType<Furnisher["spacings"]>, fallback = true) {
    let winner = want < 1 ? null : this.arrange(space, want, least, levels);
    if (fallback && want > 0 && (!winner || winner.desks.length < want)) {
      const other = this.arrange(space, want, least, levels, true);
      if (other && (!winner || other.desks.length > winner.desks.length)) winner = other;
    }
    if (!winner) return 0;
    this.lane = winner.lane;
    const start = this.seats;
    for (const desk of this.trim(space, winner.desks, want, winner.windows)) {
      const item = { ...this.shape("desk", desk), ...(desk.w !== FURNITURE.desk.w ? { len: desk.w } : {}) };
      if (this.clear(space, item, { pad: 0, front: 0 })) this.commit(item, 0);
    }
    this.openAisles();
    const placed = this.seats - start;
    if (placed > 0) this.planned.push({ space, desks: placed, blocks: new Set(winner.desks.map((desk) => desk.block)).size, spacing: winner.plan.spacing, across: winner.across });
    return placed;
  }

  /** Keeps whole blocks closest to the daylight, and leaves the rest of the floor in one piece. */
  private trim(space: Space, desks: DeskSpot[], want: number, windows: Edge[]) {
    if (desks.length <= want) return desks;
    const point = labelPoint(space);
    const light = ({ x, y }: { x: number; y: number }) => (windows.length ? Math.min(...windows.map((edge) => {
      const along = Math.max(0, Math.min(edge.length, (x - edge.a[0]) * edge.u[0] + (y - edge.a[1]) * edge.u[1]));
      return gap([x, y], [edge.a[0] + edge.u[0] * along, edge.a[1] + edge.u[1] * along]);
    })) : gap([x, y], [point.x, point.y]));
    const teams = new Map<number, DeskSpot[]>();
    for (const desk of desks) (teams.get(desk.block) ?? teams.set(desk.block, []).get(desk.block)!).push(desk);
    const order = [...teams.values()].map((team) => ({ team, far: team.reduce((sum, desk) => sum + light(desk), 0) / team.length })).sort((left, right) => left.far - right.far);
    return order.flatMap(({ team }) => team).slice(0, want);
  }

  // ---------------- open workspace ----------------

  /** Fills an open space with its share of the desks, then gives the floor that is left a use. */
  work(space: Space) {
    const start = this.seats;
    const before = this.out.length;
    this.open = true;
    const want = this.wants.get(space) ?? Math.max(0, this.brief.ws - this.seats);
    const drawnBooths = this.rooms.filter((room) => /booth/i.test(room.name ?? "")).length;
    for (let index = drawnBooths + this.out.filter((item) => item.k === "booth").length; index < Math.min(this.brief.booth || 0, Math.floor(space.area / 60)); index += 1) this.wall(space, "booth");
    this.blocks(space, want, space.area > 90 ? 4 : 2);
    // The ends and corners the main direction could not use may still take a small block.
    if (this.seats > start && this.seats - start < want) this.blocks(space, want - (this.seats - start), 2, undefined, false);
    const spare = space.area - (this.seats - start) * AREA_PER_DESK;
    const corners = Math.max(0, Math.min(this.option === "A" ? 3 : 6, Math.floor(spare / (this.option === "C" ? 35 : 50))));
    for (let index = 0; index < corners; index += 1) {
      const setting = index % 3 === 0 ? single("huddle") : index % 3 === 1 ? LOUNGE : single("high");
      if (!this.middle(space, setting, { pad: index % 3 === 1 ? 0.3 : 0.7, front: 0 })) break;
    }
    if (space.area > 90) this.wall(space, "printer");
    this.line(space, "store", Math.min(6, Math.floor(space.area / 60)));
    this.plants(space, this.option === "A" ? 1 : Math.min(8, Math.round(space.area / 50)));
    // Meetings take the leftover curve before lounge seating, once the desks have their ring.
    if (this.curved(space)) this.annex();
    // The leftover curve, where a rectangular desk block will not sit cleanly, becomes seating looking out.
    if (this.curved(space)) this.curveSeats(space);
    return this.out.length > before;
  }

  /** Adds the rooms the program still needs along the walls of the open floor. Desks keep their area first. */
  divide() {
    const open = this.spaces.filter((space) => this.isWork(space) && !isTeamRoom(space.room) && space.area >= 60).sort((left, right) => right.area - left.area);
    if (!open.length) return;
    const total = open.reduce((sum, space) => sum + space.area, 0);
    const holds = open.reduce((sum, space) => sum + this.capacity(space), 0);
    const need = Math.max(0, this.brief.ws - this.seats - this.program.labelled);
    // What one desk really takes on this floor, columns and corridors included.
    let budget = Math.min(this.roomLimit, total * 0.42, total - need * Math.max(AREA_PER_DESK, total / Math.max(1, holds)));
    const skipped: string[] = [];
    const pending: Array<{ k: RoomKind; name: string; w: number; d: number; near: boolean }> = [];
    const needs = [...this.program.missing];
    // A studio outline is the tenant floor, so it also takes the washrooms the brief layouts add later.
    if (this.source.notes.some((note) => note.startsWith("Planned inside"))) {
      const plan = this.sanitary();
      if (!this.rooms.some((room) => room.k === "menwc")) {
        needs.push({ k: "menwc", name: `Men's washroom · ${plan.menClosets} WC${plan.urinals ? `, ${plan.urinals} UR` : ""}, ${plan.menBasins} WB`, w: washroomWidth(plan.menClosets, plan.menBasins, plan.urinals), d: 3.6, near: false });
      }
      if (!this.rooms.some((room) => room.k === "womenwc")) {
        needs.push({ k: "womenwc", name: `Women's washroom · ${plan.womenClosets} WC, ${plan.womenBasins} WB`, w: washroomWidth(plan.womenClosets, plan.womenBasins, 0), d: 3.6, near: false });
      }
      if (!this.rooms.some((room) => room.k === "accessible") && total > 180) {
        const size = plan.accessible ?? { w: 2.4, d: 2.6 };
        needs.push({ k: "accessible", name: "Accessible WC", w: Math.max(2.4, size.w), d: Math.max(2.6, size.d), near: false });
      }
      // Arrival first, then the wet core, then pantry and the rooms that can give way to the desks.
      const rank = (item: { k: RoomKind }) => (item.k === "reception" ? 0 : SERVICE.has(item.k) ? 1 : item.k === "pantry" ? 2 : 3);
      needs.sort((left, right) => rank(left) - rank(right));
      const curved = open.find((space) => this.curved(space));
      if (curved) {
        const packed = this.packCore(curved, needs.filter((item) => KEEP.has(item.k)));
        for (const room of packed) budget -= polygonArea(room.poly!);
      }
    }
    for (const item of needs) {
      if (this.added.some((room) => room.k === item.k && (room.name === item.name || KEEP.has(item.k)))) continue;
      // A floor cannot do without an arrival point, a pantry, or the washrooms. Every other room gives way to the desks.
      const vital = KEEP.has(item.k);
      const made = (vital || item.w * item.d <= budget) && open.some((space) => {
        // A curve has no wall long enough, so its rooms wait for the central core.
        if (this.curved(space)) return false;
        // Where the full size finds no wall, a room the floor cannot do without is built smaller.
        const sizes = SERVICE.has(item.k) ? [item, { ...item, w: item.d, d: item.w }] : vital ? [item, { ...item, w: item.w * 0.75, d: item.d * 0.85 }, { ...item, w: 3.6, d: 3 }] : [item];
        let room: Room | null = null;
        for (const size of sizes) room ??= this.carve(space, size);
        // Only when no size leaves the ways open may it narrow one. A studio outline keeps the ways open.
        if (vital && !this.source.notes.some((note) => note.startsWith("Planned inside"))) for (const size of sizes) room ??= this.carve(space, size, true);
        if (room) budget -= polygonArea(room.poly!);
        return Boolean(room);
      });
      if (!made) pending.push(item);
    }
    // Curved plates, and any leftover the walls could not take, gather in a central core.
    for (const item of pending) {
      const vital = KEEP.has(item.k);
      // Two meeting rooms join the core. The rest wait until the desks stand, so a curve keeps the brief.
      if (!vital && open.some((space) => this.curved(space))) {
        const meetings = this.added.filter((room) => room.k === "meeting" || room.k === "board").length;
        if (!((item.k === "meeting" || item.k === "board") && meetings < 2)) {
          this.later.push(item);
          continue;
        }
      }
      const made = (vital || item.w * item.d <= budget) && open.some((space) => {
        const sizes = SERVICE.has(item.k) ? [item, { ...item, w: item.d, d: item.w }, { ...item, w: Math.max(2.8, item.w * 0.85), d: Math.max(2.6, item.d * 0.9) }] : vital ? [item, { ...item, w: item.w * 0.75, d: item.d * 0.85 }, { ...item, w: Math.min(item.w, 3.6), d: Math.min(item.d, 3.2) }] : [item, { ...item, w: item.d, d: item.w }, { ...item, w: item.w * 0.85, d: item.d * 0.9 }];
        let room: Room | null = null;
        for (const size of sizes) room ??= this.island(space, size);
        if (vital && !this.source.notes.some((note) => note.startsWith("Planned inside"))) for (const size of sizes) room ??= this.island(space, size, true);
        if (room) {
          budget -= polygonArea(room.poly!);
          this.cored = true;
        }
        return Boolean(room);
      });
      if (!made && !vital && open.some((space) => this.curved(space))) this.later.push(item);
      else if (!made) skipped.push(item.name);
    }
    this.spareBudget = budget;
    const remote = skipped.filter((name) => this.remote.has(name) && !this.added.some((room) => room.name === name));
    if (remote.length) this.shortfalls.push(`${list(remote)} ${remote.length > 1 ? "were" : "was"} left out, because no free wall is within ${this.needs.cabinExit} m of an exit.`);
    skipped.splice(0, skipped.length, ...skipped.filter((name) => !remote.includes(name)));
    if (skipped.length) this.shortfalls.push(`${list(skipped)} ${skipped.length > 1 ? "were" : "was"} left out, because the desks need that floor or no wall is free without narrowing the way out.`);
    if (!this.added.length) return;
    for (const room of this.added) if (!this.spaces.some((item) => item.room === room)) this.spaces.push(this.spaceOf(room));
    this.layLanes();
    this.keepTurns();
  }

  /** Places the rooms a curved plate held back, in the floor the desks did not take. */
  annex() {
    if (!this.later.length) return;
    const open = this.spaces.filter((space) => this.isWork(space) && !isTeamRoom(space.room) && space.area >= 60);
    const skipped: string[] = [];
    for (const item of this.later) {
      const made = item.w * item.d <= this.spareBudget && open.some((space) => {
        const sizes = [item, { ...item, w: item.d, d: item.w }, { ...item, w: item.w * 0.85, d: item.d * 0.9 }];
        let room: Room | null = null;
        for (const size of sizes) room ??= this.island(space, size);
        if (room) {
          this.spareBudget -= polygonArea(room.poly!);
          this.cored = true;
        }
        return Boolean(room);
      });
      if (!made) skipped.push(item.name);
    }
    this.later = [];
    const remote = skipped.filter((name) => this.remote.has(name) && !this.added.some((room) => room.name === name));
    if (remote.length) this.shortfalls.push(`${list(remote)} ${remote.length > 1 ? "were" : "was"} left out, because no free wall is within ${this.needs.cabinExit} m of an exit.`);
    skipped.splice(0, skipped.length, ...skipped.filter((name) => !remote.includes(name)));
    if (skipped.length) this.shortfalls.push(`${list(skipped)} ${skipped.length > 1 ? "were" : "was"} left out, because the desks need that floor or no wall is free without narrowing the way out.`);
    for (const room of this.added) if (!this.spaces.some((item) => item.room === room)) this.spaces.push(this.spaceOf(room));
    this.layLanes();
    this.keepTurns();
  }

  /** Builds one room against a wall. Its back follows the drawn wall, whatever its shape. */
  private carve(space: Space, want: { k: RoomKind; name: string; w: number; d: number; near: boolean }, narrows = false) {
    const wall = ROOMS[want.k].wall as WallKind;
    const entry = this.entries[0];
    const floor = region([space]);
    const options: Array<{ edge: Edge; along: number; value: number }> = [];
    // Enclosed rooms go to the inner walls first, so the desks keep the windows.
    const windows = new Set(this.windows(space));
    const { grid, toExit } = this.measured!.facts;
    // A cabin stays within its walking distance of an exit wherever a wall there is free.
    const far = (edge: Edge, [x, y]: Pt) => {
      const cell = nearestFree(grid, cellAt(grid, x + edge.n[0] * (want.d + 0.6), y + edge.n[1] * (want.d + 0.6)), 1, (next) => toExit[next] < INF);
      return cell < 0 || metres(grid, toExit[cell]) + Math.hypot(want.w, want.d) + 1.6 > this.needs.cabinExit;
    };
    let near = want.k !== "cabin";
    for (const edge of space.edges) {
      for (let along = want.w / 2; along + want.w / 2 <= edge.length; along += 0.2) {
        const at: Pt = [edge.a[0] + edge.u[0] * along, edge.a[1] + edge.u[1] * along];
        if (want.k === "cabin" && far(edge, at)) continue;
        near = true;
        // Rooms line up beside each other, near the entrance or away from it.
        const beside = Math.min(12, ...this.inner.map((other) => Math.max(0, edgeDistance({ ring: other.ring, holes: [] }, ...at) - want.w / 2)));
        options.push({ edge, along, value: (want.near ? -1 : 0.4) * Math.min(30, gap(at, entry)) - (this.inner.length ? beside * 1.6 : 0) - (windows.has(edge) ? 8 : 0) - Math.min(along - want.w / 2, edge.length - along - want.w / 2) * 0.1 });
      }
    }
    if (!near) this.remote.add(want.name);
    this.drawn ??= this.ways([]);
    let spare: { room: Room; front: Ring; harm: number } | null = null;
    const tried: Pt[] = [];
    for (const { edge, along } of options.sort((left, right) => right.value - left.value)) {
      const at = (t: number, deep: number): Pt => [edge.a[0] + edge.u[0] * (along + t) + edge.n[0] * deep, edge.a[1] + edge.u[1] * (along + t) + edge.n[1] * deep];
      const box = (t: number, from: number, to: number): Ring => clockwise([at(-t, from), at(t, from), at(t, to), at(-t, to)]);
      const body = box(want.w / 2 - 0.05, 0.25, want.d);
      const front = box(want.w / 2, want.d, want.d + 1.3);
      if (tried.some((other) => gap(other, at(0, 0)) < 1.5)) continue;
      if (shellBlock(this.shell, body) || shellBlock(this.shell, front, ["door"]) || !insideRing(body, space.ring) || !insideRing(front, space.ring)) continue;
      const around = polygonBox([...body, ...front]);
      if (this.onLane(body, polygonBox(body))) continue;
      if (this.keep.some((other) => meets(other.box, around) && overlapDepth(other.ring, body) > 0)) continue;
      const lane = box(want.w / 2 - 0.03, want.d + 0.03, want.d + 1.27);
      if (this.inner.some((other) => meets(other.box, around) && (covers(lane, other.ring) || covers(body, other.ring)))) continue;
      if (this.placed.some((other) => meets(other.box, around) && (overlapDepth(other.ring, body) > 0 || overlapDepth(other.ring, front) > 0))) continue;
      const shape = shapesOf(intersect(region([{ ring: box(want.w / 2, -0.6, want.d), holes: [] }]), floor)).sort((left, right) => shapeArea(right) - shapeArea(left))[0];
      if (!shape || shape.holes.length || shapeArea(shape) < want.w * want.d * 0.92) continue;
      const poly = tidyRing(shape.ring, 0.01).map(([x, y]): Pt => [r3(x), r3(y)]);
      if (this.inner.some((other) => regionArea(intersect(region([shape]), region([{ ring: other.ring, holes: [] }]))) > 0.02)) continue;
      const [nx, ny] = edge.n;
      const door = Math.abs(ny) > Math.abs(nx) ? (ny > 0 ? "s" : "n") : nx > 0 ? "e" : "w";
      const side = this.variation % 2 ? -1 : 1;
      const [dx, dy] = at(side * (want.w / 2 - 0.85), want.d);
      const room = fitRoomToPoly({ id: nextEntityId(), k: want.k, x: 0, y: 0, r: 0, poly, door, wall, name: want.name }) as Room;
      const bounds = polygonBox(poly);
      room.dp = r3(door === "s" || door === "n" ? (dx - bounds.x) / bounds.w : (dy - bounds.y) / bounds.d);
      const harm = harmOf(this.drawn, this.ways([room]), this.needs) - this.harm;
      if (!spare || harm < spare.harm) spare = { room, front, harm };
      tried.push(at(0, 0));
      if (harm < 0.01 || tried.length > 4) break;
    }
    // A room that narrows a way or makes a dead end longer is only built where the floor cannot do without it.
    if (!spare || (spare.harm >= 0.01 && !narrows)) return null;
    this.added.push(spare.room);
    this.partition(spare.room);
    this.keep.push({ ring: spare.front, box: polygonBox(spare.front) });
    this.harm += spare.harm;
    this.markFloor();
    return spare.room;
  }

  /** True when the facade is a curve, so rooms gather in a core and loose seating may follow the glass. */
  private curved(space: Space) {
    return curvedPlate(this.shell.outline[0] ?? space.ring);
  }

  /** Places lounge groups on the leftover curve, turned with the facade and kept off the desks. */
  private curveSeats(space: Space) {
    const centre = labelPoint(space);
    const taken = this.out.filter((item) => item.k === "desk" || item.k === "sofa");
    const desk = this.out.find((item) => item.k === "desk");
    const grid = desk ? snapQuarter((((desk.r % 1) + 1) % 1)) : 0;
    const spots = space.edges
      .map((edge) => {
        const along = edge.length / 2;
        const inset = 1.7;
        return { x: edge.a[0] + edge.u[0] * along + edge.n[0] * inset, y: edge.a[1] + edge.u[1] * along + edge.n[1] * inset, r: Math.atan2(-edge.n[0], edge.n[1]) / QUARTER, edge };
      })
      .filter((spot) => {
        if (!pointInPolygon([spot.x, spot.y], space.ring)) return false;
        const q = snapQuarter(quarterOf(Math.atan2(spot.edge.u[1], spot.edge.u[0])));
        const across = snapQuarter(grid + 0.5);
        return !sameQuarter(q, grid) && !sameQuarter(q, across);
      })
      .sort((left, right) => {
        const room = (spot: { x: number; y: number }) => Math.min(12, ...taken.map((item) => gap([item.x, item.y], [spot.x, spot.y])), gap([spot.x, spot.y], [centre.x, centre.y]));
        return room(right) - room(left);
      });
    let placed = 0;
    for (const spot of spots) {
      if (placed >= (this.option === "A" ? 2 : 4)) break;
      if (taken.some((item) => gap([item.x, item.y], [spot.x, spot.y]) < 3.2)) continue;
      if (this.best(space, placed % 2 ? SOFAS : LOUNGE, [spot], () => 1, { pad: 0.2, front: 0 })) {
        placed += 1;
        taken.push(...this.out.slice(-4));
      }
    }
    this.plants(space, 2);
    return placed;
  }

  /**
   * Gathers reception, washrooms, and pantry as one core on a curved plate.
   * Reception faces the entrance, the wet rooms sit behind it, and a walking ring stays around the group.
   */
  private packCore(space: Space, items: Array<{ k: RoomKind; name: string; w: number; d: number; near: boolean }>) {
    const wanted = items.filter((item) => KEEP.has(item.k) && !this.added.some((room) => room.k === item.k));
    if (!wanted.length) return [];
    const centre = labelPoint(space);
    const entry = this.entries[0];
    const toward: Pt = [entry[0] - centre.x, entry[1] - centre.y];
    const span = Math.hypot(toward[0], toward[1]) || 1;
    const dir: Pt = [toward[0] / span, toward[1] / span];
    const side: Pt = [-dir[1], dir[0]];
    const pick = (kind: RoomKind) => wanted.find((item) => item.k === kind);
    const reception = pick("reception");
    const pantry = pick("pantry");
    const men = pick("menwc");
    const women = pick("womenwc");
    const access = pick("accessible");
    const layouts: Array<Array<{ item: (typeof wanted)[0]; x: number; y: number; door: "n" | "s" | "e" | "w" }>> = [];
    const row = (list: Array<(typeof wanted)[0] | undefined>, y: number, door: "n" | "s" | "e" | "w") => {
      const rooms = list.filter((item): item is (typeof wanted)[0] => Boolean(item));
      const width = rooms.reduce((sum, item, index) => sum + item.w + (index ? 0.12 : 0), 0);
      let x = -width / 2;
      return rooms.map((item) => {
        const at = { item, x: x + item.w / 2, y, door };
        x += item.w + 0.12;
        return at;
      });
    };
    if (reception) {
      const front = row([reception, pantry], (reception.d + (men?.d ?? women?.d ?? 3.6)) / 2 + 0.08, "s");
      const back = row([men, women, access], -((men?.d ?? 3.6) + reception.d) / 2 - 0.08, "n");
      layouts.push([...front, ...back]);
      layouts.push([...row([reception], reception.d / 2 + 1.1, "s"), ...row([men, women, access], 0, "n"), ...row([pantry], -(pantry?.d ?? 4.2) / 2 - 1.2, "n")]);
    }
    const made: Room[] = [];
    this.drawn ??= this.ways([]);
    for (const layout of layouts) {
      for (const turn90 of [false, true]) {
        for (const shift of [0, 1.2, 2.4, -1.2]) {
          const origin: Pt = [centre.x + dir[0] * shift, centre.y + dir[1] * shift];
          const trial: Array<{ room: Room; front: Ring }> = [];
          let ok = true;
          for (const cell of layout) {
            const localX = turn90 ? cell.y : cell.x;
            const localY = turn90 ? -cell.x : cell.y;
            const x = origin[0] + side[0] * localX + dir[0] * localY;
            const y = origin[1] + side[1] * localX + dir[1] * localY;
            const w = turn90 ? cell.item.d : cell.item.w;
            const d = turn90 ? cell.item.w : cell.item.d;
            const face: Pt = cell.item.k === "reception" ? dir : [x - origin[0], y - origin[1]];
            const door: "n" | "s" | "e" | "w" = Math.abs(face[1]) > Math.abs(face[0]) ? (face[1] > 0 ? "s" : "n") : face[0] > 0 ? "e" : "w";
            const body = clockwise(boxRing(x, y, w - 0.08, d - 0.08, 0));
            const front =
              door === "s" ? clockwise(boxRing(x, y + d / 2 + 0.65, w, 1.3, 0))
              : door === "n" ? clockwise(boxRing(x, y - d / 2 - 0.65, w, 1.3, 0))
              : door === "e" ? clockwise(boxRing(x + w / 2 + 0.65, y, 1.3, d, 0))
              : clockwise(boxRing(x - w / 2 - 0.65, y, 1.3, d, 0));
            if (shellBlock(this.shell, body) || shellBlock(this.shell, front, ["door"]) || !insideRing(body, space.ring) || !insideRing(front, space.ring)) {
              ok = false;
              break;
            }
            if (trial.some((other) => overlapDepth(other.room.poly!, body) > 0.02 || overlapDepth(other.front, body) > 0.02)) {
              ok = false;
              break;
            }
            const poly = tidyRing(clockwise(boxRing(x, y, w, d, 0)), 0.01).map(([px, py]): Pt => [r3(px), r3(py)]);
            const wall = ROOMS[cell.item.k].wall as WallKind;
            trial.push({ room: fitRoomToPoly({ id: nextEntityId(), k: cell.item.k, x: 0, y: 0, r: 0, poly, door, wall, name: cell.item.name }) as Room, front });
          }
          if (!ok || trial.length < wanted.filter((item) => layout.some((cell) => cell.item.k === item.k)).length) continue;
          const rooms = trial.map((item) => item.room);
          const harm = harmOf(this.drawn, this.ways(rooms), this.needs) - this.harm;
          if (harm >= 0.01) continue;
          for (const item of trial) {
            this.added.push(item.room);
            this.partition(item.room);
            this.keep.push({ ring: item.front, box: polygonBox(item.front) });
            made.push(item.room);
          }
          this.harm += harm;
          this.cored = true;
          this.markFloor();
          return made;
        }
      }
    }
    return made;
  }

  /** Places one room in the open floor, used when a curve leaves no wall long enough to build against. */
  private island(space: Space, want: { k: RoomKind; name: string; w: number; d: number; near: boolean }, narrows = false) {
    const wall = ROOMS[want.k].wall as WallKind;
    const entry = this.entries[0];
    const centre = labelPoint(space);
    const floor = region([space]);
    const box = polygonBox(space.ring);
    const ring = this.curved(space) ? 2.1 : 1.4;
    const options: Array<{ x: number; y: number; w: number; d: number; value: number }> = [];
    const step = Math.max(0.7, Math.min(1.1, Math.sqrt(space.area) / 14));
    for (const [w, d] of [[want.w, want.d], [want.d, want.w]] as Array<[number, number]>) {
      for (let y = box.y + d / 2 + ring; y <= box.y + box.d - d / 2 - ring; y += step) {
        for (let x = box.x + w / 2 + ring; x <= box.x + box.w - w / 2 - ring; x += step) {
          const beside = this.added.length
            ? Math.min(...this.added.map((room) => {
                const gapX = Math.max(0, Math.abs(x - room.x) - (w + (room.w ?? 0)) / 2);
                const gapY = Math.max(0, Math.abs(y - room.y) - (d + (room.d ?? 0)) / 2);
                return Math.hypot(gapX, gapY);
              }))
            : gap([x, y], [centre.x, centre.y]);
          const toward = gap([x, y], entry);
          if (want.k === "cabin") {
            const { grid, toExit } = this.measured!.facts;
            const cell = nearestFree(grid, cellAt(grid, x, y), 1, (next) => toExit[next] < INF);
            if (cell < 0 || metres(grid, toExit[cell]) + Math.hypot(w, d) + 1.6 > this.needs.cabinExit) continue;
          }
          // On a curve the spare rooms join the core, so the desks keep one walking ring. Elsewhere they keep a gap.
          const cluster = this.added.length ? (this.curved(space) ? -beside * 3.2 : -Math.abs(beside - 1.8) * 2.4) : -beside * 0.4;
          const value = (want.near ? -toward : toward * 0.15) + cluster - gap([x, y], [centre.x, centre.y]) * 0.25;
          options.push({ x, y, w, d, value });
        }
      }
    }
    this.drawn ??= this.ways([]);
    let spare: { room: Room; front: Ring; harm: number } | null = null;
    const tried: Pt[] = [];
    for (const option of options.sort((left, right) => right.value - left.value)) {
      if (tried.some((other) => gap(other, [option.x, option.y]) < 1.2)) continue;
      const body = clockwise(boxRing(option.x, option.y, option.w - 0.08, option.d - 0.08, 0));
      const door: "n" | "s" | "e" | "w" = Math.abs(entry[1] - option.y) > Math.abs(entry[0] - option.x) ? (entry[1] > option.y ? "s" : "n") : entry[0] > option.x ? "e" : "w";
      const front =
        door === "s" ? clockwise(boxRing(option.x, option.y + option.d / 2 + 0.65, option.w, 1.3, 0))
        : door === "n" ? clockwise(boxRing(option.x, option.y - option.d / 2 - 0.65, option.w, 1.3, 0))
        : door === "e" ? clockwise(boxRing(option.x + option.w / 2 + 0.65, option.y, 1.3, option.d, 0))
        : clockwise(boxRing(option.x - option.w / 2 - 0.65, option.y, 1.3, option.d, 0));
      if (shellBlock(this.shell, body) || shellBlock(this.shell, front, ["door"]) || !insideRing(body, space.ring) || !insideRing(front, space.ring)) continue;
      if (space.holes.some((hole) => covers(body, hole) || covers(front, hole))) continue;
      const around = polygonBox([...body, ...front]);
      if (this.onLane(body, polygonBox(body))) continue;
      if (this.keep.some((other) => meets(other.box, around) && overlapDepth(other.ring, body) > 0)) continue;
      if (this.inner.some((other) => meets(other.box, around) && (covers(front, other.ring) || covers(body, other.ring)))) continue;
      if (this.placed.some((other) => meets(other.box, around) && (overlapDepth(other.ring, body) > 0 || overlapDepth(other.ring, front) > 0))) continue;
      const shape = shapesOf(intersect(region([{ ring: clockwise(boxRing(option.x, option.y, option.w, option.d, 0)), holes: [] }]), floor)).sort((left, right) => shapeArea(right) - shapeArea(left))[0];
      if (!shape || shape.holes.length || shapeArea(shape) < option.w * option.d * 0.92) continue;
      const poly = tidyRing(shape.ring, 0.01).map(([x, y]): Pt => [r3(x), r3(y)]);
      if (this.inner.some((other) => regionArea(intersect(region([shape]), region([{ ring: other.ring, holes: [] }]))) > 0.02)) continue;
      const room = fitRoomToPoly({ id: nextEntityId(), k: want.k, x: 0, y: 0, r: 0, poly, door, wall, name: want.name }) as Room;
      const harm = harmOf(this.drawn, this.ways([room]), this.needs) - this.harm;
      if (!spare || harm < spare.harm) spare = { room, front, harm };
      tried.push([option.x, option.y]);
      if (harm < 0.01 || tried.length > (this.curved(space) ? 24 : 8)) break;
    }
    if (!spare || (spare.harm >= 0.01 && !narrows)) return null;
    this.added.push(spare.room);
    this.partition(spare.room);
    this.keep.push({ ring: spare.front, box: polygonBox(spare.front) });
    this.harm += spare.harm;
    this.markFloor();
    return spare.room;
  }

  /** Cabins with no wall close enough to an exit. */
  private readonly remote = new Set<string>();
  /** The ways before any room was added, and how much the added ones already narrow them. */
  private drawn: ReturnType<typeof buildFacts> | null = null;
  private harm = 0;

  /** The ways over the floor with some rooms more. */
  private ways(more: Room[]) {
    const facts = buildFacts({ ...this.source, ents: [...this.rooms, ...this.added, ...more, ...this.parts] }, this.context, 10, undefined, true);
    return copyFacts(facts, { occupants: Math.max(facts.occupants, this.brief.ws) });
  }

  // ---------------- final check ----------------

  /** Drops anything that a person could not walk up to. */
  settle() {
    const { reach } = this.walk();
    const loose = new Set<FurnitureKind>(["plant", "tallplant", "display", "wboard"]);
    // Rooms the drawing shows without a door stay furnished, because the way in was not drawn.
    const closed = this.spaces.filter((space) => space.room.wall !== "open" && !space.doors.length);
    return this.out.filter((item) => loose.has(item.k as FurnitureKind) || closed.some((space) => pointInPolygon([item.x, item.y], space.ring)) || this.around(item).some((cell) => reach[cell] < INF));
  }
}

/** Smallest first queue for the lane search. */
class Heap {
  private readonly items: Array<[number, number]> = [];
  push(value: number, cell: number) {
    const { items } = this;
    items.push([value, cell]);
    for (let at = items.length - 1; at > 0; ) {
      const up = (at - 1) >> 1;
      if (items[up][0] <= items[at][0]) break;
      [items[up], items[at]] = [items[at], items[up]];
      at = up;
    }
  }
  pop() {
    const { items } = this;
    const top = items[0];
    const last = items.pop();
    if (!top || !items.length) return top;
    items[0] = last!;
    for (let at = 0; ; ) {
      let least = at;
      for (const child of [at * 2 + 1, at * 2 + 2]) if (child < items.length && items[child][0] < items[least][0]) least = child;
      if (least === at) return top;
      [items[least], items[at]] = [items[at], items[least]];
      at = least;
    }
  }
}

/** True when a convex outline shares floor with a room of any shape. */
const covers = (item: Ring, room: Ring) => crossesRing(item, room) || pointInPolygon(item[0], room) || pointInPolygon(room[0], item);
const middleOf = (edge: Edge): Pt => [edge.a[0] + (edge.u[0] * edge.length) / 2, edge.a[1] + (edge.u[1] * edge.length) / 2];
const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : (items[0] ?? ""));

/** Designs the interior of a drawn building without changing the building. */
export function furnishShell(source: LayoutDoc, brief: Brief, option: OptionId, variation = 0, context: BuildingContext = defaultContext(), roomLimit = Infinity): LayoutDoc {
  type Plan = ReturnType<typeof furnishOnce>;
  const rooms = ({ doc }: Plan) => doc.ents.filter((entity) => doc.made?.includes(entity.id));
  const areaOf = (list: Entity[]) => list.reduce((sum, room) => sum + polygonArea(room.poly!), 0);
  const spare = (plan: Plan) => rooms(plan).filter((room) => !KEEP.has(room.k as RoomKind));
  const worth = (plan: Plan) => Math.min(plan.seats, brief.ws) * ROOM_PER_DESK + areaOf(spare(plan)) + (spare(plan).some((room) => room.k === "meeting" || room.k === "board") ? ROOM_PER_DESK * 8 : 0);
  let best = furnishOnce(source, brief, option, variation, context, roomLimit, 0);
  let last = best;
  // The desks come first. When clearing the passages costs too many of them, they stand closer together first.
  // When that is not enough, the floor is planned again with just enough fewer rooms.
  let [limit, closer, cuts] = [roomLimit, 0, 0];
  while (last.seats < brief.ws) {
    if (last.slack > 0) closer += last.seats < brief.ws * 0.95 ? last.slack : 1;
    else if (cuts < 2 && spare(last).length) {
      limit = cuts ? 0 : Math.max(0, areaOf(rooms(last)) - Math.max(12, (brief.ws - last.seats) * AREA_PER_DESK * 2));
      cuts += 1;
    } else break;
    last = furnishOnce(source, brief, option, variation, context, limit, closer);
    if (worth(last) > worth(best)) best = last;
  }
  return best.doc;
}

function furnishOnce(source: LayoutDoc, brief: Brief, option: OptionId, variation: number, context: BuildingContext, roomLimit: number, closer: number): { doc: LayoutDoc; seats: number; slack: number } {
  const shell = source.shell!;
  // Rooms an earlier run added are designed again. Rooms from the drawing or added by hand stay.
  const rooms = source.ents.filter((entity) => isRoom(entity) && !source.made?.includes(entity.id)) as Room[];
  const parts = source.ents.filter((entity) => !isRoom(entity) && furnitureSpec(entity)?.part);
  const work = new Furnisher(shell, source, rooms, parts, brief, option, variation, context, roomLimit, closer);
  const unknown: string[] = [];
  let furnished = 0;
  const run = (space: Space) => {
    const done = work.furnish(space);
    if (done === true) furnished += 1;
    else if (done === false) unknown.push(space.room.name || ROOMS[space.room.k].n);
  };
  // Fixed uses first, so the open floor is planned for exactly the people who are left.
  [...work.spaces].filter((space) => !work.isWork(space)).sort((left, right) => right.area - left.area).forEach(run);
  work.divide();
  const floors = work.share();
  const open = floors.filter((space) => !isTeamRoom(space.room));
  for (const space of floors) {
    if (open.includes(space)) {
      const rest = open.slice(open.indexOf(space));
      const total = Math.max(1, rest.reduce((sum, item) => sum + work.capacity(item), 0));
      work.wants.set(space, rest.length === 1 ? Math.max(0, brief.ws - work.seats) : Math.round(Math.min(1, Math.max(0, brief.ws - work.seats) / total) * work.capacity(space)));
    }
    run(space);
  }
  // Anything the open floor could not hold goes to the rooms with floor to spare.
  const before = work.seats;
  for (const space of floors.filter((item) => item !== open.at(-1)).sort((left, right) => right.area - left.area)) if (work.seats < brief.ws && space.area > 40) work.blocks(space, brief.ws - work.seats, 2);
  if (work.seats > before) work.shortfalls.push(`${work.seats - before} ${work.seats - before > 1 ? "desks" : "desk"} went to rooms with floor to spare, beyond the seats marked on the drawing, because the open floor is full.`);
  work.annex();
  for (const room of work.added) {
    const space = work.spaces.find((item) => item.room === room);
    if (space) work.furnish(space);
  }
  for (let round = 0; round < 4; round += 1) {
    if (!work.ease() || round === 3) break;
    // The desks that gave way may still find room elsewhere.
    work.refill(floors);
  }
  const items = work.settle();
  const seats = items.reduce((sum, item) => sum + (furnitureSpec(item).seats ?? 0), 0);
  const main = [...work.planned].sort((left, right) => right.desks - left.desks)[0];
  const sealed = [...work.sealed].filter((space) => space.area > 12 && roomUse(space.room, space.area, shell) !== "core").map((space) => space.room.name || ROOMS[space.room.k].n);
  const kept = source.notes.filter((note) => note.startsWith("Converted from") || note.startsWith("Planned inside") || shell.issues.includes(note));
  const notes = [
    ...(kept.length ? kept : ["Converted from the uploaded floor plan."]),
    `Architect scheme: ${schemeLabel(work.scheme)}.`,
    `Furnished ${furnished} rooms by the names on the drawing. The drawn walls, columns, doors, and rooms were not changed.`,
    ...(seats ? [`Planned ${seats} workstations on ${Math.round(shell.net * SQFT_PER_M2).toLocaleString("en-IN")} sq ft of carpet area, which is ${Math.round((shell.net * SQFT_PER_M2) / seats)} sq ft each${brief.density ? `, against ${brief.density} in the brief` : ""}.`] : []),
    ...(main ? [`Desks in ${main.space.room.name || "the open floor"} stand in ${main.blocks} team ${main.blocks > 1 ? "blocks" : "block"} of ${main.spacing.width} m desks, with ${(main.spacing.gap + CHAIRS).toFixed(1)} m between worktops and ${main.spacing.cross.toFixed(1)} m cross aisles.${main.across ? " The rows run at right angles to the windows, so screens stay free of glare." : ""}`] : []),
    ...(work.cored && curvedPlate(shell.outline[0] ?? []) ? ["Curved floor: rooms sit in a central core, desks keep the ring of daylight, and the leftover curve is used for seating."] : []),
    ...(work.added.length ? [`Added ${work.added.length} rooms inside the open floor: ${list(work.added.map((room) => room.name!))}.`] : []),
    ...(seats < brief.ws ? [`This floor takes ${seats} workstations, against ${brief.ws} in the brief. ${!work.open ? "The drawing has no open work area." : option === "C" ? "Premium keeps its 1.4 m desks and wide aisles instead of squeezing in the rest. Optimized and Balanced use closer spacing and may seat more." : "The rest do not fit with clear aisles."}`] : []),
    ...(unknown.length ? [`Left empty because the drawing does not say what they are for: ${list([...new Set(unknown)].slice(0, 8))}. Rename a room and generate again to furnish it.`] : []),
    ...(sealed.length ? [`The drawing shows no way in to ${list([...new Set(sealed)].slice(0, 6))}. Check the entrance.`] : []),
    ...(work.tight.length ? [`With the largest table that leaves room to walk around it, ${list([...new Set(work.tight)])} people named on the drawing.`] : []),
    ...work.shortfalls.slice(0, 6),
  ];
  return { seats, slack: work.slack, doc: { ...source, shell, ents: [...rooms, ...work.added, ...parts, ...items], fin: strategyFinish(option), notes, made: work.added.length ? work.added.map((room) => room.id) : undefined, fit: undefined } };
}
