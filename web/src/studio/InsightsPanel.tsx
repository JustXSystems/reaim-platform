"use client";

import type { IntelligenceReport } from "@/knowledge/evaluate";
import { gstLabel } from "./analysis";
import { formatInr } from "./catalog";
import type { DesignReview } from "./review";
import type { Metrics } from "./types";

const pct = (value: number) => `${Math.round(value * 100)}%`;

export function InsightsPanel({
  option,
  budget,
  stats,
  intelligence,
  review,
  notes,
  onClash,
}: {
  option: string;
  budget: number;
  stats: Metrics;
  intelligence: IntelligenceReport;
  review: DesignReview;
  notes: string[];
  onClash: (id: string) => void;
}) {
  const over = stats.Q.total > budget;
  const perSqft = stats.A ? stats.Q.total / stats.A / 10.764 : 0;
  const groups: Array<[string, number]> = [];
  for (const row of stats.Q.rows) {
    const current = groups.find(([name]) => name === row.g);
    if (current) current[1] += row.q * row.rate;
    else groups.push([row.g, row.q * row.rate]);
  }
  groups.push([gstLabel(), stats.Q.gst]);
  const span = Math.max(stats.Q.total, budget, 1);
  const colors = ["#629d87", "#6f97bf", "#e8a44e", "#64768a"];

  return (
    <>
      <p className="studio-muted">Estimated cost, option {option}</p>
      <p style={{ fontSize: 28, fontWeight: 600 }}>{formatInr(stats.Q.total)}</p>
      <p className="studio-muted">
        {formatInr(Math.abs(budget - stats.Q.total))} {over ? "over" : "under"} the {formatInr(budget)} budget
      </p>
      <div className="studio-stack" role="img" aria-label="Cost by category against the budget">
        {groups.map(([name, amount], index) => (
          <i key={name} style={{ width: `${(amount / span) * 100}%`, background: colors[index % colors.length] }} />
        ))}
      </div>
      {groups.map(([name, amount], index) => (
        <div key={name} className="studio-metric">
          <span>
            <i className="studio-dot" style={{ background: colors[index % colors.length] }} />
            {name}
          </span>
          <strong>{formatInr(amount)}</strong>
        </div>
      ))}
      <p className="studio-muted">Costs use sample rates. Edit them in BOQ.</p>
      <div className="studio-metric">
        <span>Workstations</span>
        <strong>{stats.ws}</strong>
      </div>
      <div className="studio-metric">
        <span>Meeting seats</span>
        <strong>{stats.ms}</strong>
      </div>
      <div className="studio-metric">
        <span>Floor per person</span>
        <strong>{stats.per.toFixed(1)} m²</strong>
      </div>
      <div className="studio-metric">
        <span>space in use</span>
        <strong>{Math.round(stats.use * 100)}%</strong>
      </div>
      <div className="studio-metric">
        <span>longest walk to exit</span>
        <strong>{stats.W.max.toFixed(1)} m</strong>
      </div>
      <div className="studio-metric">
        <span>per sq ft</span>
        <strong>{formatInr(perSqft)}</strong>
      </div>
      <div className="studio-metric">
        <span>Clashes</span>
        <strong>{stats.X.length}</strong>
      </div>
      <div className="studio-metric">
        <span>Layout score</span>
        <strong>{stats.score.toFixed(1)} / 10</strong>
      </div>
      {stats.parts.map(([name, value]) => (
        <div key={name} className="studio-metric">
          <span>{name}</span>
          <strong>{(value * 2).toFixed(1)} / 2</strong>
        </div>
      ))}
      {stats.X.length || stats.W.cut.length ? (
        <>
          {stats.X.slice(0, 8).map((clash) => (
            <button key={`${clash[0]}-${clash[1]}-${clash[2]}`} type="button" className="studio-clash" onClick={() => onClash(clash[0])}>
              {clash[2]}
            </button>
          ))}
          {stats.W.cut.map((id) => (
            <button key={id} type="button" className="studio-clash" onClick={() => onClash(id)}>
              This workstation has no route to the exit
            </button>
          ))}
        </>
      ) : (
        <p className="studio-muted">No overlaps.{stats.ws ? " Every workstation can reach the exit." : ""}</p>
      )}
      <section className="studio-knowledge" aria-label="Design review">
        <strong>Design review</strong>
        <div className="studio-metric">
          <span>Overall</span>
          <strong>{pct(review.score)}</strong>
        </div>
        {review.criteria.map((item) => (
          <div key={item.key} className="studio-metric">
            <span>{item.name}</span>
            <strong>{pct(item.score)}</strong>
          </div>
        ))}
        {review.notes.slice(0, 3).map((note) => (
          <p key={note} className="studio-muted">
            {note}
          </p>
        ))}
      </section>
      <section className="studio-knowledge" aria-label="Planning intelligence">
        <strong>Planning intelligence</strong>
        <div className="studio-metric">
          <span>Adjacency</span>
          <strong>
            {pct(intelligence.adjacency.score)} · {intelligence.adjacency.met}/{intelligence.adjacency.total}
          </strong>
        </div>
        <div className="studio-metric">
          <span>Zoning</span>
          <strong>{pct(intelligence.zoning.score)}</strong>
        </div>
        <div className="studio-metric">
          <span>Clearance</span>
          <strong>
            {pct(intelligence.clearance.score)} · {intelligence.clearance.met}/{intelligence.clearance.total}
          </strong>
        </div>
        <div className="studio-zonebar" role="img" aria-label="Floor area by zone">
          {intelligence.zoning.zones.map((zone) => (
            <i key={zone.key} title={`${zone.name} ${pct(zone.share)}`} style={{ width: pct(zone.share), background: zone.color }} />
          ))}
        </div>
        {intelligence.zoning.zones
          .filter((zone) => zone.share > 0)
          .map((zone) => (
            <div key={zone.key} className="studio-metric">
              <span>
                <i className="studio-dot" style={{ background: zone.color }} />
                {zone.name}
              </span>
              <span className="studio-muted">
                {pct(zone.share)} / {pct(zone.target)}
              </span>
            </div>
          ))}
        {[...intelligence.adjacency.issues.slice(0, 3), ...intelligence.zoning.issues.slice(0, 2), ...intelligence.facilities.issues.slice(0, 3)].map((issue) => (
          <p key={issue} className="studio-muted">
            {issue}
          </p>
        ))}
        {intelligence.clearance.issues.slice(0, 3).map((issue) => (
          <button key={issue.id} type="button" className="studio-clash" onClick={() => onClash(issue.id)}>
            {issue.text}
          </button>
        ))}
      </section>
      <p className="studio-muted">Design concept</p>
      {notes[0]?.startsWith("Architect scheme:") ? <p>{notes[0]}</p> : null}
      {notes.map((note, index) => (
        <p key={`${index}-${note}`} className="studio-muted">
          {note}
        </p>
      ))}
    </>
  );
}
