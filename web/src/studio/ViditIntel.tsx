"use client";

import type { optionSummary } from "./viditEngine";
import { intelCheckOn, intelOnPage, type IntelPageId, type ViditFeatureMap } from "./viditFeatures";

type Summary = ReturnType<typeof optionSummary>;

function pct(score: number) {
  return `${Math.round(score * 100)}%`;
}

export function ViditIntelReport({
  summary,
  features,
  page,
  compact = false,
  title = "Intelligence",
}: {
  summary: Summary;
  features: ViditFeatureMap;
  page: IntelPageId;
  compact?: boolean;
  title?: string;
}) {
  if (!intelOnPage(features, page)) return null;
  const intel = summary.intelligence;
  const issues = [
    intelCheckOn(features, "intel.adjacency") ? intel.adjacency.issues : [],
    intelCheckOn(features, "intel.clearance") ? intel.clearance.issues.map((item) => item.text) : [],
    intelCheckOn(features, "intel.facilities") ? intel.facilities.issues : [],
    intelCheckOn(features, "intel.zoning") ? intel.zoning.issues : [],
    intelCheckOn(features, "intel.review") ? summary.review.notes : [],
  ].flat();

  return (
    <section className={`vidit-intel${compact ? " is-compact" : ""}`} aria-label={title}>
      <h3>{title}</h3>
      <table>
        <tbody>
          {intelCheckOn(features, "intel.adjacency") ? (
            <tr>
              <th scope="row">Adjacency</th>
              <td>{pct(intel.adjacency.score)}</td>
              {compact ? null : (
                <td>
                  {intel.adjacency.met} of {intel.adjacency.total} rules met
                </td>
              )}
            </tr>
          ) : null}
          {intelCheckOn(features, "intel.zoning") ? (
            <tr>
              <th scope="row">Zoning</th>
              <td>{pct(intel.zoning.score)}</td>
              {compact ? null : <td>{intel.zoning.issues[0] || "Zones follow the planning targets"}</td>}
            </tr>
          ) : null}
          {intelCheckOn(features, "intel.clearance") ? (
            <tr>
              <th scope="row">Clearance</th>
              <td>{pct(intel.clearance.score)}</td>
              {compact ? null : (
                <td>
                  {intel.clearance.met} of {intel.clearance.total} clearances met
                </td>
              )}
            </tr>
          ) : null}
          {intelCheckOn(features, "intel.circulation") ? (
            <tr>
              <th scope="row">Circulation</th>
              <td>{pct(intel.circulation.share)}</td>
              {compact ? null : <td>Target {pct(intel.circulation.target)} of the floor</td>}
            </tr>
          ) : null}
          {intelCheckOn(features, "intel.facilities") ? (
            <tr>
              <th scope="row">Facilities</th>
              <td>{intel.facilities.issues.length ? `${intel.facilities.issues.length} notes` : "Ready"}</td>
              {compact ? null : <td>{intel.facilities.issues[0] || "Shared rooms follow the brief"}</td>}
            </tr>
          ) : null}
          {intelCheckOn(features, "intel.review") ? (
            <tr>
              <th scope="row">Design review</th>
              <td>{summary.review.score.toFixed(1)} / 10</td>
              {compact ? null : <td>{summary.review.notes[0] || "The layout follows the planning review"}</td>}
            </tr>
          ) : null}
        </tbody>
      </table>
      {intelCheckOn(features, "intel.issues") && issues.length ? (
        <ul>
          {issues.slice(0, compact ? 3 : 8).map((item, index) => (
            <li key={`${index}-${item}`}>{item}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
