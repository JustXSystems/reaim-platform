import { kbNum } from "@/knowledge/runtime";
import { clamp, COVER_LABEL, FINISHES, FLOOR_RATES, FLOORS, FURNITURE, furnitureSpec, isRoom, onFloor, type FurnitureSpec, type LibraryGroup } from "./catalog";
import { crossesRing, overlapDepth, shellBlock, type ShellBlock } from "./collide";
import { boxRing, doorAt, entityName, footprint, hit, inside, rect, solidBox, solidRing, turn } from "./geometry";
import { edgeDistance, fromRings, intersect, regionArea } from "./planGeometry";
import { pointInPolygon, polygonPerimeter, roomArea } from "./roomShape";
import { floorArea, floorPerimeter, outsideDoors, shellBlocked, shellRoomOf } from "./shell";
import type { BoqResult, Clash, Entity, LayoutDoc, Look, Metrics, WalkResult } from "./types";

const BLOCKED: Record<ShellBlock, string> = {
  outside: "is outside the building",
  wall: "cuts through a wall",
  column: "stands in a column",
  glazing: "cuts through the glazing",
  fixture: "stands on a washroom fixture",
  stairs: "stands on the stairs",
  lift: "stands in a lift or shaft",
  door: "blocks a door",
};

/** True when the outlines of two items or rooms overlap, at any angle and in any shape. */
function shapesClash(a: Entity, b: Entity) {
  if (a.poly || b.poly) return regionArea(intersect(fromRings([footprint(a)]), fromRings([footprint(b)]))) > 0.05;
  return (Number.isInteger(a.r) && Number.isInteger(b.r)) || overlapDepth(footprint(a), footprint(b)) > 0.03;
}

export function clashes(doc: LayoutDoc): Clash[] {
  const out: Clash[] = [];
  const { shell } = doc;
  const floor = { x: 0, y: 0, w: doc.W, d: doc.D };
  const items = [];
  // Rooms read from a drawing share walls, never floor, and the walls themselves are checked below.
  const drawn = new Set(shell ? doc.ents.filter((entity) => isRoom(entity) && shellRoomOf(shell, entity)).map((entity) => entity.id) : []);
  for (const entity of doc.ents) {
    const box = rect(entity);
    if (!isRoom(entity) && !onFloor(entity)) {
      const off = shell ? !shell.outline.some((ring) => pointInPolygon([entity.x, entity.y], ring, 0.2)) : !inside(box, floor, 0.2);
      if (off) out.push([entity.id, entity.id, `${entityName(entity)} is outside the ${shell ? "building" : "floor"}`]);
      continue;
    }
    items.push({ entity, box });
  }
  for (let i = 0; i < items.length; i += 1) {
    const a = items[i];
    if (shell && !isRoom(a.entity)) {
      // Partitions are meant to meet walls and columns.
      const block = shellBlock(shell, footprint(a.entity, -0.03), furnitureSpec(a.entity).part ? ["wall", "column", "glazing"] : []);
      if (block) out.push([a.entity.id, a.entity.id, `${entityName(a.entity)} ${BLOCKED[block]}`]);
    } else if (!drawn.has(a.entity.id) && !inside(a.box, floor, 0.05)) out.push([a.entity.id, a.entity.id, `${entityName(a.entity)} is outside the floor`]);
    for (let j = i + 1; j < items.length; j += 1) {
      const b = items[j];
      if (!hit(a.box, b.box, 0.03)) continue;
      const roomA = isRoom(a.entity);
      const roomB = isRoom(b.entity);
      const partA = !roomA && furnitureSpec(a.entity)?.part;
      const partB = !roomB && furnitureSpec(b.entity)?.part;
      if ((partA && partB) || ((partA || partB) && !hit(a.box, b.box, 0.25))) continue;
      if (drawn.has(a.entity.id) && drawn.has(b.entity.id)) continue;
      if (roomA === roomB) {
        // A room added inside one drawn space is a partitioned part of it, not a clash.
        if (roomA && drawn.has(a.entity.id) !== drawn.has(b.entity.id)) {
          const [added, around] = drawn.has(a.entity.id) ? [b.entity, a.entity] : [a.entity, b.entity];
          const own = fromRings([footprint(added)]);
          if (regionArea(own) - regionArea(intersect(own, fromRings([footprint(around)]))) < 0.1) continue;
        }
        if (shapesClash(a.entity, b.entity)) out.push([a.entity.id, b.entity.id, `${entityName(a.entity)} overlaps ${roomA ? entityName(b.entity) : entityName(b.entity).toLowerCase()}`]);
      } else {
        const room = roomA ? a : b;
        const item = roomA ? b : a;
        if (room.entity.wall === "open" || drawn.has(room.entity.id)) continue;
        const cuts = room.entity.poly || !Number.isInteger(item.entity.r) ? crossesRing(footprint(item.entity, -0.05), footprint(room.entity)) : !inside(item.box, room.box, 0.05);
        if (cuts) out.push([item.entity.id, room.entity.id, `${entityName(item.entity)} cuts through ${entityName(room.entity)} wall`]);
      }
    }
  }
  return out;
}

export function walk(doc: LayoutDoc): WalkResult {
  const g = 0.3;
  const nx = Math.ceil(doc.W / g);
  const ny = Math.ceil(doc.D / g);
  const blocked = doc.shell ? shellBlocked(doc.shell, g, nx, ny) : new Uint8Array(nx * ny);
  const cost = new Float32Array(nx * ny).fill(Infinity);
  const fill = (box: { x: number; y: number; w: number; d: number }, ok?: (x: number, y: number) => boolean) => {
    for (let j = Math.max(0, Math.floor(box.y / g)); j < Math.min(ny, box.y / g + 1); j += 1) {
      for (let i = Math.max(0, Math.floor(box.x / g)); i < Math.min(nx, box.x / g + 1); i += 1) {
        const x = (i + 0.5) * g;
        const y = (j + 0.5) * g;
        if (x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.d && (!ok || ok(x, y))) blocked[j * nx + i] = 1;
      }
    }
  };
  for (const entity of doc.ents) {
    if (isRoom(entity)) {
      if (entity.wall === "open" || shellRoomOf(doc.shell, entity)) continue;
      const box = rect(entity);
      const door = doorAt(entity);
      const open = (x: number, y: number) => Math.hypot(x - door.x, y - door.y) > 0.6;
      if (entity.poly && entity.poly.length >= 3) {
        const shape = { ring: entity.poly, holes: [] };
        fill({ x: box.x - 0.16, y: box.y - 0.16, w: box.w + 0.32, d: box.d + 0.32 }, (x, y) => open(x, y) && edgeDistance(shape, x, y) < 0.16);
        continue;
      }
      for (const side of [
        { x: box.x - 0.16, y: box.y - 0.16, w: box.w + 0.32, d: 0.32 },
        { x: box.x - 0.16, y: box.y + box.d - 0.16, w: box.w + 0.32, d: 0.32 },
        { x: box.x - 0.16, y: box.y, w: 0.32, d: box.d },
        { x: box.x + box.w - 0.16, y: box.y, w: 0.32, d: box.d },
      ]) {
        fill(side, open);
      }
    } else if (onFloor(entity)) {
      const ring = Number.isInteger(entity.r) ? null : solidRing(entity);
      fill(solidBox(entity), ring ? (x, y) => pointInPolygon([x, y], ring) : undefined);
    }
  }
  const buckets: number[][] = [[]];
  const ways = outsideDoors(doc.shell).map(({ at: [x, y] }) => Math.min(ny - 1, Math.floor(y / g)) * nx + Math.min(nx - 1, Math.floor(x / g)));
  for (const start of ways.length ? ways : [(ny - 1) * nx + Math.floor(nx / 2)]) {
    cost[start] = 0;
    buckets[0].push(start);
  }
  for (let c = 0; c < buckets.length; c += 1) {
    for (const node of buckets[c] || []) {
      if (cost[node] !== c) continue;
      const x = node % nx;
      const y = (node - x) / nx;
      for (let dy = -1; dy < 2; dy += 1) {
        for (let dx = -1; dx < 2; dx += 1) {
          if (!dx && !dy) continue;
          const X = x + dx;
          const Y = y + dy;
          if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
          const next = Y * nx + X;
          const value = c + (dx && dy ? 7 : 5);
          if (!blocked[next] && value < cost[next]) {
            cost[next] = value;
            buckets[value] = buckets[value] || [];
            buckets[value].push(next);
          }
        }
      }
    }
  }
  let max = 0;
  const cut: string[] = [];
  let far: string | null = null;
  const routes: WalkResult["routes"] = [];
  const seatCell = (entity: LayoutDoc["ents"][number]) => {
    const [ox, oy] = turn(0, 0.45, entity.r);
    const i = Math.floor((entity.x + ox) / g);
    const j = Math.floor((entity.y + oy) / g);
    let value = Infinity;
    let cell = -1;
    for (let y = -1; y < 2; y += 1) {
      for (let x = -1; x < 2; x += 1) {
        const X = i + x;
        const Y = j + y;
        if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
        const next = cost[Y * nx + X];
        if (next < value) {
          value = next;
          cell = Y * nx + X;
        }
      }
    }
    return { value, cell };
  };
  const pathFrom = (cell: number) => {
    const points: Array<[number, number]> = [];
    let node = cell;
    for (let step = 0; step < nx * ny; step += 1) {
      const x = node % nx;
      const y = (node - x) / nx;
      points.push([(x + 0.5) * g, (y + 0.5) * g]);
      if (cost[node] === 0) break;
      let best = cost[node];
      let next = node;
      for (let dy = -1; dy < 2; dy += 1) {
        for (let dx = -1; dx < 2; dx += 1) {
          if (!dx && !dy) continue;
          const X = x + dx;
          const Y = y + dy;
          if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
          const value = cost[Y * nx + X];
          if (value < best) {
            best = value;
            next = Y * nx + X;
          }
        }
      }
      if (next === node) break;
      node = next;
    }
    return points;
  };
  for (const entity of doc.ents) {
    if (entity.k !== "desk" && entity.k !== "bench") continue;
    const { value, cell } = seatCell(entity);
    if (value === Infinity || cell < 0) cut.push(entity.id);
    else {
      const points = pathFrom(cell);
      routes.push({ id: entity.id, metres: (value * g) / 5, points });
      if (value > max) {
        max = value;
        far = entity.id;
      }
    }
  }
  return { g, nx, ny, C: cost, max: (max * g) / 5, cut, far, routes };
}

export function wallLengths(doc: LayoutDoc) {
  const lengths = { glass: 0, solid: 0 };
  const seen = new Set<string>();
  // A drawn partition is a thin loop, so its length is half of the way around it.
  for (const wall of doc.shell?.walls ?? []) if (wall.kind === "partition") lengths.solid += [wall.ring, ...wall.holes].reduce((sum, ring) => sum + polygonPerimeter(ring), 0) / 2;
  for (const entity of doc.ents) {
    if (isRoom(entity) && shellRoomOf(doc.shell, entity)) continue;
    if (isRoom(entity) && entity.wall !== "open" && doc.shell && entity.poly) {
      // The side that lies on a drawn wall needs no partition of its own.
      entity.poly.forEach(([x1, y1], index) => {
        const [x2, y2] = entity.poly![(index + 1) % entity.poly!.length];
        const count = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / 0.2));
        const free = Array.from({ length: count }, (_, step) => (step + 0.5) / count).filter((t) => !shellBlock(doc.shell!, boxRing(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 0.12, 0.12, 0), ["door"])).length;
        lengths[entity.wall === "glass" ? "glass" : "solid"] += (Math.hypot(x2 - x1, y2 - y1) * free) / count;
      });
    } else if (isRoom(entity) && entity.wall !== "open") {
      const box = rect(entity);
      const edges: Array<[number, number, number, number]> = [
        [1, box.y, box.x, box.x + box.w],
        [1, box.y + box.d, box.x, box.x + box.w],
        [0, box.x, box.y, box.y + box.d],
        [0, box.x + box.w, box.y, box.y + box.d],
      ];
      for (const [horizontal, coord, start, end] of edges) {
        if (coord < 0.15 || coord > (horizontal ? doc.D : doc.W) - 0.15) continue;
        for (let t = Math.round(start * 10); t < Math.round(end * 10); t += 1) {
          const key = `${horizontal}|${Math.round(coord * 5)}|${t}`;
          if (!seen.has(key)) {
            seen.add(key);
            lengths[entity.wall === "glass" ? "glass" : "solid"] += 0.1;
          }
        }
      }
    } else if (!isRoom(entity) && furnitureSpec(entity).part) {
      const spec = furnitureSpec(entity);
      lengths[spec.part!] += entity.len || spec.w;
    }
  }
  return lengths;
}

export function gstRate() {
  return kbNum("cost", "budget", "gst");
}

export function gstLabel() {
  return `GST ${Math.round(gstRate() * 1000) / 10}%`;
}

const BOQ_SECTIONS = ["Furniture", "Fixtures and fittings", "Equipment and technology", "Safety devices", "Decor and accessories", "Already covered or client supplied"] as const;
const SECTION_OF: Partial<Record<LibraryGroup, (typeof BOQ_SECTIONS)[number]>> = {
  fitout: "Fixtures and fittings",
  light: "Fixtures and fittings",
  signage: "Fixtures and fittings",
  wash: "Fixtures and fittings",
  av: "Equipment and technology",
  itav: "Equipment and technology",
  elec: "Equipment and technology",
  hvac: "Equipment and technology",
  security: "Equipment and technology",
  safety: "Safety devices",
  desk: "Decor and accessories",
  decor: "Decor and accessories",
  hygiene: "Decor and accessories",
};

function sectionOf(kind: string, spec: FurnitureSpec) {
  if (kind === "plant") return BOQ_SECTIONS[0];
  if (!spec.rate && spec.cover) return BOQ_SECTIONS[5];
  if (spec.g === "pantry" && spec.mount) return BOQ_SECTIONS[2];
  if ((spec.g === "meet" || spec.g === "work") && spec.mount) return BOQ_SECTIONS[4];
  return SECTION_OF[spec.g] ?? BOQ_SECTIONS[0];
}

export function billOfQuantities(doc: LayoutDoc, look: Look, rates: Record<string, number>): BoqResult {
  const area = floorArea(doc);
  const walls = wallLengths(doc);
  const multiplier = FINISHES[doc.fin].m;
  const counts = new Map<string, number>();
  for (const entity of doc.ents) counts.set(entity.k, (counts.get(entity.k) ?? 0) + 1);
  const count = (kind: string) => counts.get(kind) ?? 0;
  const workstations = doc.ents.reduce((sum, entity) => {
    if (entity.k === "desk" || entity.k === "bench") return sum + (furnitureSpec(entity).seats || 1);
    return sum;
  }, 0);
  const row = (group: string, key: string, name: string, unit: string, quantity: number, base: number, factor = multiplier) => {
    const own = rates[key];
    return {
      g: group,
      key,
      name,
      unit,
      q: quantity,
      rate: own ?? Math.round((base * factor) / 10) * 10,
      own: own != null,
    };
  };
  const floor = look.floor;
  const rows = [
    row("Interior works", `floor_${floor}`, `${FLOORS[floor]} flooring`, "m²", area, FLOOR_RATES[floor]),
    row("Interior works", "ceil", "Ceiling system", "m²", area, kbNum("cost", "rates", "ceil")),
    row("Interior works", "paint", "Wall paint and finishes", "m²", floorPerimeter(doc) * 2.7 + walls.solid * 5.4, kbNum("cost", "rates", "paint")),
    row("Interior works", "glass", "Glazed partitions", "m²", walls.glass * 2.7, kbNum("cost", "rates", "glass")),
    row("Interior works", "solid", "Solid partitions", "m²", walls.solid * 2.7, kbNum("cost", "rates", "solid")),
    row("Interior works", "door", "Doors with hardware", "nos", (doc.shell?.doors.filter((door) => door.kind !== "shaft").length ?? 0) + doc.ents.filter((entity) => isRoom(entity) && entity.wall !== "open" && !shellRoomOf(doc.shell, entity)).length, kbNum("cost", "rates", "door")),
    row("Services", "light", "Lighting", "m²", area, kbNum("cost", "rates", "light")),
    row("Services", "hvac", "Air conditioning", "m²", area, kbNum("cost", "rates", "hvac"), 1),
    row("Services", "elec", "Power and data points", "seats", workstations, kbNum("cost", "rates", "elec"), 1),
    row("Services", "fire", "Fire detection and sprinklers", "m²", area, kbNum("cost", "rates", "fire"), 1),
    ...(Object.keys(FURNITURE) as Array<keyof typeof FURNITURE>)
      .filter((kind) => count(kind) && (FURNITURE[kind].rate || (FURNITURE[kind].cover && !FURNITURE[kind].part)))
      .map((kind) => {
        const spec = FURNITURE[kind];
        if (!spec.rate && spec.cover) return row(sectionOf(kind, spec), kind, `${spec.n} (${COVER_LABEL[spec.cover].toLowerCase()})`, "nos", count(kind), 0, 1);
        const section = sectionOf(kind, spec);
        const fixed = section === "Equipment and technology" || section === "Safety devices";
        return row(section, kind, spec.n, "nos", count(kind), spec.rate!, fixed ? 1 : multiplier);
      })
      .sort((a, b) => BOQ_SECTIONS.indexOf(a.g as (typeof BOQ_SECTIONS)[number]) - BOQ_SECTIONS.indexOf(b.g as (typeof BOQ_SECTIONS)[number])),
  ].filter((item) => item.q > 0);
  const sub = rows.reduce((sum, item) => sum + item.q * item.rate, 0);
  const gst = sub * kbNum("cost", "budget", "gst");
  return { rows, sub, gst, total: sub + gst };
}

export function metrics(doc: LayoutDoc, look: Look, rates: Record<string, number>, budget: number): Metrics {
  const area = floorArea(doc);
  const workstations = doc.ents.reduce((sum, entity) => {
    if (entity.k === "desk" || entity.k === "bench") return sum + (furnitureSpec(entity).seats || 1);
    return sum;
  }, 0);
  const quantity = billOfQuantities(doc, look, rates);
  const walking = walk(doc);
  const found = clashes(doc);
  const meetingSeats = doc.ents.reduce((sum, entity) => sum + (!isRoom(entity) ? furnitureSpec(entity).meet || 0 : 0), 0);
  const rooms = doc.ents.filter(isRoom);
  let used = rooms.reduce((sum, entity) => sum + roomArea(entity), 0);
  for (const entity of doc.ents) {
    if (onFloor(entity) && !rooms.some((room) => hit(rect(entity), rect(room)))) {
      const box = rect(entity);
      used += box.w * box.d;
    }
  }
  const per = workstations ? area / workstations : 0;
  const near = (value: number, min: number, max: number, scale: number) =>
    clamp(1 - (value < min ? min - value : value > max ? value - max : 0) / scale, 0, 1);
  const score = (key: string) => kbNum("cost", "scoring", key);
  const parts: [string, number][] = [
    ["Space per person", workstations ? near(per, score("space_min"), Math.max(score("space_min"), score("space_max")), 6) : 0],
    ["Meeting seats", near(meetingSeats / (workstations || 1), score("meeting_seats"), 9, 0.5)],
    ["Walk to exit", walking.cut.length || !workstations ? 0 : near(walking.max, 0, score("walk_target"), 24)],
    ["Budget fit", near(quantity.total / budget, 0, 1, score("budget_tolerance"))],
    ["No clashes", clamp(1 - found.length * score("clash_penalty"), 0, 1)],
  ];
  return {
    A: area,
    ws: workstations,
    Q: quantity,
    W: walking,
    X: found,
    ms: meetingSeats,
    per,
    use: Math.min(1, used / area),
    parts,
    score: parts.reduce((sum, part) => sum + part[1] * 2, 0),
    mr: doc.ents.filter((entity) => entity.k === "meeting").length,
  };
}
