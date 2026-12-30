import { defaultContext, effectiveExits } from "@/compliance/context";
import { buildFacts, cellAt, centre, exitCell, INF, nearestFree, type Grid } from "@/compliance/facts";
import type { BuildingContext } from "@/compliance/types";
import { clearanceOf, FRONT_NEGATIVE, frontRing } from "@/knowledge/rules";
import { architectFor, schemeLabel, type ArchitectScheme } from "./architects";
import { FURNITURE, furnitureSpec, isRoom, ROOMS } from "./catalog";
import { crossesRing, insideRing, overlapDepth, shellBlock } from "./collide";
import { boxRing, doorAt, footprint, spin, turn } from "./geometry";
import { nextEntityId } from "./ids";
import { strategyFinish } from "./layout";
import { edgeDistance, intersect, labelPoint, orientedBox, region, regionArea, shapeArea, shapesOf, tidyRing, type Shape } from "./planGeometry";
import { fitRoomToPoly, pointInPolygon, polygonArea, polygonBox, type Ring } from "./roomShape";
import { doorsOf, shellRoomOf, type Shell } from "./shell";
import type { Brief, Entity, FurnitureKind, LayoutDoc, OptionId, Rect, RoomKind, WallKind } from "./types";

/**
 * Furnishes a building read from a drawing. The walls, columns, doors, and rooms are never touched.
 * Every item follows the direction of its own room or wall, and is kept only when its true outline
 * stands on clear floor, off the walking lanes, and away from every door.
 */

type Pt = [number, number];
type Room = Entity & { k: RoomKind; w: number; d: number };
type Space = Shape & { room: Room; drawn: boolean; area: number; turn: number; doors: Pt[]; edges: Edge[] };
/** One straight wall of a room. `n` points into the room. */
type Edge = { a: Pt; u: Pt; n: Pt; length: number };
/** One item of a group, placed relative to the group's centre and direction. */
type Part = { k: FurnitureKind; x: number; y: number; q: number };
type Module = { w: number; d: number; parts: Part[] };
type Placed = { ring: Ring; box: Rect; front?: Ring };
type Spot = { x: number; y: number; r: number };
type Rules = { pad?: number; front?: number; lanes?: boolean };

const QUARTER = Math.PI / 2;
const r3 = (value: number) => Math.round(value * 1000) / 1000;
const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d;
const gap = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const single = (k: FurnitureKind, q = 0): Module => {
  const [w, d] = q % 2 ? [FURNITURE[k].d, FURNITURE[k].w] : [FURNITURE[k].w, FURNITURE[k].d];
  return { w, d, parts: [{ k, x: 0, y: 0, q }] };
};

/** Two desks back to back. */
const PAIR: Module = { w: 1.4, d: 3, parts: [{ k: "desk", x: 0, y: -0.75, q: 2 }, { k: "desk", x: 0, y: 0.75, q: 0 }] };
const BENCHES: Module = { w: 5.6, d: 3, parts: [{ k: "bench", x: 0, y: -0.75, q: 2 }, { k: "bench", x: 0, y: 0.75, q: 0 }] };
/** A sofa with a table and two chairs facing it. */
const LOUNGE: Module = { w: 2.2, d: 3.2, parts: [{ k: "sofa", x: 0, y: 1.1, q: 0 }, { k: "coffee", x: 0, y: 0, q: 0 }, { k: "arm", x: -0.6, y: -1.1, q: 2 }, { k: "arm", x: 0.6, y: -1.1, q: 2 }] };
const SOFAS: Module = { w: 2.2, d: 3.2, parts: [{ k: "sofa", x: 0, y: 1.1, q: 0 }, { k: "coffee", x: 0, y: 0, q: 0 }, { k: "sofa", x: 0, y: -1.1, q: 2 }] };

const EMPTY = /corridor|passage|lift|elevator|stair|ramp|shaft|duct|riser|toilet|wash ?room|rest ?room|\bw\.?c\b|shower|janitor|house ?keep|electric|\belec\b|\bups\b|battery|\bpanel|\bmeter|\bahu\b|a\.h\.u|hvac|\bphe\b|\bfhr\b|pump|\bdg\b|plant room|prayer|terrace|balcony/i;
const SERVICE = new Set<RoomKind>(["wc", "menwc", "womenwc", "accessible", "staircase", "fireexit", "electrical", "housekeep", "lobby", "sitout"]);
const WORK = /work ?(station|space|area|bay)|open (office|plan|area)|office area|\bbay\b|\bhall\b|staff area|team area|bpo|production/i;
const DESKS = /faculty|\bcell\b|transport|security|admin|\bhr\b|human|finance|account|legal|procure|office|desk|staff|help ?desk|command|control|\bbms\b|\bcctv\b|surveillance|supervisor|coordinator|engineer/i;

/** The number of people or seats printed in a room name. */
export function seatsNamed(name: string) {
  const found = name.match(/(\d{1,4})\s*-?\s*(?:pax|seat|person|people|ppl|heads?\b)/i);
  return found ? Number(found[1]) : 0;
}

class Furnisher {
  readonly out: Entity[] = [];
  readonly added: Room[] = [];
  readonly spaces: Space[] = [];
  readonly entries: Pt[];
  readonly scheme: ArchitectScheme;
  private readonly placed: Placed[] = [];
  private readonly keep: Array<{ ring: Ring; box: Rect }> = [];
  private grid!: Grid;
  private lane!: Uint8Array;
  private seats = 0;
  private group: Placed[] | null = null;

  constructor(
    readonly shell: Shell,
    readonly source: LayoutDoc,
    readonly rooms: Room[],
    readonly parts: Entity[],
    readonly brief: Brief,
    readonly option: OptionId,
    readonly variation: number,
    readonly context: BuildingContext,
  ) {
    this.scheme = architectFor(option, variation);
    for (const part of parts) this.block(footprint(part));
    for (const room of rooms) this.spaces.push(this.spaceOf(room));
    this.entries = effectiveExits(context, source).map((exit): Pt => [exit.x, exit.y]);
    if (!this.entries.length) this.entries.push([source.W / 2, source.D / 2]);
    this.layLanes();
  }

  private block(ring: Ring) {
    this.placed.push({ ring, box: polygonBox(ring) });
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
    }
    return {
      room,
      ring: shape.ring,
      holes: shape.holes,
      drawn: Boolean(drawn),
      area: drawn?.area ?? polygonArea(shape.ring),
      turn: (drawn?.angle ?? orientedBox(shape.ring).angle) / QUARTER,
      doors: drawn ? doorsOf(this.shell, drawn).map((item) => item.door.at) : room.wall === "open" ? [] : [[door.x, door.y]],
      edges: edgesOf(shape.ring),
    };
  }

  // ---------------- walking lanes ----------------

  /** Keeps a corridor's width clear on the way from every outside door to every room. */
  layLanes() {
    const doc = { ...this.source, ents: [...this.rooms, ...this.added, ...this.parts] };
    const facts = buildFacts(doc, this.context);
    const { grid } = facts;
    this.grid = grid;
    this.lane = new Uint8Array(grid.nx * grid.ny);
    const width = this.option === "C" ? 1.8 : 1.5;
    const cost = new Float64Array(grid.nx * grid.ny).fill(Infinity);
    const from = new Int32Array(grid.nx * grid.ny).fill(-1);
    const heap = new Heap();
    for (const exit of facts.exits) {
      const cell = exitCell(grid, exit, doc);
      if (cell < 0) continue;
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
          const wide = Math.min(1, Math.max(0, grid.clear[next] - width) / 1.5);
          const total = value + (dx && dy ? Math.SQRT2 : 1) * (1 + tight * 4 + wide * 1.2);
          if (total >= cost[next]) continue;
          cost[next] = total;
          from[next] = cell;
          heap.push(total, next);
        }
      }
    }
    const reach = Math.ceil(width / 2 / grid.g);
    const mark = (cell: number) => {
      const x = cell % grid.nx;
      const y = (cell - x) / grid.nx;
      for (let dy = -reach; dy <= reach; dy += 1) {
        for (let dx = -reach; dx <= reach; dx += 1) {
          const [X, Y] = [x + dx, y + dy];
          if (X >= 0 && Y >= 0 && X < grid.nx && Y < grid.ny && Math.hypot(dx, dy) * grid.g <= width / 2) this.lane[Y * grid.nx + X] = 1;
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
  }

  private onLane(ring: Ring, box: Rect) {
    const { g, nx, ny } = this.grid;
    for (let y = Math.max(0, Math.floor(box.y / g)); y <= Math.min(ny - 1, Math.floor((box.y + box.d) / g)); y += 1) {
      for (let x = Math.max(0, Math.floor(box.x / g)); x <= Math.min(nx - 1, Math.floor((box.x + box.w) / g)); x += 1) {
        if (this.lane[y * nx + x] && pointInPolygon([(x + 0.5) * g, (y + 0.5) * g], ring)) return true;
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
    if (!insideRing(ring, space.ring)) return false;
    const box = polygonBox(ring);
    if (space.holes.some((hole) => crossesRing(ring, hole) || pointInPolygon(ring[0], hole) || pointInPolygon(hole[0], ring))) return false;
    if (this.keep.some((other) => meets(other.box, box) && overlapDepth(other.ring, ring) > 0)) return false;
    if (this.added.some((room) => room !== space.room && meets(polygonBox(room.poly!), box) && (crossesRing(ring, room.poly!) || pointInPolygon(ring[0], room.poly!)))) return false;
    if (shellBlock(this.shell, ring)) return false;
    if (lanes && this.onLane(ring, box)) return false;
    const others = (outline: Ring, around: Rect, fronts: boolean) =>
      this.placed.some((other) => !this.group?.includes(other) && ((meets(other.box, around) && overlapDepth(other.ring, outline) > 0.005) || (fronts && other.front !== undefined && overlapDepth(other.front, outline) > 0.02)));
    if (others(ring, box, true)) return false;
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
    const placed: Placed = { ring, box: polygonBox(ring), ...(depth > 0.1 ? { front: frontRing(item, depth) } : {}) };
    this.placed.push(placed);
    this.out.push({ ...item, id: nextEntityId() });
    this.seats += furnitureSpec(item).seats ?? 0;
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

  /** Directions worth trying in a room: its own, and those of its longest walls. */
  private directions(space: Space) {
    const found: Array<{ q: number; length: number }> = [{ q: ((space.turn % 1) + 1) % 1, length: 3 }];
    for (const edge of space.edges) {
      const q = (((Math.atan2(edge.u[1], edge.u[0]) / QUARTER) % 1) + 1) % 1;
      const same = found.find((item) => Math.min(Math.abs(item.q - q), 1 - Math.abs(item.q - q)) < 0.04);
      if (same) same.length += edge.length;
      else found.push({ q, length: edge.length });
    }
    return found.sort((left, right) => right.length - left.length).slice(0, 3).map((item) => item.q);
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
    const group = [...winner, ...this.out.filter((item) => module.parts.some((part) => FURNITURE[part.k].seats && item.k === part.k))];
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
    if (SERVICE.has(k) || EMPTY.test(name)) return "base";
    if (/dish ?wash/i.test(name)) return this.kitchen(space, "dishwasher");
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
    if (people) return this.meeting(space, people);
    if (space.area >= 30 && !space.drawn) return this.work(space);
    return space.area >= 30 && this.work(space);
  }

  meeting(space: Space, people: number) {
    const order: Array<[FurnitureKind, number]> = [["meet12", 12], ["meet8", 8], ["meet6", 6], ["meet4", 4], ["meet2", 2]];
    // The smallest table that seats everyone, then smaller ones when the room is tight.
    const start = Math.max(0, order.findLastIndex(([, seats]) => seats >= people));
    const table = order.slice(start).find(([k]) => this.middle(space, single(k), { pad: 0.25, front: 0 }))?.[0];
    if (!table) return false;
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
    if (seats < people) this.shortfalls.push(`${space.room.name || "The dining hall"} seats ${seats} of the ${people} people named on the drawing with full walking lanes.`);
    this.plants(space, this.option === "A" ? 2 : Math.min(8, Math.round(space.area / 60)));
    return seats > 0;
  }
  readonly shortfalls: string[] = [];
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
    if (space.area > 45 && people > 8) return this.work(space);
    this.line(space, "desk", people, { join: 0.05 });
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

  // ---------------- open workspace ----------------

  /** Adds the rooms the brief asks for along the walls of a large open space, then fills the rest with desks. */
  work(space: Space) {
    const start = this.seats;
    this.open = true;
    if (space.area >= 110) this.divide(space);
    const left = () => this.brief.ws - this.seats;
    const { gap: aisle } = this.scheme;
    const wide = Math.max(1.2, Math.min(1.8, aisle)) + (this.option === "C" ? 0.3 : 0);
    if (this.option !== "A" && space.area > 90) this.middle(space, single(this.option === "C" ? "huddle" : "high"), { pad: 0.7, front: 0 });
    for (let index = 0; index < Math.min(this.brief.booth, Math.floor(space.area / 60)); index += 1) this.wall(space, "booth");
    if (this.option === "A" && left() >= 8) this.rows(space, BENCHES, { gapU: 1.3, gapV: wide, per: 4, limit: left(), pad: 0.05 });
    if (left() > 0) this.rows(space, PAIR, { gapU: 0, gapV: wide, per: 1, limit: left(), pad: 0.02, run: Math.max(3, Math.min(8, Math.round(this.scheme.cluster))), cross: 1.3 });
    if (left() > 0) this.rows(space, single("desk"), { gapU: 0, gapV: 1.2, per: 1, limit: left(), pad: 0.02, front: 0.8 });
    if (space.area > 90) this.wall(space, "printer");
    this.line(space, "store", Math.min(6, Math.floor(space.area / 60)));
    this.plants(space, this.option === "A" ? 1 : Math.min(8, Math.round(space.area / 50)));
    return this.seats > start || this.out.length > 0;
  }

  private has(...kinds: RoomKind[]) {
    return [...this.rooms, ...this.added].some((room) => kinds.includes(room.k));
  }

  divide(space: Space) {
    const { brief, option } = this;
    const scale = option === "C" ? 1.15 : option === "A" ? 0.92 : 1;
    const wanted: Array<{ k: RoomKind; name: string; w: number; d: number; near: boolean }> = [];
    const add = (k: RoomKind, name: string, w: number, d: number, near = false) => wanted.push({ k, name, w: w * scale, d: d * scale, near });
    if (!this.has("reception")) add("reception", "Reception", 6, 4.4, true);
    if (!this.has("pantry") && space.area > 150) add("pantry", "Pantry", 5, 4.2);
    const meetings = this.rooms.filter((room) => room.k === "meeting" || room.k === "board").length;
    for (let index = meetings; index < brief.meet; index += 1) add(index === 0 && option === "C" ? "board" : "meeting", index === 0 && option === "C" ? "Boardroom" : `Meeting ${index + 1}`, index === 0 ? 5.6 : 4.4, 4.2, index === 0);
    const cabins = this.rooms.filter((room) => room.k === "cabin").length;
    for (let index = cabins; index < brief.cab; index += 1) add("cabin", `Cabin ${index + 1}`, 3.4, 3.8);
    if (!this.has("it") && space.area > 300) add("it", "IT room", 3.4, 3);
    if (!this.has("storeroom") && space.area > 200) add("storeroom", "Store", 3, 3);
    let budget = space.area * 0.42;
    for (const item of wanted) {
      if (item.w * item.d > budget) continue;
      const made = this.carve(space, item);
      if (!made) this.shortfalls.push(`${item.name} did not fit along the walls of ${space.room.name || "the open space"}.`);
      else budget -= polygonArea(made.poly!);
    }
    if (!this.added.length) return;
    this.layLanes();
    for (const room of this.added) if (!this.spaces.some((item) => item.room === room)) this.spaces.push(this.spaceOf(room));
    this.layLanes();
  }

  /** Builds one room against a wall. Its back follows the drawn wall, whatever its shape. */
  private carve(space: Space, want: { k: RoomKind; name: string; w: number; d: number; near: boolean }) {
    const wall = ROOMS[want.k].wall as WallKind;
    const entry = this.entries[0];
    const floor = region([space]);
    const options: Array<{ edge: Edge; along: number; value: number }> = [];
    for (const edge of space.edges) {
      for (let along = want.w / 2; along + want.w / 2 <= edge.length; along += 0.2) {
        const at: Pt = [edge.a[0] + edge.u[0] * along, edge.a[1] + edge.u[1] * along];
        // Rooms line up beside each other, near the entrance or away from it.
        const beside = Math.min(12, ...this.added.map((room) => Math.max(0, edgeDistance({ ring: room.poly!, holes: [] }, ...at) - want.w / 2)));
        options.push({ edge, along, value: (want.near ? -1 : 0.4) * Math.min(30, gap(at, entry)) - (this.added.length ? beside * 1.2 : 0) - Math.min(along - want.w / 2, edge.length - along - want.w / 2) * 0.1 });
      }
    }
    for (const { edge, along } of options.sort((left, right) => right.value - left.value)) {
      const at = (t: number, deep: number): Pt => [edge.a[0] + edge.u[0] * (along + t) + edge.n[0] * deep, edge.a[1] + edge.u[1] * (along + t) + edge.n[1] * deep];
      const box = (t: number, from: number, to: number): Ring => clockwise([at(-t, from), at(t, from), at(t, to), at(-t, to)]);
      const body = box(want.w / 2 - 0.05, 0.25, want.d);
      const front = box(want.w / 2, want.d, want.d + 1.3);
      if (shellBlock(this.shell, body) || shellBlock(this.shell, front, ["door"]) || !insideRing(body, space.ring) || !insideRing(front, space.ring)) continue;
      const around = polygonBox([...body, ...front]);
      if (this.onLane(body, polygonBox(body))) continue;
      if (this.keep.some((other) => meets(other.box, around) && overlapDepth(other.ring, body) > 0)) continue;
      if (this.added.some((room) => meets(polygonBox(room.poly!), around) && (overlapDepth(clockwise(room.poly!), front) > 0.02 || overlapDepth(clockwise(room.poly!), body) > 0.02))) continue;
      if (this.placed.some((other) => meets(other.box, around) && (overlapDepth(other.ring, body) > 0 || overlapDepth(other.ring, front) > 0))) continue;
      const shape = shapesOf(intersect(region([{ ring: box(want.w / 2, -0.6, want.d), holes: [] }]), floor)).sort((left, right) => shapeArea(right) - shapeArea(left))[0];
      if (!shape || shape.holes.length || shapeArea(shape) < want.w * want.d * 0.92) continue;
      const poly = tidyRing(shape.ring, 0.01).map(([x, y]): Pt => [r3(x), r3(y)]);
      if (this.added.some((room) => regionArea(intersect(region([shape]), region([{ ring: room.poly!, holes: [] }]))) > 0.02)) continue;
      const [nx, ny] = edge.n;
      const door = Math.abs(ny) > Math.abs(nx) ? (ny > 0 ? "s" : "n") : nx > 0 ? "e" : "w";
      const side = this.variation % 2 ? -1 : 1;
      const [dx, dy] = at(side * (want.w / 2 - 0.85), want.d);
      const room = fitRoomToPoly({ id: nextEntityId(), k: want.k, x: 0, y: 0, r: 0, poly, door, wall, name: want.name }) as Room;
      const bounds = polygonBox(poly);
      room.dp = r3(door === "s" || door === "n" ? (dx - bounds.x) / bounds.w : (dy - bounds.y) / bounds.d);
      this.added.push(room);
      this.keep.push({ ring: front, box: polygonBox(front) });
      return room;
    }
    return null;
  }

  // ---------------- final check ----------------

  /** Drops anything that a person could not walk up to. */
  settle() {
    const doc = { ...this.source, ents: [...this.rooms, ...this.added, ...this.parts, ...this.out] };
    const { grid, toExit } = buildFacts(doc, this.context);
    const reached = (item: Entity) => {
      const ring = footprint(item, 0.35);
      return ring.some((a, index) => {
        const b = ring[(index + 1) % ring.length];
        const count = Math.max(1, Math.ceil(gap(a, b) / 0.25));
        return Array.from({ length: count }, (_, step): Pt => [a[0] + ((b[0] - a[0]) * step) / count, a[1] + ((b[1] - a[1]) * step) / count]).some(([x, y]) => x > 0 && y > 0 && x < doc.W && y < doc.D && toExit[cellAt(grid, x, y)] < INF);
      });
    };
    const loose = new Set<FurnitureKind>(["plant", "tallplant", "display", "wboard"]);
    // Rooms the drawing shows without a door stay furnished, because the way in was not drawn.
    const closed = this.spaces.filter((space) => space.room.wall !== "open" && !space.doors.length);
    return this.out.filter((item) => loose.has(item.k as FurnitureKind) || closed.some((space) => pointInPolygon([item.x, item.y], space.ring)) || reached(item));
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

const middleOf = (edge: Edge): Pt => [edge.a[0] + (edge.u[0] * edge.length) / 2, edge.a[1] + (edge.u[1] * edge.length) / 2];
const signed = (ring: Ring) => ring.reduce((sum, [x, y], index) => sum + x * ring[(index + 1) % ring.length][1] - ring[(index + 1) % ring.length][0] * y, 0);
const clockwise = (ring: Ring): Ring => (signed(ring) < 0 ? [...ring].reverse() : ring);

/** The straight walls of a room, longest first. Small steps in a drawn wall are ignored. */
function edgesOf(source: Ring): Edge[] {
  const ring = clockwise(tidyRing(source, 0.08));
  return ring
    .map((a, index): Edge => {
      const b = ring[(index + 1) % ring.length];
      const length = gap(a, b) || 1;
      const u: Pt = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      return { a, u, n: [-u[1], u[0]], length };
    })
    .filter((edge) => edge.length > 0.3)
    .sort((left, right) => right.length - left.length);
}

const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : (items[0] ?? ""));

/** Designs the interior of a drawn building without changing the building. */
export function furnishShell(source: LayoutDoc, brief: Brief, option: OptionId, variation = 0, context: BuildingContext = defaultContext()): LayoutDoc {
  const shell = source.shell!;
  // Rooms an earlier run added are designed again. Rooms from the drawing or added by hand stay.
  const rooms = source.ents.filter((entity) => isRoom(entity) && !source.made?.includes(entity.id)) as Room[];
  const parts = source.ents.filter((entity) => !isRoom(entity) && furnitureSpec(entity)?.part);
  const work = new Furnisher(shell, source, rooms, parts, brief, option, variation, context);
  const unknown: string[] = [];
  let furnished = 0;
  // Fixed uses first, so the open workspace gets whatever seats are left.
  const size = (space: Space) => (WORK.test(space.room.name ?? "") || (space.room.k === "other" && space.area >= 30) ? 1 : 0);
  for (const space of [...work.spaces].sort((left, right) => size(left) - size(right) || right.area - left.area)) {
    const done = work.furnish(space);
    if (done === true) furnished += 1;
    else if (done === false) unknown.push(space.room.name || ROOMS[space.room.k].n);
  }
  for (const room of work.added) {
    const space = work.spaces.find((item) => item.room === room);
    if (space) work.furnish(space);
  }
  const items = work.settle();
  const seats = items.reduce((sum, item) => sum + (furnitureSpec(item).seats ?? 0), 0);
  const kept = source.notes.filter((note) => note.startsWith("Converted from") || shell.issues.includes(note));
  const notes = [
    ...(kept.length ? kept : ["Converted from the uploaded floor plan."]),
    `Architect scheme: ${schemeLabel(work.scheme)}.`,
    `Furnished ${furnished} rooms by the names on the drawing. The drawn walls, columns, doors, and rooms were not changed.`,
    ...(work.added.length ? [`Added ${work.added.length} rooms inside the open floor: ${list(work.added.map((room) => room.name!))}.`] : []),
    ...(seats < brief.ws ? [`This floor takes ${seats} workstations, against ${brief.ws} in the brief. ${work.open ? "The rest do not fit with clear aisles." : "The drawing has no open work area."}`] : []),
    ...(unknown.length ? [`Left empty because the drawing does not say what they are for: ${list([...new Set(unknown)].slice(0, 8))}. Rename a room and generate again to furnish it.`] : []),
    ...work.shortfalls.slice(0, 6),
  ];
  return { ...source, shell, ents: [...rooms, ...work.added, ...parts, ...items], fin: strategyFinish(option), notes, made: work.added.length ? work.added.map((room) => room.id) : undefined, fit: undefined };
}
