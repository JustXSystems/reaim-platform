import { onFloor } from "@/studio/catalog";
import { solidRing } from "@/studio/geometry";
import { edgeDistance } from "@/studio/planGeometry";
import { pointInPolygon, polygonBox } from "@/studio/roomShape";
import type { Entity, LayoutDoc } from "@/studio/types";
import { rulesFor, ruleLimit } from "./evaluate";
import { cellAt, centre, doorwayCells, enclosedCell, INF, metres, trace, type Facts, type Grid } from "./facts";
import { corridorLink, corridorNeed, doorFloor, doorTargets, longestDeadEnd, routesFrom } from "./measures/egress";
import { cabinRoutes } from "./measures/interior";
import type { BuildingContext } from "./types";
import { deskTargets, wayWidths, widthGoal, type Target } from "./ways";

/** A way that furniture made narrower than the building allows, with the items to move and by how much. */
export type Closed = { ids: string[]; path: number[]; half: number; items: Array<{ item: Entity; at: [number, number]; short: number }> };

/** Desks lengthen the walk to a cabin a little, so it is built this much closer than the limit, in metres. */
const CABIN_SPARE = 0.6;

/** The passages the active guidelines ask for on a floor, in metres. */
export function passageNeeds(doc: LayoutDoc, context: BuildingContext) {
  const { scope, rules } = rulesFor(doc, context);
  const limit = (topic: string, fallback: number) => ruleLimit(rules, scope, topic, fallback);
  const corridor = rules.rules.find((rule) => rule.topic === "egress.corridor.width");
  return {
    aisle: limit("access.aisle.width", 1.2),
    /** Every width a way to a door is checked at. Escape corridors carry a share of the people, so theirs depends on the exits. */
    doors: (facts: Facts) => [...new Set([limit("access.walking.clearance", 1.2), limit("access.route.width", 1.5), corridor ? corridorNeed(facts, corridor, limit("egress.corridor.width", 1.5)) : 0])].filter((need) => need > 0),
    facade: limit("access.facade.clearance", 0),
    deadEnd: limit("egress.deadend.length", Infinity),
    cabinExit: limit("space.cabin.exit", Infinity),
    cabinFarthest: Boolean(rules.rules.find((rule) => rule.topic === "space.cabin.exit")?.params?.fromFarthest),
    turning: limit("access.turning.space", 1.5),
  };
}

/**
 * The ways to desks or doors that are narrower than the guideline and narrower than the same way in the empty building.
 * For each, the way in that needs the fewest items moved.
 */
export function closedWays(facts: Facts, bare: Facts, need: number, kind: "desks" | "doors" | "links"): Closed[] {
  const { grid } = facts;
  const linked = kind === "links" ? corridorLink(facts, need) : null;
  if (kind === "links" && !linked?.field) return [];
  const targets = kind === "desks" ? deskTargets(facts.doc.ents) : kind === "links" ? linked!.exits : doorTargets(facts, need / 2);
  const { field, routes } = linked?.field ? { field: linked.field, routes: linked.exits } : routesFrom(facts, need, targets);
  const empty = kind === "links" ? new Map((corridorLink(bare, need).exits ?? []).map((exit) => [exit.id, exit.width])) : wayWidths(bare, need, targets);
  // Targets the building serves equally well are looked at together.
  const groups = new Map<number, typeof routes>();
  for (const route of routes) {
    const level = widthGoal(need, grid.g, empty.get(route.id) ?? 0);
    if (route.width >= level - 0.005) continue;
    groups.set(level, [...(groups.get(level) ?? []), route]);
  }
  if (!groups.size) return [];

  const ways = doorwayCells(grid, Math.max(1, need) / 2);
  const items = facts.doc.ents.filter((item) => onFloor(item));
  const found: Closed[] = [];
  for (const [level, group] of groups) {
    const half = level / 2;
    const near = touching(grid, items, half, (cell) => !ways[cell] || Boolean(grid.blocked[cell]));
    const open = (cell: number) => !bare.grid.blocked[cell] && !enclosedCell(grid, cell) && (Boolean(ways[cell]) || bare.grid.clear[cell] >= half);
    const seeds: number[] = [];
    for (let cell = 0; cell < field.length; cell += 1) if (field[cell] >= half && open(cell)) seeds.push(cell);
    const { cost, from } = fewestMoves(grid, seeds, open, near, 0.02);
    const byEnd = new Map<number, Closed>();
    for (const route of group) {
      let around = kind === "doors" ? doorFloor(facts, route.id, Math.max(1.2, need)) : within(facts, route, 1.2);
      // The floor in the doorway itself says nothing about the way there.
      if (kind === "doors" && around.some((cell) => !ways[cell] && cost[cell] < Infinity)) around = around.filter((cell) => !ways[cell]);
      const end = around.reduce((best, cell) => (cost[cell] < (best < 0 ? Infinity : cost[best]) ? cell : best), -1);
      if (end < 0) continue;
      const same = byEnd.get(end);
      if (same) {
        same.ids.push(route.id);
        continue;
      }
      const way = wayBack(grid, end, from, near, half);
      if (way.items.length) byEnd.set(end, { ids: [route.id], ...way });
    }
    found.push(...byEnd.values());
  }
  return found;
}

type Near = Array<Array<{ item: Entity; far: number }> | undefined>;

/** Every cell where a person of a given half width would touch an item, with the items touched. */
function touching(grid: Grid, items: Entity[], half: number, counts: (cell: number) => boolean): Near {
  const near: Near = [];
  for (const item of items) {
    const ring = solidRing(item);
    const box = polygonBox(ring);
    const [x0, x1] = [Math.max(0, Math.floor((box.x - half) / grid.g)), Math.min(grid.nx - 1, Math.floor((box.x + box.w + half) / grid.g))];
    for (let y = Math.max(0, Math.floor((box.y - half) / grid.g)); y <= Math.min(grid.ny - 1, Math.floor((box.y + box.d + half) / grid.g)); y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const cell = y * grid.nx + x;
        const at = centre(grid, cell);
        const far = pointInPolygon(at, ring) ? 0 : edgeDistance({ ring, holes: [] }, ...at);
        if (far < half && counts(cell)) (near[cell] ??= []).push({ item, far });
      }
    }
  }
  return near;
}

/** Walks out from the seeds over the open floor, where every item in the way costs far more than a longer walk. */
function fewestMoves(grid: Grid, seeds: number[], open: (cell: number) => boolean, near: Near, perStep: number) {
  const size = grid.nx * grid.ny;
  const cost = new Float32Array(size).fill(Infinity);
  const from = new Int32Array(size).fill(-1);
  const queue: number[][] = [];
  const push = (cell: number, value: number, last: number) => {
    cost[cell] = value;
    from[cell] = last;
    (queue[Math.round(value * 50)] ??= []).push(cell);
  };
  for (const cell of seeds) push(cell, 0, -1);
  for (let step = 0; step < queue.length; step += 1) {
    const bucket = queue[step];
    if (!bucket) continue;
    for (const cell of bucket) {
      if (Math.round(cost[cell] * 50) !== step) continue;
      const x = cell % grid.nx;
      for (const next of [x ? cell - 1 : -1, x < grid.nx - 1 ? cell + 1 : -1, cell - grid.nx, cell + grid.nx]) {
        if (next < 0 || next >= size || !open(next)) continue;
        let value = cost[cell] + perStep;
        for (const { item } of near[next] ?? []) if (!near[cell]?.some((other) => other.item === item)) value += item.k === "desk" ? 2 : /plant|store|printer|display/.test(item.k) ? 0.6 : 1.2;
        if (value < cost[next] - 1e-6) push(next, value, cell);
      }
    }
  }
  return { cost, from };
}

/** The way from a cell back to where the walk began, with the items that touch it. */
function wayBack(grid: Grid, end: number, from: Int32Array, near: Near, half: number): Omit<Closed, "ids"> {
  const path: number[] = [];
  const moves = new Map<Entity, Closed["items"][number]>();
  for (let cell = end; cell >= 0; cell = from[cell]) {
    path.push(cell);
    for (const { item, far } of near[cell] ?? []) if (half - far > (moves.get(item)?.short ?? 0)) moves.set(item, { item, at: centre(grid, cell), short: half - far });
  }
  return { path, half, items: [...moves.values()] };
}

/** How much added rooms narrow the way to any door, lengthen a dead end, or leave a cabin too far from an exit, beyond what the guidelines allow. Zero means not at all. */
export function harmOf(before: Facts, after: Facts, needs: ReturnType<typeof passageNeeds>) {
  const { g } = after.grid;
  let harm = Math.max(0, longestDeadEnd(after).length - Math.max(needs.deadEnd, longestDeadEnd(before).length + g));
  for (const need of needs.doors(after)) {
    const targets = doorTargets(after, need / 2);
    const empty = wayWidths(before, need, targets);
    for (const [id, width] of wayWidths(after, need, targets)) harm += Math.max(0, widthGoal(need, g, empty.get(id) ?? 0) - width) * 10;
    if (after.exits.length > 1) {
      const open = corridorLink(before, need).width;
      const now = corridorLink(after, need).width;
      harm += Math.max(0, widthGoal(need, g, open) - now) * 10;
    }
  }
  const old = new Set(before.rooms.map((room) => room.id));
  for (const { door, length } of cabinRoutes(after, needs.cabinFarthest)) if (!old.has(door.room.id)) harm += Math.max(0, Math.min(length, 1e3) + CABIN_SPARE - needs.cabinExit);
  for (const door of after.doors) {
    const empty = old.has(door.room.id) ? turningSize(before, door.room.id, needs.turning) : needs.turning;
    harm += Math.max(0, Math.min(needs.turning, empty) - after.grid.g - turningSize(after, door.room.id, needs.turning)) * 10;
  }
  return harm;
}

/**
 * The second way out of a dead end that the furniture made too long. It leaves the shared way within the allowed length
 * and leads to the other exit past the fewest items. `direct` takes the shortest line instead, whatever stands on it.
 */
export function secondWay(facts: Facts, bare: Facts, limit: number, direct = false): Closed | null {
  const { grid } = facts;
  const worst = longestDeadEnd(facts);
  if (worst.length <= limit || longestDeadEnd(bare).length > limit) return null;
  const start = worst.path[0];
  const nearest = bare.perExit.map((field, index) => ({ field, index })).filter(({ field }) => field[start] < INF).sort((a, b) => a.field[start] - b.field[start]).slice(0, 2);
  if (nearest.length < 2) return null;
  // The shared way already leads to one of the two exits.
  const used = facts.perExit.reduce((best, field, index) => (field[start] < facts.perExit[best][start] ? index : best), 0);
  const other = (nearest.find(({ index }) => index !== used) ?? nearest[1]).field;
  const half = 0.45;
  const near = touching(grid, facts.doc.ents.filter((item) => onFloor(item)), half, () => true);
  const straight = (field: Facts["toExit"]) => {
    const path = trace(bare.grid, field, start);
    const back = new Int32Array(grid.nx * grid.ny).fill(-1);
    path.forEach((cell, index) => { if (index) back[cell] = path[index - 1]; });
    return wayBack(grid, path[path.length - 1], back, near, half);
  };
  const branch = () => {
    const walked = (cell: number) => metres(grid, facts.toExit[start] - facts.toExit[cell]);
    const seeds = worst.path.filter((cell) => walked(cell) <= limit * 0.9);
    // The rest of the shared way does not count as a second one.
    const shared = new Set<number>();
    const reach = Math.ceil(1 / grid.g);
    for (const cell of worst.path) {
      if (walked(cell) <= limit) continue;
      const x = cell % grid.nx;
      for (let dy = -reach; dy <= reach; dy += 1) for (let dx = Math.max(-reach, -x); dx <= Math.min(reach, grid.nx - 1 - x); dx += 1) shared.add(cell + dy * grid.nx + dx);
    }
    for (const cell of seeds) shared.delete(cell);
    const ways = doorwayCells(grid, half);
    const { cost, from } = fewestMoves(grid, seeds, (cell) => !bare.grid.blocked[cell] && !shared.has(cell) && (Boolean(ways[cell]) || bare.grid.clear[cell] >= half), near, 0.1);
    const end = other.indexOf(0);
    return end >= 0 && cost[end] < Infinity ? wayBack(grid, end, from, near, half) : null;
  };
  const found = direct ? null : branch();
  // With the second way open, the first one of the empty building may still be shut.
  const way = found?.items.length ? found : [straight(other), ...nearest.map(({ field }) => straight(field))].find(({ items }) => items.length);
  return way ? { ids: [], ...way } : null;
}

/** The largest clear circle a person can turn in outside a door. */
export function turningSize(facts: Facts, id: string, need: number) {
  const cells = doorFloor(facts, id, need / 2 + 1.5);
  return cells.length ? Math.max(...cells.map((cell) => facts.grid.clear[cell])) * 2 : 0;
}

/** Doors whose turning circle the furniture made smaller than the building allows, with the items to move. */
export function blockedTurns(facts: Facts, bare: Facts, need: number): Closed[] {
  const { grid } = facts;
  const found: Closed[] = [];
  for (const door of facts.doors) {
    const empty = turningSize(bare, door.room.id, need);
    const goal = Math.min(need - grid.g, empty);
    if (turningSize(facts, door.room.id, need) >= goal - 0.005) continue;
    const half = goal / 2;
    const cells = doorFloor(bare, door.room.id, need / 2 + 1.5).filter((cell) => bare.grid.clear[cell] >= half - 0.02);
    if (!cells.length) continue;
    const items = facts.doc.ents.filter((item) => onFloor(item)).flatMap((item) => {
      const ring = solidRing(item);
      const near = cells.map((cell) => {
        const at = centre(grid, cell);
        return { at, far: pointInPolygon(at, ring) ? 0 : edgeDistance({ ring, holes: [] }, ...at) };
      }).reduce((a, b) => (b.far < a.far ? b : a));
      return near.far < half ? [{ item, at: near.at, short: half - near.far }] : [];
    });
    if (items.length) found.push({ ids: [door.room.id], path: cells, half, items });
  }
  return found;
}

/** Where a wheelchair can turn outside each door that the empty building serves, as rings to keep free. */
export function turningKeeps(bare: Facts, need: number): Array<{ ring: Array<[number, number]>; box: { x: number; y: number; w: number; d: number } }> {
  const keeps: Array<{ ring: Array<[number, number]>; box: { x: number; y: number; w: number; d: number } }> = [];
  for (const door of bare.doors) {
    const cells = doorFloor(bare, door.room.id, need / 2 + 1.5);
    if (!cells.length) continue;
    const at = cells.reduce((best, cell) => (bare.grid.clear[cell] > bare.grid.clear[best] ? cell : best), cells[0]);
    if (bare.grid.clear[at] * 2 < need - bare.grid.g) continue;
    const [x, y] = centre(bare.grid, at);
    const r = need / 2;
    const ring = Array.from({ length: 16 }, (_, index): [number, number] => {
      const angle = (index / 16) * Math.PI * 2;
      return [x + Math.cos(angle) * r, y + Math.sin(angle) * r];
    });
    keeps.push({ ring, box: { x: x - r, y: y - r, w: r * 2, d: r * 2 } });
  }
  return keeps;
}

function within({ grid }: Facts, { x, y }: Target, reach: number) {
  const start = cellAt(grid, x, y);
  const r = Math.ceil(reach / grid.g);
  const [i, j] = [start % grid.nx, Math.floor(start / grid.nx)];
  const cells: number[] = [];
  for (let b = Math.max(0, j - r); b <= Math.min(grid.ny - 1, j + r); b += 1) for (let a = Math.max(0, i - r); a <= Math.min(grid.nx - 1, i + r); a += 1) if ((a - i) ** 2 + (b - j) ** 2 <= r * r) cells.push(b * grid.nx + a);
  return cells;
}
