import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { swapFurniture } from "../src/studio/editPlan";
import type { LayoutDoc } from "../src/studio/types";

const doc = (): LayoutDoc => ({
  W: 12,
  D: 8,
  fin: "signature",
  notes: [],
  ents: [
    { id: "room-1", k: "meeting", x: 3, y: 3, r: 0, w: 4, d: 3, door: "s", wall: "glass", name: "Meeting" },
    { id: "desk-a", k: "desk", x: 2, y: 6, r: 0 },
    { id: "desk-b", k: "desk", x: 8, y: 6, r: 1 },
  ],
});

describe("2D furniture swap", () => {
  test("swaps positions and rotation of two furniture items", () => {
    const next = swapFurniture(doc(), "desk-a", "desk-b");
    assert.ok(next);
    const left = next!.ents.find((item) => item.id === "desk-a")!;
    const right = next!.ents.find((item) => item.id === "desk-b")!;
    assert.equal(left.x, 8);
    assert.equal(left.y, 6);
    assert.equal(left.r, 1);
    assert.equal(right.x, 2);
    assert.equal(right.y, 6);
    assert.equal(right.r, 0);
    const room = next!.ents.find((item) => item.id === "room-1")!;
    assert.equal(room.x, 3);
    assert.equal(room.y, 3);
  });

  test("leaves rooms unmoved", () => {
    assert.equal(swapFurniture(doc(), "room-1", "desk-a"), null);
  });
});
