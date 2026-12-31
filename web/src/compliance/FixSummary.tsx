"use client";

import type { FixOutcome } from "./generate";
import { STATUS_COLORS } from "./present";

const count = (value: number, one: string, many = `${one}s`) => `${value} ${value === 1 ? one : many}`;

export function outcomeLine(outcome: FixOutcome) {
  if (!outcome.changes.length) return outcome.remaining.length ? "No automatic change helps this layout." : "Nothing needed fixing.";
  return `Fixed ${count(outcome.solved.length, "guideline")}`;
}

/** What an auto-fix changed and what is left for people to settle. */
export function FixSummary({ outcomes, onClose, onFocus }: { outcomes: FixOutcome[]; onClose: () => void; onFocus?: (topic: string) => void }) {
  const solved = outcomes.reduce((sum, item) => sum + item.solved.length, 0);
  const shared = outcomes
    .flatMap((item) => item.remaining.filter((left) => left.building))
    .filter((left, index, all) => all.findIndex((other) => other.topic === left.topic) === index);
  return (
    <section className="compliance-fix" aria-label="Auto-fix summary" aria-live="polite">
      <header>
        <strong>{solved ? `Auto-fix solved ${count(solved, "issue")}` : "Auto-fix summary"}</strong>
        <button type="button" aria-label="Close auto-fix summary" onClick={onClose}>
          Close
        </button>
      </header>
      {outcomes.map((item) => {
        const left = item.remaining.filter((rest) => !rest.building);
        return (
          <div key={item.option} data-fixed={item.option}>
            <b>
              Option {item.option} · <span style={{ color: item.after ? STATUS_COLORS.fail : STATUS_COLORS.pass }}>{item.before === item.after ? `${count(item.after, "failed check")}` : `failed checks ${item.before} → ${item.after}`}</span>
            </b>
            {item.changes.length ? (
              <details open={outcomes.length === 1}>
                <summary>{outcomeLine(item)}</summary>
                <ul>
                  {item.changes.map((change) => (
                    <li key={change}>{change}</li>
                  ))}
                </ul>
              </details>
            ) : (
              <p className="studio-muted">{outcomeLine(item)}</p>
            )}
            {left.map((rest) => (
              <p key={rest.topic} className="compliance-suggestion">
                {onFocus ? (
                  <button type="button" className="compliance-link" onClick={() => onFocus(rest.topic)}>
                    {rest.title}
                  </button>
                ) : (
                  <b>{rest.title}</b>
                )}
                : {rest.cause === "missing" ? "needs information." : "needs an architect."} {rest.detail}
              </p>
            ))}
          </div>
        );
      })}
      {shared.length ? (
        <div data-building-limits>
          <b>Raise with the developer</b>
          {shared.map((rest) => (
            <p key={rest.topic} className="compliance-suggestion">
              <b>{rest.title}</b>: {rest.detail}
            </p>
          ))}
        </div>
      ) : null}
      {outcomes.some((item) => item.changes.some((change) => /^(Added|Widened|Set).*exit/.test(change))) ? (
        <p className="studio-muted">Confirm changed exits with the developer and the fire consultant.</p>
      ) : null}
    </section>
  );
}
