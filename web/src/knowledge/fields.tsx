"use client";

import { useState, type ReactNode } from "react";
import { FURNITURE, ROOMS } from "@/studio/catalog";

export function optionLabel(option: string) {
  if (option === "workstation") return "Workstations";
  if (option in ROOMS) return ROOMS[option as keyof typeof ROOMS].n;
  if (option in FURNITURE) return FURNITURE[option as keyof typeof FURNITURE].n;
  return option;
}
import type { KnowledgeEntry, KnowledgeParameter, KnowledgeValue } from "./types";

export const same = (a: KnowledgeValue | undefined, b: KnowledgeValue | undefined) => JSON.stringify(a) === JSON.stringify(b);

export function formatValue(value: KnowledgeValue | undefined, unit = "") {
  if (value === undefined) return "—";
  if (typeof value === "boolean") return value ? "On" : "Off";
  if (Array.isArray(value)) return value.length ? value.join(", ") : "None";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "—";
    const text = Number.isInteger(value) ? value.toLocaleString("en-IN") : String(Math.round(value * 10000) / 10000);
    return unit ? `${text} ${unit}` : text;
  }
  return value;
}

export function invalidReason(param: KnowledgeParameter, value: KnowledgeValue): string | null {
  const check = (n: number) => {
    if (!Number.isFinite(n)) return "Enter a number";
    if (param.min != null && n < param.min) return `Minimum ${param.min}`;
    if (param.max != null && n > param.max) return `Maximum ${param.max}`;
    return null;
  };
  if (param.type === "number") return check(value as number);
  if (param.type === "integer") {
    if (!Number.isFinite(value as number)) return "Enter a number";
    return Number.isInteger(value) ? check(value as number) : "Enter a whole number";
  }
  if (param.type === "numbers") {
    const list = value as number[];
    if (!list.length) return "Add at least one value";
    if (list.length > 24) return "Use at most 24 values";
    for (const n of list) {
      if (!Number.isInteger(n)) return "Use whole numbers";
      const reason = check(n);
      if (reason) return reason;
    }
    return null;
  }
  if (param.type === "list") return (value as string[]).length > 24 ? "Use at most 24 items" : null;
  if (param.type === "text") return String(value).trim() ? null : "Enter text";
  return null;
}

export function Tag({ children, tone }: { children: ReactNode; tone?: "sage" | "amber" }) {
  return <span className={`vidit-knowledge-tag${tone === "sage" ? " is-sage" : tone === "amber" ? " is-amber" : ""}`}>{children}</span>;
}

export function ParameterField({
  param,
  value,
  dirty,
  onChange,
}: {
  param: KnowledgeParameter;
  value: KnowledgeValue;
  dirty: boolean;
  onChange: (value: KnowledgeValue) => void;
}) {
  const reason = invalidReason(param, value);
  const fallback = param.default ?? param.value;
  const wide = param.type === "text" || param.type === "list";
  return (
    <div className={`vidit-knowledge-field${dirty ? " is-dirty" : ""}${wide ? " is-wide" : ""}`}>
      <div className="vidit-knowledge-field-head">
        <span>{param.label}</span>
        {!same(value, fallback) ? (
          <button type="button" onClick={() => onChange(fallback)} title={`Default: ${formatValue(fallback, param.unit)}`}>
            Use default
          </button>
        ) : null}
      </div>
      {param.type === "number" || param.type === "integer" ? (
        <div className="vidit-knowledge-value">
          <input
            type="number"
            aria-label={param.label}
            min={param.min ?? undefined}
            max={param.max ?? undefined}
            step={param.step ?? "any"}
            value={Number.isFinite(value as number) ? (value as number) : ""}
            onChange={(event) => onChange(event.target.value === "" ? Number.NaN : Number(event.target.value))}
          />
          {param.unit ? <em>{param.unit}</em> : null}
        </div>
      ) : null}
      {param.type === "boolean" ? (
        <button type="button" role="switch" aria-checked={value as boolean} aria-label={param.label} onClick={() => onChange(!value)} className="vidit-knowledge-switch">
          <span>{value ? "On" : "Off"}</span>
        </button>
      ) : null}
      {param.type === "choice" ? (
        <select aria-label={param.label} value={value as string} onChange={(event) => onChange(event.target.value)}>
          {(param.options ?? []).map((option) => (
            <option key={option} value={option}>
              {optionLabel(option)}
            </option>
          ))}
        </select>
      ) : null}
      {param.type === "text" ? <input aria-label={param.label} value={value as string} maxLength={400} onChange={(event) => onChange(event.target.value)} /> : null}
      {param.type === "numbers" ? <NumbersInput param={param} value={value as number[]} onChange={onChange} /> : null}
      {param.type === "list" ? <ListInput param={param} value={value as string[]} onChange={onChange} /> : null}
      {reason ? <p className="vidit-knowledge-error">{reason}</p> : null}
      <p>
        {param.rationale}
        {param.min != null && param.max != null && param.type !== "numbers" ? ` Range ${param.min}–${param.max}.` : ""}
      </p>
    </div>
  );
}

function parseNumbers(text: string) {
  return text
    .split(/[,\s]+/)
    .filter(Boolean)
    .map(Number);
}

function NumbersInput({ param, value, onChange }: { param: KnowledgeParameter; value: number[]; onChange: (value: number[]) => void }) {
  const [text, setText] = useState(value.join(", "));
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (!same(parseNumbers(text), value)) setText(value.join(", "));
  }
  return (
    <input
      aria-label={param.label}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        onChange(parseNumbers(event.target.value));
      }}
    />
  );
}

function ListInput({ param, value, onChange }: { param: KnowledgeParameter; value: string[]; onChange: (value: string[]) => void }) {
  return (
    <div className="vidit-knowledge-chips">
      {value.map((item, index) => (
        <span key={`${item}-${index}`}>
          {optionLabel(item)}
          <button type="button" aria-label={`Remove ${item}`} onClick={() => onChange(value.filter((_, i) => i !== index))}>
            ×
          </button>
        </span>
      ))}
      <select
        aria-label={`Add to ${param.label}`}
        value=""
        onChange={(event) => {
          if (event.target.value) onChange([...value, event.target.value]);
        }}
      >
        <option value="">Add…</option>
        {(param.options ?? []).map((option) => (
          <option key={option} value={option}>
            {optionLabel(option)}
          </option>
        ))}
      </select>
    </div>
  );
}

type Reader = (entry: string, param: KnowledgeParameter) => KnowledgeValue;

const readOf = (entry: KnowledgeEntry, key: string, valueOf: Reader) => valueOf(entry.key, entry.parameters.find((p) => p.key === key)!);

export function AdjacencyMatrix({ entries, valueOf, onPick }: { entries: KnowledgeEntry[]; valueOf: Reader; onPick: (entry: string) => void }) {
  const rules = entries
    .filter((e) => e.key !== "policy")
    .map((e) => ({
      entry: e,
      from: String(readOf(e, "from", valueOf)),
      to: String(readOf(e, "to", valueOf)),
      score: Number(readOf(e, "affinity", valueOf)) || 0,
    }));
  const nodes = [...new Set(rules.flatMap((r) => [r.from, r.to]))];
  const cell = (a: string, b: string) => rules.find((r) => (r.from === a && r.to === b) || (r.from === b && r.to === a));
  return (
    <div className="vidit-knowledge-matrix">
      <table>
        <thead>
          <tr>
            <th />
            {nodes.map((n) => (
              <th key={n}>
                <span>{optionLabel(n)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {nodes.map((row) => (
            <tr key={row}>
              <th>{optionLabel(row)}</th>
              {nodes.map((col) => {
                const rule = cell(row, col);
                if (!rule) {
                  return (
                    <td key={col}>
                      <i />
                    </td>
                  );
                }
                const alpha = 0.2 + (Math.abs(rule.score) / 3) * 0.7;
                const background = rule.score > 0 ? `rgba(98,157,135,${alpha})` : rule.score < 0 ? `rgba(214,96,80,${alpha})` : "rgba(255,255,255,0.12)";
                return (
                  <td key={col}>
                    <button type="button" title={`${rule.entry.name}: ${rule.entry.summary}`} aria-label={rule.entry.name} onClick={() => onPick(rule.entry.key)} style={{ background }}>
                      {rule.score > 0 ? `+${rule.score}` : rule.score}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p>Green pulls spaces together and red keeps them apart. Select a cell to edit that rule.</p>
    </div>
  );
}

export function ZoneStrip({ entries, valueOf }: { entries: KnowledgeEntry[]; valueOf: Reader }) {
  const zones = entries
    .filter((e) => e.group === "zones")
    .map((e) => ({
      key: e.key,
      name: e.name,
      depth: Number(readOf(e, "depth", valueOf)) || 0,
      share: Number(readOf(e, "share", valueOf)) || 0,
      color: String(readOf(e, "color", valueOf)),
    }))
    .sort((a, b) => b.depth - a.depth);
  return (
    <div className="vidit-knowledge-zones">
      <p>Far side</p>
      <div className="vidit-knowledge-zone-strip">
        {zones.map((zone) => (
          <div key={zone.key} style={{ flexGrow: Math.max(0.02, zone.share), background: zone.color }}>
            <span>{zone.name}</span>
            <span>{Math.round(zone.share * 100)}%</span>
          </div>
        ))}
      </div>
      <p>Entry</p>
    </div>
  );
}
