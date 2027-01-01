import { floorArea } from "@/studio/shell";
import type { LayoutDoc } from "@/studio/types";
import { emptyBuilding, withCauses } from "./cause";
import { DEFAULT_EXIT_WIDTH } from "./context";
import { buildFacts, copyFacts, occupantLoad, seatCount, type Facts } from "./facts";
import { MEASURES } from "./measures";
import { activePacks, limitValue, matches, resolveRules, satisfies, type Scope } from "./resolve";
import type { BuildingContext, ComplianceReport, InputKey, ResolvedRule, RulePack, RuleResult, RuleSet, Status } from "./types";

export const STATUSES: Status[] = ["pass", "fail", "warning", "needs_input", "manual_review", "not_applicable"];

export const INPUT_LABELS: Record<InputKey, string> = {
  buildingHeight: "building height",
  floorLevel: "floor level",
  sprinklered: "sprinkler status",
  ceilingHeight: "ceiling height",
  exits: "exit positions",
  staircases: "tenant staircase count",
  fixtures: "confirmed WC, EWC, and wash-basin counts",
};

export function scopeFor(doc: LayoutDoc, context: BuildingContext, areaPerPerson = 10): Scope {
  const area = floorArea(doc);
  return { context, area, occupants: occupantLoad(area, seatCount(doc), areaPerPerson) };
}

function missing(context: BuildingContext, keys: InputKey[] = []) {
  return keys.filter((key) => (key === "exits" ? !context.exits.length : context[key] === undefined));
}

export function formatValue(value: number, unit?: string) {
  const shown = Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, "");
  return unit ? `${shown} ${unit}` : shown;
}

function evaluateRule(rule: ResolvedRule, facts: Facts, scope: Scope): RuleResult {
  const base: RuleResult = {
    topic: rule.topic,
    title: rule.title,
    category: rule.category,
    severity: rule.severity,
    status: "pass",
    source: rule.source,
    alsoCited: rule.alsoCited,
    entityIds: [],
    geometry: [],
    missingInputs: [],
    message: rule.summary,
  };
  if (!matches(rule.appliesWhen, scope)) return { ...base, status: "not_applicable", message: "This guideline does not apply to this floor." };
  const absent = missing(scope.context, rule.requires);
  if (absent.length) {
    return { ...base, status: "needs_input", missingInputs: absent, message: `Enter the ${absent.map((key) => INPUT_LABELS[key]).join(" and ")} to check this.` };
  }
  const measure = MEASURES[rule.measure];
  if (!measure) return { ...base, status: "manual_review" };
  const limit = rule.limit ? limitValue(rule.limit, scope) : 0;
  const result = measure(facts, rule, limit);
  const required = result.required ?? limit;
  let status: Status = result.status ?? "pass";
  if (!result.status && rule.limit && result.value !== undefined && !satisfies(rule.limit.op, result.value, required)) {
    status = rule.severity === "mandatory" ? "fail" : "warning";
  }
  const failed = status === "fail" || status === "warning";
  return {
    ...base,
    status,
    ...(result.value !== undefined ? { measured: result.value } : {}),
    ...(rule.limit ? { required, op: rule.limit.op, unit: rule.limit.unit } : result.required !== undefined ? { required: result.required, op: "<=", unit: "occupants" } : {}),
    entityIds: result.entityIds ?? [],
    geometry: result.geometry ?? [],
    missingInputs: result.missingInputs ?? [],
    message: result.message ?? rule.summary,
    ...(failed && rule.suggestion ? { suggestion: rule.suggestion } : {}),
    ...(result.assumed ? { assumed: true } : {}),
  };
}

export function rulesFor(doc: LayoutDoc, context: BuildingContext, packs: RulePack[] = activePacks()) {
  const scope = scopeFor(doc, context);
  return { scope, rules: resolveRules(scope, packs) };
}

export function ruleLimit(rules: RuleSet, scope: Scope, topic: string, fallback: number) {
  const rule = rules.rules.find((item) => item.topic === topic);
  return rule?.limit && matches(rule.appliesWhen, scope) ? limitValue(rule.limit, scope) : fallback;
}

type Empty = { key: string; facts: Facts; results: RuleResult[] };
const empties = new WeakMap<object, Empty[]>();

/** The same checks on the drawn building without furniture. They only change with the building and its details. */
function checkEmpty(doc: LayoutDoc, facts: Facts, rules: RuleSet, scope: Scope, areaPerPerson: number, exitWidth: number): Empty {
  const bare = emptyBuilding(doc);
  const key = JSON.stringify([facts.context, facts.occupants, scope.occupants, doc.exits, bare.ents, rules.packs, areaPerPerson, exitWidth]);
  const known = empties.get(doc.shell!) ?? [];
  const found = known.find((item) => item.key === key);
  if (found) return found;
  // As many people as in the layout, since the widths depend on them.
  const empty = copyFacts(buildFacts(bare, facts.context, areaPerPerson, exitWidth, true), { occupants: facts.occupants });
  const next = { key, facts: empty, results: rules.rules.map((rule) => evaluateRule(rule, empty, scope)) };
  empties.set(doc.shell!, [next, ...known].slice(0, 4));
  return next;
}

export function evaluateCompliance(doc: LayoutDoc, context: BuildingContext, packs: RulePack[] = activePacks()): ComplianceReport {
  const { scope, rules } = rulesFor(doc, context, packs);
  const capacity = rules.rules.find((rule) => rule.topic === "egress.exit.capacity");
  const areaPerPerson = typeof capacity?.params?.areaPerPerson === "number" ? capacity.params.areaPerPerson : 10;
  const exitWidth = Math.max(DEFAULT_EXIT_WIDTH, ruleLimit(rules, scope, "egress.exit.width", 1));
  const facts = buildFacts(doc, context, areaPerPerson, exitWidth, true);
  let results = rules.rules.map((rule) => evaluateRule(rule, facts, scope));
  if (doc.shell) {
    const empty = checkEmpty(doc, facts, rules, scope, areaPerPerson, exitWidth);
    results = withCauses(results, empty.results, facts, empty.facts);
  }
  const counts = Object.fromEntries(STATUSES.map((status) => [status, 0])) as Record<Status, number>;
  for (const result of results) counts[result.status] += 1;
  return {
    jurisdiction: rules.jurisdiction,
    name: rules.name,
    packs: rules.packs,
    occupants: facts.occupants,
    assumedExits: facts.assumedExits,
    counts,
    results,
  };
}

export function failures(report: ComplianceReport) {
  return report.results.filter((result) => result.status === "fail");
}

/** A compact copy for saved versions. */
export function snapshotReport(report: ComplianceReport): ComplianceReport {
  return { ...report, results: report.results.map((result) => ({ ...result, geometry: [] })) };
}
