import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { applyGuideline, canApply, FIX_ORDER, feasibleHeadcount, fixable } from "../src/compliance/apply";
import { defaultContext, placeExit } from "../src/compliance/context";
import { evaluateCompliance } from "../src/compliance/evaluate";
import { compliantLayout, compliantOptions, fixAllLayouts, fixEachGuideline } from "../src/compliance/generate";
import { BUNDLED_PACKS } from "../src/compliance/resolve";
import type { BuildingContext, ExitPoint } from "../src/compliance/types";
import { deriveBrief } from "../src/knowledge/rules";
import { hit, inside, rect } from "../src/studio/geometry";
import type { Entity, LayoutDoc } from "../src/studio/types";

const floor = (W: number, D: number, ents: Entity[] = [], notes: string[] = []): LayoutDoc => ({ W, D, ents, fin: "signature", notes });
const room = (id: string, k: Entity["k"], x: number, y: number, w: number, d: number, extra: Partial<Entity> = {}): Entity => ({ id, k, x, y, r: 0, w, d, wall: "solid", door: "s", ...extra });
const building = (patch: Partial<BuildingContext> = {}): BuildingContext => ({ ...defaultContext(), sharedToilets: true, ...patch });
const sides = (W: number, y: number): ExitPoint[] => [placeExit(0, y, W, 12, "x1"), placeExit(W, y, W, 12, "x2")];
const status = (doc: LayoutDoc, context: BuildingContext, topic: string) => evaluateCompliance(doc, context).results.find((result) => result.topic === topic)?.status;
const find = (doc: LayoutDoc, id: string) => doc.ents.find((entity) => entity.id === id);

function settled(doc: LayoutDoc, context: BuildingContext, topic: string) {
  const before = evaluateCompliance(doc, context).results.find((result) => result.topic === topic)!;
  assert.ok(canApply(before), `${topic} should need a fix`);
  const applied = applyGuideline(doc, context, topic);
  assert.ok(applied.changes.length, `${topic} found no fix`);
  assert.equal(canApply(evaluateCompliance(applied.doc, applied.context).results.find((result) => result.topic === topic)!), false, `${topic} is still open`);
  return applied;
}

describe("automatic compliance fixes", () => {
  const ctx = building({ exits: sides(24, 7) });

  test("every fixable topic exists in the rule packs", () => {
    const topics = new Set(BUNDLED_PACKS.flatMap((pack) => pack.rules.map((rule) => rule.topic)));
    assert.deepEqual(FIX_ORDER.filter((topic) => !topics.has(topic)), []);
  });

  test("a missing exit is added far from the first", () => {
    const one = building({ exits: [placeExit(0, 7, 24, 12, "x1")] });
    const applied = settled(floor(24, 12, [room("e1", "meeting", 6, 2, 4, 4)]), one, "egress.exit.count");
    const [a, b] = applied.context.exits;
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 15);
  });

  test("exit capacity is met with the smallest counted widening", () => {
    const stairs = building({ exits: [0, 60].map((x, i): ExitPoint => ({ id: `x${i}`, x, y: 30, width: 1, kind: "stair", swing: "out" })) });
    const applied = settled(floor(60, 60), stairs, "egress.exit.capacity");
    // 360 occupants at 10 mm each need 1.8 m on each stair, counted as 2 m.
    assert.deepEqual(applied.context.exits.map((exit) => exit.width), [2, 2]);
  });

  test("a dead end gets a second way out", () => {
    const doc = floor(30, 10, [room("e1", "meeting", 15, 2, 30, 4), room("e2", "meeting", 15, 8, 30, 4, { door: "n" })]);
    const near = building({ exits: [4.5, 5.5].map((y, i): ExitPoint => ({ id: `x${i}`, x: 0, y, width: 1.2, kind: "door", swing: "out" })) });
    settled(doc, near, "egress.deadend.length");
  });

  test("a cramped cabin borrows space from its neighbour", () => {
    const doc = floor(24, 12, [room("e1", "wc", 5, 1.5, 10, 3), room("e2", "cabin", 10.7, 0.7, 1.4, 1.4), room("e3", "meeting", 17.7, 1.5, 12.6, 3), { id: "e4", k: "plant", x: 10.7, y: 0.6, r: 0 }]);
    const applied = settled(doc, ctx, "space.cabin.area").doc;
    assert.ok(inside(rect(find(applied, "e4")!), rect(find(applied, "e2")!)));
    assert.equal(hit(rect(find(applied, "e3")!), rect(find(applied, "e2")!)), false);
    assert.deepEqual(find(applied, "e1"), doc.ents[0]);
  });

  test("a far cabin swaps with a room nearer an exit", () => {
    const ends = building({ exits: sides(50, 8) });
    const doc = floor(50, 12, [room("e1", "cabin", 25, 2, 4, 4, { name: "Director" }), room("e2", "meeting", 6, 2, 4, 4, { name: "Huddle" })]);
    const applied = settled(doc, ends, "space.cabin.exit");
    assert.equal(applied.context.exits.length, 2);
    assert.equal(find(applied.doc, "e2")?.name, "Director");
    assert.equal(find(applied.doc, "e1")?.name, "Huddle");
  });

  test("facade clearance never pushes furniture into a neighbour", () => {
    const doc = floor(24, 12, [{ id: "e1", k: "plant", x: 0.3, y: 3, r: 0 }, { id: "e2", k: "plant", x: 1.05, y: 3, r: 0 }]);
    const applied = settled(doc, ctx, "access.facade.clearance").doc;
    assert.equal(hit(rect(find(applied, "e1")!), rect(find(applied, "e2")!)), false);
  });

  test("a desk trapped in a narrow gap is resolved", () => {
    const exits = [placeExit(4, 0, 20, 12, "x1"), placeExit(16, 0, 20, 12, "x2")];
    const doc = floor(20, 12, [room("e1", "meeting", 4.8, 6.3, 9.6, 8.2), room("e2", "meeting", 15.25, 6.3, 9.5, 8.2), { id: "d1", k: "desk", x: 10.05, y: 11.15, r: 0 }]);
    const applied = settled(doc, building({ exits }), "access.aisle.width").doc;
    assert.equal(find(applied, "d1"), undefined);
  });

  test("one run fixes several issues in place and lists building limits", () => {
    const context = building({ ...ctx, staircases: 0 });
    const doc = floor(24, 12, [room("e1", "cabin", 4, 2, 4, 4, { dw: 0.7, ds: "out" }), room("e2", "meeting", 12, 2, 4, 4, { door: "n" }), room("e3", "pantry", 20, 0.7, 1.4, 1.4)]);
    const run = fixEachGuideline(doc, context, deriveBrief(24, 12), "B", 1);
    assert.ok(run.changed);
    assert.equal(run.context, context);
    assert.equal(run.outcome.after, 1);
    assert.ok(run.outcome.solved.length >= 4);
    assert.deepEqual(run.outcome.remaining.map((item) => [item.topic, item.building]), [["egress.stair.capacity", true], ["space.lobby.area", true], ["space.stair.room", true], ["space.sitout.area", true]]);
    assert.deepEqual(run.doc.ents.map((entity) => entity.id), ["e1", "e2", "e3"]);
    assert.equal(run.doc.notes.filter((note) => note.startsWith("Checked against")).length, 1);
  });

  test("rooms on uploaded plans stay where they are", () => {
    const ents = [room("e1", "cabin", 4, 0.7, 1.4, 1.4), room("e2", "meeting", 12, 2, 4, 4, { door: "n" })];
    const doc = floor(24, 12, ents, ["Converted from plan.dxf."]);
    const run = fixEachGuideline(doc, ctx, deriveBrief(24, 12), "B", 1);
    for (const before of ents) {
      const after = find(run.doc, before.id)!;
      assert.deepEqual([rect(after), after.door], [rect(before), before.door]);
    }
    assert.ok(run.outcome.remaining.filter((item) => !["space.lobby.area", "space.stair.room", "space.sitout.area", "access.walking.clearance"].includes(item.topic)).every((item) => !item.building));
  });

  test("all options share the exits added by auto-fix", () => {
    const brief = deriveBrief(30, 18);
    const options = compliantOptions(brief, 1, building());
    const one = building({ exits: [placeExit(15, 18, 30, 18, "x1")] });
    const run = fixAllLayouts(options, one, brief, 2);
    assert.ok(run.changed);
    assert.ok(run.context.exits.length >= 2);
    for (const doc of Object.values(run.options)) assert.deepEqual(fixable(evaluateCompliance(doc, run.context)), []);
    assert.deepEqual(run.outcomes.map((item) => item.after), [0, 0, 0]);
    const again = fixAllLayouts(run.options, run.context, brief, 3);
    assert.equal(again.changed, false);
  });

  test("a feasible headcount is offered only when it helps", () => {
    const crowded = evaluateCompliance(floor(50, 40), building({ staircases: 2, headcount: 600 }));
    assert.equal(feasibleHeadcount(crowded, floor(50, 40)), 300);
    const large = floor(100, 40);
    assert.equal(feasibleHeadcount(evaluateCompliance(large, building({ staircases: 2, headcount: 600 })), large), null);
  });

  test("building limits do not change generated layouts", () => {
    const brief = deriveBrief(20, 14);
    const strip = (doc: LayoutDoc) => doc.ents.map(({ k, x, y }) => [k, x, y]);
    const doc = compliantLayout(brief, "B", 1, building({ ceilingHeight: 2 }));
    assert.equal(status(doc, building({ ceilingHeight: 2 }), "space.ceiling.height"), "fail");
    assert.deepEqual(strip(doc), strip(compliantLayout(brief, "B", 1, building())));
  });
});
