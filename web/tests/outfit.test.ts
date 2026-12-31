import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { defaultContext, effectiveExits } from "../src/compliance/context";
import { evaluateCompliance } from "../src/compliance/evaluate";
import { compliantLayout, compliantOptions, compliantPlan, repairCompliant } from "../src/compliance/generate";
import { deriveBrief } from "../src/knowledge/rules";
import { billOfQuantities, clashes } from "../src/studio/analysis";
import { clone, FURNITURE, furnitureSpec, isRoom, onFloor } from "../src/studio/catalog";
import { applyProjectRecord, createStudioState, parseProjectFile, sanitizeDoc } from "../src/studio/document";
import { drawPlan } from "../src/studio/draw";
import { inside, rect } from "../src/studio/geometry";
import { layoutFromBrief } from "../src/studio/layout";
import { bareLayout, fitAll, fitFor, fitItem, fitOut, isFitted, refitAfter } from "../src/studio/outfit";
import type { Entity, FurnitureKind, LayoutDoc, Look, RoomKind } from "../src/studio/types";

const look: Look = { floor: "oak", acc: "sage", light: "neutral" };
const state = (() => {
  const next = createStudioState();
  next.opt = fitAll(compliantOptions(next.brief, 0, next.building), fitFor(next));
  return next;
})();
const fitted = (doc: LayoutDoc) => doc.ents.filter(isFitted);
const kindsOn = (doc: LayoutDoc, host: Entity) => new Set<string>(doc.ents.filter((e) => e.on === host.id).map((e) => e.k));
const kindsIn = (doc: LayoutDoc, room: Entity) => {
  const b = rect(room);
  return new Set<string>(fitted(doc).filter((e) => e.x > b.x && e.x < b.x + b.w && e.y > b.y && e.y < b.y + b.d).map((e) => e.k));
};
const count = (doc: LayoutDoc, kind: string) => doc.ents.filter((e) => e.k === kind).length;

let serial = 0;
const room = (k: RoomKind, x: number, y: number, w: number, d: number, wall: Entity["wall"] = "solid", door: Entity["door"] = "s"): Entity => ({ id: `r${++serial}`, k, x, y, r: 0, w, d, wall, door, name: k });
const item = (k: FurnitureKind, x: number, y: number, r = 0): Entity => ({ id: `i${++serial}`, k, x, y, r });

function sample(): LayoutDoc {
  return {
    W: 32, D: 18, fin: "signature", notes: [],
    ents: [
      room("board", 5.5, 3.5, 7, 5), item("meet8", 5.5, 3.5), item("display", 5.5, 1.2),
      room("cabin", 12, 3.5, 4, 5, "glass"), item("exec", 12, 3.5), item("credenza", 12, 1.4),
      room("pantry", 18, 3.5, 6, 5), item("counter", 17.5, 1.5), item("dining", 18, 3.8),
      room("it", 24, 3, 4, 4), item("rack", 24, 3),
      room("training", 28.5, 10, 6, 6, "solid", "w"), item("desk", 28, 9, 3), item("desk", 28, 11, 3),
      room("storeroom", 22.5, 14, 4, 4, "solid", "n"), item("store", 22.5, 15.5, 2),
      room("lounge", 6, 11, 6, 5, "open"), item("sofa", 6, 12), item("coffee", 6, 10.9), item("wboard", 6, 8.6),
      room("reception", 16, 15.5, 6, 4, "open"), item("recep", 16, 14.6),
      item("bench", 14, 9), item("desk", 19, 9, 1), item("printer", 1, 8),
    ],
  };
}

describe("automatic fit-out", () => {
  test("every generated workstation gets a screen, keyboard and mouse", () => {
    for (const doc of Object.values(state.opt)) {
      assert.ok(doc.fit !== undefined);
      const desks = doc.ents.filter((e) => e.k === "desk" || e.k === "bench");
      const seats = desks.reduce((n, e) => n + furnitureSpec(e).seats!, 0);
      assert.ok(seats > 0);
      assert.ok(count(doc, "keyboard") >= seats);
      for (const desk of desks) {
        const mine = doc.ents.filter((e) => e.on === desk.id);
        const per = furnitureSpec(desk).seats!;
        assert.equal(mine.filter((e) => e.k === "monitor" || e.k === "dualmonitor").length, per);
        assert.equal(mine.filter((e) => e.k === "keyboard").length, per);
        assert.equal(mine.filter((e) => e.k === "mouse").length, per);
        for (const e of mine) if (furnitureSpec(e).mount === "surface") assert.ok(inside(rect(e), rect(desk), 0.05), e.k);
      }
      assert.ok(count(doc, "exitsign") >= 1);
      assert.ok(count(doc, "extinguisher") + count(doc, "co2ext") >= 1);
      assert.ok(count(doc, "smokedet") > 0 && count(doc, "sprinkler") > 0 && count(doc, "wifi") > 0);
      assert.ok(count(doc, "panellight") + count(doc, "linearlight") > 0);
    }
  });

  test("each kind of room and furniture receives suitable items", () => {
    const doc = fitOut(sample());
    const by = (k: string) => doc.ents.find((e) => e.k === k)!;
    const expect = (found: Set<string>, ...want: string[]) => {
      for (const w of want) assert.ok(found.has(w), `missing ${w} in ${[...found].join(",")}`);
    };
    expect(kindsOn(doc, by("meet8")), "tabletopbox", "confphone", "jug", "floorbox", "pendant");
    expect(kindsOn(doc, by("display")), "videobar");
    expect(kindsOn(doc, by("exec")), "monitor", "keyboard", "mouse", "ipphone", "webcam", "tasklamp", "pedestal", "wastebin");
    expect(kindsOn(doc, by("counter")), "sink", "tap", "microwave", "coffeemachine", "kettle", "cuprack");
    expect(kindsOn(doc, by("recep")), "monitor", "ipphone", "visitortab", "sanitizer", "vase", "pendant");
    expect(kindsOn(doc, by("sofa")), "cushion");
    expect(kindsOn(doc, by("coffee")), "magazines", "vase");
    expect(kindsOn(doc, by("wboard")), "markers");
    expect(kindsOn(doc, by("cabin")), "manifestation", "switchboard", "thermostat", "doorsign");
    expect(kindsOn(doc, by("lounge")), "rug");
    expect(kindsIn(doc, by("board")), "glassboard", "markers", "smokedet", "sprinkler", "slotdiff");
    expect(kindsIn(doc, by("pantry")), "purifier", "toweldisp", "fireblanket", "exhaust", "heatdet", "extinguisher", "firstaid");
    expect(kindsIn(doc, by("it")), "co2ext", "distboard", "cassette");
    assert.ok(!kindsIn(doc, by("it")).has("sprinkler"));
    expect(kindsIn(doc, by("training")), "projscreen", "projector", "ceilspeaker");
    expect(kindsIn(doc, by("storeroom")), "keybox", "safetysign");
  });

  test("fittings leave furniture, clashes and compliance untouched", () => {
    const brief = deriveBrief(30, 18);
    const ctx = defaultContext();
    const raw = compliantLayout(brief, "B", 0, ctx);
    const doc = fitOut(raw, { building: ctx, budget: brief.budget });
    assert.deepEqual(bareLayout(doc), raw);
    assert.deepEqual(doc.notes, raw.notes);
    assert.equal(new Set(doc.ents.map((e) => e.id)).size, doc.ents.length);
    assert.deepEqual(clashes(doc), clashes(raw));
    assert.deepEqual(evaluateCompliance(doc, ctx).counts, evaluateCompliance(raw, ctx).counts);
    assert.ok(count(doc, "exitsign") <= effectiveExits(ctx, raw).length);
    const ids = new Set(doc.ents.map((e) => e.id));
    for (const e of fitted(doc)) {
      assert.ok(!onFloor(e) && e.k in FURNITURE);
      if (furnitureSpec(e).mount === "surface") assert.ok(e.z && e.z > 0.3, e.k);
      if (e.on) assert.ok(ids.has(e.on));
    }
    assert.deepEqual(fitOut(doc, { building: ctx, budget: brief.budget }), doc);
    assert.deepEqual(sanitizeDoc(clone(doc)), clone(doc));
    assert.doesNotMatch(drawPlan(doc, look, { layers: { kit: true, service: true } }), /undefined|NaN/);
  });

  test("cost follows the finish and stays inside the budget", () => {
    const base = layoutFromBrief(deriveBrief(30, 18), "B");
    const cost = (doc: LayoutDoc) => billOfQuantities(doc, look, {}).total;
    const low = fitOut({ ...base, fin: "essential" });
    const high = fitOut({ ...base, fin: "premium" });
    assert.equal(low.fit, 1);
    assert.equal(high.fit, 3);
    assert.ok(cost(high) > cost(low));
    const mid = fitOut(base);
    const budget = cost(mid) - 1000;
    const trimmed = fitOut(base, { budget, look });
    assert.ok(trimmed.fit! < mid.fit!);
    assert.ok(cost(trimmed) <= budget);
    assert.equal(fitOut(base, { budget: 1 }).fit, 0);
  });

  test("building services follow the compliance context", () => {
    const doc = fitOut(sample(), { building: { ...defaultContext(), airConditioned: false, sprinklered: false } });
    for (const k of ["sprinkler", "diffuser", "slotdiff", "returngrille"]) assert.equal(count(doc, k), 0, k);
  });

  test("imported plans are fitted and washrooms are left alone", () => {
    const plan: LayoutDoc = {
      W: 24, D: 16, fin: "signature", notes: ["Converted from plan.png."],
      ents: [
        { id: "e1", k: "meeting", x: 3, y: 2, r: 0, w: 6, d: 4, wall: "glass", door: "s" },
        { id: "e2", k: "wc", x: 20, y: 2, r: 0, w: 3, d: 3, wall: "solid", door: "s", name: "2 WC" },
        { id: "e3", k: "pantry", x: 10, y: 2.5, r: 0, w: 6, d: 5, wall: "solid", door: "s" },
      ],
    };
    const raw = compliantPlan(deriveBrief(24, 16), "B", plan);
    const doc = fitOut(raw);
    assert.ok(fitted(doc).length > 50);
    assert.deepEqual(clashes(doc), clashes(raw));
    assert.equal(kindsIn(doc, doc.ents.find((e) => e.id === "e2")!).size, 0);
    assert.ok(count(doc, "wcsign") === 1);
    for (const r of doc.ents.filter(isRoom)) if (r.wall !== "open" && r.k === "meeting") assert.ok(kindsOn(doc, r).has("switchboard"));
  });

  test("hand-placed items survive refits and repairs", () => {
    const base = sample();
    const desk = base.ents.find((e) => e.k === "bench")!;
    const mine: Entity = { id: "e900", k: "sculpture", x: desk.x, y: desk.y - 0.4, r: 0, z: 0.75, on: desk.id };
    const doc = fitOut({ ...base, ents: [...base.ents, mine] });
    assert.ok(fitOut(doc).ents.some((e) => e.id === "e900"));
    const moved = clone(bareLayout(doc));
    moved.ents.find((e) => e.id === desk.id)!.x += 2;
    const after = refitAfter(doc, moved, {}, false);
    assert.equal(after.ents.find((e) => e.id === "e900")!.x, mine.x + 2);
    assert.ok(kindsOn(after, desk).has("keyboard"));
    const repaired = repairCompliant(bareLayout(state.opt.A));
    assert.equal(refitAfter(state.opt.A, repaired.doc, {}).fit, state.opt.A.fit);
  });

  test("a desk added by hand arrives with its own kit", () => {
    const desk: Entity = { id: "e950", k: "desk", x: 10, y: 12, r: 0 };
    const doc = state.opt.B;
    const next = fitItem({ ...doc, ents: [...doc.ents, desk] }, desk);
    assert.ok(kindsOn(next, desk).has("monitor"));
    assert.equal(new Set(next.ents.map((e) => e.id)).size, next.ents.length);
  });

  test("older layouts are fitted once on load", () => {
    const legacy = clone(state);
    for (const o of ["A", "B", "C"] as const) legacy.opt[o] = bareLayout(legacy.opt[o]);
    const loaded = createStudioState(undefined, legacy);
    assert.ok(fitted(loaded.opt.B).length > 0);
    // Users may clear every fitting; reloading keeps that choice.
    const cleared = clone(loaded);
    cleared.opt.B.ents = cleared.opt.B.ents.filter((e) => !isFitted(e));
    const again = createStudioState(undefined, parseProjectFile(JSON.stringify({ app: "reaim", ...cleared })));
    assert.equal(fitted(again.opt.B).length, 0);
    const project = { name: "HQ", area_sqft: 5000, seats: 40, finish_level: "premium" };
    const next = applyProjectRecord(loaded, project, true);
    assert.equal(next.opt.B.fin, "premium");
    assert.ok(fitted(next.opt.B).length > 0);
  });
});
