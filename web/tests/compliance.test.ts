import assert from "node:assert/strict";
import { describe, test } from "node:test";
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
