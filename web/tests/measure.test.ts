import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { metrics } from "../src/studio/analysis";
import { generateOptions } from "../src/studio/layout";
import { measurePlan } from "../src/studio/measurePlan";
import type { Brief, Look } from "../src/studio/types";

const look: Look = { floor: "oak", acc: "sage", light: "neutral" };
const brief: Brief = { W: 30, D: 18, ws: 48, meet: 3, cab: 3, booth: 2, budget: 16_000_000, density: 140 };

describe("measurements panel", () => {
  test("lists floor size, room dimensions and walk totals", () => {
    const doc = generateOptions(brief, 1).B;
    const stats = metrics(doc, look, {}, brief.budget);
    const report = measurePlan(doc, stats);
    assert.equal(report.width, 30);
    assert.equal(report.depth, 18);
    assert.equal(report.area, 540);
    assert.ok(report.rooms.length >= 4);
    assert.ok(report.rooms.every((room) => room.width > 0 && room.depth > 0 && room.area > 0));
    assert.equal(report.longestWalk, stats.W.max);
    assert.equal(report.routed, stats.W.routes.length);
    assert.equal(report.blocked, stats.W.cut.length);
  });
});
