import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { metrics } from "../src/studio/analysis";
import { generateOptions } from "../src/studio/layout";
import type { Brief, Look } from "../src/studio/types";

const look: Look = { floor: "oak", acc: "sage", light: "neutral" };
const brief: Brief = { W: 30, D: 18, ws: 48, meet: 3, cab: 3, booth: 2, budget: 16_000_000, density: 140 };

describe("walk to exit", () => {
  test("Optimized bench seats get a route and a non-zero longest walk", () => {
    const options = generateOptions(brief, 1);
    const walking = metrics(options.A, look, {}, brief.budget).W;
    const seats = options.A.ents.filter((entity) => entity.k === "desk" || entity.k === "bench");
    assert.ok(seats.length > 0);
    assert.ok(walking.max > 0, `longest walk stayed ${walking.max}`);
    assert.ok(walking.routes.length > 0);
    assert.equal(walking.routes.length + walking.cut.length, seats.length);
    assert.ok(walking.routes.every((route) => route.points.length >= 2 && route.metres >= 0));
  });

  test("Balanced desks keep a route to the south exit", () => {
    const options = generateOptions(brief, 1);
    const walking = metrics(options.B, look, {}, brief.budget).W;
    assert.ok(walking.routes.length > 0);
    assert.ok(walking.max > 1);
  });
});
