import { isRoom } from "./catalog";
import { roomArea } from "./roomShape";
import { shellRoomOf } from "./shell";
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
  /** Gross floor area, when the drawing carries its real outline. */
  gross?: number;
  /** What the reader could not settle, for the user to check. */
  issues: string[];
};

export function planVerifyReport(doc: LayoutDoc, walls = 0): VerifyReport {
  const rooms = doc.ents.filter(isRoom).map((room) => {
    const drawn = shellRoomOf(doc.shell, room);
    return {
      id: room.id,
      name: room.name || "Room",
      width: drawn?.size[0] ?? room.w,
      depth: drawn?.size[1] ?? room.d,
      area: drawn?.area ?? roomArea(room),
      wall: room.wall || "solid",
      door: room.wall === "open" ? "open zone" : `door ${DOOR[room.door || "s"]}`,
    };
  });
  const enclosed = rooms.filter((room) => room.wall !== "open").length;
  return {
    width: doc.W,
    depth: doc.D,
    rooms,
    doors: doc.shell ? doc.shell.doors.length : enclosed,
    walls: walls || enclosed,
    ...(doc.shell ? { gross: doc.shell.gross } : {}),
    issues: doc.shell?.issues ?? [],
  };
}
