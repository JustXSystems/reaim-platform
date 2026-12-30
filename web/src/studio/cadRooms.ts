import { scaleCadModel, type CadModel } from "./cadModel";
import { buildShell } from "./cadShell";
import { nextEntityId } from "./ids";
import { fitRoomToPoly } from "./roomShape";
import { moveShell, type Shell, type ShellRoom } from "./shell";
import type { DoorSide, Entity, RoomKind } from "./types";

const OPEN = /cafe|dining|canteen|lobby|reception|recreation|lounge|waiting|corridor|passage|open|workspace/i;

function doorSide(room: ShellRoom, shell: Shell): DoorSide {
  const near = shell.doors
    .map((door) => ({ door, gap: Math.hypot(door.at[0] - room.at[0], door.at[1] - room.at[1]) }))
    .sort((left, right) => left.gap - right.gap)[0]?.door;
  if (!near) return "s";
  const [dx, dy] = [near.at[0] - room.at[0], near.at[1] - room.at[1]];
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "e" : "w";
  return dy > 0 ? "s" : "n";
}

/** The rooms of a structure as editable objects. Lifts and shafts stay part of the building. */
export function roomsFromShell(shell: Shell): Entity[] {
  return shell.rooms
    .filter((room) => room.kind !== "lift" && room.kind !== "shaft" && room.kind !== "ramp")
    .map((room) => {
      const entity: Entity = {
        id: nextEntityId(),
        k: room.kind as RoomKind,
        x: 0,
        y: 0,
        r: 0,
        poly: room.ring.map(([x, y]) => [x, y]),
        door: doorSide(room, shell),
        wall: OPEN.test(room.name) ? "open" : "solid",
        name: room.name,
      };
      return fitRoomToPoly(entity);
    });
}

/** The structure of a CAD drawing at the chosen plate size. */
export function shellFromCad(source: CadModel, W: number, D: number): Shell | null {
  const cad = scaleCadModel(source, W, D);
  if (cad.shell) return cad.shell;
  const built = buildShell(cad);
  return built ? moveShell(built.shell, built.x, built.y, W, D) : null;
}

export function roomsFromCad(source: CadModel, W: number, D: number) {
  const shell = shellFromCad(source, W, D);
  const entities = shell ? roomsFromShell(shell) : [];
  return { entities, rooms: entities.length, walls: shell ? shell.walls.length : 0, shell };
}
