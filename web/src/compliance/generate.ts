import { furnitureSpec, isRoom } from "@/studio/catalog";
import { rememberIds, resetIds } from "@/studio/ids";
import { hasPlanGeometry, layoutFromBrief, layoutFromPlan } from "@/studio/layout";
import type { Brief, LayoutDoc, LayoutLimits, OptionId } from "@/studio/types";
import { applyGuideline, canApply } from "./apply";
import { constraintsFor } from "./constraints";
import { assumedExits, defaultContext, withPlanningHeadcount } from "./context";
import { evaluateCompliance, failures } from "./evaluate";
import { repairLayout } from "./repair";
import type { BuildingContext, ComplianceReport } from "./types";

const FIX_ORDER = [
  "egress.exit.count",
  "egress.exit.width",
  "egress.exit.capacity",
  "egress.exit.swing",
  "egress.travel.distance",
  "egress.deadend.length",
  "space.cabin.exit",
  "egress.corridor.width",
  "egress.reachability",
  "access.route.width",
  "access.door.width",
  "access.door.swing",
  "access.turning.space",
  "access.aisle.width",
  "sanitation.wc.count",
  "space.toilet.area",
  "access.toilet.size",
  "space.cabin.area",
  "space.cabin.width",
  "space.pantry.area",
];

const OPTIONS: OptionId[] = ["A", "B", "C"];

function penalty(report: ComplianceReport) {
  return failures(report).reduce((sum, result) => sum + 10 + Math.min(5, result.entityIds.length), 0) + report.counts.warning;
}

function settle(doc: LayoutDoc, context: BuildingContext, limits: LayoutLimits, keepDoors: boolean) {
  let current = doc;
  let report = evaluateCompliance(current, context);
  for (let pass = 0; pass < 2 && failures(report).length; pass += 1) {
    const repaired = repairLayout(current, report, context, limits, keepDoors);
    if (!repaired.changes.length) break;
    const next = evaluateCompliance(repaired.doc, context);
    if (penalty(next) >= penalty(report)) break;
    const seats = repaired.doc.ents.reduce((sum, entity) => sum + (entity.k === "desk" || entity.k === "bench" ? furnitureSpec(entity).seats || 1 : 0), 0);
    const notes = repaired.doc.notes.map((note) => note.replace(/^The drawn plan places \d+ seats/, `The drawn plan places ${seats} seats`));
    current = { ...repaired.doc, notes: [...notes, ...repaired.changes] };
    report = next;
  }
  return { doc: current, report };
}

function annotate(doc: LayoutDoc, report: ComplianceReport): LayoutDoc {
  const packs = report.packs.map((pack) => `${pack.name} ${pack.version}`).join(", ");
  const failed = report.counts.fail;
  const summary = failed ? `${failed} building ${failed === 1 ? "guideline needs" : "guidelines need"} attention.` : "All checked building guidelines are met.";
  return { ...doc, notes: [...doc.notes.slice(0, 38), `Checked against ${packs}. ${summary}`] };
}

function best(build: (limits: LayoutLimits) => LayoutDoc, limits: LayoutLimits, context: BuildingContext, keepDoors = false) {
  let chosen = settle(build(limits), context, limits, keepDoors);
  if (failures(chosen.report).length) {
    const tries: LayoutLimits[] = [
      { ...limits, corridor: limits.corridor + 0.3, aisle: limits.aisle + 0.2 },
      { ...limits, exitCount: Math.min(8, limits.exitCount + 1), corridor: limits.corridor + 0.2, travel: Math.max(18, limits.travel - 2), deadEnd: Math.max(12, limits.deadEnd - 1) },
    ];
    for (const next of tries) {
      const retry = settle(build(next), context, limits, keepDoors);
      if (penalty(retry.report) < penalty(chosen.report)) chosen = retry;
      if (!failures(chosen.report).length) break;
    }
  }
  return annotate(chosen.doc, chosen.report);
}

/** Repairs an edited layout in place and reports what changed. */
export function repairCompliant(doc: LayoutDoc, context: BuildingContext = defaultContext()) {
  const seats = doc.ents.reduce((sum, entity) => sum + (entity.k === "desk" || entity.k === "bench" ? furnitureSpec(entity).seats || 1 : 0), 0);
  const limits = constraintsFor(doc.W, doc.D, seats, context);
  const keepDoors = doc.notes.some((note) => note.startsWith("Converted from"));
  const settled = settle(doc, context, limits, keepDoors);
  if (settled.doc === doc) return { doc, changed: false };
  const notes = settled.doc.notes.filter((note) => !note.startsWith("Checked against"));
  return { doc: annotate({ ...settled.doc, notes }, settled.report), changed: true };
}

export function compliantLayout(brief: Brief, option: OptionId, variation = 0, context: BuildingContext = defaultContext()) {
  const planning = withPlanningHeadcount(context, brief.ws);
  return best((limits) => layoutFromBrief(brief, option, variation, limits), constraintsFor(brief.W, brief.D, brief.ws, planning), planning);
}

function planShell(doc: LayoutDoc, limits: LayoutLimits, context: BuildingContext): LayoutDoc {
  if (context.exits.length) return { ...doc, exits: undefined };
  const shell = { ...doc, ents: doc.ents.filter((entity) => isRoom(entity) || furnitureSpec(entity)?.part) };
  const exits = assumedExits(shell, limits.exitCount, limits.exitWidth).map(({ x, y, width }) => ({ x, y, width }));
  return { ...doc, exits };
}

export function compliantPlan(brief: Brief, option: OptionId, doc: LayoutDoc, variation = 0, context: BuildingContext = defaultContext()) {
  const planning = withPlanningHeadcount(context, brief.ws);
  const limits = constraintsFor(doc.W, doc.D, brief.ws, planning);
  const shell = planShell(doc, limits, planning);
  return best((bound) => layoutFromPlan(brief, option, shell, variation, bound), limits, planning, true);
}

export function compliantOptions(brief: Brief, variation = 0, context: BuildingContext = defaultContext()) {
  resetIds(1);
  return Object.fromEntries(OPTIONS.map((option) => [option, compliantLayout(brief, option, variation, context)])) as Record<OptionId, LayoutDoc>;
}

export function compliantOptionsFromPlan(brief: Brief, doc: LayoutDoc, variation = 0, context: BuildingContext = defaultContext()) {
  rememberIds(doc.ents.map((entity) => entity.id));
  return Object.fromEntries(OPTIONS.map((option) => [option, compliantPlan(brief, option, doc, variation, context)])) as Record<OptionId, LayoutDoc>;
}

function optionBrief(brief: Brief, doc: LayoutDoc): Brief {
  return { ...brief, W: doc.W, D: doc.D };
}

/** Redraws the current option from the architect program and the building rules. */
export function rebuildCompliant(brief: Brief, option: OptionId, doc: LayoutDoc, variation: number, context: BuildingContext) {
  rememberIds(doc.ents.map((entity) => entity.id));
  const next = optionBrief(brief, doc);
  return hasPlanGeometry(doc) ? compliantPlan(next, option, doc, variation, context) : compliantLayout(next, option, variation, context);
}

function keepBetter(current: LayoutDoc, candidate: LayoutDoc, context: BuildingContext) {
  return penalty(evaluateCompliance(candidate, context)) <= penalty(evaluateCompliance(current, context)) ? candidate : current;
}

/** Applies one guideline, then rebuilds the layout around that fix. */
export function applyAndRebuild(doc: LayoutDoc, context: BuildingContext, topic: string, brief: Brief, option: OptionId, variation: number) {
  const applied = applyGuideline(doc, withPlanningHeadcount(context, brief.ws), topic);
  if (!applied.changes.length) return { ...applied, rebuilt: false };
  const rebuilt = rebuildCompliant(brief, option, applied.doc, variation, applied.context);
  return { doc: keepBetter(applied.doc, rebuilt, applied.context), context: applied.context, changes: [...applied.changes, "Rebuilt the layout around this guideline."], rebuilt: true };
}

/** Walks each failing guideline, applies it, and rebuilds the layout. */
export function fixEachGuideline(doc: LayoutDoc, context: BuildingContext, brief: Brief, option: OptionId, variation: number) {
  let current = doc;
  let next = context;
  const changes: string[] = [];
  next = withPlanningHeadcount(next, brief.ws);
  for (let round = 0; round < 2; round += 1) {
    const report = evaluateCompliance(current, next);
    const topics = FIX_ORDER.filter((topic) => {
      const result = report.results.find((item) => item.topic === topic);
      return result ? canApply(result) : false;
    });
    if (!topics.length) break;
    for (const topic of topics) {
      const step = applyAndRebuild(current, next, topic, brief, option, variation + changes.length);
      if (!step.changes.length) continue;
      current = step.doc;
      next = step.context;
      changes.push(step.changes[0]);
    }
  }
  const rebuilt = rebuildCompliant(brief, option, current, variation, next);
  current = keepBetter(current, rebuilt, next);
  if (!changes.length && current === doc) return { doc, context, changes, changed: false };
  return { doc: current, context: next, changes, changed: true };
}
