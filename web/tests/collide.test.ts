import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { defaultContext } from "../src/compliance/context";
import { buildFacts, cellAt, INF } from "../src/compliance/facts";
import { evaluateLayout } from "../src/knowledge/evaluate";
import { clashes, walk } from "../src/studio/analysis";
import { crossesRing, insideRing, overlapDepth, shellBlock } from "../src/studio/collide";
import { sanitizeDoc } from "../src/studio/document";
import { boxRing, doorAt, footprint, rect, spin, turn } from "../src/studio/geometry";
import { polygonArea, type Ring } from "../src/studio/roomShape";
import type { Entity, LayoutDoc } from "../src/studio/types";
import { buildingShell, item, structure } from "./shellFixture";

const near = (actual: number, wanted: number, slack = 1e-6) => assert.ok(Math.abs(actual - wanted) < slack, `${actual} instead of ${wanted}`);
const flat = (ents: Entity[], W = 12, D = 10): LayoutDoc => ({ W, D, ents, fin: "signature", notes: [] });
const shell = buildingShell();

describe("items at any angle", () => {
  test("quarter turns stay exact and other angles keep the length", () => {
    assert.deepEqual(turn(1, 2, 1), [-2, 1]);
    assert.deepEqual(turn(1, 2, -1), [2, -1]);
    const [x, y] = turn(1, 0, 0.5);
    near(x, Math.SQRT1_2);
    near(y, Math.SQRT1_2);
    assert.equal(spin(-0.5), 3.5);
    assert.equal(spin(4), 0);
  });

  test("the outline keeps its true size while the upright box grows", () => {
    const desk = item("desk", 5, 5, 0.5);
    near(polygonArea(footprint(desk)), 1.4 * 1.5);
    const box = rect(desk);
    near(box.w, (1.4 + 1.5) * Math.SQRT1_2);
  });

  test("a saved angle survives reload", () => {
    const doc = sanitizeDoc(flat([item("desk", 5, 5, 0.3333)]));
    near(doc.ents[0].r, 0.3333);
  });

  test("turned items clash only when their outlines overlap", () => {
    const pair = (gap: number) => {
      const [dx, dy] = turn(0, gap, 0.5);
      return clashes(flat([item("store", 5, 5, 0.5), item("store", 5 + dx, 5 + dy, 0.5)]));
    };
    assert.deepEqual(pair(0.5), [], "side by side at 45 degrees");
    assert.equal(pair(0.3).length, 1);
  });

  test("overlap depth is measured along the shallowest direction", () => {
    near(overlapDepth(boxRing(0, 0, 2, 2, 0), boxRing(1.5, 0, 2, 2, 0)), 0.5);
    assert.ok(overlapDepth(boxRing(0, 0, 2, 2, 0), boxRing(2.2, 2.2, 2, 2, 0.5)) <= 0);
  });

  test("rings of any shape hold and cut items", () => {
    const ell: Ring = [[0, 0], [6, 0], [6, 3], [3, 3], [3, 6], [0, 6]];
    assert.equal(insideRing(boxRing(1.5, 1.5, 1, 1, 0.4), ell), true);
    assert.equal(insideRing(boxRing(4.5, 4.5, 1, 1, 0), ell), false);
    assert.equal(crossesRing(boxRing(3, 3, 1, 1, 0), ell), true);
  });

  test("the door of a free-form room sits on its wall", () => {
    const room: Entity = { id: "r", k: "meeting", x: 3, y: 3, r: 0, w: 6, d: 6, door: "s", dp: 0.8, poly: [[0, 0], [6, 0], [6, 3], [3, 3], [3, 6], [0, 6]] };
    near(doorAt(room).y, 3);
    near(doorAt({ ...room, dp: 0.2 }).y, 6);
  });
});

describe("items in a drawn building", () => {
  const blockOf = (entity: Entity) => shellBlock(shell, footprint(entity, -0.03));

  test("each part of the building is told apart", () => {
    assert.equal(blockOf(item("plant", 5, 7)), null);
    assert.equal(blockOf(item("plant", 12, 9)), "outside");
    assert.equal(blockOf(item("plant", 0.2, 6)), "outside", "through the outer wall");
    assert.equal(blockOf(item("plant", 0.45, 6)), "wall");
    assert.equal(blockOf(item("plant", 3.25, 8.25)), "column");
    assert.equal(blockOf(item("plant", 8, 5)), "wall");
    assert.equal(blockOf(item("plant", 3.5, 0.7)), "door");
    assert.equal(blockOf(item("plant", 8.4, 3.5)), "door");
  });

  test("clashes name the problem", () => {
    const messages = clashes({ ...structure(shell), ents: [...structure(shell).ents, item("desk", 12, 9), item("desk", 5, 5.5, 0.3), item("sofa", 3.3, 8.2)] }).map((entry) => entry[2]);
    assert.deepEqual(messages, ["Workstation is outside the building", "Sofa stands in a column"]);
  });

  test("the front of an item must be clear of the drawn walls", () => {
    const at = (r: number) => evaluateLayout({ ...structure(shell), ents: [item("store", 0.6, 6, r)] }).clearance;
    assert.equal(at(3).issues.length, 0, "a store that faces the room");
    assert.equal(at(1).issues.length, 1, "a store that faces the wall");
  });

  test("walks and escape routes go around the real walls", () => {
    const doc = structure(shell);
    const facts = buildFacts(doc, defaultContext());
    const steps = (x: number, y: number) => facts.toExit[cellAt(facts.grid, x, y)];
    assert.equal(steps(12, 9), INF, "outside the building");
    assert.ok(steps(12, 3) < INF, "through the drawn door");
    const meeting = facts.doors.find((door) => door.room.k === "meeting")!;
    near(meeting.x, 8, 0.1);
    near(meeting.y, 3.5, 0.1);
    near(meeting.nx, -1, 0.01);
    assert.equal(walk({ ...doc, ents: [...doc.ents, item("desk", 12, 3)] }).cut.length, 0);
  });
});
