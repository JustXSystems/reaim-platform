"use client";

import { formatInr } from "./catalog";
import type { Metrics } from "./types";

export function InsightsPanel({
  option,
  budget,
  stats,
  notes,
  onClash,
}: {
  option: string;
  budget: number;
  stats: Metrics;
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
  groups.push(["GST 18%", stats.Q.gst]);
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
          {stats.W.cut.length ? (
            <button type="button" className="studio-clash" onClick={() => onClash(stats.W.cut[0])}>
              {stats.W.cut.length} workstation{stats.W.cut.length === 1 ? "" : "s"} have no route to the exit
            </button>
          ) : null}
        </>
      ) : (
        <p className="studio-muted">No overlaps.{stats.ws ? " Every workstation can reach the exit." : ""}</p>
      )}
      <p className="studio-muted">Design concept</p>
      {notes[0]?.startsWith("Architect scheme:") ? <p>{notes[0]}</p> : null}
      {notes.map((note) => (
        <p key={note} className="studio-muted">
          {note}
        </p>
      ))}
    </>
  );
}
