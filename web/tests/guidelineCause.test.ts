import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canApply } from "../src/compliance/apply";
import { emptyBuilding } from "../src/compliance/cause";
import { defaultContext, effectiveExits, entrances, placeExit } from "../src/compliance/context";
import { evaluateCompliance } from "../src/compliance/evaluate";
import { complianceCsv, sanitizeReport } from "../src/compliance/export";
import { buildFacts, cellAt } from "../src/compliance/facts";
import { compliantPlan } from "../src/compliance/generate";
import { longestDeadEnd } from "../src/compliance/measures/egress";
import { secondWay } from "../src/compliance/pinch";
import type { BuildingContext } from "../src/compliance/types";
import { widthGoal } from "../src/compliance/ways";
import { buildShell } from "../src/studio/cadShell";
import { outsideDoors, type Shell } from "../src/studio/shell";
import type { Brief, Entity, LayoutDoc, OptionId } from "../src/studio/types";
import { WALL_BACKED } from "../src/compliance/measures/interior";
import { isRoom, onFloor } from "../src/studio/catalog";
import { footprint } from "../src/studio/geometry";
import { edgeDistance } from "../src/studio/planGeometry";
import { roomContainsPoint } from "../src/studio/roomShape";
import { buildingShell, item, openFloor, structure } from "./shellFixture";

const brief = (doc: LayoutDoc, ws: number) => ({ W: doc.W, D: doc.D, ws, cab: 2, meet: 2, booth: 1 }) as Brief;
const exact = (doc: LayoutDoc, context: BuildingContext) => buildFacts(doc, context, 10, undefined, true);
const withStair = (): Shell => {
  const shell = buildingShell();
  return { ...shell, rooms: shell.rooms.map((room) => (/meeting/i.test(room.name) ? { ...room, name: "STAIRCASE", kind: "staircase" } : room)) } as Shell;
};

/** A hall of 30 × 8 m with an exit at each end, and a dead-end passage 2 m wide in the middle of the lower wall. */
function hall(): Shell {
  const block = (x0: number, y0: number, x1: number, y1: number) => ({ layer: "N-EXISTING", ring: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], solid: false });
  const built = buildShell({
    W: 30,
    D: 14,
    paths: [
      { kind: "open", layer: "N-DOOR", points: Array.from({ length: 33 }, (_, step) => [5 + Math.cos((Math.PI / 2) * (1 - step / 32)), 0.1 + Math.sin((Math.PI / 2) * (1 - step / 32))]), arc: { x: 5, y: 0.1, r: 1 }, group: 1 },
      { kind: "open", layer: "N-DOOR", points: [[5, 0.1], [5, 1.1]], group: 1 },
    ],
    labels: [{ text: "OPEN OFFICE", x: 10, y: 4 }],
    hatches: [
      block(0, 0, 5, 0.2), block(6, 0, 30, 0.2), block(0, 0, 0.2, 8.2), block(29.8, 0, 30, 8.2),
      block(0, 8, 14, 8.2), block(16, 8, 30, 8.2), block(13.8, 8, 14, 13), block(16, 8, 16.2, 13), block(13.8, 12.8, 16.2, 13),
    ],
  } as never);
  assert.ok(built);
  return built.shell;
}

describe("ways out read from a drawing", () => {
  it("counts a staircase as an exit on an upper floor only", () => {
    const doc = structure(withStair());
    const kinds = (floorLevel: number) => effectiveExits({ ...defaultContext(), floorLevel }, doc).map((exit) => exit.kind);
    assert.ok(kinds(3).includes("stair"));
    assert.ok(!kinds(0).includes("stair"));
    assert.ok(effectiveExits({ ...defaultContext(), floorLevel: 3 }, doc).every((exit) => !exit.assumed));
  });

  it("lets people arrive through the outside doors, not up the fire stair", () => {
    const doc = structure(withStair());
    const context = { ...defaultContext(), floorLevel: 3 };
    assert.ok(outsideDoors(doc.shell).length);
    assert.ok(entrances(context, doc).every((exit) => exit.kind !== "stair"));
  });
});

describe("clear widths on a drawing", () => {
  it("measures narrow ways to the walls, not to the grid", () => {
    const doc = structure(hall());
    const { grid } = exact(doc, defaultContext());
    for (const [x, y] of [[10, 1], [15, 11], [20, 7], [1, 4]]) {
      const cell = cellAt(grid, x, y);
      const [cx, cy] = [((cell % grid.nx) + 0.5) * grid.g, (Math.floor(cell / grid.nx) + 0.5) * grid.g];
      const real = y > 8 ? Math.min(cx - 14, 16 - cx) : Math.min(cy - 0.2, 8 - cy, cx - 0.2);
      assert.ok(Math.abs(grid.clear[cell] - real) < 0.06, `${grid.clear[cell]} at ${cx}, ${cy}, expected ${real}`);
    }
  });

  it("asks furniture for no more than the building offers", () => {
    assert.ok(widthGoal(1.5, 0.1, 3) >= 1.35);
    assert.ok(widthGoal(1.5, 0.1, 1) <= 1);
    assert.equal(widthGoal(1.5, 0.1, 0) > 0, false);
  });
});

describe("where an open guideline comes from", () => {
  it("gives every open guideline on a drawn floor a cause and a plain reason", () => {
    for (const doc of [structure(buildingShell()), structure(openFloor())]) {
      const { results } = evaluateCompliance(doc, defaultContext());
      const unsettled = results.filter((result) => ["fail", "warning", "needs_input"].includes(result.status));
      assert.ok(unsettled.length);
      for (const result of unsettled) {
        assert.ok(result.cause && result.reason, `${result.topic} has no cause`);
        assert.notEqual(result.cause, "layout", `${result.topic} blames a layout on an empty floor`);
        assert.equal(canApply(result), false);
      }
    }
  });

  it("blames the furniture when it closes a door the building leaves open", () => {
    const doc = structure(buildingShell());
    // Desks on both sides of the way to the meeting room leave 0.6 m at its door.
    const ents: Entity[] = [...doc.ents, item("desk", 6.9, 2.8), item("desk", 6.9, 4.1)];
    const { results } = evaluateCompliance({ ...doc, ents }, defaultContext());
    const made = results.filter((result) => result.cause === "layout");
    assert.ok(made.some((result) => /access|egress/.test(result.topic)), results.filter((result) => result.cause).map((result) => `${result.topic} ${result.cause}`).join(", "));
    assert.ok(made.every((result) => /layout|furniture/.test(result.reason!)));
  });

  it("asks for the exits when the drawing shows none", () => {
    const shell = buildingShell();
    const outside = new Set(outsideDoors(shell));
    const doc = structure({ ...shell, doors: shell.doors.filter((door) => !outside.has(door)) });
    const report = evaluateCompliance(doc, defaultContext());
    assert.ok(report.assumedExits);
    const exits = report.results.filter((result) => result.assumed && result.cause);
    for (const result of exits) assert.notEqual(result.cause, "building", result.topic);
  });

  it("leaves a rectangular office without a drawing as it was", () => {
    const doc = { W: 20, D: 12, ents: [item("desk", 5, 5)], fin: "signature", notes: [], fit: 0 } as unknown as LayoutDoc;
    assert.ok(evaluateCompliance(doc, defaultContext()).results.every((result) => !result.cause));
  });

  it("writes the cause into the exported table and keeps it in saved versions", () => {
    const report = evaluateCompliance(structure(buildingShell()), defaultContext());
    const csv = complianceCsv("Office", "A", report);
    assert.match(csv, /,Unit,Cause,Source,Notes/);
    assert.match(csv, /,Building,/);
    const saved = sanitizeReport(JSON.parse(JSON.stringify(report)))!;
    assert.deepEqual(saved.results.map(({ cause, reason }) => [cause, reason]), report.results.map(({ cause, reason }) => [cause, reason]));
  });
});

describe("a layout that keeps the ways of the building", () => {
  it("causes no open guideline of its own", () => {
    for (const [shell, ws] of [[openFloor(), 60], [openFloor(), 110], [buildingShell(), 10]] as Array<[Shell, number]>) {
      const doc = structure(shell);
      for (const option of ["A", "B", "C"] as OptionId[]) {
        const out = compliantPlan(brief(doc, ws), option, doc);
        const made = evaluateCompliance(out, defaultContext()).results.filter((result) => result.status === "fail" && result.cause === "layout");
        assert.deepEqual(made.map((result) => `${option} ${ws} ${result.topic} ${result.measured}`), []);
      }
    }
  });

  it("keeps a clear strip along the facade of the open floor", () => {
    const doc = structure(openFloor());
    const need = evaluateCompliance(doc, defaultContext()).results.find((result) => result.topic === "access.facade.clearance")?.required ?? 0.65;
    for (const option of ["A", "B", "C"] as OptionId[]) {
      const out = compliantPlan(brief(doc, 60), option, doc);
      const rooms = out.ents.filter((entity) => isRoom(entity) && entity.wall !== "open");
      const loose = out.ents.filter((entity) => !isRoom(entity) && onFloor(entity) && !WALL_BACKED.has(entity.k) && !rooms.some((room) => roomContainsPoint(room, entity.x, entity.y)));
      for (const item of loose) {
        const near = Math.min(...footprint(item).flatMap(([x, y]) => doc.shell!.outline.map((ring) => edgeDistance({ ring, holes: [] }, x, y))));
        assert.ok(near + 1e-6 >= need, `${option} ${item.k} at ${item.x}, ${item.y} is ${near.toFixed(2)} m from the facade`);
      }
      assert.equal(evaluateCompliance(out, defaultContext()).results.find((result) => result.topic === "access.facade.clearance")?.status, "pass");
    }
  });

  it("opens a second way out of a dead end past the fewest desks", () => {
    const doc = structure(hall());
    const context = { ...defaultContext(), exits: [placeExit(0, 4, doc.W, doc.D, "x1"), placeExit(30, 4, doc.W, doc.D, "x2")] };
    const bare = exact(emptyBuilding(doc), context);
    assert.ok(longestDeadEnd(bare).length < 8, `${longestDeadEnd(bare).length} m in the empty hall`);

    // A desk top stands 0.4 m behind the point the desk is placed at, where the chair is.
    // Desks close the hall to the right of the passage: three rows deep, but only one along the lower wall.
    const desks = Array.from({ length: 12 }, (_, row) => item("desk", 19, 0.95 + row * 0.65));
    const deep = Array.from({ length: 8 }, (_, row) => [item("desk", 21, 0.95 + row * 0.65), item("desk", 23, 0.95 + row * 0.65)]).flat();
    const facts = exact({ ...doc, ents: [...doc.ents, ...desks, ...deep] }, context);
    assert.ok(longestDeadEnd(facts).length > 10);
    const way = secondWay(facts, bare, 10)!;
    assert.ok(way.items.length >= 1 && way.items.length <= 3, `${way.items.length} desks to move`);
    assert.ok(way.items.every(({ item: { id } }) => desks.some((desk) => desk.id === id)));

    const gone = new Set(way.items.map(({ item: { id } }) => id));
    const after = exact({ ...doc, ents: [...doc.ents, ...desks, ...deep].filter((entity) => !gone.has(entity.id)) }, context);
    assert.ok(longestDeadEnd(after).length <= 10, `${longestDeadEnd(after).length} m after`);
    assert.equal(secondWay(after, bare, 10), null);
  });
});
