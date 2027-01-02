import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  FEATURES,
  FEATURE_GROUPS,
  defaultViditFeatures,
  firstVisibleOption,
  firstVisibleScreen,
  firstVisibleView,
  intelOnPage,
  keepViditUsable,
  mergeViditFeatures,
} from "../src/studio/viditFeatures";

describe("vidit studio features", () => {
  test("every catalog item has a default state", () => {
    const features = defaultViditFeatures();
    assert.equal(FEATURES.length, Object.keys(features).length);
    assert.equal(features["view.settings"].visible, true);
    assert.equal(features["settings.knowledge"].visible, true);
    assert.equal(features["studio.labels"].visible, true);
    assert.equal(features["studio.drawingInputs"].visible, true);
    assert.equal(features["studio.panelToggle"].visible, true);
    assert.equal(features["view.base"].visible, true);
    assert.equal(FEATURES.some((item) => String(item.id) === "studio.planNote"), false);
    assert.equal(FEATURES.some((item) => String(item.id) === "studio.drawingNotes"), false);
    assert.equal(features["intel.page.project"].enabled, true);
    assert.equal(features["intel.page.blueprint"].visible, false);
    assert.equal(FEATURES.some((item) => String(item.id) === "pref.names"), false);
    assert.equal(FEATURES.some((item) => String(item.id) === "view.knowledge"), false);
    assert.equal(FEATURES.some((item) => String(item.id).startsWith("know.")), false);
    assert.equal(FEATURES.some((item) => String(item.id).startsWith("kb.")), false);
    assert.equal(FEATURES.some((item) => String(item.id).startsWith("header.")), false);
    assert.equal(FEATURE_GROUPS.some((item) => String(item.id) === "knowledge"), false);
    assert.equal(FEATURE_GROUPS.some((item) => String(item.id) === "knowledgeBase"), false);
    assert.equal(FEATURE_GROUPS.some((item) => String(item.id) === "header"), false);
    assert.equal(FEATURE_GROUPS.some((item) => String(item.id) === "intelPages"), false);
    assert.ok(FEATURES.some((item) => item.id === "intel.adjacency"));
    assert.ok(FEATURES.some((item) => item.kind === "page"));
    assert.ok(FEATURES.some((item) => item.kind === "button"));
    assert.ok(FEATURES.some((item) => item.kind === "section"));
    assert.ok(FEATURES.some((item) => item.id === "slider.play"));
    assert.ok(FEATURE_GROUPS.some((item) => item.id === "slider"));
  });

  test("saved settings merge over the defaults and keep Settings available", () => {
    const features = mergeViditFeatures({
      "studio.generate": { visible: false, enabled: false },
      "view.settings": { visible: false, enabled: false },
      "intel.page.2d": { visible: true, enabled: true },
      "view.knowledge": { visible: true, enabled: true },
    });
    assert.equal(features["studio.generate"].visible, false);
    assert.equal(features["view.settings"].visible, true);
    assert.equal(features["page.settingsRoute"].enabled, true);
    assert.equal(intelOnPage(features, "2d"), true);
    assert.equal(intelOnPage(features, "project"), true);
  });

  test("Intelligence stays off for a page until that page is turned on", () => {
    const features = defaultViditFeatures();
    assert.equal(intelOnPage(features, "project"), true);
    assert.equal(intelOnPage(features, "3d"), false);
    features["intel.master"] = { visible: true, enabled: false };
    assert.equal(intelOnPage(features, "project"), false);
  });

  test("at least one view, option, and page stay available", () => {
    const hidden = defaultViditFeatures();
    for (const id of ["view.base", "view.blueprint", "view.2d", "view.3d", "view.render", "view.slider", "view.settings"] as const) {
      hidden[id] = { visible: false, enabled: true };
    }
    for (const id of ["option.a", "option.b", "option.c"] as const) {
      hidden[id] = { visible: false, enabled: true };
    }
    hidden["page.profile"] = { visible: false, enabled: true };
    hidden["page.requirements"] = { visible: false, enabled: true };
    hidden["page.studio"] = { visible: false, enabled: true };
    const features = keepViditUsable(hidden);
    assert.equal(features["view.settings"].visible, true);
    assert.equal(features["option.b"].visible, true);
    assert.equal(features["page.studio"].visible, true);
    assert.equal(firstVisibleView(features, "2d"), "settings");
    assert.equal(firstVisibleOption(features, "A"), "B");
    assert.equal(firstVisibleScreen(features, "profile"), "studio");
  });
});
