import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { SPACE_TYPES, capacityOf, checkLayoutFeasibility, clampLaunch, dimsFromCarpet, floorFromLaunch, seatsFromEngine, syncFloorInputs } from "../src/studio/studioOnboard";
import { shapeFill } from "../src/studio/viditShapes";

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

  test("accepts a brief that can be planned", () => {
    const report = checkLayoutFeasibility({ areaSqft: 14000, seats: 130, density: 100, lengthFt: 150, widthFt: 90 });
    assert.equal(report.ok, true);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.warnings, []);
  });

  test("warns when seats exceed the floor capacity", () => {
    const report = checkLayoutFeasibility({ areaSqft: 4000, seats: 80, density: 100 });
    assert.equal(report.ok, true);
    assert.equal(report.warnings.length, 1);
    assert.match(report.warnings[0], /holds 40/);
  });

  test("blocks a brief that cannot be planned", () => {
    assert.equal(checkLayoutFeasibility({ areaSqft: 0, seats: 40, density: 100 }).ok, false);
    assert.match(checkLayoutFeasibility({ areaSqft: 14000, seats: 2, density: 100 }).errors[0], /between 4 and 800/);
    assert.match(checkLayoutFeasibility({ areaSqft: 14000, seats: 40, density: 10 }).errors[0], /Density must be between/);
    assert.match(checkLayoutFeasibility({ areaSqft: 14000, seats: 40, density: 100, lengthFt: 12, widthFt: 10 }).errors[0], /at least 6 × 5 m/);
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

  test("fills length and width from carpet area", () => {
    const dims = dimsFromCarpet(14000, "rect", 1.6);
    assert.ok(Math.abs(dims.lengthFt * dims.widthFt - 14000) < 1);
    assert.ok(Math.abs(dims.lengthFt / dims.widthFt - 1.6) < 0.01);
  });

  test("recalculates carpet area only when it is blank or zero", () => {
    const start = { areaSqft: 0, lengthFt: 100, widthFt: 80, density: 0, seats: 0, shape: "rect" };
    const cleared = syncFloorInputs({ ...start, areaSqft: 9000, lengthFt: 120, widthFt: 75 }, "area", { areaSqft: 0 }, { densityDefault: 140, seatMin: 4, seatMax: 800 });
    assert.equal(cleared.areaSqft, 0);
    const filled = syncFloorInputs(cleared, "width", { lengthFt: 100, widthFt: 80 }, { densityDefault: 140, seatMin: 4, seatMax: 800 });
    assert.equal(Math.round(filled.areaSqft), 8000);
    const kept = syncFloorInputs({ ...filled, areaSqft: 8000 }, "length", { lengthFt: 120 }, { densityDefault: 140, seatMin: 4, seatMax: 800 });
    assert.equal(Math.round(kept.areaSqft), 8000);
    assert.ok(Math.abs(kept.lengthFt * kept.widthFt - 8000) < 1);
  });

  test("recalculates length and width when carpet area has a value", () => {
    const next = syncFloorInputs(
      { areaSqft: 14000, lengthFt: 150, widthFt: 90, density: 100, seats: 130, shape: "rect" },
      "area",
      { areaSqft: 9000 },
      { aspect: 1.6, densityDefault: 140, seatMin: 4, seatMax: 800 },
    );
    assert.equal(next.areaSqft, 9000);
    assert.ok(Math.abs(next.lengthFt * next.widthFt - 9000) < 1);
    assert.equal(next.density, 140);
    assert.equal(next.seats, seatsFromEngine(9000, 140, 4, 800));
  });

  test("covers less than the bounding box for a courtyard", () => {
    assert.ok(shapeFill("court") < 0.95);
    const dims = dimsFromCarpet(10000, "court", 1.3);
    assert.ok(dims.lengthFt * dims.widthFt > 10000);
  });
});
