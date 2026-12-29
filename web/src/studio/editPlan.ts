import { clone, isRoom } from "./catalog";
import { carried, followHost, settleMount } from "./mounts";
import type { LayoutDoc } from "./types";

export function swapFurniture(doc: LayoutDoc, firstId: string, secondId: string): LayoutDoc | null {
  if (!firstId || !secondId || firstId === secondId) return null;
  const first = doc.ents.find((item) => item.id === firstId);
  const second = doc.ents.find((item) => item.id === secondId);
  if (!first || !second || isRoom(first) || isRoom(second)) return null;
  if (carried(doc, first).includes(second) || carried(doc, second).includes(first)) return null;
  const next = clone(doc);
  const left = next.ents.find((item) => item.id === firstId)!;
  const right = next.ents.find((item) => item.id === secondId)!;
  const place = { x: left.x, y: left.y, r: left.r };
  left.x = right.x;
  left.y = right.y;
  left.r = right.r;
  right.x = place.x;
  right.y = place.y;
  right.r = place.r;
  followHost(next, first);
  followHost(next, second);
  for (const item of [left, right]) settleMount(next, item, 0);
  return next;
}
