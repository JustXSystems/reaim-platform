import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { compliantPlan } from "../src/compliance/generate";
import { clashes } from "../src/studio/analysis";
import { isRoom } from "../src/studio/catalog";
import { crossesRing } from "../src/studio/collide";
import { addCorner, addPolygonRoom, isFixedRoom, isSoundRing, moveCorner, removeCorner, reshapeRoom, shiftEntity, snapPoint, snapTurn, swapFurniture, turnEntity } from "../src/studio/editPlan";
import { doorAt, footprint } from "../src/studio/geometry";
import { pointInPolygon, polygonArea } from "../src/studio/roomShape";
import type { Brief, LayoutDoc } from "../src/studio/types";
import { buildingShell, structure } from "./shellFixture";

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

describe("rooms of any shape", () => {
  const room = (next: LayoutDoc | null | undefined) => next!.ents.find((item) => item.id === "room-1")!;

  test("corners move, appear, and disappear, and the door stays where it was", () => {
    const start = doc();
    const door = doorAt(start.ents[0]);
    const moved = moveCorner(start, "room-1", 1, 6, 0.5);
    assert.deepEqual(room(moved).poly![1], [6, 0.5]);
    assert.equal(room(moved).w, 5);
    assert.ok(Math.hypot(doorAt(room(moved)).x - door.x, doorAt(room(moved)).y - door.y) < 0.01);
    const added = addCorner(moved!, "room-1", 0, 3, 0.8);
    assert.equal(room(added).poly!.length, 5);
    assert.deepEqual(room(removeCorner(added!, "room-1", 1)).poly, room(moved).poly);
    assert.equal(start.ents[0].poly, undefined);
  });

  test("an outline that crosses itself or encloses nothing is refused", () => {
    assert.equal(moveCorner(doc(), "room-1", 0, 3, 6), null);
    assert.equal(isSoundRing([[0, 0], [4, 4], [4, 0], [0, 4]]), false);
    assert.equal(isSoundRing([[0, 0], [4, 0], [2, 0]]), false);
    assert.equal(isSoundRing([[0, 0], [5, 0], [5, 2], [2, 2], [2, 5], [0, 5]]), true);
    const triangle = reshapeRoom(doc(), "room-1", [[1, 1], [5, 1], [3, 5]]);
    assert.equal(removeCorner(triangle!, "room-1", 0), null);
  });

  test("a room turns to any angle with its door and contents", () => {
    const start = doc();
    start.ents.push({ id: "table", k: "meet4", x: 3.5, y: 3, r: 0 });
    const next = turnEntity(start, "room-1", 0.5);
    assert.ok(Math.abs(polygonArea(room(next).poly!) - 12) < 0.01);
    const table = next!.ents.find((item) => item.id === "table")!;
    assert.equal(table.r, 0.5);
    assert.ok(Math.abs(Math.hypot(table.x - 3, table.y - 3) - 0.5) < 0.01);
    const before = doorAt(start.ents[0]);
    const after = doorAt(room(next));
    assert.ok(Math.abs(Math.hypot(after.x - 3, after.y - 3) - Math.hypot(before.x - 3, before.y - 3)) < 0.02);
    const quarter = room(turnEntity(start, "room-1", 1));
    assert.deepEqual([quarter.w, quarter.d, quarter.door, quarter.poly], [3, 4, "w", undefined]);
  });

  test("moving a room moves its outline", () => {
    const next = room(addCorner(doc(), "room-1", 0, 3, 0.8));
    const area = polygonArea(next.poly!);
    shiftEntity(next, 1.5, -0.2);
    assert.ok(Math.abs(polygonArea(next.poly!) - area) < 1e-6);
    assert.ok(pointInPolygon([next.x, next.y], next.poly!));
  });

  test("points snap to corners and walls, and angles to the walls around", () => {
    assert.deepEqual(snapPoint(doc(), 1.1, 1.4, 0.3), [1, 1.5]);
    assert.deepEqual(snapPoint(doc(), 3.02, 1.6, 0.3), [3.02, 1.5]);
    assert.deepEqual(snapPoint(doc(), 9.013, 6.98, 0.3), [9, 7]);
    const slanted = turnEntity(doc(), "room-1", 0.2)!;
    const chair = { id: "c", k: "arm" as const, x: 3, y: 3, r: 0 };
    assert.ok(Math.abs(snapTurn(slanted, chair, 1.22) - 1.2) < 0.002);
    assert.ok(Math.abs(snapTurn(doc(), { ...chair, x: 10 }, 0.49) - 0.5) < 1e-4);
  });

  test("rooms of the drawn building cannot be reshaped or turned", () => {
    const drawn = structure(buildingShell());
    const fixed = drawn.ents.find((item) => isFixedRoom(drawn, item))!;
    assert.ok(fixed);
    assert.equal(moveCorner(drawn, fixed.id, 0, 2, 2), null);
    assert.equal(turnEntity(drawn, fixed.id, 1), null);
  });

  test("Generate keeps a room drawn by hand and plans around it", () => {
    const drawn = structure(buildingShell());
    const ring: Array<[number, number]> = [[4.6, 7], [7.2, 7], [7.2, 9], [5.8, 9], [5.8, 11], [4.6, 11]];
    const added = addPolygonRoom(drawn, ring, "focus")!;
    assert.ok(added);
    assert.deepEqual(clashes(added.doc), []);
    for (const option of ["A", "B", "C"] as const) {
      const out = compliantPlan({ W: 16, D: 12, ws: 4, cab: 0, meet: 0, booth: 0 } as Brief, option, added.doc);
      const kept = out.ents.find((item) => item.id === added.id)!;
      assert.deepEqual(kept.poly, ring);
      for (const item of out.ents) if (!isRoom(item)) assert.ok(!crossesRing(footprint(item), ring), `${item.k} at ${item.x}, ${item.y}`);
      assert.deepEqual(clashes(out), []);
    }
  });
});
