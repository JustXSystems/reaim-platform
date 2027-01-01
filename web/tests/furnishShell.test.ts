import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyGuideline } from "../src/compliance/apply";
import { defaultContext } from "../src/compliance/context";
import { compliantPlan, repairCompliant } from "../src/compliance/generate";
import { clashes } from "../src/studio/analysis";
import { furnitureSpec, isRoom } from "../src/studio/catalog";
import { crossesRing, shellBlock } from "../src/studio/collide";
import { sanitizeDoc } from "../src/studio/document";
import { curvedPlate, seatsNamed } from "../src/studio/furnishShell";
import { grow, fromRings, shapesOf } from "../src/studio/planGeometry";
import { footprint } from "../src/studio/geometry";
import { settleMount } from "../src/studio/mounts";
import { fitOut } from "../src/studio/outfit";
import { pointInPolygon } from "../src/studio/roomShape";
import type { Brief, LayoutDoc, OptionId } from "../src/studio/types";
import { buildingShell, item, openFloor, structure } from "./shellFixture";

const OPTIONS: OptionId[] = ["A", "B", "C"];
const brief = (doc: LayoutDoc, ws: number) => ({ W: doc.W, D: doc.D, ws, cab: 2, meet: 2, booth: 1 }) as Brief;
const items = (doc: LayoutDoc) => doc.ents.filter((entity) => !isRoom(entity) && !furnitureSpec(entity)?.part);
const desks = (doc: LayoutDoc) => items(doc).reduce((sum, item) => sum + (item.k === "desk" || item.k === "bench" ? furnitureSpec(item).seats || 1 : 0), 0);

function sound(doc: LayoutDoc) {
  const shell = doc.shell!;
  for (const item of items(doc)) assert.equal(shellBlock(shell, footprint(item)), null, `${item.k} at ${item.x}, ${item.y}`);
  assert.deepEqual(clashes(doc), []);
}

describe("furnishing a drawn building", () => {
  it("reads the number of people from a room name", () => {
    assert.equal(seatsNamed("Cafeteria - 221 Seats"), 221);
    assert.equal(seatsNamed("ICRES - 6 Pax"), 6);
    assert.equal(seatsNamed("Tuck Shop - 2"), 0);
  });

  it("furnishes the named rooms and leaves the building as drawn", () => {
    const doc = structure(buildingShell());
    const rooms = JSON.stringify(doc.ents.filter(isRoom));
    for (const option of OPTIONS) {
      const out = compliantPlan(brief(doc, 10), option, doc);
      sound(out);
      assert.equal(out.shell, doc.shell);
      assert.equal(JSON.stringify(out.ents.filter((entity) => isRoom(entity) && !out.made?.includes(entity.id))), rooms);
      assert.ok(items(out).some((item) => item.k.startsWith("recep")), `${option} has a reception desk`);
      assert.ok(items(out).some((item) => item.k.startsWith("meet")), `${option} has a meeting table`);
      assert.ok(out.notes.includes("Converted from ell.dwg."));
    }
  });

  it("seats everyone named on a board room, or says how many it seats", () => {
    const named = (name: string) => {
      const shell = buildingShell();
      shell.rooms = shell.rooms.map((room) => (/meeting/i.test(room.name) ? { ...room, name } : room));
      const doc = structure(shell);
      return OPTIONS.map((option) => compliantPlan(brief(doc, 10), option, doc));
    };
    for (const out of named("Meeting - 6 Pax")) assert.ok(!out.notes.some((note) => /Meeting - 6 Pax seats/.test(note)), out.notes.join(" | "));
    for (const out of named("Board Room - 40 Pax")) {
      sound(out);
      assert.ok(out.notes.some((note) => /Board Room - 40 Pax seats \d+ of 40 people named on the drawing/.test(note)), out.notes.join(" | "));
    }
  });

  it("plans polygon rooms and desks on an open floor with slanted walls", () => {
    const doc = structure(openFloor());
    const plans = OPTIONS.map((option) => compliantPlan(brief(doc, 60), option, doc));
    for (const out of plans) {
      sound(out);
      const made = out.ents.filter((entity) => out.made?.includes(entity.id));
      assert.ok(made.length >= 4, `${made.length} rooms`);
      assert.ok(made.every((room) => room.poly && room.poly.length >= 4));
      for (const room of made) for (const other of made) if (room !== other) assert.ok(!crossesRing(room.poly!, other.poly!) || !pointInPolygon([other.x, other.y], room.poly!));
      assert.ok(desks(out) >= 40, `${desks(out)} desks`);
    }
    assert.equal(new Set(plans.map((out) => JSON.stringify(items(out).map(({ k, x, y }) => [k, x, y])))).size, 3);
  });

  it("aligns open-floor desks to a straight wall and keeps a chair off the column", () => {
    const doc = structure(openFloor());
    const out = compliantPlan(brief(doc, 60), "B", doc);
    sound(out);
    assert.equal(curvedPlate(out.shell!.outline[0]), false);
    assert.ok(!out.notes.some((note) => note.startsWith("Curved floor")), out.notes.join(" | "));
    const desks = out.ents.filter((entity) => entity.k === "desk");
    const walls = [0, Math.atan2(23.8 - 14, 25 - 35.8), Math.atan2(19 - 23.8, 0.2 - 25)];
    const aligned = desks.filter((desk) => {
      const angle = desk.r * (Math.PI / 2);
      return walls.some((wall) => {
        let gap = Math.abs(angle - wall) % Math.PI;
        if (gap > Math.PI / 2) gap = Math.PI - gap;
        return gap < 0.14 || Math.abs(gap - Math.PI / 2) < 0.14;
      });
    });
    assert.ok(aligned.length >= desks.length * 0.85, `${aligned.length} of ${desks.length} desks follow a wall`);
    const column = out.shell!.columns[0];
    assert.ok(column);
    const kept = shapesOf(grow(fromRings([column]), 0.3))[0]?.ring ?? column;
    for (const desk of desks) assert.equal(crossesRing(footprint(desk), kept) && pointInPolygon([desk.x, desk.y], kept), false, `desk on the column at ${desk.x}, ${desk.y}`);
  });

  it("designs its own rooms again and keeps them through a saved file", () => {
    const doc = structure(openFloor());
    const first = sanitizeDoc(JSON.parse(JSON.stringify(compliantPlan(brief(doc, 40), "B", doc))));
    assert.ok(first.made?.length);
    const again = compliantPlan(brief(doc, 40), "B", first, 1);
    sound(again);
    assert.equal(again.ents.filter(isRoom).length - again.made!.length, doc.ents.filter(isRoom).length);
    assert.notEqual(JSON.stringify(items(again).map(({ x, y }) => [x, y])), JSON.stringify(items(first).map(({ x, y }) => [x, y])));
  });

  it("hangs fittings on the real walls and keeps ceiling items inside the building", () => {
    const plan = compliantPlan(brief(structure(openFloor()), 40), "C", structure(openFloor()));
    const out = fitOut(plan);
    const shell = out.shell!;
    const fitted = out.ents.filter((entity) => !isRoom(entity) && furnitureSpec(entity)?.mount);
    assert.ok(fitted.some((item) => item.k === "exitsign"));
    assert.ok(fitted.some((item) => furnitureSpec(item).mount === "ceiling"));
    for (const item of fitted) assert.equal(shellBlock(shell, footprint(item), ["door", "fixture"]), null, `${item.k} at ${item.x}, ${item.y}`);
    // Something hangs on a slanted wall, at that wall's angle.
    assert.ok(fitted.some((item) => furnitureSpec(item).mount === "wall" && !Number.isInteger(item.r)));
    assert.deepEqual(clashes(out), []);
  });

  it("snaps a wall item to a slanted wall", () => {
    const doc = structure(openFloor());
    const clock = settleMount(doc, item("clock", 12, 20.7));
    assert.ok(!Number.isInteger(clock.r), `turned ${clock.r}`);
    assert.equal(shellBlock(doc.shell!, footprint(clock)), null);
  });

  it("never moves the drawn walls to meet a guideline", () => {
    const doc = structure(buildingShell());
    assert.equal(repairCompliant(doc).doc, doc);
    assert.equal(applyGuideline(doc, defaultContext(), "egress.corridor.width").doc, doc);
  });
});
