import { clone, FURNITURE, isRoom, ROOMS } from "./catalog";
import { hit, inside, rect } from "./geometry";
import { nextEntityId } from "./ids";
import type { Brief, Entity, FurnitureKind, OptionId, Rect, RoomKind } from "./types";

type Room = Entity & { k: RoomKind; w: number; d: number };

const round2 = (value: number) => Math.round(value * 100) / 100;
const area = (room: Room) => room.w * room.d;

function itemBox(kind: FurnitureKind, x: number, y: number, rotation: number): Rect {
  const spec = FURNITURE[kind];
  const width = rotation & 1 ? spec.d : spec.w;
  const depth = rotation & 1 ? spec.w : spec.d;
  return { x: x - width / 2, y: y - depth / 2, w: width, d: depth };
}

function padded(box: Rect, pad: number): Rect {
  return { x: box.x + pad, y: box.y + pad, w: box.w - pad * 2, d: box.d - pad * 2 };
}

function nameRooms(rooms: Room[], W: number, D: number, brief: Brief, option: OptionId = "B") {
  const used = new Set<string>();
  const assign = (room: Room, kind: RoomKind, name: string) => {
    room.k = kind;
    room.name = name;
    room.wall = ROOMS[kind].wall;
    used.add(room.id);
  };
  const unused = () => rooms.filter((room) => !used.has(room.id));

  let meetings = 0;
  let cabins = 0;
  const meetNeed = brief.meet + (option === "C" ? 1 : 0);
  const cabinNeed = option === "A" ? Math.max(0, brief.cab - 1) : brief.cab;
  const top = rooms.filter((room) => room.y < D * 0.42).sort((left, right) => left.x - right.x);
  for (const room of top) {
    if (meetings < meetNeed && room.w >= 3.4 && area(room) >= 10) {
      meetings += 1;
      assign(room, meetings === 1 && option === "C" && area(room) >= 18 ? "board" : "meeting", meetings === 1 && option === "C" && area(room) >= 18 ? "Boardroom" : `Meeting ${meetings}`);
    } else if (cabins < cabinNeed && room.w >= 2.2 && area(room) >= 7) {
      cabins += 1;
      assign(room, "cabin", `Cabin ${cabins}`);
    }
  }

  for (const room of unused().sort((left, right) => area(right) - area(left))) {
    if (meetings < meetNeed && area(room) >= 12 && Math.min(room.w, room.d) >= 3.2) {
      meetings += 1;
      assign(room, "meeting", `Meeting ${meetings}`);
    } else if (option === "C" && area(room) >= 8 && area(room) <= 16) {
      assign(room, "focus", "Focus room");
    } else if (cabins < cabinNeed && area(room) >= 8 && area(room) <= 22) {
      cabins += 1;
      assign(room, "cabin", `Cabin ${cabins}`);
    }
  }

  const bottom = unused()
    .filter((room) => room.y > D * 0.55)
    .sort((left, right) => left.x - right.x);
  if (bottom[0]) assign(bottom[0], "pantry", "Pantry");
  if (bottom.length > 1) assign(bottom[bottom.length - 1], "lounge", "Lounge");
  const reception = unused()
    .filter((room) => room.y > D * 0.5)
    .sort((left, right) => Math.abs(left.x - W / 2) - Math.abs(right.x - W / 2))[0];
  if (reception) assign(reception, "reception", "Reception");

  let open = 0;
  let store = 0;
  for (const room of unused().sort((left, right) => area(right) - area(left))) {
    if (area(room) >= 24) {
      open += 1;
      assign(room, "other", open === 1 ? "Open workspace" : `Open workspace ${open}`);
      room.wall = "open";
    } else {
      store += 1;
      assign(room, "other", store === 1 ? "Store" : `Store ${store}`);
    }
  }
}

export function nameAndFurnish(entities: Entity[], W: number, D: number, brief: Brief, option: OptionId = "B") {
  const next = clone(entities);
  const rooms = next.filter(isRoom);
  nameRooms(rooms, W, D, brief, option);

  const furniture = next.filter((entity) => !isRoom(entity));
  const occupied = furniture.map((entity) => rect(entity));
  const placed: Entity[] = [];

  const tryPlace = (kind: FurnitureKind, x: number, y: number, rotation: number, room: Room) => {
    const box = itemBox(kind, x, y, rotation);
    if (!inside(box, padded(rect(room), 0.12), 0.02)) return false;
    if (occupied.some((other) => hit(box, other, 0.08))) return false;
    const entity: Entity = { id: nextEntityId(), k: kind, x: round2(x), y: round2(y), r: rotation };
    placed.push(entity);
    occupied.push(box);
    return true;
  };

  const placeCenter = (room: Room, kind: FurnitureKind, rotation = 0) => tryPlace(kind, room.x, room.y, rotation, room);

  let desks = next.filter((entity) => entity.k === "desk").length;
  let booths = next.filter((entity) => entity.k === "booth").length;

  for (const room of rooms) {
    if (room.k === "meeting") {
      if (!placeCenter(room, room.w >= 3.8 && room.d >= 2.8 ? "meet8" : "meet4")) placeCenter(room, "meet4");
      tryPlace("plant", room.x - room.w / 2 + 0.45, room.y - room.d / 2 + 0.45, 0, room);
    } else if (room.k === "cabin") {
      if (!placeCenter(room, "exec")) tryPlace("exec", room.x, room.y + 0.1, 0, room);
      tryPlace("plant", room.x + room.w / 2 - 0.45, room.y - room.d / 2 + 0.45, 0, room);
    } else if (room.k === "pantry") {
      tryPlace("counter", room.x, room.y + room.d / 2 - 0.5, 0, room);
      const tables = room.w > 5 ? 2 : 1;
      for (let index = 0; index < tables; index += 1) {
        tryPlace("cafe", room.x - room.w / 2 + ((index + 0.5) * room.w) / tables, room.y - 0.2, 0, room);
      }
    } else if (room.k === "reception") {
      tryPlace("recep", room.x, room.y - 0.2, 0, room);
      if (room.w > 6) tryPlace("sofa", room.x - room.w / 2 + 1.2, room.y + room.d / 2 - 1.1, 1, room);
      tryPlace("plant", room.x + room.w / 2 - 0.5, room.y + room.d / 2 - 0.5, 0, room);
    } else if (room.k === "lounge") {
      tryPlace("sofa", room.x, room.y + room.d / 2 - 0.7, 0, room);
      tryPlace("coffee", room.x, room.y, 0, room);
      tryPlace("arm", room.x - 0.9, room.y - room.d / 2 + 1.1, 2, room);
      tryPlace("arm", room.x + 0.9, room.y - room.d / 2 + 1.1, 2, room);
      tryPlace("plant", room.x + room.w / 2 - 0.5, room.y + room.d / 2 - 0.5, 0, room);
    } else if (room.name?.startsWith("Open workspace")) {
      const left = rect(room).x + 1.1;
      const right = rect(room).x + room.w - 1.1;
      const top = rect(room).y + 1.2;
      const bottom = rect(room).y + room.d - 1.2;
      const row = option === "C" ? 2.5 : option === "A" ? 1.9 : 2.1;
      const pitch = option === "C" ? 1.7 : option === "A" ? 1.4 : 1.5;
      if (option === "A") {
        for (let y = top; y <= bottom && desks + 4 <= brief.ws; y += 3.3) {
          for (let x = left + 1.6; x <= right - 1.6 && desks + 4 <= brief.ws; x += 5.8) {
            if (tryPlace("bench", x, y, 0, room)) desks += 4;
          }
        }
      }
      for (let y = top; y <= bottom && desks < brief.ws; y += row) {
        for (let x = left; x <= right && desks < brief.ws; x += pitch) {
          const rotation = Math.round((y - top) / row) % 2 === 0 ? 2 : 0;
          if (tryPlace("desk", x, y, rotation, room)) desks += 1;
        }
      }
      if (option !== "A") tryPlace(option === "C" ? "huddle" : "high", room.x, room.y, 0, room);
      if (booths < brief.booth) {
        if (tryPlace("booth", rect(room).x + 0.8, rect(room).y + room.d - 0.8, 0, room)) booths += 1;
      }
    }
  }

  if (desks < brief.ws) {
    const openFloor: Room = {
      id: "floor",
      k: "other",
      x: W / 2,
      y: D / 2,
      r: 0,
      w: W,
      d: D,
      name: "Open workspace",
      wall: "open",
    };
    const row = option === "C" ? 2.5 : option === "A" ? 1.9 : 2.1;
    const pitch = option === "C" ? 1.7 : option === "A" ? 1.4 : 1.5;
    for (let y = 5.2; y <= D - 5.2 && desks < brief.ws; y += row) {
      for (let x = 1.4; x <= W - 1.4 && desks < brief.ws; x += pitch) {
        const insideRoom = rooms.some((room) => {
          const box = rect(room);
          return x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.d && room.wall !== "open";
        });
        if (insideRoom) continue;
        const rotation = Math.round((y - 5.2) / 2.1) % 2 === 0 ? 2 : 0;
        if (tryPlace("desk", x, y, rotation, openFloor)) desks += 1;
      }
    }
  }

  return {
    entities: [...rooms, ...furniture, ...placed],
    rooms: rooms.length,
    furniture: placed.length,
    desks,
  };
}
