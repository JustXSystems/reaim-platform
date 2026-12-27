import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { studioShareLink, studioSharePayload, studioShareText } from "../src/studio/sharePlan";

describe("studio share", () => {
  test("project studios share a project link", () => {
    const link = studioShareLink("http://127.0.0.1:3005/", "proj-1", "plan");
    assert.equal(link, "http://127.0.0.1:3005/studio/proj-1");
    assert.match(studioShareText("Harbour", link, true), /Harbour layout: http:\/\/127.0.0.1:3005\/studio\/proj-1/);
  });

  test("local studios share the studio address and a project file", () => {
    const link = studioShareLink("http://127.0.0.1:3005", undefined, "compare");
    assert.equal(link, "http://127.0.0.1:3005/studio#compare");
    const payload = studioSharePayload({ meta: { proj: "Harbour" }, cur: "B" }, null);
    const parsed = JSON.parse(payload) as { app: string; format: number; meta: { proj: string }; under: null };
    assert.equal(parsed.app, "reaim");
    assert.equal(parsed.format, 1);
    assert.equal(parsed.meta.proj, "Harbour");
    assert.equal(parsed.under, null);
  });
});
