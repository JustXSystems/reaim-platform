import { readRuleState } from "@/compliance/ruleState";
import type { BuildingContext, RulePack } from "@/compliance/types";
import type { KnowledgeSnapshot } from "@/knowledge/runtime";
import { isRoom } from "./catalog";
import { peekNextId } from "./ids";
import { hasPlanGeometry } from "./layout";
import type { FitOptions } from "./outfit";
import { ID_STRIDE, runPlanJob, type PlanReply, type PlanRequest } from "./planJob";
import type { PlanStep, PlanStepListener } from "./planSteps";
import type { Brief, LayoutDoc, OptionId } from "./types";

export type PlanProgress = { option: OptionId; doc: LayoutDoc; ready: OptionId[] };

const yieldPage = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const idleWorkers: Worker[] = [];

function newWorker() {
  if (typeof Worker === "undefined") return null;
  return new Worker(new URL("./planWorker.ts", import.meta.url), { type: "module" });
}

function borrowWorker() {
  return idleWorkers.pop() ?? newWorker();
}

function releaseWorker(worker: Worker) {
  worker.onmessage = null;
  worker.onerror = null;
  idleWorkers.push(worker);
}

/** Starts planning workers before the first Generate click, so that click does not wait on a cold worker. */
export function warmPlanWorkers(count = 3) {
  if (typeof Worker === "undefined") return;
  while (idleWorkers.length < count) {
    const worker = newWorker();
    if (!worker) return;
    idleWorkers.push(worker);
  }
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
  return { brief, doc, option, variation, context, ids, startId, fit, knowledge, packs, rules: readRuleState(), fromBrief };
}

async function planOnPage(request: PlanRequest, signal?: AbortSignal, onStep?: PlanStepListener) {
  await yieldPage();
  if (signal?.aborted) throw new DOMException("Planning was cancelled.", "AbortError");
  return runPlanJob(request, onStep);
}

function planInWorker(worker: Worker, request: PlanRequest, signal?: AbortSignal, onStep?: PlanStepListener) {
  return new Promise<LayoutDoc>((resolve, reject) => {
    const stop = () => {
      worker.terminate();
      reject(new DOMException("Planning was cancelled.", "AbortError"));
    };
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop, { once: true });
    worker.onmessage = ({ data }: MessageEvent<PlanReply>) => {
      if (data.type === "step") {
        onStep?.(data.step);
        return;
      }
      signal?.removeEventListener("abort", stop);
      if (data.type === "done") {
        releaseWorker(worker);
        resolve(data.doc);
      } else {
        worker.terminate();
        reject(new Error(data.message));
      }
    };
    worker.onerror = () => {
      signal?.removeEventListener("abort", stop);
      worker.terminate();
      reject(new Error("This floor could not be planned."));
    };
    worker.postMessage(request);
  });
}

async function planOne(request: PlanRequest, signal?: AbortSignal, onStep?: PlanStepListener) {
  const worker = borrowWorker();
  if (!worker) return planOnPage(request, signal, onStep);
  return planInWorker(worker, request, signal, onStep);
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
  lead?: OptionId,
  onStep?: PlanStepListener,
) {
  const start = peekNextId();
  const ready: OptionId[] = [];
  const run = new AbortController();
  const stop = () => run.abort();
  const order = lead && options.includes(lead) ? [lead, ...options.filter((option) => option !== lead)] : options;
  const stride = (option: OptionId) => Math.max(0, ["A", "B", "C"].indexOf(option));
  if (signal?.aborted) stop();
  else signal?.addEventListener("abort", stop, { once: true });
  let failed: unknown;
  try {
    await Promise.all(
      order.map(async (option) => {
        try {
          const planned = await planOne(
            requestOf(brief, doc, option, variation, context, ids, start + stride(option) * ID_STRIDE, fit, knowledge, packs, fromBrief),
            run.signal,
            (step: PlanStep) => onStep?.({ ...step, option: step.option ?? option }),
          );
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
  lead?: OptionId,
  onStep?: PlanStepListener,
) {
  const drawn = hasDrawnFloor(source);
  const doc = drawn && source ? { ...source, W: source.W, D: source.D } : emptyPlanDoc(brief);
  await planDrawnFloor(brief, doc, variation, context, ids, fit, knowledge, packs, options, onReady, signal, !drawn, lead, onStep);
}
