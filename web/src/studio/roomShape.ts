import type { Entity, Rect } from "./types";

export type Ring = Array<[number, number]>;

export function polygonArea(poly: Ring) {
  if (poly.length < 3) return 0;
  let sum = 0;
  for (let index = 0; index < poly.length; index += 1) {
    const [x1, y1] = poly[index];
    const [x2, y2] = poly[(index + 1) % poly.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

export function polygonPerimeter(poly: Ring) {
  if (poly.length < 2) return 0;
  let sum = 0;
  for (let index = 0; index < poly.length; index += 1) {
    const [x1, y1] = poly[index];
    const [x2, y2] = poly[(index + 1) % poly.length];
    sum += Math.hypot(x2 - x1, y2 - y1);
  }
  return sum;
}

export function polygonBox(poly: Ring): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of poly) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), d: Math.max(0, y1 - y0) };
}

export function polygonCentroid(poly: Ring): [number, number] {
  if (poly.length < 3) {
    const box = polygonBox(poly);
    return [box.x + box.w / 2, box.y + box.d / 2];
  }
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let index = 0; index < poly.length; index += 1) {
    const [x1, y1] = poly[index];
    const [x2, y2] = poly[(index + 1) % poly.length];
    const cross = x1 * y2 - x2 * y1;
    area += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  if (Math.abs(area) < 1e-9) {
    const box = polygonBox(poly);
    return [box.x + box.w / 2, box.y + box.d / 2];
  }
  return [cx / (3 * area), cy / (3 * area)];
}

export function pointInPolygon(point: [number, number], poly: Ring, pad = 0) {
  const [px, py] = point;
  let inside = false;
  for (let index = 0, other = poly.length - 1; index < poly.length; other = index, index += 1) {
    const [x1, y1] = poly[index];
    const [x2, y2] = poly[other];
    const crosses = y1 > py !== y2 > py && px < ((x2 - x1) * (py - y1)) / (y2 - y1 + 1e-12) + x1;
    if (crosses) inside = !inside;
  }
  if (inside || pad <= 0) return inside;
  return poly.some(([x, y], index) => {
    const [x2, y2] = poly[(index + 1) % poly.length];
    const dx = x2 - x;
    const dy = y2 - y;
    const length = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - x) * dx + (py - y) * dy) / length));
    return Math.hypot(px - (x + t * dx), py - (y + t * dy)) <= pad;
  });
}

export function roomArea(room: Entity) {
  return room.poly && room.poly.length >= 3 ? polygonArea(room.poly) : (room.w || 0) * (room.d || 0);
}

export function roomContainsPoint(room: Entity, x: number, y: number, pad = 0) {
  if (room.poly && room.poly.length >= 3) return pointInPolygon([x, y], room.poly, pad);
  const box = { x: room.x - (room.w || 0) / 2, y: room.y - (room.d || 0) / 2, w: room.w || 0, d: room.d || 0 };
  return x >= box.x - pad && y >= box.y - pad && x <= box.x + box.w + pad && y <= box.y + box.d + pad;
}

export function roomContainsBox(room: Entity, box: Rect, pad = 0.02) {
  if (room.poly && room.poly.length >= 3) {
    const points: Array<[number, number]> = [
      [box.x + pad, box.y + pad],
      [box.x + box.w - pad, box.y + pad],
      [box.x + pad, box.y + box.d - pad],
      [box.x + box.w - pad, box.y + box.d - pad],
      [box.x + box.w / 2, box.y + box.d / 2],
    ];
    return points.every(([x, y]) => pointInPolygon([x, y], room.poly!, 0.04));
  }
  const host = { x: room.x - (room.w || 0) / 2, y: room.y - (room.d || 0) / 2, w: room.w || 0, d: room.d || 0 };
  return box.x >= host.x - pad && box.y >= host.y - pad && box.x + box.w <= host.x + host.w + pad && box.y + box.d <= host.y + host.d + pad;
}

export function fitRoomToPoly(room: Entity) {
  if (!room.poly || room.poly.length < 3) return room;
  const box = polygonBox(room.poly);
  room.w = Math.max(0.2, box.w);
  room.d = Math.max(0.2, box.d);
  room.x = box.x + box.w / 2;
  room.y = box.y + box.d / 2;
  return room;
}

export function moveRoomPoly(room: Entity, dx: number, dy: number) {
  if (!room.poly) return;
  room.poly = room.poly.map(([x, y]) => [x + dx, y + dy] as [number, number]);
}

export function resizeRoomPoly(room: Entity, width: number, depth: number) {
  if (!room.poly || room.poly.length < 3 || !room.w || !room.d) return;
  const box = polygonBox(room.poly);
  const sx = width / Math.max(box.w, 0.001);
  const sy = depth / Math.max(box.d, 0.001);
  room.poly = room.poly.map(([x, y]) => [box.x + (x - box.x) * sx, box.y + (y - box.y) * sy] as [number, number]);
  fitRoomToPoly(room);
}

export function closeRing(poly: Ring): Ring {
  if (poly.length < 2) return poly;
  const [x0, y0] = poly[0];
  const [x1, y1] = poly[poly.length - 1];
  return Math.hypot(x1 - x0, y1 - y0) < 1e-6 ? poly.slice(0, -1) : poly;
}
