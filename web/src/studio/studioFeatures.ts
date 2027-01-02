import type { ViewId } from "./types";

export const FEATURE_KEY = "reaim-studio-features";
export const FEATURE_EVENT = "reaim-studio-features";

export type FeatureKind = "view" | "panel" | "action" | "layout";

export type FeatureGroupId =
  | "views"
  | "layout"
  | "toolbar"
  | "files"
  | "left"
  | "project"
  | "library"
  | "right"
  | "blueprint"
  | "plan"
  | "scene"
  | "inspect"
  | "options"
  | "compliance"
  | "boq"
  | "keys"
  | "dialogs";

export type FeatureId =
  | "view.sheet"
  | "view.plan"
  | "view.3d"
  | "view.render"
  | "view.boq"
  | "view.compare"
  | "view.wipe"
  | "view.knowledge"
  | "view.settings"
  | "layout.fullscreen"
  | "layout.header"
  | "layout.toolbar"
  | "layout.panels"
  | "layout.options"
  | "toolbar.theme"
  | "toolbar.undo"
  | "toolbar.redo"
  | "toolbar.import"
  | "toolbar.samples"
  | "toolbar.convert"
  | "toolbar.furnish"
  | "toolbar.share"
  | "toolbar.save"
  | "toolbar.export"
  | "toolbar.generate"
  | "toolbar.settings"
  | "toolbar.fullscreen"
  | "save.project"
  | "save.version"
  | "save.open"
  | "export.csv"
  | "export.xlsx"
  | "export.compliance"
  | "export.svg"
  | "export.blueprint"
  | "export.dxf"
  | "export.pdf"
  | "export.pngSheet"
  | "export.pngPlan"
  | "export.pngScene"
  | "panel.left"
  | "panel.right"
  | "tab.brief"
  | "tab.lib"
  | "tab.cop"
  | "brief.name"
  | "brief.by"
  | "brief.area"
  | "brief.headcount"
  | "brief.density"
  | "brief.size"
  | "brief.followDensity"
  | "brief.upload"
  | "brief.program"
  | "brief.knowledge"
  | "brief.floor"
  | "brief.accent"
  | "brief.light"
  | "brief.finish"
  | "brief.refit"
  | "brief.generate"
  | "library.search"
  | "library.place"
  | "copilot.prompts"
  | "copilot.ask"
  | "tab.insights"
  | "tab.comp"
  | "tab.meas"
  | "tab.ver"
  | "panel.reset"
  | "sheet.imported"
  | "sheet.zoom"
  | "sheet.fit"
  | "sheet.white"
  | "sheet.wide"
  | "plan.zoom"
  | "plan.fit"
  | "plan.draw"
  | "plan.dim"
  | "plan.walk"
  | "plan.kit"
  | "plan.service"
  | "plan.underlay"
  | "scene.reset"
  | "scene.workspace"
  | "scene.reception"
  | "scene.meeting"
  | "scene.cabin"
  | "scene.pantry"
  | "scene.lounge"
  | "scene.aerial"
  | "scene.note"
  | "inspect.edit"
  | "inspect.rotate"
  | "inspect.shape"
  | "inspect.duplicate"
  | "inspect.swap"
  | "inspect.delete"
  | "option.a"
  | "option.b"
  | "option.c"
  | "compliance.filters"
  | "compliance.views"
  | "compliance.autoFix"
  | "compliance.repair"
  | "compliance.regenerate"
  | "compliance.exits"
  | "boq.excel"
  | "boq.copy"
  | "boq.reset"
  | "version.save"
  | "version.restore"
  | "version.approve"
  | "compare.use"
  | "compare.autoFix"
  | "keys.undo"
  | "keys.save"
  | "keys.edit"
  | "keys.fullscreen"
  | "dialog.import"
  | "dialog.samples"
  | "dialog.verify";

export type FeatureDef = {
  id: FeatureId;
  group: FeatureGroupId;
  label: string;
  hint: string;
  kind: FeatureKind;
  defaultVisible: boolean;
  defaultEnabled: boolean;
};

export type FeatureState = { visible: boolean; enabled: boolean };
export type StudioFeatureMap = Record<FeatureId, FeatureState>;

export const FEATURE_GROUPS: { id: FeatureGroupId; label: string; hint: string }[] = [
  { id: "views", label: "Views", hint: "Blueprint, 2D, 3D, Render, Slider, Knowledge, Settings, BOQ, and Compare." },
  { id: "layout", label: "Canvas layout", hint: "Full-screen drawing, chrome, panels, and option cards." },
  { id: "toolbar", label: "Toolbar", hint: "Top studio actions, including Settings." },
  { id: "files", label: "Save and export", hint: "Project files, versions, and every export format." },
  { id: "left", label: "Left panel", hint: "Project, Library, and Copilot tabs." },
  { id: "project", label: "Project tab", hint: "Brief fields, finishes, and generate actions." },
  { id: "library", label: "Library and Copilot", hint: "Search, placement, prompts, and typed requests." },
  { id: "right", label: "Right panel", hint: "Insights, Compliance, Measurements, and Versions." },
  { id: "blueprint", label: "Blueprint tools", hint: "Zoom, fit, print, and drawing overlay on the sheet." },
  { id: "plan", label: "2D tools", hint: "Zoom, sketch, dimensions, walk distance, and layers." },
  { id: "scene", label: "3D and Render", hint: "Cameras, reset, and the view note." },
  { id: "inspect", label: "Inspector", hint: "Edit, rotate, reshape, duplicate, swap, and delete." },
  { id: "options", label: "Layout options", hint: "A Optimized, B Balanced, and C Premium." },
  { id: "compliance", label: "Compliance", hint: "Filters, plan checks, auto-fix, and exits." },
  { id: "boq", label: "BOQ, versions, compare", hint: "Quantities, saved versions, and option comparison." },
  { id: "keys", label: "Keyboard", hint: "Undo, save, and plan editing shortcuts." },
  { id: "dialogs", label: "Dialogs", hint: "Import, sample gallery, and drawing check." },
];

const feature = (
  id: FeatureId,
  group: FeatureGroupId,
  label: string,
  hint: string,
  kind: FeatureKind = "action",
  defaultVisible = true,
  defaultEnabled = true,
): FeatureDef => ({ id, group, label, hint, kind, defaultVisible, defaultEnabled });

export const FEATURES: FeatureDef[] = [
  feature("view.sheet", "views", "Blueprint", "A3 sheet of the current layout.", "view"),
  feature("view.plan", "views", "2D", "Editable floor plan.", "view"),
  feature("view.3d", "views", "3D", "Orbit view of the furnished floor.", "view"),
  feature("view.render", "views", "Render", "Live interior preview.", "view"),
  feature("view.boq", "views", "BOQ", "Bill of quantities and rates.", "view"),
  feature("view.compare", "views", "Compare", "Side-by-side options A, B, and C.", "view"),
  feature("view.wipe", "views", "Slider", "Wipe between two views of the floor.", "view"),
  feature("view.knowledge", "views", "Knowledge", "Open the existing knowledge base inside the studio.", "view", false),
  feature("view.settings", "views", "Settings view", "Open the existing studio settings inside the studio.", "view"),
  feature("layout.fullscreen", "layout", "Full-screen canvas", "Open Blueprint, 2D, 3D, Render, and Slider on the full screen.", "layout", true),
  feature("layout.header", "layout", "App header in full screen", "Keep Projects, Studio, and Knowledge while the canvas is full screen.", "layout", false),
  feature("layout.toolbar", "layout", "Full-screen toolbar", "Let the project name and studio actions peek from the top of the full-screen canvas.", "layout", true),
  feature("layout.panels", "layout", "Side panels in full screen", "Keep Project, Library, Insights, and the other panels beside the canvas.", "layout", false),
  feature("layout.options", "layout", "Option cards in full screen", "Let A, B, and C peek from the bottom of the full-screen canvas.", "layout", true),
  feature("toolbar.theme", "toolbar", "Light / dark mode", "Switch the studio theme."),
  feature("toolbar.undo", "toolbar", "Undo", "Step back through layout edits."),
  feature("toolbar.redo", "toolbar", "Redo", "Step forward through layout edits."),
  feature("toolbar.import", "toolbar", "Import plan", "Open a DWG, DXF, PDF, or image."),
  feature("toolbar.samples", "toolbar", "Sample plans", "Open the sample gallery."),
  feature("toolbar.convert", "toolbar", "Convert to 2D and 3D", "Turn the imported drawing into a structural model."),
  feature("toolbar.furnish", "toolbar", "Name and furnish", "Name rooms and place furniture from the program."),
  feature("toolbar.share", "toolbar", "Share", "Share the current studio."),
  feature("toolbar.save", "toolbar", "Save", "Open the save menu."),
  feature("toolbar.export", "toolbar", "Export", "Open the export menu."),
  feature("toolbar.generate", "toolbar", "Generate layouts", "Plan options A, B, and C."),
  feature("toolbar.settings", "toolbar", "Settings", "Open this settings page.", "action", true, true),
  feature("toolbar.fullscreen", "toolbar", "Full screen", "Enter or leave the full-screen canvas. Double-click the drawing, or press F."),
  feature("save.project", "files", "Save project file", "Download the studio as JSON."),
  feature("save.version", "files", "Save as version", "Open Versions and name a snapshot."),
  feature("save.open", "files", "Open project file", "Load a saved studio JSON file."),
  feature("export.csv", "files", "CSV quantities", "Export the BOQ as CSV."),
  feature("export.xlsx", "files", "Excel quantities", "Export the BOQ as Excel."),
  feature("export.compliance", "files", "Compliance report CSV", "Export every guideline result."),
  feature("export.svg", "files", "Plan SVG", "Export the 2D plan as SVG."),
  feature("export.blueprint", "files", "Blueprint SVG", "Export the A3 sheet as SVG."),
  feature("export.dxf", "files", "Plan DXF", "Export structure, rooms, furniture, and services."),
  feature("export.pdf", "files", "Blueprint PDF", "Export the A3 sheet as PDF."),
  feature("export.pngSheet", "files", "Blueprint PNG", "Export the A3 sheet as PNG."),
  feature("export.pngPlan", "files", "2D PNG", "Export the 2D plan as PNG."),
  feature("export.pngScene", "files", "3D or Render PNG", "Export the current 3D or render view."),
  feature("panel.left", "left", "Left panel", "Project, Library, and Copilot.", "panel"),
  feature("panel.right", "right", "Right panel", "Insights, Compliance, Measurements, and Versions.", "panel"),
  feature("tab.brief", "left", "Project tab", "Brief, finishes, and planning program.", "panel"),
  feature("tab.lib", "left", "Library tab", "Rooms, furniture, and fittings.", "panel"),
  feature("tab.cop", "left", "Copilot tab", "Typed planning requests.", "panel"),
  feature("brief.name", "project", "Project name", "Edit the project name."),
  feature("brief.by", "project", "Drawn by", "Edit the author on the sheet."),
  feature("brief.area", "project", "Carpet area", "Edit or read the carpet area."),
  feature("brief.headcount", "project", "Headcount", "Edit the number of people."),
  feature("brief.density", "project", "Density", "Edit square feet per person."),
  feature("brief.size", "project", "Width and depth", "Edit the floor size when no drawing is loaded."),
  feature("brief.followDensity", "project", "Plan for N people", "Switch headcount to the measured floor."),
  feature("brief.upload", "project", "Upload drawing", "Replace or add the warm-shell drawing."),
  feature("brief.program", "project", "Planning program", "Show desks, rooms, aisle, and budget.", "panel"),
  feature("brief.knowledge", "project", "Knowledge link", "Open the knowledge base from the program.", "action", false),
  feature("brief.floor", "project", "Flooring", "Choose the floor finish."),
  feature("brief.accent", "project", "Accent fabric", "Choose the accent colour."),
  feature("brief.light", "project", "Lighting", "Choose the lighting mood."),
  feature("brief.finish", "project", "Finish", "Choose Compact, Standard, or Premium fittings."),
  feature("brief.refit", "project", "Refit accessories and services", "Place fittings again around current furniture."),
  feature("brief.generate", "project", "Generate in Project tab", "Second Generate button in the Project tab."),
  feature("library.search", "library", "Library search", "Filter the library by name."),
  feature("library.place", "library", "Place from library", "Click or drag a library item onto the plan."),
  feature("copilot.prompts", "library", "Copilot prompts", "Suggested planning requests."),
  feature("copilot.ask", "library", "Copilot ask", "Type a planning request."),
  feature("tab.insights", "right", "Insights tab", "Cost, seats, clashes, and design review.", "panel"),
  feature("tab.comp", "right", "Compliance tab", "Building guidelines and auto-fix.", "panel"),
  feature("tab.meas", "right", "Measurements tab", "Room sizes and walking distances.", "panel"),
  feature("tab.ver", "right", "Versions tab", "Saved snapshots and approvals.", "panel"),
  feature("panel.reset", "right", "Clear all", "Remove every layout and start with an empty floor."),
  feature("sheet.imported", "blueprint", "Imported drawing", "Toggle the original drawing under the sheet."),
  feature("sheet.zoom", "blueprint", "Blueprint zoom", "Zoom the A3 sheet in and out."),
  feature("sheet.fit", "blueprint", "Blueprint fit", "Fit the sheet to the canvas."),
  feature("sheet.white", "blueprint", "White print", "Switch the sheet between blue and white."),
  feature("sheet.wide", "blueprint", "Full width", "Hide side panels while viewing the sheet."),
  feature("plan.zoom", "plan", "2D zoom", "Zoom the floor plan in and out."),
  feature("plan.fit", "plan", "2D fit", "Fit the floor plan to the canvas."),
  feature("plan.draw", "plan", "Draw room", "Sketch a room of any shape."),
  feature("plan.dim", "plan", "Dimensions", "Show or hide plan dimensions."),
  feature("plan.walk", "plan", "Walk distance", "Show walking distance to the nearest exit."),
  feature("plan.kit", "plan", "Accessories", "Show desk accessories, equipment, and decor."),
  feature("plan.service", "plan", "Services", "Show lighting, HVAC, electrical, fire, and security."),
  feature("plan.underlay", "plan", "Drawing strength", "Fade the imported drawing and remove it."),
  feature("scene.reset", "scene", "Reset view", "Return the 3D or render camera."),
  feature("scene.workspace", "scene", "Workspace camera", "Look from a desk."),
  feature("scene.reception", "scene", "Reception camera", "Look from reception."),
  feature("scene.meeting", "scene", "Meeting room camera", "Look from a meeting room."),
  feature("scene.cabin", "scene", "Cabin camera", "Look from a cabin."),
  feature("scene.pantry", "scene", "Pantry camera", "Look from the pantry."),
  feature("scene.lounge", "scene", "Lounge camera", "Look from the lounge."),
  feature("scene.aerial", "scene", "Aerial camera", "Look down on the floor."),
  feature("scene.note", "scene", "View note", "Show the orbit or walk hint.", "panel"),
  feature("inspect.edit", "inspect", "Inspector", "Edit the selected room or item.", "panel"),
  feature("inspect.rotate", "inspect", "Rotate", "Turn the selected item."),
  feature("inspect.shape", "inspect", "Edit corners", "Reshape a room."),
  feature("inspect.duplicate", "inspect", "Duplicate", "Copy the selected item."),
  feature("inspect.swap", "inspect", "Swap", "Swap the selected furniture."),
  feature("inspect.delete", "inspect", "Delete", "Remove the selected item."),
  feature("option.a", "options", "Option A", "Optimized layout.", "view"),
  feature("option.b", "options", "Option B", "Balanced layout.", "view"),
  feature("option.c", "options", "Option C", "Premium layout.", "view"),
  feature("compliance.filters", "compliance", "Status filters", "Filter guideline results."),
  feature("compliance.views", "compliance", "Plan checks", "Free space, paths, sizes, and widths."),
  feature("compliance.autoFix", "compliance", "Auto-fix", "Fix this layout or all options."),
  feature("compliance.repair", "compliance", "Repair in place", "Repair failing items on an engine-drawn floor."),
  feature("compliance.regenerate", "compliance", "Regenerate", "Plan the layouts again from Compliance."),
  feature("compliance.exits", "compliance", "Exits and cores", "Place exits and core areas."),
  feature("boq.excel", "boq", "Download Excel", "Download the BOQ workbook."),
  feature("boq.copy", "boq", "Copy table", "Copy the BOQ to the clipboard."),
  feature("boq.reset", "boq", "Reset rates", "Restore sample rates."),
  feature("version.save", "boq", "Save version", "Store a named snapshot."),
  feature("version.restore", "boq", "Restore version", "Load a saved snapshot."),
  feature("version.approve", "boq", "Approvals", "Client, Architect, and Finance status."),
  feature("compare.use", "boq", "Use this option", "Open a compared option in 2D."),
  feature("compare.autoFix", "boq", "Compare auto-fix", "Auto-fix from the Compare view."),
  feature("keys.undo", "keys", "Undo and redo keys", "Ctrl+Z, Ctrl+Y, and Ctrl+Shift+Z."),
  feature("keys.save", "keys", "Save key", "Ctrl+S downloads the project file."),
  feature("keys.edit", "keys", "Plan edit keys", "Duplicate, rotate, delete, nudge, and deselect."),
  feature("keys.fullscreen", "keys", "Full screen keys", "F toggles full screen. T peeks the toolbar. O peeks options A, B, and C. Esc leaves full screen when nothing is selected."),
  feature("dialog.import", "dialogs", "Import dialog", "Confirm scale, crop, and conversion.", "panel"),
  feature("dialog.samples", "dialogs", "Sample gallery", "Browse sample floor plans.", "panel"),
  feature("dialog.verify", "dialogs", "Drawing check", "Confirm walls, scale, and rooms after conversion.", "panel"),
];

export const FEATURE_BY_ID = Object.fromEntries(FEATURES.map((item) => [item.id, item])) as Record<FeatureId, FeatureDef>;

export const VIEW_FEATURE: Record<ViewId, FeatureId> = {
  sheet: "view.sheet",
  plan: "view.plan",
  "3d": "view.3d",
  render: "view.render",
  boq: "view.boq",
  compare: "view.compare",
  wipe: "view.wipe",
  knowledge: "view.knowledge",
  settings: "view.settings",
};

export const OPTION_FEATURE = { A: "option.a", B: "option.b", C: "option.c" } as const;
export const LEFT_TAB_FEATURE = { brief: "tab.brief", lib: "tab.lib", cop: "tab.cop" } as const;
export const RIGHT_TAB_FEATURE = { ins: "tab.insights", comp: "tab.comp", meas: "tab.meas", ver: "tab.ver" } as const;
export const CAMERA_FEATURE = {
  desk: "scene.workspace",
  rec: "scene.reception",
  meet: "scene.meeting",
  cabin: "scene.cabin",
  pantry: "scene.pantry",
  lounge: "scene.lounge",
  air: "scene.aerial",
} as const;
export const EXPORT_FEATURE = {
  csv: "export.csv",
  xlsx: "export.xlsx",
  compliance: "export.compliance",
  svg: "export.svg",
  blueprint: "export.blueprint",
  dxf: "export.dxf",
  pdf: "export.pdf",
  "png-sheet": "export.pngSheet",
  "png-plan": "export.pngPlan",
  png: "export.pngScene",
} as const;

export const CANVAS_VIEWS: ViewId[] = ["sheet", "plan", "3d", "render", "wipe"];
export const CANVAS_FULL_KEY = "reaim-canvas-full";
export const CANVAS_DOCK_KEY = "reaim-canvas-docks";

export type CanvasDocks = { top: boolean; bottom: boolean };

export function defaultStudioFeatures(): StudioFeatureMap {
  return Object.fromEntries(FEATURES.map((item) => [item.id, { visible: item.defaultVisible, enabled: item.defaultEnabled }])) as StudioFeatureMap;
}

const SERVER_FEATURES = defaultStudioFeatures();
let cachedRaw: string | null | undefined;
let cachedFeatures = SERVER_FEATURES;

export function serverStudioFeatures() {
  return SERVER_FEATURES;
}

export function mergeStudioFeatures(raw: unknown): StudioFeatureMap {
  const next = defaultStudioFeatures();
  if (!raw || typeof raw !== "object") return keepStudioUsable(next);
  const source = raw as Record<string, Partial<FeatureState> | undefined>;
  for (const item of FEATURES) {
    const saved = source[item.id];
    if (!saved || typeof saved !== "object") continue;
    next[item.id] = {
      visible: typeof saved.visible === "boolean" ? saved.visible : item.defaultVisible,
      enabled: typeof saved.enabled === "boolean" ? saved.enabled : item.defaultEnabled,
    };
  }
  next["toolbar.settings"] = { visible: true, enabled: true };
  return keepStudioUsable(next);
}

export function keepStudioUsable(features: StudioFeatureMap): StudioFeatureMap {
  const next = { ...features, "toolbar.settings": { visible: true, enabled: true } };
  const views = (Object.keys(VIEW_FEATURE) as ViewId[]).filter((view) => next[VIEW_FEATURE[view]].visible);
  if (!views.length) next["view.sheet"] = { ...next["view.sheet"], visible: true };
  const options = (["A", "B", "C"] as const).filter((option) => next[OPTION_FEATURE[option]].visible);
  if (!options.length) next["option.b"] = { ...next["option.b"], visible: true };
  return next;
}

export function featureShown(features: StudioFeatureMap, id: FeatureId) {
  return features[id]?.visible !== false;
}

export function featureOn(features: StudioFeatureMap, id: FeatureId) {
  return featureShown(features, id) && features[id]?.enabled !== false;
}

export function firstVisibleView(features: StudioFeatureMap, preferred?: ViewId | null): ViewId {
  if (preferred && featureShown(features, VIEW_FEATURE[preferred])) return preferred;
  const order: ViewId[] = ["sheet", "plan", "3d", "render", "wipe", "knowledge", "settings", "boq", "compare"];
  return order.find((view) => featureShown(features, VIEW_FEATURE[view])) ?? "sheet";
}

export function firstVisibleLeftTab(features: StudioFeatureMap, preferred?: "brief" | "lib" | "cop") {
  const order = ["brief", "lib", "cop"] as const;
  if (preferred && featureShown(features, LEFT_TAB_FEATURE[preferred])) return preferred;
  return order.find((tab) => featureShown(features, LEFT_TAB_FEATURE[tab])) ?? "brief";
}

export function firstVisibleRightTab(features: StudioFeatureMap, preferred?: "ins" | "comp" | "meas" | "ver") {
  const order = ["ins", "comp", "meas", "ver"] as const;
  if (preferred && featureShown(features, RIGHT_TAB_FEATURE[preferred])) return preferred;
  return order.find((tab) => featureShown(features, RIGHT_TAB_FEATURE[tab])) ?? "ins";
}

export function firstVisibleOption(features: StudioFeatureMap, preferred?: "A" | "B" | "C") {
  const order = ["A", "B", "C"] as const;
  if (preferred && featureShown(features, OPTION_FEATURE[preferred])) return preferred;
  return order.find((option) => featureShown(features, OPTION_FEATURE[option])) ?? "B";
}

export function readStudioFeatures(): StudioFeatureMap {
  if (typeof window === "undefined") return SERVER_FEATURES;
  try {
    const raw = window.localStorage.getItem(FEATURE_KEY);
    if (raw === cachedRaw) return cachedFeatures;
    cachedRaw = raw;
    cachedFeatures = mergeStudioFeatures(raw ? JSON.parse(raw) : null);
    return cachedFeatures;
  } catch {
    return SERVER_FEATURES;
  }
}

export function writeStudioFeatures(features: StudioFeatureMap) {
  const next = keepStudioUsable(features);
  if (typeof window === "undefined") return next;
  const raw = JSON.stringify(next);
  window.localStorage.setItem(FEATURE_KEY, raw);
  cachedRaw = raw;
  cachedFeatures = next;
  window.dispatchEvent(new Event(FEATURE_EVENT));
  return next;
}

export function patchStudioFeature(id: FeatureId, patch: Partial<FeatureState>) {
  if (id === "toolbar.settings") return readStudioFeatures();
  const current = readStudioFeatures();
  return writeStudioFeatures({ ...current, [id]: { ...current[id], ...patch } });
}

export function setGroupFeatures(group: FeatureGroupId, patch: Partial<FeatureState>) {
  const current = readStudioFeatures();
  const next = { ...current };
  for (const item of FEATURES) {
    if (item.group !== group || item.id === "toolbar.settings") continue;
    next[item.id] = { ...next[item.id], ...patch };
  }
  return writeStudioFeatures(next);
}

export function resetStudioFeatures() {
  return writeStudioFeatures(defaultStudioFeatures());
}

export function isCanvasView(view: ViewId) {
  return CANVAS_VIEWS.includes(view);
}

export function readCanvasChoice(): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = window.localStorage.getItem(CANVAS_FULL_KEY);
    if (saved === "1") return true;
    if (saved === "0") return false;
    return null;
  } catch {
    return null;
  }
}

export function writeCanvasChoice(on: boolean) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CANVAS_FULL_KEY, on ? "1" : "0");
  } catch {
    // The studio still works if the browser will not keep the choice.
  }
}

export function readCanvasDocks(): CanvasDocks {
  if (typeof window === "undefined") return { top: false, bottom: false };
  try {
    const saved = JSON.parse(window.localStorage.getItem(CANVAS_DOCK_KEY) || "null") as Partial<CanvasDocks> | null;
    return { top: Boolean(saved?.top), bottom: Boolean(saved?.bottom) };
  } catch {
    return { top: false, bottom: false };
  }
}

export function writeCanvasDocks(docks: CanvasDocks) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CANVAS_DOCK_KEY, JSON.stringify(docks));
  } catch {
    // The studio still works if the browser will not keep the pin.
  }
}

export function canvasToggleBlocked(target: EventTarget | null) {
  const node = target as { closest?: (selector: string) => unknown } | null;
  if (!node || typeof node.closest !== "function") return true;
  return Boolean(
    node.closest(
      "button, input, select, textarea, a, label, .studio-tools, .studio-inspector, .studio-wipe-picks, .studio-wipe-sides, .studio-import, .studio-samples, .studio-verify, .studio-toast, .studio-dock, .studio-toolbar, .studio-options, [data-corner], [data-edge], [data-turn], [data-h]",
    ),
  );
}
