import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { assumedExits, defaultContext, doorSwing, doorWidth, effectiveExits, placeExit, sanitizeContext, tenantStairCount } from "../src/compliance/context";
import { applyProjectRecord, createStudioState, parseProjectFile, sanitizeDoc } from "../src/studio/document";
import { evaluateCompliance, snapshotReport } from "../src/compliance/evaluate";
import { buildFacts, copyFacts, exitWidthPass } from "../src/compliance/facts";
import { routesFrom } from "../src/compliance/measures/egress";
import { complianceCsv, sanitizeReport } from "../src/compliance/export";
import { metrics } from "../src/studio/analysis";
import { boqWorkbook, planDxf } from "../src/studio/exportPlan";
import { sheetSvg } from "../src/studio/sheet";
import { constraintsFor, fixtureRates, waterClosets } from "../src/compliance/constraints";
import { applyGuideline, canApply } from "../src/compliance/apply";
import { applyAndRebuild, compliantLayout, compliantOptions, compliantPlan, fixEachGuideline, repairCompliant } from "../src/compliance/generate";
import { groupResults, nbcCompliance, summaryText, valueText } from "../src/compliance/present";
import { repairLayout } from "../src/compliance/repair";
import { hit, rect } from "../src/studio/geometry";
import { deriveBrief } from "../src/knowledge/rules";
import { layoutFromBrief } from "../src/studio/layout";
import { architectProgram } from "../src/studio/program";
import { MEASURE_IDS } from "../src/compliance/measures";
import type { Entity, LayoutDoc } from "../src/studio/types";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { countFixtures, fixtureForBlock, fixtureName } from "../src/studio/fixtures";
import { applyPlanLabels, classifyLabel, drawingFixtures } from "../src/studio/planLabels";
import { urinalsFor } from "../src/compliance/measures/interior";
import { activatePacks, activePacks, usablePacks } from "../src/compliance/resolve";
import { resetRuleState, setRuleOn } from "../src/compliance/ruleState";
import { BUNDLED_PACKS, jurisdictionForCity, limitValue, packChain, resolveRules, validatePacks, type Scope } from "../src/compliance/resolve";
import type { BuildingContext, ExitPoint, RulePack } from "../src/compliance/types";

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

  test("web and API share the same packs", () => {
    const api = JSON.parse(readFileSync(new URL("../../api/app/compliance_packs.json", import.meta.url), "utf8"));
    assert.deepEqual(api.packs, BUNDLED_PACKS);
  });

  test("a published pack version keeps its content", () => {
    // Existing databases ignore edits to a published version. Give a changed pack a new version and a later date.
    const published: Record<string, string> = { "in@2026.3": "72312970f44c6950", "in-ka@2026.1": "ae852c96460eb35b", "in-ka-bengaluru@2026.1": "fd26f2b214ce3351" };
    for (const pack of BUNDLED_PACKS) {
      const key = `${pack.id}@${pack.version}`;
      assert.equal(createHash("sha256").update(JSON.stringify(pack)).digest("hex").slice(0, 16), published[key], `${key} changed without a new version`);
    }
    const stale = BUNDLED_PACKS.map((pack) => ({ ...pack, version: "2016.1", effectiveFrom: "2016-01-01" }));
    activatePacks(stale);
    assert.deepEqual(activePacks(), BUNDLED_PACKS);
    activatePacks(null);
  });

  test("planning rules of thumb are not cited as NBC clauses", () => {
    for (const topic of ["egress.stair.capacity", "access.aisle.width", "access.facade.clearance", "space.lobby.area", "space.stair.room", "space.sitout.area", "space.free.area", "access.walking.clearance"]) {
      assert.doesNotMatch(BUNDLED_PACKS[0].rules.find((rule) => rule.topic === topic)!.source.code, /^NBC/);
    }
  });

  test("invalid remote packs fall back to the bundled packs", () => {
    assert.equal(usablePacks([]), null);
    assert.equal(usablePacks([{ ...BUNDLED_PACKS[1], extends: "missing" }]), null);
    const remote = BUNDLED_PACKS.slice(0, 2);
    activatePacks(remote);
    assert.equal(activePacks(), remote);
    activatePacks(null);
    assert.equal(activePacks(), BUNDLED_PACKS);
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

  test("a disabled pack rule falls back to the parent pack", () => {
    resetRuleState();
    try {
      setRuleOn("in-ka", "egress.exit.capacity", false);
      const capacity = resolveRules(scope()).rules.find((rule) => rule.topic === "egress.exit.capacity")!;
      assert.equal(capacity.packId, "in");
      setRuleOn("in", "egress.exit.capacity", false);
      assert.equal(resolveRules(scope()).rules.some((rule) => rule.topic === "egress.exit.capacity"), false);
    } finally {
      resetRuleState();
    }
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

const FIXTURE_FAILS = new Set(["sanitation.wc.count", "sanitation.fixtures", "access.toilet.size"]);

function escapeFails(report: ReturnType<typeof evaluateCompliance>) {
  return report.results.filter((result) => result.status === "fail" && !FIXTURE_FAILS.has(result.topic)).map((result) => result.topic);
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
    assert.equal(sanitizeContext({ staircases: 2, headcount: 600 }).staircases, 2);
    assert.equal(sanitizeContext({ staircases: 2, headcount: 600 }).headcount, 600);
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

describe("egress checks", () => {
  const exits = (W: number, D: number): ExitPoint[] => [
    { id: "x1", x: 0, y: D / 2, width: 1.2, kind: "door", swing: "out" },
    { id: "x2", x: W, y: D / 2, width: 1.2, kind: "door", swing: "out" },
  ];
  const check = (doc: LayoutDoc, patch: Partial<BuildingContext> = {}) => {
    const report = evaluateCompliance(doc, context({ exits: exits(doc.W, doc.D), ...patch }));
    return (topic: string) => report.results.find((result) => result.topic === topic)!;
  };
  const room = (id: string, x: number, y: number, w: number, d: number, door: Entity["door"] = "s"): Entity => ({ id, k: "meeting", x, y, r: 0, w, d, wall: "solid", door });

  test("every rule uses a known measure", () => {
    assert.deepEqual(validatePacks(BUNDLED_PACKS, MEASURE_IDS), []);
  });

  test("an open floor with two exits passes", () => {
    const report = evaluateCompliance(floor(20, 12, [room("e1", 3, 2, 4, 4)]), context({ exits: exits(20, 12), sharedToilets: true }));
    assert.equal(report.counts.fail, 0, JSON.stringify(report.results.filter((r) => r.status === "fail")));
    assert.equal(report.occupants, 24);
  });

  test("exit count, width, swing, and capacity fail when undersized", () => {
    const result = check(floor(40, 30), { exits: [{ id: "x1", x: 0, y: 10, width: 0.8, kind: "door", swing: "in" }] });
    assert.equal(result("egress.exit.count").status, "fail");
    assert.equal(result("egress.exit.width").status, "fail");
    assert.equal(result("egress.exit.swing").status, "fail");
    assert.equal(result("egress.exit.capacity").status, "fail");
    assert.equal(check(floor(40, 30))("egress.exit.capacity").status, "pass");
  });

  test("travel distance fails on a long floor and allows sprinklers", () => {
    const doc = floor(80, 10);
    assert.equal(check(doc)("egress.travel.distance").status, "fail");
    assert.equal(check(doc, { sprinklered: true })("egress.travel.distance").status, "pass");
    assert.equal(check(floor(40, 10))("egress.travel.distance").status, "pass");
  });

  test("a long dead-end corridor fails", () => {
    const doc = floor(30, 10, [room("e1", 15, 2, 30, 4, "s"), room("e2", 15, 8, 30, 4, "n")]);
    const same = exits(30, 10).map((exit, i) => ({ ...exit, x: 0, y: 4.6 + i * 0.8 }));
    assert.equal(check(doc, { exits: same })("egress.deadend.length").status, "fail");
    assert.equal(check(doc)("egress.deadend.length").status, "pass");
  });

  test("a narrow corridor fails and a wide one passes", () => {
    const narrow = floor(20, 9, [room("e1", 10, 2, 20, 4, "s"), room("e2", 10, 7, 20, 4, "n")]);
    assert.equal(check(narrow)("egress.corridor.width").status, "fail");
    const wide = floor(20, 10.4, [room("e1", 10, 2, 20, 4, "s"), room("e2", 10, 8.4, 20, 4, "n")]);
    assert.equal(check(wide)("egress.corridor.width").status, "pass");
  });

  test("a room whose door opens onto another room is unreachable", () => {
    const doc = floor(20, 12, [room("e1", 5, 2, 4, 4, "s"), room("e2", 5, 6, 4, 4, "s")]);
    const result = check(doc)("egress.reachability");
    assert.equal(result.status, "fail");
    assert.deepEqual(result.entityIds, ["e1"]);
    assert.equal(check(floor(20, 12, [room("e1", 5, 2, 4, 4, "s")]))("egress.reachability").status, "pass");
  });

  test("a workstation approach narrower than 1.2 m fails", () => {
    const exits: ExitPoint[] = [
      { id: "x1", x: 4, y: 0, width: 1.2, kind: "door", swing: "out" },
      { id: "x2", x: 16, y: 0, width: 1.2, kind: "door", swing: "out" },
    ];
    const tight = floor(20, 12, [
      room("e1", 4.8, 6.3, 9.6, 8.2, "s"),
      room("e2", 15.25, 6.3, 9.5, 8.2, "s"),
      { id: "d1", k: "desk", x: 10.05, y: 11.15, r: 0 },
    ]);
    assert.equal(check(tight, { exits })("access.aisle.width").status, "fail");
    const wide = floor(20, 12, [
      room("e1", 4.55, 6.3, 9.1, 8.2, "s"),
      room("e2", 15.45, 6.3, 9.1, 8.2, "s"),
      { id: "d1", k: "desk", x: 10, y: 11.15, r: 0 },
    ]);
    assert.equal(check(wide, { exits })("access.aisle.width").status, "pass");
    const open = floor(20, 12, [{ id: "d1", k: "desk", x: 8, y: 6, r: 0 }]);
    assert.equal(check(open)("access.aisle.width").status, "pass");
  });

  test("furniture closer than 0.65 m to the facade fails", () => {
    const tight = floor(20, 12, [{ id: "d1", k: "desk", x: 0.4, y: 6, r: 0 }]);
    assert.equal(check(tight)("access.facade.clearance").status, "fail");
    const clear = floor(20, 12, [{ id: "d1", k: "desk", x: 4, y: 6, r: 0 }]);
    assert.equal(check(clear)("access.facade.clearance").status, "pass");
    const wall = floor(20, 12, [{ id: "d1", k: "desk", x: 4, y: 6, r: 0 }, { id: "p1", k: "psolid", x: 5, y: 0.1, r: 0, len: 6 }]);
    assert.equal(check(wall)("access.facade.clearance").status, "pass");
  });

  test("600 people with 2 tenant staircases fail and 300 people pass", () => {
    const crowded = evaluateCompliance(floor(40, 20), context({ exits: exits(40, 20), staircases: 2, headcount: 600, sharedToilets: true }));
    const stair = crowded.results.find((result) => result.topic === "egress.stair.capacity")!;
    assert.equal(stair.status, "fail");
    assert.equal(stair.measured, 600);
    assert.equal(stair.required, 300);
    assert.match(stair.message, /300/);
    assert.match(stair.message, /4 staircases/);
    const feasible = evaluateCompliance(floor(40, 20), context({ exits: exits(40, 20), staircases: 2, headcount: 300, sharedToilets: true }));
    assert.equal(feasible.results.find((result) => result.topic === "egress.stair.capacity")?.status, "pass");
  });

  test("tenant staircases are counted from cores and stair exits, not assumed doors", () => {
    const doc = floor(30, 18, [{ id: "s1", k: "other", x: 4, y: 3, r: 0, w: 3, d: 4, wall: "solid", door: "s", name: "Stair 1" }]);
    assert.equal(tenantStairCount(context(), doc), 1);
    assert.equal(
      tenantStairCount(
        context({
          core: [
            { id: "c1", kind: "stair", x: 1, y: 1, w: 3, d: 3 },
            { id: "c2", kind: "stair", x: 26, y: 1, w: 3, d: 3 },
          ],
        }),
        floor(30, 18),
      ),
      2,
    );
    assert.equal(
      tenantStairCount(
        context({
          exits: [
            { id: "x1", x: 0, y: 9, width: 1.2, kind: "stair", swing: "out" },
            { id: "x2", x: 30, y: 9, width: 1.2, kind: "stair", swing: "out" },
          ],
        }),
        floor(30, 18),
      ),
      2,
    );
    const assumed = assumedExits(floor(30, 18));
    assert.equal(tenantStairCount(context({ exits: assumed }), floor(30, 18)), undefined);
    assert.equal(evaluateCompliance(floor(30, 18), context({ exits: assumed, headcount: 600 })).results.find((result) => result.topic === "egress.stair.capacity")?.status, "needs_input");
  });
});

describe("compliance constraints", () => {
  test("constraints come from the resolved rules", () => {
    const limits = constraintsFor(30, 18, 40, context());
    assert.equal(limits.corridor, 1.5);
    assert.equal(limits.aisle, 1.2);
    assert.equal(limits.facade, 0.7);
    assert.equal(limits.exitWidth, 1.2);
    assert.equal(limits.deadEnd, 15);
    assert.equal(limits.pantryArea, 5);
    assert.equal(limits.pantryWidth, 1.8);
    assert.equal(limits.toiletMin, 1.1);
    assert.equal(waterClosets(54), 4);
    assert.equal(limits.toiletArea, 0);
    assert.deepEqual(limits.accessibleToilet, { w: 2.2, d: 2.3 });
    assert.equal(constraintsFor(30, 18, 40, context({ sharedToilets: true })).toiletArea, 0);
    assert.equal(constraintsFor(30, 18, 40, context({ sharedToilets: true })).accessibleToilet, null);
  });

  test("generated rooms take sizes from the active jurisdiction", () => {
    const india = constraintsFor(30, 18, 40, context({ jurisdiction: "in" }));
    const karnataka = constraintsFor(30, 18, 40, context());
    const bengaluru = constraintsFor(30, 18, 40, context({ jurisdiction: "in-ka-bengaluru" }));
    assert.deepEqual(india.accessibleToilet, { w: 2.2, d: 2.3 });
    assert.deepEqual(karnataka.accessibleToilet, { w: 2.2, d: 2.3 });
    assert.equal(karnataka.corridor, 1.5);
    assert.equal(bengaluru.corridor, 1.8);
    const rates = fixtureRates(30, 18, 40, context());
    assert.equal(rates.perMale, 25);
    assert.equal(rates.perFemale, 15);
    assert.equal(rates.perWater, 100);
    const fits = (room: Entity, size: { w: number; d: number }) => Math.min(room.w ?? 0, room.d ?? 0) + 1e-6 >= Math.min(size.w, size.d) && Math.max(room.w ?? 0, room.d ?? 0) + 1e-6 >= Math.max(size.w, size.d);
    const modest = compliantLayout(deriveBrief(16, 28), "B", 1, context());
    const large = compliantLayout(deriveBrief(48, 32), "B", 1, context());
    const modestAccess = modest.ents.find((entity) => entity.k === "accessible")!;
    const largeAccess = large.ents.find((entity) => entity.k === "accessible")!;
    assert.ok(fits(modestAccess, karnataka.accessibleToilet!));
    assert.ok(fits(largeAccess, karnataka.accessibleToilet!));
    const modestMen = modest.ents.find((entity) => entity.k === "menwc")!;
    const largeMen = large.ents.find((entity) => entity.k === "menwc")!;
    assert.ok(Math.max(largeMen.w ?? 0, largeMen.d ?? 0) > Math.max(modestMen.w ?? 0, modestMen.d ?? 0));
    assert.match(largeMen.name ?? "", /\d+ WC/);
    assert.ok(large.ents.filter((entity) => entity.k === "water").length >= Math.ceil(fixtureRates(48, 32, deriveBrief(48, 32).ws, context()).occupants / rates.perWater));
    const city = compliantLayout(deriveBrief(30, 18), "B", 1, context({ jurisdiction: "in-ka-bengaluru" }));
    assert.match(city.notes.find((note) => note.startsWith("Planned with")) ?? "", /1\.8 m escape corridors/);
    assert.ok(fits(city.ents.find((entity) => entity.k === "accessible")!, bengaluru.accessibleToilet!));
  });

  test("the program keeps the stricter value", () => {
    const brief = deriveBrief(30, 18);
    const measure = { W: 30, D: 18, area: 540 };
    const base = architectProgram(brief, measure, "A");
    const limits = constraintsFor(30, 18, brief.ws, context());
    assert.equal(architectProgram(brief, measure, "A", { ...limits, aisle: 2 }).aisle, 2);
    assert.equal(architectProgram(brief, measure, "A", { ...limits, aisle: 0.5 }).aisle, base.aisle);
    assert.ok(architectProgram(brief, measure, "A", { ...limits, roomMin: 6 }).meetings.every((room) => room.min >= 6));
  });

  test("limited layouts carry door details and do not add washrooms", () => {
    const brief = deriveBrief(30, 18);
    const limits = { ...constraintsFor(30, 18, brief.ws, context()), door: 1, reserve: false };
    const doc = layoutFromBrief(brief, "B", 1, limits);
    const rooms = doc.ents.filter((entity) => entity.w);
    assert.ok(rooms.every((room) => room.dw === 1));
    assert.equal(rooms.some((room) => room.k === "wc"), false);
    assert.ok(layoutFromBrief(brief, "B", 1).ents.every((entity) => entity.dw === undefined));
  });
});

describe("compliant generation", () => {
  for (const [W, D] of [[12, 10], [16, 28], [22, 20], [30, 18], [48, 32]]) {
    test(`a ${W} x ${D} m floor meets the escape guidelines`, () => {
      const brief = deriveBrief(W, D);
      const options = compliantOptions(brief, 1, context());
      for (const doc of Object.values(options)) {
        const report = evaluateCompliance(doc, context());
        assert.deepEqual(escapeFails(report), []);
        assert.ok(doc.ents.some((entity) => entity.k === "menwc" || entity.k === "womenwc" || entity.k === "wc"));
        assert.ok((doc.exits?.length ?? 0) >= 2);
        assert.match(doc.notes.at(-1)!, /^Checked against/);
        assert.ok(doc.notes.some((note) => note.startsWith("Planned with") && note.includes("travel") && note.includes("dead-end")));
      }
    });
  }

  test("placed exits and core areas are kept clear", () => {
    const core = { id: "c1", kind: "core" as const, x: 12, y: 0, w: 3, d: 3 };
    const building = context({ exits: [placeExit(5, 18, 30, 18, "x1"), placeExit(25, 0, 30, 18, "x2")], core: [core] });
    const doc = compliantLayout(deriveBrief(30, 18), "B", 1, building);
    assert.equal(doc.exits, undefined);
    assert.ok(doc.ents.every((entity) => !hit(rect(entity), core, 0.05)));
    const report = evaluateCompliance(doc, building);
    assert.equal(report.assumedExits, false);
    assert.deepEqual(escapeFails(report), []);
  });

  test("repair clears furniture that blocks an exit", () => {
    const building = context({ exits: [placeExit(0, 6, 20, 12, "x1"), placeExit(20, 6, 20, 12, "x2")] });
    const doc = floor(20, 12, [
      { id: "e1", k: "meeting", x: 10, y: 2, r: 0, w: 4, d: 4, wall: "solid", door: "s", dw: 0.7 },
      { id: "e2", k: "store", x: 0.6, y: 6, r: 1 },
    ]);
    const limits = constraintsFor(20, 12, 20, building);
    const repaired = repairLayout(doc, evaluateCompliance(doc, building), building, limits);
    assert.equal(repaired.doc.ents.find((entity) => entity.id === "e1")?.dw, limits.door);
    assert.ok(!repaired.doc.ents.some((entity) => entity.id === "e2"));
    assert.ok(repaired.changes.length > 0);
  });

  test("uploaded plans are furnished around reserved exits", () => {
    const plan: LayoutDoc = {
      ...floor(24, 16, [{ id: "e1", k: "meeting", x: 3, y: 2, r: 0, w: 6, d: 4, wall: "glass", door: "s" }]),
      notes: ["Converted from plan.png."],
    };
    const building = context({ sharedToilets: true });
    const doc = compliantPlan(deriveBrief(24, 16), "B", plan, 0, building);
    assert.equal(doc.ents.find((entity) => entity.id === "e1")?.door, "s");
    assert.ok((doc.exits?.length ?? 0) >= 2);
    assert.equal(evaluateCompliance(doc, building).counts.fail, 0);
  });

  test("uploaded washrooms are kept and counted", () => {
    const plan: LayoutDoc = {
      ...floor(24, 16, [
        { id: "e1", k: "meeting", x: 3, y: 2, r: 0, w: 6, d: 4, wall: "glass", door: "s" },
        { id: "e2", k: "wc", x: 20, y: 2, r: 0, w: 3, d: 3, wall: "solid", door: "s", name: "2 WC" },
        { id: "e3", k: "wc", x: 20, y: 6, r: 0, w: 2.4, d: 2.6, wall: "solid", door: "w", name: "EWC" },
        { id: "e4", k: "wc", x: 20, y: 10, r: 0, w: 2.2, d: 2.2, wall: "solid", door: "w", name: "2 Basin" },
      ]),
      notes: ["Converted from plan.png."],
    };
    const building = context({ headcount: 30 });
    const doc = compliantPlan(deriveBrief(24, 16), "B", plan, 0, building);
    assert.ok(doc.ents.some((entity) => entity.id === "e2" && entity.k === "wc"));
    assert.equal(doc.ents.filter((entity) => entity.k === "wc").length, 3);
    const report = evaluateCompliance(doc, building);
    assert.equal(report.results.find((result) => result.topic === "sanitation.wc.count")?.status, "pass");
    assert.equal(report.results.find((result) => result.topic === "sanitation.fixtures")?.status, "pass");
  });

  test("generated layouts include compliance checks", () => {
    const doc = compliantLayout(deriveBrief(30, 18), "B", 0, defaultContext());
    assert.match(doc.notes.at(-1)!, /^Checked against/);
    assert.deepEqual(sanitizeDoc(doc).exits, doc.exits);
  });

  test("a new studio starts with empty layouts", () => {
    const state = createStudioState();
    for (const option of ["A", "B", "C"] as const) {
      assert.equal(state.opt[option].ents.length, 0);
      assert.equal(state.opt[option].shell, undefined);
    }
    assert.equal(state.under, null);
    assert.equal(state.vers.length, 0);
  });
});

describe("compliance panel", () => {
  test("results are grouped with failures first", () => {
    const building = context({ exits: [placeExit(0, 6, 20, 12, "x1", 0.8)] });
    const report = evaluateCompliance(floor(20, 12), building);
    const [fire] = groupResults(report);
    assert.equal(fire.category, "fire");
    assert.equal(fire.results[0].status, "fail");
    assert.ok(groupResults(report, "fail").every((group) => group.results.every((result) => result.status === "fail")));
    const width = report.results.find((result) => result.topic === "egress.exit.width")!;
    assert.equal(valueText(width), "0.8 m \u00b7 required at least 1 m");
    assert.match(summaryText(report), /checked guidelines followed/);
    assert.equal(nbcCompliance(report).label, "Does not comply with NBC");
    const shared = evaluateCompliance(compliantLayout(deriveBrief(30, 18), "B", 1, context({ sharedToilets: true })), context({ sharedToilets: true }));
    assert.equal(nbcCompliance(shared).label, "NBC compliant");
    const stairs = evaluateCompliance(floor(40, 20), context({ exits: [{ id: "x1", x: 0, y: 10, width: 1.2, kind: "stair", swing: "out" }, { id: "x2", x: 40, y: 10, width: 1.2, kind: "stair", swing: "out" }], staircases: 2, headcount: 600, sharedToilets: true }));
    assert.match(nbcCompliance(stairs).detail, /tenant staircases/);
    const unknown = evaluateCompliance(compliantLayout(deriveBrief(30, 18), "B", 1, context()), context());
    assert.match(nbcCompliance(unknown).detail, /still need building details/);
    const washrooms = evaluateCompliance(floor(30, 18), context({ fixtures: { wc: 1 } }));
    assert.match(nbcCompliance(washrooms).detail, /washrooms/);
  });

  test("repairing an edited layout keeps a single check note", () => {
    const doc = compliantLayout(deriveBrief(30, 18), "B", 1, context());
    const exit = doc.exits![0];
    const blocked = { ...doc, ents: [...doc.ents, { id: "zz", k: "bench" as const, x: exit.x, y: exit.y - 0.8, r: 0 }] };
    const repaired = repairCompliant(blocked, context());
    assert.ok(repaired.changed);
    assert.equal(repaired.doc.notes.filter((note) => note.startsWith("Checked against")).length, 1);
  });
});

describe("compliance records and exports", () => {
  const doc = compliantLayout(deriveBrief(30, 18), "B", 1, context());
  const report = evaluateCompliance(doc, context());
  const exits = effectiveExits(context(), doc);

  test("saved versions keep their compliance report", () => {
    const state = createStudioState();
    state.vers = [{ name: "Review", ts: 1, opt: "B", doc, ap: {}, compliance: snapshotReport(report) }];
    const restored = createStudioState(undefined, parseProjectFile(JSON.stringify({ app: "reaim", ...state })));
    assert.deepEqual(restored.vers[0].compliance?.packs, report.packs);
    assert.equal(restored.vers[0].compliance?.counts.pass, report.counts.pass);
    assert.equal(sanitizeReport({ results: "bad" }), undefined);
  });

  test("exports include the compliance summary", async () => {
    assert.match(complianceCsv("Office", "B", report), /Travel distance to an exit/);
    const sheet = sheetSvg(doc, createStudioState().look, { proj: "Office", by: "" }, "B", false, { report, exits });
    assert.match(sheet, /Building guidelines/);
    assert.match(sheet, /EXIT 1/);
    assert.match(planDxf(doc, { report, exits }), /COMPLIANCE/);
    const book = await boqWorkbook("Office", "B", metrics(doc, createStudioState().look, {}, 1).Q, report).text();
    assert.match(book, /name="Compliance"/);
  });
});

describe("interior rules", () => {
  const exits: ExitPoint[] = [placeExit(0, 6, 24, 12, "x1"), placeExit(24, 6, 24, 12, "x2")];
  const check = (doc: LayoutDoc, patch: Partial<BuildingContext> = {}) => {
    const report = evaluateCompliance(doc, context({ exits, ...patch }));
    return (topic: string) => report.results.find((result) => result.topic === topic)!;
  };
  const room = (id: string, k: Entity["k"], x: number, w: number, d: number, extra: Partial<Entity> = {}): Entity => ({ id, k, x, y: d / 2, r: 0, w, d, wall: "solid", door: "s", ...extra });

  test("doors, cabins, and toilets are measured", () => {
    const doc = floor(24, 12, [room("e1", "cabin", 3, 1.5, 1.5, { dw: 0.8, ds: "out" }), room("e2", "wc", 8, 1.6, 1.8, { name: "Accessible WC" })]);
    const result = check(doc);
    assert.equal(result("access.door.width").status, "fail");
    assert.equal(result("access.door.swing").status, "warning");
    assert.equal(result("space.cabin.area").status, "fail");
    assert.equal(result("access.toilet.size").status, "fail");
    assert.equal(result("sanitation.wc.count").status, "fail");
    assert.equal(check(doc, { sharedToilets: true })("sanitation.wc.count").status, "not_applicable");
  });

  test("ceiling height needs input and depends on air-conditioning", () => {
    const doc = floor(24, 12);
    assert.equal(check(doc)("space.ceiling.height").status, "needs_input");
    assert.equal(check(doc, { ceilingHeight: 2.5 })("space.ceiling.height").status, "pass");
    assert.equal(check(doc, { ceilingHeight: 2.5, airConditioned: false })("space.ceiling.height").status, "fail");
  });

  test("compartmentation and services are flagged for review", () => {
    assert.equal(check(floor(24, 12))("fire.compartment.area").status, "pass");
    const large = evaluateCompliance(floor(60, 40), context()).results.find((result) => result.topic === "fire.compartment.area")!;
    assert.equal(large.status, "manual_review");
    assert.equal(check(floor(24, 12))("services.electrical").status, "manual_review");
  });

  test("verification checks washrooms, free space, and walking paths", () => {
    const emptyDoc = floor(30, 18);
    const empty = (topic: string) => evaluateCompliance(emptyDoc, context({ exits: [{ id: "x1", x: 0, y: 9, width: 1.2, kind: "door", swing: "out" }, { id: "x2", x: 30, y: 9, width: 1.2, kind: "door", swing: "out" }] })).results.find((result) => result.topic === topic)!;
    assert.equal(empty("space.washroom.program").status, "fail");
    assert.equal(empty("space.free.area").status, "pass");
    const doc = compliantLayout(deriveBrief(30, 18), "B", 1, context());
    const result = (topic: string) => evaluateCompliance(doc, context()).results.find((item) => item.topic === topic)!;
    assert.equal(result("space.washroom.program").status, "pass");
    assert.equal(result("access.walking.clearance").status, "pass");
    assert.equal(result("space.pantry.area").status === "fail", false);
    assert.ok(result("access.toilet.size").status === "pass" || result("access.toilet.size").status === "needs_input");
  });

  test("generated layouts add men's and women's washrooms", () => {
    const doc = compliantLayout(deriveBrief(30, 18), "B", 1, context());
    assert.ok(doc.ents.some((entity) => entity.k === "menwc"));
    assert.ok(doc.ents.some((entity) => entity.k === "womenwc"));
    assert.ok(doc.ents.some((entity) => entity.k === "accessible"));
    assert.ok(doc.ents.some((entity) => entity.k === "toilet"));
    assert.equal(compliantLayout(deriveBrief(30, 18), "B", 1, context({ sharedToilets: true })).ents.some((entity) => entity.k === "menwc"), false);
  });

  test("generated floors place the commercial facility program", () => {
    const doc = compliantLayout(deriveBrief(30, 18), "B", 1, context());
    for (const kind of ["reception", "pantry", "lounge", "storeroom", "it", "menwc", "womenwc", "accessible", "lobby", "staircase", "fireexit"] as const) {
      assert.ok(doc.ents.some((entity) => entity.k === kind), kind);
    }
    assert.ok(doc.ents.some((entity) => entity.k === "housekeep"));
    assert.ok(doc.ents.some((entity) => entity.k === "electrical"));
    assert.ok(doc.ents.filter((entity) => entity.k === "meeting" || entity.k === "board").length >= 2);
    assert.ok(doc.ents.filter((entity) => entity.k === "cabin").length >= 3);
    assert.ok(doc.ents.some((entity) => entity.k === "focus"));
    assert.ok(doc.ents.some((entity) => entity.k === "sitout"));
    assert.ok(doc.ents.some((entity) => entity.k === "booth"));
    assert.ok(doc.ents.some((entity) => entity.k === "water"));
    const large = compliantLayout(deriveBrief(48, 32), "B", 1, context());
    for (const kind of ["training", "wellness", "housekeep", "electrical", "sitout", "storeroom", "it"] as const) {
      assert.ok(large.ents.some((entity) => entity.k === kind), kind);
    }
    assert.ok(large.ents.filter((entity) => entity.k === "water").length >= 2);
    assert.ok(large.ents.some((entity) => entity.k === "focus"));
    const deep = compliantLayout(deriveBrief(16, 28), "B", 1, context());
    assert.ok(deep.ents.filter((entity) => entity.k === "cabin").length >= 2);
    assert.ok(deep.ents.some((entity) => entity.k === "meeting" || entity.k === "board"));
    assert.ok(deep.ents.some((entity) => entity.k === "storeroom"));
  });

  test("service rooms leave the commercial workplace program in place", () => {
    const doc = compliantLayout(deriveBrief(30, 18), "B", 1, context());
    const rooms = doc.ents.filter((entity) => entity.w);
    assert.ok(rooms.some((room) => room.k === "reception"));
    assert.ok(rooms.some((room) => room.k === "pantry"));
    assert.ok(rooms.filter((room) => room.k === "meeting" || room.k === "board").length >= 2);
    assert.ok(rooms.filter((room) => room.k === "cabin").length >= 3);
    assert.ok(rooms.some((room) => room.k === "lobby"));
    assert.ok(rooms.some((room) => room.k === "staircase"));
    assert.ok(rooms.some((room) => room.k === "menwc"));
    const square = compliantLayout(deriveBrief(22, 20), "B", 1, context());
    assert.ok(square.ents.some((entity) => entity.k === "reception"));
    assert.ok(square.ents.some((entity) => entity.k === "staircase"));
    assert.ok(square.ents.some((entity) => entity.k === "lobby"));
    assert.ok(square.ents.filter((entity) => entity.k === "cabin").length >= 2);
    assert.ok(doc.ents.filter((entity) => entity.k === "desk" || entity.k === "bench").length >= 18);
    for (let i = 0; i < rooms.length; i += 1) {
      for (let j = i + 1; j < rooms.length; j += 1) {
        assert.equal(hit(rect(rooms[i]), rect(rooms[j]), 0.05), false, `${rooms[i].name} overlaps ${rooms[j].name}`);
      }
    }
  });

  test("labelled WC, EWC, and basin fixtures are counted against NBC", () => {
    const labelled = floor(24, 12, [
      room("e1", "wc", 4, 2.4, 2.4, { name: "2 WC" }),
      room("e2", "wc", 8, 2.4, 2.6, { name: "EWC" }),
      room("e3", "wc", 12, 2.2, 2.2, { name: "2 Basin" }),
    ]);
    const building = { exits, headcount: 30 };
    const pass = check(labelled, building);
    assert.equal(pass("sanitation.wc.count").status, "pass");
    assert.match(pass("sanitation.wc.count").message, /comply|excess/i);
    assert.equal(pass("sanitation.fixtures").status, "pass");
    const short = check(floor(24, 12, [room("e1", "wc", 4, 2.4, 2.4, { name: "WC" })]), { exits, headcount: 60 });
    assert.equal(short("sanitation.wc.count").status, "fail");
    assert.match(short("sanitation.wc.count").message, /shortfall/i);
    const unknown = check(floor(24, 12, [room("e1", "wc", 4, 3, 3, { name: "Washroom" })]), { exits, headcount: 30 });
    assert.equal(unknown("sanitation.wc.count").status, "needs_input");
    const confirmed = check(floor(24, 12), { exits, headcount: 30, fixtures: { wc: 2, ewc: 1, basins: 2 } });
    assert.equal(confirmed("sanitation.wc.count").status, "pass");
    assert.equal(confirmed("sanitation.fixtures").status, "pass");
  });

  test("fixture labels are read in common CAD forms", () => {
    const counts = (...labels: string[]) => Object.values(countFixtures(labels));
    assert.deepEqual(counts("WC 4"), [4, 0, 0, 0]);
    assert.deepEqual(counts("EWC-4 nos, WB x 3"), [0, 4, 3, 0]);
    assert.deepEqual(counts("3 EWC 2 WB"), [0, 3, 2, 0]);
    assert.deepEqual(counts("EWC: 3, Wash basin: 2, 1 W.C."), [1, 3, 2, 0]);
    assert.deepEqual(counts("WC 1", "WC 2", "WC 3"), [3, 0, 0, 0]);
    assert.deepEqual(counts("Gents toilet 4500 x 3000 5 EWC"), [0, 5, 0, 0]);
    assert.deepEqual(counts("Handicapped toilet"), [0, 0, 0, 1]);
    assert.deepEqual(counts(fixtureName({ wc: 2, ewc: 3, basins: 4, accessible: 1 })), [2, 3, 4, 1]);
    assert.equal(classifyLabel("4 EWC")?.name, "4 EWC");
    assert.equal(classifyLabel("WB")?.kind, "wc");
    assert.equal(fixtureForBlock("SAN_EWC_01"), "EWC");
    assert.equal(fixtureForBlock("wash_basin"), "WB");
    assert.equal(fixtureForBlock("Door-900"), null);
  });

  test("every fixture label on a drawing is counted", () => {
    const labels = ["EWC", "EWC", "WB", "GENTS TOILET"].map((text, i) => ({ text, x: 10 + i * 5, y: 20 }));
    labels.push({ text: "2 WC", x: 80, y: 60 }, { text: "STAIRCASE", x: 60, y: 60 }, { text: "9 WC", x: 300, y: 60 });
    const underlay = { src: "", name: "plan", o: "B" as const, W: 10, D: 8, x: 0, y: 0, w: 10, h: 8, op: 0.3, labels, imageWidth: 100, imageHeight: 80 };
    assert.deepEqual(drawingFixtures(underlay), { wc: 2, ewc: 2, basins: 1, stairs: 1 });
    const [named] = applyPlanLabels([{ id: "R1", k: "other", x: 2, y: 2, r: 0, w: 4, d: 4, name: "Room 1" }], labels, underlay, 100, 80);
    assert.equal(named.name, "2 EWC, 1 WB");
    const result = check(floor(24, 12), { headcount: 30, drawn: drawingFixtures(underlay) });
    assert.equal(result("sanitation.wc.count").measured, 4);
    assert.equal(result("sanitation.fixtures").status, "fail");
    assert.equal(result("egress.stair.capacity").required, 150);
  });

  test("unknown fixtures need input and EWC is an ordinary water closet", () => {
    const empty = check(floor(24, 12), { headcount: 80 });
    assert.equal(empty("sanitation.wc.count").status, "needs_input");
    assert.equal(empty("sanitation.wc.count").required, 5);
    assert.equal(empty("sanitation.fixtures").required, 4);
    assert.equal(empty("access.toilet.size").status, "needs_input");
    const ewc = check(floor(24, 12, [room("e1", "wc", 4, 3, 3, { name: "EWC" })]));
    assert.equal(ewc("sanitation.fixtures").status, "needs_input");
    assert.equal(ewc("access.toilet.size").status, "needs_input");
    assert.equal(check(floor(24, 12, [room("e1", "wc", 4, 1.5, 1.5, { name: "EWC" })]))("access.toilet.size").status, "fail");
    assert.equal(check(floor(24, 12), { fixtures: { accessible: 1 } })("access.toilet.size").status, "pass");
    assert.equal(waterClosets(100, 25, 15, 30), 5);
    assert.equal(waterClosets(100), 6);
    assert.deepEqual([6, 7, 100, 150, 300].map(urinalsFor), [0, 1, 4, 6, 10]);
    assert.equal(check(floor(24, 12, [room("e1", "wc", 4, 0.8, 2)]))("space.toilet.area").status, "fail");
  });
});

describe("Bengaluru pack", () => {
  test("Bengaluru extends Karnataka and keeps the stricter limit", () => {
    assert.equal(jurisdictionForCity("Bangalore"), "in-ka-bengaluru");
    assert.deepEqual(packChain("in-ka-bengaluru").map((pack) => pack.id), ["in", "in-ka", "in-ka-bengaluru"]);
    const rules = resolveRules(scope({ jurisdiction: "in-ka-bengaluru" }));
    const route = rules.rules.find((rule) => rule.topic === "access.route.width")!;
    assert.equal(route.packId, "in-ka-bengaluru");
    assert.equal(route.alsoCited.length, 2);
    assert.equal(rules.rules.find((rule) => rule.topic === "egress.travel.distance")!.packId, "in");
    assert.equal(constraintsFor(30, 18, 40, context({ jurisdiction: "in-ka-bengaluru" })).corridor, 1.8);
  });

  test("Bengaluru layouts meet the city guidelines", () => {
    const building = context({ jurisdiction: "in-ka-bengaluru" });
    for (const [W, D] of [[16, 28], [30, 18], [48, 32]]) {
      const doc = compliantLayout(deriveBrief(W, D), "B", 1, building);
      const report = evaluateCompliance(doc, building);
      assert.deepEqual(escapeFails(report), [], `${W}x${D} ${escapeFails(report)}`);
    }
  });
});

describe("apply a guideline", () => {
  const room = (id: string, k: Entity["k"], x: number, y: number, w: number, d: number, extra: Partial<Entity> = {}): Entity => ({ id, k, x, y, r: 0, w, d, wall: "solid", door: "s", ...extra });

  test("narrow doors and small cabins are applied on the layout", () => {
    const building = context({ exits: [placeExit(0, 6, 20, 12, "x1"), placeExit(20, 6, 20, 12, "x2")] });
    const doc = floor(20, 12, [room("e1", "cabin", 4, 3, 1.4, 1.4, { dw: 0.7, ds: "out" })]);
    const doors = applyGuideline(doc, building, "access.door.width");
    assert.equal(doors.doc.ents.find((entity) => entity.id === "e1")?.dw, 0.9);
    const cabins = applyGuideline(doors.doc, building, "space.cabin.area");
    const cabin = cabins.doc.ents.find((entity) => entity.id === "e1")!;
    assert.ok((cabin.w ?? 0) * (cabin.d ?? 0) >= 3);
    const swing = applyGuideline(cabins.doc, building, "access.door.swing");
    assert.equal(swing.doc.ents.find((entity) => entity.id === "e1")?.ds, "in");
    assert.equal(canApply(evaluateCompliance(swing.doc, building).results.find((result) => result.topic === "services.electrical")!), false);
  });

  test("a long travel route is applied and washrooms are not designed", () => {
    const building = context({ exits: [placeExit(0, 5, 80, 10, "x1")] });
    const empty = floor(80, 10);
    const travel = applyGuideline(empty, building, "egress.travel.distance");
    assert.ok(travel.context.exits.length > building.exits.length);
    const toilets = applyGuideline(floor(24, 12, [room("e1", "meeting", 6, 3, 4, 4)]), context({ exits: [placeExit(0, 6, 24, 12, "x1"), placeExit(24, 6, 24, 12, "x2")] }), "access.toilet.size");
    assert.equal(toilets.doc.ents.some((entity) => entity.k === "wc"), false);
    assert.equal(toilets.changes.length, 0);
  });

  test("a narrow escape corridor is opened", () => {
    const building = context({ exits: [placeExit(0, 4.5, 20, 9, "x1"), placeExit(20, 4.5, 20, 9, "x2")] });
    const doc = floor(20, 9, [room("e1", "meeting", 10, 2, 20, 4), room("e2", "meeting", 10, 7, 20, 4)]);
    assert.equal(evaluateCompliance(doc, building).results.find((result) => result.topic === "egress.corridor.width")?.status, "fail");
    const applied = applyGuideline(doc, building, "egress.corridor.width");
    assert.ok(applied.changes.length);
    const gap = applied.doc.ents.find((entity) => entity.id === "e2")!.y - applied.doc.ents.find((entity) => entity.id === "e2")!.d! / 2 - (applied.doc.ents.find((entity) => entity.id === "e1")!.y + applied.doc.ents.find((entity) => entity.id === "e1")!.d! / 2);
    assert.ok(gap >= 1.45, String(gap));
  });

  test("applying a guideline rebuilds the layout", () => {
    const building = context({ exits: [placeExit(15, 18, 30, 18, "x1")] });
    const brief = deriveBrief(30, 18);
    const doc = compliantLayout(brief, "B", 1, context());
    const rebuilt = applyAndRebuild(doc, building, "egress.exit.count", brief, "B", 2);
    assert.ok(rebuilt.changes.some((change) => change.includes("Rebuilt")));
    assert.ok(rebuilt.context.exits.length >= 2);
    assert.deepEqual(escapeFails(evaluateCompliance(rebuilt.doc, rebuilt.context)), []);
  });

  test("fix each guideline rebuilds a floor with one exit", () => {
    const building = context({ exits: [placeExit(15, 18, 30, 18, "x1")] });
    const brief = deriveBrief(30, 18);
    const doc = compliantLayout(brief, "B", 1, context());
    const before = evaluateCompliance(doc, building).counts.fail;
    assert.ok(before > 0);
    const fixed = fixEachGuideline(doc, building, brief, "B", 3);
    assert.ok(fixed.changed);
    assert.deepEqual(escapeFails(evaluateCompliance(fixed.doc, fixed.context)), []);
    assert.equal(fixed.doc.ents.some((entity) => entity.k === "wc"), false);
  });
});

describe("layout walking fields", () => {
  test("builds each exit walk only when a check asks for it", () => {
    const doc = compliantLayout(deriveBrief(30, 18), "B", 1, context());
    const facts = buildFacts(doc, context());
    assert.ok(facts.exits.length >= 1);
    const walks = facts.perExit;
    assert.equal(walks.length, facts.exits.length);
    assert.equal(facts.perExit, walks);
    const copied = copyFacts(facts, { occupants: facts.occupants + 3 });
    assert.equal(copied.occupants, facts.occupants + 3);
    assert.equal(copied.perExit, walks);
    assert.equal(copied.toExit, facts.toExit);
  });

  test("reuses the widest route field while the floor stays the same", () => {
    const doc = compliantLayout(deriveBrief(30, 18), "B", 1, context());
    const facts = buildFacts(doc, context());
    const first = exitWidthPass(facts, 1.5);
    const second = exitWidthPass(copyFacts(facts), 1.5);
    assert.equal(second.field, first.field);
    const targets = facts.doors.map((door) => ({ id: door.room.id, x: door.x, y: door.y }));
    assert.deepEqual(routesFrom(facts, 1.5, targets).routes, routesFrom(facts, 1.5, targets).routes);
  });
});
