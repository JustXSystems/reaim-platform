import { furnitureSpec, isRoom } from "@/studio/catalog";
import { rememberIds, resetIds } from "@/studio/ids";
import { layoutFromBrief, layoutFromPlan } from "@/studio/layout";
import type { Brief, LayoutDoc, LayoutLimits, OptionId } from "@/studio/types";
import { constraintsFor } from "./constraints";
import { assumedExits, defaultContext } from "./context";
import { evaluateCompliance, failures } from "./evaluate";
import { repairLayout } from "./repair";
import type { BuildingContext, ComplianceReport } from "./types";

const OPTIONS: OptionId[] = ["A", "B", "C"];
const ROUTES = new Set(["egress.corridor.width", "egress.reachability", "access.route.width", "access.turning.space", "access.aisle.width"]);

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
  if (failures(chosen.report).some((result) => ROUTES.has(result.topic))) {
    const roomier = { ...limits, corridor: limits.corridor + 0.3, aisle: limits.aisle + 0.2 };
    const retry = settle(build(roomier), context, limits, keepDoors);
    if (penalty(retry.report) < penalty(chosen.report)) chosen = retry;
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
  return best((limits) => layoutFromBrief(brief, option, variation, limits), constraintsFor(brief.W, brief.D, brief.ws, context), context);
}

function planShell(doc: LayoutDoc, limits: LayoutLimits, context: BuildingContext): LayoutDoc {
  if (context.exits.length) return { ...doc, exits: undefined };
  const shell = { ...doc, ents: doc.ents.filter((entity) => isRoom(entity) || furnitureSpec(entity)?.part) };
  const exits = assumedExits(shell, limits.exitCount, limits.exitWidth).map(({ x, y, width }) => ({ x, y, width }));
  return { ...doc, exits };
}

export function compliantPlan(brief: Brief, option: OptionId, doc: LayoutDoc, variation = 0, context: BuildingContext = defaultContext()) {
  const limits = constraintsFor(doc.W, doc.D, brief.ws, context);
  const shell = planShell(doc, limits, context);
  return best((bound) => layoutFromPlan(brief, option, shell, variation, bound), limits, context, true);
}

export function compliantOptions(brief: Brief, variation = 0, context: BuildingContext = defaultContext()) {
  resetIds(1);
  return Object.fromEntries(OPTIONS.map((option) => [option, compliantLayout(brief, option, variation, context)])) as Record<OptionId, LayoutDoc>;
}

export function compliantOptionsFromPlan(brief: Brief, doc: LayoutDoc, variation = 0, context: BuildingContext = defaultContext()) {
  rememberIds(doc.ents.map((entity) => entity.id));
  return Object.fromEntries(OPTIONS.map((option) => [option, compliantPlan(brief, option, doc, variation, context)])) as Record<OptionId, LayoutDoc>;
}
