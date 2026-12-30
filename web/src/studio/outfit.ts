import { defaultContext, effectiveExits, inward } from "@/compliance/context";
import type { BuildingContext, ExitPoint } from "@/compliance/types";
import { defaultLook } from "@/knowledge/rules";
import { billOfQuantities } from "./analysis";
import { clamp, FURNITURE, furnitureSpec, isRoom, onFloor, type Part } from "./catalog";
import type { FitoutKind } from "./fitout";
import { hasFixtures } from "./fixtures";
import { insideRing, overlapDepth, shellBlock } from "./collide";
import { boxRing, doorAt, footprint, hit, inside, rect, solidBox, spin, turn } from "./geometry";
import { settleMount, sideTurn, surfaceAt, wallHolds, wallTurn } from "./mounts";
import { orientedBox, wallEdges, type WallEdge } from "./planGeometry";
import { pointInPolygon, polygonArea, polygonBox, type Ring } from "./roomShape";
import { doorsOf, outsideDoors, outward, shellRoomOf } from "./shell";
import { doorFront, doorLane, exitApproach } from "./reserve";
import type { DoorSide, Entity, FinishId, LayoutDoc, Look, OptionId, Rect, StudioState } from "./types";

/**
 * Fits out a finished layout: accessories on furniture, fittings on walls and
 * services in the ceiling. Every piece is a real library item.
 */

type Room = Entity & { w: number; d: number };
type Kind = FitoutKind;
type Host = { e: Entity; box: Rect; solid: Rect; top: number; room: Room | null };
/** One face of a wall. `r` turns an item to face away from that face. */
type Face = { r: number; side: DoorSide; across: number; from: number; to: number; gap: number; glass: boolean; shell: boolean; room: Room | null; owner?: Room; blocked: Array<[number, number]>; used: Array<[number, number, number, number]> };
type Seat = { x: number; y: number; q: number };
type Top = { x: number; y: number; w: number; d: number; z: number; round: boolean };

const LEVEL: Record<FinishId, number> = { essential: 1, signature: 2, premium: 3 };
const OPPOSITE: Record<DoorSide, DoorSide> = { n: "s", s: "n", e: "w", w: "e" };
const r2 = (v: number) => Math.round(v * 100) / 100;
const within = (b: Rect, x: number, y: number, pad = 0) => x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.d + pad;
const grow = (b: Rect, g: number): Rect => ({ x: b.x - g, y: b.y - g, w: b.w + g * 2, d: b.d + g * 2 });
const flat = (r: number) => r % 2 === 0;

/** Washrooms, stairs and cores belong to the base building and are left untouched. */
const baseBuilding = (room: Entity) => room.k === "wc" || room.k === "menwc" || room.k === "womenwc" || room.k === "accessible" || room.k === "staircase" || room.k === "fireexit" || room.k === "electrical" || room.k === "housekeep" || /stair|\blift|elevator|shaft|\bcore\b|toilet|washroom|restroom|\bw\.?c\b|bath|\bduct/i.test(room.name ?? "") || (room.k === "other" && hasFixtures(room.name ?? ""));

/** Items this pass placed. Items users add by hand keep their own ids. */
export const isFitted = (e: Entity) => /^f\d+$/.test(e.id) && !isRoom(e) && Boolean(furnitureSpec(e)?.mount);

const heightCache = new WeakMap<Part[], [number, number]>();
function zSpan(kind: string): [number, number] {
  const parts = FURNITURE[kind as Kind].p;
  let found = heightCache.get(parts);
  if (!found) {
    found = [Math.min(...parts.map((p) => p[4])), Math.max(...parts.map((p) => p[4] + p[7]))];
    heightCache.set(parts, found);
  }
  return found;
}

/** Chairs built into a furniture model. `q` turns an item to face the sitter. */
function seatsOf(parts: Part[]): Seat[] {
  const out: Seat[] = [];
  for (let i = 1; i < parts.length; i += 1) {
    const s = parts[i - 1];
    const b = parts[i];
    if (s[0] !== "b" || b[0] !== "b" || s[7] > 0.1 || s[5] < 0.35 || s[5] > 0.7 || s[4] < 0.3 || s[4] > 0.6) continue;
    if (b[4] < 0.35 || b[7] < 0.2 || Math.min(b[5], b[6]) > 0.12) continue;
    if (b[6] < b[5]) out.push({ x: s[2], y: s[3], q: b[3] > s[3] ? 0 : 2 });
    else out.push({ x: s[2], y: s[3], q: b[2] > s[2] ? 1 : 3 });
  }
  return out;
}

const asTop = (p: Part, z = p[4] + p[7]): Top => ({ x: p[2], y: p[3], w: p[5], d: p[6], z, round: p[0] !== "b" });

function topOf(host: Entity): Top | null {
  const spec = furnitureSpec(host);
  const [x, y] = spec.solid;
  const [wx, wy] = turn(x, y, host.r);
  const z = surfaceAt(host, host.x + wx, host.y + wy);
  if (z < 0.3) return null;
  let best: Part | null = null;
  for (const p of spec.p) {
    if (p[8] || Math.abs(p[4] + p[7] - z) > 0.06 || Math.min(p[5], p[6]) < 0.2 || p[5] * p[6] < 0.08) continue;
    if (Math.abs(p[2] - x) > p[5] / 2 || Math.abs(p[3] - y) > p[6] / 2) continue;
    if (!best || p[5] * p[6] > best[5] * best[6]) best = p;
  }
  return best ? asTop(best, z) : null;
}

const DESKS = new Set<string>(["desk", "bench", "desk12", "sitstand", "hotdesk", "bench6", "cluster4", "ldesk"]);
const PRIVATE = new Set<string>(["exec", "desk16"]);
const MEETING = new Set<string>(["meet8", "meet4", "huddle", "high", "meet2", "meet6", "meet12", "meetpod", "boothseat"]);
const DINING = new Set<string>(["dining", "cafe", "dining4", "canteen"]);
const SEATING = new Set<string>(["sofa", "sofa2", "sofal", "arm", "coffee", "roundcoffee", "pouf", "benchseat"]);
const POWERED = new Set<string>(["printer", "fridge", "water", "plotter", "vending", "dishwasher", "minifridge", "kiosk"]);
const PERSONAL: Kind[] = ["penstand", "tissues", "books", "headset", "notepad", "deskplant", "ipphone", "filetray", "dock", "stapler"];

class Outfitter {
  readonly out: Entity[] = [];
  readonly floor: Rect;
  readonly rooms: Array<{ room: Room; box: Rect }>;
  readonly hosts: Host[];
  readonly faces: Face[] = [];
  readonly overhead: Rect[] = [];
  readonly manual: Entity[];
  readonly mats: Rect[] = [];
  readonly lanes: Rect[] = [];
  readonly glazed = new Map<string, Array<[number, number]>>();
  private held: Entity[] = [];
  readonly loose: Rect[] = [];
  readonly blocked: Rect[];
  readonly parts: Rect[];
  readonly exits: ExitPoint[];
  readonly counts = new Map<string, number>();
  readonly seats: number;
  private next = 1;
  private taken: Rect[] = [];
  private deskNo = 0;

  constructor(
    readonly doc: LayoutDoc,
    readonly base: Entity[],
    readonly ctx: BuildingContext,
    readonly level: number,
  ) {
    this.floor = { x: 0, y: 0, w: doc.W, d: doc.D };
    this.rooms = base.filter(isRoom).map((room) => ({ room: room as Room, box: rect(room) }));
    this.rooms.sort((a, b) => Number(a.room.wall === "open") - Number(b.room.wall === "open"));
    this.parts = base.filter((e) => onFloor(e) && furnitureSpec(e).part).map(rect);
    this.hosts = base.filter((e) => onFloor(e) && !furnitureSpec(e).part).map((e) => ({ e, box: rect(e), solid: solidBox(e), top: zSpan(e.k)[1], room: this.roomAt(e.x, e.y) }));
    this.seats = this.hosts.reduce((n, h) => n + (DESKS.has(h.e.k) ? seatsOf(furnitureSpec(h.e).p).length : 0), 0);
    this.exits = effectiveExits(ctx, { ...doc, ents: base });
    this.manual = base.filter((e) => !isRoom(e) && furnitureSpec(e)?.mount);
    this.blocked = [...ctx.core, ...this.exits.map((x) => exitApproach(x, doc.W, doc.D, 1.5)), { x: doc.W / 2 - 1.2, y: doc.D - 1.6, w: 2.4, d: 1.6 }, ...this.parts];
    for (const { room } of this.rooms) {
      if (room.wall === "open") continue;
      const door = doorAt(room);
      const s = (room.dw ?? 0.9) + 0.1;
      const reach = (room.dw ?? 0.9) + 0.2;
      this.lanes.push(doorLane(room, 1.2));
      this.blocked.push(
        grow(doorFront(room, 1.2), 0.1),
        door.h ? { x: door.x - s / 2, y: room.door === "s" ? door.y - reach : door.y, w: s, d: reach } : { x: room.door === "e" ? door.x - reach : door.x, y: door.y - s / 2, w: reach, d: s },
      );
    }
    for (const e of this.manual) {
      const mount = furnitureSpec(e).mount;
      if (mount === "ceiling") this.overhead.push(rect(e));
      if (mount === "mat" && e.k !== "floorbox") this.mats.push(rect(e));
      if (mount === "under") this.loose.push(rect(e));
      this.counts.set(e.k, this.count(e.k as Kind) + 1);
    }
    this.buildFaces();
  }

  seed(id: number, desk: number) {
    this.next = id;
    this.deskNo = desk;
  }
  count(kind: Kind) {
    return this.counts.get(kind) ?? 0;
  }
  has(level: number) {
    return this.level >= level;
  }
  roomAt(x: number, y: number) {
    return this.rooms.find((r) => within(r.box, x, y))?.room ?? null;
  }
  enclosedAt(x: number, y: number) {
    return this.rooms.find((o) => o.room.wall !== "open" && within(o.box, x, y))?.room ?? null;
  }
  contents(room: Room) {
    return this.hosts.filter((h) => h.room === room);
  }

  add(k: Kind, x: number, y: number, r = 0, extra: Partial<Entity> = {}) {
    const item: Entity = { id: `f${this.next++}`, k, x: r2(x), y: r2(y), r: spin(r), ...extra };
    if (item.z !== undefined) item.z = Math.round(item.z * 1000) / 1000;
    const box = rect(item);
    // Keep everything inside the floor plate.
    if (box.w < this.doc.W) item.x = r2(clamp(item.x, box.w / 2 + 0.006, this.doc.W - box.w / 2 - 0.006));
    if (box.d < this.doc.D) item.y = r2(clamp(item.y, box.d / 2 + 0.006, this.doc.D - box.d / 2 - 0.006));
    this.out.push(item);
    this.counts.set(k, this.count(k) + 1);
    return item;
  }

  // ---------------- walls ----------------
  buildFaces() {
    const { W, D } = this.doc;
    const edge = (b: Rect, side: DoorSide) => (side === "n" ? b.y : side === "s" ? b.y + b.d : side === "w" ? b.x : b.x + b.w);
    const onShell = (side: DoorSide, v: number) => v < 0.15 || v > (side === "n" || side === "s" ? D : W) - 0.15;
    const openings = [{ x: W / 2, y: D, width: 1.8 }, ...this.exits];
    const face = (side: DoorSide, r: number, b: Rect, shell: boolean, glass: boolean, room: Room | null) => {
      const across = edge(b, side);
      const f: Face = { r, side, across: shell ? (across < 0.15 ? 0 : flat(r) ? D : W) : across, from: flat(r) ? b.x : b.y, to: flat(r) ? b.x + b.w : b.y + b.d, gap: shell ? 0.01 : 0.07, glass, shell, room, blocked: [], used: [] };
      if (shell)
        for (const o of openings) {
          if (Math.abs((flat(r) ? o.y : o.x) - f.across) > 0.6) continue;
          const c = flat(r) ? o.x : o.y;
          f.blocked.push([c - o.width / 2 - 0.1, c + o.width / 2 + 0.1]);
        }
      this.faces.push(f);
      return f;
    };
    for (const { room, box } of this.rooms) {
      if (room.wall === "open") continue;
      const door = doorAt(room);
      const c = door.h ? door.x : door.y;
      const halfW = (room.dw ?? 0.9) / 2 + 0.05;
      for (const side of ["n", "e", "s", "w"] as DoorSide[]) {
        const shell = onShell(side, edge(box, side));
        const glass = !shell && room.wall === "glass";
        const doorway = side === (room.door ?? "s");
        if (!baseBuilding(room)) {
          const f = face(side, sideTurn(side), box, shell, glass, room);
          if (doorway) f.blocked.push([c - halfW, c + halfW]);
        }
        if (!shell) {
          const f = face(side, sideTurn(OPPOSITE[side]), box, false, glass, null);
          f.owner = room;
          if (doorway) f.blocked.push([c - halfW, c + halfW]);
        }
      }
    }
    for (const side of ["n", "w", "e", "s"] as DoorSide[]) face(side, sideTurn(side), this.floor, true, false, null);
    // Keep clear of boards and screens that stand against a wall.
    for (const h of this.hosts) {
      if (!["wboard", "display", "acoustic", "mobileboard", "tvstand"].includes(h.e.k)) continue;
      for (const f of this.faces) {
        const at = flat(f.r) ? h.e.y : h.e.x;
        const front = (at - f.across) * (f.r === 0 || f.r === 3 ? 1 : -1);
        if (front < 0 || front > 0.8 || flat(f.r) !== flat(h.e.r)) continue;
        const [a, len] = flat(f.r) ? [h.box.x, h.box.w] : [h.box.y, h.box.d];
        f.used.push([a, a + len, 0.6, 2.1]);
      }
    }
    for (const e of this.manual) {
      if (furnitureSpec(e).mount !== "wall" || ["skirting", "manifestation", "rollerblind"].includes(e.k)) continue;
      const b = rect(e);
      for (const f of this.faces) if (f.r === e.r && Math.abs((flat(f.r) ? e.y : e.x) - f.across) < 0.5) f.used.push(flat(f.r) ? [b.x, b.x + b.w, ...zSpan(e.k)] : [b.y, b.y + b.d, ...zSpan(e.k)]);
    }
  }

  /** Point in the room in front of a face. */
  spot(f: Face, along: number, off: number): [number, number] {
    const a = f.across + (f.r === 0 || f.r === 3 ? 1 : -1) * (f.gap + off);
    return flat(f.r) ? [along, a] : [a, along];
  }

  faceFree(f: Face, k: Kind, along: number, len?: number) {
    const s = FURNITURE[k];
    const w = Math.max(0.28, len ?? s.w);
    const a = along - w / 2;
    const b = along + w / 2;
    if (a < f.from + 0.1 || b > f.to - 0.1) return false;
    if (f.blocked.some(([p, q]) => a < q && b > p)) return false;
    const [low] = zSpan(k);
    // Small markers are drawn larger on the plan, so give them breathing room.
    const pad = s.w < 0.5 ? 0.04 : 0.1;
    if (f.used.some(([p, q]) => a < q + pad && b > p - pad)) return false;
    if (!f.room) {
      for (const t of [a, along, b]) {
        const [x, y] = this.spot(f, t, 0.35);
        if (!within(this.floor, x, y, -0.01) || this.enclosedAt(x, y)) return false;
        if (f.shell && this.rooms.some((r) => r.room.wall !== "open" && within(r.box, x, y, 0.2))) return false;
      }
      const [x, y] = this.spot(f, along, 0.35);
      if (this.ctx.core.some((c) => within(c, x, y, 0.1))) return false;
    }
    // Outlets and controls may sit above or behind furniture.
    const outlet = s.w < 0.35 && s.d <= 0.1;
    if (!outlet) {
      const [x, y] = this.spot(f, along, s.d / 2 + 0.1);
      const zone = flat(f.r) ? { x: along - w / 2, y: y - s.d / 2 - 0.1, w, d: s.d + 0.2 } : { x: x - s.d / 2 - 0.1, y: along - w / 2, w: s.d + 0.2, d: w };
      if (this.hosts.some((h) => h.top > Math.max(low, 0.3) + 0.15 && !DESKS.has(h.e.k) && !MEETING.has(h.e.k) && !PRIVATE.has(h.e.k) && h.e.k !== "plant" && hit(h.solid, zone, 0.02))) return false;
      if (low < 1.15 && (s.g === "safety" || s.d > 0.1) && this.hosts.some((h) => hit(h.box, zone, 0.02))) return false;
      if (this.parts.some((p) => hit(p, zone, 0.03))) return false;
    }
    return true;
  }

  mount(f: Face, k: Kind, along: number, extra: Partial<Entity> = {}) {
    const s = FURNITURE[k];
    const w = Math.max(0.28, extra.len ?? s.w);
    f.used.push([along - w / 2, along + w / 2, ...zSpan(k)]);
    const [x, y] = this.spot(f, along, s.d / 2);
    const host = f.room ?? f.owner ?? null;
    return this.add(k, x, y, f.r, { ...(host ? { on: host.id } : {}), ...extra });
  }

  /** Hangs an item on the nearest free stretch of the given faces. */
  hang(k: Kind, x: number, y: number, o: { room?: Room | null; reach?: number; glass?: boolean; only?: (f: Face) => boolean } = {}) {
    const room = o.room ?? null;
    let best: { f: Face; at: number; cost: number } | null = null;
    let least = (o.reach ?? 60) + (room ? 0.5 : 2.5);
    for (const f of this.faces) {
      if (f.room !== room || (f.glass && !o.glass) || (o.only && !o.only(f))) continue;
      const c = flat(f.r) ? x : y;
      const off = Math.abs((flat(f.r) ? y : x) - f.across);
      if (off > least || Math.max(f.from - c, c - f.to) > least) continue;
      const m = FURNITURE[k].w / 2 + 0.16;
      if (f.to - f.from < m * 2) continue;
      const start = clamp(c, f.from + m, f.to - m);
      for (let g = 0; g <= f.to - f.from; g += g < 2 ? 0.15 : 0.4) {
        let found = false;
        for (const at of g ? [start + g, start - g] : [start]) {
          if (at < f.from || at > f.to) continue;
          const [px, py] = this.spot(f, at, 0);
          // A plain partition suits a wall fitting better than facade glazing.
          const cost = Math.hypot(px - x, py - y) + (f.shell ? (room ? 1.5 : 2.5) : 0);
          if (cost < least && this.faceFree(f, k, at)) {
            least = cost;
            best = { f, at, cost };
            found = true;
          }
        }
        if (found || g > least) break;
      }
    }
    return best ? this.mount(best.f, k, best.at) : null;
  }
  hangNear(k: Kind, h: Host, reach: number, glass = false) {
    const room = h.room && h.room.wall !== "open" ? h.room : null;
    return this.hang(k, h.e.x, h.e.y, { room, reach: room ? 6 : reach + 0.6, glass });
  }

  // ---------------- ceilings ----------------
  over(k: Kind, x: number, y: number, r = 0, extra: Partial<Entity> = {}, shift = 1.2) {
    const home = this.enclosedAt(x, y);
    const frame = grow(home ? rect(home) : this.floor, -0.2);
    for (let g = 0; g <= shift + 1e-6; g += 0.3) {
      const ring: Array<[number, number]> = g ? [[g, 0], [-g, 0], [0, g], [0, -g], [g, g], [-g, -g], [g, -g], [-g, g]] : [[0, 0]];
      for (const [dx, dy] of ring) {
        const probe = { id: "", k, x: x + dx, y: y + dy, r, ...extra };
        const box = rect(probe);
        if (!inside(box, frame, 0.01)) continue;
        const space = grow(box, 0.15);
        if (!home && this.rooms.some((o) => o.room.wall !== "open" && hit(o.box, space))) continue;
        if (this.ctx.core.some((c) => c.kind !== "column" && hit(c, box)) || this.overhead.some((o) => hit(o, space))) continue;
        this.overhead.push(box);
        const zone = home ?? this.roomAt(probe.x, probe.y);
        return this.add(k, probe.x, probe.y, r, { ...(zone ? { on: zone.id } : {}), ...extra });
      }
    }
    return null;
  }
  overHost(h: Host, k: Kind, lx: number, ly: number) {
    const [x, y] = turn(lx, ly, h.e.r);
    return this.over(k, h.e.x + x, h.e.y + y, h.e.r, { on: h.e.id }, 0.3);
  }

  grid(area: Rect, pitch: number, visit: (x: number, y: number, i: number) => void) {
    const nx = Math.max(1, Math.round(area.w / pitch));
    const ny = Math.max(1, Math.round(area.d / pitch));
    for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) visit(area.x + (area.w * (i + 0.5)) / nx, area.y + (area.d * (j + 0.5)) / ny, j * nx + i);
  }

  // ---------------- loose floor items ----------------
  stand(k: Kind, x: number, y: number, r: number, host: Entity | undefined, home: Room | null) {
    const box = rect({ id: "", k, x, y, r });
    const frame = home ? grow(rect(home), -0.08) : grow(this.floor, -0.1);
    if (!inside(box, frame, 0)) return null;
    if (this.blocked.some((b) => hit(b, box, 0.01)) || this.loose.some((b) => hit(grow(b, 0.1), box))) return null;
    if (this.hosts.some((h) => hit(grow(h.box, 0.05), box, 0.01))) return null;
    if (!home && (this.rooms.some((o) => o.room.wall !== "open" && hit(grow(o.box, 0.08), box, 0)) || this.lanes.some((l) => hit(l, box, 0.01)))) return null;
    this.loose.push(box);
    return this.add(k, x, y, r, host ? { on: host.id } : {});
  }
  /** Stands a loose item at either end of a piece of furniture. */
  beside(h: Host, k: Kind, first = 0) {
    const spec = furnitureSpec(h.e);
    const s = FURNITURE[k];
    const home = h.room && h.room.wall !== "open" ? h.room : null;
    for (const side of first % 2 ? [-1, 1] : [1, -1]) {
      const [x, y] = turn(side * (spec.w / 2 + s.w / 2 + 0.1), spec.solid[1] - Math.max(0, spec.solid[3] / 2 - s.d / 2), h.e.r);
      const made = this.stand(k, h.e.x + x, h.e.y + y, h.e.r, h.e, home);
      if (made) return made;
    }
    return home ? this.corner(home, k) : null;
  }
  corner(room: Room, k: Kind) {
    const b = rect(room);
    const s = FURNITURE[k];
    const home = room.wall !== "open" ? room : null;
    const m = Math.max(s.w, s.d) / 2 + 0.14;
    const corners: Array<[number, number]> = [[b.x + m, b.y + m], [b.x + b.w - m, b.y + m], [b.x + m, b.y + b.d - m], [b.x + b.w - m, b.y + b.d - m]];
    const door = doorAt(room);
    corners.sort((p, q) => Math.hypot(q[0] - door.x, q[1] - door.y) - Math.hypot(p[0] - door.x, p[1] - door.y));
    for (const [x, y] of corners) {
      const made = this.stand(k, x, y, 0, room, home);
      if (made) return made;
    }
    for (let t = m + 0.4; home && t < Math.max(b.w, b.d) - m; t += 0.4) {
      for (const [x, y] of [[b.x + t, b.y + m], [b.x + t, b.y + b.d - m], [b.x + m, b.y + t], [b.x + b.w - m, b.y + t]]) {
        const made = this.stand(k, x, y, 0, room, home);
        if (made) return made;
      }
    }
    return null;
  }

  // ---------------- furniture surfaces ----------------
  at(h: Host, k: Kind, lx: number, ly: number, q = 0, z?: number): Entity | null {
    if (this.held.some((e) => e.k === k)) return null;
    const [x, y] = turn(lx, ly, h.e.r);
    return this.add(k, h.e.x + x, h.e.y + y, h.e.r + q, { on: h.e.id, ...(z ? { z } : {}) });
  }

  /** Puts an item on a top near the wanted spot, clear of what already sits there. */
  put(h: Host, t: Top, k: Kind, lx: number, ly: number, q = 0, search = 0.3) {
    const s = FURNITURE[k];
    const w = (q & 1 ? s.d : s.w) + 0.02;
    const d = (q & 1 ? s.w : s.d) + 0.02;
    const hw = Math.max(0, t.w / 2 - w / 2);
    const hd = Math.max(0, t.d / 2 - d / 2);
    if (w > t.w + 0.04 || d > t.d + 0.04) return null;
    const cx = clamp(lx, t.x - hw, t.x + hw);
    const cy = clamp(ly, t.y - hd, t.y + hd);
    const attempt = (px: number, py: number) => {
      const x = clamp(px, t.x - hw, t.x + hw);
      const y = clamp(py, t.y - hd, t.y + hd);
      if (t.round && Math.hypot((Math.abs(x - t.x) + w * 0.38) / (t.w / 2), (Math.abs(y - t.y) + d * 0.38) / (t.d / 2)) > 1) return null;
      const box = { x: x - w / 2, y: y - d / 2, w, d };
      if (this.taken.some((o) => hit(o, box, 0.005))) return null;
      this.taken.push(box);
      return this.at(h, k, x, y, q, t.z);
    };
    const direct = attempt(cx, cy);
    if (direct) return direct;
    for (let ring = 1; ring * 0.06 <= search + 0.02; ring += 1) {
      const n = 6 + ring * 4;
      for (let i = 0; i < n; i += 1) {
        const a = (i / n) * Math.PI * 2;
        const made = attempt(cx + Math.cos(a) * ring * 0.06, cy + Math.sin(a) * ring * 0.06);
        if (made) return made;
      }
    }
    return null;
  }

  /** A spot measured from the table edge in front of a seat. `side` runs to the sitter's right. */
  seatSpot(t: Top, s: Seat, fwd: number, side = 0): [number, number] {
    const [fx, fy] = turn(0, -1, s.q);
    const [rx, ry] = turn(side, 0, s.q);
    if (t.round) {
      const back = t.w / 2 - fwd - 0.04;
      return [t.x - fx * back + rx, t.y - fy * back + ry];
    }
    const ex = fx ? t.x - (fx * t.w) / 2 : s.x;
    const ey = fy ? t.y - (fy * t.d) / 2 : s.y;
    return [ex + fx * fwd + rx, ey + fy * fwd + ry];
  }
  serve(h: Host, t: Top, s: Seat, k: Kind, fwd: number, side = 0, search = 0.2) {
    const [x, y] = this.seatSpot(t, s, fwd, side);
    return this.put(h, t, k, x, y, s.q, search);
  }
  tuck(h: Host, t: Top, s: Seat, k: Kind, fwd: number, side = 0) {
    const [x, y] = this.seatSpot(t, s, fwd, side);
    return this.at(h, k, x, y, s.q);
  }

  meetingRoom(h: Host) {
    return h.room && (h.room.k === "meeting" || h.room.k === "board") ? h.room : null;
  }
  videoFor(room: Room, tables: Host[]) {
    if (!this.has(2)) return false;
    if (room.k === "board") return true;
    return tables.some((t) => (furnitureSpec(t.e).meet ?? 0) >= 6) && (this.has(3) || this.count("videobar") < Math.max(1, Math.ceil(this.seats / 40)));
  }

  furnish(h: Host, i: number) {
    const k = h.e.k;
    const spec = furnitureSpec(h.e);
    const seats = seatsOf(spec.p);
    // Leave room for whatever was placed on this host by hand.
    this.held = this.manual.filter((e) => e.on === h.e.id);
    this.taken = this.held
      .filter((e) => furnitureSpec(e).mount === "surface")
      .map((e) => {
        const [x, y] = turn(e.x - h.e.x, e.y - h.e.y, -h.e.r);
        const size = Math.max(furnitureSpec(e).w, furnitureSpec(e).d);
        return { x: x - size / 2, y: y - size / 2, w: size, d: size };
      });

    if (k === "wboard") {
      this.at(h, "markers", spec.w * 0.25, 0.05, 0, 0.72);
      return;
    }
    if (k === "booth") {
      const shelf = spec.p.find((p) => p[1] === "wood");
      if (shelf) {
        this.at(h, "laptop", shelf[2] - 0.15, shelf[3], 2, shelf[4] + shelf[7]);
        this.at(h, "deskpower", shelf[2] + 0.3, shelf[3] + 0.1, 2, shelf[4] + shelf[7]);
      }
      return;
    }
    if (k === "rack" || k === "netrack" || k === "ups") {
      if (k === "ups") this.hangNear("socket", h, 2);
      else this.hangNear("datapoint", h, 2);
      return;
    }
    if (POWERED.has(k)) {
      if (!this.hangNear("socket", h, 0.6)) this.at(h, "floorbox", 0, 0);
      if (k === "printer") {
        this.hangNear("datapoint", h, 0.6);
        if (this.has(1) && this.count("shredder") < Math.max(1, Math.min(3, Math.floor(this.seats / 60)))) this.beside(h, "shredder", 0);
        if (this.gapTo(["pedalbin", "recyclebin"], h.e.x, h.e.y) > 8) this.beside(h, "pedalbin", 1);
      }
      if (k === "water" && h.room?.k !== "pantry") this.beside(h, "pedalbin", 0);
      return;
    }
    if (k === "mobileboard") {
      this.at(h, "markers", 0.35, 0.06, 0, 0.8);
      return;
    }
    if (k === "coat") {
      this.beside(h, "umbrella", 0);
      return;
    }

    if (DESKS.has(k)) {
      const mode = h.room?.k === "training" ? "class" : h.room?.k === "focus" ? "focus" : "desk";
      const tops = spec.p.filter((p) => p[0] === "b" && !p[8] && p[7] < 0.1 && p[6] > 0.4 && p[4] > 0.55);
      for (const s of seats) {
        const part = tops.find((p) => Math.abs(p[2] - s.x) < p[5] / 2);
        if (!part) continue;
        const sharing = seats.filter((o) => Math.abs(o.x - part[2]) < part[5] / 2);
        const across = sharing.some((o) => o.q !== s.q);
        const t = asTop(part);
        const here = sharing.filter((o) => o.q === s.q).length;
        if (across) {
          t.d = part[6] / 2 - 0.03;
          t.y = part[3] + (s.y > part[3] ? 1 : -1) * (t.d / 2 + 0.03);
        }
        if (here > 1) {
          t.w = part[5] / here;
          t.x = s.x;
        }
        this.workstation(h, t, s, this.deskNo++, mode);
      }
      if (mode === "desk" && (spec.w > 4 || i % 3 === 0)) {
        this.at(h, "floorbox", spec.solid[0], spec.solid[1]);
        const [x, y] = turn(spec.solid[0], spec.solid[1], h.e.r);
        this.over("linearlight", h.e.x + x, h.e.y + y, h.e.r, { on: h.e.id, ...(spec.w > 4 ? { len: r2(Math.min(20, spec.w - 1)) } : {}) }, 0.6);
      }
      return;
    }

    const t = topOf(h.e);
    if (!t) return;

    if (k === "sofa" || k === "sofa2" || k === "sofal" || k === "arm") {
      const seat = { ...t, y: t.y - 0.1, w: t.w - 0.3, d: t.d - 0.2 };
      if (k === "arm") {
        if (this.has(3)) this.put(h, seat, "cushion", t.x, t.y + 0.4, 2);
        return;
      }
      this.put(h, seat, "cushion", t.x - t.w / 2, t.y + 0.4, 2);
      this.put(h, seat, "cushion", t.x + t.w / 2, t.y + 0.4, 2);
      if (this.has(2) && h.room?.k === "lounge" && this.count("floorlamp") < 2) this.beside(h, "floorlamp", i);
    } else if (PRIVATE.has(k) && seats.length) {
      this.privateDesk(h, t, [...seats].sort((a, b) => a.y - b.y)[0], i);
    } else if (k === "recep" || k === "recepsmall") {
      this.reception(h, t, seats[0] ?? { x: 0, y: -0.4, q: 2 });
    } else if (MEETING.has(k)) {
      this.meeting(h, t, seats, i);
    } else if (k === "traintable") {
      for (const s of seats) {
        this.serve(h, t, s, "notepad", 0.17);
        this.serve(h, t, s, "bottle", 0.35, 0.22);
      }
    } else if (k === "lectern") {
      this.put(h, t, "laptop", t.x, t.y, 2);
      if (this.has(2)) this.put(h, t, "mic", t.x - 0.25, t.y, 2);
    } else if (k === "touchdown") {
      this.put(h, t, "laptop", -0.7, t.y);
      this.put(h, t, "deskpower", 0, t.y - 0.2);
      this.put(h, t, "mug", 0.7, t.y);
    } else if (k === "counter") {
      this.kitchen(h, t);
    } else if (k === "island") {
      this.put(h, t, "snackbowl", -t.w * 0.25, t.y);
      this.put(h, t, "napkins", t.x + 0.05, t.y + 0.15);
      this.put(h, t, "cuprack", t.w * 0.27, t.y);
      if (this.has(2)) for (const o of [-0.6, 0.6]) this.overHost(h, "pendant", o, t.y);
    } else if (DINING.has(k)) {
      this.put(h, t, t.w > 1.2 && this.has(1) ? "snackbowl" : "napkins", t.x, t.y);
      seats
        .filter((s) => seats.length <= 2 || flat(s.q))
        .forEach((s, j) => {
          const n = i + j;
          if (n % 2 === 0) this.serve(h, t, s, "plate", t.round ? 0.2 : 0.16, t.round ? -0.08 : 0, 0.12);
          else if (t.round || n % 4 === 1) this.serve(h, t, s, "mug", 0.15, 0.05);
          if (!t.round && n % 2 === 0) this.serve(h, t, s, "bottle", 0.14, 0.24, 0.12);
        });
      if (this.has(2) && this.count("pendant") < (this.has(3) ? 16 : 10)) this.overHost(h, "pendant", t.x, t.y);
    } else if (k === "coffee" || k === "roundcoffee") {
      this.put(h, t, "magazines", t.x - t.w * 0.2, t.y);
      this.put(h, t, this.has(2) ? "vase" : "deskplant", t.x + t.w * 0.24, t.y);
      if (i % 2) this.put(h, t, "mug", t.x + 0.03, t.y + 0.16);
    } else if (k === "sidetable") {
      this.put(h, t, "deskplant", t.x, t.y);
    } else if (k === "workbench") {
      this.put(h, t, "laptop", t.x - 0.4, t.y);
      this.put(h, t, "router", t.x + 0.4, t.y);
    } else if (k === "filing") {
      if (i % 3 === 0) this.put(h, t, "paperream", t.x, t.y);
    } else if (k === "credenza" || k === "avrack") {
      if (k === "avrack") this.put(h, t, "vase", t.x + t.w / 2 - 0.2, t.y);
      else {
        this.put(h, t, this.has(2) && this.count("deskprinter") < 3 && i % 2 === 0 ? "deskprinter" : "binders", t.x - t.w * 0.25, t.y);
        this.put(h, t, this.has(3) ? "sculpture" : "deskplant", t.x + t.w * 0.33, t.y);
        this.put(h, t, "books", t.x + t.w * 0.1, t.y, 1);
      }
    } else if (k === "store") {
      const store = h.room && (h.room.k === "storeroom" || /stor/i.test(h.room.name ?? ""));
      if (store && this.has(1)) this.put(h, t, "tissues", t.x + 0.02, t.y, 1);
      this.put(h, t, store ? "boxes" : "binders", t.x - t.w * 0.27, t.y);
      this.put(h, t, store ? "paperream" : (["books", "deskplant", "paperream"] as Kind[])[i % 3], t.x + t.w * 0.28, t.y);
    }
  }

  workstation(h: Host, t: Top, s: Seat, n: number, mode: "class" | "focus" | "desk") {
    const hw = t.w / 2;
    const sparse = this.seats > 150;
    // A fixed scatter keeps neighbouring desks from looking identical.
    const v = (n * 7 + Math.floor(n / 5) * 3) % 97;
    if (mode !== "desk") {
      this.serve(h, t, s, mode === "focus" || v % 3 === 0 ? "laptop" : "notepad", 0.2);
      if (mode === "focus") {
        this.serve(h, t, s, "notepad", 0.2, -0.38);
        this.tuck(h, t, s, "wastebin", 0.25, hw - 0.24);
      }
      if (mode === "focus" || v % 2) this.serve(h, t, s, v % 2 ? "mug" : "bottle", 0.2, 0.36);
      return;
    }
    this.serve(h, t, s, this.has(3) && n % 3 === 0 && t.w > 1.25 ? "dualmonitor" : "monitor", t.d - 0.2);
    this.serve(h, t, s, "keyboard", 0.15, -0.06);
    this.serve(h, t, s, "mouse", 0.15, 0.29);
    if (n % (sparse ? 4 : 1) === 0) this.serve(h, t, s, "deskpower", t.d - 0.08, hw - 0.18, 0.15);
    if (!sparse || n % (this.seats > 400 ? 4 : 2) === 0) {
      let pick = PERSONAL[v % PERSONAL.length];
      if (!this.has(1) && FURNITURE[pick].cover !== "occupier" && n % 3) pick = (["headset", "ipphone", "notepad"] as Kind[])[n % 3];
      this.serve(h, t, s, pick, t.d - 0.25, -(hw - 0.15), 0.25);
      this.serve(h, t, s, v % 4 === 0 || v % 4 === 3 ? "bottle" : v % 4 === 1 ? "mug" : "dock", v % 4 === 2 ? t.d - 0.28 : 0.38, hw - 0.12, 0.25);
    }
    if (this.has(3) || (this.has(2) && n % 2 === 0)) this.tuck(h, t, s, "pedestal", Math.min(0.3, t.d / 2), -(hw - 0.28));
    if (n % (sparse ? 4 : 2) === 1 || (this.has(3) && !sparse)) this.tuck(h, t, s, "wastebin", 0.24, hw - 0.24);
    if (n % (sparse ? 4 : 1) === 0) this.tuck(h, t, s, "cabletray", t.d - 0.12);
  }

  privateDesk(h: Host, t: Top, s: Seat, i: number) {
    const hw = t.w / 2;
    const screen = this.serve(h, t, s, this.has(3) && t.w > 1.7 ? "dualmonitor" : "monitor", t.d * 0.7, 0.12);
    if (screen && screen.k === "monitor" && this.has(2)) this.add("webcam", screen.x, screen.y, screen.r, { on: h.e.id, z: t.z + zSpan("monitor")[1] });
    this.serve(h, t, s, "keyboard", 0.16, -0.04);
    this.serve(h, t, s, "mouse", 0.16, 0.31);
    this.serve(h, t, s, "ipphone", t.d * 0.55, -(hw - 0.14), 0.4);
    this.serve(h, t, s, "filetray", t.d * 0.4, hw - 0.16, 0.4);
    this.serve(h, t, s, "notepad", 0.17, -0.45, 0.3);
    if (this.has(2)) this.serve(h, t, s, "tasklamp", t.d - 0.12, hw - 0.12, 0.4);
    if (this.has(2)) this.serve(h, t, s, "nameplate", t.d - 0.07, -0.45, 0.4);
    this.serve(h, t, s, "penstand", t.d * 0.55, -0.32, 0.4);
    this.serve(h, t, s, "stapler", t.d * 0.4, 0.48, 0.4);
    this.serve(h, t, s, i % 2 ? "mug" : "bottle", 0.1, -(hw - 0.08), 0.4);
    if (this.has(3)) this.serve(h, t, s, "charger", t.d - 0.1, -0.72, 0.5);
    this.tuck(h, t, s, "pedestal", 0.3, -(hw - 0.32));
    this.tuck(h, t, s, "wastebin", 0.3, hw - 0.28);
    this.tuck(h, t, s, "cabletray", t.d - 0.14);
    this.at(h, "floorbox", t.x, t.y);
  }

  reception(h: Host, t: Top, s: Seat) {
    const hw = t.w / 2;
    // The sitter's right runs along -x, so this offset reaches the far end.
    const far = s.x - (t.x + hw);
    const near = s.x - (t.x - hw);
    this.serve(h, t, s, "monitor", t.d - 0.14, 0);
    this.serve(h, t, s, "keyboard", 0.13, -0.04);
    this.serve(h, t, s, "mouse", 0.13, 0.3);
    this.serve(h, t, s, "ipphone", 0.2, near - 0.14, 0.6);
    this.serve(h, t, s, this.has(2) ? "vase" : "deskplant", t.d / 2, far + 0.22, 0.5);
    const guest: Seat = { x: s.x, y: t.y + 1, q: 0 };
    const g = (k: Kind, fromEnd: number, fwd: number) => this.serve(h, t, guest, k, fwd, t.x + hw - fromEnd - s.x, 0.6);
    g(this.has(2) ? "visitortab" : "register", 0.65, 0.2);
    if (this.has(2) && t.w > 2) g("register", 1.05, 0.25);
    g("sanitizer", t.w > 2 ? 1.35 : 1, 0.1);
    if (!this.serve(h, t, s, "penstand", 0.12, near - 0.1, 0.6)) this.serve(h, t, s, "penstand", 0.4, -0.8, 0.6);
    if (this.has(3)) g("scent", 1.55, 0.15);
    this.at(h, "wastebin", s.x + 0.7, s.y + 0.1);
    if (this.has(2)) for (const o of t.w > 2.2 ? [-0.8, 0.8] : [0]) this.overHost(h, "pendant", o, t.y);
  }

  meeting(h: Host, t: Top, seats: Seat[], i: number) {
    const k = h.e.k;
    const room = this.meetingRoom(h);
    const focus = h.room?.k === "focus";
    const large = !t.round && t.w > 1.6;
    if (room) {
      this.put(h, t, "tabletopbox", t.round ? t.x - 0.18 : t.x, t.y);
      if (large) this.put(h, t, "confphone", t.x + t.w * 0.22, t.y);
      else if (this.has(3)) this.put(h, t, "confphone", t.x + 0.15, t.y + 0.1);
      if (room.k === "board" && this.has(2) && large) this.put(h, t, "controlpad", t.x + t.w * 0.4, t.y, 3);
      this.put(h, t, "jug", large ? t.x - t.w * 0.24 : t.x + 0.17, t.round ? t.y - 0.1 : t.y, 0, 0.4);
      if (large && this.has(2)) this.put(h, t, "tissues", t.x - t.w * 0.41, t.y, 1);
    } else if (!focus) this.put(h, t, "tabletopbox", t.x, t.y);

    if (!seats.length) {
      const side = t.w >= t.d;
      const q = side ? 0 : 1;
      const off = (side ? t.w : t.d) * 0.28;
      this.put(h, t, "laptop", side ? t.x - off : t.x, side ? t.y + 0.15 : t.y - off, q, 0.4);
      this.put(h, t, "notepad", side ? t.x + off : t.x, side ? t.y - 0.15 : t.y + off, q + 2, 0.4);
      this.put(h, t, "mug", side ? t.x + off : t.x, side ? t.y + 0.2 : t.y, 0, 0.4);
      return;
    }
    seats.forEach((s, j) => {
      if (large && !flat(s.q)) return;
      if (focus) {
        if (j === 0) {
          this.serve(h, t, s, "laptop", 0.26);
          this.serve(h, t, s, "mug", 0.22, 0.27, 0.3);
          this.serve(h, t, s, "notepad", 0.7, 0, 0.3);
        }
        return;
      }
      const n = (i + j) % 4;
      const fwd = 0.18;
      if (n === 0) this.serve(h, t, s, "laptop", fwd, 0, 0.12);
      else if (n === 2 || (n === 3 && (room || k === "huddle"))) this.serve(h, t, s, "notepad", fwd, 0, 0.12);
      if (n === 1 || (large && n !== 0 && this.has(2))) this.serve(h, t, s, n % 2 ? "mug" : "bottle", 0.16, n === 1 ? 0 : 0.24, 0.12);
    });
  }

  kitchen(h: Host, t: Top) {
    const L = t.x - t.w / 2;
    const R = t.x + t.w / 2;
    const back = t.y - t.d / 2 + 0.24;
    const sx = t.x + t.w * 0.15;
    this.at(h, "sink", sx, t.y + 0.08, 0, t.z);
    this.at(h, "tap", sx, t.y + 0.08 - 0.24, 0, t.z);
    this.taken.push({ x: sx - 0.32, y: t.y - 0.4, w: 0.64, d: 0.8 });
    this.put(h, t, "microwave", R - 0.29, back, 0, 0.2);
    if (this.has(1) && (this.count("coffeemachine") === 0 || this.has(3))) this.put(h, t, "coffeemachine", L + 0.25, back);
    else this.put(h, t, "dishrack", L + 0.27, back);
    this.put(h, t, "kettle", L + 0.65, back, 0, 0.4);
    if (this.has(2)) this.put(h, t, "toaster", L + 0.98, t.y - 0.2, 0, 0.4);
    this.put(h, t, "cuprack", L + 0.95, t.y + 0.2, 0, 0.4);
    this.put(h, t, "sanitizer", sx + 0.4, t.y - 0.25, 0, 0.4);
    this.put(h, t, "napkins", L + 1.42, t.y - 0.2, 0, 0.9);
    if (this.has(2)) this.put(h, t, "canisters", R - 0.3, t.y + 0.26, 0, 0.6);
    else if (this.count("dishrack") === 0) this.put(h, t, "dishrack", L + 1.45, t.y + 0.15, 0, 0.4);
    if (this.has(3)) this.put(h, t, "induction", L + 1.4, back, 0, 0.6);

    // Fittings on the wall behind the counter.
    const home = h.room && h.room.wall !== "open" ? h.room : null;
    const [bx, by] = turn(0, t.y - t.d / 2, h.e.r);
    const face = this.faces.find((f) => f.room === home && f.r === h.e.r && Math.abs((flat(f.r) ? h.e.y + by : h.e.x + bx) - f.across) < 0.8 && within(grow(h.box, 0.8), ...this.spot(f, flat(f.r) ? h.e.x : h.e.y, 0)));
    const alongOf = (lx: number) => {
      const [x, y] = turn(lx, t.y, h.e.r);
      return flat(h.e.r) ? h.e.x + x : h.e.y + y;
    };
    if (face && !face.glass) {
      // Clear of the door only; the counter below is expected.
      const fix = (kind: Kind, lx: number) => {
        const a = alongOf(lx);
        const s = FURNITURE[kind];
        const [lo, hi] = zSpan(kind);
        if (a - s.w / 2 < face.from + 0.1 || a + s.w / 2 > face.to - 0.1) return null;
        if (face.blocked.some(([p, q]) => a - s.w / 2 < q && a + s.w / 2 > p)) return null;
        if (face.used.some(([p, q, l, u]) => a - s.w / 2 < q + 0.05 && a + s.w / 2 > p - 0.05 && lo < u + 0.1 && hi > l - 0.1)) return null;
        return this.mount(face, kind, a);
      };
      if (this.has(1)) fix("purifier", sx);
      if (!fix("toweldisp", sx + 0.75)) fix("toweldisp", R - 0.2);
      const shelf = this.has(2) ? fix("pantryshelf", L + 0.92) : null;
      if (shelf) this.attach(shelf, "canisters", 0.3, 0, zSpan("pantryshelf")[1]);
      if (!fix("fireblanket", R + 0.25) && !fix("fireblanket", L - 0.25)) this.hangNear("fireblanket", h, 3);
    } else if (home) {
      if (this.has(1)) this.hang("purifier", h.e.x, h.e.y, { room: home });
      this.hang("toweldisp", h.e.x, h.e.y, { room: home });
      this.hang("fireblanket", h.e.x, h.e.y, { room: home });
    }
    if (this.gapTo(["recyclebin", "pedalbin"], h.e.x, h.e.y) > 6 && !(this.has(1) && this.beside(h, "recyclebin", 0))) this.beside(h, "pedalbin", 1);
  }

  // ---------------- rooms ----------------
  fitRoom({ room, box }: { room: Room; box: Rect }) {
    if (baseBuilding(room)) {
      if (room.wall !== "open" && !/stair|lift|elevator|shaft|core|duct/i.test(room.name ?? "")) this.byDoor(room, "wcsign", false);
      return;
    }
    const items = this.contents(room);
    const area = box.w * box.d;
    const k = room.k;
    const enclosed = room.wall !== "open";
    const ac = this.ctx.airConditioned !== false;
    const back = OPPOSITE[room.door ?? "s"];
    const backFace = this.faces.find((f) => f.room === room && f.side === back);
    const [fx, fy] = backFace ? this.spot(backFace, (backFace.from + backFace.to) / 2, 0) : [room.x, box.y];
    const inner = (kind: Kind, x = fx, y = fy, glass = false) => this.hang(kind, x, y, { room: enclosed ? room : null, glass, reach: enclosed ? 60 : Math.max(box.w, box.d) });

    if (k === "reception" || k === "lounge") this.rug(room, box, items);
    if (k === "reception") {
      const desk = items.find((h) => h.e.k === "recep" || h.e.k === "recepsmall");
      if (this.has(2)) {
        // A logo only makes sense on a wall the visitors look toward.
        const r = desk?.e.r ?? 0;
        const from = desk?.e ?? room;
        const [x, y] = turn(0, -2, r);
        if (!enclosed) this.hang("logosign", from.x + x, from.y + y, { reach: 4, only: (f) => f.r === r });
        else inner("logosign");
      }
      const greet: Kind = this.has(2) ? "sanitizerstand" : "umbrella";
      if (this.has(1)) this.over("cctv", box.x + 0.5, box.y + 0.5);
      if (desk) this.beside(desk, greet, 0);
      else this.corner(room, greet);
      if (!enclosed) {
        this.over("downlight", room.x - box.w / 4, room.y + box.d / 4);
        this.over("downlight", room.x + box.w / 4, room.y + box.d / 4);
      }
      if (this.has(3)) this.over("ceilspeaker", room.x, room.y);
    }
    if (k === "lounge") {
      const rug = this.out.find((e) => e.k === "rug" && e.on === room.id);
      if (this.has(2)) this.hang("artwork", room.x, room.y, { room: enclosed ? room : null, glass: enclosed, reach: enclosed ? 60 : Math.max(box.w, box.d), only: (f) => !f.shell });
      if (this.has(3) && rug) this.over("ringlight", rug.x, rug.y);
      if (this.has(3)) {
        this.corner(room, "airpurifier");
        this.over("ceilspeaker", room.x, room.y);
      }
    }
    if (!enclosed) return;

    const meet = k === "meeting" || k === "board";
    const door = doorAt(room);
    const lived = meet || k === "cabin" || k === "focus" || k === "training" || k === "reception" || k === "lounge" || (k === "other" && items.some((h) => DESKS.has(h.e.k) || MEETING.has(h.e.k)));
    const store = k === "storeroom" || (k === "other" && /stor/i.test(room.name ?? ""));

    // Doorside fittings.
    this.byDoor(room, "switchboard", true);
    if (this.has(1) && (k !== "other" || store)) this.byDoor(room, meet && this.has(3) ? "bookpanel" : "doorsign", false);
    if (ac && lived) this.byDoor(room, "thermostat", true);

    const side: DoorSide = door.h ? (door.x < room.x ? "e" : "w") : door.y < room.y ? "s" : "n";
    const sideFace = this.faces.find((f) => f.room === room && f.side === side);
    const [sx, sy] = sideFace ? this.spot(sideFace, (sideFace.from + sideFace.to) / 2, 0) : [room.x, room.y];
    const holds = (...kinds: string[]) => items.some((h) => kinds.includes(h.e.k));
    const nearDoor = (kind: Kind, glass = false) => this.hang(kind, door.x, door.y, { room, glass, reach: 8 });
    const board = () => {
      const made = inner("glassboard", sx, sy, true);
      if (made) this.attach(made, "markers", 0.4, 0.06, zSpan("glassboard")[0]);
    };

    if (meet) {
      const screen = items.find((h) => h.e.k === "display" || h.e.k === "tvstand");
      const tables = items.filter((h) => MEETING.has(h.e.k));
      const smart = !screen && k === "board" && this.has(3) && tables.length ? inner("interactive", fx, fy, true) : null;
      if (!smart && this.videoFor(room, tables)) {
        if (screen) this.at(screen, "videobar", 0, 0.07);
        else inner("videobar", fx, fy, true);
      }
      if (screen) this.hangNear("socket", screen, 2, true);
      else inner("socket", fx, fy, true);
      if (!holds("wboard", "mobileboard")) board();
      for (const table of tables.slice(0, 2)) {
        this.at(table, "floorbox", 0, 0);
        const long = furnitureSpec(table.e).solid[2] > 1.6;
        if (this.has(2) || (k === "board" && this.has(1))) for (const o of long ? [-0.7, 0.7] : [0]) this.overHost(table, "pendant", o, 0);
      }
      this.corner(room, "wastebin");
      if (this.has(1)) nearDoor("clock", true);
      if (k === "board" && this.has(2)) {
        inner("acousticpanel");
        this.over("wifi", room.x, room.y + box.d / 4);
        for (const o of [-0.3, 0.3]) this.over("ceilspeaker", room.x + box.w * o, room.y - box.d / 4);
        if (this.has(3)) this.byDoor(room, "aqi", true);
      }
    } else if (k === "cabin") {
      inner("socket", fx, fy, true);
      if (!holds(...DESKS, ...PRIVATE)) {
        inner("datapoint", fx, fy, true);
        this.corner(room, "wastebin");
      }
      if (this.has(2)) inner("artwork", sx, sy, true);
      else if (this.has(1) && !holds("wboard")) inner("pinboard", sx, sy, true);
      if (this.has(3)) nearDoor("coathooks", true);
    } else if (k === "focus") {
      if (this.has(2)) inner("acousticpanel", fx, fy, true);
      else if (this.has(1)) inner("pinboard", fx, fy, true);
      if (!holds(...DESKS)) {
        inner("socket", fx, fy, true);
        this.corner(room, "wastebin");
      }
    } else if (k === "training") {
      if (!holds("display", "tvstand") && this.has(1)) {
        const desk = items.find((h) => DESKS.has(h.e.k) || h.e.k === "traintable");
        const screen = (desk && this.hang("projscreen", fx, fy, { room, only: (f) => f.r === desk.e.r })) || inner("projscreen", fx, fy, true);
        if (screen) {
          const [ox, oy] = turn(0, Math.min(3.5, (flat(screen.r) ? box.d : box.w) * 0.6), screen.r);
          this.over("projector", screen.x + ox, screen.y + oy, screen.r + 2);
        }
      }
      if (!holds("wboard", "mobileboard")) board();
      for (const o of [-0.25, 0.25]) this.over("ceilspeaker", room.x + box.w * o, room.y);
      this.over("wifi", room.x, room.y);
      this.corner(room, "wastebin");
      if (this.has(1)) nearDoor("clock");
    } else if (k === "pantry") {
      const counter = items.find((h) => h.e.k === "counter");
      if (!counter) {
        const supply = this.has(1) ? inner("purifier") : null;
        inner("socket", supply?.x ?? fx, supply?.y ?? fy);
        inner("toweldisp");
        inner("fireblanket", sx, sy);
        if (this.has(2)) {
          const shelf = inner("pantryshelf");
          if (shelf) {
            const z = zSpan("pantryshelf")[1];
            this.attach(shelf, "cuprack", -0.45, 0, z);
            this.attach(shelf, "canisters", 0.4, 0, z);
          }
        }
        if (!this.has(1) || !this.corner(room, "recyclebin")) this.corner(room, "pedalbin");
      }
      this.over("exhaust", counter?.e.x ?? (fx + room.x) / 2, counter?.e.y ?? (fy + room.y) / 2);
      nearDoor("extinguisher");
      if (this.has(1)) inner("firstaid", sx, sy);
      if (this.has(2)) nearDoor("clock");
      if (this.has(3)) this.hang("wallgraphic", sx, sy, { room, only: (f) => !f.shell });
    } else if (k === "it") {
      this.byDoor(room, "thermostat", true);
      nearDoor("co2ext");
      if (!holds("rack", "netrack")) inner("wallrack");
      inner("distboard", sx, sy);
      inner("meter");
      nearDoor("safetysign");
      if (this.has(1) && this.byDoor(room, "cardreader", false)) {
        this.byDoor(room, "pushbutton", true);
        const q = sideTurn(room.door ?? "s");
        const [ox, oy] = turn(0, 0.12, q);
        if (this.has(2)) this.add("emlock", door.x + ox, door.y + oy, q, { on: room.id });
      }
    } else if (store) {
      nearDoor("safetysign");
      if (this.has(1)) {
        nearDoor("keybox");
        nearDoor("extinguisher");
      }
      if (this.has(2)) inner("overheadstore");
    } else if (lived && k === "other") {
      inner("socket");
      this.corner(room, "wastebin");
    }

    if (ac && (lived || k === "it")) {
      if (k === "it" || (area > 30 && k !== "board")) this.grid(box, this.pitch(5), (x, y) => this.over("cassette", x, y));
      else {
        this.over(k === "board" && this.has(2) ? "slotdiff" : "diffuser", room.x - box.w * 0.22, room.y + box.d * 0.22, box.w >= box.d ? 0 : 1);
        if (area > 14) this.over("returngrille", room.x + box.w * 0.25, room.y - box.d * 0.22);
      }
    }
    this.grid(box, 7, (x, y) => this.over(k === "pantry" ? "heatdet" : "smokedet", x + 0.35, y + 0.4));
    const hung = this.out.some((e) => e.k === "pendant" && within(box, e.x, e.y));
    const spots = hung || (this.has(2) && lived) || Math.min(box.w, box.d) < 2.2;
    this.grid(grow(box, -0.2), this.pitch(spots ? 1.8 : 2.4), (x, y) => this.over(spots ? "downlight" : "panellight", x, y, 0, {}, 0.9));
    if (this.has(2) && lived) this.over("occupancy", room.x - 0.5, room.y - 0.5);
    if (this.sprinklered && k !== "it") this.grid(box, this.pitch(3.4), (x, y) => this.over("sprinkler", x - 0.3, y + 0.2));
    this.trimRoom(room);
  }

  pitch(base: number) {
    // Very large floors keep the same intent with a looser ceiling grid.
    return base * Math.max(1, Math.sqrt((this.doc.W * this.doc.D) / 2400));
  }
  get sprinklered() {
    // The bill of quantities already prices sprinklers unless the building has none.
    return this.ctx.sprinklered !== false;
  }

  /** Rests a small item on something that hangs from a wall. */
  attach(host: Entity, k: Kind, lx: number, ly: number, z: number) {
    const [x, y] = turn(lx, ly, host.r);
    return this.add(k, host.x + x, host.y + y, host.r, { on: host.id, z });
  }

  /** Fixes a control or sign beside a door, preferring the latch side. */
  byDoor(room: Room, k: Kind, indoors: boolean) {
    const side = room.door ?? "s";
    const face = this.faces.find((f) => f.side === side && (indoors ? f.room === room : f.owner === room));
    if (!face) return null;
    const door = doorAt(room);
    const c = door.h ? door.x : door.y;
    const off = (room.dw ?? 0.9) / 2 + 0.1 + Math.max(0.28, FURNITURE[k].w) / 2;
    for (let g = 0; g < 1.8; g += 0.1) {
      for (const at of [c + off + g, c - off - g]) if (this.faceFree(face, k, at)) return this.mount(face, k, at);
    }
    return indoors ? this.hang(k, door.x, door.y, { room, glass: true, reach: 5 }) : null;
  }

  /** Runs a continuous trim, or a row of modules, along the open stretches of a face. */
  trim(f: Face, k: Kind, module = 0, cuts: Array<[number, number]> = []) {
    let spans: Array<[number, number]> = [[f.from + 0.1, f.to - 0.1]];
    for (const [a, b] of [...f.blocked, ...cuts]) {
      spans = spans.flatMap(([p, q]): Array<[number, number]> => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]]));
    }
    const host = f.room ?? f.owner;
    for (const [p, q] of spans) {
      if (q - p < (module ? 1 : 0.6)) continue;
      const n = module ? Math.max(1, Math.round((q - p) / module)) : Math.ceil((q - p) / 20);
      const step = (q - p) / n;
      const len = Math.floor(Math.min(20, step) * 100) / 100;
      for (let i = 0; i < n; i += 1) {
        const [x, y] = this.spot(f, p + step * (i + 0.5), FURNITURE[k].d / 2);
        this.add(k, x, y, f.r, { len, ...(host ? { on: host.id } : {}) });
      }
    }
  }
  blinds(f: Face, cuts: Array<[number, number]> = []) {
    if (!f.shell || !this.has(2)) return;
    this.trim(f, "rollerblind", FURNITURE.rollerblind.w, [...cuts, ...f.used.filter((u) => u[3] > 1.7).map(([a, b]): [number, number] => [a - 0.15, b + 0.15])]);
  }
  trimRoom(room: Room) {
    for (const f of this.faces) {
      if (f.room !== room) continue;
      if (f.glass) {
        const key = `${flat(f.r) ? "h" : "v"}${Math.round(f.across * 5)}`;
        const done = this.glazed.get(key) ?? [];
        this.trim(f, "manifestation", 0, done);
        this.glazed.set(key, [...done, [f.from, f.to]]);
      } else {
        this.trim(f, "skirting");
        if (!["it", "storeroom", "pantry"].includes(room.k)) this.blinds(f);
      }
    }
  }

  /** Lays one rug beneath the main seating group of a zone. */
  rug(room: Room, box: Rect, items: Host[]) {
    if (!this.has(room.k === "reception" ? 2 : 1)) return;
    if (this.manual.some((e) => (e.k === "rug" || e.k === "roundrug") && within(box, e.x, e.y))) return;
    const seats = items.filter((h) => SEATING.has(h.e.k));
    if (!seats.length) return;
    const lead = seats.find((h) => h.e.k.includes("coffee")) ?? seats[0];
    const group = seats.filter((h) => Math.hypot(h.e.x - lead.e.x, h.e.y - lead.e.y) < 2.6);
    const [x0, y0, x1, y1] = [Math.min(...group.map((h) => h.box.x)), Math.min(...group.map((h) => h.box.y)), Math.max(...group.map((h) => h.box.x + h.box.w)), Math.max(...group.map((h) => h.box.y + h.box.d))];
    // A lone sofa faces its rug, which reaches out in front of the seat.
    const [ox, oy] = group.length === 1 && !lead.e.k.includes("coffee") ? turn(0, -0.6, lead.e.r) : [0, 0];
    const turned = !flat(lead.e.r);
    const hw = clamp((x1 - x0) / 2 + 0.2, turned ? 0.9 : 1.1, turned ? 1.8 : 2.2);
    const hd = clamp((y1 - y0) / 2 + 0.2, turned ? 1.1 : 0.9, turned ? 2.2 : 1.8);
    const frame = grow(box, -0.2);
    const w = r2(Math.min(hw * 2, frame.w, 20));
    const d = r2(Math.min(hd * 2, frame.d, 20));
    if (w < 1.2 || d < 1.2) return;
    const cx = clamp((x0 + x1) / 2 + ox, frame.x + w / 2, frame.x + frame.w - w / 2);
    const cy = clamp((y0 + y1) / 2 + oy, frame.y + d / 2, frame.y + frame.d - d / 2);
    const area = { x: cx - w / 2, y: cy - d / 2, w, d };
    if (this.ctx.core.some((c) => c.kind !== "column" && hit(c, area)) || this.mats.some((m) => hit(m, area))) return;
    this.mats.push(area);
    this.add("rug", cx, cy, 0, { on: room.id, len: w, dep: d });
  }

  // ---------------- open floor ----------------
  openOver(k: Kind, x: number, y: number, r = 0, search = false) {
    const ring: Array<[number, number]> = search ? [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, -3]] : [[0, 0]];
    for (const [dx, dy] of ring) {
      if (!within(this.floor, x + dx, y + dy, -0.25) || this.enclosedAt(x + dx, y + dy)) continue;
      const made = this.over(k, x + dx, y + dy, r, {}, 0.9);
      if (made) return made;
    }
    return null;
  }
  blockedBy(b: Rect) {
    return [...this.mats, ...this.parts, ...this.ctx.core, ...this.rooms.filter((r) => r.room.wall !== "open").map((r) => r.box)].some((o) => hit(o, b));
  }
  gapTo(kinds: Kind[], x: number, y: number) {
    let gap = Infinity;
    const look = (e: Entity) => {
      if (kinds.includes(e.k as Kind)) gap = Math.min(gap, Math.hypot(e.x - x, e.y - y));
    };
    this.manual.forEach(look);
    this.out.forEach(look);
    return gap;
  }

  fitFloor() {
    const { W, D } = this.doc;
    const area = W * D;
    const ac = this.ctx.airConditioned !== false;
    const partition = (f: Face) => !f.shell;
    const reception = this.rooms.find((r) => r.room.k === "reception")?.room;
    const entry = { x: W / 2, y: D - 0.6 };
    const hub = reception ?? entry;

    // Escape routes.
    this.exits.forEach((exit, i) => {
      const [ix, iy] = inward(exit, W, D);
      const face = exit.side ? this.faces.find((f) => f.shell && !f.room && f.side === exit.side) : undefined;
      let signed: Entity | null = null;
      if (face) {
        const at = clamp(flat(face.r) ? exit.x : exit.y, 0.5, (flat(face.r) ? W : D) - 0.5);
        const [px, py] = this.spot(face, at, 0.5);
        if (!this.enclosedAt(px, py)) signed = this.mount(face, "exitsign", at);
      }
      if (!signed) this.hang("exitsign", exit.x + ix, exit.y + iy, { reach: 8, glass: true });
      this.hang("callpoint", exit.x + ix * 0.5, exit.y + iy * 0.5, { reach: 10, glass: true });
      this.openOver("emlight", exit.x + ix * 1.2, exit.y + iy * 1.2, ix ? 1 : 0, true);
      if (i === 0 || this.gapTo(["extinguisher"], exit.x, exit.y) > 8) this.hang("extinguisher", exit.x + ix * 0.5, exit.y + iy * 0.5, { reach: 7 });
      if (this.has(1) && (i === 0 || this.gapTo(["evacmap"], exit.x, exit.y) > 25)) this.hang("evacmap", exit.x + ix, exit.y + iy, { reach: 8 });
    });
    this.grid(this.floor, this.pitch(12), (x, y) => {
      if (this.gapTo(["extinguisher", "co2ext"], x, y) > 10) this.hang("extinguisher", x, y, { reach: 10 });
    });
    if (!this.count("extinguisher") && !this.count("co2ext")) this.hang("extinguisher", W / 2, D / 2, { reach: Math.max(W, D) });
    if (area > 400) this.grid(this.floor, this.pitch(28), (x, y) => this.hang("hosereel", x, y, { reach: 14 }));
    this.grid(this.floor, this.pitch(16), (x, y, i) => {
      this.hang("hooter", x, y, { reach: 14 });
      if (i % 2) this.openOver("emlight", x, y, 0, true);
    });

    // Arrival and shared facilities.
    for (const [len, dep] of this.has(1) ? [[1.8, 1], [1.4, 0.7]] : []) {
      const mat = { x: W / 2 - len / 2, y: D - dep - 0.1, w: len, d: dep };
      if (this.blockedBy(mat) || this.hosts.some((h) => hit(h.solid, mat))) continue;
      this.add("doormat", W / 2, D - dep / 2 - 0.1, 2, len === 1.8 ? {} : { len, dep });
      break;
    }
    if (this.has(1)) {
      if (this.has(2) || this.seats >= 20) this.hang("biometric", hub.x, hub.y, { reach: 8, glass: true });
      if (!this.count("cctv")) this.openOver("cctv", entry.x, entry.y - 1, 0, true);
    }
    this.hang("firepanel", hub.x, hub.y, { reach: 10 });
    if (!this.count("firstaid")) this.hang("firstaid", hub.x, hub.y, { reach: 14 });
    if (!this.count("distboard")) {
      const db = this.hang("distboard", W - hub.x, D - hub.y, { reach: 40 });
      if (db) {
        this.hang("co2ext", db.x, db.y, { reach: 6 });
        this.hang("meter", db.x, db.y, { reach: 6 });
      }
    }
    if (!this.rooms.some((r) => r.room.k === "it") && !this.hosts.some((h) => h.e.k === "rack" || h.e.k === "netrack")) {
      const desk = this.hosts.find((h) => h.e.k === "printer")?.e ?? { x: W - hub.x, y: D - hub.y };
      this.hang("wallrack", desk.x, desk.y, { reach: 10, only: partition });
    }
    if (this.has(2)) {
      this.hang("wayfinding", hub.x, hub.y - D * 0.2, { reach: 8 });
      this.hang("clock", W / 2, D / 2, { reach: 15, only: partition });
      if (this.has(3) && this.seats >= 80) this.hang("aed", hub.x, hub.y, { reach: 10 });
      if (!this.hang("wallgraphic", W * 0.5, D * 0.3, { reach: 20, only: partition }) || this.has(3)) this.hang("artwork", W * 0.3, D * 0.5, { reach: 15, only: partition });
    }
    if (this.has(1)) {
      const cams = this.has(2) ? Math.min(6, Math.floor(area / 180)) : Math.min(2, Math.floor(area / 400));
      this.grid(this.floor, Math.sqrt(area / Math.max(1, cams)), (x, y, i) => {
        if (i < cams) this.openOver("cctv", x, y, 0, true);
      });
    }
    if (this.has(3)) this.hang("aqi", W / 2, D / 2, { reach: 12 });

    // Ceiling services over the open floor.
    this.grid(this.floor, this.pitch(12), (x, y) => this.openOver("wifi", x, y, 0, true));
    if (this.has(1)) {
      const shared = this.hosts.filter((h) => MEETING.has(h.e.k) && (!h.room || h.room.wall === "open")).slice(0, 3);
      for (const h of shared) {
        for (const o of [-0.6, 0, 0.6]) {
          const [x, y] = turn(o, 0, h.e.r);
          const made = this.over("baffle", h.e.x + x, h.e.y + y, h.e.r, { on: h.e.id }, 0.3);
          if (!made) break;
        }
      }
      this.grid(this.floor, this.pitch(7), (x, y) => this.openOver("baffle", x + 1.2, y + 1.2, 1));
    }
    if (ac) {
      this.grid(this.floor, this.pitch(this.has(2) ? 6 : 4.8), (x, y, i) => this.openOver(i % 5 === 4 ? "returngrille" : this.has(2) ? "cassette" : "diffuser", x, y));
      this.grid(this.floor, this.pitch(16), (x, y) => this.hang("thermostat", x, y, { reach: 14 }));
    }
    const lamps = this.out.filter((e) => furnitureSpec(e).g === "light" && furnitureSpec(e).mount === "ceiling");
    this.grid(this.floor, this.pitch(2.8), (x, y) => {
      if (!lamps.some((l) => Math.abs(l.x - x) < (flat(l.r) ? (l.len ?? 1.6) / 2 + 0.8 : 1.3) && Math.abs(l.y - y) < (flat(l.r) ? 1.3 : (l.len ?? 1.6) / 2 + 0.8))) this.openOver("panellight", x, y);
    });
    this.grid(this.floor, this.pitch(7), (x, y) => this.openOver("smokedet", x + 1.4, y + 1.4));
    if (this.sprinklered) this.grid(this.floor, this.pitch(3.6), (x, y) => this.openOver("sprinkler", x + 0.9, y - 0.9));

    for (const f of this.faces) {
      if (f.room || f.glass) continue;
      if (f.shell) {
        const cuts: Array<[number, number]> = [];
        for (const z of [...this.rooms.filter((r) => r.room.wall !== "open").map((r) => r.box), ...this.ctx.core.filter((c) => c.kind !== "column")]) {
          const [near, far] = flat(f.r) ? [z.y, z.y + z.d] : [z.x, z.x + z.w];
          if (Math.min(Math.abs(near - f.across), Math.abs(far - f.across)) > 0.4) continue;
          cuts.push(flat(f.r) ? [z.x, z.x + z.w] : [z.y, z.y + z.d]);
        }
        this.trim(f, "skirting", 0, cuts);
        this.blinds(f, cuts);
      } else if (f.owner && !baseBuilding(f.owner)) {
        const [mx, my] = this.spot(f, (f.from + f.to) / 2, 0.3);
        const [ax, ay] = this.spot(f, f.from + 0.3, 0.3);
        const [bx, by] = this.spot(f, f.to - 0.3, 0.3);
        if ([[mx, my], [ax, ay], [bx, by]].every(([x, y]) => within(this.floor, x, y) && !this.enclosedAt(x, y))) this.trim(f, "skirting");
      }
    }
  }

  run() {
    this.hosts.forEach((h, i) => {
      if (!h.room || !baseBuilding(h.room)) this.furnish(h, i);
    });
    // Boardrooms get first call on shared limits such as cameras.
    this.held = [];
    for (const r of [...this.rooms].sort((a, b) => Number(b.room.k === "board") - Number(a.room.k === "board"))) this.fitRoom(r);
    this.fitFloor();
    return this.out;
  }
}

/** Rooms of a drawn building that hold plant, not people. */
const PLANT_ROOM = /\bahu\b|a\.h\.u|hvac|\bphe\b|\bfhr\b|electric|\belec\b|unnamed/i;

/**
 * Fits out a building read from a drawing. Fittings hang on the real walls at their real angle, and
 * ceiling items follow the direction and the true outline of each room.
 */
class DrawnOutfitter extends Outfitter {
  private readonly high: Array<{ ring: Ring; box: Rect }> = [];
  private readonly low: Ring[] = [];
  private readonly hung: Ring[] = this.manual.filter((e) => furnitureSpec(e).mount === "wall").map((e) => footprint(e));
  private readonly walls = new Map<string, WallEdge[]>();

  buildFaces() {
    // Walls are read from the room outlines when something is hung.
  }
  private find(x: number, y: number, enclosed: boolean) {
    let best: { room: Room; size: number } | null = null;
    for (const { room, box } of this.rooms) {
      if ((enclosed && room.wall === "open") || !within(box, x, y) || (best && box.w * box.d >= best.size)) continue;
      if (pointInPolygon([x, y], footprint(room))) best = { room, size: box.w * box.d };
    }
    return best?.room ?? null;
  }
  roomAt(x: number, y: number) {
    return this.find(x, y, false);
  }
  enclosedAt(x: number, y: number) {
    return this.find(x, y, true);
  }
  private edges(room: Room) {
    let found = this.walls.get(room.id);
    if (!found) this.walls.set(room.id, (found = wallEdges(footprint(room))));
    return found;
  }
  private doors(room: Room): Array<[number, number]> {
    const drawn = shellRoomOf(this.doc.shell, room);
    if (drawn) return doorsOf(this.doc.shell!, drawn).map(({ door }) => door.at);
    const door = doorAt(room);
    return room.wall === "open" ? [] : [[door.x, door.y]];
  }

  hang(k: Kind, x: number, y: number, o: { room?: Room | null; reach?: number; only?: (f: Face) => boolean } = {}) {
    const room = o.room ?? this.roomAt(x, y);
    if (!room || o.only) return null;
    const s = FURNITURE[k];
    const w = Math.max(0.28, s.w);
    const spots: Array<{ edge: WallEdge; at: number; gap: number }> = [];
    for (const edge of this.edges(room)) {
      for (let at = w / 2 + 0.08; at <= edge.length - w / 2 - 0.08; at += 0.2) {
        const gap = Math.hypot(edge.a[0] + edge.u[0] * at - x, edge.a[1] + edge.u[1] * at - y);
        if (gap <= (o.reach ?? 60)) spots.push({ edge, at, gap });
      }
    }
    spots.sort((a, b) => a.gap - b.gap);
    const [low] = zSpan(k);
    const outlet = s.w < 0.35 && s.d <= 0.1;
    const ring = footprint(room);
    const off = (shellRoomOf(this.doc.shell, room) ? 0.02 : 0.07) + s.d / 2;
    for (const { edge, at } of spots) {
      const [px, py] = [edge.a[0] + edge.u[0] * at + edge.n[0] * off, edge.a[1] + edge.u[1] * at + edge.n[1] * off];
      const r = wallTurn(edge);
      const box = boxRing(px, py, w, s.d, r);
      if (this.hung.some((other) => overlapDepth(other, boxRing(px, py, w + 0.12, s.d + 0.1, r)) > 0)) continue;
      if (!insideRing(box, ring) || shellBlock(this.doc.shell!, box)) continue;
      if (![at - w / 2, at, at + w / 2].every((along) => wallHolds(this.doc, room, edge, along))) continue;
      if (!outlet && this.hosts.some((h) => h.top > Math.max(low, 0.3) + 0.15 && !DESKS.has(h.e.k) && !PRIVATE.has(h.e.k) && h.e.k !== "plant" && Math.hypot(h.e.x - px, h.e.y - py) < 4 && overlapDepth(footprint(h.e), box) > 0.01)) continue;
      this.hung.push(box);
      return this.add(k, px, py, r, { on: room.id });
    }
    return null;
  }

  over(k: Kind, x: number, y: number, r = 0, extra: Partial<Entity> = {}, shift = 1.2) {
    const home = this.roomAt(x, y);
    if (!home) return null;
    for (let g = 0; g <= shift + 1e-6; g += 0.3) {
      for (const [dx, dy] of g ? [[g, 0], [-g, 0], [0, g], [0, -g], [g, g], [-g, -g], [g, -g], [-g, g]] : [[0, 0]]) {
        const [mx, my] = turn(dx, dy, r);
        const probe = { id: "", k, x: x + mx, y: y + my, r: spin(r), ...extra };
        const ring = footprint(probe);
        const wide = footprint(probe, 0.12);
        const box = polygonBox(wide);
        if (!ring.every(([a, b]) => this.roomAt(a, b) === home) || shellBlock(this.doc.shell!, ring, ["door", "fixture"])) continue;
        if (this.high.some((other) => hit(other.box, box) && overlapDepth(other.ring, wide) > 0)) continue;
        this.high.push({ ring, box: polygonBox(ring) });
        return this.add(k, probe.x, probe.y, r, { on: home.id, ...extra });
      }
    }
    return null;
  }

  stand(k: Kind, x: number, y: number, r: number, host: Entity | undefined, home: Room | null) {
    const ring = footprint({ id: "", k, x, y, r }, 0.04);
    const room = home ?? this.roomAt(x, y);
    if (!room || !ring.every(([a, b]) => this.roomAt(a, b) === room) || shellBlock(this.doc.shell!, ring)) return null;
    if (this.low.some((other) => overlapDepth(other, ring) > 0) || this.hosts.some((h) => Math.hypot(h.e.x - x, h.e.y - y) < 5 && overlapDepth(footprint(h.e), ring) > 0)) return null;
    if (this.doors(room).some(([a, b]) => Math.hypot(a - x, b - y) < 1.2)) return null;
    this.low.push(ring);
    return this.add(k, x, y, r, host ? { on: host.id } : {});
  }
  corner(room: Room, k: Kind) {
    const s = FURNITURE[k];
    const doors = this.doors(room);
    const spots = this.edges(room).filter((edge) => edge.length > 0.8).flatMap((edge) =>
      [s.w / 2 + 0.14, edge.length - s.w / 2 - 0.14].map((at) => {
        const [x, y] = [edge.a[0] + edge.u[0] * at + edge.n[0] * (s.d / 2 + 0.12), edge.a[1] + edge.u[1] * at + edge.n[1] * (s.d / 2 + 0.12)];
        return { x, y, r: wallTurn(edge), far: Math.min(20, ...doors.map(([a, b]) => Math.hypot(a - x, b - y))) };
      }),
    );
    for (const spot of spots.sort((a, b) => b.far - a.far)) {
      const made = this.stand(k, spot.x, spot.y, spot.r, room, room);
      if (made) return made;
    }
    return null;
  }

  /** An even ceiling grid in the room's own direction. */
  private lattice(room: Room, pitch: number, visit: (x: number, y: number, q: number) => void) {
    const ring = footprint(room);
    const q = orientedBox(ring).angle / (Math.PI / 2);
    const local = ring.map(([x, y]) => turn(x - room.x, y - room.y, -q));
    const box = polygonBox(local as Ring);
    this.grid(box, pitch, (u, v) => {
      const [x, y] = turn(u, v, q);
      if (this.roomAt(room.x + x, room.y + y) === room) visit(room.x + x, room.y + y, q);
    });
  }

  fitRoom({ room }: { room: Room; box: Rect }) {
    const name = room.name ?? "";
    if (baseBuilding(room) || PLANT_ROOM.test(name)) return;
    const items = this.contents(room);
    const area = polygonArea(footprint(room));
    const { k } = room;
    const ac = this.ctx.airConditioned !== false;
    const holds = (...kinds: string[]) => items.find((h) => kinds.includes(h.e.k));
    const lived = items.some((h) => h.e.k !== "plant" && h.e.k !== "tallplant") && k !== "storeroom" && k !== "it";
    const door = this.doors(room)[0];
    const [dx, dy] = door ?? [room.x, room.y];
    const far = [...this.edges(room)].filter((edge) => edge.length > 1).map((edge): [number, number] => [edge.a[0] + (edge.u[0] * edge.length) / 2, edge.a[1] + (edge.u[1] * edge.length) / 2]).sort((a, b) => Math.hypot(b[0] - dx, b[1] - dy) - Math.hypot(a[0] - dx, a[1] - dy))[0] ?? [room.x, room.y];
    const near = (kind: Kind, reach = 5) => this.hang(kind, dx, dy, { room, reach });
    const deep = (kind: Kind) => this.hang(kind, far[0], far[1], { room });

    if (door) near("switchboard");
    if (ac && (lived || k === "it")) near("thermostat");
    if (lived) deep("socket");
    if (k === "meeting" || k === "board") {
      const screen = holds("display");
      if (screen && this.videoFor(room, items.filter((h) => MEETING.has(h.e.k)))) this.at(screen, "videobar", 0, 0.07);
      if (!holds("wboard")) deep("glassboard");
      this.corner(room, "wastebin");
      if (this.has(1)) near("clock", 8);
    } else if (k === "training") {
      this.corner(room, "wastebin");
      if (this.has(1)) near("clock", 8);
    } else if (k === "cabin") {
      deep("datapoint");
      if (this.has(2)) deep("artwork");
    } else if (k === "pantry") {
      near("extinguisher", 12);
      if (this.has(1)) deep("firstaid");
      const counter = holds("counter");
      if (counter) this.over("exhaust", counter.e.x, counter.e.y, counter.e.r);
      this.corner(room, "recyclebin");
    } else if (k === "it") {
      near("co2ext", 12);
      deep("distboard");
      if (this.has(1)) near("cardreader");
    } else if (k === "storeroom") {
      near("extinguisher", 12);
      if (this.has(1)) near("keybox", 12);
    } else if (k === "reception" || k === "lounge") {
      const desk = holds("recep", "recepsmall");
      if (desk && this.has(2)) this.hang("logosign", desk.e.x, desk.e.y, { room, reach: 6 });
      if (desk) this.beside(desk, this.has(2) ? "sanitizerstand" : "umbrella");
      if (this.has(2) && !desk) deep("artwork");
    }
    if (this.has(1)) {
      for (const h of items.filter((item) => item.e.k === "coffee")) {
        const mat: Entity = { id: "", k: "rug", x: h.e.x, y: h.e.y, r: h.e.r, len: 2.4, dep: 2.6 };
        const ring = footprint(mat);
        if (ring.every(([x, y]) => this.roomAt(x, y) === room) && !shellBlock(this.doc.shell!, ring)) this.add("rug", mat.x, mat.y, mat.r, { on: room.id, len: 2.4, dep: 2.6 });
      }
    }

    // Ceiling services keep clear of the pendants already hung over tables.
    if (ac && (lived || k === "it")) {
      if (area > 30) this.lattice(room, this.pitch(5.5), (x, y, q) => this.over("cassette", x, y, q));
      else this.lattice(room, 6, (x, y, q) => this.over("diffuser", x, y, q));
    }
    this.lattice(room, 7, (x, y, q) => this.over(k === "pantry" ? "heatdet" : "smokedet", x + 0.5, y + 0.4, q));
    const soft = this.has(2) && lived && area < 120;
    this.lattice(room, this.pitch(soft ? 1.9 : 2.6), (x, y, q) => this.over(soft ? "downlight" : "panellight", x, y, q, {}, 0.6));
    if (this.sprinklered && k !== "it") this.lattice(room, this.pitch(3.5), (x, y, q) => this.over("sprinkler", x - 0.4, y + 0.3, q));
    if (area > 60) this.lattice(room, this.pitch(12), (x, y, q) => this.over("wifi", x, y, q));
    if (this.has(1) && area > 100) this.lattice(room, this.pitch(14), (x, y, q) => this.over("cctv", x, y, q));
  }

  fitFloor() {
    const { shell } = this.doc;
    const ways = outsideDoors(shell).map((door) => {
      const [ox, oy] = outward(shell!, door);
      return { x: door.at[0] - ox * 0.8, y: door.at[1] - oy * 0.8 };
    });
    const exits = ways.length ? ways : this.exits.map(({ x, y }) => ({ x, y }));
    for (const { x, y } of exits) {
      this.hang("exitsign", x, y, { reach: 8 });
      this.hang("callpoint", x, y, { reach: 12 });
      this.over("emlight", x, y);
      if (this.gapTo(["extinguisher"], x, y) > 8) this.hang("extinguisher", x, y, { reach: 12 });
    }
    const hub = exits[0] ?? { x: this.doc.W / 2, y: this.doc.D / 2 };
    this.hang("firepanel", hub.x, hub.y, { reach: 16 });
    if (this.has(1)) this.hang("evacmap", hub.x, hub.y, { reach: 16 });
    if (!this.count("firstaid")) this.hang("firstaid", hub.x, hub.y, { reach: 20 });
    // One extinguisher within reach everywhere, and alarms and emergency lights on the way out.
    for (const { room } of this.rooms) {
      if (baseBuilding(room)) continue;
      this.lattice(room, 10, (x, y, q) => {
        if (this.gapTo(["extinguisher", "co2ext"], x, y) > 10) this.hang("extinguisher", x, y, { room, reach: 12 });
        if (this.gapTo(["emlight"], x, y) > 8) this.over("emlight", x, y, q);
        if (this.gapTo(["hooter"], x, y) > 14) this.hang("hooter", x, y, { room, reach: 14 });
        if (this.gapTo(["hosereel"], x, y) > 25) this.hang("hosereel", x, y, { room, reach: 14 });
      });
    }
  }
}

const outfitterFor = (doc: LayoutDoc, base: Entity[], ctx: BuildingContext, level: number) => new (doc.shell ? DrawnOutfitter : Outfitter)(doc, base, ctx, level);

export type FitOptions = { building?: BuildingContext; budget?: number; look?: Look; rates?: Record<string, number> };
type FitState = Pick<StudioState, "brief" | "look" | "rates" | "building">;
export const fitFor = (s: FitState, building = s.building): FitOptions => ({ building, budget: s.brief.budget, look: s.look, rates: s.rates });

const isMounted = (e: Entity) => !isRoom(e) && Boolean(furnitureSpec(e)?.mount);

/** The layout without its mounted fittings. */
export function bareLayout(doc: LayoutDoc): LayoutDoc {
  const { fit, ...rest } = doc;
  void fit;
  return { ...rest, ents: doc.ents.filter((e) => !isMounted(e)) };
}

/**
 * Replaces the automatically placed fittings. Items added by hand stay where they are.
 * The richest set that keeps the estimate inside the budget wins.
 */
export function fitOut(doc: LayoutDoc, o: FitOptions = {}, keep = false): LayoutDoc {
  const base = doc.ents.filter((e) => !isFitted(e));
  if (!base.some((e) => onFloor(e) && !furnitureSpec(e).part)) return { ...doc, ents: base, fit: doc.fit ?? 0 };
  const ctx = o.building ?? defaultContext();
  const build = (level: number): LayoutDoc => ({ ...doc, ents: [...base, ...outfitterFor(doc, base, ctx, level).run()], fit: level });
  if (keep && doc.fit !== undefined) return build(doc.fit);
  let level = LEVEL[doc.fin] ?? 2;
  let result = build(level);
  while (level > 0 && o.budget && billOfQuantities(result, o.look ?? defaultLook(), o.rates ?? {}).total > o.budget) {
    level -= 1;
    result = build(level);
  }
  return result;
}

export function fitAll(options: Record<OptionId, LayoutDoc>, o: FitOptions): Record<OptionId, LayoutDoc> {
  return { A: fitOut(options.A, o), B: fitOut(options.B, o), C: fitOut(options.C, o) };
}

/** Gives a piece of furniture added by hand its usual accessories. */
export function fitItem(doc: LayoutDoc, item: Entity, building: BuildingContext = defaultContext()): LayoutDoc {
  if (doc.fit === undefined || !onFloor(item) || furnitureSpec(item).part) return doc;
  const others = doc.ents.filter((e) => e.id !== item.id && !isMounted(e));
  const fitter = outfitterFor(doc, [...others, ...doc.ents.filter((e) => furnitureSpec(e)?.mount === "ceiling"), item], building, doc.fit);
  const host = fitter.hosts.find((h) => h.e.id === item.id);
  if (!host || (host.room && baseBuilding(host.room))) return doc;
  fitter.seed(doc.ents.reduce((top, e) => (isFitted(e) ? Math.max(top, Number(e.id.slice(1))) : top), 0) + 1, fitter.seats);
  fitter.furnish(host, 0);
  return { ...doc, ents: [...doc.ents, ...fitter.out.filter((e) => e.on === item.id)] };
}

/** Fits a layout saved before fittings existed. */
export const ensureFitted = (doc: LayoutDoc, o: FitOptions) => (doc.fit === undefined ? fitOut(doc, o) : doc);

/** Refits a layout that a repair moved or redrew, carrying hand-placed items with their hosts. */
export function refitAfter(before: LayoutDoc, after: LayoutDoc, o: FitOptions, redrawn?: boolean): LayoutDoc {
  const old = new Map(before.ents.map((e) => [e.id, e]));
  const now = new Map(after.ents.filter((e) => !isMounted(e)).map((e) => [e.id, e]));
  if (redrawn === undefined) {
    // A redraw reuses ids, so few survivors in the same place give it away.
    const shell = before.ents.filter((e) => !isMounted(e));
    const same = shell.filter((e) => {
      const n = now.get(e.id);
      return n && n.k === e.k && Math.hypot(n.x - e.x, n.y - e.y) < 1.5;
    });
    redrawn = same.length < shell.length * 0.6 || after.notes.some((n) => n.startsWith("Auto-fix redrew") && !before.notes.includes(n));
  }
  const kept: Entity[] = [];
  for (const item of before.ents) {
    if (!isMounted(item) || isFitted(item)) continue;
    const copy = { ...item };
    const prev = redrawn ? undefined : item.on ? old.get(item.on) : undefined;
    const next = prev ? now.get(prev.id) : undefined;
    if (copy.on) {
      if (prev && next && prev.k === next.k) {
        const q = next.r - prev.r;
        const [x, y] = turn(item.x - prev.x, item.y - prev.y, q);
        Object.assign(copy, { x: r2(next.x + x), y: r2(next.y + y), r: spin(item.r + q) });
      } else {
        delete copy.on;
        delete copy.z;
      }
    }
    if (now.has(copy.id)) copy.id = `m${copy.id}`.slice(0, 40);
    kept.push(copy);
  }
  const doc: LayoutDoc = { ...after, ents: [...now.values(), ...kept], ...(before.fit !== undefined ? { fit: before.fit } : {}) };
  for (const item of kept) if (item.z === undefined && furnitureSpec(item).mount === "surface") settleMount(doc, item);
  return fitOut(doc, o, !redrawn);
}
