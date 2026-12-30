import { isRoom } from "./catalog";
import { entityName } from "./geometry";
import { roomArea } from "./roomShape";
import type { LayoutDoc, Metrics } from "./types";

export type MeasureRoom = {
  id: string;
  name: string;
  width: number;
  depth: number;
  area: number;
};

export type MeasureReport = {
  width: number;
  depth: number;
  area: number;
  rooms: MeasureRoom[];
  longestWalk: number;
  routed: number;
  blocked: number;
};

export function measurePlan(doc: LayoutDoc, stats: Metrics): MeasureReport {
  return {
    width: doc.W,
    depth: doc.D,
    area: doc.W * doc.D,
    rooms: doc.ents.filter(isRoom).map((room) => ({
      id: room.id,
      name: entityName(room),
      width: room.w,
      depth: room.d,
      area: roomArea(room),
    })),
    longestWalk: stats.W.max,
    routed: stats.W.routes.length,
    blocked: stats.W.cut.length,
  };
}
