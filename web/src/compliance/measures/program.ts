import { rect } from "@/studio/geometry";
import type { Facts, Room } from "../facts";
import { label, metres, polyline, trace } from "../facts";
import { farthestCell, routeWidths } from "./egress";
import { param, round2, type Measure } from "./types";

const area = (room: Room) => room.w * room.d;
const marks = (rooms: Room[]) => rooms.map((room) => ({ kind: "rect" as const, rect: rect(room) }));

function roomsOf(facts: Facts, kinds: string[]) {
  return facts.rooms.filter((room) => kinds.includes(room.k));
}

function programRoom(facts: Facts, kinds: string[], required: number, empty: string, missing: "fail" | "warning") {
  const rooms = roomsOf(facts, kinds);
  if (!rooms.length) return { status: missing, message: empty, value: 0 };
  const low = rooms.filter((room) => area(room) < required - 1e-6);
  return {
    value: round2(Math.min(...rooms.map(area))),
    entityIds: low.map((room) => room.id),
    geometry: marks(low.length ? low : rooms),
    message: low.length ? `${low.map(label).slice(0, 3).join(", ")} is smaller than ${required} m².` : `${rooms.map(label).slice(0, 3).join(", ")} meets the ${required} m² program.`,
    status: low.length ? missing : ("pass" as const),
  };
}

const washrooms: Measure = (facts) => {
  const men = facts.rooms.filter((room) => room.k === "menwc");
  const women = facts.rooms.filter((room) => room.k === "womenwc");
  const shared = facts.rooms.filter((room) => room.k === "wc");
  if (men.length && women.length) {
    return { value: men.length + women.length, geometry: marks([...men, ...women]), message: "Men's and women's washrooms are both on the floor." };
  }
  if (shared.length >= 2) {
    return { value: shared.length, geometry: marks(shared), message: "Separate washrooms are labelled on the drawing." };
  }
  const found = [...men, ...women, ...shared];
  return {
    status: "fail",
    value: found.length,
    entityIds: found.map((room) => room.id),
    geometry: marks(found),
    message: "This floor needs a men's washroom and a women's washroom, or shared toilets in the building core.",
  };
};

const lobby: Measure = (facts, _rule, required) => programRoom(facts, ["lobby"], required, "This floor has no lift lobby.", "warning");
const stair: Measure = (facts, _rule, required) => {
  const rooms = facts.rooms.filter((room) => room.k === "staircase" || /stair/i.test(room.name ?? ""));
  if (!rooms.length) return { status: "warning", value: 0, message: "This floor has no tenant stairwell. Mark the stair cores if the building provides them." };
  const low = rooms.filter((room) => area(room) < required - 1e-6);
  return {
    value: round2(Math.min(...rooms.map(area))),
    entityIds: low.map((room) => room.id),
    geometry: marks(low.length ? low : rooms),
    message: low.length ? `${low.map(label).slice(0, 3).join(", ")} is smaller than ${required} m².` : `${rooms.map(label).slice(0, 3).join(", ")} is on the floor.`,
    status: low.length ? "warning" : "pass",
  };
};
const sitout: Measure = (facts, _rule, required) => programRoom(facts, ["sitout"], required, "This floor has no sit-out.", "warning");

const freeSpace: Measure = (facts, rule, required) => {
  const { grid } = facts;
  let free = 0;
  let tight = 0;
  const marksOut: Array<{ kind: "rect"; rect: { x: number; y: number; w: number; d: number } }> = [];
  const need = param(rule, "clearance", 0.6);
  for (let j = 0; j < grid.ny; j += 1) {
    for (let i = 0; i < grid.nx; i += 1) {
      const cell = j * grid.nx + i;
      if (grid.blocked[cell]) continue;
      free += 1;
      if (grid.clear[cell] + 1e-6 < need) {
        tight += 1;
        if (marksOut.length < 24) marksOut.push({ kind: "rect", rect: { x: i * grid.g, y: j * grid.g, w: grid.g, d: grid.g } });
      }
    }
  }
  const total = Math.max(1, grid.nx * grid.ny);
  const share = free / total;
  return {
    value: round2(share),
    geometry: marksOut,
    message: `${Math.round(share * 100)}% of the floor is free walking space. ${tight} cells are tighter than ${need} m.`,
    status: share + 1e-6 < required ? "warning" : "pass",
  };
};

const walking: Measure = (facts, _rule, required) => {
  const far = farthestCell(facts);
  if (far < 0) return { status: "fail", message: "No walking path reaches an exit." };
  const path = trace(facts.grid, facts.toExit, far);
  const targets = facts.doors.length ? facts.doors.map((door) => ({ id: door.room.id, x: door.x + door.nx * 0.4, y: door.y + door.ny * 0.4 })) : [{ id: "", x: facts.doc.W / 2, y: facts.doc.D / 2 }];
  const width = Math.min(...routeWidths(facts, required, targets).map((route) => route.width));
  const points = polyline(facts.grid, path);
  return {
    value: round2(width),
    geometry: [{ kind: "path", points }],
    message: `The longest walk is ${round2(metres(facts.grid, facts.toExit[far]))} m, with a clear width of ${round2(width)} m.`,
    status: width + facts.grid.g < required ? "fail" : "pass",
    assumed: facts.assumedExits,
  };
};

export const programMeasures: Record<string, Measure> = {
  "space.washroomProgram": washrooms,
  "space.lobbyArea": lobby,
  "space.stairRoom": stair,
  "space.sitoutArea": sitout,
  "space.freeArea": freeSpace,
  "access.walkingClearance": walking,
};
