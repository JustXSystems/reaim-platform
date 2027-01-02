import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { schemeFromNotes } from "../src/studio/architects";
import { briefFromDrawing, briefFromInputs, drawingFloorSize, generateStudioLayouts, optionGlance, previewStudioLayout, VIDIT_OPTIONS } from "../src/studio/viditEngine";
import { drawingOwnsFloor, shapedFloor } from "../src/studio/shapeShell";
import { inOutline } from "../src/studio/shell";
import { chosenShape, FLOOR_SHAPE_IDS, floorShapeOf, shapeIconSvg, shapeOutline } from "../src/studio/viditShapes";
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
    assert.equal(chosenShape(""), "");
    assert.equal(chosenShape("L"), "L");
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
    assert.ok(optionGlance(opt.B).ws > 0);
    assert.ok(optionGlance(opt.B).rooms > 0);
  });

  test("the next Generate click plans three new architect schemes", () => {
    const brief = briefFromInputs({ areaSqft: 8000, seats: 40, density: 100 });
    const look = defaultLook();
    const first = generateStudioLayouts(brief, { look, rates: {}, building: undefined }, 1);
    const second = generateStudioLayouts(brief, { look, rates: {}, building: undefined }, 2);
    for (const option of ["A", "B", "C"] as const) {
      assert.ok(first[option].ents.length > 0);
      assert.ok(second[option].ents.length > 0);
      assert.notEqual(schemeFromNotes(first[option].notes), schemeFromNotes(second[option].notes));
    }
    assert.equal(new Set((["A", "B", "C"] as const).map((option) => schemeFromNotes(second[option].notes))).size, 3);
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

  test("sizes an uploaded drawing without using the form carpet area", () => {
    const sized = drawingFloorSize({ suggestedWidth: 12, suggestedDepth: 8, crop: [0, 0, 1200, 800] });
    assert.equal(sized.width, 12);
    assert.equal(sized.depth, 8);
    const guessed = drawingFloorSize({ crop: [0, 0, 600, 400] });
    assert.equal(guessed.width, 30);
    assert.equal(guessed.depth, 20);
  });

  test("builds the brief from the drawing, not from typed seats", () => {
    const brief = briefFromDrawing(12, 8, 100);
    assert.equal(brief.W, 12);
    assert.equal(brief.D, 8);
    assert.ok(brief.ws > 0);
    assert.equal(brief.typed, false);
  });

  test("plans three layouts from a drawn floor and ignores a chosen L shape", () => {
    const form = briefFromInputs({ areaSqft: 14000, seats: 130, density: 100, lengthFt: 150, widthFt: 90 });
    const drawing = briefFromDrawing(12, 8, 100);
    const source = shapedFloor(drawing, "U");
    assert.ok(source);
    assert.equal(drawingOwnsFloor(source), true);
    const look = defaultLook();
    const planned = generateStudioLayouts(form, { look, rates: {}, building: undefined }, 0, source, "L");
    for (const option of ["A", "B", "C"] as const) {
      assert.equal(planned[option].W, source!.W);
      assert.equal(planned[option].D, source!.D);
      assert.ok(planned[option].ents.length > 0);
      assert.ok(planned[option].shell);
    }
  });

  test("replans a drawn floor when the brief headcount changes", () => {
    const drawing = briefFromDrawing(12, 8, 100);
    const source = shapedFloor(drawing, "U");
    assert.ok(source);
    const look = defaultLook();
    const first = generateStudioLayouts({ ...drawing, ws: 24, density: 100, typed: true }, { look, rates: {}, building: undefined }, 0, source, null);
    const second = generateStudioLayouts({ ...drawing, ws: 48, density: 80, typed: true }, { look, rates: {}, building: undefined }, 0, source, null);
    assert.equal(first.B.W, source!.W);
    assert.equal(second.B.W, source!.W);
    assert.ok(first.B.ents.length > 0);
    assert.ok(second.B.ents.length > 0);
    assert.notEqual(first.B.ents.length, second.B.ents.length);
  });

  test("plans a drawn floor that still has unnamed rooms", () => {
    const drawing = briefFromDrawing(12, 8, 100);
    const source = shapedFloor(drawing, "U");
    assert.ok(source);
    source!.ents = source!.ents.map((entity, index) => (index === 0 ? { ...entity, k: "other", name: "Open Office" } : entity));
    const planned = generateStudioLayouts(drawing, { look: defaultLook(), rates: {}, building: undefined }, 0, source, null);
    assert.ok(planned.B.ents.length > 0);
    assert.ok(planned.B.shell);
  });
});

