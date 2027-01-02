import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { PANEL_KEY, readPanelOpen, writePanelOpen } from "../src/studio/studioPanel";

describe("studio project panel", () => {
  test("remembers whether the left panel is open or collapsed", () => {
    const store = new Map<string, string>();
    const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
        },
        matchMedia: () => ({ matches: false }),
      },
    });
    try {
      assert.equal(readPanelOpen(), true);
      writePanelOpen(false);
      assert.equal(store.get(PANEL_KEY), "shut");
      assert.equal(readPanelOpen(), false);
      writePanelOpen(true);
      assert.equal(readPanelOpen(), true);
    } finally {
      if (previous) Object.defineProperty(globalThis, "window", previous);
      else Reflect.deleteProperty(globalThis, "window");
    }
  });
});
