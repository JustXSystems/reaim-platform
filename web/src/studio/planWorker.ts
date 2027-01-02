/// <reference lib="webworker" />
// The page side is not imported here, because it starts this worker and the bundler would follow that in a circle.
import { runPlanJob, type PlanReply, type PlanRequest } from "./planJob";

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = ({ data }: MessageEvent<PlanRequest & { option: PlanRequest["option"] }>) => {
  try {
    const doc = runPlanJob(data, (step) => {
      scope.postMessage({ type: "step", option: data.option, step } satisfies PlanReply);
    });
    scope.postMessage({ type: "done", option: data.option, doc } satisfies PlanReply);
  } catch (error) {
    scope.postMessage({ type: "failed", option: data.option, message: error instanceof Error ? error.message : "This floor could not be planned." } satisfies PlanReply);
  }
};
