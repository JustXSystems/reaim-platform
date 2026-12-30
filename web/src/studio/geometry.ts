import { furnitureSpec, isRoom, ROOMS } from "./catalog";
import type { Ring } from "./roomShape";
import type { Entity, Rect } from "./types";

/** Rotation in quarter turns, from 0 up to 4. Fractions are allowed, so 0.5 is 45 degrees. */
export const spin = (q: number) => {
  const r = Math.round((((q % 4) + 4) % 4) * 1e4) / 1e4;
  return r === 4 ? 0 : r;
};

/** Turns a point clockwise on the plan. Quarter turns stay exact. */
export function turn(x: number, y: number, q: number): [number, number] {
  const r = spin(q);
  if (Number.isInteger(r)) return ([[x, y], [-y, x], [-x, -y], [y, -x]] as [number, number][])[r];
  const [cos, sin] = [Math.cos((r * Math.PI) / 2), Math.sin((r * Math.PI) / 2)];
  return [x * cos - y * sin, x * sin + y * cos];
}

/** Width and depth of the upright box around a turned one. */
export function spread(w: number, d: number, q: number): [number, number] {
  const r = spin(q);
  if (Number.isInteger(r)) return r % 2 ? [d, w] : [w, d];
  const [cos, sin] = [Math.abs(Math.cos((r * Math.PI) / 2)), Math.abs(Math.sin((r * Math.PI) / 2))];
  return [w * cos + d * sin, w * sin + d * cos];
}

/** A turned box around (x, y), shifted by (cx, cy) along its own axes. */
export const boxRing = (x: number, y: number, w: number, d: number, r: number, cx = 0, cy = 0): Ring =>
  ([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]] as Ring).map(([px, py]) => {
    const [u, v] = turn(cx + px, cy + py, r);
    return [x + u, y + v];
  });

/** The true outline of an item or room on the plan. */
export function footprint(entity: Entity, pad = 0): Ring {
  if (isRoom(entity)) return entity.poly && entity.poly.length >= 3 ? entity.poly : boxRing(entity.x, entity.y, entity.w + pad * 2, entity.d + pad * 2, 0);
  const spec = furnitureSpec(entity);
  return boxRing(entity.x, entity.y, (entity.len || spec.w) + pad * 2, (entity.dep || spec.d) + pad * 2, entity.r);
}

/** The outline of the part of an item that blocks the way. */
export function solidRing(entity: Entity): Ring {
  const [sx, sy, sw, sd] = furnitureSpec(entity).solid;
  return boxRing(entity.x, entity.y, entity.len || sw, sd, entity.r, sx, sy);
}

export const ringText = (ring: Ring) => ring.map(([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`).join(" ");

export function rect(entity: Entity): Rect {
  if (isRoom(entity)) {
    return { x: entity.x - entity.w / 2, y: entity.y - entity.d / 2, w: entity.w, d: entity.d };
  }
  const spec = furnitureSpec(entity);
  const depth = entity.dep || spec.d;
  const [w, d] = spread(entity.len || spec.w, depth, entity.r);
  return { x: entity.x - w / 2, y: entity.y - d / 2, w, d };
}

/** Scale applied to the parts of a stretched item. Imported partitions scale from a 2.4 m module. */
export function stretchOf(entity: Entity): [number, number] {
  const spec = furnitureSpec(entity);
  const sx = entity.len ? entity.len / (spec.stretch ? spec.w : 2.4) : 1;
  return [sx, entity.dep ? entity.dep / spec.d : 1];
}

export function hit(a: Rect, b: Rect, t = 0.02) {
  return a.x < b.x + b.w - t && b.x < a.x + a.w - t && a.y < b.y + b.d - t && b.y < a.y + a.d - t;
}

export function inside(a: Rect, b: Rect, t = 0.02) {
  return a.x >= b.x - t && a.y >= b.y - t && a.x + a.w <= b.x + b.w + t && a.y + a.d <= b.y + b.d + t;
}

export function solidBox(entity: Entity): Rect {
  const spec = furnitureSpec(entity);
  const [sx, sy, sw, sd] = spec.solid;
  const [x, y] = turn(sx, sy, entity.r);
  const length = entity.len || sw;
  const [w, d] = spread(length, sd, entity.r);
  return { x: entity.x + x - w / 2, y: entity.y + y - d / 2, w, d };
}

/** Centre of a room door. `h` is 1 on a wall that runs mostly left to right, and `tilt` is how far that wall leans, in radians. */
export function doorAt(entity: Entity): { x: number; y: number; h: number; tilt: number } {
  const box = rect(entity);
  if (entity.poly && entity.poly.length >= 3) return doorOnRing(entity, entity.poly, box);
  if (entity.door === "s" || entity.door === "n") {
    return { x: box.x + box.w * (entity.dp ?? 0.8), y: entity.door === "s" ? box.y + box.d : box.y, h: 1, tilt: 0 };
  }
  return { x: entity.door === "e" ? box.x + box.w : box.x, y: box.y + box.d * (entity.dp ?? 0.8), h: 0, tilt: 0 };
}

/** Puts the door of a room with a free shape on the wall that faces its side. */
function doorOnRing(entity: Entity, ring: Ring, box: Rect) {
  const upright = entity.door === "s" || entity.door === "n";
  const far = entity.door === "s" || entity.door === "e";
  const [low, size] = upright ? [box.x, box.w] : [box.y, box.d];
  const along = Math.min(low + size * 0.98, Math.max(low + size * 0.02, low + size * (entity.dp ?? 0.8)));
  let at = far ? -Infinity : Infinity;
  let slope = 0;
  ring.forEach((a, index) => {
    const b = ring[(index + 1) % ring.length];
    const [p, q] = upright ? [a, b] : [[a[1], a[0]], [b[1], b[0]]];
    if (p[0] > along === q[0] > along) return;
    const value = p[1] + ((q[1] - p[1]) * (along - p[0])) / (q[0] - p[0]);
    if (far ? value <= at : value >= at) return;
    at = value;
    slope = Math.atan((q[1] - p[1]) / (q[0] - p[0]));
  });
  if (!Number.isFinite(at)) at = upright ? (far ? box.y + box.d : box.y) : far ? box.x + box.w : box.x;
  return upright ? { x: along, y: at, h: 1, tilt: slope } : { x: at, y: along, h: 0, tilt: -slope };
}

export function entityName(entity: Entity) {
  if (entity.name) return entity.name;
  if (isRoom(entity)) return ROOMS[entity.k].n;
  return furnitureSpec(entity).n;
}
