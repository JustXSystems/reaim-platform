import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  FEATURES,
  defaultStudioFeatures,
  canvasToggleBlocked,
  firstVisibleView,
  isCanvasView,
  readCanvasDocks,
  keepStudioUsable,
  mergeStudioFeatures,
} from "../src/studio/studioFeatures";

describe("studio features", () => {
  test("every catalog item starts visible and enabled except full-screen chrome", () => {
    const features = defaultStudioFeatures();
    assert.equal(FEATURES.length, Object.keys(features).length);
    assert.equal(features["toolbar.settings"].visible, true);
    assert.equal(features["layout.fullscreen"].visible, true);
    assert.equal(features["layout.panels"].visible, false);
    assert.equal(features["layout.toolbar"].visible, true);
    assert.equal(features["layout.options"].visible, true);
    assert.deepEqual(readCanvasDocks(), { top: false, bottom: false });
    assert.equal(features["view.plan"].enabled, true);
  });

  test("saved settings merge over the defaults and keep Settings available", () => {
    const features = mergeStudioFeatures({
      "toolbar.import": { visible: false, enabled: false },
      "toolbar.settings": { visible: false, enabled: false },
      "view.boq": { visible: false },
    });
    assert.equal(features["toolbar.import"].visible, false);
    assert.equal(features["toolbar.import"].enabled, false);
    assert.equal(features["toolbar.settings"].visible, true);
    assert.equal(features["toolbar.settings"].enabled, true);
    assert.equal(features["view.boq"].visible, false);
    assert.equal(features["view.knowledge"].visible, false);
    assert.equal(features["view.sheet"].visible, true);
  });

  test("at least one view and one option stay available", () => {
    const hidden = defaultStudioFeatures();
    for (const id of ["view.sheet", "view.plan", "view.3d", "view.render", "view.boq", "view.compare", "view.wipe", "view.knowledge", "view.settings"] as const) {
      hidden[id] = { visible: false, enabled: true };
    }
    for (const id of ["option.a", "option.b", "option.c"] as const) {
      hidden[id] = { visible: false, enabled: true };
    }
    const features = keepStudioUsable(hidden);
    assert.equal(features["view.sheet"].visible, true);
    assert.equal(features["option.b"].visible, true);
    assert.equal(firstVisibleView(features, "plan"), "sheet");
  });

  test("Slider is a full-screen canvas view, and tool clicks do not toggle it", () => {
    assert.equal(isCanvasView("wipe"), true);
    assert.equal(isCanvasView("boq"), false);
    assert.equal(isCanvasView("knowledge"), false);
    assert.equal(isCanvasView("settings"), false);
    const button = { closest: (selector: string) => (selector.includes("button") ? button : null) };
    assert.equal(canvasToggleBlocked(button as unknown as Element), true);
    const drawing = { closest: () => null };
    assert.equal(canvasToggleBlocked(drawing as unknown as Element), false);
    const handle = { closest: (selector: string) => (selector.includes(".studio-wipe-handle") ? handle : null) };
    assert.equal(canvasToggleBlocked(handle as unknown as Element), false);
    const sides = { closest: (selector: string) => (selector.includes(".studio-wipe-sides") ? sides : null) };
    assert.equal(canvasToggleBlocked(sides as unknown as Element), true);
    const dock = { closest: (selector: string) => (selector.includes(".studio-dock") ? dock : null) };
    assert.equal(canvasToggleBlocked(dock as unknown as Element), true);
    const corner = { closest: (selector: string) => (selector.includes("[data-corner]") ? corner : null) };
    assert.equal(canvasToggleBlocked(corner as unknown as Element), true);
  });
});
