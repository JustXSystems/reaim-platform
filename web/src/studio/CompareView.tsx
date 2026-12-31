"use client";

import { useMemo } from "react";
import { defaultContext, withPlanningHeadcount } from "@/compliance/context";
import { canApply } from "@/compliance/apply";
import { evaluateCompliance, formatValue } from "@/compliance/evaluate";
import { outcomeLine } from "@/compliance/FixSummary";
import type { FixOutcome } from "@/compliance/generate";
import { checkedCount, nbcCompliance, STATUS_COLORS, STATUS_LABELS } from "@/compliance/present";
import type { ComplianceReport } from "@/compliance/types";
import { schemeFromNotes } from "./architects";
import { designReview } from "./review";
import { FINISHES, formatInr, OPTIONS } from "./catalog";
import { thumbnailSvg } from "./draw";
import { FeatureButton } from "./StudioFeature";
import type { Look, Metrics, OptionId, StudioState } from "./types";

const ROWS: Array<[string, (stats: Metrics) => number, (value: number) => string]> = [
  ["Estimated cost", (stats) => stats.Q.total, formatInr],
  ["Workstations", (stats) => stats.ws, (value) => String(value)],
  ["Meeting seats", (stats) => stats.ms, (value) => String(value)],
  ["Floor per person", (stats) => stats.per, (value) => `${value.toFixed(1)} m²`],
  ["Longest walk to exit", (stats) => stats.W.max, (value) => `${value.toFixed(1)} m`],
  ["Clashes", (stats) => stats.X.length, (value) => String(value)],
  ["Layout score", (stats) => stats.score, (value) => `${value.toFixed(1)} / 10`],
];

export function CompareView({
  state,
  allStats,
  onUse,
  fixing = false,
  outcomes = [],
  onAutoFix,
}: {
  fixing?: boolean;
  outcomes?: FixOutcome[];
  onAutoFix?: () => void;
  state: StudioState;
  allStats: Record<OptionId, Metrics>;
  onUse: (option: OptionId) => void;
}) {
  const look: Look = state.look;
  const reports = useMemo(() => {
    const building = withPlanningHeadcount(state.building ?? defaultContext(), state.brief.ws);
    return Object.fromEntries((["A", "B", "C"] as OptionId[]).map((option) => [option, evaluateCompliance(state.opt[option], building)])) as Record<OptionId, ComplianceReport>;
  }, [state.opt, state.building, state.brief.ws]);
  const topics = reports.B.results.filter((result) => (["A", "B", "C"] as OptionId[]).some((option) => {
    const status = reports[option].results.find((item) => item.topic === result.topic)?.status;
    return status === "pass" || status === "fail" || status === "warning";
  }));
  const reviews = useMemo(() => Object.fromEntries((["A", "B", "C"] as OptionId[]).map((option) => [option, designReview(state.opt[option])])) as Record<OptionId, ReturnType<typeof designReview>>, [state.opt]);
  const open = Object.values(reports).reduce((sum, report) => sum + report.results.filter(canApply).length, 0);
  return (
    <div className="studio-page">
      <div className="studio-page-head">
        <div>
          <h1>Compare layouts</h1>
          <p className="studio-muted">Bars are relative to the largest of the three.</p>
        </div>
        {onAutoFix && open ? (
          <div className="studio-page-actions">
            <FeatureButton feature="compare.autoFix" type="button" disabled={fixing} onClick={onAutoFix}>
              {fixing ? "Fixing…" : `Auto-fix all options (${open} ${open === 1 ? "issue" : "issues"})`}
            </FeatureButton>
          </div>
        ) : null}
      </div>
      <div className="studio-compare">
        {(["A", "B", "C"] as OptionId[]).map((option) => {
          const stats = allStats[option];
          const report = reports[option];
          const { passed, checked } = checkedCount(report);
          const nbc = nbcCompliance(report);
          const outcome = outcomes.find((item) => item.option === option);
          return (
            <div key={option}>
              <div dangerouslySetInnerHTML={{ __html: thumbnailSvg(state.opt[option], option, look) }} />
              <h2>
                {option} · {OPTIONS[option]}
              </h2>
              <p className="studio-muted">{schemeFromNotes(state.opt[option].notes) || OPTIONS[option]}</p>
              <p className="studio-muted">{FINISHES[state.opt[option].fin].n} finish</p>
              <p className="studio-nbc" data-nbc={option} data-ok={nbc.compliant ? "true" : "false"} style={{ color: nbc.compliant ? STATUS_COLORS.pass : STATUS_COLORS.fail }}>
                {nbc.label}
              </p>
              <p className="studio-muted">{nbc.detail}</p>
              {outcome ? (
                <details className="compliance-fixed" data-fixed={option}>
                  <summary>{outcomeLine(outcome)}</summary>
                  <ul>
                    {outcome.changes.map((change) => (
                      <li key={change}>{change}</li>
                    ))}
                  </ul>
                  {outcome.remaining.map((rest) => (
                    <p key={rest.topic}>
                      <b>{rest.title}</b> · {rest.building ? "for the developer" : rest.cause === "missing" ? "needs information" : "for an architect"}. {rest.detail}
                    </p>
                  ))}
                </details>
              ) : null}
              {ROWS.map(([name, read, format]) => {
                const value = read(stats);
                const max = Math.max(...(["A", "B", "C"] as OptionId[]).map((item) => read(allStats[item])), 1);
                const over = name === "Estimated cost" && value > state.brief.budget;
                return (
                  <div key={name} className="studio-compare-row">
                    <div>
                      <span>{over ? "Cost, over budget" : name}</span>
                      <strong>{format(value)}</strong>
                    </div>
                    <div className="studio-bar">
                      <i style={{ width: `${(value / max) * 100}%` }} />
                    </div>
                  </div>
                );
              })}
              <div className="studio-compare-row" data-review={option}>
                <div>
                  <span>Design review</span>
                  <strong>{Math.round(reviews[option].score * 100)}%</strong>
                </div>
                <div className="studio-bar">
                  <i style={{ width: `${reviews[option].score * 100}%` }} />
                </div>
              </div>
              <div className="studio-compare-row" data-compliance={option}>
                <div>
                  <span>Guidelines followed</span>
                  <strong style={{ color: report.counts.fail ? STATUS_COLORS.fail : STATUS_COLORS.pass }}>
                    {passed} / {checked}
                  </strong>
                </div>
                <div className="studio-bar">
                  <i style={{ width: `${checked ? (passed / checked) * 100 : 0}%`, background: report.counts.fail ? STATUS_COLORS.fail : STATUS_COLORS.pass }} />
                </div>
              </div>
              <FeatureButton feature="compare.use" type="button" className={state.cur === option ? "studio-go" : undefined} onClick={() => onUse(option)}>
                {state.cur === option ? `Continue with ${option}` : `Use option ${option}`}
              </FeatureButton>
            </div>
          );
        })}
      </div>
      <h2 style={{ marginTop: 20 }}>Building guidelines · {reports.B.name}</h2>
      <table className="compliance-compare">
        <thead>
          <tr>
            <th>Guideline</th>
            {(["A", "B", "C"] as OptionId[]).map((option) => (
              <th key={option}>
                {option} · {OPTIONS[option]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {topics.map((topic) => (
            <tr key={topic.topic}>
              <th scope="row">{topic.title}</th>
              {(["A", "B", "C"] as OptionId[]).map((option) => {
                const result = reports[option].results.find((item) => item.topic === topic.topic);
                if (!result) return <td key={option} />;
                return (
                  <td key={option} title={STATUS_LABELS[result.status]}>
                    <i className="studio-dot" style={{ background: STATUS_COLORS[result.status] }} />
                    {result.measured !== undefined ? formatValue(result.measured, result.unit) : STATUS_LABELS[result.status]}
                    {result.status === "fail" ? " · not followed" : ""}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
