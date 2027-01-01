import { activateKnowledge } from "@/knowledge/catalogSync";
import { evaluateLayout } from "@/knowledge/evaluate";
import type { KnowledgeSnapshot } from "@/knowledge/runtime";
import { defaultLook } from "@/knowledge/rules";
import { defaultContext } from "@/compliance/context";
import { compliantLayout, compliantOptions, compliantOptionsFromPlan, compliantPlan } from "@/compliance/generate";
import { activatePacks } from "@/compliance/resolve";
import type { BuildingContext, RulePack } from "@/compliance/types";
import { generateBlockReason, isRoom, LIMITS, SQFT_PER_M2 } from "./catalog";
import { completeBrief, createStudioState, planBrief } from "./document";
import { hasPlanGeometry } from "./layout";
import { fitAll, fitFor, fitOut } from "./outfit";
import { planStudioFloor } from "./planFile";
import { rememberStudioIds } from "./ids";
import { readFloorPlan } from "./importPlan";
import { convertUnderlay } from "./tracePlan";
import { designReview } from "./review";
import { metrics } from "./analysis";
import { floorFromLaunch, type StudioLaunch } from "./studioOnboard";
import { floorSource, shapedFloor } from "./shapeShell";
import type { Brief, LayoutDoc, Look, OptionId, StudioState, Underlay } from "./types";

export const VIDIT_OPTIONS = {
  A: { name: "Efficient", color: "#84b9a6" },
  B: { name: "Balanced", color: "#e8a44e" },
  C: { name: "Premium", color: "#83b3d4" },
} as const;

export function activateStudioCore(knowledge?: KnowledgeSnapshot | null, packs?: RulePack[] | null) {
  activateKnowledge(knowledge ?? null);
  activatePacks(packs ?? null);
}

export function briefFromInputs(launch: Pick<StudioLaunch, "areaSqft" | "seats" | "density" | "lengthFt" | "widthFt">): Brief {
  const floor = floorFromLaunch(launch);
  return completeBrief({
    W: floor.width,
    D: floor.depth,
    ws: launch.seats,
    density: launch.density,
    typed: true,
  });
}

export function generateStudioLayouts(
  brief: Brief,
  state: Pick<StudioState, "look" | "rates"> & { building?: StudioState["building"] },
  variation = 0,
  source?: LayoutDoc | null,
  shape?: string | null,
): Record<OptionId, LayoutDoc> {
  const drawn = floorSource(brief, source, shape);
  const blocked = generateBlockReason(brief.W, brief.D);
  if (blocked && !(drawn && (drawn.shell || hasPlanGeometry(drawn)))) {
    throw new Error(blocked);
  }
  const building = state.building ?? defaultContext();
  const planned =
    drawn && (drawn.shell || hasPlanGeometry(drawn) || drawn.ents.some(isRoom))
      ? compliantOptionsFromPlan(brief, { ...drawn, W: brief.W, D: brief.D }, variation, building)
      : compliantOptions(brief, variation, building);
  return fitAll(planned, fitFor({ brief, look: state.look, rates: state.rates, building }));
}

export function previewStudioLayout(
  brief: Brief,
  state: Pick<StudioState, "look"> & { rates?: StudioState["rates"]; building?: StudioState["building"] },
  shape?: string | null,
) {
  const building = state.building ?? defaultContext();
  const drawn = shapedFloor(brief, shape);
  const layout = drawn ? compliantPlan(brief, "B", drawn, 0, building) : compliantLayout(brief, "B", 0, building);
  return fitOut(layout, fitFor({ brief, look: state.look, rates: state.rates ?? {}, building }));
}

export async function previewStudioLayoutAsync(
  brief: Brief,
  state: Pick<StudioState, "look"> & { rates?: StudioState["rates"]; building?: StudioState["building"] },
  signal?: AbortSignal,
  knowledge?: KnowledgeSnapshot | null,
  packs?: RulePack[] | null,
  shape?: string | null,
) {
  const building = state.building ?? defaultContext();
  let layout: LayoutDoc | null = null;
  await planStudioFloor(
    brief,
    shapedFloor(brief, shape),
    0,
    building,
    [],
    fitFor({ brief, look: state.look, rates: state.rates ?? {}, building }),
    knowledge,
    packs,
    ["B"],
    ({ doc }) => {
      layout = doc;
    },
    signal,
  );
  return layout ?? previewStudioLayout(brief, state, shape);
}

export async function generateStudioLayoutsAsync(
  brief: Brief,
  state: Pick<StudioState, "look" | "rates"> & { building?: StudioState["building"] },
  variation = 0,
  source?: LayoutDoc | null,
  onReady?: (progress: { option: OptionId; doc: LayoutDoc; ready: OptionId[] }) => void,
  signal?: AbortSignal,
  knowledge?: KnowledgeSnapshot | null,
  packs?: RulePack[] | null,
  shape?: string | null,
): Promise<Record<OptionId, LayoutDoc>> {
  const drawn = floorSource(brief, source, shape);
  const blocked = generateBlockReason(brief.W, brief.D);
  if (blocked && !(drawn && (drawn.shell || hasPlanGeometry(drawn)))) {
    throw new Error(blocked);
  }
  const building = state.building ?? defaultContext();
  const planned = {} as Record<OptionId, LayoutDoc>;
  const ids = drawn ? drawn.ents.map((entity) => entity.id) : [];
  rememberStudioIds(drawn ? [drawn] : []);
  await planStudioFloor(
    brief,
    drawn,
    variation,
    building,
    ids,
    fitFor({ brief, look: state.look, rates: state.rates, building }),
    knowledge,
    packs,
    ["A", "B", "C"],
    (progress) => {
      planned[progress.option] = progress.doc;
      onReady?.(progress);
    },
    signal,
  );
  return planned;
}

export async function layoutsFromDrawing(
  file: File,
  brief: Brief,
  state: Pick<StudioState, "cur">,
): Promise<{ planDoc: LayoutDoc | null; under: Underlay; brief: Brief; traced: boolean }> {
  const imported = await readFloorPlan(file);
  const width = Math.min(200, Math.max(2, imported.suggestedWidth || brief.W));
  const crop = imported.crop;
  const scale = width / Math.max(crop[2], 1);
  const height = Math.min(200, Math.max(2, imported.suggestedDepth || crop[3] * scale));
  const under: Underlay = {
    src: imported.src,
    name: imported.name,
    o: state.cur,
    W: width,
    D: height,
    x: -crop[0] * scale,
    y: -crop[1] * scale,
    w: imported.width * scale,
    h: imported.height * scale,
    op: 0.32,
    labels: imported.labels,
    imageWidth: imported.width,
    imageHeight: imported.height,
    cad: imported.cad,
  };
  const nextBrief = planBrief(width, height, brief);
  try {
    const traced = await convertUnderlay(under);
    const planDoc: LayoutDoc = {
      W: width,
      D: height,
      ents: traced.entities,
      fin: "signature",
      notes: [`Converted from ${under.name}. Rooms keep drawing labels where they were read.`, ...(traced.shell?.issues ?? [])],
      ...(traced.shell ? { shell: traced.shell } : {}),
    };
    if (planDoc.shell || hasPlanGeometry(planDoc) || planDoc.ents.some(isRoom)) {
      return { planDoc, under, brief: nextBrief, traced: true };
    }
  } catch {
    // The drawing stays as a reference if the engine cannot read walls from it.
  }
  return { planDoc: null, under, brief, traced: false };
}

export function optionSummary(doc: LayoutDoc, look: Look, rates: Record<string, number>, budget: number) {
  const stats = metrics(doc, look, rates, budget);
  const rooms = doc.ents.filter(isRoom);
  const intelligence = evaluateLayout(doc);
  const review = designReview(doc, intelligence);
  return { stats, rooms: rooms.length, intelligence, review };
}

export function areaSqftOf(width: number, depth: number) {
  return Math.round(width * depth * SQFT_PER_M2);
}

export function clampStudioNumber(value: number, key: "ws" | "density") {
  return Math.min(LIMITS[key][1], Math.max(LIMITS[key][0], Math.round(value) || LIMITS[key][0]));
}

export function freshStudio(project?: Parameters<typeof createStudioState>[0], saved?: Partial<StudioState> | null) {
  return createStudioState(project, saved);
}

export function defaultStudioLook() {
  return defaultLook();
}

export function studioBuilding(city?: string): BuildingContext {
  return defaultContext(city);
}
