import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { briefFromInputs, generateStudioLayouts, previewStudioLayout, VIDIT_OPTIONS } from "../src/studio/viditEngine";
import { inOutline } from "../src/studio/shell";
import { FLOOR_SHAPE_IDS, floorShapeOf, shapeIconSvg, shapeOutline } from "../src/studio/viditShapes";
import { runPlanJob } from "../src/studio/planJob";
import { fitFor } from "../src/studio/outfit";
import { defaultContext } from "../src/compliance/context";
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
    assert.match(shapeIconSvg("L"), /stroke=/);
    assert.doesNotMatch(shapeIconSvg("L"), /fill="currentColor"/);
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

  test("previews the balanced option without planning the other two", () => {
    const brief = briefFromInputs({ areaSqft: 14000, seats: 80, density: 100 });
    const look = defaultLook();
    const preview = previewStudioLayout(brief, { look, rates: {}, building: undefined });
    assert.ok(preview.ents.length > 0);
  });

  test("plans a brief option away from the page the same way as the page", () => {
    const brief = briefFromInputs({ areaSqft: 8000, seats: 40, density: 100 });
    const look = defaultLook();
    const context = defaultContext();
    const fit = fitFor({ brief, look, rates: {}, building: context });
    const planned = runPlanJob({
      brief,
      doc: { W: brief.W, D: brief.D, ents: [], fin: "signature", notes: [] },
      option: "B",
      variation: 0,
      context,
      ids: [],
      startId: 1,
      fit,
      fromBrief: true,
    });
    assert.ok(planned.ents.length > 0);
  });

  test("plans a live preview inside a non-rectangular floor shape", () => {
    const brief = briefFromInputs({ areaSqft: 8000, seats: 40, density: 120, lengthFt: 90, widthFt: 70 });
    const preview = previewStudioLayout(brief, { look: defaultLook(), rates: {}, building: undefined }, "U");
    assert.ok(preview.shell);
    assert.ok(preview.ents.length > 0);
    assert.ok(preview.ents.filter((entity) => entity.k !== "other").every((entity) => inOutline(preview.shell!, [entity.x, entity.y])));
  });
});

