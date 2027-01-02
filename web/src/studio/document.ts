import { defaultContext, sanitizeContext } from "@/compliance/context";
import { sanitizeReport } from "@/compliance/export";
import { compliantOptions } from "@/compliance/generate";
import { jurisdictionForCity } from "@/compliance/resolve";
import { defaultLook, densitySqftOf, deriveBrief, topo } from "@/knowledge/rules";
import { studioFloorFromArea } from "@/lib/api";
import { ACCENTS, clamp, clone, finishFromProject, FLOOR_LIMITS, FLOORS, FURNITURE, isRoom, LIGHTS, LIMITS, ROOMS } from "./catalog";
import { spin } from "./geometry";
import { rememberIds } from "./ids";
import { ensureFitted, fitFor, fitOut } from "./outfit";
import { fitRoomToPoly } from "./roomShape";
import { cleanShell, type Shell } from "./shell";
import { peopleAt } from "./spaceProgram";
import type {
  ApprovalStatus,
  Brief,
  DoorSide,
  Entity,
  EntityKind,
  FinishId,
  LayoutDoc,
  Look,
  OptionId,
  ProjectBriefInput,
  StudioState,
  Underlay,
  VersionRecord,
  WallKind,
} from "./types";

export function defaultBrief(): Brief {
  return deriveBrief(topo("default_width"), topo("default_depth"));
}

export function completeBrief(brief: Partial<Brief> & Pick<Brief, "W" | "D">, finish: FinishId = "signature"): Brief {
  const base = deriveBrief(brief.W, brief.D, finish);
  return {
    ...base,
    ...brief,
    W: brief.W,
    D: brief.D,
    ws: clamp(Math.round(Number(brief.ws) || base.ws), ...LIMITS.ws),
    meet: clamp(Math.round(Number(brief.meet ?? base.meet)), ...LIMITS.meet),
    cab: clamp(Math.round(Number(brief.cab ?? base.cab)), ...LIMITS.cab),
    booth: clamp(Math.round(Number(brief.booth ?? base.booth)), ...LIMITS.booth),
    budget: clamp(Number(brief.budget) || base.budget, ...LIMITS.budget),
    density: clamp(Math.round(Number(brief.density) || base.density), ...LIMITS.density),
  };
}

/** Keeps the client headcount and density when the floor size changes. */
export function planBrief(W: number, D: number, current: Brief, finish: FinishId = "signature"): Brief {
  const derived = deriveBrief(W, D, finish);
  return completeBrief({ ...derived, ws: current.ws, density: current.density || derived.density, typed: headcountGiven(current) }, finish);
}

/** True when the headcount came from a person. Older files do not say, so any figure but the default counts. */
export function headcountGiven(brief: Brief) {
  return brief.typed ?? brief.ws !== deriveBrief(brief.W, brief.D).ws;
}

/** The brief for a drawn building. Without a given headcount, the floor is planned for the people its real carpet area holds. */
export function shellBrief(shell: Shell, current: Brief, finish: FinishId = "signature"): Brief {
  const typed = headcountGiven(current);
  const scale = Math.sqrt(shell.net / Math.max(1, shell.W * shell.D));
  const derived = deriveBrief(shell.W * scale, shell.D * scale, finish);
  const density = current.density || derived.density;
  return completeBrief({ ...derived, W: shell.W, D: shell.D, density, typed, ws: typed ? current.ws : peopleAt(shell.net, density) }, finish);
}

export function projectFloor(areaSqft: number) {
  return studioFloorFromArea(areaSqft, topo("default_aspect"));
}

export function briefFromProject(project: ProjectBriefInput): Brief {
  const floor = projectFloor(project.area_sqft);
  const finish = finishFromProject(project.finish_level);
  const base = deriveBrief(floor.width, floor.depth, finish);
  const ws = project.seats > 0 ? clamp(project.seats, ...LIMITS.ws) : base.ws;
  const density =
    project.density_sqft && project.density_sqft > 0
      ? clamp(project.density_sqft, ...LIMITS.density)
      : project.seats > 0 && project.area_sqft > 0
        ? clamp(Math.round(project.area_sqft / project.seats), ...LIMITS.density)
        : densitySqftOf("B");
  return completeBrief({ ...base, ws, density, typed: project.seats > 0 }, finish);
}

export function applyProjectRecord(state: StudioState, project: ProjectBriefInput, regenerate = false, cityChanged = false): StudioState {
  const next = clone(state);
  const floor = projectFloor(project.area_sqft);
  const finish = finishFromProject(project.finish_level);
  next.meta = { ...next.meta, proj: project.name.slice(0, 40) };
  next.building = sanitizeContext(next.building, project.city);
  if (cityChanged && project.city) next.building.jurisdiction = jurisdictionForCity(project.city);
  const captured = briefFromProject(project);
  next.brief = completeBrief(
    {
      ...captured,
      W: next.under ? next.brief.W : floor.width,
      D: next.under ? next.brief.D : floor.depth,
    },
    finish,
  );
  for (const option of ["A", "B", "C"] as OptionId[]) {
    next.opt[option] = { ...next.opt[option], fin: finish };
  }
  if (regenerate && !next.under) {
    next.opt = studioVacant(next) ? emptyOptions(next.brief, finish) : compliantOptions(next.brief, 0, next.building);
  }
  for (const option of ["A", "B", "C"] as OptionId[]) {
    const doc = { ...next.opt[option], fin: finish };
    next.opt[option] = doc.fit === undefined || state.opt[option].fin !== finish ? fitOut(doc, fitFor(next)) : doc;
  }
  return next;
}

/** A blank floor of the brief size, with nothing placed on it. */
export function emptyLayout(W: number, D: number, fin: FinishId = "signature"): LayoutDoc {
  return { W, D, ents: [], fin, notes: [], fit: 0 };
}

export function emptyOptions(brief: Brief, fin: FinishId = "signature"): Record<OptionId, LayoutDoc> {
  return {
    A: emptyLayout(brief.W, brief.D, fin),
    B: emptyLayout(brief.W, brief.D, fin),
    C: emptyLayout(brief.W, brief.D, fin),
  };
}

export function layoutVacant(doc: LayoutDoc | null | undefined) {
  return !doc?.shell && !(doc?.ents?.length);
}

export function studioVacant(state: Pick<StudioState, "opt" | "under">) {
  return !state.under && (["A", "B", "C"] as OptionId[]).every((option) => layoutVacant(state.opt[option]));
}

/**
 * Studios used to open with generated layouts and sample versions. That unused first draw
 * is treated as empty so opening Studio starts on a fresh floor.
 */
export function unusedGeneratedStudio(saved?: Partial<StudioState> | null, under?: Underlay | null) {
  if (!saved?.opt?.B || under || saved.under) return false;
  const versions = saved.vers ?? [];
  const chat = saved.chat ?? [];
  const samples =
    versions.length >= 2 &&
    versions.every((item) => item.sample === 1 && (item.name === "Client review" || item.name === "First space test"));
  const defaultChat = chat.length === 1 && String(chat[0]?.t ?? "").startsWith("I drew three layouts");
  return samples && defaultChat;
}

export function createStudioState(project?: ProjectBriefInput, saved?: Partial<StudioState> | null): StudioState {
  if (saved && Array.isArray(saved.opt?.B?.ents) && !unusedGeneratedStudio(saved)) {
    const state = {
      brief: saved.brief?.W && saved.brief?.D ? completeBrief(saved.brief as Brief) : defaultBrief(),
      look: saved.look ?? defaultLook(),
      rates: saved.rates ?? {},
      opt: {
        A: sanitizeDoc(saved.opt?.A ?? saved.opt?.B),
        B: sanitizeDoc(saved.opt?.B),
        C: sanitizeDoc(saved.opt?.C ?? saved.opt?.B),
      },
      cur: saved.cur ?? "B",
      vers: (saved.vers ?? []).map(({ compliance, ...version }) => {
        const report = sanitizeReport(compliance);
        return { ...version, doc: sanitizeDoc(version.doc), ...(report ? { compliance: report } : {}) };
      }),
      chat: saved.chat ?? [],
      meta: saved.meta ?? { proj: project?.name ?? "Corporate office", by: "" },
      under: saved.under ?? null,
      building: sanitizeContext(saved.building, project?.city),
      base: saved.base ?? null,
    } satisfies StudioState;
    rememberIds([...Object.values(state.opt), ...state.vers.map((version) => version.doc)].flatMap((doc) => doc.ents.map((entity) => entity.id)));
    const fitting = fitFor(state);
    state.opt = { A: ensureFitted(state.opt.A, fitting), B: ensureFitted(state.opt.B, fitting), C: ensureFitted(state.opt.C, fitting) };
    state.base = inferBasePlan(state);
    if (project?.name) state.meta = { ...state.meta, proj: project.name.slice(0, 40) };
    return state;
  }

  const brief = project ? briefFromProject(project) : defaultBrief();
  const building = defaultContext(project?.city);
  const finish = project ? finishFromProject(project.finish_level) : "signature";
  const look = defaultLook();
  return {
    brief,
    look,
    rates: {},
    opt: emptyOptions(brief, finish),
    cur: "B",
    vers: [],
    chat: [],
    meta: { proj: project?.name?.slice(0, 40) || "Corporate office", by: "" },
    under: null,
    building,
    base: null,
  };
}

function asOption(value: unknown): OptionId {
  return value === "A" || value === "C" ? value : "B";
}

function asFinish(value: unknown): FinishId {
  return value === "essential" || value === "premium" ? value : "signature";
}

function asDoor(value: unknown): DoorSide {
  return value === "n" || value === "e" || value === "w" ? value : "s";
}

function asWall(value: unknown, fallback: WallKind): WallKind {
  return value === "glass" || value === "solid" || value === "open" ? value : fallback;
}

function cleanEntity(value: unknown, index: number): Entity | null {
  const item = value as Partial<Entity> | undefined;
  if (!item || typeof item !== "object") return null;
  const kind = String(item.k || "") as EntityKind;
  if (!(kind in ROOMS) && !(kind in FURNITURE)) return null;
  const entity: Entity = {
    id: typeof item.id === "string" && item.id ? item.id.slice(0, 40) : `e${index + 1}`,
    k: kind,
    x: Number.isFinite(Number(item.x)) ? Number(item.x) : 0,
    y: Number.isFinite(Number(item.y)) ? Number(item.y) : 0,
    r: spin(Number.isFinite(Number(item.r)) ? Number(item.r) : 0),
  };
  if (kind in ROOMS) {
    const room = ROOMS[kind as keyof typeof ROOMS];
    entity.w = clamp(Number(item.w) || room.w, 1.5, 200);
    entity.d = clamp(Number(item.d) || room.d, 1.5, 200);
    if (Array.isArray(item.poly)) {
      const poly = item.poly
        .filter((point) => Array.isArray(point) && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1])))
        .slice(0, 5000)
        .map((point) => [Number(point[0]), Number(point[1])] as [number, number]);
      if (poly.length >= 3) fitRoomToPoly(Object.assign(entity, { poly }));
    }
    entity.door = asDoor(item.door);
    entity.wall = asWall(item.wall, room.wall);
    entity.name = String(item.name || room.n).slice(0, 48);
    if (item.dp != null && Number.isFinite(Number(item.dp))) entity.dp = clamp(Number(item.dp), 0, 1);
    if (item.dw != null && Number.isFinite(Number(item.dw))) entity.dw = clamp(Number(item.dw), 0.5, 4);
    if (item.ds === "in" || item.ds === "out" || item.ds === "slide") entity.ds = item.ds;
  } else if (item.len != null && Number.isFinite(Number(item.len))) {
    entity.len = clamp(Number(item.len), FURNITURE[kind as keyof typeof FURNITURE].mount ? 0.2 : 0.6, 20);
  }
  if (!(kind in ROOMS) && FURNITURE[kind as keyof typeof FURNITURE].mount) {
    if (item.dep != null && Number.isFinite(Number(item.dep))) entity.dep = clamp(Number(item.dep), 0.1, 40);
    if (item.z != null && Number.isFinite(Number(item.z))) entity.z = clamp(Number(item.z), 0, 3);
    if (typeof item.on === "string" && item.on) entity.on = item.on.slice(0, 40);
  }
  return entity;
}

export function sanitizeDoc(value: unknown): LayoutDoc {
  const doc = value as Partial<LayoutDoc> | undefined;
  if (!doc || !Array.isArray(doc.ents)) throw new Error("This is not a ViDiT project file. Choose a .json file made with Save file.");
  const shell = cleanShell(doc.shell);
  const made = Array.isArray(doc.made) ? doc.made.filter((id): id is string => typeof id === "string").slice(0, 200) : [];
  return {
    W: clamp(Number(doc.W) || 30, 2, 200),
    D: clamp(Number(doc.D) || 18, 2, 200),
    ents: doc.ents.map(cleanEntity).filter((entity): entity is Entity => Boolean(entity)),
    fin: asFinish(doc.fin),
    notes: Array.isArray(doc.notes) ? doc.notes.map(String).slice(0, 40) : [],
    ...(shell ? { shell } : {}),
    ...(shell && made.length ? { made } : {}),
    ...(typeof doc.fit === "number" && Number.isFinite(doc.fit) ? { fit: clamp(Math.round(doc.fit), 0, 3) } : {}),
    ...(Array.isArray(doc.exits) && doc.exits.length
      ? {
          exits: doc.exits
            .filter((exit) => exit && [exit.x, exit.y, exit.width].every((value) => Number.isFinite(Number(value))))
            .slice(0, 12)
            .map((exit) => ({ x: clamp(Number(exit.x), 0, 200), y: clamp(Number(exit.y), 0, 200), width: clamp(Number(exit.width), 0.5, 6) })),
        }
      : {}),
  };
}

function cleanDoc(value: unknown): LayoutDoc {
  return sanitizeDoc(value);
}

export function parseProjectFile(raw: string): Partial<StudioState> {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  if (parsed.app !== "reaim" || !parsed.opt) {
    throw new Error("This is not a ViDiT project file. Choose a .json file made with Save file.");
  }
  const options = parsed.opt as Record<string, unknown>;
  const briefIn = (parsed.brief ?? {}) as Partial<Brief>;
  const lookIn = (parsed.look ?? {}) as Partial<Look>;
  const statuses: ApprovalStatus[] = ["pending", "approved", "changes"];
  const versions = (Array.isArray(parsed.vers) ? parsed.vers : []).slice(0, 40).map((item) => {
    const version = item as Partial<VersionRecord>;
    const compliance = sanitizeReport(version.compliance);
    return {
      ...(compliance ? { compliance } : {}),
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
          labels: Array.isArray(underIn.labels)
            ? underIn.labels
                .filter((label) => label && typeof label.text === "string" && Number.isFinite(label.x) && Number.isFinite(label.y))
                .slice(0, 400)
                .map((label) => ({ text: String(label.text).slice(0, 80), x: Number(label.x), y: Number(label.y) }))
            : undefined,
          imageWidth: Number.isFinite(Number(underIn.imageWidth)) ? Number(underIn.imageWidth) : undefined,
          imageHeight: Number.isFinite(Number(underIn.imageHeight)) ? Number(underIn.imageHeight) : undefined,
          cad: underIn.cad && Array.isArray(underIn.cad.paths) ? underIn.cad : undefined,
        }
      : null;
  const rates: Record<string, number> = {};
  for (const [key, value] of Object.entries((parsed.rates ?? {}) as Record<string, unknown>)) {
    if (/^\w{1,20}$/.test(key) && Number.isFinite(Number(value))) rates[key] = Math.max(0, Number(value));
  }
  return {
    brief: completeBrief({
      W: clamp(Math.round((Number(briefIn.W) || 30) * 100) / 100, ...FLOOR_LIMITS.W),
      D: clamp(Math.round((Number(briefIn.D) || 18) * 100) / 100, ...FLOOR_LIMITS.D),
      ws: Number(briefIn.ws) || 60,
      meet: Number(briefIn.meet) || 0,
      cab: Number(briefIn.cab) || 0,
      booth: Number(briefIn.booth) || 0,
      budget: Number(briefIn.budget) || 16_000_000,
      density: Number(briefIn.density) || 0,
      ...(typeof briefIn.typed === "boolean" ? { typed: briefIn.typed } : {}),
    }),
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
    ...(parsed.building ? { building: sanitizeContext(parsed.building) } : {}),
    ...(parsed.base ? { base: cleanDoc(parsed.base) } : {}),
  };
}

/**
 * A converted drawing with its building. All three options start from the bare structure,
 * so nothing of the source interior is kept and nothing is furnished until the user generates.
 */
export function structureOptions(plan: LayoutDoc): Record<OptionId, LayoutDoc> {
  const bare = { ...plan, fit: 0 };
  return { A: bare, B: clone(bare), C: clone(bare) };
}

/** Furniture and generator rooms come off, so the converted building stays readable. */
export function stripInterior(doc: LayoutDoc): LayoutDoc {
  const made = new Set(doc.made ?? []);
  const { made: _made, fit: _fit, ...rest } = doc;
  void _made;
  void _fit;
  return {
    ...rest,
    ents: doc.ents.filter((entity) => isRoom(entity) && !made.has(entity.id)),
    fit: 0,
  };
}

/** Capture the empty floor that Base Plan and the slider should keep after interiors are planned. */
export function captureBasePlan(source?: LayoutDoc | null, brief?: Pick<Brief, "W" | "D">, shaped?: LayoutDoc | null): LayoutDoc {
  if (source && (source.shell || source.ents.some(isRoom))) return stripInterior(clone(source));
  if (shaped) return stripInterior(clone(shaped));
  return emptyLayout(brief?.W ?? 30, brief?.D ?? 18);
}

export function inferBasePlan(state: Pick<StudioState, "base" | "opt" | "brief" | "under">): LayoutDoc {
  if (state.base && Array.isArray(state.base.ents)) {
    try {
      return stripInterior(sanitizeDoc(state.base));
    } catch {
      // A damaged saved base falls through to the current floor.
    }
  }
  const doc = state.opt.B ?? state.opt.A;
  if (!doc) return emptyLayout(state.brief.W, state.brief.D);
  const furnished = doc.ents.some((entity) => !isRoom(entity));
  if (!furnished && (doc.shell || doc.ents.length)) return stripInterior(doc);
  if (doc.shell || state.under) return stripInterior(doc);
  return emptyLayout(doc.W || state.brief.W, doc.D || state.brief.D, doc.fin);
}

export function basePlanOf(state: Pick<StudioState, "base" | "opt" | "brief" | "under">): LayoutDoc {
  return state.base && Array.isArray(state.base.ents) ? stripInterior(state.base) : inferBasePlan(state);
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
