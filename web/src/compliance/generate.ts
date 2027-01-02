import { furnitureSpec, generateBlockReason, isRoom, onFloor } from "@/studio/catalog";
import { rememberIds, resetIds } from "@/studio/ids";
import { completeFacilities } from "@/studio/facilities";
import { furnishShell } from "@/studio/furnishShell";
import { hasPlanGeometry, layoutCandidatesFromBrief, layoutFromPlan, pullFarCabins } from "@/studio/layout";
import { facilitiesStep, furnitureStep, guidelinesStep, reportPlanStep, roomsStep, rulesStep } from "@/studio/planSteps";
import { pointInPolygon } from "@/studio/roomShape";
import { designReview } from "@/studio/review";
import { fitServiceRooms, withServiceReserve } from "@/studio/serviceRooms";
import type { Brief, Entity, LayoutDoc, LayoutLimits, OptionId } from "@/studio/types";
import { applyGuideline, canApply, FIX_ORDER, fixable, isBuildingLimit, penalty } from "./apply";
import { causeSummary } from "./cause";
import { constraintsFor } from "./constraints";
import { assumedExits, defaultContext, drawnExits, withPlanningHeadcount } from "./context";
import { evaluateCompliance } from "./evaluate";
import { repairLayout } from "./repair";
import type { BuildingContext, Cause, ComplianceReport } from "./types";

const OPTIONS: OptionId[] = ["A", "B", "C"];

type Settled = { doc: LayoutDoc; report: ComplianceReport; fixed: string[] };

const deskSeats = (doc: LayoutDoc) => doc.ents.reduce((sum, entity) => sum + (entity.k === "desk" || entity.k === "bench" ? furnitureSpec(entity).seats || 1 : 0), 0);
const withSeats = (doc: LayoutDoc, extra: string[]) => {
  const seats = deskSeats(doc);
  return [...doc.notes.map((note) => note.replace(/^The drawn plan places \d+ seats/, `The drawn plan places ${seats} seats`)), ...extra];
};

type Progress = { doc: LayoutDoc; context: BuildingContext; report: ComplianceReport; changes: string[] };

/** Fixes each guideline in place, repeating a fix while it keeps improving the layout. */
function fixInPlace(doc: LayoutDoc, context: BuildingContext, report: ComplianceReport, mode: { warnings: boolean; exits: boolean }): Progress {
  const state: Progress = { doc, context, report, changes: [] };
  const wanted = (topic: string) => {
    const result = state.report.results.find((item) => item.topic === topic);
    return result && canApply(result) && (mode.warnings || result.status === "fail") ? result : undefined;
  };
  for (let round = 0; round < 2; round += 1) {
    const before = state.changes.length;
    for (const topic of FIX_ORDER) {
      for (let step = 0; step < 6; step += 1) {
        const result = wanted(topic);
        if (!result) break;
        const applied = applyGuideline(state.doc, state.context, topic, state.report);
        if (!applied.changes.length || !applied.report) break;
        const score = penalty(applied.report);
        const now = penalty(state.report);
        if (!mode.exits && (applied.context !== state.context || score >= now)) break;
        // Shared exits may need a rebuild, so the loop above generation accepts them for now.
        if (applied.context === state.context && (score > now || (score === now && step > 1))) break;
        if (mode.exits && applied.context !== state.context && score > now + 40) break;
        state.doc = { ...applied.doc, notes: state.doc.notes };
        state.context = applied.context;
        state.report = applied.report;
        state.changes.push(...applied.changes);
      }
    }
    if (state.changes.length === before) break;
  }
  return state;
}

/** Drops cabins whose walk to an exit is still too long after the floor is planned. */
function dropFarCabins(doc: LayoutDoc, report: ComplianceReport): LayoutDoc {
  const fail = report.results.find((result) => result.topic === "space.cabin.exit" && result.status === "fail");
  if (!fail?.entityIds.length) return doc;
  const gone = new Set(fail.entityIds);
  const cabins = doc.ents.filter((entity) => gone.has(entity.id));
  const insideCabin = (entity: Entity) =>
    cabins.some((cabin) => (cabin.poly && cabin.poly.length >= 3 ? pointInPolygon([entity.x, entity.y], cabin.poly) : Math.abs(entity.x - cabin.x) <= (cabin.w ?? 0) / 2 && Math.abs(entity.y - cabin.y) <= (cabin.d ?? 0) / 2));
  const names = cabins.map((cabin) => cabin.name || "Cabin");
  return {
    ...doc,
    ents: doc.ents.filter((entity) => !gone.has(entity.id) && (isRoom(entity) || !onFloor(entity) || !insideCabin(entity))),
    made: doc.made?.filter((id) => !gone.has(id)),
    notes: [...doc.notes, `${names.join(", ")} ${names.length > 1 ? "were" : "was"} left out, because the walk from the cabin to an exit is too long.`],
  };
}

const FURNITURE_WAYS = new Set(["egress.corridor.width", "access.route.width", "access.aisle.width", "access.walking.clearance", "egress.reachability", "access.turning.space", "egress.deadend.length"]);

function settle(doc: LayoutDoc, context: BuildingContext, limits: LayoutLimits, keepDoors: boolean, furniture = false): Settled {
  let current = doc;
  let report = evaluateCompliance(current, context);
  const fixed: string[] = [];
  // A drawn studio outline keeps its walls, but furniture that narrows a way can still move.
  const pending = (now: ComplianceReport) => furniture
    ? now.results.filter((result) => result.status === "fail" && FURNITURE_WAYS.has(result.topic) && result.cause !== "building")
    : fixable(now);
  for (let pass = 0; pass < 2 && pending(report).length; pass += 1) {
    const repaired = repairLayout(current, report, context, limits, keepDoors);
    if (!repaired.changes.length) break;
    const next = evaluateCompliance(repaired.doc, context);
    if (penalty(next) >= penalty(report)) break;
    current = { ...repaired.doc, notes: withSeats(repaired.doc, repaired.changes) };
    fixed.push(...repaired.changes);
    report = next;
  }
  if (!furniture && fixable(report).length) {
    const more = fixInPlace(current, context, report, { warnings: false, exits: false });
    if (more.changes.length) {
      current = { ...more.doc, notes: withSeats(more.doc, more.changes.slice(0, 6)) };
      report = more.report;
      fixed.push(...more.changes);
    }
  }
  return { doc: current, report, fixed };
}

function annotate(doc: LayoutDoc, report: ComplianceReport): LayoutDoc {
  const packs = report.packs.map((pack) => `${pack.name} ${pack.version}`).join(", ");
  const failed = report.counts.fail;
  const summary = failed ? `${failed} building ${failed === 1 ? "guideline needs" : "guidelines need"} attention${causeSummary(report) ? `: ${causeSummary(report)}` : ""}.` : "All checked building guidelines are met.";
  const notes = doc.notes.filter((note) => !note.startsWith("Checked against"));
  return { ...doc, notes: [...notes.slice(0, 38), `Checked against ${packs}. ${summary}`] };
}

type Plate = { W: number; D: number; seats: number };

function reserved(limits: LayoutLimits, context: BuildingContext, plate: Plate | undefined, keepDoors: boolean) {
  return plate && !keepDoors ? withServiceReserve(limits, plate.W, plate.D, context, plate.seats) : limits;
}

function asDocs(built: LayoutDoc | LayoutDoc[]) {
  return Array.isArray(built) ? built : [built];
}

function programCover(doc: LayoutDoc) {
  return doc.ents.filter((entity) => isRoom(entity) && ["cabin", "meeting", "board", "focus", "storeroom", "it", "training"].includes(entity.k)).length;
}

function preferSettled(next: Settled, current: Settled) {
  const nextPenalty = penalty(next.report);
  const currentPenalty = penalty(current.report);
  if (nextPenalty !== currentPenalty) return nextPenalty < currentPenalty;
  const nextCover = programCover(next.doc);
  const currentCover = programCover(current.doc);
  if (nextCover !== currentCover) return nextCover > currentCover;
  return designReview(next.doc).score > designReview(current.doc).score;
}

function best(build: (limits: LayoutLimits) => LayoutDoc | LayoutDoc[], limits: LayoutLimits, context: BuildingContext, keepDoors = false, plate?: Plate, program?: { brief: Brief; option: OptionId }, option?: OptionId) {
  const hold = reserved(limits, context, plate, keepDoors);
  const who = option ?? program?.option;
  const finish = (drawn: LayoutDoc, next: LayoutLimits) => {
    const seats = plate?.seats ?? Math.max(deskSeats(drawn), 0);
    const fitted = fitServiceRooms(drawn, context, seats, next.corridor);
    if (keepDoors) return fitted;
    const exits = context.exits.length ? context.exits : fitted.exits ?? [];
    return pullFarCabins(fitted, exits, next.cabinTravel + 4.2);
  };
  const draw = (bound: LayoutLimits) => {
    const next = reserved(bound, context, plate, keepDoors);
    const docs = asDocs(build(next));
    if (who) reportPlanStep(furnitureStep(who));
    let winner = finish(docs[0], next);
    let chosen = settle(winner, context, reserved(bound, context, plate, keepDoors), keepDoors);
    for (const doc of docs.slice(1)) {
      const candidate = finish(doc, next);
      const scored = settle(candidate, context, reserved(bound, context, plate, keepDoors), keepDoors);
      if (preferSettled(scored, chosen)) {
        winner = candidate;
        chosen = scored;
      }
    }
    return winner;
  };
  if (who) reportPlanStep(roomsStep(who, keepDoors, false));
  let chosen = settle(draw(limits), context, hold, keepDoors);
  if (who) reportPlanStep(guidelinesStep(who));
  // Failures fixed by the building itself, such as stairs or washrooms, never improve on a redraw.
  if (fixable(chosen.report).length) {
    const tries: LayoutLimits[] = [
      { ...limits, corridor: limits.corridor + 0.3, aisle: limits.aisle + 0.2 },
      { ...limits, exitCount: Math.min(8, limits.exitCount + 1), corridor: limits.corridor + 0.2, travel: Math.max(18, limits.travel - 2), deadEnd: Math.max(12, limits.deadEnd - 1) },
    ];
    for (const next of tries) {
      if (who) reportPlanStep(guidelinesStep(who, true));
      const held = reserved(next, context, plate, keepDoors);
      const retry = settle(draw(next), context, held, keepDoors);
      if (penalty(retry.report) < penalty(chosen.report)) chosen = retry;
      if (!fixable(chosen.report).length) break;
    }
  }
  if (program && !keepDoors && plate) {
    if (who) reportPlanStep(facilitiesStep(who));
    const seats = plate.seats;
    const escape = (report: ComplianceReport) => report.results.filter((result) => result.status === "fail" && ["egress.corridor.width", "access.route.width", "access.walking.clearance", "egress.reachability", "access.turning.space"].includes(result.topic)).length;
    for (const modest of [false, true]) {
      const completed = completeFacilities(chosen.doc, program.brief, program.option, context, seats, hold.corridor, modest);
      const finished = settle(completed, context, hold, keepDoors);
      if (escape(finished.report) <= escape(chosen.report) && penalty(finished.report) <= penalty(chosen.report) + 8) {
        chosen = finished;
        break;
      }
    }
  }
  return annotate(chosen.doc, chosen.report);
}

/** Repairs an edited layout in place and reports what changed. */
export function repairCompliant(doc: LayoutDoc, context: BuildingContext = defaultContext()) {
  // The walls of a drawn building are fixed, so there is nothing to move.
  if (doc.shell) return { doc, changed: false };
  const limits = constraintsFor(doc.W, doc.D, deskSeats(doc), context);
  const settled = settle(doc, context, limits, hasPlanGeometry(doc));
  if (settled.doc === doc) return { doc, changed: false };
  return { doc: annotate(settled.doc, settled.report), changed: true };
}

export function compliantLayout(brief: Brief, option: OptionId, variation = 0, context: BuildingContext = defaultContext()) {
  const planning = withPlanningHeadcount(context, brief.ws);
  reportPlanStep(rulesStep(option, brief.ws));
  return best((limits) => layoutCandidatesFromBrief(brief, option, variation, limits), constraintsFor(brief.W, brief.D, brief.ws, planning), planning, false, { W: brief.W, D: brief.D, seats: brief.ws }, { brief, option }, option);
}

function planShell(doc: LayoutDoc, limits: LayoutLimits, context: BuildingContext): LayoutDoc {
  if (context.exits.length || drawnExits(doc, context).length) return { ...doc, exits: undefined };
  const shell = { ...doc, ents: doc.ents.filter((entity) => isRoom(entity) || furnitureSpec(entity)?.part) };
  const exits = assumedExits(shell, limits.exitCount, limits.exitWidth).map(({ x, y, width }) => ({ x, y, width }));
  return { ...doc, exits };
}

export function compliantPlan(brief: Brief, option: OptionId, doc: LayoutDoc, variation = 0, context: BuildingContext = defaultContext()) {
  const planning = withPlanningHeadcount(context, brief.ws);
  const limits = constraintsFor(doc.W, doc.D, brief.ws, planning);
  reportPlanStep(rulesStep(option, brief.ws));
  const shell = planShell(doc, limits, planning);
  if (doc.shell) {
    const planned = doc.notes.some((note) => note.startsWith("Planned inside"));
    reportPlanStep(roomsStep(option, true, true));
    const finish = (roomLimit = Infinity) => {
      const furnished = furnishShell(shell, brief, option, variation, planning, roomLimit);
      reportPlanStep(furnitureStep(option));
      return planned ? settle(furnished, planning, limits, true, true) : { doc: furnished, report: evaluateCompliance(furnished, planning), fixed: [] as string[] };
    };
    let chosen = finish();
    reportPlanStep(guidelinesStep(option));
    if (planned && chosen.report.results.some((result) => result.topic === "space.cabin.exit" && result.status === "fail")) {
      chosen = settle(dropFarCabins(chosen.doc, chosen.report), planning, limits, true, true);
    }
    // If enclosed rooms pinch an escape route, plan again with fewer of the rooms the desks can spare.
    if (planned && chosen.report.results.some((result) => result.status === "fail" && ["egress.corridor.width", "access.route.width", "access.aisle.width", "access.walking.clearance", "egress.reachability", "egress.travel.distance", "space.washroom.program", "space.cabin.exit"].includes(result.topic))) {
      for (const roomLimit of [72, 48, 28, 0]) {
        reportPlanStep(guidelinesStep(option, true));
        const retry = finish(roomLimit);
        if (penalty(retry.report) < penalty(chosen.report) || (retry.report.counts.fail < chosen.report.counts.fail && deskSeats(retry.doc) >= Math.min(brief.ws, deskSeats(chosen.doc)))) chosen = retry;
        if (!chosen.report.counts.fail) break;
      }
      if (chosen.report.results.some((result) => result.topic === "space.cabin.exit" && result.status === "fail")) {
        chosen = settle(dropFarCabins(chosen.doc, chosen.report), planning, limits, true, true);
      }
    }
    return annotate(chosen.doc, chosen.report);
  }
  return best((bound) => layoutFromPlan(brief, option, shell, variation, bound), limits, planning, true, { W: doc.W, D: doc.D, seats: brief.ws }, undefined, option);
}

export function compliantOptions(brief: Brief, variation = 0, context: BuildingContext = defaultContext()) {
  resetIds(1);
  return Object.fromEntries(OPTIONS.map((option) => [option, compliantLayout(brief, option, variation, context)])) as Record<OptionId, LayoutDoc>;
}

export function compliantOptionsFromPlan(brief: Brief, doc: LayoutDoc, variation = 0, context: BuildingContext = defaultContext()) {
  rememberIds(doc.ents.map((entity) => entity.id));
  return Object.fromEntries(OPTIONS.map((option) => [option, compliantPlan(brief, option, doc, variation, context)])) as Record<OptionId, LayoutDoc>;
}

/** Redraws the current option from the architect program and the building rules. */
export function rebuildCompliant(brief: Brief, option: OptionId, doc: LayoutDoc, variation: number, context: BuildingContext) {
  rememberIds(doc.ents.map((entity) => entity.id));
  const next = { ...brief, W: doc.W, D: doc.D };
  return hasPlanGeometry(doc) ? compliantPlan(next, option, doc, variation, context) : compliantLayout(next, option, variation, context);
}

/** A redraw would drop washrooms and stairs that sit on a drawn layout. */
function canRebuild(doc: LayoutDoc) {
  if (generateBlockReason(doc.W, doc.D)) return false;
  return hasPlanGeometry(doc) ? doc.ents.some(isRoom) : true;
}

function tryRebuild(brief: Brief, option: OptionId, doc: LayoutDoc, variation: number, context: BuildingContext) {
  if (!canRebuild(doc)) return null;
  const rebuilt = rebuildCompliant(brief, option, doc, variation, context);
  return { doc: rebuilt, report: evaluateCompliance(rebuilt, context) };
}

/** Applies one guideline, then rebuilds the layout around that fix. */
export function applyAndRebuild(doc: LayoutDoc, context: BuildingContext, topic: string, brief: Brief, option: OptionId, variation: number) {
  const applied = applyGuideline(doc, withPlanningHeadcount(context, brief.ws), topic);
  if (!applied.changes.length || !applied.report) return { doc, context, changes: [], rebuilt: false };
  const rebuilt = tryRebuild(brief, option, applied.doc, variation, applied.context);
  const resolved = rebuilt?.report.results.find((result) => result.topic === topic);
  if (rebuilt && resolved && !canApply(resolved) && penalty(rebuilt.report) <= penalty(applied.report)) {
    return { doc: rebuilt.doc, context: applied.context, changes: [...applied.changes, "Rebuilt the layout around this guideline."], rebuilt: true };
  }
  return { doc: annotate({ ...applied.doc, notes: withSeats(applied.doc, []) }, applied.report), context: applied.context, changes: applied.changes, rebuilt: false };
}

export type FixOutcome = {
  option: OptionId;
  before: number;
  after: number;
  changes: string[];
  /** Guidelines this run settled. */
  solved: string[];
  /** Guidelines left for the developer or architect. */
  remaining: Array<{ topic: string; title: string; detail: string; building: boolean; cause?: Cause }>;
};

function outcome(option: OptionId, start: ComplianceReport, end: ComplianceReport, changes: string[]): FixOutcome {
  const open = (report: ComplianceReport) => report.results.filter((result) => result.status === "fail" || result.status === "warning");
  const left = new Set(open(end).map((result) => result.topic));
  return {
    option,
    before: start.counts.fail,
    after: end.counts.fail,
    changes: [...new Set(changes)],
    solved: open(start).filter((result) => !left.has(result.topic)).map((result) => result.title),
    remaining: open(end).map((result) => ({
      topic: result.topic,
      title: result.title,
      detail: result.reason ?? (isBuildingLimit(result) ? result.message : (result.suggestion ?? result.message)),
      building: isBuildingLimit(result),
      ...(result.cause ? { cause: result.cause } : {}),
    })),
  };
}

/** Fixes every guideline in place and redraws the layout only when in-place fixes fall short. */
export function fixEachGuideline(doc: LayoutDoc, context: BuildingContext, brief: Brief, option: OptionId, variation: number) {
  const planning = withPlanningHeadcount(context, brief.ws);
  const start = evaluateCompliance(doc, planning);
  if (!start.results.some(canApply)) return { doc, context, changes: [] as string[], changed: false, outcome: outcome(option, start, start, []) };

  let best = fixInPlace(doc, planning, start, { warnings: true, exits: true });
    const consider = (ctx: BuildingContext, changes: string[], seed: number) => {
    const rebuilt = tryRebuild(brief, option, doc, seed, ctx);
    if (!rebuilt) return;
    const fixed = fixInPlace(rebuilt.doc, ctx, rebuilt.report, { warnings: true, exits: false });
    const score = penalty(fixed.report);
    const current = penalty(best.report);
    // On equal compliance a redraw around new exits keeps more seats than an edited plan.
    const fuller = score === current && ctx !== planning && ctx.exits !== planning.exits && deskSeats(fixed.doc) > deskSeats(best.doc);
    if (score < current || fuller) {
      best = { ...fixed, doc: { ...fixed.doc, notes: withSeats(fixed.doc, ["Auto-fix redrew this layout to meet the building guidelines."]) }, changes: [...changes, "Redrew the layout to meet the building guidelines.", ...fixed.changes] };
    }
  };
  const exitChanges = () => best.changes.filter((change) => /^(Added|Widened|Set).*exit/.test(change));
  if (fixable(best.report).length || best.context !== planning) {
    consider(best.context, exitChanges(), variation);
    if (fixable(best.report).length) consider(best.context, exitChanges(), variation + 1);
  }
  if (!best.changes.length || penalty(best.report) >= penalty(start)) {
    return { doc, context, changes: [] as string[], changed: false, outcome: outcome(option, start, start, []) };
  }
  const notes = withSeats(best.doc, [...new Set(best.changes)].filter((change) => !best.doc.notes.includes(change) && !change.startsWith("Redrew")).slice(0, 8));
  const final = annotate({ ...best.doc, notes }, best.report);
  return { doc: final, context: best.context === planning ? context : best.context, changes: best.changes, changed: true, outcome: outcome(option, start, best.report, best.changes) };
}

/** Fixes options A, B, and C together, sharing any change to the placed exits. */
export function fixAllLayouts(options: Record<OptionId, LayoutDoc>, context: BuildingContext, brief: Brief, variation: number, first: OptionId = "B") {
  const order = [first, ...OPTIONS.filter((option) => option !== first)];
  const start = Object.fromEntries(OPTIONS.map((option) => [option, evaluateCompliance(options[option], withPlanningHeadcount(context, brief.ws))])) as Record<OptionId, ComplianceReport>;
  const out = { ...options };
  const changes: Record<OptionId, string[]> = { A: [], B: [], C: [] };
  let shared = context;
  let changed = false;
  const seen = new Map<OptionId, string>();
  const key = (ctx: BuildingContext) => JSON.stringify(ctx.exits);
  for (let pass = 0; pass < 2; pass += 1) {
    for (const option of order) {
      if (seen.get(option) === key(shared)) continue;
      const fixed = fixEachGuideline(out[option], shared, brief, option, variation);
      out[option] = fixed.doc;
      changes[option].push(...fixed.changes);
      changed ||= fixed.changed;
      shared = fixed.context;
      seen.set(option, key(shared));
    }
  }
  const outcomes = OPTIONS.map((option) => {
    const end = evaluateCompliance(out[option], withPlanningHeadcount(shared, brief.ws));
    if (key(shared) !== key(context)) {
      const own = outcome(option, start[option], end, []);
      if (own.solved.length && !changes[option].some((change) => /^(Added|Widened|Set).*exit/.test(change))) changes[option].unshift("Uses the exits updated for another option.");
      if (out[option] === options[option]) out[option] = annotate(out[option], end);
    }
    return outcome(option, start[option], end, changes[option]);
  });
  return { options: out, context: shared, changed, outcomes };
}
