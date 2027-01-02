import { compliantLayout, compliantPlan } from "@/compliance/generate";
import { activatePacks } from "@/compliance/resolve";
import { activateRuleState, type RuleState } from "@/compliance/ruleState";
import type { BuildingContext, RulePack } from "@/compliance/types";
import { activateKnowledge } from "@/knowledge/catalogSync";
import type { KnowledgeSnapshot } from "@/knowledge/runtime";
import { rememberIds, resetIds } from "./ids";
import { fitOut, type FitOptions } from "./outfit";
import { fitoutStep, reportPlanStep, withPlanProgress, type PlanStep, type PlanStepListener } from "./planSteps";
import type { Brief, LayoutDoc, OptionId } from "./types";

/** One option, planned away from the page. The worker and the page fallback both run this. */
export type PlanRequest = {
  brief: Brief;
  doc: LayoutDoc;
  option: OptionId;
  variation: number;
  context?: BuildingContext;
  ids: string[];
  startId: number;
  knowledge?: KnowledgeSnapshot | null;
  packs?: RulePack[] | null;
  rules?: RuleState | null;
  fit: FitOptions;
  /** Plan from the brief alone, with no drawn walls. */
  fromBrief?: boolean;
};

export type PlanReply =
  | { type: "step"; option: OptionId; step: PlanStep }
  | { type: "done"; option: OptionId; doc: LayoutDoc }
  | { type: "failed"; option: OptionId; message: string };

/** Ids of three options planned at once must not meet. Each worker starts this far after the last. */
export const ID_STRIDE = 8000;

export function runPlanJob(request: PlanRequest, onStep?: PlanStepListener): LayoutDoc {
  return withPlanProgress(onStep ?? null, () => {
    activateKnowledge(request.knowledge);
    activatePacks(request.packs);
    activateRuleState(request.rules);
    rememberIds(request.ids);
    resetIds(Math.max(request.startId, 1));
    const planned = request.fromBrief
      ? compliantLayout(request.brief, request.option, request.variation, request.context)
      : compliantPlan(request.brief, request.option, request.doc, request.variation, request.context);
    reportPlanStep(fitoutStep(request.option));
    return fitOut(planned, request.fit);
  });
}
