import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyGuideline } from "../src/compliance/apply";
import { defaultContext } from "../src/compliance/context";
import { compliantPlan, repairCompliant } from "../src/compliance/generate";
import { clashes } from "../src/studio/analysis";
import { buildShell } from "../src/studio/cadShell";
import { furnitureSpec, isRoom } from "../src/studio/catalog";
import { crossesRing, shellBlock } from "../src/studio/collide";
import { sanitizeDoc } from "../src/studio/document";
import { seatsNamed } from "../src/studio/furnishShell";
import { footprint } from "../src/studio/geometry";
import { settleMount } from "../src/studio/mounts";
import { fitOut } from "../src/studio/outfit";
import { strip } from "../src/studio/planGeometry";
import { pointInPolygon, type Ring } from "../src/studio/roomShape";
import type { Shell } from "../src/studio/shell";
import type { Brief, LayoutDoc, OptionId } from "../src/studio/types";
import { buildingShell, item, structure } from "./shellFixture";

const OPTIONS: OptionId[] = ["A", "B", "C"];
const brief = (doc: LayoutDoc, ws: number) => ({ W: doc.W, D: doc.D, ws, cab: 2, meet: 2, booth: 1 }) as Brief;
const items = (doc: LayoutDoc) => doc.ents.filter((entity) => !isRoom(entity) && !furnitureSpec(entity)?.part);
const desks = (doc: LayoutDoc) => items(doc).reduce((sum, item) => sum + (item.k === "desk" || item.k === "bench" ? furnitureSpec(item).seats || 1 : 0), 0);

/** One open floor with five outside walls, two of them slanted, and a door in the top wall. */
function openFloor(): Shell {
  const corners: Ring = [[0.2, 0.2], [35.8, 0.2], [35.8, 14], [25, 23.8], [0.2, 19]];
  const walls = corners.map((from, index) => strip(from, corners[(index + 1) % corners.length], 0.3, 0.15));
  const top: Ring[] = [strip([0.2, 0.2], [8, 0.2], 0.3, 0.15), strip([9, 0.2], [35.8, 0.2], 0.3, 0.15)];
  const points = Array.from({ length: 33 }, (_, step): [number, number] => [8 + Math.cos((Math.PI / 2) * (1 - step / 32)), 0.2 + Math.sin((Math.PI / 2) * (1 - step / 32))]);
  const built = buildShell({
    W: 36,
    D: 24,
    paths: [
      { kind: "open", layer: "N-DOOR", points, arc: { x: 8, y: 0.2, r: 1 }, group: 1 },
      { kind: "open", layer: "N-DOOR", points: [[8, 0.2], points[0]], group: 1 },
    ],
    labels: [],
    hatches: [...top, ...walls.slice(1)].map((ring) => ({ layer: "N-EXISTING", ring, solid: false })).concat([{ layer: "N-EXISTING", ring: [[17, 11], [17.6, 11], [17.6, 11.6], [17, 11.6]], solid: true }]),
  } as never);
  assert.ok(built);
  return built.shell;
}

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
