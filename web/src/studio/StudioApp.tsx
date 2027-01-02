"use client";

import { useRouter } from "next/navigation";
import { asset } from "@/lib/paths";
import { Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { studioFloorFromArea, updateProject } from "@/lib/api";
import { activateKnowledge } from "@/knowledge/catalogSync";
import { evaluateLayout } from "@/knowledge/evaluate";
import { carpetSqft } from "@/knowledge/rules";
import type { KnowledgeSnapshot } from "@/knowledge/runtime";
import {
  ACCENTS,
  clamp,
  clone,
  finishFromProject,
  FINISHES,
  FLOOR_LIMITS,
  FLOORS,
  formatInr,
  furnitureOf,
  generateBlockReason,
  isRoom,
  LIBRARY,
  LIGHTS,
  LIMITS,
  OPTIONS,
  SQFT_PER_M2,
  ROOMS,
} from "./catalog";
import { metrics } from "./analysis";
import { clampBriefValue, copilotReply, parseCopilot } from "./copilot";
import { bareLayout, ensureFitted, fitAll, fitFor, fitItem, fitOut, isFitted, refitAfter } from "./outfit";
import { SpaceBudget } from "./SpaceBudget";
import { spaceReport } from "./spaceProgram";
import { createStudioState, currentDoc, parseProjectFile, planBrief as keepBrief, shellBrief, slimState, structureOptions, underlayVisible, unusedGeneratedStudio } from "./document";
import { DEFAULT_LAYERS, thumbnailSvg } from "./draw";
import { boqWorkbook, planDxf } from "./exportPlan";
import { CameraBar, type CameraId } from "./CameraBar";
import { CopilotPanel } from "./CopilotPanel";
import { CAD_STAGES, warmCadReader, type CadStage } from "./cadFile";
import { planDrawnFloor } from "./planFile";
import { ImportDialog } from "./ImportDialog";
import { SampleGallery } from "./SampleGallery";
import { InsightsPanel } from "./InsightsPanel";
import { designReview } from "./review";
import { MeasurementsPanel } from "./MeasurementsPanel";
import { measurePlan } from "./measurePlan";
import { readFloorPlan, renderPdfPage, rotateImported, type ImportedPlan } from "./importPlan";
import { drawingFixtures, readPdfLabels, readPdfSize } from "./planLabels";
import { fileFromSample, type FloorSample } from "./samples";
import { convertUnderlay, guessFloorCrop } from "./tracePlan";
import { entityName, footprint, rect } from "./geometry";
import { resizeRoomPoly } from "./roomShape";
import type { Shell } from "./shell";
import { carried, nearestHost, settleMount } from "./mounts";
import { nextEntityId, rememberStudioIds } from "./ids";
import { schemeFromNotes } from "./architects";
import { CompliancePanel } from "@/compliance/CompliancePanel";
import { constraintsFor } from "@/compliance/constraints";
import { defaultContext, effectiveExits, nextExitId, placeExit, withDrawnCounts, withPlanningHeadcount } from "@/compliance/context";
import { evaluateCompliance, failures, snapshotReport } from "@/compliance/evaluate";
import { complianceCsv } from "@/compliance/export";
import { applyAndRebuild, compliantLayout, compliantOptions, compliantOptionsFromPlan, compliantPlan, fixAllLayouts, fixEachGuideline, repairCompliant, type FixOutcome } from "@/compliance/generate";
import { activatePacks } from "@/compliance/resolve";
import { RULE_STATE_EVENT, activateRuleState } from "@/compliance/ruleState";
import type { BuildingContext, RulePack } from "@/compliance/types";
import { DEFAULT_VERIFY_VIEWS, verifyMarks, type VerifyViews } from "@/compliance/verifyOverlay";
import { hasPlanGeometry, makeLibraryItem } from "./layout";
import { addPolygonRoom, isFixedRoom, keepRoom, reshapeRoom, shiftEntity, swapFurniture, turnEntity } from "./editPlan";
import { PlanCanvas, type PlanCanvasHandle } from "./PlanCanvas";
import { PlanTools } from "./PlanTools";
import { clearRemoteStudio, clearStudioCache, loadRemoteStudio, readCache, readUnderlayCache, saveRemoteStudio, writeCache } from "./persist";
import { SceneView, type SceneViewHandle } from "./SceneView";
import { planSvg, sheetPdf, sheetSvg, svgPng } from "./sheet";
import { studioShareLink, studioSharePayload, studioShareText } from "./sharePlan";
import { SheetView } from "./SheetView";
import { Inspector } from "./Inspector";
import { LibraryPanel } from "./LibraryPanel";
import { StudioKnowledgePane } from "./StudioKnowledgePane";
import { StudioSettings } from "./StudioSettings";
import { clearLaunch, floorFromLaunch, leaveStudio, peekPendingStudioFile, readLaunch, readProfile, takePendingStudioFile } from "./studioOnboard";
import { BoqView } from "./BoqView";
import { CompareView } from "./CompareView";
import { SliderView } from "./SliderView";
import { ToolbarMenus } from "./ToolbarMenus";
import { VerifyDialog } from "./VerifyDialog";
import { planVerifyReport, type VerifyReport } from "./verifyPlan";
import { VersionPanel } from "./VersionPanel";
import { Feature, FeatureButton, useStudioFeatures } from "./StudioFeature";
import {
  LEFT_TAB_FEATURE,
  OPTION_FEATURE,
  VIEW_FEATURE,
  featureOn,
  featureShown,
  firstVisibleLeftTab,
  firstVisibleOption,
  firstVisibleRightTab,
  firstVisibleView,
  canvasToggleBlocked,
  isCanvasView,
  readCanvasChoice,
  readCanvasDocks,
  writeCanvasChoice,
  writeCanvasDocks,
} from "./studioFeatures";
import "./studio.css";
import { useStudioKeys } from "./useStudioKeys";
import { architectProgram } from "./program";
import type { ApprovalStatus, Brief, LayoutDoc, OptionId, PlanLayers, ProjectBriefInput, RoomKind, StudioState, Underlay, ViewId } from "./types";

function convertToast(traced: { shell?: Shell | null; entities: { name?: string; w?: number; d?: number; wall?: string; door?: string }[]; rooms: number; walls: number }) {
  if (traced.shell) {
    const { shell } = traced;
    const lifts = shell.rooms.filter((room) => room.kind === "lift").length;
    return `Building read: ${shell.gross.toFixed(0)} m² gross, ${traced.rooms} rooms, ${shell.columns.length} columns, ${shell.doors.length} doors, ${lifts} lift${lifts === 1 ? "" : "s"}. Generate adds the interior.`;
  }
  if (!traced.entities.length) return "No walls were found. Check the scale, or draw rooms from the Library.";
  const kept = [...new Set(traced.entities.filter((entity) => entity.w && entity.d && entity.name && !/^Room \d+$/.test(entity.name)).map((entity) => entity.name as string))];
  const doors = traced.entities.filter((entity) => entity.w && entity.d && entity.wall !== "open").length;
  const walls = traced.walls || doors;
  const summary = `Converted ${traced.rooms} room${traced.rooms === 1 ? "" : "s"}, ${walls} wall${walls === 1 ? "" : "s"}, and ${doors} door${doors === 1 ? "" : "s"}.`;
  return kept.length ? `${summary} Kept drawing names: ${kept.join(", ")}.` : `${summary} Named leftover rooms from the brief.`;
}

const apiViews: ViewId[] = ["sheet", "plan", "3d", "render", "wipe", "knowledge", "settings", "boq", "compare"];
const viewLabel: Record<ViewId, string> = {
  sheet: "Blueprint",
  plan: "2D",
  "3d": "3D",
  render: "Render",
  boq: "BOQ",
  compare: "Compare",
  wipe: "Slider",
  knowledge: "Knowledge",
  settings: "Settings",
};

export function StudioApp({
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
  activateKnowledge(knowledge);
  activatePacks(compliancePacks);
  activateRuleState();
  const planFinish = project ? finishFromProject(project.finish_level) : "signature";
  const planBrief = (W: number, D: number, current: Brief, shell?: LayoutDoc["shell"] | null) => (shell ? shellBrief(shell, current, planFinish) : keepBrief(W, D, current, planFinish));
  const [state, setState] = useState<StudioState>(() => createStudioState(project, initialDocument));
  const [viewChoice, setView] = useState<ViewId>("sheet");
  const [leftTabChoice, setLeftTab] = useState<"brief" | "lib" | "cop">("brief");
  const [rightTabChoice, setRightTab] = useState<"ins" | "comp" | "meas" | "ver">("ins");
  const [focusedRule, setFocusedRule] = useState<string | null>(null);
  const [verifyViews, setVerifyViews] = useState<VerifyViews>(DEFAULT_VERIFY_VIEWS);
  const [placingExit, setPlacingExit] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [planReady, setPlanReady] = useState<OptionId[]>([]);
  const [fixed, setFixed] = useState<{ opt: StudioState["opt"]; outcomes: FixOutcome[] } | null>(null);
  const [focusVersionName, setFocusVersionName] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [swapPick, setSwapPick] = useState(false);
  const [sketching, setSketching] = useState(false);
  const [swapWith, setSwapWith] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [future, setFuture] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [importing, setImporting] = useState<ImportedPlan | null>(null);
  const [reading, setReading] = useState<{ name: string; stage: CadStage | null } | null>(null);
  const readingFile = useRef<AbortController | null>(null);
  const [verifying, setVerifying] = useState<VerifyReport | null>(null);
  const [before, setBefore] = useState<LayoutDoc | null>(null);
  const [importWidth, setImportWidth] = useState(state.brief.W);
  const [pickingSample, setPickingSample] = useState(false);
  const [dropOver, setDropOver] = useState(false);
  const dropDepth = useRef(0);
  const generateSerial = useRef(0);
  const stateRef = useRef(state);
  const planningRun = useRef<AbortController | null>(null);
  const saveTimer = useRef<number>(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const canvasPointer = useRef({ x: 0, y: 0, dragged: false, blocked: false });
  const fileRef = useRef<HTMLInputElement>(null);
  const projectRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const planRef = useRef<PlanCanvasHandle>(null);
  const sceneRef = useRef<SceneViewHandle>(null);
  const hydrated = useRef(false);
  const pendingLaunch = useRef<"generate" | "import" | null>(null);
  const [launchTick, setLaunchTick] = useState(0);
  const openDroppedFileRef = useRef<(file: File, sample?: FloorSample) => Promise<void>>(async () => undefined);
  const [profileName, setProfileName] = useState("");
  const [profileRole, setProfileRole] = useState("");
  const [userOpen, setUserOpen] = useState(false);
  const hashReady = useRef(false);
  const [layers, setLayers] = useState({ dim: true, walk: false });
  const [detail, setDetail] = useState<PlanLayers>(DEFAULT_LAYERS);
  const [camera, setCamera] = useState<CameraId>("air");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [wide, setWide] = useState(false);
  const [canvasChoice, setCanvasChoice] = useState<boolean | null>(() => readCanvasChoice());
  const [canvasDocks, setCanvasDocks] = useState(() => readCanvasDocks());
  const [peekDock, setPeekDock] = useState({ top: false, bottom: false });
  const dockTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(dockTimer.current), []);
  const [drawer, setDrawer] = useState<"left" | "right" | null>(null);
  const features = useStudioFeatures();
  const view = firstVisibleView(features, viewChoice);
  const leftTab = firstVisibleLeftTab(features, leftTabChoice);
  const rightTab = firstVisibleRightTab(features, rightTabChoice);
  const canvasOpen = canvasChoice ?? featureShown(features, "layout.fullscreen");
  const canvasFull = canvasOpen && isCanvasView(view) && featureOn(features, "toolbar.fullscreen");
  const overlayToolbar = !canvasFull || featureShown(features, "layout.toolbar");
  const showLeft = featureShown(features, "panel.left") && (!canvasFull || featureShown(features, "layout.panels") || drawer === "left");
  const showRight = featureShown(features, "panel.right") && (!canvasFull || featureShown(features, "layout.panels") || drawer === "right");
  const showOptions = !canvasFull || featureShown(features, "layout.options");
  const dockTop = canvasFull && (canvasDocks.top || peekDock.top);
  const dockBottom = canvasFull && showOptions && (canvasDocks.bottom || peekDock.bottom);
  const router = useRouter();
  const settingsHref = `/settings?return=${encodeURIComponent(project?.id ? `/studio/${project.id}` : "/")}`;

  const cur = firstVisibleOption(features, state.cur);
  const doc = state.opt[cur];
  const outcomes = fixed && fixed.opt === state.opt ? fixed.outcomes : [];
  const showUnderlay = underlayVisible(state.under, cur, doc);
  const stats = useMemo(() => metrics(doc, state.look, state.rates, state.brief.budget), [doc, state.look, state.rates, state.brief.budget]);
  const intelligence = useMemo(() => evaluateLayout(doc), [doc]);
  const review = useMemo(() => designReview(doc, intelligence), [doc, intelligence]);
  const building = useMemo(() => withPlanningHeadcount(state.building ?? defaultContext(project?.city), state.brief.ws), [state.building, project?.city, state.brief.ws]);
  const checkedDoc = useDeferredValue(doc);
  const [ruleTick, setRuleTick] = useState(0);
  useEffect(() => {
    const bump = () => setRuleTick((current) => current + 1);
    window.addEventListener(RULE_STATE_EVENT, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(RULE_STATE_EVENT, bump);
      window.removeEventListener("storage", bump);
    };
  }, []);
  const compliance = useMemo(() => {
    void ruleTick;
    return evaluateCompliance(checkedDoc, building);
  }, [checkedDoc, building, ruleTick]);
  const exits = useMemo(() => effectiveExits(building, checkedDoc), [building, checkedDoc]);
  const sheetCompliance = useMemo(() => ({ report: compliance, exits }), [compliance, exits]);
  const complianceLayer = useMemo(
    () =>
      rightTab === "comp"
        ? {
            exits,
            core: building.core,
            focus: compliance.results.find((result) => result.topic === focusedRule) ?? null,
            issues: failures(compliance),
            views: verifyViews,
            marks: verifyMarks(checkedDoc, building, compliance),
          }
        : null,
    [rightTab, exits, compliance, focusedRule, verifyViews, checkedDoc, building],
  );
  const plannedBrief = state.brief;
  const plannedLimits = constraintsFor(plannedBrief.W, plannedBrief.D, plannedBrief.ws, building);
  const planned = { brief: plannedBrief, program: architectProgram(plannedBrief, { W: plannedBrief.W, D: plannedBrief.D, area: doc.shell?.net ?? plannedBrief.W * plannedBrief.D }, cur, plannedLimits) };
  const space = spaceReport(doc, state.brief, cur);
  const allStats = useMemo(
    () =>
      Object.fromEntries(
        (["A", "B", "C"] as OptionId[]).map((option) => [option, metrics(state.opt[option], state.look, state.rates, state.brief.budget)]),
      ) as Record<OptionId, ReturnType<typeof metrics>>,
    [state.opt, state.look, state.rates, state.brief.budget],
  );

  const persist = (next: StudioState) => {
    writeCache(next, project?.id);
    if (!project?.id) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      saveRemoteStudio(project.id!, next)
        .then(() => {
          setToast((current) => (current === "The layout could not be saved to the project." ? null : current));
        })
        .catch(() => setToast("The layout could not be saved to the project."));
    }, 400);
  };
  const persistRef = useRef(persist);
  useEffect(() => {
    persistRef.current = persist;
    stateRef.current = state;
  });

  const commit = (next: StudioState, snapshot = true) => {
    if (snapshot) {
      const current = stateRef.current;
      setHistory((items) => [...items.slice(-59), JSON.stringify({ ...slimState(current), under: current.under ?? null })]);
      setFuture([]);
      setBefore(clone(current.opt[current.cur]));
    }
    stateRef.current = next;
    setState(next);
    persist(next);
  };

  useEffect(() => {
    const restore = async () => {
      const savedTheme = window.localStorage.getItem("reaim-theme");
      if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
      const hashed = window.location.hash.slice(1) as ViewId;
      if (apiViews.includes(hashed) && featureShown(features, VIEW_FEATURE[hashed])) setView(hashed);
      else setView(firstVisibleView(features, "sheet"));
      hashReady.current = true;
      let saved = initialDocument ?? null;
      let underlay = initialUnderlay ?? null;
      let remoteSaved = false;
      if (project?.id) {
        try {
          const remote = await loadRemoteStudio(project.id);
          if (remote?.document?.opt) {
            saved = remote.document;
            underlay = remote.underlay;
            remoteSaved = true;
          }
        } catch (error) {
          setToast(error instanceof Error ? error.message : "The studio document could not be loaded.");
        }
      }
      saved ??= readCache(project?.id);
      underlay ??= readUnderlayCache(project?.id);
      const launch = project?.id ? null : readLaunch();
      const pendingFile = peekPendingStudioFile();
      const profile = readProfile();
      if (profile?.name) setProfileName(profile.name);
      if (profile?.role) setProfileRole(profile.role);
      if (launch) {
        const floor = floorFromLaunch(launch);
        const next = createStudioState({
          name: launch.name,
          area_sqft: launch.areaSqft,
          seats: launch.seats,
          density_sqft: launch.density,
          finish_level: "standard",
        });
        next.brief = { ...next.brief, W: floor.width, D: floor.depth, ws: launch.seats, density: launch.density, typed: true };
        next.meta = { proj: launch.name.slice(0, 40), by: launch.by.slice(0, 24) };
        setState(next);
        persistRef.current(next);
        pendingLaunch.current = pendingFile ? "import" : "generate";
        setLaunchTick((tick) => tick + 1);
        if (pendingFile) {
          takePendingStudioFile();
          window.setTimeout(() => void openDroppedFileRef.current(pendingFile), 80);
        }
      } else if (pendingFile) {
        pendingLaunch.current = "import";
        takePendingStudioFile();
        window.setTimeout(() => void openDroppedFileRef.current(pendingFile), 80);
      } else if (saved?.opt?.B && Array.isArray(saved.opt.B.ents) && !unusedGeneratedStudio(saved, underlay)) {
        const next = createStudioState(project, { ...saved, under: underlay });
        setState(next);
        if (project?.id && !remoteSaved) persistRef.current(next);
      } else {
        const next = createStudioState(project);
        setState(next);
        persistRef.current(next);
      }
    };
    if (!hydrated.current) {
      hydrated.current = true;
      restore().catch(() => undefined);
    }
    const onHash = () => {
      const hashed = window.location.hash.slice(1) as ViewId;
      if (apiViews.includes(hashed) && featureShown(features, VIEW_FEATURE[hashed])) setView(hashed);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [features, initialDocument, initialUnderlay, project]);

  useEffect(() => {
    if (!hashReady.current) return;
    if (window.location.hash.slice(1) !== view) window.history.replaceState(null, "", `#${view}`);
  }, [view]);

  useEffect(() => {
    const root = document.documentElement;
    if (canvasFull && !featureShown(features, "layout.header")) root.dataset.studioCanvas = "full";
    else delete root.dataset.studioCanvas;
    return () => {
      delete root.dataset.studioCanvas;
    };
  }, [canvasFull, features]);

  const setCanvasFull = useCallback((on: boolean, browser = false) => {
    setCanvasChoice(on);
    writeCanvasChoice(on);
    if (!browser) return;
    const node = shellRef.current;
    if (on) void node?.requestFullscreen?.().catch(() => undefined);
    else if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
  }, []);

  const toggleCanvasFull = useCallback(
    (browser = false) => {
      if (!isCanvasView(view) || !featureOn(features, "toolbar.fullscreen")) return;
      setCanvasFull(!canvasFull, browser);
    },
    [canvasFull, features, setCanvasFull, view],
  );

  useEffect(() => {
    const onFull = () => {
      if (!document.fullscreenElement && canvasFull) setCanvasFull(false);
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /INPUT|SELECT|TEXTAREA/.test(target.tagName)) return;
      if (!featureOn(features, "keys.fullscreen") || !featureOn(features, "toolbar.fullscreen")) return;
      if (event.key.toLowerCase() === "f" && !event.ctrlKey && !event.metaKey && !event.altKey && isCanvasView(view)) {
        event.preventDefault();
        toggleCanvasFull(true);
        return;
      }
      if (canvasFull && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "t") {
        event.preventDefault();
        setPeekDock((current) => ({ ...current, top: !current.top && !canvasDocks.top ? true : false }));
        return;
      }
      if (canvasFull && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === "o") {
        event.preventDefault();
        setPeekDock((current) => ({ ...current, bottom: !current.bottom && !canvasDocks.bottom ? true : false }));
        return;
      }
      if (event.key === "Escape" && canvasFull && !sketching && !selected && !importing && !verifying && !pickingSample) {
        if (peekDock.top || peekDock.bottom) {
          setPeekDock({ top: false, bottom: false });
          return;
        }
        setCanvasFull(false, true);
      }
    };
    document.addEventListener("fullscreenchange", onFull);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFull);
      window.removeEventListener("keydown", onKey);
    };
  }, [canvasDocks.bottom, canvasDocks.top, canvasFull, features, importing, peekDock.bottom, peekDock.top, pickingSample, selected, setCanvasFull, sketching, toggleCanvasFull, verifying, view]);

  const revealDock = (side: "top" | "bottom") => {
    window.clearTimeout(dockTimer.current);
    setPeekDock((current) => (current[side] ? current : { ...current, [side]: true }));
  };

  const hideDocksSoon = () => {
    window.clearTimeout(dockTimer.current);
    dockTimer.current = window.setTimeout(() => setPeekDock({ top: false, bottom: false }), 700);
  };

  const toggleDockPin = (side: "top" | "bottom") => {
    setCanvasDocks((current) => {
      const next = { ...current, [side]: !current[side] };
      writeCanvasDocks(next);
      return next;
    });
    setPeekDock((current) => ({ ...current, [side]: true }));
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    // The CAD reader is a few megabytes, so it is fetched once the page has settled and is ready when a drawing arrives.
    const timer = window.setTimeout(warmCadReader, 1500);
    return () => {
      window.clearTimeout(timer);
      readingFile.current?.abort();
      planningRun.current?.abort();
    };
  }, []);

  const replaceDoc = (nextDoc: LayoutDoc, shouldCommit: boolean) => {
    const next = { ...state, cur, opt: { ...state.opt, [cur]: nextDoc } };
    if (shouldCommit) commit(next);
    else setState(next);
  };

  const updateBuilding = (next: BuildingContext) => {
    const services = (c: BuildingContext) => JSON.stringify([c.exits, c.core, c.airConditioned, c.sprinklered !== false]);
    const opt = services(building) === services(next) ? state.opt : (Object.fromEntries((["A", "B", "C"] as OptionId[]).map((o) => [o, fitOut(state.opt[o], fitFor(state, next), true)])) as StudioState["opt"]);
    commit({ ...state, building: next, opt });
  };

  const pickExit = (x: number, y: number) => {
    setPlacingExit(false);
    if (x < -1.5 || y < -1.5 || x > doc.W + 1.5 || y > doc.D + 1.5) {
      setToast("Click on or near the floor to place an exit.");
      return;
    }
    const exit = placeExit(x, y, doc.W, doc.D, nextExitId(building.exits), Math.max(1.2, plannedLimits.exitWidth));
    updateBuilding({ ...building, exits: [...building.exits, exit] });
    setToast(`Exit ${building.exits.length + 1} placed.`);
  };

  const applyCurrent = (topic: string) => {
    generateSerial.current += 1;
    const applied = applyAndRebuild(bareLayout(doc), building, topic, state.brief, cur, generateSerial.current);
    if (!applied.changes.length) {
      setToast("This guideline needs a drawing change or a building detail.");
      return;
    }
    const next = { ...state, building: applied.context, opt: { ...state.opt, [cur]: refitAfter(doc, applied.doc, fitFor(state, applied.context), applied.rebuilt) } };
    rememberStudioIds(Object.values(next.opt), next.vers);
    commit(next);
    setSelected(null);
    setToast(applied.changes.at(-1) ?? applied.changes[0]);
  };

  const autoFix = (all: boolean) => {
    if (fixing) return;
    setFixing(true);
    // Let the button show progress before the search runs.
    window.setTimeout(() => {
      try {
        generateSerial.current += 1;
        const variation = generateSerial.current;
        let result: { opt: StudioState["opt"]; building: BuildingContext | undefined; outcomes: FixOutcome[]; changed: boolean };
        if (all) {
          const shell = { A: bareLayout(state.opt.A), B: bareLayout(state.opt.B), C: bareLayout(state.opt.C) };
          const run = fixAllLayouts(shell, building, state.brief, variation, cur);
          const opt = Object.fromEntries((["A", "B", "C"] as OptionId[]).map((o) => [o, run.options[o] === shell[o] ? state.opt[o] : refitAfter(state.opt[o], run.options[o], fitFor(state, run.context))])) as StudioState["opt"];
          result = { opt, building: run.context, outcomes: run.outcomes, changed: run.changed };
        } else {
          const run = fixEachGuideline(bareLayout(doc), building, state.brief, cur, variation);
          result = { opt: { ...state.opt, [cur]: run.changed ? refitAfter(doc, run.doc, fitFor(state, run.context)) : doc }, building: run.context, outcomes: [run.outcome], changed: run.changed };
        }
        if (!result.changed) {
          setFixed({ opt: state.opt, outcomes: result.outcomes });
          setToast("No remaining issue can be fixed automatically.");
          return;
        }
        const next = { ...state, building: result.building, opt: result.opt };
        rememberStudioIds(Object.values(next.opt), next.vers);
        commit(next);
        setSelected(null);
        setFixed({ opt: next.opt, outcomes: result.outcomes });
        const solved = result.outcomes.reduce((sum, item) => sum + item.solved.length, 0);
        setToast(`Auto-fix solved ${solved} ${solved === 1 ? "issue" : "issues"}. Undo restores the earlier layout.`);
      } finally {
        setFixing(false);
      }
    }, 30);
  };

  const repairCurrent = () => {
    const repaired = repairCompliant(bareLayout(doc), building);
    if (!repaired.changed) {
      setToast("No automatic repair helps here. Adjust the layout or regenerate it.");
      return;
    }
    replaceDoc(refitAfter(doc, repaired.doc, fitFor(state), false), true);
    setToast("Layout repaired.");
  };

  const drawnIds = (current: StudioState) => [...Object.values(current.opt), ...current.vers.map((version) => version.doc)].flatMap((item) => item.ents.map((entity) => entity.id));
  const planOptions = async (brief: Brief, source: LayoutDoc, variation: number, building: BuildingContext | undefined, options: OptionId[]) => {
    const control = new AbortController();
    planningRun.current?.abort();
    planningRun.current = control;
    setPlanning(true);
    setPlanReady([]);
    setToast(options.length === 1 ? `Planning option ${options[0]}` : "Planning options A, B, and C");
    const current = stateRef.current;
    rememberStudioIds(Object.values(current.opt), current.vers);
    try {
      await planDrawnFloor(brief, source, variation, building, drawnIds(current), fitFor({ ...current, brief, building }), knowledge, compliancePacks, options, ({ option, doc: planned, ready }) => {
        const latest = stateRef.current;
        const next = { ...latest, brief, ...(building ? { building } : {}), opt: { ...latest.opt, [option]: planned } };
        rememberStudioIds(Object.values(next.opt), next.vers);
        commit(next, ready.length === 1);
        setSelected(null);
        setPlanReady(ready);
        setToast(ready.length < options.length ? `Option ${option} is ready. Still planning the rest.` : options.length === 1 ? `Option ${option} is ready.` : "Options A, B, and C are ready.");
      }, control.signal, false, current.cur);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setToast(error instanceof Error ? error.message : "The floor could not be planned.");
      else setToast("Planning cancelled.");
    } finally {
      if (planningRun.current === control) {
        planningRun.current = null;
        setPlanning(false);
        setPlanReady([]);
      }
    }
  };
  const generateFor = (ws: number) => {
    if (!(featureOn(features, "toolbar.generate") || featureOn(features, "brief.generate") || featureOn(features, "compliance.regenerate"))) {
      setToast("Generate layouts is turned off in Settings.");
      return;
    }
    const underlaySize = Boolean(state.under && underlayVisible(state.under, cur, doc));
    const width = underlaySize && state.under ? state.under.W : state.brief.W;
    const depth = underlaySize && state.under ? state.under.D : state.brief.D;
    const blocked = generateBlockReason(width, depth);
    if (blocked) {
      setToast(blocked);
      return;
    }
    if (!doc.shell && !hasPlanGeometry(doc)) return build(ws, width, depth);
    if (planning) return;
    const brief = planBrief(width, depth, { ...state.brief, ws, ...(ws !== state.brief.ws ? { typed: true } : {}) }, doc.shell);
    generateSerial.current += 1;
    const building = state.building && ws !== state.brief.ws ? withPlanningHeadcount(state.building, brief.ws) : state.building;
    void planOptions(brief, { ...doc, W: width, D: depth }, generateSerial.current, building, ["A", "B", "C"]);
  };
  const build = (ws: number, width: number, depth: number) => {
    const brief = planBrief(width, depth, { ...state.brief, ws, ...(ws !== state.brief.ws ? { typed: true } : {}) }, doc.shell);
    generateSerial.current += 1;
    const variation = generateSerial.current;
    const keepPlan = hasPlanGeometry(doc) && Math.abs(doc.W - width) < 0.001 && Math.abs(doc.D - depth) < 0.001;
    const next = {
      ...state,
      brief,
      ...(state.building && ws !== state.brief.ws ? { building: withPlanningHeadcount(state.building, brief.ws) } : {}),
      opt: keepPlan ? compliantOptionsFromPlan(brief, { ...doc, W: width, D: depth }, variation, state.building) : compliantOptions(brief, variation, state.building),
    };
    next.opt = fitAll(next.opt, fitFor(next));
    rememberStudioIds(Object.values(next.opt), next.vers);
    commit(next);
    setSelected(null);
    const schemes = (["A", "B", "C"] as OptionId[]).map((option) => schemeFromNotes(next.opt[option].notes) || OPTIONS[option]);
    setToast(
      hasPlanGeometry(doc)
        ? `${schemes.join(" · ")} were rebuilt inside the uploaded floor plan.`
        : `${schemes.join(" · ")} are ready.`,
    );
  };
  const generate = () => generateFor(state.brief.ws);
  useEffect(() => {
    if (pendingLaunch.current !== "generate" && !readLaunch()) return;
    pendingLaunch.current = null;
    const timer = window.setTimeout(() => {
      generateFor(stateRef.current.brief.ws);
      clearLaunch();
    }, 160);
    return () => window.clearTimeout(timer);
  }, [launchTick, state.brief.W, state.brief.D, state.brief.ws, state.brief.density]);

  const placeUnderlay = (convert: boolean) => {
    if (!importing) return;
    const apply = async () => {
      const [cropX, cropY, cropW, cropH] = importing.crop;
      const width = clamp(importWidth, 2, 200);
      const scale = width / Math.max(cropW, 1);
      const height = cropH * scale;
      const underlay: Underlay = {
        src: importing.src,
        name: importing.name,
        o: cur,
        W: width,
        D: height,
        x: -cropX * scale,
        y: -cropY * scale,
        w: importing.width * scale,
        h: importing.height * scale,
        op: convert ? 0.3 : 0.45,
        labels: importing.labels,
        imageWidth: importing.width,
        imageHeight: importing.height,
        cad: importing.cad,
      };
      const next = { ...state, under: underlay, building: withDrawnCounts(state.building ?? defaultContext(project?.city), drawingFixtures(underlay)) };
      if (!convert) {
        commit(next);
        setImporting(null);
        setView("plan");
        setToast(`Drawing added under option ${cur}.`);
        return;
      }
      setToast("Reading the walls and rooms");
      try {
        const traced = await convertUnderlay(underlay);
        const brief = planBrief(clamp(underlay.W, ...FLOOR_LIMITS.W), clamp(underlay.D, ...FLOOR_LIMITS.D), state.brief, traced.shell);
        const planDoc = {
          W: underlay.W,
          D: underlay.D,
          ents: traced.entities,
          fin: doc.fin,
          notes: [`Converted from ${underlay.name}. Rooms keep drawing labels where they were read.`, ...(traced.shell?.issues ?? [])],
          ...(traced.shell ? { shell: traced.shell } : {}),
        };
        next.brief = brief;
        next.opt = planDoc.shell || !traced.entities.some(isRoom) ? (planDoc.shell ? structureOptions(planDoc) : { ...next.opt, [next.cur]: planDoc }) : next.opt;
        rememberStudioIds(Object.values(next.opt), next.vers);
        commit(next);
        setImporting(null);
        setSelected(null);
        setView("plan");
        setVerifying(planVerifyReport(planDoc, traced.walls));
        setToast(convertToast(traced));
        if (!planDoc.shell && traced.entities.some(isRoom)) void planOptions({ ...brief, W: underlay.W, D: underlay.D }, planDoc, generateSerial.current, next.building, ["A", "B", "C"]);
      } catch (error) {
        commit({ ...state, under: underlay });
        setImporting(null);
        setToast(error instanceof Error ? error.message : "The drawing could not be converted.");
      }
    };
    void apply();
  };

  const convertCurrent = async () => {
    if (!state.under || !underlayVisible(state.under, cur, doc)) return;
    setToast("Reading the walls and rooms");
    try {
      const traced = await convertUnderlay(state.under);
      const next = clone(state);
      next.building = withDrawnCounts(state.building ?? defaultContext(project?.city), drawingFixtures(state.under));
      next.brief = planBrief(clamp(state.under.W, ...FLOOR_LIMITS.W), clamp(state.under.D, ...FLOOR_LIMITS.D), state.brief, traced.shell);
      const planDoc = {
        W: state.under.W,
        D: state.under.D,
        ents: traced.entities,
        fin: doc.fin,
        notes: [`Converted from ${state.under.name}. Rooms keep drawing labels where they were read.`, ...(traced.shell?.issues ?? [])],
        ...(traced.shell ? { shell: traced.shell } : {}),
      };
      next.opt = planDoc.shell || !traced.entities.some(isRoom) ? (planDoc.shell ? structureOptions(planDoc) : { ...next.opt, [next.cur]: planDoc }) : next.opt;
      next.under = { ...state.under, o: cur, op: Math.min(state.under.op, 0.3) };
      rememberStudioIds(Object.values(next.opt), next.vers);
      commit(next);
      setSelected(null);
      setView("plan");
      setVerifying(planVerifyReport(planDoc, traced.walls));
      setToast(convertToast(traced));
      if (!planDoc.shell && traced.entities.some(isRoom)) void planOptions({ ...next.brief, W: state.under.W, D: state.under.D }, planDoc, generateSerial.current, next.building, ["A", "B", "C"]);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "The drawing could not be converted.");
    }
  };

  const furnishCurrent = () => {
    const rooms = doc.ents.filter(isRoom);
    if (!rooms.length) {
      setToast("Convert the drawing first, or add rooms from the Library.");
      return;
    }
    const brief = planBrief(doc.W, doc.D, state.brief, doc.shell);
    if (doc.shell || hasPlanGeometry(doc)) {
      if (planning) return;
      setView("plan");
      void planOptions(brief, doc, generateSerial.current, state.building, [cur]);
      return;
    }
    const furnished = compliantPlan(brief, cur, doc, generateSerial.current, state.building);
    const next = clone(state);
    next.brief = brief;
    next.opt[next.cur] = fitOut(furnished, fitFor(next));
    rememberStudioIds(Object.values(next.opt), next.vers);
    commit(next);
    setSelected(null);
    setView("plan");
    setToast(`Named rooms and placed furniture from the ${cur === "A" ? "Optimized" : cur === "C" ? "Premium" : "Balanced"} program.`);
  };

  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    setFuture((items) => [JSON.stringify({ ...slimState(state), under: state.under ?? null }), ...items]);
    setHistory((items) => items.slice(0, -1));
    const restored = createStudioState(project, JSON.parse(previous) as Partial<StudioState>);
    setState(restored);
    persist(restored);
  };

  const redo = () => {
    const nextRaw = future[0];
    if (!nextRaw) return;
    setHistory((items) => [...items, JSON.stringify({ ...slimState(state), under: state.under ?? null })]);
    setFuture((items) => items.slice(1));
    const restored = createStudioState(project, JSON.parse(nextRaw) as Partial<StudioState>);
    setState(restored);
    persist(restored);
  };

  const updateBrief = (key: keyof Brief, value: number) => {
    setState((current) => {
      const sized = { ...current.brief, [key]: clampBriefValue(key as keyof typeof LIMITS, value) };
      if (key === "ws") sized.typed = true;
      const { shell } = currentDoc(current);
      const next = { ...current, brief: shell && key === "density" ? shellBrief(shell, { ...current.brief, density: sized.density }, planFinish) : key === "W" || key === "D" ? planBrief(sized.W, sized.D, sized) : sized };
      persist(next);
      return next;
    });
  };

  const followDensity = () => {
    setState((current) => {
      const { shell } = currentDoc(current);
      if (!shell) return current;
      const next = { ...current, brief: shellBrief(shell, { ...current.brief, typed: false }, planFinish) };
      persist(next);
      return next;
    });
    setToast("Headcount set from the floor area and density. Generate to plan it.");
  };

  const updateCarpet = (areaSqft: number) => {
    const floor = studioFloorFromArea(Math.max(1, areaSqft));
    setState((current) => {
      const next = { ...current, brief: planBrief(clamp(floor.width, ...FLOOR_LIMITS.W), clamp(floor.depth, ...FLOOR_LIMITS.D), current.brief) };
      persist(next);
      return next;
    });
  };

  const applyCopilot = (text: string) => {
    const change = parseCopilot(text);
    const next = clone(state);
    if (typeof change.W === "number" && typeof change.D === "number") {
      next.brief = planBrief(clampBriefValue("W", change.W), clampBriefValue("D", change.D), state.brief);
    }
    let geometry = next.brief.W !== state.brief.W || next.brief.D !== state.brief.D;
    (Object.keys(LIMITS) as Array<keyof typeof LIMITS>).forEach((key) => {
      const value = change[key];
      if (typeof value === "number" && Number.isFinite(value)) {
        const clamped = clampBriefValue(key, value);
        if (clamped !== next.brief[key]) {
          next.brief[key] = clamped;
          if (key === "ws") next.brief.typed = true;
          if (key !== "budget") geometry = true;
        }
      }
    });
    if (change.light) next.look.light = change.light;
    if (change.floor) next.look.floor = change.floor;
    if (change.accent) next.look.acc = change.accent;
    const plan = geometry && hasPlanGeometry(state.opt[cur]) ? state.opt[cur] : null;
    if (geometry && !plan) {
      if (change.W || change.D) next.opt = compliantOptions(next.brief, 0, next.building);
      else next.opt[next.cur] = compliantLayout(next.brief, next.cur, 0, next.building);
    }
    const refinish = Boolean(change.finish && change.finish !== state.opt[cur].fin);
    if (refinish) delete next.opt[next.cur].fit;
    if (change.finish) next.opt[next.cur].fin = change.finish;
    const all = next.brief.budget !== state.brief.budget;
    for (const o of ["A", "B", "C"] as OptionId[]) next.opt[o] = all ? fitOut(next.opt[o], fitFor(next)) : ensureFitted(next.opt[o], fitFor(next));
    const changed =
      geometry ||
      Boolean(change.light || change.floor || change.accent || change.finish) ||
      next.brief.budget !== state.brief.budget;
    next.chat = [
      ...next.chat,
      { w: 1, t: text },
      {
        w: 0,
        t: copilotReply(text, changed, geometry, {
          ws: stats.ws,
          W: state.brief.W,
          D: state.brief.D,
          cost: formatInr(stats.Q.total),
        }),
      },
    ].slice(-40);
    commit(next);
    if (plan) void planOptions(next.brief, plan, 0, next.building, ["A", "B", "C"]);
  };

  const addFromLibrary = (kind: (typeof LIBRARY)[number], at?: [number, number]) => {
    const nextDoc = clone(doc);
    const mount = furnitureOf(kind)?.mount;
    const host = !at && mount === "surface" ? nearestHost(doc, doc.W / 2, doc.D / 2, selected) : null;
    const [x, y] = at ?? (host ? [host.x, host.y] : [doc.W / 2, doc.D / 2]);
    const steps = mount ? 50 : 10;
    const item = makeLibraryItem(kind, Math.round(x * steps) / steps, Math.round(y * steps) / steps);
    if (host) item.r = host.r;
    if (mount) settleMount(nextDoc, item, at ? 1.2 : Infinity);
    const layer = furnitureOf(kind)?.layer;
    if (layer && !detail[layer]) setDetail({ ...detail, [layer]: true });
    nextDoc.ents.push(item);
    replaceDoc(fitItem(nextDoc, item, building), true);
    setSelected(item.id);
    setView("plan");
  };

  const placeFromLibrary = (kind: (typeof LIBRARY)[number], clientX?: number, clientY?: number) => {
    if (clientX == null || clientY == null) {
      addFromLibrary(kind);
      return;
    }
    const mapped = planRef.current?.worldPoint(clientX, clientY);
    if (mapped) {
      addFromLibrary(kind, mapped);
      return;
    }
    window.requestAnimationFrame(() => {
      const later = planRef.current?.worldPoint(clientX, clientY);
      if (later) addFromLibrary(kind, later);
      else addFromLibrary(kind);
    });
  };

  const selectedEntity = doc.ents.find((item) => item.id === selected) ?? null;
  const fitted = useMemo(() => doc.ents.some(isFitted), [doc.ents]);
  const hasDetail = useMemo(() => doc.ents.some((item) => furnitureOf(item.k)?.layer), [doc.ents]);

  const updateSelected = (patch: Partial<LayoutDoc["ents"][number]>) => {
    if (!selected) return;
    const nextDoc = clone(doc);
    const entity = nextDoc.ents.find((item) => item.id === selected);
    if (!entity) return;
    // A new room type renames the room unless the user named it.
    if (isRoom(entity) && patch.k && (!entity.name || entity.name === ROOMS[entity.k].n)) entity.name = ROOMS[patch.k as RoomKind].n;
    Object.assign(entity, patch);
    if (isRoom(entity)) {
      keepRoom(nextDoc, entity.id);
      entity.w = clamp(Number.isFinite(entity.w) ? entity.w : 1.5, 1.5, 200);
      entity.d = clamp(Number.isFinite(entity.d) ? entity.d : 1.5, 1.5, 200);
      if (entity.poly && ("w" in patch || "d" in patch)) resizeRoomPoly(entity, entity.w, entity.d);
      entity.name = (entity.name || "").slice(0, 30);
    } else if (entity.len != null) {
      entity.len = clamp(Number.isFinite(entity.len) ? entity.len : 0.6, furnitureOf(entity.k)?.mount ? 0.2 : 0.6, 20);
    }
    if (!isRoom(entity) && entity.dep != null) entity.dep = clamp(Number.isFinite(entity.dep) ? entity.dep : 1, 0.2, 40);
    replaceDoc(isRoom(entity) && ("wall" in patch || "door" in patch || "k" in patch) ? fitOut(nextDoc, fitFor(state), true) : nextDoc, true);
  };

  /** Fittings hang on walls, so they are placed again when a room changes shape. */
  const reshapeDoc = (next: LayoutDoc) => replaceDoc(fitOut(next, fitFor(state), true), true);
  const FIXED_ROOM = "This room is part of the drawn building, so its walls stay in place.";

  const turnSelected = (quarters: number) => {
    if (!selected || !selectedEntity || !Number.isFinite(quarters)) return;
    const nextDoc = turnEntity(doc, selected, quarters);
    if (!nextDoc) setToast(FIXED_ROOM);
    else if (isRoom(selectedEntity)) reshapeDoc(nextDoc);
    else replaceDoc(nextDoc, true);
  };
  const rotateSelected = (fine = false) => turnSelected(fine ? 1 / 6 : 1);

  const shapeSelected = () => {
    const nextDoc = selected && selectedEntity ? reshapeRoom(doc, selected, footprint(selectedEntity)) : null;
    if (nextDoc) replaceDoc(nextDoc, true);
  };

  const sketchRoom = (ring: Array<[number, number]>) => {
    setSketching(false);
    const added = addPolygonRoom(doc, ring);
    if (!added) {
      setToast("That outline crosses itself or is too small. Draw the room again.");
      return;
    }
    reshapeDoc(added.doc);
    setSelected(added.id);
    setToast("Room added. Choose its type and name, or drag its corners.");
  };

  const deleteSelected = () => {
    if (!selected) return;
    if (isFixedRoom(doc, selectedEntity)) {
      setToast(FIXED_ROOM);
      return;
    }
    const nextDoc = clone(doc);
    const gone = new Set([selected]);
    // Anything without a support of its own goes with its host.
    let grew = true;
    while (grew) {
      grew = false;
      for (const item of nextDoc.ents) {
        if (item.on && gone.has(item.on) && !gone.has(item.id)) {
          gone.add(item.id);
          grew = true;
        }
      }
    }
    nextDoc.ents = nextDoc.ents.filter((item) => !gone.has(item.id));
    replaceDoc(nextDoc, true);
    setSelected(null);
  };

  const swapSelected = (otherId?: string) => {
    const target = otherId || swapWith;
    if (!selected) return;
    if (!target || target === selected) {
      setSwapPick(true);
      setToast("Click the other furniture to swap with.");
      return;
    }
    const nextDoc = swapFurniture(doc, selected, target);
    if (!nextDoc) {
      setToast("Swap works between two furniture items.");
      setSwapPick(false);
      setSwapWith(null);
      return;
    }
    replaceDoc(nextDoc, true);
    setSwapPick(false);
    setSwapWith(null);
    setToast("Furniture swapped.");
  };

  const duplicateSelected = () => {
    if (!selected) return;
    const nextDoc = clone(doc);
    const entity = nextDoc.ents.find((item) => item.id === selected);
    if (!entity) return;
    if (isFixedRoom(doc, entity)) {
      setToast(FIXED_ROOM);
      return;
    }
    const kids = carried(nextDoc, entity);
    const box = rect(entity);
    const dx = box.x + box.w * 2 <= nextDoc.W ? box.w : -box.w;
    const ids = new Map([entity, ...kids].map((item) => [item.id, nextEntityId()]));
    const copies = [entity, ...kids].map((item) => ({ ...clone(item), id: ids.get(item.id)!, ...(item.on ? { on: ids.get(item.on) ?? item.on } : {}) }));
    copies.forEach((item) => shiftEntity(item, dx, 0));
    settleMount(nextDoc, copies[0], 0);
    nextDoc.ents.push(...copies);
    replaceDoc(nextDoc, true);
    setSelected(copies[0].id);
  };

  const nudgeSelected = (dx: number, dy: number) => {
    if (!selected) return;
    const nextDoc = clone(doc);
    const entity = nextDoc.ents.find((item) => item.id === selected);
    if (!entity) return;
    if (isFixedRoom(doc, entity)) {
      setToast(FIXED_ROOM);
      return;
    }
    for (const item of [entity, ...carried(nextDoc, entity)]) shiftEntity(item, dx, dy);
    keepRoom(nextDoc, entity.id);
    settleMount(nextDoc, entity, 0);
    replaceDoc(nextDoc, true);
  };

  useStudioKeys({
    enabled: view === "plan" && Boolean(selected) && featureOn(features, "keys.edit"),
    onUndo: () => {
      if (featureOn(features, "keys.undo") && featureOn(features, "toolbar.undo")) undo();
    },
    onRedo: () => {
      if (featureOn(features, "keys.undo") && featureOn(features, "toolbar.redo")) redo();
    },
    onSave: () => {
      if (!featureOn(features, "keys.save") || !featureOn(features, "save.project")) return;
      download(`${state.meta.proj}.json`, JSON.stringify({ app: "reaim", format: 1, ...slimState(state), under: state.under }, null, 2));
    },
    onDuplicate: duplicateSelected,
    onRotate: rotateSelected,
    onDelete: deleteSelected,
    onDeselect: () => setSelected(null),
    onNudge: nudgeSelected,
  });

  const openSample = async (sample: FloorSample) => {
    setPickingSample(false);
    try {
      const file = await fileFromSample(sample);
      await openDroppedFile(file, sample);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "This sample could not be opened.");
    }
  };

  const openDroppedFile = async (file: File, sample?: FloorSample) => {
    if (!featureOn(features, "toolbar.import") && !sample) {
      setToast("Import plan is turned off in Settings.");
      return;
    }
    if (sample && !featureOn(features, "toolbar.samples")) {
      setToast("Sample plans are turned off in Settings.");
      return;
    }
    if (/\.json$/i.test(file.name) || file.type === "application/json") {
      try {
        const saved = parseProjectFile(await file.text());
        const next = createStudioState(project, saved);
        commit(next);
        setSelected(null);
        setToast(`Opened ${next.meta.proj}.`);
      } catch (error) {
        setToast(error instanceof Error ? error.message : "This is not a ViDiT project file. Choose a .json file made with Save file.");
      }
      return;
    }
    readingFile.current?.abort();
    const control = new AbortController();
    readingFile.current = control;
    setReading({ name: file.name, stage: null });
    try {
      const drawing = await readFloorPlan(file, {
        signal: control.signal,
        onStage: (stage) => {
          if (readingFile.current === control) setReading({ name: file.name, stage });
        },
      });
      if (control.signal.aborted) return;
      const catalogWidth = sample?.widthM && sample.widthM >= 2 ? sample.widthM : undefined;
      setImporting({
        ...drawing,
        suggestedWidth: catalogWidth ?? drawing.suggestedWidth,
        catalogDepth: sample?.depthM,
        scaleNote: sample
          ? sample.scale === "approximate"
            ? `Catalog start ${sample.widthM.toFixed(2)} × ${sample.depthM.toFixed(2)} m. Confirm the crop and width on this historic sheet.`
            : `Catalog size ${sample.widthM.toFixed(2)} × ${sample.depthM.toFixed(2)} m.`
          : undefined,
      });
      setImportWidth(catalogWidth ?? (drawing.suggestedWidth && drawing.suggestedWidth >= 2 ? drawing.suggestedWidth : doc.W));
    } catch (error) {
      if (!control.signal.aborted) setToast(error instanceof Error ? error.message : "This file could not be opened.");
    } finally {
      if (readingFile.current === control) {
        readingFile.current = null;
        setReading(null);
      }
    }
  };
  useEffect(() => {
    openDroppedFileRef.current = openDroppedFile;
  });

  const currentCompliance = () => (checkedDoc === doc ? sheetCompliance : { report: evaluateCompliance(doc, building), exits: effectiveExits(building, doc) });

  const saveVersion = (name: string, ts: number) => {
    const next = clone(state);
    next.vers = [
      {
        name: name || `Version ${next.vers.length + 1}`,
        ts,
        opt: next.cur,
        doc: clone(doc),
        ap: { Client: "pending", Architect: "pending", Finance: "pending" } as Record<string, ApprovalStatus>,
        compliance: snapshotReport(currentCompliance().report),
      },
      ...next.vers,
    ].slice(0, 40);
    commit(next);
  };

  const download = (filename: string, data: Blob | string) => {
    const blob = data instanceof Blob ? data : new Blob([data], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const shareStudio = async () => {
    persist(state);
    const link = studioShareLink(window.location.origin + asset(""), project?.id, view);
    const text = studioShareText(state.meta.proj, link, Boolean(project?.id));
    const payload = studioSharePayload(slimState(state), state.under ?? null);
    const file = new File([payload], `${state.meta.proj}.json`, { type: "application/json" });
    try {
      if (navigator.share) {
        const data: ShareData = project?.id ? { title: state.meta.proj, text, url: link } : { title: state.meta.proj, text, files: [file] };
        if (!data.files || navigator.canShare?.(data)) {
          await navigator.share(data);
          setToast(project?.id ? "Studio link shared." : "Layout package shared.");
          return;
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
    try {
      await navigator.clipboard.writeText(project?.id ? link : `${text}\n${payload}`);
      if (!project?.id) download(`${state.meta.proj}.json`, payload);
      setToast(project?.id ? "Studio link copied." : "Layout package copied and downloaded.");
    } catch {
      download(`${state.meta.proj}.json`, payload);
      setToast("Layout package downloaded so you can send it.");
    }
  };

  const exportCsv = () => {
    const rows = [["Item", "Quantity", "Rate", "Amount"], ...stats.Q.rows.map((row) => [row.name, String(row.q), String(row.rate), String(row.q * row.rate)])];
    download(`${state.meta.proj}-boq.csv`, rows.map((row) => row.join(",")).join("\n"));
  };

  const exportPng = async () => {
    if (view !== "3d" && view !== "render") setView("render");
    await new Promise((resolve) => window.setTimeout(resolve, 250));
    const canvas = canvasRef.current;
    if (!canvas) {
      setToast("The 3D view did not load, so there is no image to save.");
      return;
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (blob) download(`${state.meta.proj}-${view === "3d" ? "3d" : "render"}.png`, blob);
    else setToast("The image could not be made.");
  };

  const exportViewPng = async (kind: "plan" | "sheet") => {
    try {
      if (kind === "sheet") {
        const blob = await svgPng(sheetSvg(doc, state.look, state.meta, cur, false, currentCompliance()).replace('width="420mm" height="297mm"', 'width="4200" height="2970"'), 4200, 2970);
        download(`${state.meta.proj}-option-${cur}-blueprint.png`, blob);
        return;
      }
      const width = 1800;
      const height = Math.round((width * (doc.D + 5)) / (doc.W + 4.8));
      const blob = await svgPng(planSvg(doc, state.look, detail).replace("<svg ", `<svg width="${width}" height="${height}" `), width, height);
      download(`${state.meta.proj}-option-${cur}-plan.png`, blob);
    } catch {
      setToast("The image could not be made.");
    }
  };

  return (
    <div
      ref={shellRef}
      className={`studio-shell${dropOver ? " drop" : ""}${wide && view === "sheet" && !canvasFull ? " wide" : ""}${canvasFull ? " canvas-full" : ""}${canvasFull && overlayToolbar ? " has-toolbar" : ""}${canvasFull && showOptions ? " has-options" : ""}${dockTop ? " dock-top" : ""}${dockBottom ? " dock-bottom" : ""}`}
      onPointerMove={(event) => {
        if (!canvasFull) return;
        const box = event.currentTarget.getBoundingClientRect();
        const y = event.clientY - box.top;
        const overDock = (event.target as HTMLElement | null)?.closest?.(".studio-toolbar, .studio-options, .studio-dock");
        if (y <= 40 || overDock?.classList.contains("studio-toolbar") || overDock?.classList.contains("studio-dock-top")) revealDock("top");
        else if ((showOptions && y >= box.height - 40) || overDock?.classList.contains("studio-options") || overDock?.classList.contains("studio-dock-bottom")) revealDock("bottom");
        else hideDocksSoon();
      }}
      onPointerLeave={() => {
        if (canvasFull) hideDocksSoon();
      }}
      data-theme={theme}
      onDragEnter={(event) => {
        if (![...event.dataTransfer.types].includes("Files")) return;
        event.preventDefault();
        dropDepth.current += 1;
        setDropOver(true);
      }}
      onDragOver={(event) => {
        if (![...event.dataTransfer.types].includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(event) => {
        if (![...event.dataTransfer.types].includes("Files")) return;
        dropDepth.current = Math.max(0, dropDepth.current - 1);
        if (!dropDepth.current) setDropOver(false);
      }}
      onDrop={(event) => {
        if (![...event.dataTransfer.types].includes("Files")) return;
        event.preventDefault();
        dropDepth.current = 0;
        setDropOver(false);
        const file = event.dataTransfer.files[0];
        if (file) void openDroppedFile(file);
      }}
    >
      {canvasFull ? (
        <button
          type="button"
          className="studio-dock studio-dock-top"
          aria-expanded={dockTop}
          title="T peeks the toolbar"
          onClick={() => setPeekDock((current) => ({ ...current, top: !dockTop }))}
        >
          {state.meta.proj} · Tools
        </button>
      ) : null}
      <div className={`studio-toolbar${overlayToolbar ? "" : " compact"}`}>
        <div className="studio-brand">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <rect width="32" height="32" rx="8" fill="#e8a44e" />
            <path d="M8 24V8h16v16h-6M8 17h7M18 8v5" fill="none" stroke="#101722" strokeWidth="2.4" strokeLinecap="square" />
          </svg>
          <div>
            ViDiT
            <span>{state.meta.proj}</span>
          </div>
        </div>
        <div className="studio-seg studio-views" aria-label="View">
          {apiViews.filter((item) => featureShown(features, VIEW_FEATURE[item])).map((item) => (
            <button
              key={item}
              type="button"
              disabled={!featureOn(features, VIEW_FEATURE[item])}
              aria-pressed={view === item}
              onClick={() => {
                setView(item);
                if (item === "3d") setCamera("air");
                if (item === "render") setCamera("desk");
              }}
            >
              {viewLabel[item]}
            </button>
          ))}
        </div>
        <span className="grow" />
        <FeatureButton
          feature="toolbar.theme"
          type="button"
          aria-label={theme === "dark" ? "Light mode" : "Dark mode"}
          onClick={() => {
            const next = theme === "dark" ? "light" : "dark";
            setTheme(next);
            window.localStorage.setItem("reaim-theme", next);
          }}
        >
          {theme === "dark" ? "Light mode" : "Dark mode"}
        </FeatureButton>
        <FeatureButton feature="toolbar.undo" type="button" className="studio-ic" title="Undo (Ctrl+Z)" aria-label="Undo" onClick={undo} disabled={!history.length}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
        </FeatureButton>
        <FeatureButton feature="toolbar.redo" type="button" className="studio-ic" title="Redo (Ctrl+Y)" aria-label="Redo" onClick={redo} disabled={!future.length}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 5 4 4-4 4M20 9H10a6 6 0 0 0 0 12h3" /></svg>
        </FeatureButton>
        <FeatureButton feature="toolbar.import" type="button" onClick={() => fileRef.current?.click()}>
          Import plan
        </FeatureButton>
        <FeatureButton feature="toolbar.samples" type="button" onClick={() => setPickingSample(true)}>
          Sample plans
        </FeatureButton>
        {showUnderlay ? (
          <FeatureButton feature="toolbar.convert" type="button" onClick={() => void convertCurrent()}>
            Convert to 2D and 3D
          </FeatureButton>
        ) : null}
        {state.under || doc.ents.some(isRoom) ? (
          <FeatureButton feature="toolbar.furnish" type="button" onClick={furnishCurrent}>
            Name and furnish
          </FeatureButton>
        ) : null}
        <FeatureButton feature="toolbar.share" type="button" onClick={() => void shareStudio()}>
          Share
        </FeatureButton>
        <ToolbarMenus
          onSaveProject={() => download(`${state.meta.proj}.json`, JSON.stringify({ app: "reaim", format: 1, ...slimState(state), under: state.under }, null, 2))}
          onSaveVersion={() => {
            setRightTab("ver");
            setFocusVersionName(true);
          }}
          onOpenProject={() => projectRef.current?.click()}
          onExport={(kind) => {
            if (kind === "csv") exportCsv();
            else if (kind === "xlsx") download(`${state.meta.proj}-option-${cur}-boq.xlsx`, boqWorkbook(state.meta.proj, cur, stats.Q, currentCompliance().report));
            else if (kind === "svg") download(`${state.meta.proj}-option-${cur}-plan.svg`, planSvg(doc, state.look, detail));
            else if (kind === "blueprint") download(`${state.meta.proj}-option-${cur}-blueprint.svg`, sheetSvg(doc, state.look, state.meta, cur, false, currentCompliance()));
            else if (kind === "dxf") download(`${state.meta.proj}-option-${cur}-plan.dxf`, planDxf(doc, currentCompliance()));
            else if (kind === "compliance") download(`${state.meta.proj}-option-${cur}-compliance.csv`, new Blob([complianceCsv(state.meta.proj, cur, currentCompliance().report)], { type: "text/csv;charset=utf-8" }));
            else if (kind === "pdf") {
              void sheetPdf(sheetSvg(doc, state.look, state.meta, cur, false, currentCompliance())).then(
                (blob) => download(`${state.meta.proj}-option-${cur}-blueprint.pdf`, blob),
                () => setToast("This browser could not draw the PDF. Try Save SVG."),
              );
            } else if (kind === "png-sheet") void exportViewPng("sheet");
            else if (kind === "png-plan") void exportViewPng("plan");
            else void exportPng();
          }}
        />
        <FeatureButton feature="toolbar.generate" type="button" className="studio-go" disabled={planning} onClick={generate}>
          {planning ? "Planning…" : "Generate layouts"}
        </FeatureButton>
        {canvasFull ? (
          <>
            {featureShown(features, "panel.left") && !featureShown(features, "layout.panels") ? (
              <button type="button" aria-pressed={drawer === "left"} onClick={() => setDrawer((current) => (current === "left" ? null : "left"))}>
                Panels
              </button>
            ) : null}
            {featureShown(features, "panel.right") && !featureShown(features, "layout.panels") ? (
              <button type="button" aria-pressed={drawer === "right"} onClick={() => setDrawer((current) => (current === "right" ? null : "right"))}>
                Review
              </button>
            ) : null}
          </>
        ) : null}
        {isCanvasView(view) && featureShown(features, "toolbar.fullscreen") ? (
          <FeatureButton
            feature="toolbar.fullscreen"
            type="button"
            aria-pressed={canvasFull}
            title="Double-click the drawing, or press F"
            onClick={() => toggleCanvasFull(true)}
          >
            {canvasFull ? "Studio layout" : "Full screen"}
          </FeatureButton>
        ) : null}
        {canvasFull ? (
          <button type="button" aria-pressed={canvasDocks.top} onClick={() => toggleDockPin("top")}>
            {canvasDocks.top ? "Unpin tools" : "Pin tools"}
          </button>
        ) : null}
        <button
          type="button"
          className="studio-settings-link"
          onClick={() => {
            if (featureShown(features, "view.settings") && featureOn(features, "view.settings")) setView("settings");
            else router.push(settingsHref);
          }}
        >
          Settings
        </button>
        <div className="studio-user">
          <button
            type="button"
            className="studio-avatar"
            title={profileName || "Your profile"}
            aria-label="Your profile"
            aria-expanded={userOpen}
            onClick={() => setUserOpen((open) => !open)}
          >
            {(profileName || state.meta.by || "V").slice(0, 1).toUpperCase()}
          </button>
          {userOpen ? (
            <div className="studio-user-card">
              <div className="studio-who">
                <i>{(profileName || state.meta.by || "V").slice(0, 1).toUpperCase()}</i>
                <span>
                  <b>{profileName || state.meta.by || "No profile yet"}</b>
                  {profileRole || "Layout Studio"}
                </span>
              </div>
              {project?.id ? null : (
                <button
                  type="button"
                  onClick={() => {
                    leaveStudio();
                    window.location.reload();
                  }}
                >
                  Edit profile
                </button>
              )}
            </div>
          ) : null}
        </div>
        <input
          ref={projectRef}
          type="file"
          hidden
          accept=".json,application/json"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            void openDroppedFile(file);
          }}
        />
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".dwg,.pdf,.dxf,.svg,.png,.jpg,.jpeg,.webp,image/*,application/pdf,application/acad,image/vnd.dwg"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            void openDroppedFile(file);
          }}
        />
      </div>

      {showLeft ? (
      <aside className="studio-panel left">
        <div className="studio-seg">
          {(["brief", "lib", "cop"] as const).filter((tab) => featureShown(features, LEFT_TAB_FEATURE[tab])).map((tab) => (
            <button key={tab} type="button" className="tab" disabled={!featureOn(features, LEFT_TAB_FEATURE[tab]) || !featureOn(features, "panel.left")} aria-pressed={leftTab === tab} onClick={() => setLeftTab(tab)}>
              {tab === "brief" ? "Project" : tab === "lib" ? "Library" : "Copilot"}
            </button>
          ))}
        </div>
        <div className="body">
          {leftTab === "brief" ? (
            <>
              <Feature id="brief.name">
              <label>
                Project name
                <input
                  disabled={!featureOn(features, "brief.name") || !featureOn(features, "panel.left")}
                  value={state.meta.proj}
                  maxLength={40}
                  onChange={(event) => setState((current) => ({ ...current, meta: { ...current.meta, proj: event.target.value } }))}
                  onBlur={() => {
                    setState((current) => {
                      persist(current);
                      const name = current.meta.proj.trim();
                      if (project?.id && name && name !== project.name) {
                        updateProject(project.id, { name })
                          .then(() => router.refresh())
                          .catch(() => setToast("The project name could not be saved."));
                      }
                      return current;
                    });
                  }}
                />
              </label>
              </Feature>
              <Feature id="brief.by">
              <label>
                Drawn by
                <input
                  disabled={!featureOn(features, "brief.by") || !featureOn(features, "panel.left")}
                  value={state.meta.by}
                  maxLength={24}
                  onChange={(event) => setState((current) => ({ ...current, meta: { ...current.meta, by: event.target.value } }))}
                  onBlur={() => {
                    setState((current) => {
                      persist(current);
                      return current;
                    });
                  }}
                />
              </label>
              </Feature>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <Feature id="brief.area">
                <label>
                  Carpet area, sq ft
                  {space ? (
                    <input type="number" readOnly title="Clear floor inside the walls, measured from the drawing" value={Math.round(space.carpet * SQFT_PER_M2)} />
                  ) : (
                    <input type="number" min={1} step={1} disabled={!featureOn(features, "brief.area")} value={carpetSqft(state.brief.W, state.brief.D)} onChange={(event) => updateCarpet(Number(event.target.value))} />
                  )}
                </label>
                </Feature>
                <Feature id="brief.headcount">
                <label>
                  Headcount
                  <input type="number" min={LIMITS.ws[0]} max={LIMITS.ws[1]} step={1} disabled={!featureOn(features, "brief.headcount")} value={state.brief.ws} onChange={(event) => updateBrief("ws", Number(event.target.value))} />
                </label>
                </Feature>
                <Feature id="brief.density">
                <label>
                  Density, sq ft per person
                  <input type="number" min={LIMITS.density[0]} max={LIMITS.density[1]} step={1} disabled={!featureOn(features, "brief.density")} value={state.brief.density} onChange={(event) => updateBrief("density", Number(event.target.value))} />
                </label>
                </Feature>
                {!space && (
                  [
                    ["W", "Width, m", FLOOR_LIMITS.W],
                    ["D", "Depth, m", FLOOR_LIMITS.D],
                  ] as const
                ).map(([key, label, range]) => (
                  <Feature key={key} id="brief.size">
                  <label>
                    {label}
                    <input type="number" min={range[0]} max={range[1]} step={0.01} disabled={!featureOn(features, "brief.size")} value={Math.round(state.brief[key] * 1000) / 1000} onChange={(event) => updateBrief(key, Number(event.target.value))} />
                  </label>
                  </Feature>
                ))}
              </div>
              {space && space.holds !== state.brief.ws ? (
                <Feature id="brief.followDensity">
                <div className="studio-fit">
                  <span>
                    At {space.asked} sq ft per person this floor is for {space.holds} people. The brief asks for {state.brief.ws}, which is {Math.round((space.carpet * SQFT_PER_M2) / state.brief.ws)} sq ft each.
                  </span>
                  <FeatureButton feature="brief.followDensity" type="button" onClick={followDensity}>
                    Plan for {space.holds} people
                  </FeatureButton>
                </div>
                </Feature>
              ) : null}
              <p className="studio-muted">
                {state.under
                  ? `Warm-shell drawing: ${state.under.name}.`
                  : "Upload the warm-shell blueprint or CAD file so the engine can read the existing floor."}
              </p>
              <FeatureButton feature="brief.upload" type="button" onClick={() => fileRef.current?.click()}>
                {state.under ? "Replace warm-shell drawing" : "Upload warm-shell CAD or blueprint"}
              </FeatureButton>
              <Feature id="brief.program">
              <section className="studio-knowledge" aria-label="Planning program">
                <div className="studio-metric">
                  <strong>Planning program · {planned.program.name}</strong>
                  {featureShown(features, "brief.knowledge") ? <Link href="/settings?tab=knowledge">Knowledge</Link> : null}
                </div>
                <p className="studio-muted">
                  {knowledge ? `Derived from knowledge base revision ${knowledge.revision}.` : "Knowledge base offline; using built-in defaults."}
                </p>
                {space ? <SpaceBudget report={space} /> : null}
                {!space && (
                  [
                    ["Workstations", `${planned.program.seats} at ${Math.round(planned.program.density * SQFT_PER_M2)} sq ft`],
                    ["Meeting rooms", planned.program.meetings.length],
                    ["Cabins", planned.program.cabins],
                    ["Focus rooms", planned.program.focus],
                    ["Phone booths", planned.program.booths],
                    ["Aisle", `${planned.program.aisle.toFixed(2)} m`],
                    ["Budget", formatInr(planned.brief.budget)],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="studio-metric">
                    <span>{label}</span>
                    <strong>{value}</strong>
                  </div>
                ))}
              </section>
              </Feature>
              <Feature id="brief.floor">
              <label>
                Flooring
                <select disabled={!featureOn(features, "brief.floor")} value={state.look.floor} onChange={(event) => commit({ ...state, look: { ...state.look, floor: event.target.value as typeof state.look.floor } })}>
                  {Object.entries(FLOORS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              </Feature>
              <Feature id="brief.accent">
              <label>
                Accent fabric
                <select disabled={!featureOn(features, "brief.accent")} value={state.look.acc} onChange={(event) => commit({ ...state, look: { ...state.look, acc: event.target.value as typeof state.look.acc } })}>
                  {Object.keys(ACCENTS).map((key) => (
                    <option key={key} value={key}>
                      {key}
                    </option>
                  ))}
                </select>
              </label>
              </Feature>
              <Feature id="brief.light">
              <label>
                Lighting
                <select disabled={!featureOn(features, "brief.light")} value={state.look.light} onChange={(event) => commit({ ...state, look: { ...state.look, light: event.target.value as typeof state.look.light } })}>
                  {Object.entries(LIGHTS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              </Feature>
              <Feature id="brief.finish">
              <label>
                Finish, option {cur}
                <select
                  disabled={!featureOn(features, "brief.finish")}
                  value={doc.fin}
                  onChange={(event) => {
                    const next = clone(state);
                    next.opt[next.cur] = fitOut({ ...next.opt[next.cur], fin: event.target.value as typeof doc.fin }, fitFor(next));
                    commit(next);
                  }}
                >
                  {Object.entries(FINISHES).map(([key, value]) => (
                    <option key={key} value={key}>
                      {value.n}
                    </option>
                  ))}
                </select>
              </label>
              </Feature>
              <FeatureButton
                feature="brief.refit"
                type="button"
                title="Place accessories and services again around the current furniture"
                onClick={() => {
                  const refitted = fitOut(doc, fitFor(state));
                  replaceDoc(refitted, true);
                  setSelected(null);
                  setToast(`${refitted.ents.filter(isFitted).length} accessories and service points fitted. Items you placed are kept.`);
                }}
              >
                Refit accessories and services
              </FeatureButton>
              {fitted && doc.fit !== undefined && doc.fit < ({ essential: 1, signature: 2, premium: 3 } as const)[doc.fin] ? (
                <p className="studio-muted">Option {cur} uses a leaner set of accessories to stay within budget.</p>
              ) : null}
              <FeatureButton feature="brief.generate" type="button" className="studio-go" disabled={planning} onClick={generate}>
                {planning ? "Planning…" : "Generate layouts"}
              </FeatureButton>
              <p className="studio-muted">
                Each Generate click draws three new architect schemes. Current floor: {schemeFromNotes(doc.notes) || "awaiting the first scheme"}.
                A Optimized uses bench neighbourhoods, B Balanced mixes assigned desks and meetings, and C Premium opens a hospitality arrival.
              </p>
            </>
          ) : null}
          {leftTab === "lib" ? (
            <LibraryPanel look={state.look} onDragBegin={() => setView("plan")} onPlace={placeFromLibrary} />
          ) : null}
          {leftTab === "cop" ? <CopilotPanel chat={state.chat} onAsk={applyCopilot} /> : null}
        </div>
      </aside>
      ) : null}

      <main
        className="studio-stage"
        onPointerDown={(event) => {
          canvasPointer.current = {
            x: event.clientX,
            y: event.clientY,
            dragged: false,
            blocked: canvasToggleBlocked(event.target),
          };
        }}
        onPointerMove={(event) => {
          const start = canvasPointer.current;
          if (start.dragged) return;
          if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) start.dragged = true;
        }}
        onDoubleClick={(event) => {
          if (!isCanvasView(view) || !featureOn(features, "toolbar.fullscreen")) return;
          if (sketching || placingExit || canvasPointer.current.dragged || canvasPointer.current.blocked || canvasToggleBlocked(event.target)) return;
          toggleCanvasFull(true);
        }}
      >
        {view === "sheet" && featureShown(features, "view.sheet") ? (
          <SheetView doc={doc} look={state.look} meta={state.meta} option={cur} wide={wide} fullscreen={canvasFull} underlay={showUnderlay ? state.under : null} compliance={sheetCompliance} onWide={() => setWide((current) => !current)} />
        ) : null}
        {view === "plan" && featureShown(features, "view.plan") ? (
          <>
            <PlanCanvas
              ref={planRef}
              doc={doc}
              look={state.look}
              selected={selected}
              extra={swapWith}
              swapPick={swapPick}
              clashes={stats.X.flatMap((item) => [item[0], item[1]])}
              walk={layers.walk ? stats.W : false}
              layers={detail}
              dimensions={layers.dim}
              underlay={showUnderlay && !(doc.shell && state.under?.cad) ? state.under : null}
              onSelect={(id) => {
                setSelected(id);
                if (!swapPick) setSwapWith(null);
              }}
              onSwapPick={(id) => swapSelected(id)}
              onChange={replaceDoc}
              onReshape={reshapeDoc}
              sketching={sketching}
              onSketch={sketchRoom}
              onSketchCancel={() => setSketching(false)}
              compliance={complianceLayer}
              onPick={placingExit && rightTab === "comp" ? pickExit : null}
              onDropItem={(kind, x, y) => {
                if ((LIBRARY as string[]).includes(kind)) addFromLibrary(kind as (typeof LIBRARY)[number], [x, y]);
              }}
            />
            <PlanTools
              walk={layers.walk}
              dimensions={layers.dim}
              underlay={showUnderlay && state.under && !(doc.shell && state.under.cad) ? state.under.op : null}
              layers={hasDetail ? detail : undefined}
              onLayer={(layer) => setDetail((current) => ({ ...current, [layer]: !current[layer] }))}
              onWalk={() => setLayers((current) => ({ ...current, walk: !current.walk }))}
              onDimensions={() => setLayers((current) => ({ ...current, dim: !current.dim }))}
              onZoomIn={() => planRef.current?.zoomIn()}
              onZoomOut={() => planRef.current?.zoomOut()}
              onFit={() => planRef.current?.fit()}
              onUnderlay={(value) => {
                if (!state.under) return;
                commit({ ...state, under: { ...state.under, op: value } });
              }}
              onRemove={() => commit({ ...state, under: null })}
              sketching={sketching}
              onSketch={() => {
                setSelected(null);
                setSketching((current) => !current);
              }}
            />
            {sketching ? <p className="studio-note studio-note-sketch">Click each corner. Live lengths follow the zoom: metres on the fitted floor, millimetres and a ruler when you zoom in. Click the first corner or press Enter to finish, Backspace to undo a corner, Esc to cancel. Hold Shift for straight lines.</p> : null}
          </>
        ) : null}
        {(view === "3d" && featureShown(features, "view.3d")) || (view === "render" && featureShown(features, "view.render")) ? (
          <>
            <SceneView ref={sceneRef} doc={doc} look={state.look} mode={view === "render" ? "render" : "3d"} camera={camera} canvasRef={canvasRef} />
            <CameraBar
              camera={camera}
              onReset={() => sceneRef.current?.reset()}
              onCamera={(next) => {
                const kinds: Partial<Record<CameraId, string>> = {
                  rec: "reception",
                  meet: "meeting",
                  cabin: "cabin",
                  pantry: "pantry",
                  lounge: "lounge",
                };
                const kind = kinds[next];
                if (kind && !doc.ents.some((entity) => entity.k === kind)) {
                  setToast(`This layout has no ${kind}. Add one from the Library in 2D.`);
                  return;
                }
                setCamera(next);
              }}
            />
            {featureShown(features, "scene.note") ? (
            <p className="studio-note">
              {view === "3d"
                ? "Drag to orbit, scroll or pinch to zoom. Double-click to toggle full screen."
                : "Live preview, not a final photoreal render. Drag to look around, scroll to move. Double-click to toggle full screen."}
            </p>
            ) : null}
          </>
        ) : null}
        {view === "wipe" && featureShown(features, "view.wipe") ? <SliderView state={state} before={before} /> : null}
        {(view === "sheet" || view === "plan" || view === "wipe") && featureShown(features, "toolbar.fullscreen") && !sketching ? (
          <p className="studio-note studio-note-canvas">
            {canvasFull
              ? "Double-click the drawing, or press Esc, to return to the studio layout."
              : "Double-click the drawing, or press F, for full screen."}
          </p>
        ) : null}
        {view === "boq" && featureShown(features, "view.boq") ? (
          <BoqView
            option={cur}
            quantity={stats.Q}
            rates={state.rates}
            onRate={(key, value) => commit({ ...state, rates: { ...state.rates, [key]: value } })}
            onReset={() => commit({ ...state, rates: {} })}
            onExcel={() => download(`${state.meta.proj}-option-${cur}-boq.xlsx`, boqWorkbook(state.meta.proj, cur, stats.Q, currentCompliance().report))}
          />
        ) : null}
        {view === "knowledge" && featureShown(features, "view.knowledge") ? <StudioKnowledgePane /> : null}
        {view === "settings" && featureShown(features, "view.settings") ? (
          <div className="studio-page-host">
            <Suspense fallback={<p>Opening settings.</p>}>
              <StudioSettings embedded onBack={() => setView(firstVisibleView(features, "plan"))} />
            </Suspense>
          </div>
        ) : null}
        {view === "compare" && featureShown(features, "view.compare") ? (
          <CompareView
            state={state}
            allStats={allStats}
            fixing={fixing}
            outcomes={outcomes}
            onAutoFix={() => autoFix(true)}
            onUse={(option) => {
              commit({ ...state, cur: option });
              setView("plan");
            }}
          />
        ) : null}
        {selectedEntity && view === "plan" ? (
          <Inspector
            entity={selectedEntity}
            attached={doc.ents.filter((item) => item.on === selectedEntity.id)}
            host={selectedEntity.on ? (doc.ents.find((item) => item.id === selectedEntity.on) ?? null) : null}
            onSelect={setSelected}
            onChange={updateSelected}
            fixed={isFixedRoom(doc, selectedEntity)}
            onRotate={() => rotateSelected()}
            onAngle={(degrees) => turnSelected(degrees / 90 - selectedEntity.r)}
            onShape={shapeSelected}
            onDuplicate={duplicateSelected}
            onSwap={() => swapSelected()}
            onDelete={deleteSelected}
          />
        ) : null}
        {verifying && featureShown(features, "dialog.verify") ? (
          <VerifyDialog
            report={verifying}
            onConfirm={() => {
              setVerifying(null);
              setToast("Walls, scale and details confirmed.");
            }}
            onEdit={() => setVerifying(null)}
          />
        ) : null}
        {pickingSample && featureShown(features, "dialog.samples") ? <SampleGallery onPick={(sample) => void openSample(sample)} onCancel={() => setPickingSample(false)} /> : null}
        {importing && featureShown(features, "dialog.import") ? (
          <ImportDialog
            plan={importing}
            width={importWidth}
            onWidth={setImportWidth}
            onCrop={(crop) => setImporting((current) => (current ? { ...current, crop } : current))}
            onRotate={() => {
              void rotateImported(importing).then((next) => {
                setImporting(next);
                if (next.suggestedWidth && next.suggestedWidth >= 2) setImportWidth(next.suggestedWidth);
              });
            }}
            onPage={(page) => {
              if (!importing.pdf) return;
              void renderPdfPage(importing.pdf, page).then(async (rendered) => {
                const crop = await guessFloorCrop(rendered.src, rendered.width, rendered.height);
                const labels = importing.pdf ? await readPdfLabels(importing.pdf, page, rendered.width, rendered.height).catch(() => []) : importing.labels;
                const size = importing.pdf ? await readPdfSize(importing.pdf, page).catch(() => ({ width: undefined, depth: undefined })) : { width: undefined, depth: undefined };
                setImporting({
                  ...importing,
                  src: rendered.src,
                  width: rendered.width,
                  height: rendered.height,
                  page,
                  pages: rendered.pages,
                  crop: [crop[0], crop[1], crop[2], crop[3]],
                  labels,
                  suggestedWidth: size.width ?? importing.suggestedWidth,
                  suggestedDepth: size.depth ?? importing.suggestedDepth,
                  cropLocked: crop[2] < rendered.width * 0.98 || crop[3] < rendered.height * 0.98,
                  unread: !(labels && labels.length) && !((size.width ?? importing.suggestedWidth) && (size.width ?? importing.suggestedWidth)! >= 2),
                });
                if (size.width && size.width >= 2) setImportWidth(size.width);
              });
            }}
            onConvert={() => placeUnderlay(true)}
            onBackground={() => placeUnderlay(false)}
            onCancel={() => setImporting(null)}
          />
        ) : null}
        {reading ? (
          <div className="studio-toast studio-reading" role="status">
            <span className="studio-reading-bar" aria-hidden="true" />
            <span>
              <strong>{reading.name}</strong>
              {reading.stage ? CAD_STAGES[reading.stage] : "Opening the file"}
            </span>
            <button type="button" onClick={() => readingFile.current?.abort()}>
              Cancel
            </button>
          </div>
        ) : planning ? (
          <div className="studio-toast studio-reading" role="status">
            <span className="studio-reading-bar" aria-hidden="true" />
            <span>
              <strong>Planning the floor</strong>
              {planReady.length ? `Option ${planReady.join(", ")} ready` : "The page stays usable while each option is drawn"}
            </span>
            <button type="button" onClick={() => planningRun.current?.abort()}>
              Cancel
            </button>
          </div>
        ) : toast ? (
          <div className="studio-toast">{toast}</div>
        ) : null}
      </main>

      {showRight ? (
      <aside className="studio-panel right">
        <div className="studio-seg">
          {featureShown(features, "tab.insights") ? (
          <button type="button" className="tab" disabled={!featureOn(features, "tab.insights")} aria-pressed={rightTab === "ins"} onClick={() => { setRightTab("ins"); setFocusVersionName(false); }}>
            Insights
          </button>
          ) : null}
          {featureShown(features, "tab.comp") ? (
          <button type="button" className="tab" disabled={!featureOn(features, "tab.comp")} aria-pressed={rightTab === "comp"} onClick={() => setRightTab("comp")}>
            Compliance{compliance.counts.fail ? ` (${compliance.counts.fail})` : ""}
          </button>
          ) : null}
          {featureShown(features, "tab.meas") ? (
          <button type="button" className="tab" disabled={!featureOn(features, "tab.meas")} aria-pressed={rightTab === "meas"} onClick={() => setRightTab("meas")}>
            Measurements
          </button>
          ) : null}
          {featureShown(features, "tab.ver") ? (
          <button type="button" className="tab" disabled={!featureOn(features, "tab.ver")} aria-pressed={rightTab === "ver"} onClick={() => setRightTab("ver")}>
            Versions
          </button>
          ) : null}
        </div>
        <div className="body">
          {rightTab === "ins" && featureShown(features, "tab.insights") ? (
            <InsightsPanel
              option={cur}
              budget={state.brief.budget}
              stats={stats}
              intelligence={intelligence}
              review={review}
              notes={doc.notes}
              onClash={(id) => {
                setSelected(id);
                setView("plan");
              }}
            />
          ) : rightTab === "comp" && featureShown(features, "tab.comp") ? (
            <CompliancePanel
              report={compliance}
              context={building}
              exits={exits}
              floor={doc}
              focused={focusedRule}
              placing={placingExit}
              offline={!compliancePacks}
              entityLabel={(id) => {
                const entity = doc.ents.find((item) => item.id === id);
                return entity ? entityName(entity) : id;
              }}
              onContext={updateBuilding}
              onFocus={(topic) => {
                setFocusedRule(topic);
                if (topic) setView("plan");
              }}
              onEntity={(id) => {
                setSelected(id);
                setView("plan");
              }}
              onPlace={(placing) => {
                setPlacingExit(placing);
                if (placing) {
                  setSelected(null);
                  setView("plan");
                }
              }}
              onRepair={repairCurrent}
              onGenerate={generate}
              onApply={applyCurrent}
              onAutoFix={autoFix}
              fixing={fixing}
              outcomes={outcomes}
              onCloseOutcomes={() => setFixed(null)}
              onHeadcount={generateFor}
              views={verifyViews}
              onViews={setVerifyViews}
            />
          ) : rightTab === "meas" && featureShown(features, "tab.meas") ? (
            <MeasurementsPanel
              report={measurePlan(doc, stats)}
              onRoom={(id) => {
                setSelected(id);
                setView("plan");
              }}
            />
          ) : (
            <VersionPanel
              versions={state.vers}
              look={state.look}
              focusName={focusVersionName}
              onSave={(name) => {
                saveVersion(name, new Date().getTime());
                setFocusVersionName(false);
              }}
              onRestore={(version) => {
                const next = clone(state);
                next.opt[version.opt] = ensureFitted(clone(version.doc), fitFor(next));
                next.cur = version.opt;
                rememberStudioIds(Object.values(next.opt), next.vers);
                commit(next);
              }}
              onApprove={(index, role, status) => {
                const next = clone(state);
                next.vers[index] = { ...next.vers[index], ap: { ...next.vers[index].ap, [role]: status } };
                commit(next);
              }}
            />
          )}
        </div>
        <FeatureButton
          feature="panel.reset"
          type="button"
          onClick={async () => {
            if (!window.confirm("Clear every layout and start with an empty floor?")) return;
            readingFile.current?.abort();
            planningRun.current?.abort();
            clearStudioCache(project?.id);
            if (project?.id) await clearRemoteStudio(project.id);
            const next = createStudioState(project);
            stateRef.current = next;
            setState(next);
            persist(next);
            setSelected(null);
            setSwapPick(false);
            setSwapWith(null);
            setSketching(false);
            setHistory([]);
            setFuture([]);
            setBefore(null);
            setImporting(null);
            setReading(null);
            setPlanning(false);
            setPlanReady([]);
            setFixed(null);
            setVerifying(null);
            setFocusedRule(null);
            setPlacingExit(false);
            setPickingSample(false);
            setImportWidth(next.brief.W);
            setToast("Studio cleared. The floor is empty.");
          }}
        >
          Clear all
        </FeatureButton>
      </aside>
      ) : null}

      {canvasFull && showOptions ? (
        <button
          type="button"
          className="studio-dock studio-dock-bottom"
          aria-expanded={dockBottom}
          title="O peeks options A, B, and C"
          onClick={() => setPeekDock((current) => ({ ...current, bottom: !dockBottom }))}
        >
          Option {cur} · A B C
        </button>
      ) : null}
      {showOptions ? (
      <div className="studio-options">
        {canvasFull ? (
          <button type="button" className="studio-dock-pin" aria-pressed={canvasDocks.bottom} onClick={() => toggleDockPin("bottom")}>
            {canvasDocks.bottom ? "Unpin options" : "Pin options"}
          </button>
        ) : null}
        {(["A", "B", "C"] as OptionId[]).filter((option) => featureShown(features, OPTION_FEATURE[option])).map((option) => (
          <button
            key={option}
            type="button"
            className="studio-option"
            disabled={!featureOn(features, OPTION_FEATURE[option])}
            aria-pressed={cur === option}
            onClick={() => {
              commit({ ...state, cur: option });
              setSelected(null);
            }}
          >
            <span dangerouslySetInnerHTML={{ __html: thumbnailSvg(state.opt[option], option, state.look) }} />
            <span>
              <strong>
                <i className={`studio-letter studio-letter-${option}`}>{option}</i>
                {OPTIONS[option] === "Optimized" ? "Efficient" : OPTIONS[option]}
              </strong>
              <div className="studio-muted">
                {schemeFromNotes(state.opt[option].notes) || OPTIONS[option]}
              </div>
              <div className="studio-muted">
                {allStats[option].ws} seats · {formatInr(allStats[option].Q.total)} · {allStats[option].score.toFixed(1)} / 10
              </div>
            </span>
          </button>
        ))}
      </div>
      ) : null}
    </div>
  );
}
