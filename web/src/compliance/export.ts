import { CAUSE_LABELS } from "./cause";
import { STATUSES } from "./evaluate";
import { CATEGORY_LABELS, checkedCount, sourceText, STATUS_LABELS, summaryText } from "./present";
import type { Category, ComplianceReport, RuleResult, Severity, Source, Status } from "./types";

export const COMPLIANCE_COLUMNS = ["Category", "Guideline", "Status", "Measured", "Comparison", "Required", "Unit", "Cause", "Source", "Notes"];

export function complianceRows(report: ComplianceReport): string[][] {
  return report.results.map((result) => [
    CATEGORY_LABELS[result.category],
    result.title,
    STATUS_LABELS[result.status],
    result.measured === undefined ? "" : String(result.measured),
    result.op ?? "",
    result.required === undefined ? "" : String(result.required),
    result.unit ?? "",
    result.cause ? CAUSE_LABELS[result.cause] : "",
    [result.source, ...result.alsoCited].map(sourceText).join("; "),
    [result.message, result.reason ?? result.suggestion].filter(Boolean).join(" "),
  ]);
}

export function packText(report: ComplianceReport) {
  return report.packs.map((pack) => `${pack.name} ${pack.version}`).join(", ");
}

export function complianceNotes(report: ComplianceReport): string[] {
  const { passed, checked } = checkedCount(report);
  const notes = [`${report.name}: ${passed} of ${checked} checked guidelines followed.`];
  notes.push(`${report.occupants} occupants${report.assumedExits ? ", assumed exit positions" : ""}.`);
  const failed = report.results.filter((result) => result.status === "fail");
  if (failed.length) notes.push(`Needs attention: ${failed.slice(0, 2).map((result) => result.title).join(", ")}${failed.length > 2 ? ` and ${failed.length - 2} more` : ""}.`);
  if (report.counts.manual_review) notes.push(`${report.counts.manual_review} items need manual review.`);
  return notes;
}

function cell(value: string) {
  const safe = /^[=+\-@]/.test(value) && !Number.isFinite(Number(value)) ? `'${value}` : value;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function complianceCsv(project: string, option: string, report: ComplianceReport) {
  const rows = [
    [`${project}: compliance report`, `Option ${option}`],
    ["Rule packs", packText(report)],
    ["Summary", summaryText(report)],
    ["Occupants", String(report.occupants)],
    [],
    COMPLIANCE_COLUMNS,
    ...complianceRows(report),
  ];
  return `\ufeff${rows.map((row) => row.map(cell).join(",")).join("\r\n")}`;
}

const text = (value: unknown, max = 400) => String(value ?? "").slice(0, max);
const num = (value: unknown) => (value !== undefined && value !== null && Number.isFinite(Number(value)) ? Number(value) : undefined);

function cleanSource(value: unknown): Source {
  const source = (value ?? {}) as Partial<Source>;
  const url = typeof source.url === "string" && /^https?:\/\//.test(source.url) ? source.url.slice(0, 400) : undefined;
  return { code: text(source.code, 120), clause: text(source.clause, 120), ...(url ? { url } : {}) };
}

/** Validates a report stored with a saved version. */
export function sanitizeReport(value: unknown): ComplianceReport | undefined {
  const input = value as Partial<ComplianceReport> | undefined;
  if (!input || typeof input !== "object" || !Array.isArray(input.results)) return undefined;
  const results = input.results.slice(0, 200).flatMap((item): RuleResult[] => {
    if (!item || typeof item !== "object" || !item.topic) return [];
    const status: Status = STATUSES.includes(item.status) ? item.status : "manual_review";
    const category: Category = item.category in CATEGORY_LABELS ? item.category : "services";
    const severity: Severity = item.severity === "recommended" ? "recommended" : "mandatory";
    const measured = num(item.measured);
    const required = num(item.required);
    return [{
      topic: text(item.topic, 80),
      title: text(item.title, 120),
      category,
      severity,
      status,
      source: cleanSource(item.source),
      alsoCited: Array.isArray(item.alsoCited) ? item.alsoCited.slice(0, 6).map(cleanSource) : [],
      ...(measured !== undefined ? { measured } : {}),
      ...(required !== undefined ? { required } : {}),
      ...(item.op === ">=" || item.op === "<=" || item.op === "==" ? { op: item.op } : {}),
      ...(item.unit ? { unit: text(item.unit, 20) } : {}),
      entityIds: Array.isArray(item.entityIds) ? item.entityIds.slice(0, 100).map((id) => text(id, 40)) : [],
      geometry: [],
      missingInputs: Array.isArray(item.missingInputs) ? item.missingInputs.slice(0, 5) : [],
      message: text(item.message),
      ...(item.suggestion ? { suggestion: text(item.suggestion) } : {}),
      ...(item.assumed ? { assumed: true } : {}),
      ...(item.cause && Object.hasOwn(CAUSE_LABELS, item.cause) ? { cause: item.cause } : {}),
      ...(item.reason ? { reason: text(item.reason) } : {}),
    }];
  });
  const counts = Object.fromEntries(STATUSES.map((status) => [status, 0])) as Record<Status, number>;
  for (const result of results) counts[result.status] += 1;
  return {
    jurisdiction: text(input.jurisdiction, 40),
    name: text(input.name, 80),
    packs: Array.isArray(input.packs) ? input.packs.slice(0, 8).map((pack) => ({ id: text(pack?.id, 40), name: text(pack?.name, 80), version: text(pack?.version, 40) })) : [],
    occupants: num(input.occupants) ?? 0,
    assumedExits: input.assumedExits === true,
    counts,
    results,
  };
}
