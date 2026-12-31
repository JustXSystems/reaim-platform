"use client";

import { useState } from "react";
import { canApply, feasibleHeadcount, isBuildingLimit } from "./apply";
import { CAUSE_LABELS, causeSummary } from "./cause";
import { nextExitId, OCCUPANCIES, sanitizeContext } from "./context";
import { FixSummary } from "./FixSummary";
import type { FixOutcome } from "./generate";
import { checkedCount, groupResults, hasHighlight, sourceText, STATUS_COLORS, STATUS_LABELS, STATUS_ORDER, valueText } from "./present";
import { jurisdictions } from "./resolve";
import type { BuildingContext, ComplianceReport, ConstructionType, CoreArea, CoreKind, ExitKind, ExitPoint, Occupancy, RuleResult, Source, Status } from "./types";
import { DEFAULT_VERIFY_VIEWS, type VerifyViews } from "./verifyOverlay";
import { Feature, FeatureButton, useStudioFeatures } from "@/studio/StudioFeature";
import { featureOn } from "@/studio/studioFeatures";

const CORE_KINDS: Record<CoreKind, string> = { core: "Core", stair: "Stair", lift: "Lift", shaft: "Shaft", column: "Column" };

const DRAWN_LABELS = { wc: "WC", ewc: "EWC", basins: "wash basins", accessible: "accessible toilets", stairs: "staircases" } as const;

function SourceLink({ source }: { source: Source }) {
  return source.url ? (
    <a href={source.url} target="_blank" rel="noreferrer">
      {sourceText(source)}
    </a>
  ) : (
    <span>{sourceText(source)}</span>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step = 0.1,
  placeholder = "Unknown",
  onCommit,
}: {
  label: string;
  value: number | undefined;
  min: number;
  max: number;
  step?: number;
  placeholder?: string;
  onCommit: (value: number | undefined) => void;
}) {
  return (
    <label>
      {label}
      <input
        key={value ?? "empty"}
        type="number"
        min={min}
        max={max}
        step={step}
        placeholder={placeholder}
        defaultValue={value ?? ""}
        onBlur={(event) => {
          const raw = event.target.value.trim();
          const next = raw === "" ? undefined : Number(raw);
          if (next !== value && (next === undefined || Number.isFinite(next))) onCommit(next);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
    </label>
  );
}

function RuleCard({
  result,
  open,
  onToggle,
  onEntity,
  entityLabel,
  onApply,
  action,
}: {
  action?: React.ReactNode;
  result: RuleResult;
  open: boolean;
  onToggle: () => void;
  onEntity: (id: string) => void;
  entityLabel: (id: string) => string;
  onApply?: (topic: string) => void;
}) {
  const values = valueText(result);
  return (
    <article className={`compliance-rule${open ? " open" : ""}`} data-status={result.status} data-topic={result.topic}>
      <button type="button" className="compliance-rule-head" aria-expanded={open} onClick={onToggle}>
        <i className="studio-dot" style={{ background: STATUS_COLORS[result.status] }} />
        <span>
          <strong>{result.title}</strong>
          <small>
            {values || STATUS_LABELS[result.status]}
            {result.cause && result.status !== "needs_input" ? ` · ${CAUSE_LABELS[result.cause]}` : ""}
          </small>
        </span>
        <em style={{ color: STATUS_COLORS[result.status] }}>{STATUS_LABELS[result.status]}</em>
      </button>
      {open ? (
        <div className="compliance-rule-body">
          <p>{result.message}</p>
          {result.reason ? (
            <p className="compliance-suggestion" data-cause={result.cause}>
              {result.reason}
            </p>
          ) : result.suggestion ? (
            <p className="compliance-suggestion">{result.suggestion}</p>
          ) : null}
          {result.assumed ? <p className="studio-muted">Checked with assumed exit positions.</p> : null}
          <p className="compliance-source">
            <SourceLink source={result.source} />
            {result.alsoCited.map((source) => (
              <span key={sourceText(source)}>
                {" · "}
                <SourceLink source={source} />
              </span>
            ))}
          </p>
          {result.severity === "recommended" ? <p className="studio-muted">Recommended practice.</p> : null}
          {result.entityIds.length ? (
            <div className="compliance-chips">
              {result.entityIds.slice(0, 8).map((id) => (
                <button key={id} type="button" onClick={() => onEntity(id)}>
                  {entityLabel(id)}
                </button>
              ))}
            </div>
          ) : null}
          {hasHighlight(result) ? <p className="studio-muted">Highlighted on the 2D plan.</p> : null}
          {!action && isBuildingLimit(result) && (result.status === "fail" || result.status === "warning") ? (
            <p className="studio-muted">This depends on the building. Raise it with the developer.</p>
          ) : null}
          {action}
          {onApply && canApply(result) ? (
            <button type="button" onClick={() => onApply(result.topic)}>
              Apply and rebuild
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export function CompliancePanel({
  report,
  context,
  exits,
  floor,
  focused,
  placing,
  offline = false,
  entityLabel,
  onContext,
  onFocus,
  onEntity,
  onPlace,
  onRepair,
  onGenerate,
  onApply,
  onAutoFix,
  fixing = false,
  outcomes = [],
  onCloseOutcomes,
  onHeadcount,
  views = DEFAULT_VERIFY_VIEWS,
  onViews,
}: {
  report: ComplianceReport;
  context: BuildingContext;
  exits: ExitPoint[];
  floor: { W: number; D: number };
  focused: string | null;
  placing: boolean;
  offline?: boolean;
  entityLabel: (id: string) => string;
  onContext: (next: BuildingContext) => void;
  onFocus: (topic: string | null) => void;
  onEntity: (id: string) => void;
  onPlace: (placing: boolean) => void;
  onRepair: () => void;
  onGenerate: () => void;
  onApply?: (topic: string) => void;
  onAutoFix: (all: boolean) => void;
  fixing?: boolean;
  outcomes?: FixOutcome[];
  onCloseOutcomes: () => void;
  onHeadcount: (count: number) => void;
  views?: VerifyViews;
  onViews?: (views: VerifyViews) => void;
}) {
  const features = useStudioFeatures();
  const open = report.results.filter(canApply).length;
  const limits = report.results.filter((result) => result.status === "fail" && isBuildingLimit(result)).length;
  const drawn = causeSummary(report);
  const headcount = feasibleHeadcount(report, floor);
  const lower = headcount ? (
    <button type="button" onClick={() => onHeadcount(headcount)}>
      Plan for {headcount} people
    </button>
  ) : null;
  const [filter, setFilter] = useState<Status | null>(null);
  const { passed, checked } = checkedCount(report);
  const update = (patch: Partial<BuildingContext>) => onContext(sanitizeContext({ ...context, ...patch }));
  const groups = groupResults(report, filter && report.counts[filter] ? filter : null);
  const confirmed = (): ExitPoint[] => {
    const out: ExitPoint[] = [];
    for (const exit of exits) out.push({ id: nextExitId(out), x: exit.x, y: exit.y, width: exit.width, kind: exit.kind, swing: exit.swing });
    return out;
  };
  const editExit = (id: string, patch: Partial<ExitPoint>) => update({ exits: context.exits.map((exit) => (exit.id === id ? { ...exit, ...patch } : exit)) });
  const editCore = (id: string, patch: Partial<CoreArea>) => update({ core: context.core.map((area) => (area.id === id ? { ...area, ...patch } : area)) });
  const addCore = () => {
    let index = context.core.length + 1;
    while (context.core.some((area) => area.id === `c${index}`)) index += 1;
    const size = Math.min(3, floor.W / 4, floor.D / 4);
    update({ core: [...context.core, { id: `c${index}`, kind: "core", x: Math.round((floor.W - size) * 5) / 10, y: 0, w: size, d: size }] });
  };

  return (
    <div className="compliance-panel" aria-label="Compliance">
      <section className="compliance-hero">
        <div className="compliance-score">
          <strong>
            {passed}
            <span>/{checked}</span>
          </strong>
          <div>
            <b>Guidelines followed</b>
            <small className="studio-muted">
              {report.name} · {report.occupants} occupants
            </small>
          </div>
        </div>
        <div className="studio-stack" role="img" aria-label="Compliance status mix">
          {STATUS_ORDER.filter((status) => report.counts[status]).map((status) => (
            <i key={status} style={{ flex: report.counts[status], background: STATUS_COLORS[status] }} />
          ))}
        </div>
        <Feature id="compliance.filters">
        <div className="compliance-chips">
          {STATUS_ORDER.filter((status) => report.counts[status]).map((status) => (
            <button key={status} type="button" disabled={!featureOn(features, "compliance.filters")} aria-pressed={filter === status} onClick={() => setFilter(filter === status ? null : status)}>
              <i className="studio-dot" style={{ background: STATUS_COLORS[status] }} />
              {report.counts[status]} {STATUS_LABELS[status]}
            </button>
          ))}
        </div>
        </Feature>
        <label>
          Ruleset
          <select value={context.jurisdiction} onChange={(event) => update({ jurisdiction: event.target.value })}>
            {jurisdictions().map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <small className="studio-muted">
          {report.packs.map((pack) => `${pack.name} ${pack.version}`).join(" → ")}
          {offline ? " · Rule service offline; using built-in rules." : ""}
        </small>
        {onViews ? (
          <Feature id="compliance.views">
          <div className="compliance-chips" aria-label="Plan checks">
            {(
              [
                ["free", "Free space"],
                ["paths", "Walking paths"],
                ["sizes", "Room sizes"],
                ["widths", "Clear widths"],
              ] as const
            ).map(([key, label]) => (
              <button key={key} type="button" disabled={!featureOn(features, "compliance.views")} aria-pressed={views[key]} onClick={() => onViews({ ...views, [key]: !views[key] })}>
                {label}
              </button>
            ))}
          </div>
          </Feature>
        ) : null}
        <div className="compliance-auto">
          <p className="studio-muted">
            {drawn ? `Needs attention: ${drawn}. The drawn walls and doors are never changed.` : open ? `${open} ${open === 1 ? "issue" : "issues"} can be fixed automatically.` : "Nothing here needs an automatic fix."}
            {!drawn && limits ? ` ${limits} ${limits === 1 ? "limit depends" : "limits depend"} on the building.` : ""}
          </p>
          <FeatureButton feature="compliance.autoFix" type="button" className="studio-go" disabled={fixing || (!open && !limits)} onClick={() => onAutoFix(false)}>
            {fixing ? "Fixing…" : "Auto-fix this layout"}
          </FeatureButton>
          {lower ? <p>The tenant staircases serve up to {headcount} people.</p> : null}
          {lower}
          <div className="compliance-actions">
            <FeatureButton feature="compliance.autoFix" type="button" disabled={fixing} onClick={() => onAutoFix(true)}>
              Fix all options
            </FeatureButton>
            {report.counts.fail ? (
              <>
                {drawn ? null : (
                  <FeatureButton feature="compliance.repair" type="button" onClick={onRepair}>
                    Repair in place
                  </FeatureButton>
                )}
                <FeatureButton feature="compliance.regenerate" type="button" onClick={onGenerate}>
                  Regenerate
                </FeatureButton>
              </>
            ) : null}
          </div>
        </div>
      </section>

      {outcomes.length ? <FixSummary outcomes={outcomes} onClose={onCloseOutcomes} onFocus={outcomes.length === 1 ? onFocus : undefined} /> : null}

      <details className="compliance-section">
        <summary>Building details</summary>
        <label>
          Jurisdiction
          <select value={context.jurisdiction} onChange={(event) => update({ jurisdiction: event.target.value })}>
            {jurisdictions().map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Occupancy
          <select value={context.occupancy} onChange={(event) => update({ occupancy: event.target.value as Occupancy })}>
            {Object.entries(OCCUPANCIES).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="compliance-grid">
          <label>
            Construction
            <select value={context.construction} onChange={(event) => update({ construction: event.target.value as ConstructionType })}>
              {(["1", "2", "3", "4"] as const).map((type) => (
                <option key={type} value={type}>
                  Type {type}
                </option>
              ))}
            </select>
          </label>
          <label>
            Sprinklers
            <select
              value={context.sprinklered === undefined ? "" : String(context.sprinklered)}
              onChange={(event) => update({ sprinklered: event.target.value === "" ? undefined : event.target.value === "true" })}
            >
              <option value="">Unknown</option>
              <option value="true">Sprinklered</option>
              <option value="false">Not sprinklered</option>
            </select>
          </label>
          <NumberField label="Building height, m" value={context.buildingHeight} min={0} max={500} onCommit={(buildingHeight) => update({ buildingHeight })} />
          <NumberField label="Floor level" value={context.floorLevel} min={-5} max={150} step={1} onCommit={(floorLevel) => update({ floorLevel })} />
          <NumberField label="Ceiling height, m" value={context.ceilingHeight} min={1.5} max={20} step={0.05} onCommit={(ceilingHeight) => update({ ceilingHeight })} />
          <NumberField label="Tenant staircases" value={context.staircases} min={0} max={40} step={1} onCommit={(staircases) => update({ staircases })} />
          <NumberField label="Confirmed WC" value={context.fixtures?.wc} min={0} max={200} step={1} onCommit={(wc) => update({ fixtures: { ...context.fixtures, wc } })} />
          <NumberField label="Confirmed EWC" value={context.fixtures?.ewc} min={0} max={200} step={1} onCommit={(ewc) => update({ fixtures: { ...context.fixtures, ewc } })} />
          <NumberField label="Confirmed wash basins" value={context.fixtures?.basins} min={0} max={200} step={1} onCommit={(basins) => update({ fixtures: { ...context.fixtures, basins } })} />
          <NumberField label="Accessible toilets" value={context.fixtures?.accessible} min={0} max={200} step={1} onCommit={(accessible) => update({ fixtures: { ...context.fixtures, accessible } })} />
          <NumberField label="Women, % of headcount" value={context.femaleShare} min={0} max={100} step={5} placeholder="50" onCommit={(femaleShare) => update({ femaleShare })} />
        </div>
        {context.drawn ? (
          <p className="studio-muted" data-drawn>
            Read from the drawing:{" "}
            {(Object.keys(DRAWN_LABELS) as Array<keyof typeof DRAWN_LABELS>)
              .filter((key) => context.drawn?.[key])
              .map((key) => `${context.drawn![key]} ${DRAWN_LABELS[key]}`)
              .join(", ")}
            .
          </p>
        ) : null}
        <p className="studio-muted">
          Leave tenant staircases empty to count stair cores, stair exits, and stairs on the drawing. Assumed door exits are not counted. Leave fixture counts empty to read WC, EWC, and basin labels from the uploaded plan. EWC counts as an ordinary European water closet.
        </p>
        <label className="compliance-check">
          <input type="checkbox" checked={context.airConditioned} onChange={(event) => update({ airConditioned: event.target.checked })} />
          Air-conditioned
        </label>
        <label className="compliance-check">
          <input type="checkbox" checked={context.sharedToilets} onChange={(event) => update({ sharedToilets: event.target.checked })} />
          Toilets are in the building core
        </label>
      </details>

      <Feature id="compliance.exits">
      <details className="compliance-section">
        <summary>
          Exits · {exits.length} {report.assumedExits ? "assumed" : "placed"}
        </summary>
        {report.assumedExits ? (
          <>
            <p className="studio-muted">No exits are placed, so the studio assumes positions on open edges of the floor.</p>
            <button type="button" onClick={() => update({ exits: confirmed() })}>
              Use assumed exits
            </button>
          </>
        ) : null}
        <button type="button" aria-pressed={placing} disabled={context.exits.length >= 12} onClick={() => onPlace(!placing)}>
          {placing ? "Click the 2D plan to place an exit" : "Place an exit on the plan"}
        </button>
        {context.exits.map((exit, index) => (
          <div key={exit.id} className="compliance-item">
            <div className="studio-metric">
              <strong>
                Exit {index + 1} · {exit.x.toFixed(1)}, {exit.y.toFixed(1)} m
              </strong>
              <button type="button" aria-label={`Remove exit ${index + 1}`} onClick={() => update({ exits: context.exits.filter((item) => item.id !== exit.id) })}>
                Remove
              </button>
            </div>
            <div className="compliance-grid">
              <NumberField label="Width, m" value={exit.width} min={0.5} max={6} step={0.05} onCommit={(width) => width && editExit(exit.id, { width })} />
              <label>
                Type
                <select value={exit.kind} onChange={(event) => editExit(exit.id, { kind: event.target.value as ExitKind })}>
                  <option value="door">Door</option>
                  <option value="stair">Stair</option>
                  <option value="horizontal">Horizontal</option>
                </select>
              </label>
              <label>
                Swing
                <select value={exit.swing} onChange={(event) => editExit(exit.id, { swing: event.target.value as ExitPoint["swing"] })}>
                  <option value="out">Outward</option>
                  <option value="in">Inward</option>
                  <option value="slide">Sliding</option>
                </select>
              </label>
            </div>
          </div>
        ))}
        {context.exits.length ? (
          <button type="button" onClick={() => update({ exits: [] })}>
            Clear placed exits
          </button>
        ) : null}
      </details>

      <details className="compliance-section">
        <summary>Core and columns · {context.core.length}</summary>
        <p className="studio-muted">Fixed building areas that layouts keep clear.</p>
        {context.core.map((area, index) => (
          <div key={area.id} className="compliance-item">
            <div className="studio-metric">
              <select aria-label={`Core area ${index + 1} type`} value={area.kind} onChange={(event) => editCore(area.id, { kind: event.target.value as CoreKind })}>
                {Object.entries(CORE_KINDS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
              <button type="button" aria-label={`Remove core area ${index + 1}`} onClick={() => update({ core: context.core.filter((item) => item.id !== area.id) })}>
                Remove
              </button>
            </div>
            <div className="compliance-grid">
              <NumberField label="X, m" value={area.x} min={0} max={floor.W} onCommit={(x) => x !== undefined && editCore(area.id, { x })} />
              <NumberField label="Y, m" value={area.y} min={0} max={floor.D} onCommit={(y) => y !== undefined && editCore(area.id, { y })} />
              <NumberField label="Width, m" value={area.w} min={0.1} max={100} onCommit={(w) => w && editCore(area.id, { w })} />
              <NumberField label="Depth, m" value={area.d} min={0.1} max={100} onCommit={(d) => d && editCore(area.id, { d })} />
            </div>
          </div>
        ))}
        <button type="button" disabled={!featureOn(features, "compliance.exits")} onClick={addCore}>
          Add core area
        </button>
      </details>
      </Feature>

      {groups.map((group) => (
        <section key={group.category} className="compliance-group" aria-label={group.label}>
          <h3>
            {group.label}
            <span>{group.results.length}</span>
          </h3>
          {group.results.map((result) => (
            <RuleCard
              key={result.topic}
              result={result}
              open={focused === result.topic}
              onToggle={() => onFocus(focused === result.topic ? null : result.topic)}
              onEntity={onEntity}
              entityLabel={entityLabel}
              onApply={onApply}
              action={result.topic === "egress.stair.capacity" ? lower : undefined}
            />
          ))}
        </section>
      ))}
      <p className="studio-muted">These checks support early planning. A licensed architect must confirm the final design with the local authority.</p>
    </div>
  );
}
