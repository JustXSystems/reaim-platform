import assert from "node:assert/strict";
import { describe, test } from "node:test";
import "./canvasEnv";
import { createStudioState } from "../src/studio/document";
import { drawPlan } from "../src/studio/draw";
import { formatBriefArea, formatPlanArea, formatPlanSpan } from "../src/studio/planUnits";
import { roomNote, shellLabels } from "../src/studio/shellLabels";
import { planSvg, sheetSvg } from "../src/studio/sheet";
import { checkLayoutFeasibility } from "../src/studio/studioOnboard";
import type { Look } from "../src/studio/types";
import { briefFromInputs, previewStudioLayout } from "../src/studio/viditEngine";
import { buildingShell, structure } from "./shellFixture";

const look: Look = { floor: "oak", acc: "sage", light: "neutral" };

describe("studio display units", () => {
  test("formats area, span, and brief figures in sq ft or sq m", () => {
    assert.equal(formatPlanArea(10, "m"), "10.0 sq m");
    assert.match(formatPlanArea(10, "ft"), /sq ft$/);
    assert.equal(formatPlanSpan(30, 18, "m"), "30.0 × 18.0 m");
    assert.equal(formatPlanSpan(30.48, 18.288, "ft"), "100 × 60 ft");
    assert.equal(formatBriefArea(14000, "ft"), "14,000 sq ft");
    assert.match(formatBriefArea(14000, "m"), /sq m$/);
  });

  test("blueprint, 2D plan, and room notes follow the selected unit", () => {
    const brief = briefFromInputs({ areaSqft: 8000, seats: 40, density: 100 });
    const layout = previewStudioLayout(brief, { look, rates: {}, building: undefined });
    const metricPlan = planSvg(layout, look, undefined, "m");
    const imperialPlan = planSvg(layout, look, undefined, "ft");
    const metricSheet = sheetSvg(layout, look, { proj: "HQ", by: "" }, "B", false, undefined, "m");
    const imperialSheet = sheetSvg(layout, look, { proj: "HQ", by: "" }, "B", false, undefined, "ft");

    assert.match(metricPlan, /sq m/);
    assert.doesNotMatch(metricPlan, /sq ft/);
    assert.match(imperialPlan, /sq ft/);
    assert.doesNotMatch(imperialPlan, /sq m|m²/);
    assert.match(metricSheet, /sq m/);
    assert.match(imperialSheet, /sq ft/);
    assert.match(imperialSheet, /feet and inches/);
    assert.match(drawPlan(layout, look, { dimensions: true, units: "ft" }), /ft/);
  });

  test("an imported building keeps its labels in the selected unit after a toggle", () => {
    const shell = buildingShell();
    const doc = structure(shell);
    const room = shell.rooms[0];
    assert.match(roomNote(room, "m")[0], /sq m/);
    assert.match(roomNote(room, "ft")[0], /sq ft/);
    const metric = shellLabels(shell, { max: 0.55, min: 0.15, units: "m" }).flatMap((label) => label.lines.map((line) => line.text)).join(" ");
    const imperial = shellLabels(shell, { max: 0.55, min: 0.15, units: "ft" }).flatMap((label) => label.lines.map((line) => line.text)).join(" ");
    assert.match(metric, /sq m/);
    assert.match(imperial, /sq ft/);
    assert.match(sheetSvg(doc, look, { proj: "Ell", by: "" }, "B", false, undefined, "ft"), /sq ft/);
    assert.match(planSvg(doc, look, undefined, "m"), /sq m/);
  });

  test("planning warnings use the same unit as the toggle", () => {
    const imperial = checkLayoutFeasibility({ areaSqft: 4000, seats: 80, density: 100, units: "ft" });
    const metric = checkLayoutFeasibility({ areaSqft: 4000, seats: 80, density: 100, units: "m" });
    assert.match(imperial.warnings[0], /sq ft/);
    assert.match(metric.warnings[0], /sq m/);
    assert.doesNotMatch(metric.warnings[0], /sq ft/);
  });

  test("default drawings stay metric when no unit is passed", () => {
    const state = createStudioState();
    const layout = previewStudioLayout(state.brief, { look, rates: {}, building: undefined });
    assert.match(planSvg(layout, look), /m²/);
    assert.match(sheetSvg(layout, look, state.meta, "B"), /Size, m/);
  });
});
