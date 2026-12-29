import { formatValue } from "./evaluate";
import type { Category, ComplianceReport, RuleResult, Source, Status } from "./types";

export const CATEGORY_LABELS: Record<Category, string> = {
  fire: "Fire and escape",
  access: "Accessibility",
  space: "Space",
  sanitation: "Sanitation",
  services: "Services",
};

export const STATUS_LABELS: Record<Status, string> = {
  pass: "Followed",
  fail: "Not followed",
  warning: "Advisory",
  needs_input: "Needs input",
  manual_review: "Manual review",
  not_applicable: "Not applicable",
};

export const STATUS_COLORS: Record<Status, string> = {
  pass: "#2f9e6b",
  fail: "#d64545",
  warning: "#d9902b",
  needs_input: "#3d8bd9",
  manual_review: "#8a7ad6",
  not_applicable: "#8b98a6",
};

export const STATUS_ORDER: Status[] = ["fail", "warning", "needs_input", "pass", "manual_review", "not_applicable"];

const OPS = { ">=": "at least", "<=": "at most", "==": "exactly" } as const;

export function groupResults(report: ComplianceReport, filter: Status | null = null) {
  return (Object.keys(CATEGORY_LABELS) as Category[])
    .map((category) => ({
      category,
      label: CATEGORY_LABELS[category],
      results: report.results
        .filter((result) => result.category === category && (!filter || result.status === filter))
        .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)),
    }))
    .filter((group) => group.results.length);
}

export function valueText(result: RuleResult) {
  if (result.measured === undefined) return "";
  const measured = formatValue(result.measured, result.unit);
  if (result.required === undefined || !result.op) return measured;
  return `${measured} · required ${OPS[result.op]} ${formatValue(result.required, result.unit)}`;
}

export function sourceText(source: Source) {
  return `${source.code}, ${source.clause}`;
}

/** Share of automatically checked guidelines that are followed. */
export function checkedCount(report: ComplianceReport) {
  const { pass, fail, warning } = report.counts;
  return { passed: pass, checked: pass + fail + warning };
}

export function summaryText(report: ComplianceReport) {
  const { passed, checked } = checkedCount(report);
  return `${passed} of ${checked} checked guidelines followed`;
}

const PASSAGE_TOPICS = new Set(["egress.corridor.width", "access.route.width", "access.aisle.width", "access.facade.clearance"]);
const WASHROOM_TOPICS = new Set(["sanitation.wc.count", "sanitation.fixtures", "access.toilet.size", "space.toilet.area"]);

/** Mandatory failures make a layout non-compliant with NBC. */
export function nbcCompliance(report: ComplianceReport) {
  const failed = report.results.filter((result) => result.severity === "mandatory" && result.status === "fail");
  const callouts = [
    failed.some((result) => result.topic === "egress.stair.capacity") ? "tenant staircases" : "",
    failed.some((result) => PASSAGE_TOPICS.has(result.topic)) ? "passages" : "",
    failed.some((result) => WASHROOM_TOPICS.has(result.topic) || result.category === "sanitation") ? "washrooms" : "",
  ].filter(Boolean);
  const compliant = failed.length === 0;
  const pending = report.results.filter((result) => result.severity === "mandatory" && result.status === "needs_input").length;
  const caveats = [
    pending ? `${pending} ${pending === 1 ? "check still needs" : "checks still need"} building details.` : "",
    report.assumedExits ? "Exit positions are assumed." : "",
  ].filter(Boolean);
  return {
    compliant,
    label: compliant ? "NBC compliant" : "Does not comply with NBC",
    detail: compliant
      ? caveats.length
        ? `Every checked mandatory guideline is followed. ${caveats.join(" ")}`
        : "Every mandatory guideline on this layout is followed."
      : callouts.length
        ? `Mandatory failures include ${callouts.join(", ")}.`
        : `${failed.length} mandatory ${failed.length === 1 ? "guideline is" : "guidelines are"} not followed.`,
  };
}

export function hasHighlight(result: RuleResult) {
  return result.entityIds.length > 0 || result.geometry.length > 0;
}
