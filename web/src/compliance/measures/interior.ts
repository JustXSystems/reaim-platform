import { isRoom } from "@/studio/catalog";
import { inside, rect, solidBox } from "@/studio/geometry";
import type { Highlight } from "../types";
import { cellAt, centre, INF, label, metres, polyline, trace, type Facts, type Room } from "../facts";
import { doorTargets, routeWidths } from "./egress";
import { param, round2, type Measure } from "./types";

/** Water closets needed for an office population split evenly between men and women. */
export function waterClosets(occupants: number, perMale = 25, perFemale = 15) {
  const half = Math.ceil(occupants / 2);
  return Math.ceil(half / perMale) + Math.ceil(half / perFemale);
}

export function isAccessibleToilet(room: { k: string; name?: string }) {
  return room.k === "wc" && /accessible|disabled|differently|\bewc\b/i.test(room.name ?? "");
}

const EWC_NAME = /\b(ewc|accessible(?:\s+wc)?|pwd|disabled)\b/i;
const WC_NAME = /\b(wc|w\.c\.|water closet)\b/i;
const BASIN_NAME = /\b(basins?|whb|wash basins?)\b/i;
const WASHROOM_NAME = /\b(washroom|toilet|restroom|wc)\b/i;

function labelledCount(text: string, kind: RegExp) {
  if (!kind.test(text)) return 0;
  const numbered = text.match(new RegExp(`(\\d+)\\s*${kind.source}|${kind.source}\\s*[x×:]?\\s*(\\d+)`, "i"));
  if (numbered) return Number(numbered[1] || numbered[2]);
  return 1;
}

function sanitationPeople(facts: Facts) {
  return facts.context.headcount && facts.context.headcount > 0 ? facts.context.headcount : facts.occupants;
}

/** Reads WC, EWC, and basin counts from confirmed values, drawing labels, and room names. */
export function fixtureCounts(facts: Facts) {
  const confirmed = facts.context.fixtures ?? {};
  let wc = 0;
  let ewc = 0;
  let basins = 0;
  let labelled = false;
  let washrooms = 0;
  for (const entity of facts.doc.ents) {
    const name = entity.name ?? "";
    if (!name) {
      if (entity.k === "wc") washrooms += 1;
      continue;
    }
    if (entity.k === "wc" || WASHROOM_NAME.test(name) || EWC_NAME.test(name)) washrooms += 1;
    if (EWC_NAME.test(name)) {
      ewc += labelledCount(name, EWC_NAME);
      labelled = true;
    } else if (WC_NAME.test(name)) {
      wc += labelledCount(name, WC_NAME);
      labelled = true;
    }
    if (BASIN_NAME.test(name)) {
      basins += labelledCount(name, BASIN_NAME);
      labelled = true;
    }
  }
  const value = {
    wc: confirmed.wc ?? wc,
    ewc: confirmed.ewc ?? ewc,
    basins: confirmed.basins ?? basins,
  };
  const confirmedAll = confirmed.wc !== undefined && confirmed.ewc !== undefined && confirmed.basins !== undefined;
  const known = confirmedAll || labelled || washrooms === 0;
  return { ...value, closets: value.wc + value.ewc, known, washrooms, confirmed: Boolean(confirmed.wc !== undefined || confirmed.ewc !== undefined || confirmed.basins !== undefined) };
}

function sanitaryMessage(kind: string, found: number, required: number, people: number) {
  if (found < required) return `${kind} shortfall: ${found} on the layout, ${required} required for ${people} people. Raise this with the developer.`;
  if (found > required) return `${kind} excess: ${found} on the layout, ${required} required for ${people} people.`;
  return `${kind} comply with NBC for ${people} people: ${found} provided, ${required} required.`;
}

const area = (room: Room) => room.w * room.d;
const shortSide = (room: Room) => Math.min(room.w, room.d);
const marks = (rooms: Room[]): Highlight[] => rooms.map((room) => ({ kind: "rect", rect: rect(room) }));
const names = (rooms: Room[]) => [...new Set(rooms.map(label))].slice(0, 4).join(", ");
const none = (message: string) => ({ status: "not_applicable" as const, message });

function minimum(rooms: Room[], read: (room: Room) => number, required: number, empty: string) {
  if (!rooms.length) return none(empty);
  const low = rooms.filter((room) => read(room) < required - 1e-6);
  return {
    value: round2(Math.min(...rooms.map(read))),
    entityIds: low.map((room) => room.id),
    geometry: marks(low),
    message: low.length ? `Below the minimum: ${names(low)}.` : undefined,
  };
}

const routeWidth: Measure = (facts, _rule, required) => {
  const targets = doorTargets(facts, required / 2);
  const routes = routeWidths(facts, required, targets.length ? targets : [{ id: "", x: facts.doc.W / 2, y: facts.doc.D / 2 }]);
  const narrow = routes.filter((route) => route.width < required - facts.grid.g);
  const worst = Math.min(...routes.map((route) => route.width));
  return {
    value: round2(narrow.length ? worst : Math.max(worst, required)),
    entityIds: narrow.map((route) => route.id).filter(Boolean),
    geometry: narrow.map((route): Highlight => ({ kind: "point", x: route.x, y: route.y, r: required / 2 })),
    message: narrow.length ? `${narrow.length} accessible ${narrow.length === 1 ? "route is" : "routes are"} narrower than required.` : undefined,
    assumed: facts.assumedExits,
  };
};

const doorWidth: Measure = (facts, _rule, required) => {
  if (!facts.doors.length) return none("This layout has no room doors.");
  const narrow = facts.doors.filter((door) => door.width < required - 1e-6);
  return {
    value: round2(Math.min(...facts.doors.map((door) => door.width))),
    entityIds: narrow.map((door) => door.room.id),
    geometry: narrow.map((door): Highlight => ({ kind: "point", x: door.x, y: door.y, r: 0.6 })),
    message: narrow.length ? `Narrow doors: ${names(narrow.map((door) => door.room))}.` : undefined,
  };
};

const doorSwing: Measure = (facts) => {
  const out = facts.doors.filter((door) => door.swing === "out" && !isAccessibleToilet(door.room));
  return {
    value: out.length,
    entityIds: out.map((door) => door.room.id),
    geometry: out.map((door): Highlight => ({ kind: "point", x: door.x, y: door.y, r: 0.6 })),
    message: out.length ? `Doors open outward: ${names(out.map((door) => door.room))}.` : undefined,
  };
};

/** Largest clear circle outside each room door. */
const turning: Measure = (facts, _rule, required) => {
  const { grid } = facts;
  const targets = doorTargets(facts, required / 2);
  if (!targets.length) return none("This layout has no room doors.");
  const reach = Math.ceil(1.5 / grid.g);
  const found = targets.map((target) => {
    const start = cellAt(grid, target.x, target.y);
    const si = start % grid.nx;
    const sj = (start - si) / grid.nx;
    let best = 0;
    let at = start;
    for (let dj = -reach; dj <= reach; dj += 1) {
      for (let di = -reach; di <= reach; di += 1) {
        const i = si + di;
        const j = sj + dj;
        if (i < 0 || j < 0 || i >= grid.nx || j >= grid.ny || di * di + dj * dj > reach * reach) continue;
        const c = j * grid.nx + i;
        if (grid.blocked[c] || grid.owner[c] >= 0 || grid.clear[c] <= best) continue;
        best = grid.clear[c];
        at = c;
      }
    }
    return { ...target, size: best * 2, at };
  });
  const tight = found.filter((item) => item.size < required - grid.g);
  const worst = Math.min(...found.map((item) => item.size));
  return {
    value: round2(tight.length ? worst : Math.max(worst, required)),
    entityIds: tight.map((item) => item.id),
    geometry: (tight.length ? tight : found.slice(0, 1)).map((item): Highlight => {
      const [x, y] = centre(grid, item.at);
      return { kind: "point", x, y, r: Math.max(0.3, item.size / 2) };
    }),
    message: tight.length ? `${tight.length} ${tight.length === 1 ? "door has" : "doors have"} no turning space nearby.` : undefined,
  };
};

/** The widest clear approach to each workstation. */
const facadeClearance: Measure = (facts, _rule, required) => {
  const enclosed = facts.rooms.filter((room) => room.wall !== "open").map(rect);
  const items = facts.doc.ents.filter((entity) => !isRoom(entity) && !enclosed.some((room) => inside(solidBox(entity), room, 0.05)));
  if (!items.length) return none("This layout has no open-floor furniture along the facade.");
  const gapOf = (entity: (typeof items)[number]) => {
    const box = rect(entity);
    return Math.min(box.x, box.y, facts.doc.W - box.x - box.w, facts.doc.D - box.y - box.d);
  };
  const tight = items.filter((entity) => gapOf(entity) < required - 1e-6);
  const worst = Math.min(...items.map(gapOf));
  return {
    value: round2(tight.length ? worst : Math.max(worst, required)),
    entityIds: tight.map((entity) => entity.id),
    geometry: tight.map((entity) => ({ kind: "rect", rect: rect(entity) })),
    message: tight.length ? `${tight.length} ${tight.length === 1 ? "item sits" : "items sit"} closer than ${required} m to the facade.` : undefined,
  };
};

const aisleWidth: Measure = (facts, _rule, required) => {
  const { grid, toExit } = facts;
  const desks = facts.doc.ents.filter((entity) => entity.k === "desk" || entity.k === "bench");
  if (!desks.length) return none("This layout has no workstations.");
  const routes = routeWidths(
    facts,
    required,
    desks.map((desk) => {
      const box = solidBox(desk);
      return { id: desk.id, x: box.x + box.w / 2, y: box.y + box.d / 2 };
    }),
  ).filter((route) => route.width === 0 || toExit[route.at] < INF);
  const narrow = routes.filter((route) => route.width < required - grid.g);
  const worst = Math.min(...routes.map((route) => route.width), required);
  return {
    value: round2(narrow.length ? worst : required),
    entityIds: narrow.map((route) => route.id),
    message: narrow.length ? `${narrow.length} ${narrow.length === 1 ? "workstation has" : "workstations have"} a narrow approach.` : undefined,
  };
};

function fits(room: Room, w: number, d: number) {
  const [a, b] = [Math.min(w, d), Math.max(w, d)];
  return shortSide(room) >= a - 0.01 && Math.max(room.w, room.d) >= b - 0.01;
}

const toiletSize: Measure = (facts, rule) => {
  const w = param(rule, "width", 2.2);
  const d = param(rule, "depth", 2.3);
  const toilets = facts.rooms.filter((room) => room.k === "wc");
  const named = toilets.filter(isAccessibleToilet);
  const candidates = named.length ? named : toilets;
  const good = candidates.find((room) => fits(room, w, d));
  const shown = good ?? candidates[0];
  return {
    value: good ? 1 : 0,
    entityIds: shown ? [shown.id] : [],
    geometry: shown ? marks([shown]) : [],
    message: good
      ? `${label(good)} is ${good.w.toFixed(2)} × ${good.d.toFixed(2)} m, meeting ${w} × ${d} m.`
      : shown
        ? `${label(shown)} is smaller than ${w} × ${d} m.`
        : `No accessible toilet of at least ${w} × ${d} m is on this floor.`,
  };
};

const closets: Measure = (facts, rule) => {
  const people = sanitationPeople(facts);
  const required = waterClosets(people, param(rule, "perMale", 25), param(rule, "perFemale", 15));
  const counts = fixtureCounts(facts);
  const toilets = facts.rooms.filter((room) => room.k === "wc");
  if (!counts.known) {
    return {
      status: "needs_input",
      missingInputs: ["fixtures"],
      entityIds: toilets.map((room) => room.id),
      geometry: marks(toilets),
      message: "Enter the confirmed WC and EWC counts from the uploaded washrooms.",
    };
  }
  return {
    value: counts.closets,
    required,
    entityIds: toilets.map((room) => room.id),
    geometry: marks(toilets),
    message: `${sanitaryMessage("Water closets", counts.closets, required, people)} Counted ${counts.wc} WC and ${counts.ewc} EWC.`,
  };
};

const fixtures: Measure = (facts, rule) => {
  const people = sanitationPeople(facts);
  const basin = Math.ceil(people / param(rule, "perBasin", 25));
  const water = Math.ceil(people / param(rule, "perWater", 100));
  const male = Math.ceil(people / 2);
  const urinals = male <= 6 ? 0 : male <= 20 ? 1 : male <= 45 ? 2 : male <= 70 ? 3 : male <= 100 ? 4 : 4 + Math.ceil((male - 100) / 50);
  const counts = fixtureCounts(facts);
  if (!counts.known && counts.basins === 0 && facts.context.fixtures?.basins === undefined) {
    return {
      status: "needs_input",
      missingInputs: ["fixtures"],
      message: `Enter the confirmed wash-basin count. NBC needs about ${basin} wash basins, ${urinals} urinals, and ${water} drinking water ${water === 1 ? "point" : "points"} for ${people} people.`,
    };
  }
  const found = counts.basins;
  return {
    value: found,
    required: basin,
    status: found < basin ? "fail" : "pass",
    message: `${sanitaryMessage("Wash basins", found, basin, people)} Also provide about ${urinals} urinals and ${water} drinking water ${water === 1 ? "point" : "points"}.`,
  };
};

const cabins = (facts: Facts) => facts.rooms.filter((room) => room.k === "cabin" || room.k === "focus");

const cabinArea: Measure = (facts, _rule, required) => minimum(cabins(facts), area, required, "This layout has no cabins.");
const cabinWidth: Measure = (facts, _rule, required) => minimum(cabins(facts), shortSide, required, "This layout has no cabins.");
const toiletRoomArea: Measure = (facts, _rule, required) => minimum(facts.rooms.filter((room) => room.k === "wc"), area, required, "This layout has no washroom.");
const pantryArea: Measure = (facts, rule, required) => {
  const pantries = facts.rooms.filter((room) => room.k === "pantry");
  const result = minimum(pantries, area, required, "This layout has no pantry.");
  if ("status" in result) return result;
  const width = param(rule, "width", 1.8);
  const narrow = pantries.filter((room) => shortSide(room) < width - 0.01);
  if (!narrow.length) return result;
  return { ...result, status: rule.severity === "mandatory" ? "fail" : "warning", entityIds: narrow.map((room) => room.id), geometry: marks(narrow), message: `${names(narrow)} is narrower than ${width} m.` };
};

const cabinExit: Measure = (facts, _rule, required) => {
  const { grid, toExit } = facts;
  const doors = facts.doors.filter((door) => door.room.k === "cabin");
  if (!doors.length) return none("This layout has no cabins.");
  const routes = doors.map((door) => {
    const cell = cellAt(grid, door.x + door.nx * 0.4, door.y + door.ny * 0.4);
    return { door, cell, length: toExit[cell] < INF ? metres(grid, toExit[cell]) : Infinity };
  });
  const worst = routes.reduce((a, b) => (b.length > a.length ? b : a));
  if (!Number.isFinite(worst.length)) return { status: "fail", entityIds: [worst.door.room.id], message: `${label(worst.door.room)} has no route to an exit.` };
  const far = routes.filter((route) => route.length > required);
  return {
    value: round2(worst.length),
    entityIds: far.map((route) => route.door.room.id),
    geometry: [{ kind: "path", points: polyline(grid, trace(grid, toExit, worst.cell)) }],
    assumed: facts.assumedExits,
  };
};

const ceiling: Measure = (facts) => ({ value: facts.context.ceilingHeight ?? 0 });

const compartment: Measure = (facts, rule, required) => {
  const count = Math.ceil(facts.area / required - 1e-9);
  const two = param(rule, "twoFrom", 750);
  if (count <= 1 && facts.area < two) return { value: round2(facts.area), message: `The ${round2(facts.area)} m² floor fits in one fire compartment.` };
  const needed = Math.max(count, facts.area >= two ? 2 : 1);
  return {
    status: "manual_review",
    value: round2(facts.area),
    geometry: [{ kind: "rect", rect: { x: 0, y: 0, w: facts.doc.W, d: facts.doc.D } }],
    message: `This ${round2(facts.area)} m² floor needs at least ${needed} fire compartments of up to ${required} m² each. Confirm the compartment walls with the fire consultant.`,
  };
};

export const interiorMeasures: Record<string, Measure> = {
  "access.routeWidth": routeWidth,
  "access.doorWidth": doorWidth,
  "access.doorSwing": doorSwing,
  "access.turning": turning,
  "access.aisleWidth": aisleWidth,
  "access.facadeClearance": facadeClearance,
  "access.toiletSize": toiletSize,
  "sanitation.closets": closets,
  "sanitation.fixtures": fixtures,
  "space.cabinArea": cabinArea,
  "space.cabinWidth": cabinWidth,
  "space.cabinExit": cabinExit,
  "space.toiletArea": toiletRoomArea,
  "space.pantryArea": pantryArea,
  "space.ceiling": ceiling,
  "fire.compartment": compartment,
};
