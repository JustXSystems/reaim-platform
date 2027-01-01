import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultContext } from "../src/compliance/context";
import { compliantPlan } from "../src/compliance/generate";
import { furnitureSpec, isRoom } from "../src/studio/catalog";
import { peekNextId, rememberIds, resetIds } from "../src/studio/ids";
import { fitFor, fitOut } from "../src/studio/outfit";
import { planDrawnFloor } from "../src/studio/planFile";
import { ID_STRIDE, runPlanJob } from "../src/studio/planJob";
import { defaultLook } from "../src/knowledge/rules";
import type { Brief, LayoutDoc, OptionId } from "../src/studio/types";
import { buildingShell, structure } from "./shellFixture";

const brief = (doc: LayoutDoc, ws: number) => ({ W: doc.W, D: doc.D, ws, cab: 2, meet: 2, booth: 1, budget: 1e8 }) as Brief;
const desks = (doc: LayoutDoc) => doc.ents.filter((entity) => entity.k === "desk").length;

describe("planning a drawn floor away from the page", () => {
  it("matches the layout the page would have planned, including fittings", () => {
    const doc = structure(buildingShell());
    const job = brief(doc, 10);
    const context = defaultContext();
    rememberIds(doc.ents.map((entity) => entity.id));
    const start = peekNextId();
    const fit = fitFor({ brief: job, look: defaultLook(), rates: {}, building: context });
    const expected = fitOut(compliantPlan(job, "A", doc, 1, context), fit);
    const planned = runPlanJob({ brief: job, doc, option: "A", variation: 1, context, ids: doc.ents.map((entity) => entity.id), startId: start, fit });
    assert.equal(desks(planned), desks(expected));
    assert.equal(planned.ents.filter(isRoom).length, expected.ents.filter(isRoom).length);
    assert.ok(planned.ents.some((entity) => furnitureSpec(entity)));
  });

  it("gives three options planned at once ids that do not meet", () => {
    const doc = structure(buildingShell());
    const job = brief(doc, 10);
    const ids = doc.ents.map((entity) => entity.id);
    const start = 100;
    const planned = (["A", "B", "C"] as OptionId[]).map((option, index) =>
      runPlanJob({ brief: job, doc, option, variation: 1, context: defaultContext(), ids, startId: start + index * ID_STRIDE, fit: {} }),
    );
    for (const item of planned) {
      const own = item.ents.map((entity) => entity.id);
      assert.equal(new Set(own).size, own.length);
    }
    const kept = new Set(ids);
    const made = planned.flatMap((item) => item.ents.map((entity) => entity.id).filter((id) => id.startsWith("e") && !kept.has(id)));
    assert.ok(made.length);
    assert.equal(new Set(made).size, made.length);
    resetIds(1);
  });
});

describe("planning the current option first", () => {
  it("reports the option on screen before the other two", async () => {
    const job = { W: 16, D: 12, ws: 8, cab: 1, meet: 1, booth: 0, budget: 1e8 } as Brief;
    const seen: OptionId[] = [];
    await planDrawnFloor(job, { W: job.W, D: job.D, ents: [], fin: "signature", notes: [] }, 1, defaultContext(), [], {}, null, null, ["A", "B", "C"], ({ option }) => seen.push(option), undefined, true, "B");
    assert.equal(seen[0], "B");
    assert.deepEqual([...seen].sort(), ["A", "B", "C"]);
  });
});
