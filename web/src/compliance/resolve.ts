import bundled from "./packs.json";
import { readRuleState, ruleOn } from "./ruleState";
import type { BuildingContext, ComplianceRule, Condition, Limit, ResolvedRule, RulePack, RuleSet } from "./types";

export const BUNDLED_PACKS = (bundled as { packs: RulePack[] }).packs;
export const DEFAULT_JURISDICTION = "in-ka";

let active: RulePack[] = BUNDLED_PACKS;

export function activePacks() {
  return active;
}

export function usablePacks(packs: RulePack[] | null | undefined): RulePack[] | null {
  if (!Array.isArray(packs) || !packs.length) return null;
  try {
    return validatePacks(packs).length || !packs.some((pack) => pack.id === "in") ? null : packs;
  } catch {
    return null;
  }
}

let received: RulePack[] | null = null;

/** A server that still holds an older version of a bundled pack does not hide the newer bundled rules. */
function freshest(packs: RulePack[]) {
  const newer = (pack: RulePack) => BUNDLED_PACKS.find((own) => own.id === pack.id && own.effectiveFrom > pack.effectiveFrom);
  return packs.some(newer) ? packs.map((pack) => newer(pack) ?? pack) : packs;
}

export function activatePacks(packs: RulePack[] | null | undefined) {
  if (packs && (packs === active || packs === received)) return;
  const usable = usablePacks(packs);
  received = usable;
  active = usable ? freshest(usable) : BUNDLED_PACKS;
}

export type Scope = {
  context: BuildingContext;
  area: number;
  occupants: number;
};

export function matches(condition: Condition | undefined, scope: Scope): boolean {
  if (!condition) return true;
  const { context, area, occupants } = scope;
  if (condition.occupancy && !condition.occupancy.includes(context.occupancy)) return false;
  if (condition.construction && !condition.construction.includes(context.construction)) return false;
  if (condition.sprinklered !== undefined && Boolean(context.sprinklered) !== condition.sprinklered) return false;
  if (condition.airConditioned !== undefined && context.airConditioned !== condition.airConditioned) return false;
  if (condition.sharedToilets !== undefined && context.sharedToilets !== condition.sharedToilets) return false;
  if (condition.minArea !== undefined && area < condition.minArea) return false;
  if (condition.maxArea !== undefined && area > condition.maxArea) return false;
  if (condition.minHeight !== undefined && (context.buildingHeight === undefined || context.buildingHeight < condition.minHeight)) return false;
  if (condition.maxHeight !== undefined && (context.buildingHeight === undefined || context.buildingHeight > condition.maxHeight)) return false;
  if (condition.minFloor !== undefined && (context.floorLevel === undefined || context.floorLevel < condition.minFloor)) return false;
  if (condition.maxFloor !== undefined && (context.floorLevel === undefined || context.floorLevel > condition.maxFloor)) return false;
  if (condition.minOccupants !== undefined && occupants < condition.minOccupants) return false;
  if (condition.any && !condition.any.some((item) => matches(item, scope))) return false;
  return true;
}

export function limitValue(limit: Limit, scope: Scope): number {
  let value = limit.value ?? 0;
  if (limit.table) {
    const key = scope.context[limit.table.by];
    value = limit.table.values[key] ?? limit.table.default ?? value;
  }
  if (limit.per) {
    const quantity = limit.per.of === "occupants" ? scope.occupants : scope.area;
    const scaled = quantity * limit.per.factor;
    value = Math.max(limit.per.min ?? 0, limit.per.ceil ? Math.ceil(scaled - 1e-9) : scaled);
  }
  for (const modifier of limit.modifiers ?? []) {
    if (!matches(modifier.when, scope)) continue;
    if (modifier.set !== undefined) value = modifier.set;
    if (modifier.multiply !== undefined) value *= modifier.multiply;
  }
  return Math.round(value * 1000) / 1000;
}

export function satisfies(op: Limit["op"], measured: number, required: number) {
  const tolerance = 1e-6;
  if (op === ">=") return measured >= required - tolerance;
  if (op === "<=") return measured <= required + tolerance;
  return Math.abs(measured - required) <= tolerance;
}

function stricter(parent: ComplianceRule, child: ComplianceRule, scope: Scope) {
  if (!parent.limit || !child.limit || parent.limit.op !== child.limit.op) return child;
  const a = limitValue(parent.limit, scope);
  const b = limitValue(child.limit, scope);
  if (a === b && typeof parent.params?.width === "number" && typeof child.params?.width === "number") {
    const size = (rule: ComplianceRule) => Number(rule.params?.width ?? 0) * Number(rule.params?.depth ?? 1);
    return size(child) > size(parent) ? child : parent;
  }
  if (parent.limit.op === ">=") return b > a ? child : parent;
  if (parent.limit.op === "<=") return b < a ? child : parent;
  return child;
}

export function publishedPacks(packs: RulePack[] = active, on = new Date().toISOString().slice(0, 10)) {
  const latest = new Map<string, RulePack>();
  for (const pack of packs) {
    if (pack.status !== "published" || pack.effectiveFrom > on) continue;
    const current = latest.get(pack.id);
    if (!current || pack.effectiveFrom > current.effectiveFrom) latest.set(pack.id, pack);
  }
  return latest;
}

export function packChain(jurisdiction: string, packs: RulePack[] = active, on?: string): RulePack[] {
  const available = publishedPacks(packs, on);
  const chain: RulePack[] = [];
  const seen = new Set<string>();
  let pack = available.get(jurisdiction) ?? available.get("in");
  while (pack && !seen.has(pack.id)) {
    seen.add(pack.id);
    chain.unshift(pack);
    pack = pack.extends ? available.get(pack.extends) : undefined;
  }
  return chain;
}

export function resolveRules(scope: Scope, packs: RulePack[] = active, on?: string): RuleSet {
  const chain = packChain(scope.context.jurisdiction, packs, on);
  const merged = new Map<string, ResolvedRule>();
  const flags = readRuleState();
  for (const pack of chain) {
    for (const rule of pack.rules) {
      if (!ruleOn(pack.id, rule.topic, flags)) continue;
      const next: ResolvedRule = { ...rule, packId: pack.id, packVersion: pack.version, alsoCited: [] };
      const current = merged.get(rule.topic);
      if (!current) {
        merged.set(rule.topic, next);
        continue;
      }
      const currentApplies = matches(current.appliesWhen, scope);
      const nextApplies = matches(rule.appliesWhen, scope);
      let winner: ResolvedRule;
      if (rule.merge === "override") winner = next;
      else if (!nextApplies) winner = current;
      else if (!currentApplies) winner = next;
      else winner = stricter(current, rule, scope) === rule ? next : current;
      const loser = winner === next ? current : next;
      merged.set(rule.topic, { ...winner, alsoCited: [...winner.alsoCited, loser.source, ...loser.alsoCited] });
    }
  }
  const leaf = chain.at(-1);
  return {
    jurisdiction: leaf?.id ?? scope.context.jurisdiction,
    name: leaf?.name ?? scope.context.jurisdiction,
    packs: chain.map(({ id, name, version }) => ({ id, name, version })),
    rules: [...merged.values()],
  };
}

export function jurisdictionForCity(city: string | undefined, packs: RulePack[] = active) {
  const key = (city ?? "").trim().toLowerCase();
  if (!key) return DEFAULT_JURISDICTION;
  const available = [...publishedPacks(packs).values()];
  const byCity = available.find((pack) => pack.jurisdiction.city && (pack.jurisdiction.city.toLowerCase() === key || pack.aliases?.includes(key)));
  if (byCity) return byCity.id;
  const byState = available.find((pack) => !pack.jurisdiction.city && (pack.name.toLowerCase() === key || pack.aliases?.includes(key)));
  return byState?.id ?? "in";
}

export function jurisdictions(packs: RulePack[] = active) {
  return [...publishedPacks(packs).values()].map(({ id, name, jurisdiction }) => ({ id, name, jurisdiction }));
}

const CATEGORIES = new Set(["fire", "access", "space", "sanitation", "services"]);
const OPS = new Set([">=", "<=", "=="]);

export function validatePacks(packs: RulePack[], measures?: ReadonlySet<string>): string[] {
  const errors: string[] = [];
  if (!Array.isArray(packs) || !packs.length) return ["No rule packs were provided."];
  const ids = new Set(packs.map((pack) => pack.id));
  const versions = new Set<string>();
  for (const pack of packs) {
    const label = `${pack.id}@${pack.version}`;
    if (versions.has(label)) errors.push(`${label} is duplicated.`);
    versions.add(label);
    if (!pack.id || !pack.version || !pack.name) errors.push(`${label} needs an id, name, and version.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(pack.effectiveFrom ?? "")) errors.push(`${label} needs an effective date.`);
    if (pack.extends && !ids.has(pack.extends)) errors.push(`${label} extends unknown pack ${pack.extends}.`);
    const seen = new Set<string>([pack.id]);
    let parent = pack.extends;
    while (parent) {
      if (seen.has(parent)) {
        errors.push(`${label} has a circular parent chain.`);
        break;
      }
      seen.add(parent);
      parent = packs.find((item) => item.id === parent)?.extends;
    }
    const topics = new Set<string>();
    for (const rule of pack.rules ?? []) {
      const at = `${label} ${rule.topic}`;
      if (!rule.topic || topics.has(rule.topic)) errors.push(`${at} needs a unique topic.`);
      topics.add(rule.topic);
      if (!rule.title || !rule.summary) errors.push(`${at} needs a title and summary.`);
      if (!CATEGORIES.has(rule.category)) errors.push(`${at} has an unknown category.`);
      if (rule.severity !== "mandatory" && rule.severity !== "recommended") errors.push(`${at} has an unknown severity.`);
      if (!rule.source?.code || !rule.source?.clause) errors.push(`${at} needs a source and clause.`);
      if (!rule.measure || (measures && !measures.has(rule.measure))) errors.push(`${at} uses unknown measure ${rule.measure}.`);
      if (rule.limit) {
        const { op, value, table, per } = rule.limit;
        if (!OPS.has(op)) errors.push(`${at} has an unknown comparison.`);
        if (value === undefined && !table && !per) errors.push(`${at} has no limit value.`);
        if (value !== undefined && !Number.isFinite(value)) errors.push(`${at} has an invalid limit value.`);
      }
    }
  }
  return errors;
}
