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

  if (!embedded && !show("page.knowledgeBase")) {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 px-6 py-16">
        <h1 className="text-2xl font-semibold">Knowledge base is hidden</h1>
        <p className="text-platinum/70">Turn the Knowledge tab back on in Settings.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-[1500px] flex-1 flex-col gap-5 px-6 py-6">
      {show("kb.header") || show("kb.stats") ? (
      <section className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        {show("kb.header") ? (
        <div>
          <p className="text-sm text-sage">Internal planning intelligence · revision {base.revision ?? 0}</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Architectural knowledge base</h1>
          <p className="mt-2 max-w-3xl text-platinum/70">
            Layout Studio derives its planning inputs from these values. Refine them here after reviewing generated layouts.
          </p>
        </div>
        ) : <div />}
        {show("kb.stats") ? (
        <div className="flex gap-3 text-sm">
          {[
            ["Domains", base.domains.length],
            ["Parameters", params.size],
            ["Refined", refined],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border border-white/10 bg-slate px-4 py-2">
              <p className="text-[11px] uppercase tracking-wide text-platinum/50">{label}</p>
              <p className="text-lg font-semibold">{value}</p>
            </div>
          ))}
        </div>
        ) : null}
      </section>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[220px_minmax(0,1fr)_360px]">
        {show("kb.domains") ? (
        <nav className="flex gap-2 overflow-x-auto lg:sticky lg:top-4 lg:flex-col lg:self-start lg:overflow-visible" aria-label="Knowledge domains">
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
                className={`flex min-w-44 items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm ${
                  current ? "border-amber/60 bg-amber/10 text-platinum" : "border-white/10 bg-slate text-platinum/75 hover:bg-white/5"
                }`}
              >
                <span className="font-mono text-xs text-platinum/40">{String(index + 1).padStart(2, "0")}</span>
                <span className="flex-1">
                  <span className="block font-medium">{d.name}</span>
                  <span className="block text-xs text-platinum/50">
                    {all.length} values{touched ? ` · ${touched} refined` : ""}
                  </span>
                </span>
                {dirty ? <span className="h-2 w-2 rounded-full bg-amber" aria-label={`${dirty} unsaved`} /> : null}
              </button>
            );
          })}
        </nav>
        ) : null}

        <section className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {show("kb.search") ? (
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search every parameter"
              aria-label="Search parameters"
              disabled={!on("kb.search")}
              className="min-w-56 flex-1 rounded-md border border-white/10 bg-slate px-3 py-2 text-sm"
            />
            ) : null}
            {show("kb.refined") ? (
            <label className="flex items-center gap-2 text-sm text-platinum/70">
              <input type="checkbox" checked={refinedOnly} disabled={!on("kb.refined")} onChange={(event) => setRefinedOnly(event.target.checked)} className="accent-amber" />
              Refined only
            </label>
            ) : null}
            {!searching && show("kb.reset") ? (
              <button
                type="button"
                disabled={pending || !on("kb.reset")}
                onClick={() => {
                  if (window.confirm(`Reset every ${domain.name} value to its default?`)) {
                    void run(() => resetKnowledge({ domain: domain.key }), `${domain.name} was reset to defaults.`);
                  }
                }}
                className="rounded-md border border-white/10 px-3 py-2 text-sm text-platinum/70 hover:bg-white/5 disabled:opacity-50"
              >
                Reset domain
              </button>
            ) : null}
          </div>

          {!searching && show("kb.domainHead") ? (
            <header className="rounded-xl border border-white/10 bg-gradient-to-br from-slate to-midnight p-5">
              <h2 className="text-xl font-semibold">{domain.name}</h2>
              <p className="mt-1 text-sm text-platinum/70">{domain.summary}</p>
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
            <p className="text-sm text-platinum/60">{visible.length} matching entries</p>
          )}

          {visible.length === 0 ? <p className="rounded-xl border border-white/10 bg-slate p-6 text-sm text-platinum/60">No parameters match.</p> : null}

          {show("kb.entries") ? visible.map(({ d, entry, shown }, index) => {
            const id = `${d.key}/${entry.key}`;
            const expanded = open[id] ?? (searching || refinedOnly || index === 0);
            const touched = entry.parameters.filter((p) => p.refined).length;
            const dirty = entry.parameters.filter((p) => draft[pathOf(d.key, entry.key, p.key)]).length;
            return (
              <article key={id} id={`kb-${d.key}-${entry.key}`} className="rounded-xl border border-white/10 bg-slate">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setOpen((current) => ({ ...current, [id]: !expanded }))}
                  className="flex w-full items-start gap-3 px-5 py-4 text-left"
                >
                  <span className={`mt-1 text-xs text-platinum/40 transition-transform ${expanded ? "rotate-90" : ""}`}>▶</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{entry.name}</span>
                      {searching ? <Tag>{d.name}</Tag> : entry.group ? <Tag>{entry.group}</Tag> : null}
                      {touched ? <Tag tone="sage">{touched} refined</Tag> : null}
                      {dirty ? <Tag tone="amber">{dirty} unsaved</Tag> : null}
                    </span>
                    <span className="mt-1 block text-sm text-platinum/60">{entry.summary}</span>
                    {!expanded ? (
                      <span className="mt-2 block truncate text-xs text-platinum/45">
                        {entry.parameters
                          .slice(0, 4)
                          .map((p) => `${p.label}: ${formatValue(valueOf(d.key, entry.key, p), p.unit)}`)
                          .join(" · ")}
                      </span>
                    ) : null}
                  </span>
                </button>
                {expanded ? (
                  <div className="grid gap-3 border-t border-white/10 p-5 sm:grid-cols-2">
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
          }) : null}
        </section>

        {show("kb.refine") || show("kb.preview") || show("kb.history") ? (
        <aside className="flex flex-col gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto">
          {show("kb.refine") ? (
          <div className="rounded-xl border border-white/10 bg-slate p-4">
            <h2 className="font-semibold">Refinement</h2>
            <p className="mt-1 text-sm text-platinum/60">
              {changes.length ? `${changes.length} unsaved change${changes.length === 1 ? "" : "s"}` : "Edit any value to start a refinement."}
            </p>
            {changes.length ? (
              <ul className="mt-3 max-h-48 space-y-1.5 overflow-y-auto text-xs">
                {changes.map((c) => {
                  const path = pathOf(c.domain, c.entry, c.key);
                  const found = params.get(path);
                  if (!found) return null;
                  const { param, entry } = found;
                  return (
                    <li key={path} className="flex items-start justify-between gap-2 rounded-md bg-midnight/60 px-2 py-1.5">
                      <span className="min-w-0 break-words">
                        <span className="block text-platinum/80">
                          {entry} · {param.label}
                        </span>
                        <span className="text-platinum/50">
                          {formatValue(param.value, param.unit)} → <span className="text-amber">{formatValue(c.value, param.unit)}</span>
                        </span>
                      </span>
                      <button type="button" aria-label={`Discard ${param.label}`} onClick={() => edit(c.domain, c.entry, param, param.value)} className="text-platinum/50 hover:text-platinum">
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
              className="mt-3 w-full rounded-md border border-white/10 bg-midnight px-3 py-2 text-sm"
            />
            {invalid.length ? (
              <p className="mt-2 text-xs text-red-300">
                Fix {invalid.length} invalid value{invalid.length === 1 ? "" : "s"} before saving.
              </p>
            ) : null}
            <div className="mt-3 flex gap-2">
              {show("kb.save") ? (
              <button
                type="button"
                disabled={!changes.length || invalid.length > 0 || pending || !on("kb.save")}
                onClick={() => void run(() => updateKnowledge(changes, note), "Refinement saved. New layouts use these values.")}
                className="flex-1 rounded-md bg-amber px-3 py-2 text-sm font-semibold text-midnight disabled:opacity-50"
              >
                {pending ? "Saving…" : "Save refinement"}
              </button>
              ) : null}
              {show("kb.discard") ? (
              <button
                type="button"
                disabled={!changes.length || pending || !on("kb.discard")}
                onClick={() => setDraft({})}
                className="rounded-md border border-white/10 px-3 py-2 text-sm text-platinum/70 disabled:opacity-40"
              >
                Discard
              </button>
              ) : null}
            </div>
            {message ? (
              <p role="status" className={`mt-3 text-sm ${message.tone === "ok" ? "text-sage" : "text-red-300"}`}>
                {message.text}
              </p>
            ) : null}
          </div>
          ) : null}

          {show("kb.preview") || show("kb.history") ? (
          <div className="rounded-xl border border-white/10 bg-slate">
            <div className="flex border-b border-white/10 text-sm">
              {(["preview", "history"] as const).filter((tab) => show(tab === "preview" ? "kb.preview" : "kb.history")).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={side === tab}
                  onClick={() => setSide(tab)}
                  className={`flex-1 px-3 py-2.5 ${side === tab ? "border-b-2 border-amber text-platinum" : "text-platinum/60"}`}
                >
                  {tab === "preview" ? "Live preview" : `History (${revisions.length})`}
                </button>
              ))}
            </div>
            <div className="p-4">
              {side === "preview" && show("kb.preview") ? (
                <KnowledgePreview base={previewBase} />
              ) : !show("kb.history") ? null : revisions.length === 0 ? (
                <p className="text-sm text-platinum/60">No refinements yet.</p>
              ) : (
                <ol className="space-y-3">
                  {revisions.map((revision) => (
                    <li key={revision.id} className="rounded-lg border border-white/10 bg-midnight/50 p-3 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">Revision {revision.id}</span>
                        {show("kb.revert") ? (
                        <button
                          type="button"
                          disabled={pending || !on("kb.revert")}
                          onClick={() => void run(() => revertKnowledgeRevision(revision.id), `Revision ${revision.id} was reverted.`)}
                          className="text-xs text-amber hover:underline disabled:opacity-50"
                        >
                          Revert
                        </button>
                        ) : null}
                      </div>
                      <p className="text-xs text-platinum/45" suppressHydrationWarning>
                        {new Date(revision.created_at).toLocaleString("en-IN")}
                      </p>
                      {revision.note ? <p className="mt-1 text-platinum/80">{revision.note}</p> : null}
                      <ul className="mt-2 space-y-1 break-words text-xs text-platinum/60">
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
          </div>
          ) : null}
        </aside>
        ) : null}
      </div>
    </main>
  );
}
