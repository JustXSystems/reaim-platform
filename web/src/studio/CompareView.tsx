"use client";

import { schemeFromNotes } from "./architects";
import { FINISHES, formatInr, OPTIONS } from "./catalog";
import { thumbnailSvg } from "./draw";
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
}: {
  state: StudioState;
  allStats: Record<OptionId, Metrics>;
  onUse: (option: OptionId) => void;
}) {
  const look: Look = state.look;
  return (
    <div className="studio-page">
      <h1>Compare layouts</h1>
      <p className="studio-muted">Bars are relative to the largest of the three.</p>
      <div className="studio-compare">
        {(["A", "B", "C"] as OptionId[]).map((option) => {
          const stats = allStats[option];
          return (
            <div key={option}>
              <div dangerouslySetInnerHTML={{ __html: thumbnailSvg(state.opt[option], option, look) }} />
              <h2>
                {option} · {OPTIONS[option]}
              </h2>
              <p className="studio-muted">{schemeFromNotes(state.opt[option].notes) || OPTIONS[option]}</p>
              <p className="studio-muted">{FINISHES[state.opt[option].fin].n} finish</p>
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
              <button type="button" className={state.cur === option ? "studio-go" : undefined} onClick={() => onUse(option)}>
                {state.cur === option ? `Continue with ${option}` : `Use option ${option}`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
