import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultContext } from "../src/compliance/context";
import { buildFacts, cellAt, INF } from "../src/compliance/facts";
import { compliantPlan } from "../src/compliance/generate";
import { clashes } from "../src/studio/analysis";
import { furnitureSpec, isRoom, SQFT_PER_M2 } from "../src/studio/catalog";
import { FreeFloor, packDesks } from "../src/studio/deskBlocks";
import { defaultBrief, parseProjectFile, shellBrief } from "../src/studio/document";
import { footprint } from "../src/studio/geometry";
import type { Ring } from "../src/studio/roomShape";
import { isTeamRoom, peopleAt, peopleNamed, roomUse, spaceReport } from "../src/studio/spaceProgram";
import type { Entity, LayoutDoc, OptionId } from "../src/studio/types";
import { openFloor, structure } from "./shellFixture";

const OPTIONS: OptionId[] = ["A", "B", "C"];
const box = (w: number, d: number): Ring => [[0, 0], [w, 0], [w, d], [0, d]];
const room = (name: string, k = "other") => ({ id: "r", k, name, x: 0, y: 0, r: 0 }) as Entity;
const desks = (doc: LayoutDoc) => doc.ents.filter((entity) => entity.k === "desk");

describe("space planning on a drawn building", () => {
  it("tells team rooms from meeting rooms by the printed name", () => {
    assert.equal(peopleNamed("Logi Test 2 Seats - 3"), 2);
    for (const name of ["Dell - ODC 56 Seats", "Silicon Labs - 45 Pax", "SRW 3 Seats"]) assert.ok(isTeamRoom(room(name)), name);
    for (const name of ["10 Pax", "12 Pax VC", "Board Room - 24 Pax", "Training Room - 30 Pax", "Cafeteria - 221 Seats", "Meeting Room 8 Pax"]) assert.ok(!isTeamRoom(room(name)), name);
    const shell = openFloor();
    assert.equal(roomUse(room("12 Pax VC"), 27, shell), "meeting");
    assert.equal(roomUse(room("Open Area"), 400, shell), "work");
    assert.equal(roomUse(room("Lift Lobby", "lobby"), 45, shell), "core");
  });

  it("takes the headcount from the carpet area and density until someone gives one", () => {
    const shell = openFloor();
    const base = defaultBrief();
    const free = shellBrief(shell, { ...base, density: 100 });
    assert.equal(free.ws, peopleAt(shell.net, 100));
    assert.equal(shellBrief(shell, { ...free, density: 200 }).ws, peopleAt(shell.net, 200));
    assert.equal(shellBrief(shell, { ...free, ws: 33, typed: true, density: 200 }).ws, 33);
    // A file saved before the headcount was marked keeps any figure that is not the default.
    assert.equal(shellBrief(shell, { ...base, ws: 77 }).ws, 77);
  });

  it("keeps the mark through a saved project", () => {
    const saved = (typed: boolean) => JSON.stringify({ app: "reaim", brief: { ...defaultBrief(), typed }, opt: Object.fromEntries(OPTIONS.map((option) => [option, structure(openFloor())])), cur: "B" });
    for (const typed of [true, false]) assert.equal(parseProjectFile(saved(typed)).brief?.typed, typed);
  });

  it("seats the people the density asks for, in every option", () => {
    const doc = structure(openFloor());
    for (const density of [140, 100]) {
      const brief = shellBrief(doc.shell!, { ...defaultBrief(), density });
      for (const option of OPTIONS) {
        const out = compliantPlan(brief, option, doc);
        assert.equal(desks(out).length, brief.ws, `${option} at ${density}`);
        assert.deepEqual(clashes(out), []);
        const names = out.ents.filter(isRoom).map((entity) => entity.name).filter((name) => !/unnamed|open/i.test(name ?? ""));
        assert.equal(new Set(names).size, names.length, names.join(", "));
        // Somebody can walk from the door to every desk.
        const { grid, toExit } = buildFacts(out, defaultContext());
        for (const desk of desks(out)) {
          const ring = footprint(desk, 0.35);
          const near = ring.flatMap(([x, y], index) => Array.from({ length: 10 }, (_, step) => {
            const [X, Y] = ring[(index + 1) % 4];
            return cellAt(grid, x + ((X - x) * step) / 10, y + ((Y - y) * step) / 10);
          }));
          assert.ok(near.some((cell) => toExit[cell] < INF), `desk at ${desk.x}, ${desk.y}`);
        }
      }
    }
  });

  it("keeps the wide spacing of Premium on a dense brief and says why desks are missing", () => {
    const doc = structure(openFloor());
    const brief = shellBrief(doc.shell!, { ...defaultBrief(), density: 32 });
    const [compact, premium] = (["A", "C"] as const).map((option) => compliantPlan(brief, option, doc));
    const count = desks(premium).length;
    assert.ok(count < brief.ws && desks(compact).length > count, `${count} and ${desks(compact).length} of ${brief.ws}`);
    assert.deepEqual(clashes(premium), []);
    // A desk without a length of its own is the standard 1.4 m.
    assert.ok(desks(premium).every((desk) => !desk.len || desk.len >= 1.4));
    const spacing = premium.notes.join(" ").match(/of ([\d.]+) m desks, with ([\d.]+) m between worktops and ([\d.]+) m cross aisles/);
    assert.ok(spacing, premium.notes.join(" | "));
    assert.ok(+spacing[1] >= 1.4 && +spacing[2] >= 2 && +spacing[3] >= 1.9, spacing[0]);
    assert.ok(premium.notes.some((note) => note.startsWith(`This floor takes ${count} workstations, against ${brief.ws}`) && /Premium keeps .* Optimized and Balanced/.test(note)), premium.notes.join(" | "));
    assert.ok(!compact.notes.some((note) => /Premium keeps/.test(note)));
  });

  it("accounts for the whole carpet area", () => {
    const doc = structure(openFloor());
    const brief = shellBrief(doc.shell!, { ...defaultBrief(), density: 120 });
    const report = spaceReport(compliantPlan(brief, "B", doc), brief, "B")!;
    const total = report.lines.reduce((sum, line) => sum + line.area, 0);
    assert.ok(Math.abs(total - doc.shell!.net) < doc.shell!.net * 0.01, `${total} of ${doc.shell!.net}`);
    assert.equal(report.desks, brief.ws);
    assert.ok(Math.abs(report.perPerson - (doc.shell!.net * SQFT_PER_M2) / brief.ws) < 0.01);
  });

  it("packs whole blocks close to what the floor can hold, and turns with it", () => {
    const spacing = { gap: 0.6, cross: 1.6, width: 1.4 };
    const flat = packDesks(new FreeFloor({ ring: box(20, 12) }, [], 0), spacing, [4, 5, 6], 4)[0];
    // 12 m takes three back-to-back pairs with two aisles between them, and 20 m takes 13 desks less a cross aisle.
    assert.ok(flat.desks.length >= 72, `${flat.desks.length} desks`);
    for (const desk of flat.desks) assert.ok(desk.x > 0.6 && desk.x < 19.4 && desk.y > 0.7 && desk.y < 11.3);
    const angle = 0.3;
    const [cos, sin] = [Math.cos((angle * Math.PI) / 2), Math.sin((angle * Math.PI) / 2)];
    const turned = packDesks(new FreeFloor({ ring: box(20, 12).map(([x, y]) => [x * cos - y * sin, x * sin + y * cos]) }, [], angle), spacing, [4, 5, 6], 4)[0];
    assert.ok(turned.desks.length >= flat.desks.length * 0.9, `${turned.desks.length} of ${flat.desks.length}`);
  });

  it("leaves a column and its surroundings clear", () => {
    const column: Ring = [[9.5, 5.5], [10.5, 5.5], [10.5, 6.5], [9.5, 6.5]];
    const [plan] = packDesks(new FreeFloor({ ring: box(20, 12) }, [{ ring: column }], 0), { gap: 0.6, cross: 1.6, width: 1.4 }, [5], 4);
    assert.ok(plan.desks.length > 50);
    for (const desk of plan.desks) assert.ok(Math.abs(desk.x - 10) >= 0.5 + 0.7 - 0.01 || Math.abs(desk.y - 6) >= 0.5 + 0.75 - 0.01, `desk at ${desk.x}, ${desk.y}`);
    assert.ok(furnitureSpec({ k: "desk" } as Entity).stretch);
  });
});
