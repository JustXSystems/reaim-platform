import { clamp, clone, finishFromProject, LIMITS } from "./catalog";
import { rememberIds } from "./ids";
import { generateOptions } from "./layout";
import type { Brief, LayoutDoc, ProjectBriefInput, StudioState } from "./types";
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

export function currentDoc(state: StudioState): LayoutDoc {
  return state.opt[state.cur];
}

export function slimState(state: StudioState) {
  const { under, ...rest } = state;
  void under;
  return rest;
}
