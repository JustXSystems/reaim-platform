import { activateKnowledge } from "@/knowledge/catalogSync";
import { evaluateLayout } from "@/knowledge/evaluate";
import type { KnowledgeSnapshot } from "@/knowledge/runtime";
import { defaultLook } from "@/knowledge/rules";
import { defaultContext } from "@/compliance/context";
import { compliantLayout, compliantOptions, compliantOptionsFromPlan, compliantPlan } from "@/compliance/generate";
import { activatePacks } from "@/compliance/resolve";
import { activateRuleState } from "@/compliance/ruleState";
import type { BuildingContext, RulePack } from "@/compliance/types";
import { furnitureSpec, generateBlockReason, isRoom, LIMITS, SQFT_PER_M2 } from "./catalog";
import { completeBrief, createStudioState, shellBrief } from "./document";
import { hasPlanGeometry } from "./layout";
import { fitAll, fitFor, fitOut } from "./outfit";
import { CAD_STAGES, type CadStage } from "./cadFile";
import { planStudioFloor, warmPlanWorkers } from "./planFile";
import { briefStep, convertStep, drawingStep, type PlanStepListener } from "./planSteps";
import { rememberStudioIds } from "./ids";
import { readFloorPlan, type CropBox } from "./importPlan";
import { convertUnderlay } from "./tracePlan";
import { designReview } from "./review";
import { metrics } from "./analysis";
import { capacityOf, floorFromLaunch, type StudioLaunch } from "./studioOnboard";
import { peopleAt } from "./spaceProgram";
import { floorSource, shapedFloor } from "./shapeShell";
import type { Brief, LayoutDoc, Look, OptionId, StudioState, Underlay } from "./types";
import { floorArea, type Shell } from "./shell";

export const VIDIT_OPTIONS = {
  A: { name: "Efficient", color: "#84b9a6" },
  B: { name: "Balanced", color: "#e8a44e" },
  C: { name: "Premium", color: "#83b3d4" },
} as const;

export function activateStudioCore(knowledge?: KnowledgeSnapshot | null, packs?: RulePack[] | null) {
  activateKnowledge(knowledge ?? null);
  activatePacks(packs ?? null);
  activateRuleState();
}

export { warmPlanWorkers };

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

const drawnFloor = (doc?: LayoutDoc | null) => Boolean(doc && (doc.shell || hasPlanGeometry(doc) || doc.ents.some(isRoom)));

/** An uploaded drawing keeps its own size, even if the form still holds carpet area. */
function briefForDrawnFloor(brief: Brief, drawn: LayoutDoc | null | undefined): Brief {
  if (!drawnFloor(drawn) || !drawn) return brief;
  if (Math.abs(drawn.W - brief.W) < 0.05 && Math.abs(drawn.D - brief.D) < 0.05) return brief;
  return { ...brief, W: drawn.W, D: drawn.D };
}

export function generateStudioLayouts(
  brief: Brief,
  state: Pick<StudioState, "look" | "rates"> & { building?: StudioState["building"] },
  variation = 0,
  source?: LayoutDoc | null,
  shape?: string | null,
): Record<OptionId, LayoutDoc> {
  const drawn = floorSource(brief, source, source ? null : shape);
  const planBrief = briefForDrawnFloor(brief, drawn);
  const blocked = generateBlockReason(planBrief.W, planBrief.D);
  if (blocked && !drawnFloor(drawn)) {
    throw new Error(blocked);
  }
  const building = state.building ?? defaultContext();
  const planned = drawnFloor(drawn) && drawn
    ? compliantOptionsFromPlan(planBrief, { ...drawn, W: drawn.W, D: drawn.D }, variation, building)
    : compliantOptions(planBrief, variation, building);
  return fitAll(planned, fitFor({ brief: planBrief, look: state.look, rates: state.rates, building }));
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
  lead?: OptionId,
  onStep?: PlanStepListener,
): Promise<Record<OptionId, LayoutDoc>> {
  const drawn = floorSource(brief, source, source ? null : shape);
  const planBrief = briefForDrawnFloor(brief, drawn);
  const blocked = generateBlockReason(planBrief.W, planBrief.D);
  if (blocked && !drawnFloor(drawn)) {
    throw new Error(blocked);
  }
  onStep?.(briefStep(Math.round(planBrief.W * planBrief.D * SQFT_PER_M2), planBrief.ws, planBrief.density, planBrief.W, planBrief.D));
  const building = state.building ?? defaultContext();
  const planned = {} as Record<OptionId, LayoutDoc>;
  const ids = drawn ? drawn.ents.map((entity) => entity.id) : [];
  rememberStudioIds(drawn ? [drawn] : []);
  await planStudioFloor(
    planBrief,
    drawn,
    variation,
    building,
    ids,
    fitFor({ brief: planBrief, look: state.look, rates: state.rates, building }),
    knowledge,
    packs,
    ["A", "B", "C"],
    (progress) => {
      planned[progress.option] = progress.doc;
      onReady?.(progress);
    },
    signal,
    lead,
    onStep,
  );
  return planned;
}

const clampFloor = (value: number, min: number) => Math.min(200, Math.max(min, value));

/** Size of an uploaded drawing. Form carpet area and length are never used. */
export function drawingFloorSize(plan: { suggestedWidth?: number; suggestedDepth?: number; crop: CropBox }) {
  const crop = plan.crop;
  const readWidth = plan.suggestedWidth && plan.suggestedWidth >= 2 ? plan.suggestedWidth : 0;
  const readDepth = plan.suggestedDepth && plan.suggestedDepth >= 2 ? plan.suggestedDepth : 0;
  if (readWidth && readDepth) {
    return { width: clampFloor(readWidth, 2), depth: clampFloor(readDepth, 2) };
  }
  if (readWidth) {
    const scale = readWidth / Math.max(crop[2], 1);
    return { width: clampFloor(readWidth, 2), depth: clampFloor(crop[3] * scale, 2) };
  }
  if (readDepth) {
    const scale = readDepth / Math.max(crop[3], 1);
    return { width: clampFloor(crop[2] * scale, 2), depth: clampFloor(readDepth, 2) };
  }
  const longest = Math.max(crop[2], crop[3], 1);
  const scale = 30 / longest;
  return { width: clampFloor(crop[2] * scale, 2), depth: clampFloor(crop[3] * scale, 2) };
}

/** Headcount and floor size come from the drawing, not from the numbers typed beside it. */
export function briefFromDrawing(width: number, depth: number, density: number, shell?: Shell | null): Brief {
  const densitySqft = Math.max(1, Math.round(density) || 100);
  if (shell) {
    return shellBrief(shell, completeBrief({ W: shell.W || width, D: shell.D || depth, density: densitySqft, ws: peopleAt(shell.net, densitySqft), typed: false }));
  }
  const areaSqft = Math.round(width * depth * SQFT_PER_M2);
  const seats = Math.max(1, capacityOf(areaSqft, densitySqft));
  return completeBrief({ W: width, D: depth, ws: seats, density: densitySqft, typed: false });
}

const pictureStages: Record<CadStage, string> = {
  loading: "Getting the drawing reader ready",
  opening: "Opening the file",
  sorting: "Reading room names and sizes",
  building: "Finding walls, doors, and rooms",
  drawing: "Drawing the first page of the plan",
};

export async function layoutsFromDrawing(
  file: File,
  density: number,
  state: Pick<StudioState, "cur">,
  onStep?: PlanStepListener,
): Promise<{ planDoc: LayoutDoc; under: Underlay; brief: Brief; traced: true }> {
  onStep?.(drawingStep(file.name, "Opening the uploaded drawing and preparing it for conversion."));
  const imported = await readFloorPlan(file, {
    onStage: (stage) => onStep?.(drawingStep(file.name, /\.(dwg|dxf)$/i.test(file.name) ? CAD_STAGES[stage] : pictureStages[stage])),
  });
  const size = drawingFloorSize(imported);
  const crop = imported.crop;
  const scale = size.width / Math.max(crop[2], 1);
  const under: Underlay = {
    src: imported.src,
    name: imported.name,
    o: state.cur,
    W: size.width,
    D: size.depth,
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
  let traced;
  try {
    onStep?.(convertStep(imported.cad ? "Reading walls, doors, columns, and rooms from the CAD drawing." : "Tracing walls and rooms from the drawing picture."));
    traced = await convertUnderlay(under);
    onStep?.(convertStep(`Building read: ${traced.rooms} rooms, ${traced.walls} walls${traced.shell ? `, ${traced.shell.gross.toFixed(0)} m² gross` : ""}.`));
  } catch (error) {
    throw new Error(error instanceof Error ? error.message : `${file.name} could not be read as a floor plan.`);
  }
  const width = traced.shell?.W || size.width;
  const depth = traced.shell?.D || size.depth;
  const planDoc: LayoutDoc = {
    W: width,
    D: depth,
    ents: traced.entities,
    fin: "signature",
    notes: [`Converted from ${under.name}. Rooms keep drawing labels where they were read.`, ...(traced.shell?.issues ?? [])],
    ...(traced.shell ? { shell: traced.shell } : {}),
  };
  if (!drawnFloor(planDoc)) {
    throw new Error(`${file.name} could not be read as a floor. Use a clearer DWG, DXF, PDF or image of the plan.`);
  }
  return { planDoc, under: { ...under, W: width, D: depth }, brief: briefFromDrawing(width, depth, density, planDoc.shell), traced: true };
}

export function optionSummary(doc: LayoutDoc, look: Look, rates: Record<string, number>, budget: number) {
  const stats = metrics(doc, look, rates, budget);
  const rooms = doc.ents.filter(isRoom);
  const intelligence = evaluateLayout(doc);
  const review = designReview(doc, intelligence);
  return { stats, rooms: rooms.length, intelligence, review };
}

/** Counts workstations and rooms without the cost, walk, and intelligence passes. */
export function optionGlance(doc: LayoutDoc) {
  const rooms = doc.ents.filter(isRoom);
  const ws = doc.ents.reduce((sum, entity) => sum + (entity.k === "desk" || entity.k === "bench" ? furnitureSpec(entity).seats || 1 : 0), 0);
  const area = floorArea(doc);
  return { ws, rooms: rooms.length, per: ws ? area / ws : 0 };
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
