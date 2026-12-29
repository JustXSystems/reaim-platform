import { clamp, furnitureSpec, isRoom, onFloor } from "./catalog";
import { doorAt, inside, rect, turn } from "./geometry";
import type { DoorSide, Entity, LayoutDoc } from "./types";

const r2 = (value: number) => Math.round(value * 100) / 100;

/** Top of the surface under a point, in metres above the floor. */
export function surfaceAt(host: Entity, x: number, y: number) {
  const spec = furnitureSpec(host);
  const [lx, ly] = turn(x - host.x, y - host.y, (4 - (host.r & 3)) & 3);
  let top = 0;
  for (const part of spec.p) {
    if (part[8]) continue;
    const area = part[5] * part[6];
    const level = part[4] + part[7];
    if (Math.abs(lx - part[2]) > part[5] / 2 + 0.02 || Math.abs(ly - part[3]) > part[6] / 2 + 0.02) continue;
    // Skip chair backs and screens that rise above a usable top.
    if (area < 0.08 || Math.min(part[5], part[6]) < 0.2) continue;
    if (level > top) top = level;
  }
  return Math.round(top * 1000) / 1000;
}

export function hostAt(ents: Entity[], x: number, y: number) {
  return ents.find((entity) => {
    if (!onFloor(entity) || furnitureSpec(entity).part || ["plant", "booth", "tallplant", "trough", "column"].includes(entity.k)) return false;
    const box = rect(entity);
    return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.d && surfaceAt(entity, x, y) > 0.25;
  });
}

type WallSpot = { x: number; y: number; r: number; gap: number; host?: string };

/** Finds the nearest wall face and turns the item to face away from it. */
export function nearestWall(doc: LayoutDoc, item: Entity, reach = 1.2): WallSpot | null {
  const depth = furnitureSpec(item).d;
  const spots: WallSpot[] = [];
  const along = (vertical: boolean, at: number, from: number, to: number, face: 1 | -1, offset: number, host?: string) => {
    const pos = clamp(vertical ? item.y : item.x, from, to);
    const gap = vertical ? Math.hypot(item.x - at, item.y - pos) : Math.hypot(item.x - pos, item.y - at);
    if (gap > reach) return;
    const across = at + face * (offset + depth / 2);
    const r = vertical ? (face > 0 ? 3 : 1) : face > 0 ? 0 : 2;
    spots.push({ x: vertical ? across : pos, y: vertical ? pos : across, r, gap, host });
  };
  along(false, 0, 0, doc.W, 1, 0.02);
  along(false, doc.D, 0, doc.W, -1, 0.02);
  along(true, 0, 0, doc.D, 1, 0.02);
  along(true, doc.W, 0, doc.D, -1, 0.02);
  for (const room of doc.ents) {
    if (!isRoom(room) || room.wall === "open") continue;
    const b = rect(room);
    const face = (inside: boolean): 1 | -1 => (inside ? 1 : -1);
    const within = (v: number, lo: number, hi: number) => v >= lo && v <= hi;
    const flip = (s: 1 | -1): 1 | -1 => (s > 0 ? -1 : 1);
    if (within(item.x, b.x, b.x + b.w)) {
      along(false, b.y, b.x, b.x + b.w, face(item.y > b.y), 0.07, room.id);
      along(false, b.y + b.d, b.x, b.x + b.w, flip(face(item.y < b.y + b.d)), 0.07, room.id);
    }
    if (within(item.y, b.y, b.y + b.d)) {
      along(true, b.x, b.y, b.y + b.d, face(item.x > b.x), 0.07, room.id);
      along(true, b.x + b.w, b.y, b.y + b.d, flip(face(item.x < b.x + b.w)), 0.07, room.id);
    }
  }
  spots.sort((a, b) => a.gap - b.gap);
  return spots[0] ?? null;
}

/** Settles a placed or moved item onto whatever it rests on or hangs from. */
export function settleMount(doc: LayoutDoc, item: Entity, reach = 1.2) {
  const mount = furnitureSpec(item)?.mount;
  if (!mount) return item;
  if (mount === "surface") {
    const host = hostAt(doc.ents, item.x, item.y);
    delete item.on;
    delete item.z;
    if (host) {
      item.on = host.id;
      item.z = surfaceAt(host, item.x, item.y);
    }
  } else if (mount === "wall" && reach > 0) {
    const spot = nearestWall(doc, item, reach);
    delete item.on;
    if (spot) {
      item.x = r2(spot.x);
      item.y = r2(spot.y);
      item.r = spot.r;
      if (spot.host) item.on = spot.host;
    }
  } else if (mount === "opening") {
    const room = doc.ents.find((entity) => isRoom(entity) && entity.wall !== "open" && Math.hypot(doorAt(entity).x - item.x, doorAt(entity).y - item.y) < 1);
    if (room) item.r = sideTurn(room.door ?? "s");
  } else if (item.on && (mount === "under" || mount === "ceiling" || mount === "mat")) {
    const host = doc.ents.find((entity) => entity.id === item.on);
    if (!host || !inside({ x: item.x, y: item.y, w: 0, d: 0 }, rect(host), 0.6)) delete item.on;
  }
  if (mount !== "wall") {
    const box = rect(item);
    item.x = r2(clamp(item.x, Math.min(box.w / 2, doc.W / 2), Math.max(doc.W - box.w / 2, doc.W / 2)));
    item.y = r2(clamp(item.y, Math.min(box.d / 2, doc.D / 2), Math.max(doc.D - box.d / 2, doc.D / 2)));
  }
  return item;
}

/** Rotation that points an item's front from a side of a rectangle toward its middle. */
export function sideTurn(side: DoorSide) {
  return { n: 0, e: 1, s: 2, w: 3 }[side];
}

/** Everything that travels with an item when it is moved. */
export function carried(doc: LayoutDoc, entity: Entity): Entity[] {
  const picked = new Map<string, Entity>();
  if (isRoom(entity)) {
    const box = rect(entity);
    for (const item of doc.ents) if (!isRoom(item) && inside(rect(item), box, 0.1)) picked.set(item.id, item);
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const item of doc.ents) {
      if (item.on && item.id !== entity.id && !picked.has(item.id) && (item.on === entity.id || picked.has(item.on))) {
        picked.set(item.id, item);
        grew = true;
      }
    }
  }
  return [...picked.values()];
}

/** Moves attached items from the old host pose to the new one. */
export function followHost(doc: LayoutDoc, before: Entity) {
  const after = doc.ents.find((item) => item.id === before.id);
  if (!after) return;
  const q = (after.r - before.r + 4) & 3;
  for (const item of carried(doc, before)) {
    const [x, y] = turn(item.x - before.x, item.y - before.y, q);
    item.x = Math.round((after.x + x) * 1000) / 1000;
    item.y = Math.round((after.y + y) * 1000) / 1000;
    item.r = (item.r + q) & 3;
  }
}

const HOSTS = new Set<string>(["desk", "exec", "bench", "coffee", "desk12", "desk16", "ldesk", "sitstand", "hotdesk", "bench6", "touchdown", "sidetable", "roundcoffee", "dining", "cafe", "dining4", "canteen"]);

function hostTop(host: Entity) {
  const spec = furnitureSpec(host);
  const tabletop = HOSTS.has(host.k) || (Boolean(spec.meet) && spec.g === "meet" && host.k !== "booth");
  if (!tabletop) return null;
  const [sx, sy] = turn(spec.solid[0], spec.solid[1], host.r);
  const x = host.x + sx;
  const y = host.y + sy;
  return surfaceAt(host, x, y) > 0.25 ? { x, y, r: host.r } : null;
}

/** Surface for an accessory added with a tap: the selected item, or the nearest desk or table. */
export function nearestHost(doc: LayoutDoc, x: number, y: number, preferred?: string | null) {
  const chosen = doc.ents.find((item) => item.id === preferred);
  const picked = chosen && onFloor(chosen) ? chosen : chosen?.on ? doc.ents.find((item) => item.id === chosen.on) : undefined;
  if (picked && onFloor(picked)) {
    const spec = furnitureSpec(picked);
    const [sx, sy] = turn(spec.solid[0], spec.solid[1], picked.r);
    if (surfaceAt(picked, picked.x + sx, picked.y + sy) > 0.25) return { x: picked.x + sx, y: picked.y + sy, r: picked.r };
  }
  let best: ReturnType<typeof hostTop> = null;
  let gap = Infinity;
  for (const host of doc.ents) {
    if (!onFloor(host)) continue;
    const d = Math.hypot(host.x - x, host.y - y);
    if (d >= gap) continue;
    const top = hostTop(host);
    if (top) {
      gap = d;
      best = top;
    }
  }
  return best;
}
