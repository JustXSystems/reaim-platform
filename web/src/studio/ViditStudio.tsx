"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { activateKnowledge } from "@/knowledge/catalogSync";
import type { KnowledgeSnapshot } from "@/knowledge/runtime";
import type { RulePack } from "@/compliance/types";
import { densitySqftOf, seatRange, topo } from "@/knowledge/rules";
import { isRoom, SQFT_PER_M2 } from "./catalog";
import { createStudioState, parseProjectFile, slimState } from "./document";
import { thumbnailSvg } from "./draw";
import { planDxf } from "./exportPlan";
import { readCache, readUnderlayCache, saveRemoteStudio, writeCache } from "./persist";
import { SceneView, type SceneViewHandle } from "./SceneView";
import { formatBriefArea, formatPlanArea, formatPlanLength, formatPlanSpan, type PlanUnits } from "./planUnits";
import { planSvg, sheetSvg, svgPng } from "./sheet";
import { useViditFeatures } from "./ViditFeature";
import { ViditIntelReport } from "./ViditIntel";
import { ViditSettingsPane } from "./ViditSettingsPane";
import {
  OPTION_FEATURE,
  VIEW_FEATURE,
  featureOn,
  featureShown,
  firstVisibleOption,
  firstVisibleScreen,
  firstVisibleView,
  intelCheckOn,
  intelOnPage,
  readViditFeatures,
  type FeatureId,
  type IntelPageId,
} from "./viditFeatures";
import {
  blankMeasure,
  capacityOf,
  checkLayoutFeasibility,
  clampLaunch,
  feasibilitySummary,
  dimsFromCarpet,
  floorFromLaunch,
  PROFILE_ROLES,
  readProfile,
  seatsFromEngine,
  SPACE_TYPES,
  spaceById,
  syncFloorInputs,
  writeProfile,
  type FloorSyncSource,
  type StudioProfile,
} from "./studioOnboard";
import { schemeFromNotes } from "./architects";
import { CAD_STAGES, warmCadReader, type CadStage } from "./cadFile";
import { cadFormat, previewFloorPlan } from "./importPlan";
import { boxShape, shapedFloor } from "./shapeShell";
import { chosenShape, FLOOR_SHAPE_IDS, FLOOR_SHAPES, shapeIconSvg, shapeOutline, type FloorShapeId } from "./viditShapes";
import {
  activateStudioCore,
  areaSqftOf,
  briefFromInputs,
  clampStudioNumber,
  generateStudioLayoutsAsync,
  layoutsFromDrawing,
  optionGlance,
  optionSummary,
  previewStudioLayoutAsync,
  studioBuilding,
  VIDIT_OPTIONS,
  warmPlanWorkers,
} from "./viditEngine";
import { doneStep, readyStep, rememberPlanStep, type PlanLogItem, type PlanStep } from "./planSteps";
import type { LayoutDoc, OptionId, ProjectBriefInput, StudioState, Underlay } from "./types";
import "./viditApp.css";

type Screen = "profile" | "requirements" | "studio";
type ViewId = "blueprint" | "2d" | "3d" | "render" | "slider" | "knowledge" | "settings";
type Units = PlanUnits;
type Theme = "dark" | "light";

type ViditSettings = {
  units: Units;
  names: boolean;
  areas: boolean;
  grid: boolean;
  quality: "fast" | "std" | "high";
  start: Exclude<ViewId, "slider" | "knowledge" | "settings">;
  intro: boolean;
};

const SETTINGS_KEY = "vidit-studio-settings";
const DEFAULT_SETTINGS: ViditSettings = { units: "ft", names: true, areas: true, grid: true, quality: "std", start: "blueprint", intro: true };
const VIEWS: Array<{ id: ViewId; name: string }> = [
  { id: "blueprint", name: "Blueprint" },
  { id: "2d", name: "2D" },
  { id: "3d", name: "3D" },
  { id: "render", name: "Render" },
  { id: "slider", name: "Slider" },
  { id: "knowledge", name: "Knowledge" },
  { id: "settings", name: "Settings" },
];
const SPACE_ICONS: Record<string, string> = {
  office: "M3 10h18M5 10v9M19 10v9M8 10V5h8v5",
  cowork: "M3 8h8v5H3zM13 8h8v5h-8zM5 13v5M9 13v5M15 13v5M19 13v5",
  training: "M4 5h16v9H4zM8 19l4-5 4 5",
  restaurant: "M7 3v7a2 2 0 0 0 4 0V3M9 12v9M17 3c-2 1-3 4-3 8h3M17 3v18",
  clinic: "M12 5v14M5 12h14",
  retail: "M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0",
};
const OPTION_IDS: OptionId[] = ["A", "B", "C"];
const EMPTY_PROFILE: StudioProfile = { name: "", company: "", email: "", mobile: "", role: "" };
const MARK = (
  <svg viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="#e8a44e" />
    <path d="M8 24V8h16v16h-6M8 17h7M18 8v5" fill="none" stroke="#101722" strokeWidth="2.4" strokeLinecap="square" />
  </svg>
);

function readTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  const saved = window.localStorage.getItem("reaim-theme");
  return saved === "light" || saved === "dark" ? saved : "dark";
}

function readSettings(): ViditSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || "{}") as Partial<ViditSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function download(name: string, content: Blob | string, type?: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function fileBase(name: string, option: string) {
  return `${(name.trim().replace(/[^\p{L}\p{N}]+/gu, "_") || "ViDiT")}_${option}`;
}

function Brand() {
  return (
    <div className="brand logo">
      {MARK}
      <div>
        ViDiT
        <span>Layout Studio</span>
      </div>
    </div>
  );
}

function PlanProgress({ log, note, detail }: { log: PlanLogItem[]; note: string; detail: string }) {
  return (
    <div className="plan-progress" role="status" aria-live="polite">
      <div className="plan-progress-head">
        <span className="plan-wait-mark" aria-hidden="true" />
        <div>
          <b>{note || "Planning the floor"}</b>
          <p>{detail || "Each step is reported here as the floor is planned."}</p>
        </div>
      </div>
      {log.length ? (
        <ol>
          {log.map((item) => (
            <li key={item.key} className={item.state}>
              <i />
              <span>
                <b>{item.title}</b>
                <small>{item.detail}</small>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

export function ViditStudio({
  project,
  knowledge = null,
  compliancePacks = null,
  initialDocument,
  initialUnderlay,
}: {
  project?: ProjectBriefInput;
  knowledge?: KnowledgeSnapshot | null;
  compliancePacks?: RulePack[] | null;
  initialDocument?: Partial<StudioState> | null;
  initialUnderlay?: Underlay | null;
}) {
  activateStudioCore(knowledge, compliancePacks);
  activateKnowledge(knowledge);

  const features = useViditFeatures();
  const show = (id: FeatureId) => featureShown(features, id);
  const on = (id: FeatureId) => featureOn(features, id);
  const intelHere = (page: IntelPageId) => intelOnPage(features, page);
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [settings, setSettings] = useState<ViditSettings>(readSettings);
  const [splash, setSplash] = useState(!project && readSettings().intro && featureOn(readViditFeatures(), "pref.intro"));
  const [screenPick, setScreenPick] = useState<Screen>(project ? "studio" : firstVisibleScreen(readViditFeatures(), "profile"));
  const [profile, setProfile] = useState<StudioProfile>(() => readProfile() ?? EMPTY_PROFILE);
  const [space, setSpace] = useState("office");
  const [units, setUnits] = useState<Units>(() => readSettings().units);
  const startArea = project ? project.area_sqft : 14000;
  const startDensity = project?.density_sqft || densitySqftOf("B");
  const startDims = dimsFromCarpet(startArea, "rect", topo("default_aspect") || 30 / 18);
  const [seatMin, seatMax] = seatRange();
  const [area, setArea] = useState(startArea);
  const [density, setDensity] = useState(startDensity);
  const [seats, setSeats] = useState(project?.seats || seatsFromEngine(startArea, startDensity, seatMin, seatMax));
  const [length, setLength] = useState(startDims.lengthFt.toFixed(2));
  const [width, setWidth] = useState(startDims.widthFt.toFixed(2));
  const [shape, setShape] = useState<FloorShapeId | "">("");
  const shapeRef = useRef(shape);
  const [file, setFile] = useState<File | null>(null);
  const [drawingPreview, setDrawingPreview] = useState({ src: "", note: "", error: "", widthM: 0, depthM: 0 });
  const previewAbort = useRef<AbortController | null>(null);
  const previewRelease = useRef<(() => void) | undefined>(undefined);
  const [over, setOver] = useState(false);
  const [openNote, setOpenNote] = useState("");
  const [userOpen, setUserOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [viewPick, setViewPick] = useState<ViewId>(() => firstVisibleView(readViditFeatures(), readSettings().start));
  const [status, setStatus] = useState("Concept layouts · Not construction drawings");
  const [busy, setBusy] = useState(false);
  const [planNote, setPlanNote] = useState("");
  const [planDetail, setPlanDetail] = useState("");
  const [planLog, setPlanLog] = useState<PlanLogItem[]>([]);
  const [planReady, setPlanReady] = useState<OptionId[]>([]);
  const [staleInputs, setStaleInputs] = useState(false);
  const [showSource, setShowSource] = useState(false);
  const [full, setFull] = useState(false);
  const [topView, setTopView] = useState(false);
  const [heroSvg, setHeroSvg] = useState("");
  const [hero3d, setHero3d] = useState("");
  const [sheetPrint, setSheetPrint] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLInputElement>(null);
  const sceneRef = useRef<SceneViewHandle>(null);
  const drawingRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const cam = useRef({ zoom: 1, x: 0, y: 0 });
  const camFrame = useRef(0);
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const planningRun = useRef<AbortController | null>(null);
  const areaDraft = useRef(false);
  const dimTouched = useRef({ len: false, wid: false });
  const history = useRef<string[]>([]);
  const histAt = useRef(-1);
  const applying = useRef(false);
  const variation = useRef(0);
  const [histUi, setHistUi] = useState({ undo: false, redo: false });

  const [state, setState] = useState<StudioState>(() => {
    const saved = initialDocument ?? (typeof window === "undefined" ? null : readCache(project?.id));
    const under = initialUnderlay ?? (typeof window === "undefined" ? null : readUnderlayCache(project?.id));
    const next = createStudioState(project, saved);
    if (under) next.under = under;
    next.building = next.building ?? studioBuilding(project?.city);
    return next;
  });
  const screen: Screen = project ? (featureShown(features, "page.studio") ? "studio" : firstVisibleScreen(features, "studio")) : firstVisibleScreen(features, screenPick);
  const setScreen = setScreenPick;
  const view = firstVisibleView(features, viewPick);
  const setView = setViewPick;
  const cur = firstVisibleOption(features, state.cur);
  const doc = state.opt[cur];

  const spec = spaceById(space);
  const areaSqft = units === "m" ? area * SQFT_PER_M2 : area;
  const densitySqft = units === "m" ? density * SQFT_PER_M2 : density;
  const holds = capacityOf(areaSqft, densitySqft);
  const overCap = seats > holds && holds > 0;
  const lengthFt = length ? Number(length) * (units === "m" ? 1 / 0.3048 : 1) : 0;
  const widthFt = width ? Number(width) * (units === "m" ? 1 / 0.3048 : 1) : 0;
  const launch = useMemo(
    () =>
      clampLaunch({
        name: state.meta.proj || spec.project,
        by: profile.name,
        areaSqft,
        seats,
        density: Math.round(densitySqft),
        space,
        lengthFt: lengthFt || undefined,
        widthFt: widthFt || undefined,
      }),
    [areaSqft, densitySqft, lengthFt, profile.name, seats, space, spec.project, state.meta.proj, widthFt],
  );
  const floor = floorFromLaunch(launch);
  const vacant = !doc.ents.length && !doc.shell;
  const page = view === "knowledge" || view === "settings";
  const needIntel =
    intelHere("knowledge") ||
    intelHere("blueprint") ||
    intelHere("2d") ||
    intelHere("3d") ||
    intelHere("render") ||
    intelHere("slider") ||
    intelHere("requirements") ||
    intelHere("options") ||
    intelHere("profile");
  const solid = view === "3d" || view === "render";
  const feasibility = checkLayoutFeasibility({
    areaSqft: state.under ? areaSqftOf(doc.W, doc.D) : areaSqft,
    seats,
    density: densitySqft,
    lengthFt: lengthFt || undefined,
    widthFt: widthFt || undefined,
    drawnWidthM: state.under ? doc.W : undefined,
    drawnDepthM: state.under ? doc.D : undefined,
    units,
  });
  const liveSvg = `<svg viewBox="0 0 100 100"><path fill="#1f4363" stroke="#e9f4fc" stroke-width="1.2" fill-rule="evenodd" d="${shapeOutline(shape, 96, 96)}"/></svg>`;

  const applyTheme = useCallback((next: Theme) => {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("reaim-theme", next);
  }, []);

  const persistSettings = (next: ViditSettings) => {
    setSettings(next);
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  };

  const remember = (next: StudioState) => {
    if (applying.current) return;
    const json = JSON.stringify({ state: slimState(next), meta: next.meta, brief: next.brief, cur: next.cur });
    if (history.current[histAt.current] === json) return;
    history.current = history.current.slice(0, histAt.current + 1);
    history.current.push(json);
    if (history.current.length > 100) history.current.shift();
    histAt.current = history.current.length - 1;
    setHistUi({ undo: histAt.current > 0, redo: false });
  };

  const commit = (next: StudioState, record = true) => {
    setState(next);
    writeCache(next, project?.id);
    if (project?.id) void saveRemoteStudio(project.id, next).catch(() => setStatus("The layout could not be saved to the project."));
    if (record) remember(next);
  };

  const restoreHistory = (delta: number) => {
    const at = histAt.current + delta;
    if (at < 0 || at >= history.current.length) return;
    applying.current = true;
    histAt.current = at;
    const saved = JSON.parse(history.current[at]) as { state: Partial<StudioState> };
    const next = createStudioState(project, { ...saved.state, under: state.under });
    setState(next);
    writeCache(next, project?.id);
    applying.current = false;
    setHistUi({ undo: at > 0, redo: at < history.current.length - 1 });
    setStatus(delta < 0 ? "Undone" : "Redone");
  };

  const applyCam = useCallback(() => {
    const host = hostRef.current;
    if (!host) return;
    const { zoom, x, y } = cam.current;
    host.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
  }, []);
  const queueCam = useCallback(() => {
    if (camFrame.current) return;
    camFrame.current = window.requestAnimationFrame(() => {
      camFrame.current = 0;
      applyCam();
    });
  }, [applyCam]);
  const resetCam = useCallback(() => {
    cam.current = { zoom: 1, x: 0, y: 0 };
    applyCam();
    sceneRef.current?.reset();
  }, [applyCam]);
  const zoomCam = useCallback((factor: number, origin?: { x: number; y: number }) => {
    const box = drawingRef.current?.getBoundingClientRect();
    const zoom = cam.current.zoom;
    const next = Math.min(6, Math.max(0.4, zoom * factor));
    if (origin && box) {
      const cx = origin.x - box.left - box.width / 2;
      const cy = origin.y - box.top - box.height / 2;
      const scale = next / zoom;
      cam.current.x = cx - (cx - cam.current.x) * scale;
      cam.current.y = cy - (cy - cam.current.y) * scale;
    }
    cam.current.zoom = next;
    queueCam();
  }, [queueCam]);

  const noteStep = (step: PlanStep) => {
    setPlanLog((log) => rememberPlanStep(log, step));
    setPlanNote(step.title);
    setPlanDetail(step.detail);
    setStatus(`${step.title}. ${step.detail}`);
  };

  const planLayouts = async (
    next: StudioState,
    source?: LayoutDoc | null,
    note = "Planning options A, B, and C",
    floorShape: FloorShapeId | string | null = shapeRef.current,
    advance = true,
  ) => {
    const control = new AbortController();
    planningRun.current?.abort();
    planningRun.current = control;
    setBusy(true);
    setPlanReady([]);
    setPlanNote(note);
    setPlanDetail("The studio will report each step as this floor is planned.");
    setStatus(note);
    if (advance) variation.current += 1;
    const opt = { ...next.opt };
    try {
      await generateStudioLayoutsAsync(
        next.brief,
        next,
        variation.current,
        source,
        ({ option, doc: planned, ready }) => {
          opt[option] = planned;
          setPlanReady(ready);
          setState((current) => ({ ...current, ...next, opt: { ...opt }, brief: next.brief, under: next.under }));
          noteStep(readyStep(option, optionGlance(planned).ws, planned.ents.filter(isRoom).length));
        },
        control.signal,
        knowledge,
        compliancePacks,
        floorShape,
        next.cur,
        noteStep,
      );
      if (control.signal.aborted) return null;
      const done = { ...next, opt };
      commit(done);
      setStaleInputs(false);
      noteStep(doneStep(3));
      setStatus("Options A, B, and C are ready.");
      return done;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return null;
      setStatus(error instanceof Error ? error.message : "The floor could not be planned.");
      return null;
    } finally {
      if (planningRun.current === control) {
        planningRun.current = null;
        setBusy(false);
        setPlanReady([]);
        setPlanNote("");
        setPlanDetail("");
        window.setTimeout(() => setPlanLog([]), 2400);
      }
    }
  };

  const feetOf = (value: string) => (value ? Number(value) * (units === "m" ? 1 / 0.3048 : 1) : 0);
  const showFeet = (value: number) => (blankMeasure(value) ? "" : String(Number((units === "m" ? value * 0.3048 : value).toFixed(2))));
  const densityDefaultFor = (id: string) => (id === "office" ? densitySqftOf("B") : spaceById(id).def[1]);
  const commitBlankArea = (nextLength = length, nextWidth = width) => {
    if (!(areaDraft.current || blankMeasure(areaSqft))) return;
    if (!nextLength || !nextWidth) return;
    if (!(dimTouched.current.len && dimTouched.current.wid)) return;
    applyFloor("width", { lengthFt: feetOf(nextLength), widthFt: feetOf(nextWidth) });
  };

  const showFile = (next: File | null) => {
    previewAbort.current?.abort();
    previewRelease.current?.();
    previewRelease.current = undefined;
    setFile(next);
    if (!next) {
      previewAbort.current = null;
      setDrawingPreview({ src: "", note: "", error: "", widthM: 0, depthM: 0 });
      return;
    }
    const control = new AbortController();
    previewAbort.current = control;
    const cad = Boolean(cadFormat(next.name, next.type));
    const noteOf = (stage: CadStage) => (cad ? CAD_STAGES[stage] : stage === "drawing" ? "Drawing the first page of the plan" : "Opening the file");
    setDrawingPreview({ src: "", note: noteOf("opening"), error: "", widthM: 0, depthM: 0 });
    void previewFloorPlan(next, {
      signal: control.signal,
      onStage: (stage) => {
        if (!control.signal.aborted) setDrawingPreview((current) => (current.src ? current : { ...current, note: noteOf(stage) }));
      },
    })
      .then((preview) => {
        if (control.signal.aborted) {
          preview.release?.();
          return;
        }
        previewRelease.current = preview.release;
        setDrawingPreview({
          src: preview.src,
          note: "",
          error: "",
          widthM: preview.suggestedWidth && preview.suggestedWidth >= 2 ? preview.suggestedWidth : 0,
          depthM: preview.suggestedDepth && preview.suggestedDepth >= 2 ? preview.suggestedDepth : 0,
        });
      })
      .catch((error) => {
        if (control.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setDrawingPreview({
          src: "",
          note: "",
          error: error instanceof Error ? error.message : "This drawing could not be opened.",
          widthM: 0,
          depthM: 0,
        });
      });
  };

  const generateFromInputs = async (sourceFile?: File | null) => {
    if (sourceFile) {
      previewAbort.current?.abort();
      setBusy(true);
      setPlanLog([]);
      setPlanNote("Reading the drawing and planning the floor");
      setPlanDetail(`Opening ${sourceFile.name} and converting the building before interiors are planned.`);
      setStatus("Reading the drawing and planning the floor");
      try {
        const next: StudioState = {
          ...state,
          building: state.building ?? studioBuilding(project?.city),
          meta: { proj: (state.meta.proj || spec.project).slice(0, 40), by: profile.name || state.meta.by },
        };
        const imported = await layoutsFromDrawing(sourceFile, densityDefaultFor(space), next, noteStep);
        const drawn = {
          ...next,
          brief: imported.brief,
          under: imported.under,
          opt: { A: imported.planDoc, B: imported.planDoc, C: imported.planDoc },
        };
        const drawingArea = areaSqftOf(imported.brief.W, imported.brief.D);
        setArea(units === "m" ? Number((drawingArea / SQFT_PER_M2).toFixed(1)) : drawingArea);
        setDensity(units === "m" ? Number((imported.brief.density / SQFT_PER_M2).toFixed(1)) : imported.brief.density);
        setSeats(imported.brief.ws);
        setLength(showFeet(imported.brief.W / 0.3048));
        setWidth(showFeet(imported.brief.D / 0.3048));
        setShape("");
        shapeRef.current = "";
        setStatus("Planning layouts from the uploaded drawing.");
        setView(firstVisibleView(features, settings.start));
        setShowSource(false);
        commit(drawn, false);
        setScreen(featureShown(features, "page.studio") ? "studio" : firstVisibleScreen(features, "studio"));
        const done = await planLayouts(drawn, imported.planDoc, "Planning the uploaded floor", null);
        if (!done) {
          commit(drawn, false);
          return false;
        }
        setStatus("Layouts were planned from the uploaded drawing.");
        resetCam();
        return true;
      } catch (error) {
        setBusy(false);
        setPlanNote("");
        setPlanDetail("");
        setPlanLog([]);
        setStatus(error instanceof Error ? error.message : "The drawing could not be planned.");
        showFile(sourceFile);
        return false;
      }
    }
    const filled =
      blankMeasure(areaSqft) && length && width
        ? syncFloorInputs(
            { areaSqft, lengthFt: feetOf(length), widthFt: feetOf(width), density: densitySqft, seats, shape },
            "width",
            { widthFt: feetOf(width) },
            { aspect: topo("default_aspect") || 30 / 18, densityDefault: densityDefaultFor(space), seatMin, seatMax },
          )
        : null;
    if (filled) {
      setArea(units === "m" ? Number((filled.areaSqft / SQFT_PER_M2).toFixed(1)) : Math.round(filled.areaSqft));
      setDensity(units === "m" ? Number((filled.density / SQFT_PER_M2).toFixed(1)) : Math.round(filled.density));
      setSeats(filled.seats);
    }
    const report = checkLayoutFeasibility({
      areaSqft: filled?.areaSqft ?? areaSqft,
      seats: filled?.seats ?? seats,
      density: filled?.density ?? densitySqft,
      lengthFt: filled?.lengthFt ?? (lengthFt || undefined),
      widthFt: filled?.widthFt ?? (widthFt || undefined),
      units,
    });
    if (!report.ok) {
      setStatus(report.errors[0]);
      return false;
    }
    const brief = briefFromInputs(
      filled
        ? clampLaunch({ ...launch, areaSqft: filled.areaSqft, seats: filled.seats, density: Math.round(filled.density), lengthFt: filled.lengthFt, widthFt: filled.widthFt })
        : launch,
    );
    const planNote = report.warnings[0] ? `${report.warnings[0]} Planning options A, B, and C.` : "Planning options A, B, and C";
    setBusy(true);
    setPlanLog([]);
    setPlanNote(planNote);
    setPlanDetail("Checking the brief, then planning Efficient, Balanced, and Premium.");
    setStatus(planNote);
    try {
      const next: StudioState = {
        ...state,
        brief,
        under: null,
        building: state.building ?? studioBuilding(project?.city),
        meta: { proj: (state.meta.proj || spec.project).slice(0, 40), by: profile.name || state.meta.by },
      };
      const done = await planLayouts(next, null, "Planning options A, B, and C", shapeRef.current || null);
      if (!done) return false;
      setStatus("Options A, B, and C are ready.");
      setView(firstVisibleView(features, settings.start));
      setShowSource(false);
      resetCam();
      setScreen(featureShown(features, "page.studio") ? "studio" : firstVisibleScreen(features, "studio"));
      return true;
    } catch (error) {
      setBusy(false);
      setPlanNote("");
      setPlanDetail("");
      setPlanLog([]);
      setStatus(error instanceof Error ? error.message : "The floor could not be planned.");
      return false;
    }
  };

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    warmCadReader();
    warmPlanWorkers();
  }, []);

  useEffect(() => {
    return () => {
      previewAbort.current?.abort();
      previewRelease.current?.();
    };
  }, []);

  useEffect(() => {
    if (!splash) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setSplash(false), reduce ? 700 : 1800);
    return () => window.clearTimeout(timer);
  }, [splash]);

  useEffect(() => {
    const control = new AbortController();
    const timer = window.setTimeout(() => {
      const brief = briefFromInputs({ areaSqft: 14000, seats: 130, density: 100 });
      void previewStudioLayoutAsync(brief, { look: state.look, rates: {}, building: studioBuilding() }, control.signal, knowledge, compliancePacks)
        .then((layout) => {
          if (control.signal.aborted) return;
          setHeroSvg(planSvg(layout, state.look, undefined, units));
          window.setTimeout(() => {
            if (control.signal.aborted) return;
            void import("./sceneGraph")
              .then(({ captureTopView }) => {
                if (!control.signal.aborted) setHero3d(captureTopView(layout, state.look, "3d", 640, 420));
              })
              .catch(() => setHero3d(""));
          }, 20);
        })
        .catch(() => {
          if (!control.signal.aborted) {
            setHeroSvg("");
            setHero3d("");
          }
        });
    }, 40);
    return () => {
      control.abort();
      window.clearTimeout(timer);
    };
  }, [compliancePacks, knowledge, state.look, units]);

  useEffect(() => {
    if (!userOpen && !exportOpen) return;
    const close = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest(".menu")) {
        setUserOpen(false);
        setExportOpen(false);
      }
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [exportOpen, userOpen]);

  useEffect(() => {
    applyCam();
  }, [applyCam, screen, view, cur, state.look, state.opt]);

  useEffect(() => {
    const node = drawingRef.current;
    if (!node || screen !== "studio") return;
    const onWheel = (event: WheelEvent) => {
      if (page || showSource || solid) return;
      event.preventDefault();
      zoomCam(event.deltaY > 0 ? 0.92 : 1.08, { x: event.clientX, y: event.clientY });
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [page, screen, showSource, solid, view, zoomCam]);

  useEffect(() => {
    if (!project || !vacant) return;
    const timer = window.setTimeout(() => {
      void generateFromInputs();
    }, 80);
    return () => window.clearTimeout(timer);
    // Project studio opens on a generated floor from the project brief.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (screen !== "studio") return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !/INPUT|SELECT|TEXTAREA/.test((event.target as HTMLElement).tagName)) {
        const key = event.key.toLowerCase();
        const delta = key === "z" ? (event.shiftKey ? 1 : -1) : key === "y" ? 1 : 0;
        if (delta && featureOn(features, "keys.undo")) {
          event.preventDefault();
          restoreHistory(delta);
        }
        return;
      }
      if (event.key === "Escape") {
        if (!featureOn(features, "keys.escape")) return;
        setExportOpen(false);
        setUserOpen(false);
        if (full) setFull(false);
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || /INPUT|SELECT|TEXTAREA/.test((event.target as HTMLElement).tagName)) return;
      const key = event.key.toLowerCase();
      if ("1234567".includes(key) && featureOn(features, "keys.views")) {
        const next = VIEWS.filter((item) => featureShown(features, VIEW_FEATURE[item.id]))[Number(key) - 1];
        if (next) setView(next.id);
      } else if ("abc".includes(key) && featureOn(features, "keys.options")) {
        const option = key.toUpperCase() as OptionId;
        if (featureShown(features, OPTION_FEATURE[option])) commit({ ...state, cur: option }, false);
      } else if ((key === "+" || key === "=") && featureOn(features, "keys.zoom")) zoomCam(1.3);
      else if (key === "-" && featureOn(features, "keys.zoom")) zoomCam(1 / 1.3);
      else if (key === "0" && featureOn(features, "keys.zoom")) resetCam();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const openProjectFile = async (picked: File) => {
    try {
      const parsed = parseProjectFile(await picked.text());
      const next = createStudioState(project, parsed);
      if (parsed.under) next.under = parsed.under;
      commit(next);
      setScreen("studio");
      setStatus(`${picked.name} opened`);
    } catch (error) {
      const message = error instanceof Error ? error.message : `${picked.name} is not a ViDiT project file.`;
      setOpenNote(message);
      setStatus(message);
    }
  };

  const switchUnits = (next: Units) => {
    if (units === next) return;
    if (next === "m") {
      setArea(Number((area / SQFT_PER_M2).toFixed(1)));
      setDensity(Number((density / SQFT_PER_M2).toFixed(1)));
      if (length) setLength(String(Number((Number(length) * 0.3048).toFixed(1))));
      if (width) setWidth(String(Number((Number(width) * 0.3048).toFixed(1))));
    } else {
      setArea(Number((area * SQFT_PER_M2).toFixed(0)));
      setDensity(Number((density * SQFT_PER_M2).toFixed(0)));
      if (length) setLength(String(Number((Number(length) / 0.3048).toFixed(1))));
      if (width) setWidth(String(Number((Number(width) / 0.3048).toFixed(1))));
    }
    setUnits(next);
    persistSettings({ ...settings, units: next });
  };

  const reportFeasibility = (next: { areaSqft: number; seats: number; density: number; lengthFt?: number; widthFt?: number } = { areaSqft, seats, density: densitySqft, lengthFt, widthFt }) => {
    const report = checkLayoutFeasibility({
      areaSqft: state.under ? areaSqftOf(doc.W, doc.D) : next.areaSqft,
      seats: next.seats,
      density: next.density,
      lengthFt: next.lengthFt || undefined,
      widthFt: next.widthFt || undefined,
      drawnWidthM: state.under ? doc.W : undefined,
      drawnDepthM: state.under ? doc.D : undefined,
      units,
    });
    const summary = feasibilitySummary(report);
    if (summary) setStatus(summary);
    else if (screen === "studio") setStatus("Inputs updated. Click Generate Layouts to plan the floor.");
    return report;
  };

  const applyFloor = (
    source: FloorSyncSource,
    patch: Partial<{ areaSqft: number; lengthFt: number; widthFt: number; density: number; seats: number; shape: string }> = {},
    spaceId = space,
  ) => {
    const next = syncFloorInputs(
      { areaSqft, lengthFt: feetOf(length), widthFt: feetOf(width), density: densitySqft, seats, shape },
      source,
      patch,
      { aspect: topo("default_aspect") || 30 / 18, densityDefault: densityDefaultFor(spaceId), seatMin, seatMax },
    );
    const nextShape = chosenShape(next.shape);
    setShape(nextShape);
    shapeRef.current = nextShape;
    if (nextShape) window.localStorage.setItem("vidit-studio-shape", nextShape);
    else window.localStorage.removeItem("vidit-studio-shape");
    setArea(blankMeasure(next.areaSqft) ? 0 : units === "m" ? Number((next.areaSqft / SQFT_PER_M2).toFixed(1)) : Number(next.areaSqft.toFixed(next.areaSqft >= 100 ? 0 : 1)));
    setDensity(units === "m" ? Number((next.density / SQFT_PER_M2).toFixed(1)) : Math.round(next.density));
    setSeats(next.seats);
    setLength(showFeet(next.lengthFt));
    setWidth(showFeet(next.widthFt));
    areaDraft.current = blankMeasure(next.areaSqft);
    if (!areaDraft.current) dimTouched.current = { len: false, wid: false };
    if (screen === "studio") setStaleInputs(true);
    reportFeasibility({ areaSqft: next.areaSqft, seats: next.seats, density: next.density, lengthFt: next.lengthFt, widthFt: next.widthFt });
  };

  const pickSpace = (id: string) => {
    const next = spaceById(id);
    setSpace(id);
    if (state.under) applyFloor("density", { density: densityDefaultFor(id) }, id);
    else applyFloor("area", { areaSqft }, id);
    setState((current) => ({ ...current, meta: { ...current.meta, proj: next.project } }));
  };

  const generateNextLayouts = () => {
    const report = reportFeasibility();
    if (!report.ok) return;
    setPlanLog([]);
    if (state.under) {
      const source = state.opt[cur];
      void planLayouts(
        { ...state, brief: { ...state.brief, W: source.W, D: source.D, ws: clampStudioNumber(seats, "ws"), density: clampStudioNumber(densitySqft, "density"), typed: true } },
        source,
        report.warnings[0] ? `${report.warnings[0]} Planning the next three architect layouts.` : "Planning the next three architect layouts",
        null,
      );
      return;
    }
    const brief = briefFromInputs(launch);
    const floorShape = shapeRef.current || null;
    const source = boxShape(floorShape || "") ? null : shapedFloor(brief, floorShape);
    void planLayouts(
      { ...state, brief },
      source,
      report.warnings[0] ? `${report.warnings[0]} Planning the next three architect layouts.` : "Planning the next three architect layouts",
      floorShape,
    );
  };

  const updateInputs = (patch: { areaSqft?: number; seats?: number; density?: number; lengthFt?: number; widthFt?: number; name?: string; by?: string }) => {
    const nextLaunch = clampLaunch({
      ...launch,
      areaSqft: patch.areaSqft ?? areaSqft,
      seats: patch.seats ?? seats,
      density: patch.density ?? Math.round(densitySqft),
      lengthFt: patch.lengthFt ?? launch.lengthFt,
      widthFt: patch.widthFt ?? launch.widthFt,
      name: patch.name ?? state.meta.proj,
      by: patch.by ?? state.meta.by,
    });
    const brief = briefFromInputs(nextLaunch);
    const next = {
      ...state,
      brief,
      meta: { proj: (patch.name ?? state.meta.proj).slice(0, 40), by: patch.by ?? state.meta.by },
    };
    setArea(units === "m" ? Number((nextLaunch.areaSqft / SQFT_PER_M2).toFixed(1)) : nextLaunch.areaSqft);
    setSeats(nextLaunch.seats);
    setDensity(units === "m" ? Number((nextLaunch.density / SQFT_PER_M2).toFixed(1)) : nextLaunch.density);
    setState(next);
    if (patch.name != null || patch.by != null) {
      commit(next);
      return;
    }
    setStaleInputs(true);
    reportFeasibility({ areaSqft: nextLaunch.areaSqft, seats: nextLaunch.seats, density: nextLaunch.density, lengthFt: nextLaunch.lengthFt, widthFt: nextLaunch.widthFt });
  };

  const svgForView = (layout: LayoutDoc) => (view === "2d" ? planSvg(layout, state.look, undefined, units) : sheetSvg(layout, state.look, state.meta, cur, false, undefined, units));
  const glances = useMemo(
    () => Object.fromEntries(OPTION_IDS.map((option) => [option, optionGlance(state.opt[option])])) as Record<OptionId, ReturnType<typeof optionGlance>>,
    [state.opt],
  );
  const summaries = useMemo(
    () =>
      firstVisibleView(features, viewPick) === "knowledge" || needIntel
        ? (Object.fromEntries(OPTION_IDS.map((option) => [option, optionSummary(state.opt[option], state.look, state.rates, state.brief.budget)])) as Record<
            OptionId,
            ReturnType<typeof optionSummary>
          >)
        : null,
    [features, needIntel, state.brief.budget, state.look, state.opt, state.rates, viewPick],
  );
  const currentSummary = summaries?.[cur];

  const exportCurrent = async (kind: "png" | "print" | "dxf" | "svg") => {
    setExportOpen(false);
    const name = fileBase(state.meta.proj, VIDIT_OPTIONS[cur].name);
    if (kind === "dxf") {
      download(`${name}.dxf`, planDxf(doc), "application/dxf");
      setStatus(`${name}.dxf downloaded`);
      return;
    }
    const svg = view === "2d" ? planSvg(doc, state.look, undefined, units) : sheetSvg(doc, state.look, state.meta, cur, false, undefined, units);
    if (kind === "svg") {
      download(`${name}.svg`, svg, "image/svg+xml");
      setStatus(`${name}.svg downloaded`);
      return;
    }
    if (kind === "print") {
      setSheetPrint(svg);
      window.setTimeout(() => window.print(), 50);
      return;
    }
    try {
      const png = await svgPng(svg, 3000, Math.round(3000 * ((doc.D + 6) / (doc.W + 6))));
      download(`${name}.png`, png, "image/png");
      setStatus(`${name}.png downloaded`);
    } catch {
      setStatus("The PNG could not be created. Try SVG instead.");
    }
  };

  const accountFeature: FeatureId = screen === "studio" ? "studio.account" : screen === "requirements" ? "req.account" : "profile.account";
  const profileCard = show(accountFeature) ? (
    <div className="menu user">
      <button className="avatar" type="button" aria-haspopup="true" aria-expanded={userOpen} aria-label="Your profile" disabled={!on(accountFeature)} onClick={() => setUserOpen((open) => !open)}>
        {(profile.name || "V").slice(0, 1).toUpperCase()}
      </button>
      {userOpen ? (
        <div className="user-card">
          <div className="who">
            <i>{(profile.name || "V").slice(0, 1).toUpperCase()}</i>
            <span>
              <b>{profile.name || "No profile yet"}</b>
              {profile.role}
            </span>
          </div>
          <dl>
            {profile.company ? (
              <div>
                <dt>Company</dt>
                <dd>{profile.company}</dd>
              </div>
            ) : null}
            {profile.email ? (
              <div>
                <dt>Email</dt>
                <dd>{profile.email}</dd>
              </div>
            ) : null}
          </dl>
          <button type="button" className="ghost" disabled={!on(accountFeature) || !show("page.profile")} onClick={() => { setScreen("profile"); setUserOpen(false); }}>
            Edit profile
          </button>
        </div>
      ) : null}
    </div>
  ) : null;

  return (
    <div className="vidit-app" data-theme={theme}>
      {splash && show("pref.intro") ? (
        <dialog id="intro" open aria-label="ViDiT Layout Studio">
          <div id="splash" onClick={() => setSplash(false)}>
            <svg className="fmark" width="64" height="64" viewBox="0 0 32 32" aria-hidden="true">
              <rect width="32" height="32" rx="8" fill="#e8a44e" />
              <path d="M8 24V8h16v16h-6M8 17h7M18 8v5" fill="none" stroke="#101722" strokeWidth="2.4" strokeLinecap="square" />
            </svg>
            <div className="in-name">ViDiT</div>
            <div className="in-sub">Layout Studio</div>
          </div>
        </dialog>
      ) : null}

      {screen !== "studio" && (show("profile.header") || show("req.header") || show("profile.steps") || show("profile.theme") || show("req.theme")) ? (
        <header className="top" id="top">
          {show(screen === "profile" ? "profile.header" : "req.header") ? <Brand /> : <span />}
          <div className="steps">
            {show("profile.steps") ? (
              <>
                <span id="stepProfile" className={screen === "profile" ? "on" : ""}>
                  Profile
                </span>
                <i />
                <span id="stepInputs" className={screen === "requirements" ? "on" : ""}>
                  Requirements
                </span>
                <i />
                <span>Studio</span>
              </>
            ) : null}
            {show(screen === "profile" ? "profile.theme" : "req.theme") ? (
              <button className="theme ghost" type="button" style={{ padding: "5px 11px", marginLeft: 8 }} title="Switch appearance" disabled={!on(screen === "profile" ? "profile.theme" : "req.theme")} onClick={() => applyTheme(theme === "dark" ? "light" : "dark")}>
                {theme === "dark" ? "Light" : "Dark"}
              </button>
            ) : null}
            {screen !== "profile" ? profileCard : null}
          </div>
        </header>
      ) : null}

      {screen === "profile" && show("page.profile") ? (
        <section className="screen" id="profile">
          <div className="split">
            <div className="intro-copy">
              {show("profile.copy") ? (
                <>
                  <h1>
                    Transform
                    <br />
                    your space.
                  </h1>
                  <p>
                    <b>ViDiT Layout Studio</b> plans offices, co-working spaces, training centres, restaurants, clinics and stores. Enter your area and capacity to get three furnished layouts, drawn to scale.
                  </p>
                </>
              ) : null}
              <div className="about">
                {show("profile.hero") ? (
                <div
                  className={`visual${hero3d ? " to3d" : ""}`}
                  id="hero"
                  aria-hidden="true"
                  onPointerMove={(event) => {
                    const box = event.currentTarget.getBoundingClientRect();
                    event.currentTarget.style.setProperty("--cut", `${Math.max(0, Math.min(100, ((event.clientX - box.left) / box.width) * 100))}%`);
                  }}
                  onPointerLeave={(event) => {
                    event.currentTarget.style.setProperty("--cut", "50%");
                  }}
                >
                  {hero3d ? (
                    <>
                      <div className="flat" dangerouslySetInnerHTML={{ __html: heroSvg || `<svg viewBox="0 0 160 100"><rect width="160" height="100" fill="#15304a"/></svg>` }} />
                      <img className="hero-3d" alt="" src={hero3d} />
                    </>
                  ) : (
                    <span
                      style={{ display: "contents" }}
                      dangerouslySetInnerHTML={{
                        __html: heroSvg
                          ? `${heroSvg}${heroSvg.replace("<svg", `<svg style="clip-path:inset(0 0 0 var(--cut))"`)}`
                          : `<svg viewBox="0 0 160 100"><rect width="160" height="100" fill="#15304a"/></svg>`,
                      }}
                    />
                  )}
                </div>
                ) : null}
                {show("profile.legend") ? (
                <ul>
                  <li>
                    <i style={{ background: "#84b9a6" }}>A</i>
                    <b>Efficient</b>
                  </li>
                  <li>
                    <i style={{ background: "#e8a44e" }}>B</i>
                    <b>Balanced</b>
                  </li>
                  <li>
                    <i style={{ background: "#83b3d4" }}>C</i>
                    <b>Premium</b>
                  </li>
                </ul>
                ) : null}
              </div>
              {show("profile.viewsLine") ? <p className="views-line">View each one as a blueprint, 2D plan or 3D model. Export to PDF, PNG or CAD.</p> : null}
              {currentSummary && intelHere("profile") ? <ViditIntelReport summary={currentSummary} features={features} page="profile" compact /> : null}
            </div>
            {show("profile.form") ? (
            <form
              id="profileForm"
              className="card"
              onSubmit={(event) => {
                event.preventDefault();
                if (!on("profile.form") || !on("profile.continue")) return;
                writeProfile(profile);
                setScreen(show("page.requirements") ? "requirements" : "studio");
              }}
            >
              <h2>Get started</h2>
              <p>Tell us a little about yourself.</p>
              {show("profile.name") ? (
              <label className="field">
                Name
                <input id="name" required={on("profile.name")} disabled={!on("profile.name")} autoComplete="name" placeholder="Full name" value={profile.name} onChange={(event) => setProfile({ ...profile, name: event.target.value })} />
              </label>
              ) : null}
              {show("profile.company") ? (
              <label className="field">
                Company name
                <input id="company" required={on("profile.company")} disabled={!on("profile.company")} autoComplete="organization" placeholder="Company name" value={profile.company} onChange={(event) => setProfile({ ...profile, company: event.target.value })} />
              </label>
              ) : null}
              {show("profile.email") ? (
              <label className="field">
                Email ID
                <input id="email" required={on("profile.email")} disabled={!on("profile.email")} type="email" autoComplete="email" placeholder="you@company.com" value={profile.email} onChange={(event) => setProfile({ ...profile, email: event.target.value })} />
              </label>
              ) : null}
              {show("profile.mobile") ? (
              <label className="field">
                Mobile number
                <input id="mobile" required={on("profile.mobile")} disabled={!on("profile.mobile")} type="tel" autoComplete="tel" placeholder="Mobile number" value={profile.mobile} onChange={(event) => setProfile({ ...profile, mobile: event.target.value })} />
              </label>
              ) : null}
              {show("profile.role") ? (
              <label className="field">
                I am a
                <select required={on("profile.role")} disabled={!on("profile.role")} id="role" value={profile.role} onChange={(event) => setProfile({ ...profile, role: event.target.value })}>
                  <option value="">Select your role</option>
                  {PROFILE_ROLES.map((role) => (
                    <option key={role}>{role}</option>
                  ))}
                </select>
              </label>
              ) : null}
              {show("profile.continue") ? <button className="primary wide" disabled={!on("profile.continue") || !on("profile.form")}>Continue</button> : null}
              <div className="resume">
                {show("profile.resume") && readCache() && !createStudioState(undefined, readCache()).opt.B.ents.length ? null : show("profile.resume") && readCache() ? (
                  <button
                    type="button"
                    className="link"
                    id="continue"
                    disabled={!on("profile.resume")}
                    onClick={() => {
                      const saved = readCache();
                      if (!saved) return;
                      const next = createStudioState(undefined, saved);
                      const under = readUnderlayCache();
                      if (under) next.under = under;
                      setState(next);
                      setScreen("studio");
                    }}
                  >
                    Continue last studio
                  </button>
                ) : null}
                {show("profile.open") ? (
                <button type="button" className="link openProject" disabled={!on("profile.open")} onClick={() => openRef.current?.click()}>
                  Open a saved project
                </button>
                ) : null}
              </div>
              <div className="note" id="openNote" role="alert" hidden={!openNote}>
                {openNote}
              </div>
              <small>Your details stay in this browser.</small>
            </form>
            ) : show("profile.continue") ? (
              <button className="primary wide" type="button" disabled={!on("profile.continue")} onClick={() => setScreen(show("page.requirements") ? "requirements" : "studio")}>
                Continue
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {screen === "requirements" && show("page.requirements") ? (
        <section className="screen" id="requirements">
          {show("req.header") ? (
          <div className="plan-head">
            <h2>
              Plan your space
              <i className="dim" aria-hidden="true" />
            </h2>
            <p>Pick a space type and enter the brief. Create Layouts plans the floor after the numbers are checked. You can change everything later in the studio.</p>
          </div>
          ) : null}
          {show("req.types") ? (
          <div className="types" id="types" role="radiogroup" aria-label="Space type">
            {SPACE_TYPES.map((item) => (
              <button key={item.id} type="button" role="radio" aria-checked={space === item.id} disabled={!on("req.types")} onClick={() => pickSpace(item.id)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={SPACE_ICONS[item.id]} />
                </svg>
                {item.name}
              </button>
            ))}
          </div>
          ) : null}
          <div className="req">
            <form
              className="card"
              id="inputForm"
              onSubmit={(event) => {
                event.preventDefault();
                writeProfile(profile);
                void generateFromInputs(file);
              }}
            >
              <div className={`nums${file ? " from-drawing" : ""}`}>
                {show("req.area") ? (
                <label className="num" htmlFor="area">
                  <svg viewBox="0 0 24 24">
                    <path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6" />
                  </svg>
                  <span className="with-units">
                    <span>
                      <b>Carpet area</b>
                      Usable floor inside the walls
                    </span>
                    {show("req.units") ? (
                    <span className="units" role="group" aria-label="Area unit">
                      <button type="button" data-u="ft" aria-pressed={units === "ft"} disabled={Boolean(file) || !on("req.units")} onClick={() => switchUnits("ft")}>
                        sq ft
                      </button>
                      <button type="button" data-u="m" aria-pressed={units === "m"} disabled={Boolean(file) || !on("req.units")} onClick={() => switchUnits("m")}>
                        sq m
                      </button>
                    </span>
                    ) : null}
                  </span>
                  <span className="unit">
                    <input type="number" min={units === "m" ? 10 : 100} max={1000000} step="any" inputMode="decimal" id="area" required={!file && !(length && width) && on("req.area")} disabled={Boolean(file) || !on("req.area")} value={area || ""} onChange={(event) => applyFloor("area", { areaSqft: event.target.value === "" ? 0 : Number(event.target.value) * (units === "m" ? SQFT_PER_M2 : 1) })} />
                    <em className="u">{units === "m" ? "sq m" : "sq ft"}</em>
                  </span>
                </label>
                ) : null}
                {show("req.size") ? (
                <div className="num two-in">
                  <svg viewBox="0 0 24 24">
                    <path d="M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v4" />
                  </svg>
                  <span>
                    <b>
                      Length × width
                    </b>
                    Follows the carpet area, or fills it when the area is blank
                  </span>
                  <span className="lw">
                    <span className="unit">
                      <input
                        type="number"
                        min={1}
                        max={5000}
                        step="any"
                        inputMode="decimal"
                        id="len"
                        aria-label="Length"
                        disabled={Boolean(file) || !on("req.size")}
                        value={length}
                        onChange={(event) => {
                          const next = event.target.value;
                          setLength(next);
                          if (areaDraft.current || blankMeasure(areaSqft)) {
                            dimTouched.current.len = true;
                            return;
                          }
                          applyFloor("length", { lengthFt: next ? Number(next) * (units === "m" ? 1 / 0.3048 : 1) : 0 });
                        }}
                        onBlur={() => commitBlankArea()}
                      />
                      <em className="ul">{units === "m" ? "m" : "ft"}</em>
                    </span>
                    <i>×</i>
                    <span className="unit">
                      <input
                        type="number"
                        min={1}
                        max={5000}
                        step="any"
                        inputMode="decimal"
                        id="wid"
                        aria-label="Width"
                        disabled={Boolean(file) || !on("req.size")}
                        value={width}
                        onChange={(event) => {
                          const next = event.target.value;
                          setWidth(next);
                          if (areaDraft.current || blankMeasure(areaSqft)) {
                            dimTouched.current.wid = true;
                            return;
                          }
                          applyFloor("width", { widthFt: next ? Number(next) * (units === "m" ? 1 / 0.3048 : 1) : 0 });
                        }}
                        onBlur={() => commitBlankArea()}
                      />
                      <em className="ul">{units === "m" ? "m" : "ft"}</em>
                    </span>
                  </span>
                </div>
                ) : null}
                {show("req.density") ? (
                <label className="num" htmlFor="density">
                  <svg viewBox="0 0 24 24">
                    <circle cx="12" cy="8" r="3.2" />
                    <path d="M5.5 20c.6-4 3-6 6.5-6s5.9 2 6.5 6" />
                  </svg>
                  <span>
                    <b>Density</b>
                    <span id="densHelp">{spec.dens}</span>
                  </span>
                  <span className="unit">
                    <input type="number" min={1} step="any" inputMode="decimal" id="density" required={!file && on("req.density")} disabled={Boolean(file) || !on("req.density")} value={density || ""} onChange={(event) => applyFloor("density", { density: event.target.value === "" ? 0 : Number(event.target.value) * (units === "m" ? SQFT_PER_M2 : 1) })} />
                    <em className="u">{units === "m" ? "sq m" : "sq ft"}</em>
                  </span>
                </label>
                ) : null}
                {show("req.seats") ? (
                <label className="num" htmlFor="seats">
                  <svg viewBox="0 0 24 24">
                    <path id="unitIcon" d={SPACE_ICONS[space]} />
                  </svg>
                  <span>
                    <b id="unitField">{spec.field}</b>
                    <span id="unitHelp">{spec.help}</span>
                  </span>
                  <span className="unit">
                    <input type="number" min={1} max={5000} step={1} inputMode="numeric" id="seats" required={!file && on("req.seats")} disabled={Boolean(file) || !on("req.seats")} value={seats || ""} onChange={(event) => applyFloor("seats", { seats: event.target.value === "" ? 0 : Number(event.target.value) })} />
                    <em id="unitEm">{spec.unit}</em>
                  </span>
                </label>
                ) : null}
                {show("req.shape") ? (
                <label className="num" htmlFor="r_shape">
                  <i className="shape-ic" dangerouslySetInnerHTML={{ __html: shapeIconSvg(shape) }} />
                  <span>
                    <b>
                      Floor shape <small>(Optional)</small>
                    </b>
                    Outline of your floor
                  </span>
                  <select id="r_shape" className="shapes" disabled={Boolean(file) || !on("req.shape")} value={file ? "" : shape} onChange={(event) => applyFloor("shape", { shape: chosenShape(event.target.value) })}>
                    <option value="">Select floor shape</option>
                    {FLOOR_SHAPE_IDS.map((id) => (
                      <option key={id} value={id}>
                        {FLOOR_SHAPES[id].name}
                      </option>
                    ))}
                  </select>
                </label>
                ) : null}
              </div>
              {show("req.upload") ? (
              <div
                className={`upload${over ? " over" : ""}`}
                id="dropzone"
                onDragOver={(event) => {
                  event.preventDefault();
                  if (on("req.upload")) setOver(true);
                }}
                onDragLeave={() => setOver(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setOver(false);
                  if (!on("req.upload")) return;
                  const next = event.dataTransfer.files[0];
                  if (next) showFile(next);
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M12 16V3m-5 5 5-5 5 5M3 15v5h18v-5" />
                </svg>
                <div className="file-copy">
                  <b id="fileName">{file ? file.name : "Upload drawings / plans"}</b>
                  <p>{file ? "This drawing will be read and planned as three layouts." : "Optional. PDF, image, DWG or DXF"}</p>
                </div>
                {file && show("req.remove") ? (
                  <button type="button" className="ghost" id="removeFile" disabled={!on("req.remove")} onClick={() => showFile(null)}>
                    Remove
                  </button>
                ) : null}
                {show("req.browse") ? (
                <button type="button" id="choose" disabled={!on("req.browse") || !on("req.upload")} onClick={() => fileRef.current?.click()}>
                  Browse files
                </button>
                ) : null}
                <input ref={fileRef} type="file" id="file" hidden accept=".dwg,.pdf,.dxf,.svg,.png,.jpg,.jpeg,.webp" onChange={(event) => showFile(event.target.files?.[0] ?? null)} />
              </div>
              ) : null}
              {file ? (
                <div className="note" id="fileNote" role="status">
                  The drawing is the priority. Floor shape, carpet area, length, width, density and capacity are not used.
                </div>
              ) : null}
              {busy && show("req.progress") ? <PlanProgress log={planLog} note={planNote} detail={planDetail} /> : null}
              {!busy && status && status !== "Concept layouts · Not construction drawings" ? (
                <div className="note" id="reqStatus" role="status">
                  {status}
                </div>
              ) : null}
              <div className="actions">
                {show("req.back") ? (
                <button type="button" className="ghost" id="backProfile" disabled={!on("req.back") || !show("page.profile")} onClick={() => setScreen("profile")}>
                  Back
                </button>
                ) : null}
                {show("req.create") ? (
                <button className="primary" disabled={busy || !on("req.create")}>
                  {busy ? (
                    <>
                      <span className="btn-spin" aria-hidden="true" />
                      Planning…
                    </>
                  ) : (
                    "Create Layouts"
                  )}
                </button>
                ) : null}
              </div>
            </form>
            {show("req.preview") ? (
            <aside className={`live${overCap || !feasibility.ok ? " over" : ""}${liveSvg ? "" : " sample"}${busy ? " planning" : ""}${file ? " has-drawing" : ""}`}>
              <div className="live-head">
                <b id="liveTitle">{file ? "Uploaded drawing" : liveSvg ? "Your floor" : "Sample floor"}</b>
                <span id="liveSize">
                  {file
                    ? drawingPreview.widthM && drawingPreview.depthM
                      ? formatPlanSpan(drawingPreview.widthM, drawingPreview.depthM, units)
                      : drawingPreview.src
                        ? "Drawing preview"
                        : drawingPreview.error
                          ? "Could not open"
                          : drawingPreview.note || "Opening drawing"
                    : formatPlanSpan(floor.width, floor.depth, units)}
                </span>
              </div>
              <div id="livePlan" aria-hidden="true">
                {file ? (
                  drawingPreview.src ? (
                    // The preview is a local object URL or a data URL from the selected file.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={drawingPreview.src} alt="" />
                  ) : (
                    <div className={drawingPreview.error ? "live-preview-note" : "live-preview-wait"}>
                      {drawingPreview.error ? null : <span className="plan-wait-mark" aria-hidden="true" />}
                      <span>{drawingPreview.error || drawingPreview.note || "Opening the drawing"}</span>
                    </div>
                  )
                ) : (
                  <span dangerouslySetInnerHTML={{ __html: liveSvg }} />
                )}
              </div>
              {show("req.meter") ? (
              <>
              <div className="meter" aria-hidden="true">
                <i id="meterFill" style={{ width: `${Math.min(100, holds ? (seats / holds) * 100 : 0)}%` }} />
              </div>
              <div className="meter-key">
                <span id="meterSeats">
                  {seats} {spec.unit} requested
                </span>
                <span id="meterCap">Holds {holds}</span>
              </div>
              </>
              ) : null}
              {show("req.capacity") ? (
              <p id="capacity" role="status">
                {file
                  ? "The uploaded drawing will be converted and planned as options A, B, and C."
                  : feasibility.errors[0] ||
                    feasibility.warnings[0] ||
                    (overCap
                      ? `${seats - holds} more than this density allows. The studio will still plan from your brief and report what fits.`
                      : holds === seats
                        ? "Everything fits, with no room to grow."
                        : `Everything fits, with room for ${Math.max(0, holds - seats)} more.`)}
              </p>
              ) : null}
              {currentSummary && intelHere("requirements") ? <ViditIntelReport summary={currentSummary} features={features} page="requirements" compact /> : null}
            </aside>
            ) : null}
          </div>
        </section>
      ) : null}

      {screen === "studio" && show("page.studio") ? (
        <section id="studio" className="studio">
          {show("studio.header") ? (
          <header className="studio-header">
            <Brand />
            {show("studio.views") ? (
            <nav className="views" aria-label="Drawing view">
              {VIEWS.filter((item) => show(VIEW_FEATURE[item.id])).map((item) => (
                <button key={item.id} type="button" data-view={item.id} className={view === item.id && !showSource ? "active" : ""} aria-pressed={view === item.id && !showSource} disabled={!on("studio.views") || !on(VIEW_FEATURE[item.id])} onClick={() => { setView(item.id); setShowSource(false); }}>
                  {item.name}
                </button>
              ))}
            </nav>
            ) : null}
            <div className="tools">
              {show("studio.undo") ? (
              <button className="ic" id="undo" type="button" disabled={!histUi.undo || !on("studio.undo")} title="Undo (Ctrl+Z)" aria-label="Undo" onClick={() => restoreHistory(-1)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3" />
                </svg>
              </button>
              ) : null}
              {show("studio.redo") ? (
              <button className="ic" id="redo" type="button" disabled={!histUi.redo || !on("studio.redo")} title="Redo (Ctrl+Y)" aria-label="Redo" onClick={() => restoreHistory(1)}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m16 5 4 4-4 4M20 9H10a6 6 0 0 0 0 12h3" />
                </svg>
              </button>
              ) : null}
              {show("studio.theme") ? (
              <button className="theme" type="button" title="Switch appearance" disabled={!on("studio.theme")} onClick={() => applyTheme(theme === "dark" ? "light" : "dark")}>
                {theme === "dark" ? "Light" : "Dark"}
              </button>
              ) : null}
              {show("studio.open") ? (
              <button type="button" className="openProject" disabled={!on("studio.open")} onClick={() => openRef.current?.click()}>
                Open
              </button>
              ) : null}
              {show("studio.generate") ? (
              <button type="button" className="primary" id="gen" disabled={busy || !on("studio.generate")} onClick={() => generateNextLayouts()}>
                {busy ? (
                  <>
                    <span className="btn-spin" aria-hidden="true" />
                    Planning…
                  </>
                ) : (
                  "Generate Layouts"
                )}
              </button>
              ) : null}
              {show("studio.save") ? (
              <button
                type="button"
                id="save"
                disabled={!on("studio.save")}
                onClick={() => {
                  download(`${fileBase(state.meta.proj, "project")}.json`, JSON.stringify({ app: "reaim", format: 1, ...slimState(state), under: state.under }, null, 2), "application/json");
                  setStatus("Project saved");
                }}
              >
                Save
              </button>
              ) : null}
              {show("studio.export") ? (
              <div className="menu">
                <button type="button" id="export" aria-haspopup="true" aria-expanded={exportOpen} disabled={!on("studio.export")} onClick={(event) => { event.stopPropagation(); setExportOpen((open) => !open); }}>
                  Export
                </button>
                {exportOpen ? (
                  <div id="exportMenu">
                    {show("studio.export.png") ? (
                    <button type="button" data-export="png" disabled={!on("studio.export.png")} onClick={() => void exportCurrent("png")}>
                      PNG image<small>The current view</small>
                    </button>
                    ) : null}
                    {show("studio.export.print") ? (
                    <button type="button" data-export="print" disabled={!on("studio.export.print")} onClick={() => void exportCurrent("print")}>
                      Print or PDF<small>A3 landscape plan sheet</small>
                    </button>
                    ) : null}
                    {show("studio.export.dxf") ? (
                    <button type="button" data-export="dxf" disabled={!on("studio.export.dxf")} onClick={() => void exportCurrent("dxf")}>
                      DXF<small>Layered plan in feet, for CAD</small>
                    </button>
                    ) : null}
                    {show("studio.export.svg") ? (
                    <button type="button" data-export="svg" disabled={!on("studio.export.svg")} onClick={() => void exportCurrent("svg")}>
                      SVG<small>Editable vector plan</small>
                    </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
              ) : null}
              {profileCard}
            </div>
          </header>
          ) : null}
          <div className={`studio-grid${show("studio.panel") ? "" : " no-panel"}`} id="grid">
            {show("studio.panel") ? (
            <aside className="project" id="panel">
              <h3>Project</h3>
              {show("studio.projectName") ? (
              <label className="field">
                Project name
                <input id="projectName" disabled={!on("studio.projectName")} value={state.meta.proj} onChange={(event) => updateInputs({ name: event.target.value })} />
              </label>
              ) : null}
              {show("studio.drawnBy") ? (
              <label className="field">
                Drawn by
                <input id="drawnBy" disabled={!on("studio.drawnBy")} value={state.meta.by} onChange={(event) => updateInputs({ by: event.target.value })} />
              </label>
              ) : null}
              {show("studio.editInputs") ? <h3>Edit Inputs</h3> : null}
              {show("studio.editInputs") && state.under ? (
                <p className="note" id="drawingInputs">
                  Floor size and outline stay with the uploaded drawing. Density, capacity, and space type update the brief. Click Generate Layouts to plan the interiors.
                </p>
              ) : null}
              {show("studio.space") ? (
              <label className="field">
                Space type
                <select
                  id="space"
                  disabled={!on("studio.space")}
                  value={space}
                  onChange={(event) => {
                    pickSpace(event.target.value);
                  }}
                >
                  {SPACE_TYPES.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              ) : null}
              {show("studio.area") ? (
              <label className="field">
                <span className="with-units">
                  <span>Carpet area</span>
                  {show("studio.units") ? (
                  <span className="units" role="group" aria-label="Area unit">
                    <button type="button" data-u="ft" aria-pressed={units === "ft"} disabled={!on("studio.units")} onClick={() => switchUnits("ft")}>
                      sq ft
                    </button>
                    <button type="button" data-u="m" aria-pressed={units === "m"} disabled={!on("studio.units")} onClick={() => switchUnits("m")}>
                      sq m
                    </button>
                  </span>
                  ) : null}
                </span>
                <input type="number" id="s_area" min={100} max={1000000} step="any" required={!state.under && !(length && width)} disabled={Boolean(state.under) || !on("studio.area")} value={blankMeasure(areaSqft) ? "" : units === "m" ? Number((areaSqft / SQFT_PER_M2).toFixed(1)) : Math.round(areaSqft)} onChange={(event) => applyFloor("area", { areaSqft: event.target.value === "" ? 0 : Number(event.target.value) * (units === "m" ? SQFT_PER_M2 : 1) })} onBlur={() => reportFeasibility()} />
              </label>
              ) : null}
              {show("studio.length") || show("studio.width") ? (
              <div className="pair">
                {show("studio.length") ? (
                <label className="field">
                  <span>
                    Length (<span className="ul">{units === "m" ? "m" : "ft"}</span>)
                  </span>
                  <input type="number" id="s_len" min={1} max={5000} step="any" disabled={Boolean(state.under) || !on("studio.length")} value={length} onChange={(event) => { setLength(event.target.value); if (areaDraft.current || blankMeasure(areaSqft)) dimTouched.current.len = true; else applyFloor("length", { lengthFt: event.target.value ? Number(event.target.value) * (units === "m" ? 1 / 0.3048 : 1) : 0 }); }} onBlur={() => { commitBlankArea(); reportFeasibility(); }} />
                </label>
                ) : null}
                {show("studio.width") ? (
                <label className="field">
                  <span>
                    Width (<span className="ul">{units === "m" ? "m" : "ft"}</span>)
                  </span>
                  <input type="number" id="s_wid" min={1} max={5000} step="any" disabled={Boolean(state.under) || !on("studio.width")} value={width} onChange={(event) => { setWidth(event.target.value); if (areaDraft.current || blankMeasure(areaSqft)) dimTouched.current.wid = true; else applyFloor("width", { widthFt: event.target.value ? Number(event.target.value) * (units === "m" ? 1 / 0.3048 : 1) : 0 }); }} onBlur={() => { commitBlankArea(); reportFeasibility(); }} />
                </label>
                ) : null}
              </div>
              ) : null}
              {show("studio.density") || show("studio.seats") ? (
              <div className="pair">
                {show("studio.density") ? (
                <label className="field">
                  <span>
                    <span className="u">{units === "m" ? "sq m" : "sq ft"}</span> each
                  </span>
                  <input type="number" id="s_density" min={1} step="any" required disabled={!on("studio.density")} value={units === "m" ? Number((densitySqft / SQFT_PER_M2).toFixed(1)) : Math.round(densitySqft) || ""} onChange={(event) => applyFloor("density", { density: event.target.value === "" ? 0 : Number(event.target.value) * (units === "m" ? SQFT_PER_M2 : 1) })} onBlur={() => reportFeasibility()} />
                </label>
                ) : null}
                {show("studio.seats") ? (
                <label className="field">
                  {spec.field}
                  <input type="number" id="s_seats" min={1} max={5000} step={1} required disabled={!on("studio.seats")} value={seats || ""} onChange={(event) => applyFloor("seats", { seats: event.target.value === "" ? 0 : Number(event.target.value) })} onBlur={() => reportFeasibility()} />
                </label>
                ) : null}
              </div>
              ) : null}
              {show("studio.shape") ? (
              <label className="field">
                Floor shape
                <span className="shape-pick">
                  <i className="shape-ic" dangerouslySetInnerHTML={{ __html: shapeIconSvg(shape) }} />
                  <select id="shape" className="shapes" disabled={Boolean(state.under) || !on("studio.shape")} value={state.under ? "" : shape} onChange={(event) => applyFloor("shape", { shape: chosenShape(event.target.value) })}>
                    <option value="">{state.under ? "From the uploaded drawing" : "Select floor shape"}</option>
                    {FLOOR_SHAPE_IDS.map((id) => (
                      <option key={id} value={id}>
                        {FLOOR_SHAPES[id].name}
                      </option>
                    ))}
                  </select>
                </span>
              </label>
              ) : null}
              {show("studio.feasibility") ? (
              <div id="feasibility" className={`feasibility${feasibility.ok ? "" : " bad"}`} role="status">
                {feasibility.errors.map((item) => (
                  <p key={item}>{item}</p>
                ))}
                {feasibility.warnings.map((item) => (
                  <p key={item} className="warn">
                    {item}
                  </p>
                ))}
                {feasibility.ok && staleInputs ? <p>Inputs updated. Click Generate Layouts to plan the floor.</p> : null}
              </div>
              ) : null}
              {show("studio.generateInputs") ? (
              <button type="button" className="primary go" id="genInputs" disabled={busy || !on("studio.generateInputs")} onClick={() => generateNextLayouts()}>
                {busy ? (
                  <>
                    <span className="btn-spin" aria-hidden="true" />
                    Planning…
                  </>
                ) : (
                  "Generate Layouts"
                )}
              </button>
              ) : null}
              {show("studio.planNote") ? <p className="note">Each click plans the next three layouts with a different architect scheme and structure. Input changes are checked first and do not replan the floor.</p> : null}
            </aside>
            ) : null}
            <main className={`viewport${full ? " fs" : ""}`}>
              {show("studio.stagebar") ? (
              <div className="stagebar">
                {show("studio.fsViews") ? (
                <div className="fs-views">
                  {VIEWS.slice(0, 5).filter((item) => show(VIEW_FEATURE[item.id])).map((item) => (
                    <button key={item.id} type="button" data-view={item.id} className={view === item.id ? "active" : ""} disabled={!on("studio.fsViews") || !on(VIEW_FEATURE[item.id])} onClick={() => setView(item.id)}>
                      {item.name}
                    </button>
                  ))}
                </div>
                ) : null}
                {state.under && show("studio.source") ? (
                  <button type="button" id="source" className={showSource ? "active" : ""} disabled={!on("studio.source")} onClick={() => setShowSource((value) => !value)}>
                    Uploaded plan
                  </button>
                ) : null}
                {show("studio.zoom") ? (
                <>
                <button type="button" id="zoomOut" aria-label="Zoom out" disabled={showSource || page || !on("studio.zoom")} hidden={page && !showSource} onClick={() => zoomCam(1 / 1.3)}>
                  −
                </button>
                <button type="button" id="zoomIn" aria-label="Zoom in" disabled={showSource || page || !on("studio.zoom")} hidden={page && !showSource} onClick={() => zoomCam(1.3)}>
                  +
                </button>
                </>
                ) : null}
                {show("studio.fit") ? (
                <button
                  type="button"
                  id="fit"
                  disabled={showSource || page || !on("studio.fit")}
                  hidden={page && !showSource}
                  onClick={() => {
                    resetCam();
                  }}
                >
                  Fit
                </button>
                ) : null}
                {show("studio.topView") ? (
                <button type="button" id="topView" disabled={!on("studio.topView")} hidden={!(view === "3d" || view === "render") || showSource} onClick={() => { setTopView((value) => !value); sceneRef.current?.reset(); }}>
                  {topView ? "Angled view" : "Top view"}
                </button>
                ) : null}
                <div className="spacer" />
                {show("studio.viewLabel") ? (
                <span id="viewLabel">
                  {showSource ? "Uploaded plan" : `${VIDIT_OPTIONS[cur].name} · ${state.under ? "Uploaded drawing" : shape ? FLOOR_SHAPES[shape].name : "Brief floor"} · ${formatPlanSpan(doc.W, doc.D, units)}`}
                </span>
                ) : null}
                {show("studio.fullscreen") ? (
                <button type="button" id="full" aria-pressed={full} disabled={!on("studio.fullscreen")} onClick={() => setFull((value) => !value)}>
                  {full ? "Exit full screen" : "Full screen"}
                </button>
                ) : null}
              </div>
              ) : null}
              <div
                className="drawing"
                id="drawing"
                ref={drawingRef}
                onPointerDown={(event) => {
                  if (page || showSource || solid || view === "slider") return;
                  drag.current = { x: event.clientX, y: event.clientY, panX: cam.current.x, panY: cam.current.y };
                  event.currentTarget.classList.add("drag");
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  if (!drag.current) return;
                  cam.current.x = drag.current.panX + event.clientX - drag.current.x;
                  cam.current.y = drag.current.panY + event.clientY - drag.current.y;
                  queueCam();
                }}
                onPointerUp={(event) => {
                  drag.current = null;
                  event.currentTarget.classList.remove("drag");
                }}
                onPointerCancel={(event) => {
                  drag.current = null;
                  event.currentTarget.classList.remove("drag");
                }}
              >
                {page ? (
                  view === "knowledge" && currentSummary && summaries ? (
                    <article className="page know">
                      <h2>Knowledge</h2>
                      {show("know.lead") ? <p className="lead">How the studio plans a floor, the sizes the library uses, and what the intelligence report checks before you build.</p> : null}
                      {show("know.layout") ? (
                      <section>
                        <h3>This layout</h3>
                        <p>
                          {VIDIT_OPTIONS[cur].name} gives <b>{currentSummary.stats.ws} workstations</b> on {formatPlanArea(currentSummary.stats.A, units)}
                          {currentSummary.stats.ws ? (
                            <>
                              , or <b>{formatPlanArea(currentSummary.stats.per, units)}</b> for each
                            </>
                          ) : null}
                          {intelCheckOn(features, "intel.review") ? `. Review score ${currentSummary.review.score.toFixed(1)} / 10` : ""}
                          {intelCheckOn(features, "intel.circulation") ? `. Circulation is ${(currentSummary.intelligence.circulation.share * 100).toFixed(0)}% of the floor` : ""}
                          .
                        </p>
                      </section>
                      ) : null}
                      {show("know.intelligence") && currentSummary ? <ViditIntelReport summary={currentSummary} features={features} page="knowledge" /> : null}
                      {show("know.options") ? (
                      <section>
                        <h3>The three options</h3>
                        <table>
                          <tbody>
                            {OPTION_IDS.filter((option) => show(OPTION_FEATURE[option])).map((option) => (
                              <tr key={option}>
                                <th scope="row">
                                  <span className="letter" style={{ background: VIDIT_OPTIONS[option].color }}>
                                    {option}
                                  </span>
                                  {VIDIT_OPTIONS[option].name}
                                </th>
                                <td>{summaries[option].stats.ws} workstations</td>
                                <td>{summaries[option].rooms} rooms</td>
                                <td>Score {summaries[option].review.score.toFixed(1)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </section>
                      ) : null}
                      {show("know.density") ? (
                      <section>
                        <h3>Usual density by space type</h3>
                        <table>
                          <thead>
                            <tr>
                              <th>Space</th>
                              <th>Area for each</th>
                              <th>Counted as</th>
                            </tr>
                          </thead>
                          <tbody>
                            {SPACE_TYPES.map((item) => (
                              <tr key={item.id}>
                                <th scope="row">{item.name}</th>
                                <td>{formatBriefArea(item.def[1], units)}</td>
                                <td>{item.unit}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <p className="fine">A lower figure fits more people and leaves less room for circulation and shared rooms.</p>
                      </section>
                      ) : null}
                      {show("know.library") ? (
                      <section>
                        <h3>Library room sizes</h3>
                        <table className="two">
                          <tbody>
                            {doc.ents.filter(isRoom).slice(0, 12).map((room) => (
                              <tr key={room.id}>
                                <th scope="row">{room.name || room.k}</th>
                                <td>
                                  {formatPlanLength(room.w, units)} × {formatPlanLength(room.d, units)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <p className="fine">Sizes come from the studio library and the generated layout.</p>
                      </section>
                      ) : null}
                      {show("know.areas") ? (
                      <section>
                        <h3>Area terms</h3>
                        <dl>
                          <dt>Carpet area</dt>
                          <dd>The usable floor inside the walls. This is the figure to enter here.</dd>
                          <dt>Built-up area</dt>
                          <dd>Carpet area plus the thickness of walls, and balconies where there are any.</dd>
                          <dt>Super built-up area</dt>
                          <dd>Built-up area plus a share of common areas such as lobbies, lifts and stairs. Ask for the carpet area if this is all you have been given.</dd>
                        </dl>
                      </section>
                      ) : null}
                      {show("know.build") ? (
                      <section>
                        <h3>Check before you build</h3>
                        <ul>
                          <li>Columns, lifts, stairs and ducts from an uploaded drawing are kept when the engine can read them.</li>
                          <li>Fire exits, travel distances and corridor widths must follow your local building code.</li>
                          <li>Accessible routes, doors and toilets need their own check.</li>
                          <li>Kitchens, clinics and server rooms need drainage, ventilation and power designed by a specialist.</li>
                          <li>All sizes here are planning figures from the studio library, not legal minimums.</li>
                        </ul>
                      </section>
                      ) : null}
                      {show("know.keys") ? (
                      <section>
                        <h3>Keyboard shortcuts</h3>
                        <table className="two">
                          <tbody>
                            {[
                              ["1 to 6", "Switch view"],
                              ["A, B, C", "Choose an option"],
                              ["+ and −", "Zoom"],
                              ["0", "Fit to screen"],
                              ["Ctrl + Z", "Undo"],
                              ["Ctrl + Y", "Redo"],
                            ].map((row) => (
                              <tr key={row[0]}>
                                <th scope="row">
                                  <kbd>{row[0]}</kbd>
                                </th>
                                <td>{row[1]}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </section>
                      ) : null}
                    </article>
                  ) : (
                    <ViditSettingsPane
                      prefs={[
                        ["theme", "Appearance", "", [["dark", "Dark"], ["light", "Light"]]],
                        ["units", "Measurements", "Used for the area boxes, drawings and option summary.", [["ft", "Feet"], ["m", "Metres"]]],
                        ["names", "Room names on plans", "Blueprint, 2D and exported plans.", [[true, "Show"], [false, "Hide"]]],
                        ["areas", "Room areas on plans", "Shown under the room name where there is space.", [[true, "Show"], [false, "Hide"]]],
                        ["grid", "Blueprint grid", "", [[true, "Show"], [false, "Hide"]]],
                        ["quality", "Render quality", "Higher is smoother and takes longer.", [["fast", "Fast"], ["std", "Standard"], ["high", "High"]]],
                        ["start", "First view when layouts open", "", [["blueprint", "Blueprint"], ["2d", "2D"], ["3d", "3D"], ["render", "Render"]]],
                        ["intro", "Opening animation", "", [[true, "Show"], [false, "Skip"]]],
                      ]}
                      values={{
                        theme,
                        units: settings.units,
                        names: settings.names,
                        areas: settings.areas,
                        grid: settings.grid,
                        quality: settings.quality,
                        start: settings.start,
                        intro: settings.intro,
                      }}
                      onPref={(key, choice) => {
                        if (key === "theme") applyTheme(choice as Theme);
                        else if (key === "units") switchUnits(choice as Units);
                        else persistSettings({ ...settings, [key]: choice });
                      }}
                      onResetPrefs={() => {
                        persistSettings(DEFAULT_SETTINGS);
                        switchUnits("ft");
                        applyTheme("dark");
                      }}
                    />
                  )
                ) : showSource && state.under ? (
                  <img src={state.under.src} alt={state.under.name} />
                ) : vacant ? (
                  busy && show("studio.progress") ? (
                    <div className="plan-wait">
                      <PlanProgress log={planLog} note={planNote} detail={planDetail} />
                    </div>
                  ) : show("studio.vacant") ? (
                    <div className="notice">
                      <p>Create layouts to draw this floor.</p>
                    </div>
                  ) : null
                ) : view === "slider" ? (
                  <>
                    <div className="drawing-host" dangerouslySetInnerHTML={{ __html: planSvg(doc, state.look, undefined, units) }} />
                    <div className="drawing-host slider-3d">
                      <SceneView ref={sceneRef} doc={doc} look={state.look} mode="3d" camera="air" units={units} labels />
                    </div>
                    <div className="split-bar">
                      <i>
                        <svg viewBox="0 0 24 24">
                          <path d="M8 7 3 12l5 5M16 7l5 5-5 5" />
                        </svg>
                      </i>
                    </div>
                    <div
                      className="cover"
                      onPointerMove={(event) => {
                        const box = event.currentTarget.getBoundingClientRect();
                        drawingRef.current?.style.setProperty("--cut", `${Math.max(0, Math.min(100, ((event.clientX - box.left) / box.width) * 100))}%`);
                      }}
                    />
                    <span className="side l">2D</span>
                    <span className="side r">3D</span>
                  </>
                ) : solid ? (
                  <div className="drawing-host">
                    <SceneView ref={sceneRef} doc={doc} look={state.look} mode={view === "render" ? "render" : "3d"} camera={topView ? "air" : view === "render" ? "rec" : "air"} units={units} labels />
                  </div>
                ) : (
                  <div className="drawing-host cam" ref={hostRef} dangerouslySetInnerHTML={{ __html: svgForView(doc) }} />
                )}
                {busy && !page && !vacant && !planReady.includes(cur) && show("studio.progress") ? (
                  <div className="plan-wait">
                    <PlanProgress log={planLog} note={planNote} detail={planDetail} />
                  </div>
                ) : busy && !page && !vacant && show("studio.progress") ? (
                  <div className="plan-dock">
                    <PlanProgress log={planLog} note={planNote} detail={planDetail} />
                  </div>
                ) : null}
                {!page && !showSource && !vacant && currentSummary && intelHere(view as IntelPageId) ? (
                  <div className="vidit-intel-float">
                    <ViditIntelReport summary={currentSummary} features={features} page={view as IntelPageId} compact />
                  </div>
                ) : null}
                {!page && !showSource && !vacant && show("studio.hint") ? <div className="hint">{solid ? "Drag to orbit · scroll to zoom" : view === "slider" ? "Drag to compare 2D and 3D" : "Drag to pan · scroll to zoom"}</div> : null}
              </div>
            </main>
          </div>
          {show("studio.options") ? (
          <div className="options" id="options">
            {OPTION_IDS.filter((option) => show(OPTION_FEATURE[option])).map((option) => {
              const glance = glances[option];
              const layout = state.opt[option];
              const pending = busy && !layout.ents.length;
              return (
                <button key={option} type="button" className={`option${cur === option ? " active" : ""}${pending ? " pending" : ""}`} aria-pressed={cur === option} data-option={option} disabled={!on("studio.options") || !on(OPTION_FEATURE[option])} onClick={() => commit({ ...state, cur: option }, false)}>
                  <span dangerouslySetInnerHTML={{ __html: layout.ents.length ? thumbnailSvg(layout, option, state.look) : `<svg viewBox="0 0 70 46"><rect width="70" height="46" fill="#f6f8f4"/></svg>` }} />
                  <div>
                    <b>
                      <span className="letter" style={{ background: VIDIT_OPTIONS[option].color }}>
                        {option}
                      </span>
                      {VIDIT_OPTIONS[option].name}
                    </b>
                    <p className="big">
                      {pending ? "Planning this option…" : `${glance.ws} ${spec.unit} · ${glance.rooms} rooms`}
                      {!pending && glance.ws ? ` · ${formatPlanArea(glance.per, units)} each` : ""}
                    </p>
                    <p>
                      {pending ? planNote || "Waiting for this layout" : schemeFromNotes(layout.notes) || VIDIT_OPTIONS[option].name}
                      {!pending && glance.ws < state.brief.ws ? (
                        <>
                          {" · "}
                          <span className="warn">{state.brief.ws - glance.ws} short</span>
                        </>
                      ) : null}
                    </p>
                    {!pending && summaries?.[option] && intelHere("options") ? <ViditIntelReport summary={summaries[option]} features={features} page="options" compact /> : null}
                  </div>
                </button>
              );
            })}
          </div>
          ) : null}
          {show("studio.statusbar") ? (
          <footer className="statusbar">
            <span>Keys: 1 to 6 views · A B C options · + − 0 zoom</span>
            <span id="status" role="status">
              {busy ? `${planNote || "Planning…"}${planDetail ? ` · ${planDetail}` : ""}` : status}
            </span>
          </footer>
          ) : null}
        </section>
      ) : null}

      <input
        ref={openRef}
        type="file"
        id="openFile"
        hidden
        accept=".json,application/json"
        onChange={(event) => {
          const next = event.target.files?.[0];
          event.target.value = "";
          if (next) void openProjectFile(next);
        }}
      />
      <div id="sheet" dangerouslySetInnerHTML={{ __html: sheetPrint }} />
    </div>
  );
}
