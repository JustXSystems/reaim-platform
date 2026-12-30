import { isRoom } from "./catalog";
import { roomArea } from "./roomShape";
import type { DoorSide, LayoutDoc, WallKind } from "./types";

const DOOR: Record<DoorSide, string> = { n: "top", s: "bottom", e: "right", w: "left" };

export type VerifyRoom = {
  id: string;
  name: string;
  width: number;
  depth: number;
  area: number;
  wall: WallKind;
  door: string;
};

export type VerifyReport = {
  width: number;
  depth: number;
  rooms: VerifyRoom[];
  doors: number;
  walls: number;
};

export function planVerifyReport(doc: LayoutDoc, walls = 0): VerifyReport {
  const rooms = doc.ents.filter(isRoom).map((room) => ({
    id: room.id,
    name: room.name || "Room",
    width: room.w,
    depth: room.d,
    area: roomArea(room),
    wall: room.wall || "solid",
    door: room.wall === "open" ? "open zone" : `door ${DOOR[room.door || "s"]}`,
  }));
  const enclosed = rooms.filter((room) => room.wall !== "open").length;
  return {
    width: doc.W,
    depth: doc.D,
    rooms,
    doors: enclosed,
    walls: walls || enclosed,
  };
}
