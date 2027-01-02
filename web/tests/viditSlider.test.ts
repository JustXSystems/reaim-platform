import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { defaultViditFeatures, mergeViditFeatures } from "../src/studio/viditFeatures";
import {
  availableSliderLayers,
  bandClip,
  clampSliderPan,
  defaultSliderPair,
  followSliderOption,
  fourSliderLayers,
  moveSliderSplit,
  nearestSliderHandle,
  pickSliderSide,
  previousSliderLayout,
  sameWipe,
  sliderBandName,
  sliderKeyMove,
} from "../src/studio/viditSlider";
import type { LayoutDoc, StudioState } from "../src/studio/types";

const emptyDoc = { W: 20, D: 12, ents: [], notes: [] } as unknown as LayoutDoc;

describe("vidit slider", () => {
  test("starts on 2D against 3D and keeps the same view from sharing both sides", () => {
    const features = defaultViditFeatures();
    const state = { under: null, opt: { A: emptyDoc, B: emptyDoc, C: emptyDoc } } as unknown as StudioState;
    const layers = availableSliderLayers(state, null, features);
    assert.deepEqual(defaultSliderPair(layers), ["plan", "3d"]);
    assert.equal(sameWipe("plan", "A", "plan", "A"), true);
    assert.equal(sameWipe("plan", "A", "plan", "B"), false);
    assert.equal(sameWipe("orig", "A", "orig", "B"), true);
    assert.equal(sameWipe("base", "A", "base", "B"), true);
    assert.equal(availableSliderLayers(state, null, features).some((item) => item.id === "base"), true);
    assert.match(sliderBandName("base", "A", false, "A", "B"), /^Base Plan$/);
    const swapped = pickSliderSide(0, "3d", "B", "plan", "A", "3d", "B");
    assert.equal(swapped.leftLayer, "3d");
    assert.equal(swapped.rightLayer, "plan");
    assert.equal(swapped.right, "A");
  });

  test("follows the current option and restores the previous layout from history", () => {
    assert.deepEqual(followSliderOption("A", "B", "A", "A", "plan", "3d"), { left: "B", right: "B" });
    assert.deepEqual(followSliderOption("A", "B", "A", "C", "plan", "3d"), { left: "B", right: "C" });
    const before = { ...emptyDoc, W: 18 };
    const history = [JSON.stringify({ state: { opt: { A: before } } }), JSON.stringify({ state: { opt: { A: emptyDoc } } })];
    assert.equal(previousSliderLayout(history, 1, "A")?.W, 18);
    assert.equal(previousSliderLayout(history, 0, "A"), null);
  });

  test("moves the wipe with keys, keeps four-way handles in order, and clamps pan", () => {
    assert.deepEqual(sliderKeyMove("ArrowRight", false, false), { delta: 2 });
    assert.deepEqual(sliderKeyMove("ArrowLeft", false, true), { delta: -10 });
    assert.deepEqual(sliderKeyMove("Home", false, false), { jump: 0 });
    assert.deepEqual(sliderKeyMove("End", true, false), { jump: 100 });
    assert.equal(sliderKeyMove("ArrowLeft", true, false), null);
    assert.equal(bandClip(0, [50], false), "inset(0 50% 0 0%)");
    assert.equal(bandClip(1, [50], true), "inset(50% 0 0% 0)");
    assert.deepEqual(moveSliderSplit(80, [25, 50, 75], 1, true).fourSplits, [25, 75, 75]);
    assert.equal(nearestSliderHandle(48, [25, 50, 75]), 1);
    assert.deepEqual(clampSliderPan({ x: -400, y: 20 }, 2, { width: 200, height: 100 }), { x: -200, y: 0 });
    assert.match(sliderBandName("plan", "B", false, "A", "B"), /2D, option B Balanced/);
  });

  test("hides a Slider layer when that view is turned off, and lists the new Settings controls", () => {
    const features = mergeViditFeatures({ "view.3d": { visible: false, enabled: false } });
    const state = { under: null, opt: { A: emptyDoc, B: emptyDoc, C: emptyDoc } } as unknown as StudioState;
    assert.equal(availableSliderLayers(state, emptyDoc, features).some((item) => item.id === "3d"), false);
    assert.deepEqual(fourSliderLayers(features), ["sheet", "plan", "render"]);
    assert.equal(features["slider.play"].visible, true);
    assert.equal(features["slider.sides"].enabled, true);
    assert.equal(features["studio.sliderLabels"].visible, true);
  });
});
