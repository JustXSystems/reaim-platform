import { adjacencyRules, affinity, band, circ, facilityKit, facilityOn, stratBool, stratNum } from "@/knowledge/rules";
import { kbBool, kbChanged, kbNum } from "@/knowledge/runtime";
import { clone, FURNITURE, isRoom, ROOMS } from "./catalog";
import { doorAt, hit, inside, rect } from "./geometry";
import { roomArea, roomContainsBox } from "./roomShape";
import { nextEntityId } from "./ids";
import { architectFor } from "./architects";
import { architectProgram } from "./program";
import type { Brief, Entity, FurnitureKind, OptionId, Rect, RoomKind } from "./types";

type Room = Entity & { k: RoomKind; w: number; d: number };

const round2 = (value: number) => Math.round(value * 100) / 100;
const area = (room: Room) => roomArea(room);

function itemBox(kind: FurnitureKind, x: number, y: number, rotation: number): Rect {
  const spec = FURNITURE[kind];
  const width = rotation & 1 ? spec.d : spec.w;
  const depth = rotation & 1 ? spec.w : spec.d;
  return { x: x - width / 2, y: y - depth / 2, w: width, d: depth };
}

function padded(box: Rect, pad: number): Rect {
  return { x: box.x + pad, y: box.y + pad, w: box.w - pad * 2, d: box.d - pad * 2 };
}

function nameRooms(rooms: Room[], W: number, D: number, brief: Brief, option: OptionId = "B", variation = 0) {
  const used = new Set<string>();
  const flip = architectFor(option, variation).reverseBand;
  const assign = (room: Room, kind: RoomKind, name: string) => {
    if (kind !== "other" && !facilityOn(kind)) return;
    room.k = kind;
    room.name = name;
    room.wall = ROOMS[kind].wall;
    used.add(room.id);
  };
  for (const room of rooms) {
    if (room.name && !/^Room \d+$/.test(room.name)) used.add(room.id);
  }
  const drawingRooms = rooms.filter((room) => used.has(room.id)).map((room) => ({ id: room.id, k: room.k, name: room.name, wall: room.wall }));
  const unused = () => rooms.filter((room) => !used.has(room.id));
  const bySide = (left: Room, right: Room) => (flip ? right.x - left.x : left.x - right.x);
  const canMeet = (room: Room) => room.w >= 3.4 && room.d >= 3.1 && area(room) >= 10;
  const arrivalLine = band("arrival_line");
  const quietLine = band("quiet_line");
  const arrivalOf = () => unused().filter((room) => room.y > D * arrivalLine);
  const quietOf = () => unused().filter((room) => room.y < D * quietLine);
  const rules = kbBool("adjacency", "policy", "apply") ? adjacencyRules() : [];
  const strength = kbNum("adjacency", "policy", "strength");
  const pull = (room: Room, kind: RoomKind) =>
    strength *
    rooms.reduce((sum, other) => {
      if (!used.has(other.id) || other.id === room.id) return sum;
      const weight = affinity(rules, kind, other.k);
      if (!weight) return sum;
      const gap = Math.hypot(other.x - room.x, other.y - room.y);
      return sum + weight * Math.max(0, 1 - gap / 16);
    }, 0);
  const near = (kind: RoomKind) => (left: Room, right: Room) => pull(right, kind) - pull(left, kind) || bySide(left, right);

  const program = architectProgram(brief, { W, D, area: W * D }, option);
  let meetings = 0;
  let cabins = 0;
  let focuses = 0;
  const meetNeed = Math.max(brief.meet, program.meetings.length);
  const cabinNeed = program.cabins;
  const focusNeed = program.focus;
  const wantsBoard = program.meetings.some((item) => item.k === "board");

  const receptionPool = (arrivalOf().length ? arrivalOf() : unused().filter((room) => room.y >= D * (arrivalLine - 0.08))).sort(
    (left, right) => Math.abs(left.x - W / 2) - Math.abs(right.x - W / 2) || right.y - left.y,
  );
  if (receptionPool[0]) assign(receptionPool[0], "reception", "Reception");

  const assignMeeting = (room: Room) => {
    meetings += 1;
    const spec = program.meetings[meetings - 1];
    const board = Boolean(wantsBoard && spec?.k === "board" && area(room) >= 18);
    assign(room, board ? "board" : "meeting", board ? "Boardroom" : spec?.name || `Meeting ${meetings}`);
  };

  const meetingPool = [...arrivalOf(), ...unused().filter((room) => room.y >= D * quietLine && room.y <= D * arrivalLine)]
    .filter(canMeet)
    .sort((left, right) => (option === "C" ? area(right) - area(left) : near("meeting")(left, right)));
  if (meetingPool[0] && meetings < meetNeed) assignMeeting(meetingPool[0]);

  const social = arrivalOf().sort(near("pantry"));
  if (social[0] && area(social[0]) >= 10) assign(social[0], "pantry", "Pantry");
  const leftoverSocial = arrivalOf().sort(near("lounge"));
  if (leftoverSocial[0] && area(leftoverSocial[0]) >= 10) assign(leftoverSocial[0], "lounge", "Lounge");

  const leftoverMeetings = arrivalOf()
    .filter(canMeet)
    .sort((left, right) => (option === "C" ? area(right) - area(left) : near("meeting")(left, right)));
  for (const room of leftoverMeetings) {
    if (meetings >= meetNeed) break;
    assignMeeting(room);
  }

  for (const room of quietOf().sort(near("cabin"))) {
    if (meetings < meetNeed && canMeet(room) && cabins >= Math.min(1, cabinNeed)) {
      assignMeeting(room);
    } else if (cabins < cabinNeed && room.w >= 2.2 && area(room) >= 7) {
      cabins += 1;
      assign(room, "cabin", `Cabin ${cabins}`);
    } else if (focuses < focusNeed && area(room) >= 6) {
      focuses += 1;
      assign(room, "focus", focuses === 1 ? "Focus room" : `Focus room ${focuses}`);
    }
  }

  for (const room of unused().sort((left, right) => (flip ? area(left) - area(right) : area(right) - area(left)))) {
    if (meetings < meetNeed && canMeet(room) && area(room) >= 12) {
      assignMeeting(room);
    } else if (focuses < focusNeed && area(room) >= 8 && area(room) <= 16) {
      focuses += 1;
      assign(room, "focus", focuses === 1 ? "Focus room" : `Focus room ${focuses}`);
    } else if (cabins < cabinNeed && area(room) >= 8 && area(room) <= 22) {
      cabins += 1;
      assign(room, "cabin", `Cabin ${cabins}`);
    }
  }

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
  for (const kept of drawingRooms) {
    const room = rooms.find((item) => item.id === kept.id);
    if (!room) continue;
    room.k = kept.k;
    room.name = kept.name;
    room.wall = kept.wall;
  }
}

export function nameAndFurnish(entities: Entity[], W: number, D: number, brief: Brief, option: OptionId = "B", variation = 0) {
  const next = clone(entities);
  const rooms = next.filter(isRoom);
  const scheme = architectFor(option, variation);
  const flip = scheme.reverseBand || scheme.mirror;
  const program = architectProgram(brief, { W, D, area: W * D }, option);
  const furnishedBrief = { ...brief, ws: program.seats, booth: program.booths };
  nameRooms(rooms, W, D, brief, option, variation);

  const furniture = next.filter((entity) => !isRoom(entity));
  const occupied = furniture.map((entity) => rect(entity));
  const placed: Entity[] = [];
  const facade = Math.max(0.7, circ("wall_offset"));
  const enclosed = rooms.filter((room) => room.wall !== "open");

  const tryPlace = (kind: FurnitureKind, x: number, y: number, rotation: number, room: Room) => {
    const box = itemBox(kind, x, y, rotation);
    if (!roomContainsBox(room, box, circ("imported_room_offset"))) return false;
    if (!room.poly && !inside(box, padded(rect(room), circ("imported_room_offset")), 0.02)) return false;
    if (!enclosed.some((item) => inside(box, rect(item), 0.05)) && (box.x < facade || box.y < facade || box.x + box.w > W - facade || box.y + box.d > D - facade)) return false;
    if (occupied.some((other) => hit(box, other, 0.08))) return false;
    if (room.wall !== "open") {
      const door = doorAt(room);
      if (Math.hypot(x - door.x, y - door.y) < circ("imported_door")) return false;
    }
    if (furniture.some((entity) => (entity.k === "psolid" || entity.k === "pglass") && hit(box, rect(entity), 0.06))) return false;
    if (rooms.some((item) => item.id !== room.id && item.wall !== "open" && hit(box, rect(item), 0.04))) return false;
    const entity: Entity = { id: nextEntityId(), k: kind, x: round2(x), y: round2(y), r: rotation };
    placed.push(entity);
    occupied.push(box);
    return true;
  };

  const placeCenter = (room: Room, kind: FurnitureKind, rotation = 0) => {
    const nudge = (scheme.cluster - 5) * 0.06 + (flip ? 0.18 : 0);
    return tryPlace(kind, room.x + nudge, room.y - nudge, rotation, room) || tryPlace(kind, room.x, room.y, rotation, room);
  };
  const backWall = (room: Room) => {
    const box = rect(room);
    const shift = (flip ? -0.35 : 0.35) + (scheme.spineEast ? -0.12 : 0.12);
    if (room.door === "n") return { x: room.x + shift, y: box.y + box.d - 0.45, r: 2 };
    if (room.door === "s") return { x: room.x + shift, y: box.y + 0.45, r: 0 };
    if (room.door === "w") return { x: box.x + box.w - 0.45, y: room.y + shift, r: 1 };
    return { x: box.x + 0.45, y: room.y + shift, r: 3 };
  };
  const plantCorner = (room: Room) =>
    flip
      ? { x: room.x + room.w / 2 - 0.45, y: room.y + room.d / 2 - 0.45 }
      : { x: room.x - room.w / 2 + 0.45, y: room.y - room.d / 2 + 0.45 };

  const deskSeats = FURNITURE.desk.seats || 1;
  const benchSeats = FURNITURE.bench.seats || 4;
  let desks = next.filter((entity) => entity.k === "desk").length * deskSeats + next.filter((entity) => entity.k === "bench").length * benchSeats;
  let booths = next.filter((entity) => entity.k === "booth").length;
  const deskRow = Math.max(FURNITURE.desk.d, stratNum(option, "imported_row") + (FURNITURE.desk.d - 1.5)) + (scheme.cluster - 5) * 0.04;
  const deskPitch = stratNum(option, "imported_pitch") + (FURNITURE.desk.w - 1.4) + (scheme.gap - 1.3) * 0.08;
  const benches = stratBool(option, "benches");
  const benchW = FURNITURE.bench.w - 5.6;
  const benchD = (FURNITURE.bench.d - 1.5) * 2;

  for (const room of rooms) {
    const short = Math.min(room.w, room.d);
    const long = Math.max(room.w, room.d);
    if (room.k !== "other" && kbChanged("facilities", room.k, "kit")) {
      const box = rect(room);
      facilityKit(room.k).forEach((kind, index) => {
        if (index === 0 && placeCenter(room, kind)) return;
        const spec = FURNITURE[kind];
        for (let y = box.y + spec.d / 2 + 0.2; y <= box.y + box.d - spec.d / 2 - 0.2; y += 0.3) {
          for (let x = box.x + spec.w / 2 + 0.2; x <= box.x + box.w - spec.w / 2 - 0.2; x += 0.3) {
            if (tryPlace(kind, x, y, 0, room)) return;
          }
        }
      });
    } else if (room.k === "meeting" || room.k === "board") {
      const table = room.k === "board" || (long >= 4.6 && short >= 3.4) ? "meet8" : short >= 2.6 ? "meet4" : "huddle";
      if (!placeCenter(room, table) && !placeCenter(room, "meet4")) placeCenter(room, "huddle");
      const wall = backWall(room);
      if (long >= 3.4) tryPlace("display", wall.x, wall.y, wall.r, room);
      if (long >= 4.2) tryPlace("wboard", room.x + (room.w > room.d ? room.w / 2 - 0.2 : 0), room.y + (room.d >= room.w ? room.d / 2 - 0.2 : 0), room.w >= room.d ? 1 : 0, room);
      if (option !== "A" && short >= 3.6) {
        const plant = plantCorner(room);
        tryPlace("plant", plant.x, plant.y, 0, room);
      }
    } else if (room.k === "cabin") {
      if (short >= 2.6 && !placeCenter(room, "exec")) tryPlace("exec", room.x, room.y + 0.1, 0, room);
      else placeCenter(room, "desk");
      if (room.d >= 3.3 && room.w >= 3.1) tryPlace("credenza", room.x, rect(room).y + 0.4, 0, room);
      if (option !== "A") {
        const plant = plantCorner(room);
        tryPlace("plant", plant.x, plant.y, 0, room);
      }
    } else if (room.k === "pantry") {
      tryPlace("counter", room.x, room.y + room.d / 2 - 0.5, 2, room);
      if (room.w >= 3.6) tryPlace("fridge", rect(room).x + 0.5, room.y + room.d / 2 - 0.5, 2, room);
      if (room.w >= 4.2) tryPlace("water", rect(room).x + room.w - 0.4, room.y + room.d / 2 - 0.45, 2, room);
      if (room.w >= 5.6 && room.d >= 4) tryPlace("island", room.x, room.y, 0, room);
      if (area(room) >= 22) tryPlace("dining", room.x, room.y - 0.2, 0, room);
      else {
        const tables = room.w > 5 ? 2 : 1;
        for (let index = 0; index < tables; index += 1) {
          tryPlace("cafe", room.x - room.w / 2 + ((index + 0.5) * room.w) / tables, room.y - 0.15, 0, room);
        }
      }
    } else if (room.k === "reception") {
      tryPlace("recep", room.x, room.y - 0.15, 0, room);
      if (room.w > 5.4) tryPlace("sofa", room.x - room.w / 2 + 1.2, room.y + room.d / 2 - 1.05, 1, room);
      if (room.w > 7.2) tryPlace("arm", room.x + room.w / 2 - 1.1, room.y + 0.4, 1, room);
      tryPlace("plant", room.x + room.w / 2 - 0.5, room.y + room.d / 2 - 0.5, 0, room);
    } else if (room.k === "lounge") {
      tryPlace("sofa", room.x, room.y + room.d / 2 - 0.7, 0, room);
      tryPlace("coffee", room.x, room.y, 0, room);
      if (room.d > 3.3) {
        tryPlace("arm", room.x - 0.9, room.y - room.d / 2 + 1.05, 2, room);
        tryPlace("arm", room.x + 0.9, room.y - room.d / 2 + 1.05, 2, room);
      }
      if (room.w > 6.4) tryPlace("sofa", room.x, room.y - room.d / 2 + 0.7, 2, room);
      tryPlace("plant", room.x + room.w / 2 - 0.5, room.y + room.d / 2 - 0.5, 0, room);
    } else if (room.k === "focus") {
      placeCenter(room, short >= 2.4 ? "huddle" : "desk");
    } else if (room.k === "training") {
      for (let y = rect(room).y + 1.3; y <= rect(room).y + room.d - 1.3; y += 1.8) {
        for (let x = rect(room).x + 1.2; x <= rect(room).x + room.w - 1.2; x += 1.6) tryPlace("desk", x, y, 0, room);
      }
    } else if (room.k === "it") {
      tryPlace("rack", room.x, room.y, 0, room);
    } else if (room.k === "storeroom" || room.name?.startsWith("Store")) {
      tryPlace("store", room.x, room.y, 0, room);
      if (room.w >= 3.2) tryPlace("filing", room.x + 0.8, room.y, 0, room);
    } else if (room.name?.startsWith("Open workspace")) {
      const left = Math.max(rect(room).x + 1.1, facade + FURNITURE.desk.w / 2);
      const right = Math.min(rect(room).x + room.w - 1.1, W - facade - FURNITURE.desk.w / 2);
      const top = Math.max(rect(room).y + 1.2, facade + FURNITURE.desk.d / 2);
      const bottom = Math.min(rect(room).y + room.d - 1.2, D - facade - FURNITURE.desk.d / 2);
      const row = deskRow;
      const pitch = deskPitch;
      const ys = [];
      const xs = [];
      for (let y = top + (scheme.mirror ? 0.15 : 0); y <= bottom; y += row) ys.push(y);
      for (let x = left + (scheme.spineEast ? 0.18 : 0); x <= right; x += pitch) xs.push(x);
      if (flip) {
        ys.reverse();
        xs.reverse();
      }
      if (benches) {
        const benchY = [];
        const benchX = [];
        for (let y = top; y <= bottom; y += 3.3 + benchD) benchY.push(y);
        for (let x = left + 1.6; x <= right - 1.6; x += 5.8 + benchW) benchX.push(x);
        if (flip) {
          benchY.reverse();
          benchX.reverse();
        }
        for (const y of benchY) {
          for (const x of benchX) {
            if (desks + benchSeats > furnishedBrief.ws) break;
            if (tryPlace("bench", x, y, 0, room)) desks += benchSeats;
          }
        }
      }
      for (const y of ys) {
        for (const x of xs) {
          if (desks >= furnishedBrief.ws) break;
          const rotation = Math.round((y - top) / row) % 2 === 0 ? 2 : 0;
          if (tryPlace("desk", x, y, rotation, room)) desks += deskSeats;
        }
      }
      if (option !== "A") tryPlace(option === "C" ? "huddle" : "high", room.x, room.y + room.d / 2 - 1.3, 0, room);
      if (booths < furnishedBrief.booth) {
        if (tryPlace("booth", rect(room).x + 0.8, rect(room).y + room.d - 0.8, 0, room)) booths += 1;
      }
    }
  }

  if (desks < furnishedBrief.ws) {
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
    const row = deskRow;
    const pitch = deskPitch;
    const alongX = scheme.campusSplit === "cross" ? D >= W : W >= D;
    const ys = [];
    const xs = [];
    const halfY = (alongX ? FURNITURE.desk.d : FURNITURE.desk.w) / 2;
    const halfX = (alongX ? FURNITURE.desk.w : FURNITURE.desk.d) / 2;
    for (let y = facade + halfY + (scheme.mirror ? 0.16 : 0); y <= D - facade - halfY; y += alongX ? row : pitch) ys.push(y);
    for (let x = facade + halfX + (scheme.spineEast ? 0.14 : 0); x <= W - facade - halfX; x += alongX ? pitch : row) xs.push(x);
    if (flip) {
      ys.reverse();
      xs.reverse();
    }
    if (benches) {
      const benchY = [];
      const benchX = [];
      for (let y = Math.max(2.2, facade + FURNITURE.bench.d / 2); y <= D - Math.max(2.2, facade + FURNITURE.bench.d / 2); y += 3.3 + benchD) benchY.push(y);
      for (let x = Math.max(3.2, facade + FURNITURE.bench.w / 2); x <= W - Math.max(3.2, facade + FURNITURE.bench.w / 2); x += 6.0 + benchW) benchX.push(x);
      if (flip) {
        benchY.reverse();
        benchX.reverse();
      }
      for (const y of benchY) {
        for (const x of benchX) {
          if (desks + benchSeats > furnishedBrief.ws) break;
          const insideRoom = rooms.some((item) => {
            const box = rect(item);
            return x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.d && item.wall !== "open";
          });
          if (insideRoom) continue;
          if (tryPlace("bench", x, y, alongX ? 0 : 1, openFloor)) desks += benchSeats;
        }
      }
    }
    for (const y of ys) {
      for (const x of xs) {
        if (desks >= furnishedBrief.ws) break;
        const insideRoom = rooms.some((item) => {
          const box = rect(item);
          return x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.d && item.wall !== "open";
        });
        if (insideRoom) continue;
        const rotation = alongX ? (Math.round((y - 1.3) / row) % 2 === 0 ? 2 : 0) : Math.round((x - 1.2) / row) % 2 === 0 ? 1 : 3;
        if (tryPlace("desk", x, y, rotation, openFloor)) desks += deskSeats;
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
