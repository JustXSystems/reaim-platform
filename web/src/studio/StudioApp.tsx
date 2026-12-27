"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  ACCENTS,
  clamp,
  clone,
  FINISHES,
  FLOORS,
  formatInr,
  FURNITURE,
  isRoom,
  LIBRARY,
  LIGHTS,
  LIMITS,
  OPTIONS,
  ROOMS,
} from "./catalog";
import { metrics } from "./analysis";
import { clampBriefValue, parseCopilot } from "./copilot";
import { createStudioState, currentDoc, parseProjectFile, slimState } from "./document";
import { libraryIcon, thumbnailSvg } from "./draw";
import { boqWorkbook, planDxf } from "./exportPlan";
import { ImportDialog } from "./ImportDialog";
import { readFloorPlan, renderPdfPage, rotateImported, type ImportedPlan } from "./importPlan";
import { convertUnderlay, inkBounds } from "./tracePlan";
import { inside, rect } from "./geometry";
import { nextEntityId } from "./ids";
import { generateOptions, layoutFromBrief, makeLibraryItem } from "./layout";
import { PlanCanvas, type PlanCanvasHandle } from "./PlanCanvas";
import { PlanTools } from "./PlanTools";
import { clearRemoteStudio, loadRemoteStudio, readCache, readUnderlayCache, saveRemoteStudio, writeCache } from "./persist";
import { SceneView } from "./SceneView";
import { planSvg, sheetPdf, sheetSvg } from "./sheet";
import { SheetView } from "./SheetView";
import { Inspector } from "./Inspector";
import { SliderView } from "./SliderView";
import { VersionPanel } from "./VersionPanel";
import "./studio.css";
import { useStudioKeys } from "./useStudioKeys";
import type { ApprovalStatus, Brief, LayoutDoc, OptionId, ProjectBriefInput, StudioState, Underlay, ViewId } from "./types";

const apiViews: ViewId[] = ["sheet", "plan", "3d", "render", "boq", "compare", "wipe"];
const viewLabel: Record<ViewId, string> = {
  sheet: "Blueprint",
  plan: "2D",
  "3d": "3D",
  render: "Render",
  boq: "BOQ",
  compare: "Compare",
  wipe: "Slider",
};

export function StudioApp({
  project,
  initialDocument,
  initialUnderlay,
}: {
  project?: ProjectBriefInput;
  initialDocument?: Partial<StudioState> | null;
  initialUnderlay?: Underlay | null;
}) {
  const [state, setState] = useState<StudioState>(() => createStudioState(project, initialDocument));
  const [view, setView] = useState<ViewId>("plan");
  const [leftTab, setLeftTab] = useState<"brief" | "lib" | "cop">("brief");
  const [rightTab, setRightTab] = useState<"ins" | "ver">("ins");
  const [selected, setSelected] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [future, setFuture] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [importing, setImporting] = useState<ImportedPlan | null>(null);
  const [importWidth, setImportWidth] = useState(state.brief.W);
  const saveTimer = useRef<number>(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const projectRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const planRef = useRef<PlanCanvasHandle>(null);
  const hydrated = useRef(false);
  const [layers, setLayers] = useState({ dim: true, walk: false });

  const doc = currentDoc(state);
  const stats = useMemo(() => metrics(doc, state.look, state.rates, state.brief.budget), [doc, state.look, state.rates, state.brief.budget]);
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
      saveRemoteStudio(project.id!, next).catch(() => undefined);
    }, 400);
  };

  const commit = (next: StudioState, snapshot = true) => {
    if (snapshot) {
      const current = JSON.stringify({ ...slimState(state), under: state.under ?? null });
      setHistory((items) => [...items.slice(-59), current]);
      setFuture([]);
    }
    setState(next);
    persist(next);
  };

  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    const restore = async () => {
      let saved = initialDocument ?? null;
      let underlay = initialUnderlay ?? null;
      if (project?.id) {
        const remote = await loadRemoteStudio(project.id);
        if (remote?.document?.opt) {
          saved = remote.document;
          underlay = remote.underlay;
        }
      }
      saved ??= readCache(project?.id);
      underlay ??= readUnderlayCache(project?.id);
      if (saved?.opt?.B) {
        const next = createStudioState(project, { ...saved, under: underlay });
        setState(next);
      }
    };
    restore().catch(() => undefined);
  }, [initialDocument, initialUnderlay, project]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const replaceDoc = (nextDoc: LayoutDoc, shouldCommit: boolean) => {
    const next = { ...state, opt: { ...state.opt, [state.cur]: nextDoc } };
    if (shouldCommit) commit(next);
    else setState(next);
  };

  const generate = () => {
    const next = { ...state, opt: generateOptions(state.brief) };
    commit(next);
    setSelected(null);
    setToast("Three layout options are ready.");
  };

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
        o: state.cur,
        W: width,
        D: height,
        x: -cropX * scale,
        y: -cropY * scale,
        w: importing.width * scale,
        h: importing.height * scale,
        op: convert ? 0.3 : 0.45,
      };
      const next = { ...state, under: underlay };
      if (!convert) {
        commit(next);
        setImporting(null);
        setView("plan");
        setToast(`Drawing added under option ${state.cur}.`);
        return;
      }
      setToast("Reading the walls and rooms");
      try {
        const traced = await convertUnderlay(underlay);
        next.opt = {
          ...next.opt,
          [next.cur]: {
            W: underlay.W,
            D: underlay.D,
            ents: traced.entities,
            fin: doc.fin,
            notes: [`Converted from ${underlay.name}. Check it against the drawing.`],
          },
        };
        next.brief = {
          ...next.brief,
          W: clamp(underlay.W, ...LIMITS.W),
          D: clamp(underlay.D, ...LIMITS.D),
        };
        commit(next);
        setImporting(null);
        setSelected(null);
        setView("plan");
        setToast(
          traced.entities.length
            ? `Converted ${traced.rooms} room${traced.rooms === 1 ? "" : "s"} and ${traced.walls} separate wall${traced.walls === 1 ? "" : "s"}.`
            : "No walls were found. Check the scale, or draw rooms from the Library.",
        );
      } catch (error) {
        commit({ ...state, under: underlay });
        setImporting(null);
        setToast(error instanceof Error ? error.message : "The drawing could not be converted.");
      }
    };
    void apply();
  };

  const convertCurrent = async () => {
    if (!state.under) return;
    setToast("Reading the walls and rooms");
    try {
      const traced = await convertUnderlay(state.under);
      const next = clone(state);
      next.opt[next.cur] = {
        W: state.under.W,
        D: state.under.D,
        ents: traced.entities,
        fin: doc.fin,
        notes: [`Converted from ${state.under.name}. Check it against the drawing.`],
      };
      next.brief = {
        ...next.brief,
        W: clamp(state.under.W, ...LIMITS.W),
        D: clamp(state.under.D, ...LIMITS.D),
      };
      next.under = { ...state.under, o: state.cur, op: Math.min(state.under.op, 0.3) };
      commit(next);
      setSelected(null);
      setView("plan");
      setToast(
        traced.entities.length
          ? `Converted ${traced.rooms} room${traced.rooms === 1 ? "" : "s"} and ${traced.walls} separate wall${traced.walls === 1 ? "" : "s"}.`
          : "No walls were found. Check the scale, or draw rooms from the Library.",
      );
    } catch (error) {
      setToast(error instanceof Error ? error.message : "The drawing could not be converted.");
    }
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
      const next = { ...current, brief: { ...current.brief, [key]: clampBriefValue(key, value) } };
      persist(next);
      return next;
    });
  };

  const applyCopilot = (text: string) => {
    const change = parseCopilot(text);
    const next = clone(state);
    let geometry = false;
    (Object.keys(LIMITS) as Array<keyof typeof LIMITS>).forEach((key) => {
      const value = change[key];
      if (typeof value === "number" && Number.isFinite(value)) {
        const clamped = clampBriefValue(key, value);
        if (clamped !== next.brief[key]) {
          next.brief[key] = clamped;
          if (key !== "budget") geometry = true;
        }
      }
    });
    if (change.light) next.look.light = change.light;
    if (change.floor) next.look.floor = change.floor;
    if (change.accent) next.look.acc = change.accent;
    if (geometry) {
      if (change.W || change.D) next.opt = generateOptions(next.brief);
      else next.opt[next.cur] = layoutFromBrief(next.brief, next.cur);
    }
    if (change.finish) next.opt[next.cur].fin = change.finish;
    next.chat = [...next.chat, { w: 1, t: text }, { w: 0, t: geometry ? "The layout was redrawn from the updated brief." : "I updated the brief." }].slice(-40);
    commit(next);
  };

  const addFromLibrary = (kind: (typeof LIBRARY)[number]) => {
    const nextDoc = clone(doc);
    const item = makeLibraryItem(kind, doc.W / 2, doc.D / 2);
    nextDoc.ents.push(item);
    replaceDoc(nextDoc, true);
    setSelected(item.id);
    setView("plan");
  };

  const selectedEntity = doc.ents.find((item) => item.id === selected) ?? null;

  const updateSelected = (patch: Partial<LayoutDoc["ents"][number]>) => {
    if (!selected) return;
    const nextDoc = clone(doc);
    const entity = nextDoc.ents.find((item) => item.id === selected);
    if (!entity) return;
    Object.assign(entity, patch);
    if (isRoom(entity)) {
      entity.w = clamp(Number.isFinite(entity.w) ? entity.w : 1.5, 1.5, 40);
      entity.d = clamp(Number.isFinite(entity.d) ? entity.d : 1.5, 1.5, 40);
      entity.name = (entity.name || "").slice(0, 30);
    } else if (entity.len != null) {
      entity.len = clamp(Number.isFinite(entity.len) ? entity.len : 0.6, 0.6, 20);
    }
    replaceDoc(nextDoc, true);
  };

  const rotateSelected = () => {
    if (!selected) return;
    const nextDoc = clone(doc);
    const entity = nextDoc.ents.find((item) => item.id === selected);
    if (entity && !isRoom(entity)) entity.r = (entity.r + 1) & 3;
    replaceDoc(nextDoc, true);
  };

  const deleteSelected = () => {
    if (!selected) return;
    const nextDoc = clone(doc);
    nextDoc.ents = nextDoc.ents.filter((item) => item.id !== selected);
    replaceDoc(nextDoc, true);
    setSelected(null);
  };

  const duplicateSelected = () => {
    if (!selected) return;
    const nextDoc = clone(doc);
    const entity = nextDoc.ents.find((item) => item.id === selected);
    if (!entity) return;
    const kids = isRoom(entity) ? nextDoc.ents.filter((item) => !isRoom(item) && inside(rect(item), rect(entity), 0.1)) : [];
    const box = rect(entity);
    const dx = box.x + box.w * 2 <= nextDoc.W ? box.w : -box.w;
    const copies = [entity, ...kids].map((item) => ({ ...clone(item), id: nextEntityId(), x: item.x + dx }));
    nextDoc.ents.push(...copies);
    replaceDoc(nextDoc, true);
    setSelected(copies[0].id);
  };

  const nudgeSelected = (dx: number, dy: number) => {
    if (!selected) return;
    const nextDoc = clone(doc);
    const entity = nextDoc.ents.find((item) => item.id === selected);
    if (!entity) return;
    const kids = isRoom(entity) ? nextDoc.ents.filter((item) => !isRoom(item) && inside(rect(item), rect(entity), 0.1)) : [];
    for (const item of [entity, ...kids]) {
      item.x = Math.round((item.x + dx) * 100) / 100;
      item.y = Math.round((item.y + dy) * 100) / 100;
    }
    replaceDoc(nextDoc, true);
  };

  useStudioKeys({
    enabled: view === "plan" && Boolean(selected),
    onUndo: undo,
    onRedo: redo,
    onDuplicate: duplicateSelected,
    onRotate: rotateSelected,
    onDelete: deleteSelected,
    onDeselect: () => setSelected(null),
    onNudge: nudgeSelected,
  });

  const saveVersion = (name: string, ts: number) => {
    const next = clone(state);
    next.vers = [
      {
        name: name || `Version ${next.vers.length + 1}`,
        ts,
        opt: next.cur,
        doc: clone(doc),
        ap: { Client: "pending", Architect: "pending", Finance: "pending" } as Record<string, ApprovalStatus>,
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

  return (
    <div className="studio-shell">
      <div className="studio-toolbar">
        <strong>{state.meta.proj}</strong>
        <div className="studio-seg" aria-label="View">
          {apiViews.map((item) => (
            <button key={item} type="button" aria-pressed={view === item} onClick={() => setView(item)}>
              {viewLabel[item]}
            </button>
          ))}
        </div>
        <span className="grow" />
        <button type="button" onClick={undo} disabled={!history.length}>
          Undo
        </button>
        <button type="button" onClick={redo} disabled={!future.length}>
          Redo
        </button>
        <button type="button" onClick={() => fileRef.current?.click()}>
          Import plan
        </button>
        {state.under ? (
          <button type="button" onClick={() => void convertCurrent()}>
            Convert to 2D and 3D
          </button>
        ) : null}
        <button type="button" onClick={() => download(`${state.meta.proj}.json`, JSON.stringify({ app: "reaim", format: 1, ...slimState(state), under: state.under }, null, 2))}>
          Save file
        </button>
        <button type="button" onClick={() => projectRef.current?.click()}>
          Open file
        </button>
        <button type="button" onClick={exportCsv}>
          CSV
        </button>
        <button type="button" onClick={() => download(`${state.meta.proj}-option-${state.cur}-boq.xlsx`, boqWorkbook(state.meta.proj, state.cur, stats.Q))}>
          Excel
        </button>
        <button type="button" onClick={() => download(`${state.meta.proj}-option-${state.cur}-plan.svg`, planSvg(doc, state.look))}>
          SVG
        </button>
        <button type="button" onClick={() => download(`${state.meta.proj}-option-${state.cur}-plan.dxf`, planDxf(doc))}>
          DXF
        </button>
        <button
          type="button"
          onClick={() => {
            void sheetPdf(sheetSvg(doc, state.look, state.meta, state.cur)).then(
              (blob) => download(`${state.meta.proj}-option-${state.cur}-blueprint.pdf`, blob),
              () => setToast("This browser could not draw the PDF. Try Save SVG."),
            );
          }}
        >
          PDF
        </button>
        <button type="button" onClick={() => void exportPng()}>
          PNG
        </button>
        <button type="button" className="studio-go" onClick={generate}>
          Generate layouts
        </button>
        <input
          ref={projectRef}
          type="file"
          hidden
          accept=".json,application/json"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            try {
              const saved = parseProjectFile(await file.text());
              const next = createStudioState(project, saved);
              commit(next);
              setSelected(null);
              setToast(`Opened ${next.meta.proj}.`);
            } catch (error) {
              setToast(error instanceof Error ? error.message : "This is not a ReAIM project file. Choose a .json file made with Save file.");
            }
          }}
        />
        <input
          ref={fileRef}
          type="file"
          hidden
          accept=".pdf,.dxf,.png,.jpg,.jpeg,.webp,image/*,application/pdf"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            try {
              const drawing = await readFloorPlan(file);
              setImporting(drawing);
              setImportWidth(drawing.suggestedWidth && drawing.suggestedWidth >= 2 ? drawing.suggestedWidth : doc.W);
            } catch (error) {
              setToast(error instanceof Error ? error.message : "This file could not be opened.");
            }
          }}
        />
      </div>

      <aside className="studio-panel left">
        <div className="studio-seg">
          {(["brief", "lib", "cop"] as const).map((tab) => (
            <button key={tab} type="button" className="tab" aria-pressed={leftTab === tab} onClick={() => setLeftTab(tab)}>
              {tab === "brief" ? "Project" : tab === "lib" ? "Library" : "Copilot"}
            </button>
          ))}
        </div>
        <div className="body">
          {leftTab === "brief" ? (
            <>
              <label>
                Project name
                <input
                  value={state.meta.proj}
                  maxLength={40}
                  onChange={(event) => setState((current) => ({ ...current, meta: { ...current.meta, proj: event.target.value } }))}
                  onBlur={() => {
                    setState((current) => {
                      persist(current);
                      return current;
                    });
                  }}
                />
              </label>
              <label>
                Drawn by
                <input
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
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {(
                  [
                    ["W", "Width, m", LIMITS.W],
                    ["D", "Depth, m", LIMITS.D],
                    ["ws", "Workstations", LIMITS.ws],
                    ["meet", "Meeting rooms", LIMITS.meet],
                    ["cab", "Cabins", LIMITS.cab],
                    ["booth", "Phone booths", LIMITS.booth],
                  ] as const
                ).map(([key, label, range]) => (
                  <label key={key}>
                    {label}
                    <input type="number" min={range[0]} max={range[1]} value={state.brief[key]} onChange={(event) => updateBrief(key, Number(event.target.value))} />
                  </label>
                ))}
              </div>
              <label>
                Budget, ₹ lakh
                <input type="number" min={10} max={5000} value={state.brief.budget / 1e5} onChange={(event) => updateBrief("budget", Number(event.target.value) * 1e5)} />
              </label>
              <label>
                Flooring
                <select value={state.look.floor} onChange={(event) => commit({ ...state, look: { ...state.look, floor: event.target.value as typeof state.look.floor } })}>
                  {Object.entries(FLOORS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Accent fabric
                <select value={state.look.acc} onChange={(event) => commit({ ...state, look: { ...state.look, acc: event.target.value as typeof state.look.acc } })}>
                  {Object.keys(ACCENTS).map((key) => (
                    <option key={key} value={key}>
                      {key}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Lighting
                <select value={state.look.light} onChange={(event) => commit({ ...state, look: { ...state.look, light: event.target.value as typeof state.look.light } })}>
                  {Object.entries(LIGHTS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Finish, option {state.cur}
                <select
                  value={doc.fin}
                  onChange={(event) => {
                    const next = clone(state);
                    next.opt[next.cur].fin = event.target.value as typeof doc.fin;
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
              <button type="button" className="studio-go" onClick={generate}>
                Generate layouts
              </button>
            </>
          ) : null}
          {leftTab === "lib" ? (
            <div className="studio-lib">
              {LIBRARY.map((kind) => (
                <button key={kind} type="button" onClick={() => addFromLibrary(kind)}>
                  <span dangerouslySetInnerHTML={{ __html: libraryIcon(kind, state.look) }} />
                  {kind in ROOMS ? ROOMS[kind as keyof typeof ROOMS].n : FURNITURE[kind as keyof typeof FURNITURE].n}
                </button>
              ))}
            </div>
          ) : null}
          {leftTab === "cop" ? (
            <>
              <div className="studio-chat">
                {state.chat.map((message, index) => (
                  <p key={`${message.t}-${index}`} className={message.w ? "me" : undefined}>
                    {message.t}
                  </p>
                ))}
              </div>
              <form
                className="studio-ask"
                onSubmit={(event: FormEvent<HTMLFormElement>) => {
                  event.preventDefault();
                  const input = event.currentTarget.elements.namedItem("ask") as HTMLInputElement;
                  if (input.value.trim()) applyCopilot(input.value.trim());
                  input.value = "";
                }}
              >
                <input name="ask" placeholder="Describe a change" />
                <button className="studio-go" type="submit">
                  Send
                </button>
              </form>
            </>
          ) : null}
        </div>
      </aside>

      <main className="studio-stage">
        {view === "sheet" ? <SheetView doc={doc} look={state.look} meta={state.meta} option={state.cur} /> : null}
        {view === "plan" ? (
          <>
            <PlanCanvas
              ref={planRef}
              doc={doc}
              look={state.look}
              selected={selected}
              clashes={stats.X.flatMap((item) => [item[0], item[1]])}
              walk={layers.walk ? stats.W : false}
              dimensions={layers.dim}
              underlay={state.under}
              onSelect={setSelected}
              onChange={replaceDoc}
            />
            <PlanTools
              walk={layers.walk}
              dimensions={layers.dim}
              underlay={state.under ? state.under.op : null}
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
            />
          </>
        ) : null}
        {view === "3d" || view === "render" ? <SceneView doc={doc} look={state.look} mode={view === "render" ? "render" : "3d"} canvasRef={canvasRef} /> : null}
        {view === "wipe" ? <SliderView state={state} /> : null}
        {view === "boq" ? (
          <div className="studio-page">
            <h1>Bill of quantities</h1>
            <p>Option {state.cur}, measured from the plan.</p>
            <table className="studio-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="n">Quantity</th>
                  <th className="n">Rate ₹</th>
                  <th className="n">Amount</th>
                </tr>
              </thead>
              <tbody>
                {stats.Q.rows.map((row) => (
                  <tr key={row.key}>
                    <td>{row.name}</td>
                    <td className="n">
                      {row.q.toFixed(1)} {row.unit}
                    </td>
                    <td className="n">
                      <input
                        type="number"
                        min={0}
                        value={row.rate}
                        onChange={(event) => commit({ ...state, rates: { ...state.rates, [row.key]: Number(event.target.value) } })}
                      />
                    </td>
                    <td className="n">{formatInr(row.q * row.rate)}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={3}>GST 18%</td>
                  <td className="n">{formatInr(stats.Q.gst)}</td>
                </tr>
                <tr>
                  <td colSpan={3}>
                    <strong>Total</strong>
                  </td>
                  <td className="n">
                    <strong>{formatInr(stats.Q.total)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : null}
        {view === "compare" ? (
          <div className="studio-page" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16 }}>
            {(["A", "B", "C"] as OptionId[]).map((option) => (
              <div key={option}>
                <div dangerouslySetInnerHTML={{ __html: thumbnailSvg(state.opt[option], option, state.look) }} />
                <h2>
                  {option} · {OPTIONS[option]}
                </h2>
                <p>{allStats[option].ws} seats</p>
                <p>{formatInr(allStats[option].Q.total)}</p>
                <p>Score {allStats[option].score.toFixed(1)}</p>
                <button
                  type="button"
                  onClick={() => {
                    commit({ ...state, cur: option });
                    setView("plan");
                  }}
                >
                  Open option {option}
                </button>
              </div>
            ))}
          </div>
        ) : null}
        {selectedEntity && view === "plan" ? (
          <Inspector
            entity={selectedEntity}
            onChange={updateSelected}
            onRotate={rotateSelected}
            onDuplicate={duplicateSelected}
            onDelete={deleteSelected}
          />
        ) : null}
        {importing ? (
          <ImportDialog
            plan={importing}
            width={importWidth}
            onWidth={setImportWidth}
            onCrop={(crop) => setImporting((current) => (current ? { ...current, crop } : current))}
            onRotate={() => {
              void rotateImported(importing).then(setImporting);
            }}
            onPage={(page) => {
              if (!importing.pdf) return;
              void renderPdfPage(importing.pdf, page).then(async (rendered) => {
                const crop = await inkBounds(rendered.src, rendered.width, rendered.height);
                setImporting({
                  ...importing,
                  src: rendered.src,
                  width: rendered.width,
                  height: rendered.height,
                  page,
                  pages: rendered.pages,
                  crop: [crop[0], crop[1], crop[2], crop[3]],
                });
              });
            }}
            onConvert={() => placeUnderlay(true)}
            onBackground={() => placeUnderlay(false)}
            onCancel={() => setImporting(null)}
          />
        ) : null}
        {toast ? <div className="studio-toast">{toast}</div> : null}
      </main>

      <aside className="studio-panel right">
        <div className="studio-seg">
          <button type="button" className="tab" aria-pressed={rightTab === "ins"} onClick={() => setRightTab("ins")}>
            Insights
          </button>
          <button type="button" className="tab" aria-pressed={rightTab === "ver"} onClick={() => setRightTab("ver")}>
            Versions
          </button>
        </div>
        <div className="body">
          {rightTab === "ins" ? (
            <>
              <p className="studio-muted">Estimated cost, option {state.cur}</p>
              <p style={{ fontSize: 28, fontWeight: 600 }}>{formatInr(stats.Q.total)}</p>
              <p className="studio-muted">
                {formatInr(Math.abs(state.brief.budget - stats.Q.total))} {stats.Q.total > state.brief.budget ? "over" : "under"} the {formatInr(state.brief.budget)} budget
              </p>
              <div className="studio-metric">
                <span>Workstations</span>
                <strong>{stats.ws}</strong>
              </div>
              <div className="studio-metric">
                <span>Meeting seats</span>
                <strong>{stats.ms}</strong>
              </div>
              <div className="studio-metric">
                <span>Floor per person</span>
                <strong>{stats.per.toFixed(1)} m²</strong>
              </div>
              <div className="studio-metric">
                <span>Clashes</span>
                <strong>{stats.X.length}</strong>
              </div>
              <div className="studio-metric">
                <span>Layout score</span>
                <strong>{stats.score.toFixed(1)}</strong>
              </div>
              {stats.X.slice(0, 6).map((clash) => (
                <p key={clash[2]} className="studio-muted">
                  {clash[2]}
                </p>
              ))}
            </>
          ) : (
            <VersionPanel
              versions={state.vers}
              look={state.look}
              onSave={(name) => saveVersion(name, new Date().getTime())}
              onRestore={(version) => {
                const next = clone(state);
                next.opt[version.opt] = clone(version.doc);
                next.cur = version.opt;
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
        <button
          type="button"
          onClick={async () => {
            if (!window.confirm("Reset this studio and load the default layout?")) return;
            localStorage.removeItem(project?.id ? `reaim1:${project.id}` : "reaim1");
            if (project?.id) await clearRemoteStudio(project.id);
            const next = createStudioState(project);
            setState(next);
            persist(next);
          }}
        >
          Reset all
        </button>
      </aside>

      <div className="studio-options">
        {(["A", "B", "C"] as OptionId[]).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={state.cur === option}
            onClick={() => {
              commit({ ...state, cur: option });
              setSelected(null);
            }}
          >
            <span dangerouslySetInnerHTML={{ __html: thumbnailSvg(state.opt[option], option, state.look) }} />
            <span>
              <strong>
                {option} · {OPTIONS[option]}
              </strong>
              <div className="studio-muted">
                {allStats[option].ws} seats · {formatInr(allStats[option].Q.total)} · {allStats[option].score.toFixed(1)}
              </div>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
