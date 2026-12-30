import { isRoom } from "./catalog";
import { entityName } from "./geometry";
import { roomArea } from "./roomShape";
import { floorArea, shellRoomOf } from "./shell";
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
    area: floorArea(doc),
    rooms: doc.ents.filter(isRoom).map((room) => {
      const drawn = shellRoomOf(doc.shell, room);
      return { id: room.id, name: entityName(room), width: drawn?.size[0] ?? room.w, depth: drawn?.size[1] ?? room.d, area: drawn?.area ?? roomArea(room) };
    }),
    longestWalk: stats.W.max,
    routed: stats.W.routes.length,
    blocked: stats.W.cut.length,
  };
}
