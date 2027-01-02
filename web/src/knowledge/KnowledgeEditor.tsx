"use client";

import { useMemo, useState } from "react";
import { listKnowledgeRevisions, resetKnowledge, revertKnowledgeRevision, updateKnowledge } from "@/lib/api";
import { useViditFeatures } from "@/studio/ViditFeature";
import { featureOn, featureShown } from "@/studio/viditFeatures";
import { activateKnowledge } from "./catalogSync";
import { AdjacencyMatrix, formatValue, invalidReason, ParameterField, same, Tag, ZoneStrip } from "./fields";
import { KnowledgePreview } from "./KnowledgePreview";
import { knowledgeSnapshot } from "./runtime";
import type { KnowledgeBase, KnowledgeChange, KnowledgeParameter, KnowledgeRevision, KnowledgeValue } from "./types";
import "./knowledge.css";

const pathOf = (domain: string, entry: string, key: string) => `${domain}/${entry}/${key}`;

export function KnowledgeEditor({
  initial,
  initialRevisions,
  embedded = false,
}: {
  initial: KnowledgeBase;
  initialRevisions: KnowledgeRevision[];
  embedded?: boolean;
}) {
  const [base, setBase] = useState(initial);
  const [revisions, setRevisions] = useState(initialRevisions);
  const [domainKey, setDomainKey] = useState(initial.domains[0]?.key ?? "");
  const [query, setQuery] = useState("");
  const [refinedOnly, setRefinedOnly] = useState(false);
  const [draft, setDraft] = useState<Record<string, KnowledgeChange>>({});
  const [note, setNote] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [side, setSide] = useState<"preview" | "history">("preview");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const features = useViditFeatures();
  const show = (id: Parameters<typeof featureShown>[1]) => featureShown(features, id);
  const on = (id: Parameters<typeof featureOn>[1]) => featureOn(features, id);

  const domain = base.domains.find((item) => item.key === domainKey) ?? base.domains[0];
  const params = useMemo(() => {
    const map = new Map<string, { param: KnowledgeParameter; entry: string }>();
    for (const d of base.domains) for (const e of d.entries) for (const p of e.parameters) map.set(pathOf(d.key, e.key, p.key), { param: p, entry: e.name });
    return map;
  }, [base]);

  const changes = Object.values(draft);
  const invalid = changes.filter((c) => {
    const found = params.get(pathOf(c.domain, c.entry, c.key));
    return found ? invalidReason(found.param, c.value) : false;
  });
  const valueOf = (d: string, e: string, p: KnowledgeParameter) => draft[pathOf(d, e, p.key)]?.value ?? p.value;

  const edit = (d: string, e: string, p: KnowledgeParameter, value: KnowledgeValue) => {
    const path = pathOf(d, e, p.key);
    setDraft((current) => {
      const next = { ...current };
      if (same(value, p.value)) delete next[path];
      else next[path] = { domain: d, entry: e, key: p.key, value };
      return next;
    });
  };

  const run = async (action: () => Promise<KnowledgeBase>, done: string) => {
    setPending(true);
    setMessage(null);
    try {
      const next = await action();
      setBase(next);
      activateKnowledge(knowledgeSnapshot(next));
      setDraft({});
      setNote("");
      setRevisions(await listKnowledgeRevisions());
      setMessage({ tone: "ok", text: done });
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "The knowledge base could not be saved." });
    } finally {
      setPending(false);
    }
  };

  const previewBase = useMemo<KnowledgeBase>(() => {
    if (!Object.keys(draft).length) return base;
    return {
      ...base,
      domains: base.domains.map((d) => ({
        ...d,
        entries: d.entries.map((e) => ({
          ...e,
          parameters: e.parameters.map((p) => {
            const change = draft[pathOf(d.key, e.key, p.key)];
            return change && !invalidReason(p, change.value) ? { ...p, value: change.value } : p;
          }),
        })),
      })),
    };
  }, [base, draft]);

  const needle = query.trim().toLowerCase();
  const searching = needle.length > 0;
  const visible = (searching ? base.domains : [domain]).flatMap((d) =>
    d.entries
      .map((entry) => {
        const entryHit = !searching || `${entry.name} ${entry.summary} ${entry.key} ${entry.group ?? ""}`.toLowerCase().includes(needle);
        const shown = entry.parameters.filter((p) => {
          if (refinedOnly && !p.refined && !draft[pathOf(d.key, entry.key, p.key)]) return false;
          return entryHit || `${p.label} ${p.key} ${p.rationale}`.toLowerCase().includes(needle);
        });
        return { d, entry, shown };
      })
      .filter((item) => item.shown.length),
  );
  const refined = [...params.values()].filter(({ param }) => param.refined).length;

  if (!embedded && !show("settings.knowledge")) {
    return (
      <main className="vidit-knowledge">
        <h1>Knowledge base is hidden</h1>
        <p className="vidit-knowledge-lead">Turn the Knowledge tab back on in Settings.</p>
      </main>
    );
  }

  return (
    <main className="vidit-knowledge">
      {show("kb.header") || show("kb.stats") ? (
        <section className="vidit-knowledge-head">
          {show("kb.header") ? (
            <div>
              <p className="vidit-knowledge-kicker">Internal planning intelligence · revision {base.revision ?? 0}</p>
              <h1>Architectural knowledge base</h1>
              <p className="vidit-knowledge-lead">Layout Studio derives its planning inputs from these values. Refine them here after reviewing generated layouts.</p>
            </div>
          ) : (
            <div />
          )}
          {show("kb.stats") ? (
            <div className="vidit-knowledge-stats">
              {[
                ["Domains", base.domains.length],
                ["Parameters", params.size],
                ["Refined", refined],
              ].map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="vidit-knowledge-workspace">
        {show("kb.domains") ? (
          <nav className="vidit-knowledge-domains" aria-label="Knowledge domains">
            {base.domains.map((d, index) => {
              const all = d.entries.flatMap((e) => e.parameters);
              const touched = all.filter((p) => p.refined).length;
              const dirty = changes.filter((c) => c.domain === d.key).length;
              const current = !searching && d.key === domain.key;
              return (
                <button
                  key={d.key}
                  type="button"
                  disabled={!on("kb.domains")}
                  onClick={() => {
                    setDomainKey(d.key);
                    setQuery("");
                  }}
                  aria-current={current ? "page" : undefined}
                  className="vidit-knowledge-domain"
                >
                  <span className="vidit-knowledge-index">{String(index + 1).padStart(2, "0")}</span>
                  <span className="vidit-knowledge-entry-copy">
                    <b>{d.name}</b>
                    <small>
                      {all.length} values{touched ? ` · ${touched} refined` : ""}
                    </small>
                  </span>
                  {dirty ? <span className="vidit-knowledge-dot" aria-label={`${dirty} unsaved`} /> : null}
                </button>
              );
            })}
          </nav>
        ) : null}

        <section className="vidit-knowledge-main">
          <div className="vidit-knowledge-tools">
            {show("kb.search") ? (
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search every parameter"
                aria-label="Search parameters"
                disabled={!on("kb.search")}
              />
            ) : null}
            {show("kb.refined") ? (
              <label className="vidit-knowledge-check">
                <input type="checkbox" checked={refinedOnly} disabled={!on("kb.refined")} onChange={(event) => setRefinedOnly(event.target.checked)} />
                Refined only
              </label>
            ) : null}
            {!searching && show("kb.reset") ? (
              <button
                type="button"
                className="vidit-knowledge-ghost"
                disabled={pending || !on("kb.reset")}
                onClick={() => {
                  if (window.confirm(`Reset every ${domain.name} value to its default?`)) {
                    void run(() => resetKnowledge({ domain: domain.key }), `${domain.name} was reset to defaults.`);
                  }
                }}
              >
                Reset domain
              </button>
            ) : null}
          </div>

          {!searching && show("kb.domainHead") ? (
            <header className="vidit-knowledge-panel">
              <h2>{domain.name}</h2>
              <p>{domain.summary}</p>
              {domain.key === "adjacency" ? (
                <AdjacencyMatrix
                  entries={domain.entries}
                  valueOf={(e, p) => valueOf(domain.key, e, p)}
                  onPick={(entry) => {
                    setOpen((current) => ({ ...current, [`${domain.key}/${entry}`]: true }));
                    window.setTimeout(() => document.getElementById(`kb-${domain.key}-${entry}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
                  }}
                />
              ) : null}
              {domain.key === "zoning" ? <ZoneStrip entries={domain.entries} valueOf={(e, p) => valueOf(domain.key, e, p)} /> : null}
            </header>
          ) : (
            <p className="vidit-knowledge-match">{visible.length} matching entries</p>
          )}

          {visible.length === 0 ? <p className="vidit-knowledge-empty">No parameters match.</p> : null}

          {show("kb.entries")
            ? visible.map(({ d, entry, shown }, index) => {
                const id = `${d.key}/${entry.key}`;
                const expanded = open[id] ?? (searching || refinedOnly || index === 0);
                const touched = entry.parameters.filter((p) => p.refined).length;
                const dirty = entry.parameters.filter((p) => draft[pathOf(d.key, entry.key, p.key)]).length;
                return (
                  <article key={id} id={`kb-${d.key}-${entry.key}`} className={`vidit-knowledge-entry${expanded ? " is-open" : ""}`}>
                    <button type="button" aria-expanded={expanded} onClick={() => setOpen((current) => ({ ...current, [id]: !expanded }))}>
                      <span className="vidit-knowledge-caret">▶</span>
                      <span className="vidit-knowledge-entry-copy">
                        <span className="vidit-knowledge-entry-title">
                          <strong>{entry.name}</strong>
                          {searching ? <Tag>{d.name}</Tag> : entry.group ? <Tag>{entry.group}</Tag> : null}
                          {touched ? <Tag tone="sage">{touched} refined</Tag> : null}
                          {dirty ? <Tag tone="amber">{dirty} unsaved</Tag> : null}
                        </span>
                        <p>{entry.summary}</p>
                        {!expanded ? (
                          <span className="vidit-knowledge-preview-line">
                            {entry.parameters
                              .slice(0, 4)
                              .map((p) => `${p.label}: ${formatValue(valueOf(d.key, entry.key, p), p.unit)}`)
                              .join(" · ")}
                          </span>
                        ) : null}
                      </span>
                    </button>
                    {expanded ? (
                      <div className="vidit-knowledge-fields">
                        {shown.map((p) => (
                          <ParameterField
                            key={p.key}
                            param={p}
                            value={valueOf(d.key, entry.key, p)}
                            dirty={Boolean(draft[pathOf(d.key, entry.key, p.key)])}
                            onChange={(value) => {
                              if (on("kb.entries")) edit(d.key, entry.key, p, value);
                            }}
                          />
                        ))}
                      </div>
                    ) : null}
                  </article>
                );
              })
            : null}
        </section>

        {show("kb.refine") || show("kb.preview") || show("kb.history") ? (
          <aside className="vidit-knowledge-side">
            {show("kb.refine") ? (
              <div className="vidit-knowledge-side-card">
                <h2>Refinement</h2>
                <p>{changes.length ? `${changes.length} unsaved change${changes.length === 1 ? "" : "s"}` : "Edit any value to start a refinement."}</p>
                {changes.length ? (
                  <ul className="vidit-knowledge-changes">
                    {changes.map((c) => {
                      const path = pathOf(c.domain, c.entry, c.key);
                      const found = params.get(path);
                      if (!found) return null;
                      const { param, entry } = found;
                      return (
                        <li key={path}>
                          <span>
                            <span>
                              {entry} · {param.label}
                            </span>
                            <span>
                              {formatValue(param.value, param.unit)} → {formatValue(c.value, param.unit)}
                            </span>
                          </span>
                          <button type="button" aria-label={`Discard ${param.label}`} onClick={() => edit(c.domain, c.entry, param, param.value)}>
                            ×
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                <textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  maxLength={500}
                  rows={2}
                  placeholder="Why this change? e.g. Cabins felt tight on the 5,000 sq ft sample"
                  aria-label="Refinement note"
                  style={{ marginTop: 12 }}
                />
                {invalid.length ? (
                  <p className="vidit-knowledge-error">
                    Fix {invalid.length} invalid value{invalid.length === 1 ? "" : "s"} before saving.
                  </p>
                ) : null}
                <div className="vidit-knowledge-actions">
                  {show("kb.save") ? (
                    <button
                      type="button"
                      className="vidit-knowledge-save"
                      disabled={!changes.length || invalid.length > 0 || pending || !on("kb.save")}
                      onClick={() => void run(() => updateKnowledge(changes, note), "Refinement saved. New layouts use these values.")}
                    >
                      {pending ? "Saving…" : "Save refinement"}
                    </button>
                  ) : null}
                  {show("kb.discard") ? (
                    <button type="button" className="vidit-knowledge-ghost" disabled={!changes.length || pending || !on("kb.discard")} onClick={() => setDraft({})}>
                      Discard
                    </button>
                  ) : null}
                </div>
                {message ? (
                  <p role="status" className={message.tone === "ok" ? "vidit-knowledge-kicker" : "vidit-knowledge-error"}>
                    {message.text}
                  </p>
                ) : null}
              </div>
            ) : null}

            {show("kb.preview") || show("kb.history") ? (
              <div className="vidit-knowledge-side-card" style={{ padding: 0, overflow: "hidden" }}>
                <div className="vidit-knowledge-tabs">
                  {(["preview", "history"] as const)
                    .filter((tab) => show(tab === "preview" ? "kb.preview" : "kb.history"))
                    .map((tab) => (
                      <button key={tab} type="button" aria-pressed={side === tab} onClick={() => setSide(tab)}>
                        {tab === "preview" ? "Live preview" : `History (${revisions.length})`}
                      </button>
                    ))}
                </div>
                {side === "preview" && show("kb.preview") ? (
                  <KnowledgePreview base={previewBase} />
                ) : !show("kb.history") ? null : (
                  <div className="vidit-knowledge-preview">
                    {revisions.length === 0 ? (
                      <p>No refinements yet.</p>
                    ) : (
                      <ol className="vidit-knowledge-history">
                        {revisions.map((revision) => (
                          <li key={revision.id}>
                            <header>
                              <strong>Revision {revision.id}</strong>
                              {show("kb.revert") ? (
                                <button
                                  type="button"
                                  className="vidit-knowledge-ghost"
                                  disabled={pending || !on("kb.revert")}
                                  onClick={() => void run(() => revertKnowledgeRevision(revision.id), `Revision ${revision.id} was reverted.`)}
                                >
                                  Revert
                                </button>
                              ) : null}
                            </header>
                            <p suppressHydrationWarning>{new Date(revision.created_at).toLocaleString("en-IN")}</p>
                            {revision.note ? <p>{revision.note}</p> : null}
                            <ul>
                              {revision.changes.slice(0, 6).map((c) => {
                                const found = params.get(pathOf(c.domain, c.entry, c.key));
                                return (
                                  <li key={pathOf(c.domain, c.entry, c.key)}>
                                    {found?.entry ?? c.entry} · {c.label}: {formatValue(c.from)} → {formatValue(c.to)}
                                  </li>
                                );
                              })}
                              {revision.changes.length > 6 ? <li>and {revision.changes.length - 6} more</li> : null}
                            </ul>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
              </div>
            ) : null}
          </aside>
        ) : null}
      </div>
    </main>
  );
}
