import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { briefFromInputs, generateStudioLayouts, VIDIT_OPTIONS } from "../src/studio/viditEngine";
import { FLOOR_SHAPE_IDS, floorShapeOf, shapeOutline } from "../src/studio/viditShapes";
import { defaultLook } from "../src/knowledge/rules";

describe("html studio wiring", () => {
  test("keeps the prototype option names", () => {
    assert.equal(VIDIT_OPTIONS.A.name, "Efficient");
    assert.equal(VIDIT_OPTIONS.B.name, "Balanced");
    assert.equal(VIDIT_OPTIONS.C.name, "Premium");
  });

  test("covers the prototype floor shapes", () => {
    assert.ok(FLOOR_SHAPE_IDS.includes("L"));
    assert.ok(FLOOR_SHAPE_IDS.includes("court"));
    assert.equal(floorShapeOf("missing"), "rect");
    assert.match(shapeOutline("L"), /^M/);
  });

  test("builds a brief from carpet area and plans three layouts", () => {
    const brief = briefFromInputs({ areaSqft: 14000, seats: 80, density: 100 });
    assert.ok(brief.W >= 6);
    assert.ok(brief.D >= 5);
    const look = defaultLook();
    const opt = generateStudioLayouts(brief, { look, rates: {}, building: undefined }, 0);
    assert.ok(opt.A.ents.length > 0);
    assert.ok(opt.B.ents.length > 0);
    assert.ok(opt.C.ents.length > 0);
  });
});
