import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SPACE_TYPES, capacityOf, clampLaunch, floorFromLaunch } from "../src/studio/studioOnboard";

describe("studio onboarding brief", () => {
  test("covers the prototype space types", () => {
    assert.deepEqual(
      SPACE_TYPES.map((item) => item.id),
      ["office", "cowork", "training", "restaurant", "clinic", "retail"],
    );
  });

  test("capacity follows carpet area and density", () => {
    assert.equal(capacityOf(14000, 100), 140);
    assert.equal(capacityOf(0, 100), 0);
  });

  test("length and width become a studio floor in metres", () => {
    const floor = floorFromLaunch({ areaSqft: 14000, lengthFt: 100, widthFt: 80 });
    assert.ok(Math.abs(floor.width - 30.48) < 0.02);
    assert.ok(Math.abs(floor.depth - 24.38) < 0.02);
  });

  test("launch values stay inside studio limits", () => {
    const launch = clampLaunch({ name: "  ", by: "Ada", areaSqft: 20, seats: 2, density: 8, space: "office" });
    assert.equal(launch.name, "Corporate office");
    assert.equal(launch.seats, 4);
    assert.equal(launch.density, 20);
    assert.equal(launch.areaSqft, 100);
  });
});
