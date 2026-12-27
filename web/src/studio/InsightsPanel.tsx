"use client";

import { formatInr } from "./catalog";
import type { Metrics } from "./types";

export function InsightsPanel({
  option,
  budget,
  stats,
  onClash,
}: {
  option: string;
  budget: number;
  stats: Metrics;
  onClash: (id: string) => void;
}) {
  return (
    <>
      <p className="studio-muted">Estimated cost, option {option}</p>
      <p style={{ fontSize: 28, fontWeight: 600 }}>{formatInr(stats.Q.total)}</p>
      <p className="studio-muted">
        {formatInr(Math.abs(budget - stats.Q.total))} {stats.Q.total > budget ? "over" : "under"} the {formatInr(budget)} budget
      </p>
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
        <span>Clashes</span>
        <strong>{stats.X.length}</strong>
      </div>
      <div className="studio-metric">
        <span>Layout score</span>
        <strong>{stats.score.toFixed(1)}</strong>
      </div>
      {stats.X.slice(0, 8).map((clash) => (
        <button key={`${clash[0]}-${clash[1]}-${clash[2]}`} type="button" className="studio-clash" onClick={() => onClash(clash[0])}>
          {clash[2]}
        </button>
      ))}
    </>
  );
}
