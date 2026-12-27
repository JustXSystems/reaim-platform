import { ACCENTS, clamp, clone, finishFromProject, FLOOR_LIMITS, FLOORS, LIGHTS, LIMITS } from "./catalog";
import { rememberIds } from "./ids";
import { generateOptions } from "./layout";
import type { ApprovalStatus, Brief, FinishId, LayoutDoc, Look, OptionId, ProjectBriefInput, StudioState, Underlay, VersionRecord } from "./types";
import { studioFloorFromArea } from "@/lib/api";

export function defaultBrief(): Brief {
  return { W: 30, D: 18, ws: 60, meet: 3, cab: 3, booth: 3, budget: 16_000_000 };
}

export function briefFromProject(project: ProjectBriefInput): Brief {
  const floor = studioFloorFromArea(project.area_sqft);
  return {
    ...defaultBrief(),
    W: floor.width,
    D: floor.depth,
    ws: clamp(Math.round(project.seats || 40), ...LIMITS.ws),
  };
}

export function applyProjectRecord(state: StudioState, project: ProjectBriefInput, regenerate = false): StudioState {
  const next = clone(state);
  const floor = studioFloorFromArea(project.area_sqft);
  const finish = finishFromProject(project.finish_level);
  const seats = clamp(Math.round(project.seats || next.brief.ws), ...LIMITS.ws);
  next.meta = { ...next.meta, proj: project.name.slice(0, 40) };
  next.brief = { ...next.brief, ws: seats };
  if (!next.under) {
    next.brief = { ...next.brief, W: floor.width, D: floor.depth };
  }
  for (const option of ["A", "B", "C"] as OptionId[]) {
    next.opt[option] = { ...next.opt[option], fin: finish };
  }
  if (regenerate && !next.under) next.opt = generateOptions(next.brief);
  for (const option of ["A", "B", "C"] as OptionId[]) {
    next.opt[option] = { ...next.opt[option], fin: finish };
  }
  return next;
}

export function createStudioState(project?: ProjectBriefInput, saved?: Partial<StudioState> | null): StudioState {
  if (saved?.opt?.B?.ents) {
    const state = {
      brief: saved.brief ?? defaultBrief(),
      look: saved.look ?? { floor: "oak", acc: "sage", light: "neutral" },
      rates: saved.rates ?? {},
      opt: saved.opt as StudioState["opt"],
      cur: saved.cur ?? "B",
      vers: saved.vers ?? [],
      chat: saved.chat ?? [],
      meta: saved.meta ?? { proj: project?.name ?? "Corporate office", by: "" },
      under: saved.under ?? null,
    } satisfies StudioState;
    rememberIds([...Object.values(state.opt), ...state.vers.map((version) => version.doc)].flatMap((doc) => doc.ents.map((entity) => entity.id)));
    if (project?.name) state.meta = { ...state.meta, proj: project.name.slice(0, 40) };
    return state;
  }

  const brief = project ? briefFromProject(project) : defaultBrief();
  const opt = generateOptions(brief);
  if (project) {
    const finish = finishFromProject(project.finish_level);
    opt.A.fin = finish;
    opt.B.fin = finish;
    opt.C.fin = finish;
  }
  rememberIds(Object.values(opt).flatMap((doc) => doc.ents.map((entity) => entity.id)));
  return {
    brief,
    look: { floor: "oak", acc: "sage", light: "neutral" },
    rates: {},
    opt,
    cur: "B",
    vers: [
      { name: "Client review", ts: 0, sample: 1, opt: "B", doc: clone(opt.B), ap: { Client: "pending", Architect: "approved", Finance: "pending" } },
      { name: "First space test", ts: 0, sample: 1, opt: "A", doc: clone(opt.A), ap: { Client: "changes", Architect: "approved", Finance: "approved" } },
    ],
    chat: [
      {
        w: 0,
        t: `I drew three layouts for ${brief.ws} workstations on a ${brief.W} × ${brief.D} m floor. Tell me what to change, or drag anything on the plan.`,
      },
    ],
    meta: { proj: project?.name?.slice(0, 40) || "Corporate office", by: "" },
    under: null,
  };
}

function asOption(value: unknown): OptionId {
  return value === "A" || value === "C" ? value : "B";
}

function asFinish(value: unknown): FinishId {
  return value === "essential" || value === "premium" ? value : "signature";
}

function cleanDoc(value: unknown): LayoutDoc {
  const doc = value as Partial<LayoutDoc> | undefined;
  if (!doc || !Array.isArray(doc.ents)) throw new Error("This is not a ReAIM project file. Choose a .json file made with Save file.");
  return {
    W: clamp(Number(doc.W) || 30, 2, 200),
    D: clamp(Number(doc.D) || 18, 2, 200),
    ents: doc.ents,
    fin: asFinish(doc.fin),
    notes: Array.isArray(doc.notes) ? doc.notes.map(String).slice(0, 20) : [],
  };
}

export function parseProjectFile(raw: string): Partial<StudioState> {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (parsed.app !== "reaim" || !parsed.opt) {
    throw new Error("This is not a ReAIM project file. Choose a .json file made with Save file.");
  }
  const options = parsed.opt as Record<string, unknown>;
  const briefIn = (parsed.brief ?? {}) as Partial<Brief>;
  const lookIn = (parsed.look ?? {}) as Partial<Look>;
  const statuses: ApprovalStatus[] = ["pending", "approved", "changes"];
  const versions = (Array.isArray(parsed.vers) ? parsed.vers : []).slice(0, 40).map((item) => {
    const version = item as Partial<VersionRecord>;
    return {
      name: String(version.name || "Version").slice(0, 60),
      ts: Number(version.ts) || 0,
      ...(version.sample ? { sample: 1 } : {}),
      opt: asOption(version.opt),
      doc: cleanDoc(version.doc),
      ap: Object.fromEntries(
        ["Client", "Architect", "Finance"].map((role) => [role, statuses.includes(version.ap?.[role] as ApprovalStatus) ? version.ap?.[role] : "pending"]),
      ) as Record<string, ApprovalStatus>,
    };
  });
  const underIn = parsed.under as Underlay | null | undefined;
  const under =
    underIn &&
    /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(underIn.src) &&
    ["W", "D", "x", "y", "w", "h", "op"].every((key) => Number.isFinite(Number(underIn[key as keyof Underlay])))
      ? {
          src: underIn.src,
          name: String(underIn.name || "").slice(0, 120),
          o: asOption(underIn.o),
          W: Number(underIn.W),
          D: Number(underIn.D),
          x: Number(underIn.x),
          y: Number(underIn.y),
          w: Number(underIn.w),
          h: Number(underIn.h),
          op: Number(underIn.op),
        }
      : null;
  const rates: Record<string, number> = {};
  for (const [key, value] of Object.entries((parsed.rates ?? {}) as Record<string, unknown>)) {
    if (/^\w{1,20}$/.test(key) && Number.isFinite(Number(value))) rates[key] = Math.max(0, Number(value));
  }
  return {
    brief: {
      W: clamp(Number(briefIn.W) || 30, ...FLOOR_LIMITS.W),
      D: clamp(Number(briefIn.D) || 18, ...FLOOR_LIMITS.D),
      ws: clamp(Number(briefIn.ws) || 60, ...LIMITS.ws),
      meet: clamp(Number(briefIn.meet) || 0, ...LIMITS.meet),
      cab: clamp(Number(briefIn.cab) || 0, ...LIMITS.cab),
      booth: clamp(Number(briefIn.booth) || 0, ...LIMITS.booth),
      budget: clamp(Number(briefIn.budget) || 16_000_000, ...LIMITS.budget),
    },
    look: {
      floor: lookIn.floor && lookIn.floor in FLOORS ? lookIn.floor : "oak",
      acc: lookIn.acc && lookIn.acc in ACCENTS ? lookIn.acc : "sage",
      light: lookIn.light && lookIn.light in LIGHTS ? lookIn.light : "neutral",
    },
    rates,
    opt: {
      A: cleanDoc(options.A),
      B: cleanDoc(options.B),
      C: cleanDoc(options.C),
    },
    cur: asOption(parsed.cur),
    vers: versions,
    chat: Array.isArray(parsed.chat)
      ? parsed.chat.slice(-40).map((item) => {
          const message = item as { w?: number; t?: string; s?: string };
          return { w: message.w ? 1 : 0, t: String(message.t || "").slice(0, 2000), s: message.s ? String(message.s).slice(0, 1000) : undefined };
        })
      : [],
    meta: {
      proj: String((parsed.meta as { proj?: string } | undefined)?.proj || "Corporate office").slice(0, 40),
      by: String((parsed.meta as { by?: string } | undefined)?.by || "").slice(0, 24),
    },
    under,
  };
}

export function currentDoc(state: StudioState): LayoutDoc {
  return state.opt[state.cur];
}

export function underlayVisible(under: Underlay | null | undefined, option: OptionId, doc: LayoutDoc) {
  if (!under) return false;
  return under.o === option || (Math.abs(doc.W - under.W) < 0.2 && Math.abs(doc.D - under.D) < 0.2);
}

export function slimState(state: StudioState) {
  const { under, ...rest } = state;
  void under;
  return rest;
}
