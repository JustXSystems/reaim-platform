export const FEATURE_KEY = "vidit-studio-features";
export const FEATURE_EVENT = "vidit-studio-features";

export type FeatureKind = "page" | "view" | "section" | "button" | "action" | "function" | "intel";

export type FeatureGroupId =
  | "pages"
  | "views"
  | "intelligence"
  | "intelPages"
  | "profile"
  | "requirements"
  | "studio"
  | "project"
  | "stage"
  | "options"
  | "knowledge"
  | "knowledgeBase"
  | "header"
  | "keys"
  | "prefs"
  | "settings";

export type FeatureId =
  | "page.profile"
  | "page.requirements"
  | "page.studio"
  | "page.settingsRoute"
  | "view.blueprint"
  | "view.2d"
  | "view.3d"
  | "view.render"
  | "view.slider"
  | "view.knowledge"
  | "view.settings"
  | "intel.master"
  | "intel.adjacency"
  | "intel.zoning"
  | "intel.clearance"
  | "intel.circulation"
  | "intel.facilities"
  | "intel.review"
  | "intel.issues"
  | "intel.page.knowledge"
  | "intel.page.blueprint"
  | "intel.page.2d"
  | "intel.page.3d"
  | "intel.page.render"
  | "intel.page.slider"
  | "intel.page.requirements"
  | "intel.page.options"
  | "intel.page.profile"
  | "pref.theme"
  | "pref.units"
  | "pref.start"
  | "pref.intro"
  | "profile.header"
  | "profile.steps"
  | "profile.theme"
  | "profile.copy"
  | "profile.hero"
  | "profile.legend"
  | "profile.viewsLine"
  | "profile.form"
  | "profile.name"
  | "profile.company"
  | "profile.email"
  | "profile.mobile"
  | "profile.role"
  | "profile.continue"
  | "profile.resume"
  | "profile.open"
  | "profile.account"
  | "req.header"
  | "req.types"
  | "req.area"
  | "req.units"
  | "req.size"
  | "req.density"
  | "req.seats"
  | "req.shape"
  | "req.upload"
  | "req.browse"
  | "req.remove"
  | "req.preview"
  | "req.meter"
  | "req.capacity"
  | "req.back"
  | "req.create"
  | "req.progress"
  | "req.theme"
  | "req.account"
  | "studio.header"
  | "studio.brand"
  | "studio.views"
  | "studio.undo"
  | "studio.redo"
  | "studio.theme"
  | "studio.open"
  | "studio.generate"
  | "studio.save"
  | "studio.export"
  | "studio.export.png"
  | "studio.export.print"
  | "studio.export.dxf"
  | "studio.export.svg"
  | "studio.account"
  | "studio.panel"
  | "studio.projectName"
  | "studio.drawnBy"
  | "studio.editInputs"
  | "studio.space"
  | "studio.area"
  | "studio.units"
  | "studio.length"
  | "studio.width"
  | "studio.density"
  | "studio.seats"
  | "studio.shape"
  | "studio.feasibility"
  | "studio.generateInputs"
  | "studio.planNote"
  | "studio.stagebar"
  | "studio.fsViews"
  | "studio.source"
  | "studio.zoom"
  | "studio.fit"
  | "studio.topView"
  | "studio.viewLabel"
  | "studio.fullscreen"
  | "studio.hint"
  | "studio.labels"
  | "studio.dimensions"
  | "studio.sliderLabels"
  | "studio.drawingNotes"
  | "studio.options"
  | "studio.statusbar"
  | "studio.progress"
  | "studio.vacant"
  | "option.a"
  | "option.b"
  | "option.c"
  | "know.lead"
  | "know.layout"
  | "know.intelligence"
  | "know.options"
  | "know.density"
  | "know.library"
  | "know.areas"
  | "know.build"
  | "know.keys"
  | "kb.header"
  | "kb.stats"
  | "kb.domains"
  | "kb.search"
  | "kb.refined"
  | "kb.reset"
  | "kb.domainHead"
  | "kb.entries"
  | "kb.refine"
  | "kb.save"
  | "kb.discard"
  | "kb.preview"
  | "kb.history"
  | "kb.revert"
  | "header.projects"
  | "header.studio"
  | "header.settings"
  | "settings.rules"
  | "settings.knowledge"
  | "keys.views"
  | "keys.options"
  | "keys.zoom"
  | "keys.undo"
  | "keys.escape"
  | "settings.controls"
  | "settings.reset";

export type FeatureDef = {
  id: FeatureId;
  group: FeatureGroupId;
  label: string;
  hint: string;
  kind: FeatureKind;
  defaultVisible: boolean;
  defaultEnabled: boolean;
  locked?: boolean;
};

export type FeatureState = { visible: boolean; enabled: boolean };
export type ViditFeatureMap = Record<FeatureId, FeatureState>;

export const FEATURE_GROUPS: { id: FeatureGroupId; label: string; hint: string }[] = [
  { id: "pages", label: "Pages", hint: "Profile, Plan your space, Studio, and Settings." },
  { id: "views", label: "Views", hint: "Blueprint, 2D, 3D, Render, Slider, and Settings." },
  { id: "intelligence", label: "Intelligence", hint: "Master switch and each planning check." },
  { id: "intelPages", label: "Intelligence by page", hint: "Choose which pages show the Intelligence report." },
  { id: "prefs", label: "Preferences", hint: "Appearance, measurements, first view, and opening animation." },
  { id: "profile", label: "Profile page", hint: "Introduction, hero, and the Get started form." },
  { id: "requirements", label: "Plan your space", hint: "Space types, brief fields, drawing upload, and the live preview." },
  { id: "studio", label: "Studio chrome", hint: "Header, toolbar, export, save, and generate." },
  { id: "project", label: "Project panel", hint: "Edit Inputs, feasibility, and Generate Layouts." },
  { id: "stage", label: "Canvas tools", hint: "Zoom, fit, uploaded plan, top view, and full screen." },
  { id: "options", label: "Layout options", hint: "Efficient, Balanced, and Premium cards." },
  { id: "knowledge", label: "Knowledge view", hint: "Every Knowledge section in the studio." },
  { id: "knowledgeBase", label: "Knowledge base", hint: "Domains, search, refinement, preview, and history." },
  { id: "header", label: "App header", hint: "Projects, Studio, and Settings links." },
  { id: "settings", label: "Settings tabs", hint: "Rules and Knowledge tabs on the Settings page." },
  { id: "keys", label: "Keyboard", hint: "View, option, zoom, undo, and Escape shortcuts." },
];

const feature = (
  id: FeatureId,
  group: FeatureGroupId,
  label: string,
  hint: string,
  kind: FeatureKind = "action",
  defaultVisible = true,
  defaultEnabled = true,
  locked = false,
): FeatureDef => ({ id, group, label, hint, kind, defaultVisible, defaultEnabled, locked });

export const FEATURES: FeatureDef[] = [
  feature("page.profile", "pages", "Profile page", "Get started with name, company, and role.", "page"),
  feature("page.requirements", "pages", "Plan your space", "Enter the brief or upload a drawing.", "page"),
  feature("page.studio", "pages", "Studio page", "Review and export the planned floor.", "page"),
  feature("page.settingsRoute", "pages", "Settings page", "Keep /settings available so every control can be restored.", "page", true, true, true),
  feature("view.blueprint", "views", "Blueprint", "A3 sheet of the current layout.", "view"),
  feature("view.2d", "views", "2D", "Floor plan of the current layout.", "view"),
  feature("view.3d", "views", "3D", "Orbit view of the furnished floor.", "view"),
  feature("view.render", "views", "Render", "Live interior preview.", "view"),
  feature("view.slider", "views", "Slider", "Wipe between 2D and 3D.", "view"),
  feature("view.knowledge", "views", "Knowledge view", "Planning notes, Intelligence, and sizes.", "view", false),
  feature("view.settings", "views", "Settings view", "Open Settings inside the studio.", "view", true, true, true),
  feature("intel.master", "intelligence", "Intelligence", "Master switch for every Intelligence report.", "intel"),
  feature("intel.adjacency", "intelligence", "Adjacency", "How well rooms keep the planned distances.", "intel"),
  feature("intel.zoning", "intelligence", "Zoning", "Arrival, work, quiet, and service zone scores.", "intel"),
  feature("intel.clearance", "intelligence", "Clearance", "Furniture and door clearance results.", "intel"),
  feature("intel.circulation", "intelligence", "Circulation", "Share of the floor used for movement.", "intel"),
  feature("intel.facilities", "intelligence", "Facilities", "Missing or misplaced shared rooms.", "intel"),
  feature("intel.review", "intelligence", "Design review", "Review score and review notes.", "intel"),
  feature("intel.issues", "intelligence", "Intelligence issues", "The written notes under the scores.", "intel"),
  feature("intel.page.knowledge", "intelPages", "Intelligence on Knowledge", "Show the Intelligence report on the Knowledge view.", "intel"),
  feature("intel.page.blueprint", "intelPages", "Intelligence on Blueprint", "Show Intelligence while viewing the A3 sheet.", "intel", false, false),
  feature("intel.page.2d", "intelPages", "Intelligence on 2D", "Show Intelligence while viewing the floor plan.", "intel", false, false),
  feature("intel.page.3d", "intelPages", "Intelligence on 3D", "Show Intelligence while viewing the 3D model.", "intel", false, false),
  feature("intel.page.render", "intelPages", "Intelligence on Render", "Show Intelligence while viewing the interior preview.", "intel", false, false),
  feature("intel.page.slider", "intelPages", "Intelligence on Slider", "Show Intelligence while comparing 2D and 3D.", "intel", false, false),
  feature("intel.page.requirements", "intelPages", "Intelligence on Plan your space", "Show Intelligence beside the live floor preview.", "intel", false, false),
  feature("intel.page.options", "intelPages", "Intelligence on option cards", "Show Intelligence scores on A, B, and C.", "intel", false, false),
  feature("intel.page.profile", "intelPages", "Intelligence on Profile", "Show a short Intelligence note on Get started.", "intel", false, false),
  feature("pref.theme", "prefs", "Appearance", "Switch Dark and Light.", "function"),
  feature("pref.units", "prefs", "Measurements", "Feet or metres for drawings and summaries.", "function"),
  feature("pref.start", "prefs", "First view when layouts open", "Blueprint, 2D, 3D, or Render.", "function"),
  feature("pref.intro", "prefs", "Opening animation", "Show or skip the splash.", "function"),
  feature("profile.header", "profile", "Profile header", "Brand on Get started.", "section"),
  feature("profile.steps", "profile", "Profile steps", "Profile, Requirements, and Studio steps.", "section"),
  feature("profile.theme", "profile", "Profile appearance", "Light or Dark on the Profile page.", "button"),
  feature("profile.copy", "profile", "Profile introduction", "Headline and product copy.", "section"),
  feature("profile.hero", "profile", "Profile hero", "The 2D and 3D preview on Get started.", "section"),
  feature("profile.legend", "profile", "Option legend", "Efficient, Balanced, and Premium on Profile.", "section"),
  feature("profile.viewsLine", "profile", "Profile views line", "Blueprint, 2D, 3D, and export note.", "section"),
  feature("profile.form", "profile", "Get started form", "The profile card.", "section"),
  feature("profile.name", "profile", "Name", "Full name field.", "function"),
  feature("profile.company", "profile", "Company name", "Company field.", "function"),
  feature("profile.email", "profile", "Email ID", "Email field.", "function"),
  feature("profile.mobile", "profile", "Mobile number", "Mobile field.", "function"),
  feature("profile.role", "profile", "Role", "I am a role field.", "function"),
  feature("profile.continue", "profile", "Continue", "Leave Profile for Plan your space.", "button"),
  feature("profile.resume", "profile", "Continue last studio", "Reopen the last studio in this browser.", "button"),
  feature("profile.open", "profile", "Open a saved project", "Load a project JSON file from Profile.", "button"),
  feature("profile.account", "profile", "Profile menu", "Account card after Profile.", "button"),
  feature("req.header", "requirements", "Plan your space header", "Title and brief copy.", "section"),
  feature("req.types", "requirements", "Space types", "Office, co-working, training, restaurant, clinic, and retail.", "section"),
  feature("req.area", "requirements", "Carpet area", "Usable floor inside the walls.", "function"),
  feature("req.units", "requirements", "Area units", "sq ft or sq m on Plan your space.", "button"),
  feature("req.size", "requirements", "Length × width", "Floor size fields.", "function"),
  feature("req.density", "requirements", "Density", "Area for each person or seat.", "function"),
  feature("req.seats", "requirements", "Capacity", "Workstations, seats, or covers.", "function"),
  feature("req.shape", "requirements", "Floor shape", "Optional outline of the floor.", "function"),
  feature("req.upload", "requirements", "Upload drawings", "Drop a PDF, image, DWG, or DXF.", "section"),
  feature("req.browse", "requirements", "Browse files", "Choose a drawing from disk.", "button"),
  feature("req.remove", "requirements", "Remove drawing", "Clear the uploaded file.", "button"),
  feature("req.preview", "requirements", "Live floor preview", "Sample floor, your floor, or the uploaded drawing.", "section"),
  feature("req.meter", "requirements", "Capacity meter", "Requested seats against what the floor holds.", "section"),
  feature("req.capacity", "requirements", "Capacity note", "Fits, shortfall, or drawing plan note.", "section"),
  feature("req.back", "requirements", "Back", "Return to Profile.", "button"),
  feature("req.create", "requirements", "Create Layouts", "Plan the floor from the brief or drawing.", "button"),
  feature("req.progress", "requirements", "Planning progress", "Live steps while layouts are created.", "section"),
  feature("req.theme", "requirements", "Requirements appearance", "Light or Dark on Plan your space.", "button"),
  feature("req.account", "requirements", "Requirements profile menu", "Account card on Plan your space.", "button"),
  feature("studio.header", "studio", "Studio header", "Brand, views, and toolbar.", "section"),
  feature("studio.brand", "studio", "Studio brand", "ViDiT mark in the studio header.", "section"),
  feature("studio.views", "studio", "View switcher", "Blueprint through Settings.", "section"),
  feature("studio.undo", "studio", "Undo", "Step back through layout edits.", "button"),
  feature("studio.redo", "studio", "Redo", "Step forward through layout edits.", "button"),
  feature("studio.theme", "studio", "Studio appearance", "Light or Dark in the studio.", "button"),
  feature("studio.open", "studio", "Open", "Load a saved project JSON file.", "button"),
  feature("studio.generate", "studio", "Generate Layouts", "Plan the next three architect schemes.", "button"),
  feature("studio.save", "studio", "Save", "Download the studio as JSON.", "button"),
  feature("studio.export", "studio", "Export", "Open the export menu.", "button"),
  feature("studio.export.png", "studio", "Export PNG", "Download the current view as PNG.", "action"),
  feature("studio.export.print", "studio", "Print or PDF", "Print the A3 landscape sheet.", "action"),
  feature("studio.export.dxf", "studio", "Export DXF", "Download a layered CAD plan.", "action"),
  feature("studio.export.svg", "studio", "Export SVG", "Download an editable vector plan.", "action"),
  feature("studio.account", "studio", "Studio profile menu", "Account card in the studio.", "button"),
  feature("studio.panel", "project", "Project panel", "Project name, Edit Inputs, and Generate.", "section"),
  feature("studio.projectName", "project", "Project name", "Edit the project name.", "function"),
  feature("studio.drawnBy", "project", "Drawn by", "Edit the author.", "function"),
  feature("studio.editInputs", "project", "Edit Inputs", "Space type, size, density, and capacity.", "section"),
  feature("studio.space", "project", "Space type", "Change the studio space type.", "function"),
  feature("studio.area", "project", "Studio carpet area", "Edit carpet area in the project panel.", "function"),
  feature("studio.units", "project", "Studio units", "sq ft or sq m in the project panel.", "button"),
  feature("studio.length", "project", "Studio length", "Edit floor length.", "function"),
  feature("studio.width", "project", "Studio width", "Edit floor width.", "function"),
  feature("studio.density", "project", "Studio density", "Edit density in the project panel.", "function"),
  feature("studio.seats", "project", "Studio capacity", "Edit seats in the project panel.", "function"),
  feature("studio.shape", "project", "Studio floor shape", "Change the floor outline.", "function"),
  feature("studio.feasibility", "project", "Feasibility", "Input checks before Generate Layouts.", "section"),
  feature("studio.generateInputs", "project", "Generate in Project panel", "Second Generate Layouts button.", "button"),
  feature("studio.planNote", "project", "Planning note", "Each click plans the next three layouts.", "section"),
  feature("studio.stagebar", "stage", "Canvas toolbar", "Views, zoom, and full screen above the drawing.", "section"),
  feature("studio.fsViews", "stage", "Full-screen views", "Blueprint to Slider while the canvas is full.", "section"),
  feature("studio.source", "stage", "Uploaded plan", "Show the original drawing.", "button"),
  feature("studio.zoom", "stage", "Zoom", "Zoom the drawing in and out.", "button"),
  feature("studio.fit", "stage", "Fit", "Fit the drawing to the canvas.", "button"),
  feature("studio.topView", "stage", "Top view", "Switch 3D and Render between angled and top.", "button"),
  feature("studio.viewLabel", "stage", "View label", "Option, floor, and size above the canvas.", "section"),
  feature("studio.fullscreen", "stage", "Full screen", "Enter or leave the full-screen canvas.", "button"),
  feature("studio.hint", "stage", "Canvas hint", "Drag, orbit, and compare hints.", "section"),
  feature("studio.labels", "stage", "Room labels", "Room names and areas on plans, 3D, and exports.", "function"),
  feature("studio.dimensions", "stage", "Floor dimensions", "Overall and room dimensions on plans and sheets.", "function"),
  feature("studio.sliderLabels", "stage", "Slider labels", "2D and 3D labels on the comparison wipe.", "section"),
  feature("studio.drawingNotes", "project", "Drawing conversion notes", "Notes listed after a floor plan is converted.", "section"),
  feature("studio.options", "options", "Option cards", "A, B, and C under the canvas.", "section"),
  feature("studio.statusbar", "studio", "Status bar", "Keyboard hint and live status.", "section"),
  feature("studio.progress", "studio", "Studio planning progress", "Live steps while layouts are generated.", "section"),
  feature("studio.vacant", "studio", "Empty floor notice", "Create layouts to draw this floor.", "section"),
  feature("option.a", "options", "Option A", "Efficient layout.", "view"),
  feature("option.b", "options", "Option B", "Balanced layout.", "view"),
  feature("option.c", "options", "Option C", "Premium layout.", "view"),
  feature("know.lead", "knowledge", "Knowledge lead", "How the studio plans a floor.", "section"),
  feature("know.layout", "knowledge", "This layout", "Workstations, area, and review score.", "section"),
  feature("know.intelligence", "knowledge", "Intelligence section", "The Intelligence report on Knowledge.", "section"),
  feature("know.options", "knowledge", "The three options", "A, B, and C comparison table.", "section"),
  feature("know.density", "knowledge", "Usual density", "Density by space type.", "section"),
  feature("know.library", "knowledge", "Library room sizes", "Room sizes from the current layout.", "section"),
  feature("know.areas", "knowledge", "Area terms", "Carpet, built-up, and super built-up.", "section"),
  feature("know.build", "knowledge", "Check before you build", "Drawing, exit, and specialist notes.", "section"),
  feature("know.keys", "knowledge", "Keyboard shortcuts", "Shortcut table on Knowledge.", "section"),
  feature("kb.header", "knowledgeBase", "Knowledge base header", "Title and planning copy.", "section"),
  feature("kb.stats", "knowledgeBase", "Knowledge base totals", "Domains, parameters, and refined counts.", "section"),
  feature("kb.domains", "knowledgeBase", "Domain list", "Facilities, allocation, and the other domains.", "section"),
  feature("kb.search", "knowledgeBase", "Search parameters", "Find a knowledge value.", "function"),
  feature("kb.refined", "knowledgeBase", "Refined only", "Show only refined values.", "function"),
  feature("kb.reset", "knowledgeBase", "Reset domain", "Restore a domain to its defaults.", "button"),
  feature("kb.domainHead", "knowledgeBase", "Domain summary", "Domain name, summary, and matrices.", "section"),
  feature("kb.entries", "knowledgeBase", "Parameter entries", "Editable knowledge values.", "section"),
  feature("kb.refine", "knowledgeBase", "Refinement panel", "Unsaved changes and the note.", "section"),
  feature("kb.save", "knowledgeBase", "Save refinement", "Write knowledge changes.", "button"),
  feature("kb.discard", "knowledgeBase", "Discard refinement", "Clear unsaved knowledge edits.", "button"),
  feature("kb.preview", "knowledgeBase", "Live preview", "Preview layouts from draft values.", "section"),
  feature("kb.history", "knowledgeBase", "Revision history", "Past knowledge refinements.", "section"),
  feature("kb.revert", "knowledgeBase", "Revert revision", "Restore a previous knowledge revision.", "button"),
  feature("header.projects", "header", "Projects link", "Open Layout Studio from the app header.", "button"),
  feature("header.studio", "header", "Studio link", "Open the studio from the app header.", "button"),
  feature("header.settings", "header", "Settings link", "Open Settings from the app header.", "button", true, true, true),
  feature("settings.rules", "settings", "Rules tab", "Turn NBC, Karnataka, and Bengaluru rules on or off.", "section"),
  feature("settings.knowledge", "settings", "Knowledge tab", "Browse and refine planning values.", "section"),
  feature("keys.views", "keys", "View keys", "1 to 6 switch views.", "function"),
  feature("keys.options", "keys", "Option keys", "A, B, and C choose a layout.", "function"),
  feature("keys.zoom", "keys", "Zoom keys", "+, −, and 0 zoom and fit.", "function"),
  feature("keys.undo", "keys", "Undo keys", "Ctrl+Z and Ctrl+Y.", "function"),
  feature("keys.escape", "keys", "Escape", "Close menus and leave full screen.", "function"),
  feature("settings.controls", "pages", "Studio controls", "Show, hide, enable, and disable every listed control.", "section", true, true, true),
  feature("settings.reset", "pages", "Reset settings", "Restore preferences and every control.", "button"),
];

export const FEATURE_BY_ID = Object.fromEntries(FEATURES.map((item) => [item.id, item])) as Record<FeatureId, FeatureDef>;

export const VIEW_FEATURE = {
  blueprint: "view.blueprint",
  "2d": "view.2d",
  "3d": "view.3d",
  render: "view.render",
  slider: "view.slider",
  knowledge: "view.knowledge",
  settings: "view.settings",
} as const;

export const OPTION_FEATURE = { A: "option.a", B: "option.b", C: "option.c" } as const;

export const INTEL_PAGE_FEATURE = {
  knowledge: "intel.page.knowledge",
  blueprint: "intel.page.blueprint",
  "2d": "intel.page.2d",
  "3d": "intel.page.3d",
  render: "intel.page.render",
  slider: "intel.page.slider",
  requirements: "intel.page.requirements",
  options: "intel.page.options",
  profile: "intel.page.profile",
} as const;

export type IntelPageId = keyof typeof INTEL_PAGE_FEATURE;
export type ViditViewId = keyof typeof VIEW_FEATURE;
export type ViditScreen = "profile" | "requirements" | "studio";

const LOCKED: FeatureId[] = ["page.settingsRoute", "view.settings", "header.settings", "settings.controls"];

export function defaultViditFeatures(): ViditFeatureMap {
  return Object.fromEntries(FEATURES.map((item) => [item.id, { visible: item.defaultVisible, enabled: item.defaultEnabled }])) as ViditFeatureMap;
}

const SERVER_FEATURES = defaultViditFeatures();
let cachedRaw: string | null | undefined;
let cachedFeatures = SERVER_FEATURES;

export function serverViditFeatures() {
  return SERVER_FEATURES;
}

export function mergeViditFeatures(raw: unknown): ViditFeatureMap {
  const next = defaultViditFeatures();
  if (!raw || typeof raw !== "object") return keepViditUsable(next);
  const source = raw as Record<string, Partial<FeatureState> | undefined>;
  for (const item of FEATURES) {
    const saved = source[item.id];
    if (!saved || typeof saved !== "object") continue;
    next[item.id] = {
      visible: typeof saved.visible === "boolean" ? saved.visible : item.defaultVisible,
      enabled: typeof saved.enabled === "boolean" ? saved.enabled : item.defaultEnabled,
    };
  }
  return keepViditUsable(next);
}

const SIMPLE_CHROME_KEY = "vidit-simple-chrome";

/** One-time hide of the old Knowledge buttons now that Settings holds the knowledge base. */
function simplifyKnowledgeChrome(features: ViditFeatureMap): { features: ViditFeatureMap; migrated: boolean } {
  if (typeof window === "undefined") return { features, migrated: false };
  if (window.localStorage.getItem(SIMPLE_CHROME_KEY)) return { features, migrated: false };
  window.localStorage.setItem(SIMPLE_CHROME_KEY, "1");
  return {
    migrated: true,
    features: keepViditUsable({
      ...features,
      "view.knowledge": { ...features["view.knowledge"], visible: false },
    }),
  };
}

export function keepViditUsable(features: ViditFeatureMap): ViditFeatureMap {
  const next = { ...features };
  for (const id of LOCKED) next[id] = { visible: true, enabled: true };
  const views = (Object.keys(VIEW_FEATURE) as ViditViewId[]).filter((view) => next[VIEW_FEATURE[view]].visible);
  if (!views.length) next["view.blueprint"] = { ...next["view.blueprint"], visible: true };
  const options = (["A", "B", "C"] as const).filter((option) => next[OPTION_FEATURE[option]].visible);
  if (!options.length) next["option.b"] = { ...next["option.b"], visible: true };
  if (!next["page.profile"].visible && !next["page.requirements"].visible && !next["page.studio"].visible) {
    next["page.studio"] = { ...next["page.studio"], visible: true };
  }
  return next;
}

export function featureShown(features: ViditFeatureMap, id: FeatureId) {
  return features[id]?.visible !== false;
}

export function featureOn(features: ViditFeatureMap, id: FeatureId) {
  return featureShown(features, id) && features[id]?.enabled !== false;
}

export function intelCheckOn(features: ViditFeatureMap, id: FeatureId) {
  return featureOn(features, "intel.master") && featureOn(features, id);
}

export function intelOnPage(features: ViditFeatureMap, page: IntelPageId) {
  if (!featureOn(features, "intel.master") || !featureOn(features, INTEL_PAGE_FEATURE[page])) return false;
  return (["intel.adjacency", "intel.zoning", "intel.clearance", "intel.circulation", "intel.facilities", "intel.review", "intel.issues"] as const).some((id) =>
    featureOn(features, id),
  );
}

export function firstVisibleView(features: ViditFeatureMap, preferred?: ViditViewId | null): ViditViewId {
  if (preferred && featureShown(features, VIEW_FEATURE[preferred])) return preferred;
  const order: ViditViewId[] = ["blueprint", "2d", "3d", "render", "slider", "knowledge", "settings"];
  return order.find((view) => featureShown(features, VIEW_FEATURE[view])) ?? "blueprint";
}

export function firstVisibleScreen(features: ViditFeatureMap, preferred?: ViditScreen | null): ViditScreen {
  const order: ViditScreen[] = preferred ? [preferred, "profile", "requirements", "studio"] : ["profile", "requirements", "studio"];
  const pageOf = { profile: "page.profile", requirements: "page.requirements", studio: "page.studio" } as const;
  return order.find((screen) => featureShown(features, pageOf[screen])) ?? "studio";
}

export function firstVisibleOption(features: ViditFeatureMap, preferred?: "A" | "B" | "C") {
  const order = ["A", "B", "C"] as const;
  if (preferred && featureShown(features, OPTION_FEATURE[preferred])) return preferred;
  return order.find((option) => featureShown(features, OPTION_FEATURE[option])) ?? "B";
}

export function readViditFeatures(): ViditFeatureMap {
  if (typeof window === "undefined") return SERVER_FEATURES;
  try {
    const raw = window.localStorage.getItem(FEATURE_KEY);
    if (raw === cachedRaw) return cachedFeatures;
    cachedRaw = raw;
    const simplified = simplifyKnowledgeChrome(mergeViditFeatures(raw ? JSON.parse(raw) : null));
    cachedFeatures = simplified.features;
    if (simplified.migrated) {
      window.localStorage.setItem(FEATURE_KEY, JSON.stringify(cachedFeatures));
      cachedRaw = window.localStorage.getItem(FEATURE_KEY);
    }
    return cachedFeatures;
  } catch {
    return SERVER_FEATURES;
  }
}

export function writeViditFeatures(features: ViditFeatureMap) {
  const next = keepViditUsable(features);
  if (typeof window === "undefined") return next;
  const raw = JSON.stringify(next);
  window.localStorage.setItem(FEATURE_KEY, raw);
  cachedRaw = raw;
  cachedFeatures = next;
  window.dispatchEvent(new Event(FEATURE_EVENT));
  return next;
}

export function patchViditFeature(id: FeatureId, patch: Partial<FeatureState>) {
  if (FEATURE_BY_ID[id]?.locked) return readViditFeatures();
  const current = readViditFeatures();
  return writeViditFeatures({ ...current, [id]: { ...current[id], ...patch } });
}

export function setGroupFeatures(group: FeatureGroupId, patch: Partial<FeatureState>) {
  const current = readViditFeatures();
  const next = { ...current };
  for (const item of FEATURES) {
    if (item.group !== group || item.locked) continue;
    next[item.id] = { ...next[item.id], ...patch };
  }
  return writeViditFeatures(next);
}

export function resetViditFeatures() {
  return writeViditFeatures(defaultViditFeatures());
}
