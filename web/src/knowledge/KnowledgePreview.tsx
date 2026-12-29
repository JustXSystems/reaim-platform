"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { metrics } from "@/studio/analysis";
import { formatInr, OPTIONS } from "@/studio/catalog";
import { thumbnailSvg } from "@/studio/draw";
import { resetIds } from "@/studio/ids";
import { constraintsFor } from "@/compliance/constraints";
import { defaultContext } from "@/compliance/context";
import { compliantLayout } from "@/compliance/generate";
import { analyzeFloor } from "@/studio/layout";
import { fitOut } from "@/studio/outfit";
import { architectProgram } from "@/studio/program";
import { designReview } from "@/studio/review";
import type { OptionId } from "@/studio/types";
import { activateKnowledge } from "./catalogSync";
import { evaluateLayout } from "./evaluate";
import { defaultLook, deriveBrief } from "./rules";
import { knowledgeSnapshot } from "./runtime";
import type { KnowledgeBase } from "./types";

const pct = (value: number) => `${Math.round(value * 100)}%`;

export function KnowledgePreview({ base }: { base: KnowledgeBase }) {
  const [W, setW] = useState(30);
  const [D, setD] = useState(18);
  const [option, setOption] = useState<OptionId>("B");
  const deferred = useDeferredValue(base);

  const result = useMemo(() => {
    const width = Math.min(80, Math.max(6, W || 6));
    const depth = Math.min(80, Math.max(5, D || 5));
    activateKnowledge(knowledgeSnapshot(deferred));
    try {
      const brief = deriveBrief(width, depth);
      const floor = analyzeFloor(width, depth);
      const building = defaultContext();
      const program = architectProgram(brief, floor, option, constraintsFor(width, depth, brief.ws, building));
      resetIds(1);
      const look = defaultLook();
      const doc = fitOut(compliantLayout(brief, option, 0, building), { building, budget: brief.budget, look });
      return {
        brief,
        floor,
        program,
        svg: thumbnailSvg(doc, option, look),
        stats: metrics(doc, look, {}, brief.budget),
        report: evaluateLayout(doc),
        review: designReview(doc),
        error: null,
      };
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Preview failed" };
    }
  }, [deferred, W, D, option]);

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs text-platinum/60">
          Width, m
          <input type="number" min={6} max={80} value={W} onChange={(event) => setW(Number(event.target.value))} className="rounded-md border border-white/10 bg-midnight px-2 py-1.5 text-sm text-platinum" />
        </label>
        <label className="grid gap-1 text-xs text-platinum/60">
          Depth, m
          <input type="number" min={5} max={80} value={D} onChange={(event) => setD(Number(event.target.value))} className="rounded-md border border-white/10 bg-midnight px-2 py-1.5 text-sm text-platinum" />
        </label>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {(["A", "B", "C"] as OptionId[]).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={option === id}
            onClick={() => setOption(id)}
            className={`rounded-md px-2 py-1.5 text-xs ${option === id ? "bg-amber font-semibold text-midnight" : "bg-midnight text-platinum/70"}`}
          >
            {OPTIONS[id]}
          </button>
        ))}
      </div>
      {result.error !== null ? (
        <p className="text-red-300">{result.error}</p>
      ) : (
        <>
          <div className="rounded-lg bg-platinum p-2 [&_svg]:block [&_svg]:h-auto [&_svg]:max-h-64 [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: result.svg }} />
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
            {(
              [
                ["Topology", result.floor.topology],
                ["Workstations", `${result.stats.ws} / ${result.program.seats}`],
                ["Meeting rooms", result.program.meetings.length],
                ["Cabins", result.program.cabins],
                ["Focus rooms", result.program.focus],
                ["Phone booths", result.program.booths],
                ["Budget", formatInr(result.brief.budget)],
                ["Estimate", formatInr(result.stats.Q.total)],
                ["Layout score", `${result.stats.score.toFixed(1)} / 10`],
                ["Adjacency", pct(result.report.adjacency.score)],
                ["Zoning", pct(result.report.zoning.score)],
                ["Clearance", pct(result.report.clearance.score)],
                ["Design review", pct(result.review.score)],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-2 border-b border-white/5 pb-1">
                <dt className="text-platinum/55">{label}</dt>
                <dd className="font-medium capitalize">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="flex h-2 overflow-hidden rounded bg-white/10" role="img" aria-label="Floor area by zone">
            {result.report.zoning.zones.map((zone) => (
              <i key={zone.key} title={`${zone.name} ${pct(zone.share)}`} style={{ width: pct(zone.share), background: zone.color }} />
            ))}
          </div>
          <p className="text-xs text-platinum/50">The preview includes unsaved changes, so you can test a refinement before saving it.</p>
        </>
      )}
    </div>
  );
}
