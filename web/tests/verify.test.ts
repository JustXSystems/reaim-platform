import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { planVerifyReport } from "../src/studio/verifyPlan";
import type { LayoutDoc } from "../src/studio/types";

const doc: LayoutDoc = {
  W: 12,
  D: 8,
  fin: "signature",
  notes: [],
  ents: [
    { id: "r1", k: "reception", x: 3, y: 2, r: 0, w: 5, d: 3.2, door: "s", wall: "open", name: "Reception" },
    { id: "r2", k: "meeting", x: 8.5, y: 2, r: 0, w: 5, d: 3.2, door: "w", wall: "glass", name: "Meeting" },
    { id: "r3", k: "wc", x: 2, y: 6, r: 0, w: 2.4, d: 2.4, door: "e", wall: "solid", name: "WC" },
  ],
};

describe("converted plan verify", () => {
  test("lists scale, rooms, walls and doors", () => {
    const report = planVerifyReport(doc, 0);
    assert.equal(report.width, 12);
    assert.equal(report.depth, 8);
    assert.equal(report.rooms.length, 3);
    assert.equal(report.doors, 2);
    assert.equal(report.walls, 2);
    assert.equal(report.rooms[1].door, "door left");
    assert.equal(report.rooms[0].door, "open zone");
    assert.equal(report.rooms[1].area, 16);
  });
});
