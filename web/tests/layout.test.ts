import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isRoom } from "../src/studio/catalog";
import { hit, inside, rect } from "../src/studio/geometry";
import { sanitizeDoc } from "../src/studio/document";
import { analyzeFloor, generateOptions, generateOptionsFromPlan, hasPlanGeometry } from "../src/studio/layout";
import { tidyFurniture } from "../src/studio/review";
import { schemeFromNotes } from "../src/studio/architects";
import { architectProgram } from "../src/studio/program";
import type { Brief, Entity, LayoutDoc, OptionId, Rect } from "../src/studio/types";

const OPTIONS: OptionId[] = ["A", "B", "C"];
const STRATEGY = { A: "Optimized", B: "Balanced", C: "Premium" } as const;
const TOPOLOGY_NOTE = {
  compact: "compact mixed plan",
  wide: "wide-plate plan",
  deep: "deep-plate plan",
  square: "square-plate plan",
  campus: "campus plan",
} as const;

type FloorCase = {
  name: string;
  W: number;
  D: number;
  topology: keyof typeof TOPOLOGY_NOTE;
};

const FLOORS: FloorCase[] = [
  { name: "compact", W: 12, D: 8, topology: "compact" },
  { name: "wide", W: 32, D: 16, topology: "wide" },
  { name: "deep", W: 16, D: 28, topology: "deep" },
  { name: "square", W: 22, D: 20, topology: "square" },
  { name: "large", W: 48, D: 32, topology: "campus" },
];

function brief(W: number, D: number, ws = 40): Brief {
  return { W, D, ws, meet: 3, cab: 3, booth: 2, budget: 16_000_000, density: 140 };
}

function fail(floor: string, rule: string, detail?: string): never {
  assert.fail(`${floor}: ${rule}${detail ? ` (${detail})` : ""}`);
}

function floorBox(W: number, D: number): Rect {
  return { x: 0, y: 0, w: W, d: D };
}

function roomsOf(doc: LayoutDoc) {
  return doc.ents.filter(isRoom);
}

function furnitureOfDoc(doc: LayoutDoc) {
  return doc.ents.filter((entity) => !isRoom(entity) && entity.k !== "plant");
}

function assertRoomsInside(floor: string, doc: LayoutDoc) {
  const box = floorBox(doc.W, doc.D);
  for (const room of roomsOf(doc)) {
    if (!inside(rect(room), box, 0.05)) {
      fail(floor, "room left the floor", `${room.name || room.k} at ${room.x.toFixed(2)},${room.y.toFixed(2)}`);
    }
  }
}

function assertRoomsDoNotOverlap(floor: string, doc: LayoutDoc) {
  const rooms = roomsOf(doc);
  for (let i = 0; i < rooms.length; i += 1) {
    for (let j = i + 1; j < rooms.length; j += 1) {
      if (hit(rect(rooms[i]), rect(rooms[j]), 0.04)) {
        fail(floor, "rooms overlap", `${rooms[i].name || rooms[i].k} / ${rooms[j].name || rooms[j].k}`);
      }
    }
  }
}

function assertFurnitureFits(floor: string, doc: LayoutDoc) {
  const box = floorBox(doc.W, doc.D);
  const rooms = roomsOf(doc);
  for (const item of furnitureOfDoc(doc)) {
    const itemBox = rect(item);
    if (!inside(itemBox, box, 0.08)) {
      fail(floor, "furniture left the floor", `${item.k} at ${item.x.toFixed(2)},${item.y.toFixed(2)}`);
    }
    for (const room of rooms) {
      if (room.wall === "open") continue;
      if (hit(itemBox, rect(room), 0.08) && !inside(itemBox, rect(room), 0.12)) {
        fail(floor, "furniture went through a wall", `${item.k} through ${room.name || room.k}`);
      }
    }
  }
}

function assertLayout(floor: string, option: OptionId, doc: LayoutDoc, expectedW: number, expectedD: number) {
  if (Math.abs(doc.W - expectedW) > 0.001 || Math.abs(doc.D - expectedD) > 0.001) {
    fail(floor, "layout size does not match the measured floor", `${doc.W} × ${doc.D}`);
  }
  if (!doc.notes.some((note) => note.includes(STRATEGY[option]))) {
    fail(floor, `${STRATEGY[option]} strategy is missing`);
  }
  const sizeNote = `${expectedW.toFixed(2).replace(/\.00$/, "")} × ${expectedD.toFixed(2).replace(/\.00$/, "")} m`;
  if (!doc.notes.some((note) => note.includes(sizeNote))) {
    fail(floor, "concept notes omitted the measured floor size", sizeNote);
  }
  if (roomsOf(doc).length === 0) fail(floor, "layout has no rooms");
  assertRoomsInside(floor, doc);
  assertRoomsDoNotOverlap(floor, doc);
  assertFurnitureFits(floor, doc);
}

function seatCount(doc: LayoutDoc) {
  return doc.ents.reduce((sum, entity) => sum + (entity.k === "desk" ? 1 : entity.k === "bench" ? 4 : 0), 0);
}

function signature(doc: LayoutDoc) {
  return doc.ents
    .map((entity) => `${entity.k}:${entity.x.toFixed(2)},${entity.y.toFixed(2)},${entity.w ?? ""},${entity.d ?? ""}`)
    .sort()
    .join("|");
}

function convertedPlan(): LayoutDoc {
  return {
    W: 24,
    D: 16,
    fin: "signature",
    notes: ["Converted from uploaded floor plan."],
    ents: [
      { id: "R1", k: "other", x: 4, y: 3.5, r: 0, w: 6, d: 5, door: "s", wall: "solid", name: "Room 1" },
      { id: "R2", k: "other", x: 12, y: 3.5, r: 0, w: 7, d: 5, door: "s", wall: "solid", name: "Room 2" },
      { id: "R3", k: "other", x: 19.5, y: 4, r: 0, w: 6.5, d: 6, door: "w", wall: "glass", name: "Room 3" },
      { id: "W1", k: "psolid", x: 12, y: 8.2, r: 0, len: 22 },
    ] as Entity[],
  };
}

function convertedArrivalPlan(): LayoutDoc {
  return {
    W: 32,
    D: 16,
    fin: "signature",
    notes: ["Converted from uploaded floor plan."],
    ents: [
      { id: "R1", k: "other", x: 5, y: 3.5, r: 0, w: 6.4, d: 5, door: "s", wall: "solid", name: "Room 1" },
      { id: "R2", k: "other", x: 13, y: 3.5, r: 0, w: 7.2, d: 5, door: "s", wall: "solid", name: "Room 2" },
      { id: "R3", k: "other", x: 22.4, y: 3.6, r: 0, w: 7, d: 5.2, door: "s", wall: "glass", name: "Room 3" },
      { id: "R4", k: "other", x: 5.2, y: 12.4, r: 0, w: 8.2, d: 4.4, door: "n", wall: "glass", name: "Room 4" },
      { id: "R5", k: "other", x: 16, y: 12.4, r: 0, w: 8.4, d: 4.4, door: "n", wall: "solid", name: "Room 5" },
      { id: "R6", k: "other", x: 26.6, y: 12.4, r: 0, w: 8.2, d: 4.4, door: "n", wall: "glass", name: "Room 6" },
      { id: "W1", k: "psolid", x: 16, y: 8.1, r: 0, len: 28 },
    ] as Entity[],
  };
}

describe("layout engine across floor sizes", () => {
  test("compact, wide, deep, square, and large floors choose different topologies", () => {
    const seen = new Map<string, string>();
    for (const floor of FLOORS) {
      const label = `${floor.W} × ${floor.D} m ${floor.name}`;
      const plan = analyzeFloor(floor.W, floor.D);
      if (plan.topology !== floor.topology) {
        fail(label, "wrong topology", `expected ${floor.topology}, got ${plan.topology}`);
      }
      const previous = seen.get(plan.topology);
      if (previous) fail(label, "different sizes produced the same topology", `${previous} and ${label}`);
      seen.set(plan.topology, label);
    }
  });

  for (const floor of FLOORS) {
    const label = `${floor.W} × ${floor.D} m ${floor.name}`;
    test(`${label} generates Optimized, Balanced, and Premium layouts inside the floor`, () => {
      const options = generateOptions(brief(floor.W, floor.D), 1);
      const topologies = new Set<string>();
      for (const option of OPTIONS) {
        const doc = options[option];
        assertLayout(`${label} option ${option}`, option, doc, floor.W, floor.D);
        const topology = analyzeFloor(doc.W, doc.D).topology;
        topologies.add(topology);
        if (!doc.notes.some((note) => note.includes(TOPOLOGY_NOTE[floor.topology]))) {
          fail(`${label} option ${option}`, "topology note does not match the floor size", doc.notes[0]);
        }
      }
      if (topologies.size !== 1 || !topologies.has(floor.topology)) {
        fail(label, "options did not share the floor topology");
      }
    });
  }

  test("six Generate variations stay unique for every option and floor type", () => {
    for (const floor of FLOORS) {
      const label = `${floor.W} × ${floor.D} m ${floor.name}`;
      for (const option of OPTIONS) {
        const seen = new Set<string>();
        const schemes = new Set<string>();
        for (let variation = 0; variation < 6; variation += 1) {
          const doc = generateOptions(brief(floor.W, floor.D), variation)[option];
          assertLayout(`${label} option ${option} variation ${variation}`, option, doc, floor.W, floor.D);
          seen.add(signature(doc));
          schemes.add(schemeFromNotes(doc.notes));
        }
        if (seen.size < 6) fail(`${label} option ${option}`, "Generate repeated a layout within six clicks", `${seen.size} unique`);
        if (schemes.size < 6) fail(`${label} option ${option}`, "Generate repeated an architect scheme within six clicks", [...schemes].join(", "));
      }
      const click = generateOptions(brief(floor.W, floor.D), 3);
      const labels = OPTIONS.map((option) => schemeFromNotes(click[option].notes));
      if (new Set(labels).size < 3) fail(label, "A, B, and C used the same architect scheme", labels.join(", "));
    }
  });

  test("a second Generate click rebuilds Optimized, Balanced, and Premium on every floor type", () => {
    for (const floor of FLOORS) {
      const label = `${floor.W} × ${floor.D} m ${floor.name}`;
      const first = generateOptions(brief(floor.W, floor.D), 4);
      const second = generateOptions(brief(floor.W, floor.D), 5);
      for (const option of OPTIONS) {
        assertLayout(`${label} option ${option} click 2`, option, second[option], floor.W, floor.D);
        if (signature(first[option]) === signature(second[option])) {
          fail(`${label} option ${option}`, "Generate click left the layout unchanged");
        }
      }
    }
  });

  test("48 × 32 m large floors honor headcount and keep option density order", () => {
    const W = 48;
    const D = 32;
    const label = `${W} × ${D} m large`;
    const options = generateOptions({ ...brief(W, D, 120), density: 90 }, 1);
    for (const option of OPTIONS) assertLayout(`${label} option ${option}`, option, options[option], W, D);
    if (seatCount(options.A) > 120) fail(label, "Optimized exceeded the requested headcount", `${seatCount(options.A)} seats`);
    if (seatCount(options.A) < 80) fail(label, "Optimized did not approach the requested headcount", `${seatCount(options.A)} seats`);
    const programs = OPTIONS.map((option) => architectProgram({ ...brief(W, D, 120), density: 90 }, { W, D, area: W * D }, option));
    if (!(programs[0].density < programs[1].density && programs[1].density < programs[2].density)) fail(label, "option density did not follow Optimized, Balanced, Premium");
    if (seatCount(options.A) < seatCount(options.C)) fail(label, "Premium placed more seats than Optimized");
  });

  test("dense and spacious client densities change the workplace program", () => {
    const floor = { W: 32, D: 16, area: 512 };
    const denseBrief = { ...brief(32, 16, 80), density: 40 };
    const spaciousBrief = { ...brief(32, 16, 80), density: 100 };
    const dense = architectProgram(denseBrief, floor, "B");
    const spacious = architectProgram(spaciousBrief, floor, "B");
    if (!(dense.seats > spacious.seats)) fail("32 × 16 m program", "dense density did not plan more seats", `${dense.seats} vs ${spacious.seats}`);
    if (dense.seats > 80) fail("32 × 16 m program", "dense seats exceeded the requested headcount", `${dense.seats} seats`);
    if (spacious.seats > 80) fail("32 × 16 m program", "spacious seats exceeded the requested headcount", `${spacious.seats} seats`);
    if (spacious.seats > Math.floor(floor.area / spacious.density)) {
      fail("32 × 16 m program", "spacious seats exceeded floor capacity", `${spacious.seats} seats`);
    }
    if (dense.meetings.length + dense.focus > spacious.meetings.length + spacious.focus) {
      fail("32 × 16 m program", "dense density planned more shared rooms than the spacious client");
    }
    if (dense.loungeWidth > spacious.loungeWidth) fail("32 × 16 m program", "dense lounge was larger than the spacious lounge");
  });

  test("open floors keep a primary aisle from reception into the work neighbourhoods", () => {
    const W = 32;
    const D = 16;
    const label = `${W} × ${D} m wide`;
    const doc = generateOptions(brief(W, D), 0).B;
    const rooms = roomsOf(doc);
    const reception = rooms.find((room) => room.k === "reception");
    if (!reception) fail(label, "reception missing for the circulation check");
    const quiet = rooms.filter((room) => ["cabin", "focus", "wc", "storeroom", "it", "training"].includes(room.k));
    const meetings = rooms.filter((room) => room.k === "meeting" || room.k === "board");
    const y0 = quiet.length ? Math.max(...quiet.map((room) => room.y + room.d / 2)) + 0.2 : 0.4;
    const y1 = meetings.length ? Math.min(...meetings.map((room) => room.y - room.d / 2)) - 0.2 : reception.y - reception.d / 2 - 0.2;
    const spine = { x: W / 2 - 0.75, y: y0, w: 1.5, d: Math.max(1, y1 - y0) };
    for (const entity of doc.ents) {
      if (isRoom(entity) || entity.k === "plant") continue;
      if (hit(rect(entity), spine, 0.05)) fail(label, "furniture blocked the primary aisle", entity.k);
    }
    if (!doc.notes.some((note) => note.includes("primary aisle"))) fail(label, "circulation note missing");
    for (const option of OPTIONS) {
      const layout = generateOptions(brief(W, D), 0)[option];
      for (const entity of layout.ents) {
        if (isRoom(entity)) continue;
        const box = rect(entity);
        const gap = Math.min(box.x, box.y, layout.W - box.x - box.w, layout.D - box.y - box.d);
        if (gap + 1e-6 < 0.65) fail(`${label} option ${option}`, "furniture sat inside the facade strip", `${entity.k} ${gap.toFixed(2)} m`);
      }
    }
  });

  test("Optimized, Balanced, and Premium read as different workplace concepts", () => {
    const label = "32 × 16 m wide";
    const options = generateOptions(brief(32, 16, 40), 0);
    const benches = (doc: LayoutDoc) => doc.ents.filter((entity) => entity.k === "bench").length;
    const cabins = (doc: LayoutDoc) => roomsOf(doc).filter((room) => room.k === "cabin").length;
    const areaOf = (doc: LayoutDoc, kind: string) =>
      roomsOf(doc)
        .filter((room) => room.k === kind)
        .reduce((sum, room) => sum + room.w * room.d, 0);
    if (benches(options.A) === 0) fail(label, "Optimized did not use bench neighbourhoods");
    if (benches(options.C) > 0) fail(label, "Premium used dense bench seating");
    if (cabins(options.A) > cabins(options.B)) fail(label, "Optimized enclosed more cabins than Balanced");
    if (!roomsOf(options.C).some((room) => room.k === "board")) fail(label, "Premium missed the boardroom");
    if (areaOf(options.C, "lounge") + areaOf(options.C, "reception") <= areaOf(options.A, "lounge") + areaOf(options.A, "reception")) {
      fail(label, "Premium arrival was not larger than Optimized");
    }
    if (!options.A.notes.some((note) => note.includes("Optimized concept"))) fail(label, "Optimized concept note missing");
    if (!options.C.notes.some((note) => note.includes("Premium concept"))) fail(label, "Premium concept note missing");
  });

  test("typical floors keep reception at entry and meetings closer to arrival than cabins", () => {
    for (const floor of FLOORS.filter((item) => item.topology !== "compact")) {
      const label = `${floor.W} × ${floor.D} m ${floor.name}`;
      const doc = generateOptions(brief(floor.W, floor.D), 0).B;
      const rooms = roomsOf(doc);
      const reception = rooms.find((room) => room.k === "reception");
      if (!reception) fail(label, "reception was missing from the arrival zone");
      if (reception.y < floor.D * 0.55) fail(label, "reception was not placed on the entry side", `${reception.y.toFixed(2)}`);
      const meetings = rooms.filter((room) => room.k === "meeting" || room.k === "board");
      const cabins = rooms.filter((room) => room.k === "cabin");
      if (meetings.length && cabins.length) {
        const meetY = meetings.reduce((sum, room) => sum + room.y, 0) / meetings.length;
        const cabinY = cabins.reduce((sum, room) => sum + room.y, 0) / cabins.length;
        if (meetY <= cabinY) fail(label, "meeting rooms were not closer to arrival than cabins", `meet ${meetY.toFixed(2)} cabin ${cabinY.toFixed(2)}`);
      }
    }
  });

  test("wide Balanced and Premium plates keep the programmed cabins", () => {
    const options = generateOptions(brief(32, 16, 40), 1);
    for (const option of ["B", "C"] as OptionId[]) {
      const cabins = roomsOf(options[option]).filter((room) => room.k === "cabin").length;
      const program = architectProgram(brief(32, 16, 40), { W: 32, D: 16, area: 512 }, option);
      if (cabins < program.cabins) fail(`32 × 16 m option ${option}`, "wide plate dropped programmed cabins", `${cabins} of ${program.cabins}`);
    }
  });

  test("studio save keeps the full architect note set", () => {
    const generated = generateOptions(brief(48, 32, 40), 1).B;
    const saved = sanitizeDoc({
      ...generated,
      notes: [...generated.notes, ...Array.from({ length: 16 }, (_, index) => `Fit note ${index + 1}`)],
    });
    if (saved.notes.length < generated.notes.length) fail("48 × 32 m option B", "save dropped generated architect notes");
    if (!saved.notes.some((note) => note.includes("Balanced concept"))) fail("48 × 32 m option B", "saved notes lost the concept");
    if (!saved.notes.some((note) => note.includes("Zoning:"))) fail("48 × 32 m option B", "saved notes lost the zoning rationale");
    if (!saved.notes.some((note) => note.includes("primary aisle"))) fail("48 × 32 m option B", "saved notes lost circulation");
    if (!saved.notes.includes("Fit note 16")) fail("48 × 32 m option B", "save still capped notes at 20");
  });

  test("campus meeting rooms use a mix of sizes instead of one repeated room", () => {
    const options = generateOptions(brief(48, 32, 40), 1);
    const sizes = (doc: LayoutDoc) =>
      roomsOf(doc)
        .filter((room) => room.k === "meeting" || room.k === "board")
        .map((room) => Math.max(room.w, room.d).toFixed(1));
    const unique = new Set(sizes(options.A));
    if (unique.size < 2) fail("48 × 32 m option A", "Optimized campus repeated one meeting size", [...unique].join(","));
    if (!roomsOf(options.C).some((room) => room.k === "board")) fail("48 × 32 m option C", "Premium campus missed the boardroom");
    if (!roomsOf(options.C).some((room) => room.name === "Client meeting")) fail("48 × 32 m option C", "Premium campus missed the client meeting");
    if (sizes(options.A).length > 8) fail("48 × 32 m option A", "Optimized campus drew too many meeting rooms", `${sizes(options.A).length}`);
  });

  test("deep and square plates keep programmed cabins and the boardroom", () => {
    const deep = generateOptions(brief(16, 28, 40), 1);
    for (const option of OPTIONS) {
      const cabins = roomsOf(deep[option]).filter((room) => room.k === "cabin").length;
      const program = architectProgram(brief(16, 28, 40), { W: 16, D: 28, area: 448 }, option);
      if (cabins < Math.min(program.cabins, 3) && !deep[option].notes.some((note) => note.includes("cabins"))) {
        fail(`16 × 28 m option ${option}`, "deep plate dropped cabins without saying so", `${cabins} cabins`);
      }
      if (cabins === 0) fail(`16 × 28 m option ${option}`, "deep plate drew no cabins");
    }
    const square = generateOptions(brief(22, 20, 40), 1).C;
    if (!roomsOf(square).some((room) => room.k === "board")) fail("22 × 20 m option C", "square Premium dropped the boardroom");
  });

  test("concept notes match the seats and aisle that were drawn", () => {
    const options = generateOptions(brief(32, 16, 40), 1);
    for (const option of OPTIONS) {
      const doc = options[option];
      const seats = seatCount(doc);
      const label = `32 × 16 m option ${option}`;
      if (!doc.notes.some((note) => note.includes(`places ${seats} seats`))) {
        fail(label, "drawn seat count missing from the notes", doc.notes.at(-1));
      }
      const aisleNotes = doc.notes.filter((note) => note.includes("primary aisle"));
      const widths = [...new Set(aisleNotes.flatMap((note) => [...note.matchAll(/(\d\.\d) m primary aisle/g)].map((match) => match[1])))];
      if (widths.length > 1) fail(label, "primary aisle notes disagreed", widths.join(" / "));
      const program = architectProgram(brief(32, 16, 40), { W: 32, D: 16, area: 512 }, option);
      if (seats >= program.seats && doc.notes.some((note) => note.includes("workstations fit"))) {
        fail(label, "stale packing notes remained after the seats were filled");
      }
    }
  });

  test("meeting and board rooms keep a furniture-ready depth", () => {
    for (const floor of FLOORS.filter((item) => item.topology !== "compact")) {
      const label = `${floor.W} × ${floor.D} m ${floor.name}`;
      const options = generateOptions(brief(floor.W, floor.D), 1);
      for (const option of OPTIONS) {
        const rooms = roomsOf(options[option]);
        for (const room of rooms.filter((item) => item.k === "meeting")) {
          if (Math.min(room.w, room.d) < 3.6) {
            fail(`${label} option ${option}`, "meeting room was too shallow for furniture", `${room.name} ${room.w.toFixed(2)}×${room.d.toFixed(2)}`);
          }
        }
        for (const room of rooms.filter((item) => item.k === "board")) {
          if (Math.min(room.w, room.d) < 4.2) {
            fail(`${label} option ${option}`, "boardroom was too shallow for furniture", `${room.name} ${room.w.toFixed(2)}×${room.d.toFixed(2)}`);
          }
        }
      }
    }
  });

  test("compact floors shrink the architect program to rooms the plate can hold", () => {
    const floor = { W: 12, D: 8, area: 96 };
    const compactBrief = brief(12, 8, 24);
    for (const option of OPTIONS) {
      const program = architectProgram(compactBrief, floor, option);
      if (program.meetings.length > 0) fail("12 × 8 m program", `${STRATEGY[option]} still claimed enclosed meetings`);
      if (program.cabins > 0) fail("12 × 8 m program", `${STRATEGY[option]} still claimed cabins`);
      if (program.focus > 0) fail("12 × 8 m program", `${STRATEGY[option]} still claimed focus rooms`);
    }
    const generated = generateOptions(compactBrief, 1);
    if (generated.B.notes.some((note) => note.includes("3 meeting rooms"))) {
      fail("12 × 8 m option B", "compact notes still claimed a full meeting program");
    }
    if (!generated.B.notes.some((note) => note.includes("compact arrival"))) {
      fail("12 × 8 m option B", "compact zoning note missing");
    }
    const deeper = generateOptions(brief(12, 9.4, 24), 1).B;
    if (!roomsOf(deeper).some((room) => room.k === "meeting" || room.k === "board")) {
      fail("12 × 9.4 m option B", "a compact floor deep enough for one meeting missed that room");
    }
  });

  test("architect programs differ by strategy before rooms are drawn", () => {
    const floor = { W: 32, D: 16, area: 512 };
    const brief32 = brief(32, 16, 40);
    const efficient = architectProgram(brief32, floor, "A");
    const balanced = architectProgram(brief32, floor, "B");
    const premium = architectProgram(brief32, floor, "C");
    if (!(efficient.density < balanced.density && balanced.density < premium.density)) {
      fail("32 × 16 m program", "density did not follow Optimized, Balanced, Premium");
    }
    if (!(efficient.seats > premium.seats)) fail("32 × 16 m program", "Optimized did not plan more seats than Premium");
    if (premium.meetings.length < balanced.meetings.length) fail("32 × 16 m program", "Premium meeting mix was thinner than Balanced");
    const large = architectProgram(brief(48, 32, 40), { W: 48, D: 32, area: 1536 }, "B");
    if (large.wc) fail("48 × 32 m program", "program still designed washrooms");
    if (!large.store || !large.it) fail("48 × 32 m program", "large floor missed occupancy support rooms");
    const generated = generateOptions(brief32, 1);
    if (!generated.A.notes.some((note) => note.includes("m² per person"))) {
      fail("32 × 16 m option A", "architect program note was missing");
    }
    if (generated.A.notes.join(" ") === generated.C.notes.join(" ")) fail("32 × 16 m", "Optimized and Premium concept notes were the same");
    if (!generated.B.notes.some((note) => note.includes("Zoning:"))) fail("32 × 16 m option B", "zoning rationale missing");
  });

  test("23.47 × 14.20 m floor keeps centimetre size and rooms inside the plate", () => {
    const W = 23.47;
    const D = 14.2;
    const label = `${W} × ${D} m centimetre`;
    const options = generateOptions(brief(W, D), 2);
    for (const option of OPTIONS) {
      assertLayout(`${label} option ${option}`, option, options[option], W, D);
    }
  });

  test("converted rooms keep uploaded geometry on Optimized, Balanced, and Premium", () => {
    const source = convertedPlan();
    const label = `${source.W} × ${source.D} m converted`;
    assert.equal(hasPlanGeometry(source), true, `${label}: uploaded rooms were not detected`);
    const options = generateOptionsFromPlan(brief(source.W, source.D), source, 2);
    if (!options.A.notes.some((note) => note.includes("Optimized concept"))) fail(`${source.W} × ${source.D} m converted`, "converted Optimized concept note missing");
    if (!options.C.notes.some((note) => note.includes("Premium concept"))) fail(`${source.W} × ${source.D} m converted`, "converted Premium concept note missing");
    if (signature(options.A) === signature(options.C)) fail(`${source.W} × ${source.D} m converted`, "converted Optimized and Premium furnishing matched");
    if (seatCount(options.A) <= seatCount(options.C)) fail(`${source.W} × ${source.D} m converted`, "converted Optimized did not keep more seats than Premium");
    if (!options.A.ents.some((entity) => entity.k === "bench")) fail(`${source.W} × ${source.D} m converted`, "converted Optimized leftover packing skipped benches");
    if (options.C.ents.some((entity) => entity.k === "bench")) fail(`${source.W} × ${source.D} m converted`, "converted Premium used dense bench seating");
    const original = source.ents.filter(isRoom);
    for (const option of OPTIONS) {
      const doc = options[option];
      assertLayout(`${label} option ${option}`, option, doc, source.W, source.D);
      if (!doc.notes.some((note) => note.startsWith("Converted from"))) {
        fail(`${label} option ${option}`, "converted plan note was dropped");
      }
      for (const room of original) {
        const kept = doc.ents.find((entity) => entity.id === room.id);
        if (!kept || !isRoom(kept)) fail(`${label} option ${option}`, "uploaded room was dropped", room.id);
        if (kept.x !== room.x || kept.y !== room.y || kept.w !== room.w || kept.d !== room.d) {
          fail(`${label} option ${option}`, "uploaded room geometry changed", room.id);
        }
      }
      if (!doc.ents.some((entity) => entity.id === "W1" && entity.k === "psolid")) {
        fail(`${label} option ${option}`, "uploaded wall was dropped");
      }
    }
    const again = generateOptionsFromPlan(brief(source.W, source.D), source, 3);
    for (const option of OPTIONS) {
      assertLayout(`${label} option ${option} click 2`, option, again[option], source.W, source.D);
      if (signature(options[option]) === signature(again[option])) {
        fail(`${label} option ${option}`, "Generate click left converted furnishing unchanged");
      }
      for (const room of original) {
        const kept = again[option].ents.find((entity) => entity.id === room.id);
        if (!kept || kept.x !== room.x || kept.y !== room.y || kept.w !== room.w || kept.d !== room.d) {
          fail(`${label} option ${option} click 2`, "uploaded room geometry changed", room.id);
        }
      }
    }
  });

  test("converted arrival rooms take reception and visitor meetings before quiet rooms", () => {
    const source = convertedArrivalPlan();
    const label = `${source.W} × ${source.D} m converted arrival`;
    const options = generateOptionsFromPlan(brief(source.W, source.D), source, 1);
    const names = (doc: LayoutDoc) =>
      roomsOf(doc)
        .map((room) => `${room.id}:${room.k}:${room.name}`)
        .sort()
        .join("|");
    for (const option of OPTIONS) {
      const doc = options[option];
      assertLayout(`${label} option ${option}`, option, doc, source.W, source.D);
      const reception = roomsOf(doc).find((room) => room.k === "reception");
      if (!reception) fail(`${label} option ${option}`, "converted reception missing from arrival");
      if (reception.y < source.D * 0.5) fail(`${label} option ${option}`, "converted reception was not kept on the arrival side", reception.id);
      const meetings = roomsOf(doc).filter((room) => room.k === "meeting" || room.k === "board");
      if (!meetings.length) fail(`${label} option ${option}`, "converted visitor meetings were skipped");
      if (!roomsOf(doc).some((room) => room.k === "pantry")) {
        fail(`${label} option ${option}`, "converted arrival missed the pantry");
      }
      const cabins = roomsOf(doc).filter((room) => room.k === "cabin");
      if (cabins.some((room) => room.y > source.D * 0.5)) {
        fail(`${label} option ${option}`, "a cabin was named on the arrival side");
      }
    }
    if (names(options.A) === names(options.C)) fail(label, "Optimized and Premium named the uploaded rooms the same way");
    if (!roomsOf(options.C).some((room) => room.k === "board")) fail(label, "converted Premium missed the boardroom");
    if (roomsOf(options.A).filter((room) => room.k === "cabin").length > roomsOf(options.B).filter((room) => room.k === "cabin").length) {
      fail(label, "converted Optimized enclosed more cabins than Balanced");
    }
  });

  test("converted Generate clicks change the fit-out without moving uploaded rooms", () => {
    const source = convertedPlan();
    const first = generateOptionsFromPlan(brief(source.W, source.D), source, 1);
    const second = generateOptionsFromPlan(brief(source.W, source.D), source, 2);
    for (const option of OPTIONS) {
      assertLayout(`converted option ${option} click 2`, option, second[option], source.W, source.D);
      if (signature(first[option]) === signature(second[option])) {
        fail(`converted option ${option}`, "Generate left the converted fit-out unchanged");
      }
      const before = source.ents.filter(isRoom).map((room) => `${room.id}:${room.x}:${room.y}:${room.w}:${room.d}`).sort().join("|");
      const after = roomsOf(second[option]).map((room) => `${room.id}:${room.x}:${room.y}:${room.w}:${room.d}`).sort().join("|");
      if (before !== after) fail(`converted option ${option}`, "Generate moved uploaded rooms");
    }
  });

  test("furniture tidy clears filler from a door passage", () => {
    const doc = tidyFurniture({
      W: 12,
      D: 8,
      fin: "signature",
      notes: [],
      ents: [
        { id: "r1", k: "cabin", x: 4, y: 3, r: 0, w: 3.6, d: 4.2, door: "s", wall: "glass", name: "Cabin" },
        { id: "p1", k: "plant", x: 5.08, y: 5.25, r: 0 },
      ],
    });
    assert.equal(doc.ents.some((entity) => entity.id === "p1"), false);
    assert.ok(doc.ents.some((entity) => entity.id === "r1"));
  });
});
