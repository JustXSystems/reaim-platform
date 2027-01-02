import "./canvasEnv";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { defaultContext } from "../src/compliance/context";
import { evaluateCompliance } from "../src/compliance/evaluate";
import { compliantOptions } from "../src/compliance/generate";
import { metrics } from "../src/studio/analysis";
import { isRoom } from "../src/studio/catalog";
import { applyProjectRecord, basePlanOf, captureBasePlan, createStudioState, parseProjectFile, studioVacant, unusedGeneratedStudio } from "../src/studio/document";
import { thumbnailSvg } from "../src/studio/draw";
import { fitAll, fitFor } from "../src/studio/outfit";
import { disposeStudioScene, populateStudioScene } from "../src/studio/sceneGraph";
import { sheetSvg } from "../src/studio/sheet";
import type { StudioState } from "../src/studio/types";

function generatedStudio(): StudioState {
  const state = createStudioState();
  state.opt = fitAll(compliantOptions(state.brief, 0, state.building ?? defaultContext()), fitFor(state));
  state.vers = [
    { name: "Client review", ts: 0, sample: 1, opt: "B", doc: state.opt.B, ap: { Client: "pending", Architect: "approved", Finance: "pending" } },
    { name: "First space test", ts: 0, sample: 1, opt: "A", doc: state.opt.A, ap: { Client: "changes", Architect: "approved", Finance: "approved" } },
  ];
  state.chat = [{ w: 0, t: `I drew three layouts for a ${state.brief.W} × ${state.brief.D} m floor from the planning knowledge base. Tell me what to change, or drag anything on the plan.` }];
  return state;
}

describe("empty studio layouts", () => {
  test("opening Studio starts with a vacant floor on every option", () => {
    const state = createStudioState();
    assert.equal(studioVacant(state), true);
    assert.equal(state.vers.length, 0);
    assert.equal(state.chat.length, 0);
    for (const option of ["A", "B", "C"] as const) {
      assert.equal(state.opt[option].ents.length, 0);
      assert.equal(state.opt[option].W, state.brief.W);
      assert.equal(state.opt[option].D, state.brief.D);
    }
  });

  test("a cleared studio stays empty after save and reload", () => {
    const empty = createStudioState();
    const restored = createStudioState(undefined, parseProjectFile(JSON.stringify({ app: "reaim", ...empty })));
    assert.equal(studioVacant(restored), true);
    assert.equal(restored.opt.B.ents.length, 0);
  });

  test("the unused first generated studio is treated as empty", () => {
    const generated = generatedStudio();
    assert.equal(unusedGeneratedStudio(generated), true);
    const opened = createStudioState(undefined, generated);
    assert.equal(studioVacant(opened), true);
  });

  test("a generated studio keeps the empty base plan after save and reload", () => {
    const generated = generatedStudio();
    generated.vers = [...generated.vers, { name: "Client markup", ts: 1, opt: "B", doc: generated.opt.B, ap: {} }];
    generated.chat = [...generated.chat, { w: 1, t: "Add a cabin." }];
    generated.base = captureBasePlan(null, generated.brief);
    const opened = createStudioState(undefined, parseProjectFile(JSON.stringify({ app: "reaim", ...generated })));
    assert.ok(opened.opt.B.ents.some((entity) => !isRoom(entity)));
    assert.equal(basePlanOf(opened).ents.some((entity) => !isRoom(entity)), false);
    assert.equal(opened.base?.W, generated.brief.W);
    assert.match(sheetSvg(basePlanOf(opened), opened.look, opened.meta, "B", false, undefined, undefined, { title: "Base Plan" }), /Base Plan/);
  });

  test("a studio the user has worked in is restored", () => {
    const generated = generatedStudio();
    generated.vers = [...generated.vers, { name: "Client markup", ts: 1, opt: "B", doc: generated.opt.B, ap: {} }];
    generated.chat = [...generated.chat, { w: 1, t: "Add a cabin." }];
    assert.equal(unusedGeneratedStudio(generated), false);
    const opened = createStudioState(undefined, generated);
    assert.ok(opened.opt.B.ents.length > 0);
    assert.equal(opened.vers.at(-1)?.name, "Client markup");
  });

  test("editing a vacant project's brief keeps the floor empty", () => {
    const state = createStudioState({ name: "HQ", city: "Pune", area_sqft: 4200, seats: 40, finish_level: "standard" });
    const next = applyProjectRecord(state, { name: "HQ", city: "Pune", area_sqft: 5000, seats: 48, finish_level: "premium" }, true);
    assert.equal(studioVacant(next), true);
    assert.equal(next.opt.B.fin, "premium");
    assert.equal(next.brief.ws, 48);
  });

  test("blueprint, 2D, 3D, and render stay empty on a vacant floor", () => {
    const state = createStudioState();
    const doc = state.opt.B;
    const stats = metrics(doc, state.look, state.rates, state.brief.budget);
    assert.equal(stats.ws, 0);
    assert.equal(evaluateCompliance(doc, state.building ?? defaultContext()).results.length > 0, true);
    assert.match(sheetSvg(doc, state.look, state.meta, "B", false), /<svg/);
    assert.match(thumbnailSvg(doc, "B", state.look), /<svg/);
    for (const mode of ["3d", "render"] as const) {
      const scene = new THREE.Scene();
      populateStudioScene(scene, doc, state.look, mode);
      assert.equal(doc.ents.length, 0);
      assert.ok(scene.children.some((child) => child.userData.kind === "floor"));
      disposeStudioScene(scene);
    }
  });
});
