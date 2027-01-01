import type { BuildingContext, RulePack } from "@/compliance/types";
import type { KnowledgeSnapshot } from "@/knowledge/runtime";
import { isRoom } from "./catalog";
import { peekNextId } from "./ids";
import { hasPlanGeometry } from "./layout";
import { ID_STRIDE, runPlanJob, type PlanReply, type PlanRequest } from "./planJob";
import type { FitOptions } from "./outfit";
import type { Brief, LayoutDoc, OptionId } from "./types";

export type PlanProgress = { option: OptionId; doc: LayoutDoc; ready: OptionId[] };

const yieldPage = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function newWorker() {
  if (typeof Worker === "undefined") return null;
  return new Worker(new URL("./planWorker.ts", import.meta.url), { type: "module" });
}

function requestOf(
  brief: Brief,
  doc: LayoutDoc,
  option: OptionId,
  variation: number,
  context: BuildingContext | undefined,
  ids: string[],
  startId: number,
  fit: FitOptions,
  knowledge: KnowledgeSnapshot | null | undefined,
  packs: RulePack[] | null | undefined,
  fromBrief = false,
): PlanRequest {
  return { brief, doc, option, variation, context, ids, startId, fit, knowledge, packs, fromBrief };
}

async function planOnPage(request: PlanRequest, signal?: AbortSignal) {
  await yieldPage();
  if (signal?.aborted) throw new DOMException("Planning was cancelled.", "AbortError");
  return runPlanJob(request);
}

function planInWorker(worker: Worker, request: PlanRequest, signal?: AbortSignal) {
  return new Promise<LayoutDoc>((resolve, reject) => {
    const stop = () => {
      worker.terminate();
      reject(new DOMException("Planning was cancelled.", "AbortError"));
    };
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<PlanReply>) => {
      signal?.removeEventListener("abort", stop);
      if (data.type === "done") resolve(data.doc);
      else reject(new Error(data.message));
    };
    worker.onerror = () => {
      signal?.removeEventListener("abort", stop);
      reject(new Error("This floor could not be planned."));
    };
    worker.postMessage(request);
  }).finally(() => worker.terminate());
}

async function planOne(request: PlanRequest, signal?: AbortSignal) {
  const worker = newWorker();
  if (!worker) return planOnPage(request, signal);
  return planInWorker(worker, request, signal);
}

/** Plans the named options, one worker each, and reports every option as soon as it is ready. */
export async function planDrawnFloor(
  brief: Brief,
  doc: LayoutDoc,
  variation: number,
  context: BuildingContext | undefined,
  ids: string[],
  fit: FitOptions,
  knowledge: KnowledgeSnapshot | null | undefined,
  packs: RulePack[] | null | undefined,
  options: OptionId[],
  onReady: (progress: PlanProgress) => void,
  signal?: AbortSignal,
  fromBrief = false,
) {
  const start = peekNextId();
  const ready: OptionId[] = [];
  const run = new AbortController();
  const stop = () => run.abort();
  if (signal?.aborted) stop();
  else signal?.addEventListener("abort", stop, { once: true });
  let failed: unknown;
  try {
    await Promise.all(
      options.map(async (option, index) => {
        try {
          const planned = await planOne(requestOf(brief, doc, option, variation, context, ids, start + index * ID_STRIDE, fit, knowledge, packs, fromBrief), run.signal);
          if (run.signal.aborted) return;
          ready.push(option);
          onReady({ option, doc: planned, ready: [...ready] });
        } catch (error) {
          if (failed === undefined) failed = error;
          run.abort();
        }
      }),
    );
  } finally {
    signal?.removeEventListener("abort", stop);
  }
  if (failed !== undefined) throw failed;
}

const emptyPlanDoc = (brief: Brief): LayoutDoc => ({ W: brief.W, D: brief.D, ents: [], fin: "signature", notes: [] });

const hasDrawnFloor = (doc?: LayoutDoc | null) => Boolean(doc && (doc.shell || hasPlanGeometry(doc) || doc.ents.some(isRoom)));

/** Plans A, B, and C off the page, from a brief or from a drawn floor. */
export async function planStudioFloor(
  brief: Brief,
  source: LayoutDoc | null | undefined,
  variation: number,
  context: BuildingContext | undefined,
  ids: string[],
  fit: FitOptions,
  knowledge: KnowledgeSnapshot | null | undefined,
  packs: RulePack[] | null | undefined,
  options: OptionId[],
  onReady: (progress: PlanProgress) => void,
  signal?: AbortSignal,
) {
  const drawn = hasDrawnFloor(source);
  const doc = drawn && source ? { ...source, W: source.W, D: source.D } : emptyPlanDoc(brief);
  await planDrawnFloor(brief, doc, variation, context, ids, fit, knowledge, packs, options, onReady, signal, !drawn);
}
