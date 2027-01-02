import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultContext } from "../src/compliance/context";
import { briefFromInputs } from "../src/studio/viditEngine";
import { fitFor } from "../src/studio/outfit";
import { runPlanJob } from "../src/studio/planJob";
import { planDrawnFloor } from "../src/studio/planFile";
import { briefStep, rememberPlanStep, withPlanProgress, type PlanStep } from "../src/studio/planSteps";
import { defaultLook } from "../src/knowledge/rules";
import type { OptionId } from "../src/studio/types";

describe("plan generation steps", () => {
  it("keeps a live log of floor and option messages", () => {
    const brief = briefStep(14000, 80, 100, 36, 24);
    let log = rememberPlanStep([], brief);
    assert.equal(log[0].state, "run");
    log = rememberPlanStep(log, { id: "rules", option: "B", title: "Option B, Balanced: building rules", detail: "Reading rules." });
    assert.equal(log[0].state, "done");
    assert.equal(log.at(-1)?.state, "run");
    log = rememberPlanStep(log, { id: "ready", option: "B", title: "Option B, Balanced is ready", detail: "80 workstations." });
    assert.equal(log.at(-1)?.state, "done");
  });

  it("reports detailed steps while one option is planned", () => {
    const brief = briefFromInputs({ areaSqft: 8000, seats: 40, density: 100 });
    const seen: PlanStep[] = [];
    const context = defaultContext();
    const planned = runPlanJob(
      {
        brief,
        doc: { W: brief.W, D: brief.D, ents: [], fin: "signature", notes: [] },
        option: "B",
        variation: 0,
        context,
        ids: [],
        startId: 1,
        fit: fitFor({ brief, look: defaultLook(), rates: {}, building: context }),
        fromBrief: true,
      },
      (step) => seen.push(step),
    );
    assert.ok(planned.ents.length > 0);
    assert.ok(seen.some((step) => step.id === "rules"));
    assert.ok(seen.some((step) => step.id === "rooms"));
    assert.ok(seen.some((step) => step.id === "fitout"));
    assert.match(seen.find((step) => step.id === "fitout")?.detail ?? "", /lights|accessories|chairs/i);
  });

  it("reports steps for every option planned together", async () => {
    const job = { W: 16, D: 12, ws: 8, cab: 1, meet: 1, booth: 0, budget: 1e8 } as ReturnType<typeof briefFromInputs>;
    const seen: Array<PlanStep & { option?: OptionId }> = [];
    await planDrawnFloor(job, { W: job.W, D: job.D, ents: [], fin: "signature", notes: [] }, 1, defaultContext(), [], {}, null, null, ["A", "B", "C"], () => {}, undefined, true, "B", (step) => seen.push(step));
    for (const option of ["A", "B", "C"] as OptionId[]) {
      assert.ok(seen.some((step) => step.option === option && step.id === "rules"), `missing rules for ${option}`);
      assert.ok(seen.some((step) => step.option === option && step.id === "fitout"), `missing fitout for ${option}`);
    }
  });

  it("restores the previous listener after a nested job", () => {
    const outer: string[] = [];
    const inner: string[] = [];
    withPlanProgress((step) => outer.push(step.id), () => {
      withPlanProgress((step) => inner.push(step.id), () => {
        // Nested planning must not leak into the outer listener.
      });
    });
    assert.deepEqual(inner, []);
    assert.deepEqual(outer, []);
  });
});
