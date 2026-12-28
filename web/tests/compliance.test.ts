import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { assumedExits, defaultContext, doorSwing, doorWidth, effectiveExits, placeExit, sanitizeContext } from "../src/compliance/context";
import { applyProjectRecord, createStudioState, parseProjectFile, sanitizeDoc } from "../src/studio/document";
import type { LayoutDoc } from "../src/studio/types";
import { BUNDLED_PACKS, jurisdictionForCity, limitValue, packChain, resolveRules, validatePacks, type Scope } from "../src/compliance/resolve";
import type { BuildingContext, RulePack } from "../src/compliance/types";

function context(patch: Partial<BuildingContext> = {}): BuildingContext {
  return { jurisdiction: "in-ka", occupancy: "E-1", construction: "1", airConditioned: true, sharedToilets: false, exits: [], core: [], ...patch };
}

function scope(patch: Partial<BuildingContext> = {}, area = 600, occupants = 60): Scope {
  return { context: context(patch), area, occupants };
}

describe("compliance rule packs", () => {
  test("bundled packs are valid", () => {
    assert.deepEqual(validatePacks(BUNDLED_PACKS), []);
  });

  test("a state pack extends the national pack", () => {
    assert.deepEqual(packChain("in-ka").map((pack) => pack.id), ["in", "in-ka"]);
    assert.equal(jurisdictionForCity("Mysuru"), "in-ka");
    assert.equal(jurisdictionForCity("Pune"), "in");
  });

  test("the stricter limit wins and both sources are cited", () => {
    const rules = resolveRules(scope({ sprinklered: true }));
    const deadEnd = rules.rules.find((rule) => rule.topic === "egress.deadend.length")!;
    assert.equal(deadEnd.packId, "in");
    assert.equal(deadEnd.alsoCited[0].clause, "5.2.4.3(2)");
    const capacity = rules.rules.find((rule) => rule.topic === "egress.exit.capacity")!;
    assert.equal(capacity.packId, "in-ka");
  });

  test("an override replaces the parent rule", () => {
    const base = BUNDLED_PACKS[0].rules.find((rule) => rule.topic === "egress.exit.count")!;
    const city: RulePack = {
      id: "in-ka-test",
      name: "Test city",
      version: "1",
      jurisdiction: { country: "IN", state: "KA", city: "Testville" },
      extends: "in-ka",
      effectiveFrom: "2020-01-01",
      status: "published",
      rules: [{ ...base, merge: "override", limit: { op: ">=", value: 1, unit: "exits" } }],
    };
    const packs = [...BUNDLED_PACKS, city];
    assert.equal(jurisdictionForCity("testville", packs), "in-ka-test");
    const rule = resolveRules(scope({ jurisdiction: "in-ka-test" }), packs).rules.find((item) => item.topic === base.topic)!;
    assert.equal(rule.limit?.value, 1);
  });

  test("limits support tables, scaling, and modifiers", () => {
    assert.equal(limitValue({ op: "<=", unit: "m", table: { by: "occupancy", values: { "E-3": 20 }, default: 30 } }, scope({ occupancy: "E-3" })), 20);
    assert.equal(limitValue({ op: ">=", unit: "m", per: { of: "occupants", factor: 0.01, min: 1.5 } }, scope({}, 100, 100)), 1.5);
    assert.equal(limitValue({ op: "<=", unit: "m", value: 30, modifiers: [{ when: { sprinklered: true }, multiply: 1.5 }] }, scope({ sprinklered: true })), 45);
  });

  test("broken packs are rejected", () => {
    const broken = { ...BUNDLED_PACKS[1], extends: "missing" };
    assert.ok(validatePacks([BUNDLED_PACKS[0], broken]).some((error) => error.includes("unknown pack")));
  });
});

function floor(W: number, D: number, ents: LayoutDoc["ents"] = []): LayoutDoc {
  return { W, D, ents, fin: "signature", notes: [] };
}

describe("building context", () => {
  test("new studios take their jurisdiction from the project city", () => {
    const project = { name: "Office", city: "Pune", area_sqft: 4200, seats: 40, finish_level: "standard" };
    const state = createStudioState(project);
    assert.equal(state.building?.jurisdiction, "in");
    const moved = applyProjectRecord(state, { ...project, city: "Mysuru" }, false, true);
    assert.equal(moved.building?.jurisdiction, "in-ka");
  });

  test("older documents gain a default context and saved context survives", () => {
    const state = createStudioState();
    const legacy = { ...state, building: undefined };
    assert.deepEqual(createStudioState(undefined, legacy).building, defaultContext());
    const building = { ...defaultContext(), sprinklered: true, ceilingHeight: 2.7, exits: [placeExit(5, 17.6, 30, 18, "x1")] };
    const file = parseProjectFile(JSON.stringify({ app: "reaim", ...state, building }));
    assert.deepEqual(createStudioState(undefined, file).building, building);
    assert.equal(building.exits[0].y, 18);
  });

  test("invalid context values fall back to defaults", () => {
    const cleaned = sanitizeContext({ jurisdiction: "nowhere", occupancy: "Z", exits: [{ x: "bad" }], ceilingHeight: 99 });
    assert.equal(cleaned.jurisdiction, "in-ka");
    assert.equal(cleaned.occupancy, "E-1");
    assert.equal(cleaned.exits.length, 0);
    assert.equal(cleaned.ceilingHeight, 20);
  });

  test("assumed exits avoid enclosed rooms and sit apart", () => {
    const doc = floor(30, 18, [{ id: "e1", k: "meeting", x: 15, y: 16, r: 0, w: 10, d: 4, wall: "glass", door: "n" }]);
    const exits = assumedExits(doc);
    assert.equal(exits.length, 2);
    assert.ok(exits.every((exit) => exit.assumed));
    assert.ok(exits.every((exit) => !(exit.y === 18 && exit.x > 10 && exit.x < 20)));
    assert.ok(Math.hypot(exits[0].x - exits[1].x, exits[0].y - exits[1].y) > 15);
    const placed = effectiveExits(context({ exits: [placeExit(0.2, 5, 30, 18, "x1")] }), doc);
    assert.equal(placed.length, 1);
    assert.equal(placed[0].side, "w");
  });

  test("door width and swing are kept on rooms", () => {
    const doc = sanitizeDoc(floor(10, 10, [{ id: "e1", k: "cabin", x: 3, y: 3, r: 0, w: 3, d: 3, dw: 1.1, ds: "out" }]));
    assert.equal(doorWidth(doc.ents[0]), 1.1);
    assert.equal(doorSwing(doc.ents[0]), "out");
    assert.equal(doorWidth({ id: "e2", k: "cabin", x: 0, y: 0, r: 0 }), 0.9);
  });
});
