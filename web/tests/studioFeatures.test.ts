import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  FEATURES,
  defaultStudioFeatures,
  firstVisibleView,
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
    assert.equal(features["view.sheet"].visible, true);
  });

  test("at least one view and one option stay available", () => {
    const hidden = defaultStudioFeatures();
    for (const id of ["view.sheet", "view.plan", "view.3d", "view.render", "view.boq", "view.compare", "view.wipe"] as const) {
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
});
