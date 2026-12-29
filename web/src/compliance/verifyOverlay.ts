import { isRoom } from "@/studio/catalog";
import { rect } from "@/studio/geometry";
import type { LayoutDoc, Rect } from "@/studio/types";
import { buildFacts } from "./facts";
import type { BuildingContext, ComplianceReport } from "./types";

export type VerifyViews = { free: boolean; paths: boolean; sizes: boolean; widths: boolean };

export type VerifyMarks = {
  free: Rect[];
  paths: Array<Array<[number, number]>>;
  sizes: Array<Rect & { label: string; short: boolean }>;
  widths: Array<{ x: number; y: number; width: number }>;
};

export const DEFAULT_VERIFY_VIEWS: VerifyViews = { free: true, paths: true, sizes: true, widths: true };

export function verifyMarks(doc: LayoutDoc, context: BuildingContext, report: ComplianceReport): VerifyMarks {
  const facts = buildFacts(doc, context);
  const free: Rect[] = [];
  const widths: Array<{ x: number; y: number; width: number }> = [];
  const step = Math.max(1, Math.round(0.8 / facts.grid.g));
  for (let j = 0; j < facts.grid.ny; j += step) {
    for (let i = 0; i < facts.grid.nx; i += step) {
      const cell = j * facts.grid.nx + i;
      if (facts.grid.blocked[cell]) continue;
      const width = facts.grid.clear[cell] * 2;
      if (facts.grid.clear[cell] < 0.6 && free.length < 80) free.push({ x: i * facts.grid.g, y: j * facts.grid.g, w: facts.grid.g * step, d: facts.grid.g * step });
      if (width < 1.5 && widths.length < 40) widths.push({ x: (i + 0.5) * facts.grid.g, y: (j + 0.5) * facts.grid.g, width });
    }
  }
  const paths = report.results
    .filter((result) => result.topic === "access.walking.clearance" || result.topic === "egress.travel.distance")
    .flatMap((result) => result.geometry.filter((mark) => mark.kind === "path").map((mark) => mark.points));
  const sizes = doc.ents.filter(isRoom).map((room) => {
    const box = rect(room);
    const short = Math.min(room.w, room.d);
    return { ...box, label: `${short.toFixed(1)} m`, short: short < 2.2 };
  });
  return { free, paths, sizes, widths };
}
