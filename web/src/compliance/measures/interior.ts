import { furnitureSpec, isRoom, onFloor } from "@/studio/catalog";
import { ACCESSIBLE_NAME, countFixtures, hasFixtures } from "@/studio/fixtures";
import { doorAt, footprint, inside, rect, solidBox } from "@/studio/geometry";
import { edgeDistance, orientedBox } from "@/studio/planGeometry";
import { roomArea, roomContainsPoint } from "@/studio/roomShape";
import type { LayoutDoc } from "@/studio/types";
import type { BuildingContext, Highlight } from "../types";
import { cellAt, centre, enclosedCell, INF, label, metres, polyline, trace, type Facts, type Room } from "../facts";
import { doorFloor, doorTargets, routeWidths } from "./egress";
import { param, round2, type Measure } from "./types";

/** Splits a headcount between women and men. With an even split both halves round up. */
export function genderSplit(people: number, femaleShare = 50) {
  if (femaleShare === 50) return { men: Math.ceil(people / 2), women: Math.ceil(people / 2) };
  const women = Math.round((people * femaleShare) / 100);
  return { men: people - women, women };
}

/** Water closets needed for an office population, by default split evenly between men and women. */
export function waterClosets(occupants: number, perMale = 25, perFemale = 15, femaleShare = 50) {
  const { men, women } = genderSplit(occupants, femaleShare);
  return Math.ceil(men / perMale) + Math.ceil(women / perFemale);
}

/** NBC 2016 Part 9 Table 1 urinals for a number of men. */
export function urinalsFor(men: number) {
  if (men <= 6) return 0;
  if (men <= 20) return 1;
  if (men <= 45) return 2;
  if (men <= 70) return 3;
  if (men <= 100) return 4;
  return 4 + Math.ceil((Math.min(men, 200) - 100) * 0.03 + Math.max(0, men - 200) * 0.025 - 1e-9);
}

export function isAccessibleToilet(room: { k: string; name?: string }) {
  return room.k === "accessible" || (room.k === "wc" && ACCESSIBLE_NAME.test(room.name ?? ""));
}

const washroomRoom = (room: { k: string }) => room.k === "wc" || room.k === "menwc" || room.k === "womenwc" || room.k === "accessible";

const WASHROOM_NAME = /\b(washroom|toilet|restroom)/i;

function sanitationPeople(facts: Facts) {
  return facts.context.headcount && facts.context.headcount > 0 ? facts.context.headcount : facts.occupants;
}

/** Reads WC, EWC, and basin counts from confirmed values, drawing labels, and room names. */
export function fixtureCounts(doc: LayoutDoc, context: BuildingContext) {
  const confirmed = context.fixtures ?? {};
  const drawn = context.drawn ?? {};
  const named = doc.ents.filter((entity) => {
    const name = entity.name ?? "";
    return washroomRoom(entity) || (isRoom(entity) && (entity.k === "other" || entity.k === "it") && (WASHROOM_NAME.test(name) || hasFixtures(name)));
  });
  const rooms = countFixtures(named.map((entity) => entity.name ?? ""));
  rooms.accessible += named.filter((entity) => isAccessibleToilet(entity) && !countFixtures([entity.name ?? ""]).accessible).length;
  const drawnClosets = (drawn.wc ?? 0) + (drawn.ewc ?? 0) > rooms.wc + rooms.ewc;
  const read = {
    wc: drawnClosets ? (drawn.wc ?? 0) : rooms.wc,
    ewc: drawnClosets ? (drawn.ewc ?? 0) : rooms.ewc,
    basins: Math.max(rooms.basins, drawn.basins ?? 0),
    accessible: Math.max(rooms.accessible, drawn.accessible ?? 0),
  };
  const wc = confirmed.wc ?? read.wc;
  const ewc = confirmed.ewc ?? read.ewc;
  const accessible = confirmed.accessible ?? read.accessible;
  return {
    wc,
    ewc,
    closets: wc + ewc + accessible,
    basins: confirmed.basins ?? read.basins,
    accessible,
    closetsKnown: confirmed.wc !== undefined || confirmed.ewc !== undefined || read.wc + read.ewc + read.accessible > 0,
    basinsKnown: confirmed.basins !== undefined || read.basins > 0,
    accessibleConfirmed: confirmed.accessible !== undefined,
    washrooms: named.length,
    confirmed: confirmed.wc !== undefined || confirmed.ewc !== undefined,
  };
}

function sanitaryMessage(kind: string, found: number, required: number, people: number) {
  if (found < required) return `${kind} shortfall: ${found} on the layout, ${required} required for ${people} people. Raise this with the developer.`;
  if (found > required) return `${kind} excess: ${found} on the layout, ${required} required for ${people} people.`;
  return `${kind} comply with NBC for ${people} people: ${found} provided, ${required} required.`;
}

const area = (room: Room) => roomArea(room);
/** Length and width of a room along its own direction. */
const sides = (room: Room): [number, number] => {
  if (!room.poly || room.poly.length < 3) return [Math.max(room.w, room.d), Math.min(room.w, room.d)];
  const box = orientedBox(room.poly);
  return [box.long, box.short];
};
const shortSide = (room: Room) => sides(room)[1];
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
    if (grid.drawn) {
      for (const c of doorFloor(facts, target.id, required / 2 + 1.5)) if (grid.clear[c] > best) [best, at] = [grid.clear[c], c];
      return { ...target, size: best * 2, at };
    }
    for (let dj = -reach; dj <= reach; dj += 1) {
      for (let di = -reach; di <= reach; di += 1) {
        const i = si + di;
        const j = sj + dj;
        if (i < 0 || j < 0 || i >= grid.nx || j >= grid.ny || di * di + dj * dj > reach * reach) continue;
        const c = j * grid.nx + i;
        if (grid.blocked[c] || enclosedCell(grid, c) || grid.clear[c] <= best) continue;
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

/** Fittings that belong against a wall, so the passage along the facade does not apply. */
export const WALL_BACKED = new Set<string>(["counter", "fridge", "water", "vending", "store", "tallcab", "racking", "bookshelf", "lockbank", "printer", "plant", "tallplant", "trough", "credenza", "sofa", "sofa2", "banquette", "benchseat", "recep", "recepsmall"]);

const facadeClearance: Measure = (facts, _rule, required) => {
  const { shell } = facts.doc;
  const enclosed = facts.rooms.filter((room) => room.wall !== "open").map(rect);
  const items = facts.doc.ents.filter((entity) => {
    if (!onFloor(entity) || furnitureSpec(entity)?.part) return false;
    if (shell) return !WALL_BACKED.has(entity.k) && !facts.rooms.some((room) => room.wall !== "open" && roomContainsPoint(room, entity.x, entity.y));
    const box = solidBox(entity);
    const x = box.x + box.w / 2;
    const y = box.y + box.d / 2;
    return !enclosed.some((room) => inside(box, room, 0.05) || (x > room.x && x < room.x + room.w && y > room.y && y < room.y + room.d));
  });
  if (!items.length) return none("This layout has no open-floor furniture along the facade.");
  const gapOf = (entity: (typeof items)[number]) => {
    if (shell) return Math.min(...footprint(entity).flatMap(([x, y]) => shell.outline.map((ring) => edgeDistance({ ring, holes: [] }, x, y))));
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

/** The widest clear approach to each workstation. */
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
  return shortSide(room) >= a - 0.01 && sides(room)[0] >= b - 0.01;
}

const toiletSize: Measure = (facts, rule) => {
  const w = param(rule, "width", 2.2);
  const d = param(rule, "depth", 2.3);
  const counts = fixtureCounts(facts.doc, facts.context);
  const toilets = facts.rooms.filter(washroomRoom);
  const named = toilets.filter(isAccessibleToilet);
  const ask = `Ask the developer for one accessible toilet of at least ${w} × ${d} m, then enter the confirmed count.`;
  if (counts.accessibleConfirmed) {
    return {
      value: counts.accessible,
      entityIds: named.map((room) => room.id),
      geometry: marks(named),
      message: counts.accessible ? `${counts.accessible} accessible ${counts.accessible === 1 ? "toilet" : "toilets"} confirmed.` : `No accessible toilet of at least ${w} × ${d} m is confirmed for this floor.`,
    };
  }
  if (named.length) {
    const good = named.find((room) => fits(room, w, d));
    const shown = good ?? named[0];
    return {
      value: good ? 1 : 0,
      entityIds: [shown.id],
      geometry: marks([shown]),
      message: good ? `${label(shown)} is ${sides(good)[0].toFixed(2)} × ${sides(good)[1].toFixed(2)} m, meeting ${w} × ${d} m.` : `${label(shown)} is smaller than ${w} × ${d} m.`,
    };
  }
  if (counts.accessible) return { value: counts.accessible, message: `The drawing labels an accessible toilet. Check that it is at least ${w} × ${d} m.` };
  const roomy = toilets.filter((room) => fits(room, w, d));
  if (toilets.length && !roomy.length) {
    return { value: 0, entityIds: toilets.map((room) => room.id), geometry: marks(toilets), message: `Every washroom on this floor is smaller than ${w} × ${d} m.` };
  }
  return {
    status: "needs_input",
    missingInputs: ["fixtures"],
    entityIds: roomy.map((room) => room.id),
    geometry: marks(roomy),
    message: `No accessible toilet is labelled. ${ask}`,
  };
};

const closets: Measure = (facts, rule) => {
  const people = sanitationPeople(facts);
  const perMale = param(rule, "perMale", 25);
  const perFemale = param(rule, "perFemale", 15);
  const share = facts.context.femaleShare ?? 50;
  const { men, women } = genderSplit(people, share);
  const required = waterClosets(people, perMale, perFemale, share);
  const split = `${Math.ceil(men / perMale)} for ${men} men and ${Math.ceil(women / perFemale)} for ${women} women.`;
  const counts = fixtureCounts(facts.doc, facts.context);
  const toilets = facts.rooms.filter(washroomRoom);
  if (!counts.closetsKnown) {
    return {
      status: "needs_input",
      required,
      missingInputs: ["fixtures"],
      entityIds: toilets.map((room) => room.id),
      geometry: marks(toilets),
      message: `NBC needs ${required} water closets for ${people} people: ${split} Upload a labelled drawing or enter the confirmed WC and EWC counts.`,
    };
  }
  const parts = [`${counts.wc} WC`, `${counts.ewc} EWC`];
  if (counts.accessible) parts.push(`${counts.accessible} accessible`);
  const counted = `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return {
    value: counts.closets,
    required,
    entityIds: toilets.map((room) => room.id),
    geometry: marks(toilets),
    message: `${sanitaryMessage("Water closets", counts.closets, required, people)} Needed: ${split} Counted ${counted}${counts.confirmed ? "" : " from the drawing"}.`,
  };
};

const fixtures: Measure = (facts, rule) => {
  const people = sanitationPeople(facts);
  const { men, women } = genderSplit(people, facts.context.femaleShare ?? 50);
  const perBasin = param(rule, "perBasin", 25);
  const basin = Math.ceil(men / perBasin) + Math.ceil(women / perBasin);
  const water = Math.max(1, Math.ceil(people / param(rule, "perWater", 100)));
  const urinals = urinalsFor(men);
  const counts = fixtureCounts(facts.doc, facts.context);
  const extra = `${urinals} ${urinals === 1 ? "urinal" : "urinals"} and ${water} drinking water ${water === 1 ? "point" : "points"}`;
  if (!counts.basinsKnown) {
    return {
      status: "needs_input",
      required: basin,
      missingInputs: ["fixtures"],
      message: `Enter the confirmed wash-basin count. NBC needs ${basin} wash basins (${Math.ceil(men / perBasin)} for men, ${Math.ceil(women / perBasin)} for women), ${extra} for ${people} people.`,
    };
  }
  const found = counts.basins;
  return {
    value: found,
    required: basin,
    message: `${sanitaryMessage("Wash basins", found, basin, people)} Also provide ${extra}, and one cleaner's sink per floor.`,
  };
};

const cabins = (facts: Facts) => facts.rooms.filter((room) => room.k === "cabin" || room.k === "focus");

const cabinArea: Measure = (facts, _rule, required) => minimum(cabins(facts), area, required, "This layout has no cabins.");
const cabinWidth: Measure = (facts, _rule, required) => minimum(cabins(facts), shortSide, required, "This layout has no cabins.");
const toiletRoomArea: Measure = (facts, rule, required) => {
  const toilets = facts.rooms.filter(washroomRoom);
  const result = minimum(toilets, area, required, "This layout has no washroom.");
  if ("status" in result) return result;
  const width = param(rule, "width", 0);
  const narrow = toilets.filter((room) => shortSide(room) < width - 0.01);
  if (!narrow.length) return result;
  const low = toilets.filter((room) => result.entityIds.includes(room.id) || narrow.includes(room));
  return { ...result, status: rule.severity === "mandatory" ? "fail" : "warning", entityIds: low.map((room) => room.id), geometry: marks(low), message: `${names(narrow)} is narrower than ${width} m.` };
};
const pantryArea: Measure = (facts, rule, required) => {
  const pantries = facts.rooms.filter((room) => room.k === "pantry");
  const result = minimum(pantries, area, required, "This layout has no pantry.");
  if ("status" in result) return result;
  const width = param(rule, "width", 1.8);
  const narrow = pantries.filter((room) => shortSide(room) < width - 0.01);
  if (!narrow.length) return result;
  return { ...result, status: rule.severity === "mandatory" ? "fail" : "warning", entityIds: narrow.map((room) => room.id), geometry: marks(narrow), message: `${names(narrow)} is narrower than ${width} m.` };
};

/** Straight walk from the farthest corner inside a room to its door. */
export function innerReach(room: Room) {
  const box = rect(room);
  const door = doorAt(room);
  return Math.hypot(Math.max(door.x - box.x, box.x + box.w - door.x), Math.max(door.y - box.y, box.y + box.d - door.y));
}

/** The walk from every cabin to the nearest exit. */
export function cabinRoutes({ grid, toExit, doors }: Facts, fromFarthest: boolean) {
  return doors.filter((door) => door.room.k === "cabin").map((door) => {
    const cell = cellAt(grid, door.x + door.nx * 0.4, door.y + door.ny * 0.4);
    const inner = fromFarthest ? innerReach(door.room) + 0.4 : 0;
    return { door, cell, length: toExit[cell] < INF ? metres(grid, toExit[cell]) + inner : Infinity };
  });
}

const cabinExit: Measure = (facts, rule, required) => {
  const { grid, toExit } = facts;
  const routes = cabinRoutes(facts, Boolean(rule.params?.fromFarthest));
  if (!routes.length) return none("This layout has no cabins.");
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
