import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, test } from "node:test";
import { activateKnowledge } from "../src/knowledge/catalogSync";
import { evaluateLayout } from "../src/knowledge/evaluate";
import { deriveBrief, orderByAdjacency } from "../src/knowledge/rules";
import { KNOWLEDGE_DEFAULTS, knowledgeSnapshot } from "../src/knowledge/runtime";
import type { KnowledgeValue } from "../src/knowledge/types";
import { metrics } from "../src/studio/analysis";
import { architectFor } from "../src/studio/architects";
import { clone, FURNITURE, isRoom, ROOMS } from "../src/studio/catalog";
import { briefFromProject, createStudioState, parseProjectFile, planBrief } from "../src/studio/document";
import { analyzeFloor, generateOptions, layoutFromBrief } from "../src/studio/layout";
import { designReview } from "../src/studio/review";
import { architectProgram } from "../src/studio/program";
import type { RoomKind } from "../src/studio/types";

function refine(changes: Array<[string, string, string, KnowledgeValue]>) {
  const snapshot = clone(knowledgeSnapshot(KNOWLEDGE_DEFAULTS));
  snapshot.revision = 7;
  for (const [domain, entry, key, value] of changes) {
    assert.ok(key in snapshot.values[domain][entry], `${domain}/${entry}/${key}`);
    snapshot.values[domain][entry][key] = value;
  }
  activateKnowledge(snapshot);
}

afterEach(() => activateKnowledge(null));

describe("architectural knowledge base", () => {
  test("web and API share the same defaults", () => {
    const web = readFileSync(new URL("../src/knowledge/defaults.json", import.meta.url), "utf8");
    const api = readFileSync(new URL("../../api/app/knowledge_defaults.json", import.meta.url), "utf8");
    assert.deepEqual(JSON.parse(web), JSON.parse(api));
  });

  test("every furniture item and room has knowledge entries", () => {
    const values = knowledgeSnapshot(KNOWLEDGE_DEFAULTS).values;
    for (const kind of Object.keys(FURNITURE)) {
      assert.equal(values.dimensions[kind].width, FURNITURE[kind as keyof typeof FURNITURE].w);
      assert.equal(values.dimensions[kind].depth, FURNITURE[kind as keyof typeof FURNITURE].d);
      assert.ok(values.clearance[kind]);
    }
    for (const kind of Object.keys(ROOMS)) {
      assert.ok(values.facilities[kind]);
      assert.ok(values.allocation[kind]);
      assert.ok(Array.isArray(values.facilities[kind].kit), `${kind} needs a furniture kit`);
    }
  });

  test("the planning program is derived from floor size", () => {
    const brief = deriveBrief(30, 18);
    assert.equal(brief.ws, Math.floor(540 / 13));
    assert.equal(brief.meet, 3);
    assert.equal(brief.cab, 3);
    assert.equal(brief.booth, 3);
    assert.equal(brief.budget, 16_000_000);
    assert.ok(brief.density >= 130 && brief.density <= 150);
    const project = briefFromProject({ name: "Test", area_sqft: 4200, seats: 200, finish_level: "standard", density_sqft: 42 });
    assert.equal(project.ws, 200);
    assert.equal(project.density, 42);
    const kept = planBrief(32, 18, project);
    assert.equal(kept.ws, 200);
    assert.equal(kept.density, 42);
    const parsed = parseProjectFile(JSON.stringify({ app: "reaim", ...createStudioState(), brief: { ...project, density: 100 } }));
    assert.equal(parsed.brief?.density, 100);
    const doc = layoutFromBrief(brief, "B");
    assert.ok(doc.notes.some((note) => note.startsWith("Planned from knowledge base")));
  });

  test("refinements change the derived program and layouts", () => {
    refine([
      ["allocation", "density", "balanced", 10],
      ["facilities", "cabin", "enabled", false],
      ["facilities", "meeting", "wall", "solid"],
      ["dimensions", "desk", "width", 1.6],
      ["design_map", "look", "floor", "carpet"],
      ["design_map", "scheme_northline", "enabled", false],
      ["design_map", "topology", "campus_area", 500],
      ["cost", "budget", "gst", 0.1],
    ]);
    const brief = deriveBrief(30, 18);
    assert.equal(brief.ws, 54);
    assert.equal(brief.cab, 0);
    assert.equal(FURNITURE.desk.w, 1.6);
    assert.equal(ROOMS.meeting.wall, "solid");
    assert.notEqual(architectFor("A", 0).id, "northline");
    assert.equal(analyzeFloor(30, 18).topology, "campus");
    const doc = layoutFromBrief(brief, "B");
    assert.ok(!doc.ents.some((e) => e.k === "cabin"));
    assert.ok(doc.ents.filter((e) => e.k === "meeting").every((e) => e.wall === "solid"));
    assert.ok(doc.notes.includes("Planned from knowledge base revision 7."));
    const stats = metrics(doc, { floor: "oak", acc: "sage", light: "neutral" }, {}, brief.budget);
    assert.ok(Math.abs(stats.Q.gst - stats.Q.sub * 0.1) < 1);
    assert.equal(createStudioState().look.floor, "carpet");
    activateKnowledge(null);
    assert.equal(FURNITURE.desk.w, 1.4);
  });

  test("a refined furniture kit is placed in its facility", () => {
    refine([["facilities", "cabin", "kit", ["exec", "credenza"]]]);
    const doc = layoutFromBrief(deriveBrief(32, 18), "C");
    assert.ok(doc.ents.some((e) => e.k === "credenza"));
  });

  test("adjacency ordering separates conflicting rooms", () => {
    const rooms = (["wc", "it", "storeroom", "focus"] as RoomKind[]).map((k) => ({ k }));
    const ordered = orderByAdjacency(rooms).map((r) => r.k);
    assert.notEqual(Math.abs(ordered.indexOf("wc") - ordered.indexOf("it")), 1);
  });

  test("layouts report adjacency, zoning, and clearance", () => {
    const options = generateOptions(deriveBrief(32, 18));
    for (const doc of Object.values(options)) {
      const report = evaluateLayout(doc);
      for (const score of [report.adjacency.score, report.zoning.score, report.clearance.score]) {
        assert.ok(score >= 0 && score <= 1);
      }
      assert.ok(report.adjacency.total > 0);
      assert.ok(report.clearance.total > 0);
      assert.ok(doc.ents.some(isRoom));
    }
  });

  test("design review uses tunable knowledge weights", () => {
    const doc = layoutFromBrief(deriveBrief(32, 18), "B");
    const review = designReview(doc);
    assert.equal(review.criteria.length, 11);
    assert.ok(review.score >= 0 && review.score <= 1);
    for (const item of review.criteria) {
      assert.ok(item.score >= 0 && item.score <= 1);
      assert.ok(item.weight >= 0);
    }
    const escape = review.criteria.find((item) => item.key === "escape");
    assert.ok(escape);
    assert.equal(escape.weight, 1.2);
    const weighted = review.criteria.reduce((sum, item) => sum + item.score * item.weight, 0) / review.criteria.reduce((sum, item) => sum + item.weight, 0);
    assert.ok(Math.abs(review.score - weighted) < 1e-9);
    refine([["design_map", "review", "escape", 3]]);
    const tuned = designReview(doc);
    assert.equal(tuned.criteria.find((item) => item.key === "escape")?.weight, 3);
    if (Math.abs((escape?.score ?? 0) - review.score) > 0.01) assert.notEqual(tuned.score, review.score);
  });

  test("extreme refinements still generate layouts", () => {
    refine([
      ["dimensions", "desk", "width", 1.8],
      ["dimensions", "desk", "depth", 1.8],
      ["dimensions", "bench", "width", 6.4],
      ["clearance", "circulation", "aisle_balanced", 2],
      ["clearance", "circulation", "enforcement", 0.5],
      ["facilities", "reception", "enabled", false],
      ["facilities", "meeting", "enabled", false],
      ["zoning", "bands", "quiet_share", 0.3],
    ]);
    for (const [W, D] of [[12, 8], [32, 16], [16, 28], [22, 20], [48, 32]]) {
      const brief = deriveBrief(W, D);
      const options = generateOptions(brief, 1);
      for (const doc of Object.values(options)) {
        assert.ok(doc.ents.length > 0);
        assert.ok(!doc.ents.some((e) => e.k === "reception" || e.k === "meeting"));
      }
      assert.ok(architectProgram(brief, { W, D, area: W * D }, "B").seats > 0);
    }
  });
});
