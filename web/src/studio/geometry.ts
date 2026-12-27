import { furnitureSpec, isRoom, ROOMS } from "./catalog";
import type { Entity, Rect } from "./types";

export function turn(x: number, y: number, q: number): [number, number] {
  return ([[x, y], [-y, x], [-x, -y], [y, -x]] as [number, number][])[q & 3];
}

export function rect(entity: Entity): Rect {
  if (isRoom(entity)) {
    return { x: entity.x - entity.w / 2, y: entity.y - entity.d / 2, w: entity.w, d: entity.d };
  }
  const spec = furnitureSpec(entity);
  const w = entity.r & 1 ? spec.d : entity.len || spec.w;
  const d = entity.r & 1 ? entity.len || spec.w : spec.d;
  return { x: entity.x - w / 2, y: entity.y - d / 2, w, d };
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
  const w = entity.r & 1 ? sd : length;
  const d = entity.r & 1 ? length : sd;
  return { x: entity.x + x - w / 2, y: entity.y + y - d / 2, w, d };
}

export function doorAt(entity: Entity) {
  const box = rect(entity);
  if (entity.door === "s" || entity.door === "n") {
    return { x: box.x + box.w * (entity.dp ?? 0.8), y: entity.door === "s" ? box.y + box.d : box.y, h: 1 };
  }
  return { x: entity.door === "e" ? box.x + box.w : box.x, y: box.y + box.d * (entity.dp ?? 0.8), h: 0 };
}

export function entityName(entity: Entity) {
  if (entity.name) return entity.name;
  if (isRoom(entity)) return ROOMS[entity.k].n;
  return furnitureSpec(entity).n;
}
