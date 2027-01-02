import { clamp } from "./catalog";
import { basePlanOf, underlayVisible } from "./document";
import { drawPlan } from "./draw";
import { sliderPlanSvg, floorViewBox, wipeSheetSvg } from "./sheet";
import { VIDIT_OPTIONS } from "./viditEngine";
import { featureShown, type FeatureId, type ViditFeatureMap } from "./viditFeatures";
import type { PlanUnits } from "./planUnits";
import type { LayoutDoc, Look, OptionId, StudioState } from "./types";

export type SliderLayer = "base" | "sheet" | "plan" | "3d" | "render" | "orig" | "before";

export const SLIDER_LAYERS: Array<{ id: SliderLayer; name: string }> = [
  { id: "base", name: "Base Plan" },
  { id: "sheet", name: "Blueprint" },
  { id: "plan", name: "2D" },
  { id: "3d", name: "3D" },
  { id: "render", name: "Render" },
  { id: "orig", name: "Uploaded drawing" },
  { id: "before", name: "Before" },
];

export const SLIDER_FOUR: SliderLayer[] = ["sheet", "plan", "3d", "render"];

export const SLIDER_LAYER_NAMES = Object.fromEntries(SLIDER_LAYERS.map((item) => [item.id, item.name])) as Record<SliderLayer, string>;

const LAYER_VIEW: Partial<Record<SliderLayer, FeatureId>> = {
  base: "view.base",
  sheet: "view.blueprint",
  plan: "view.2d",
  "3d": "view.3d",
  render: "view.render",
};

export function sliderLayerShown(features: ViditFeatureMap, layer: SliderLayer) {
  const view = LAYER_VIEW[layer];
  return !view || featureShown(features, view);
}

export function availableSliderLayers(state: StudioState, before: LayoutDoc | null, features: ViditFeatureMap) {
  return SLIDER_LAYERS.filter((item) => {
    if (!sliderLayerShown(features, item.id)) return false;
    if (item.id === "orig") return Boolean(state.under);
    if (item.id === "before") return Boolean(before);
    return true;
  });
}

export function defaultSliderPair(layers: Array<{ id: SliderLayer }>): [SliderLayer, SliderLayer] {
  const ids = layers.map((item) => item.id);
  const left = (["plan", "sheet", "3d", "render"] as SliderLayer[]).find((id) => ids.includes(id)) ?? ids[0] ?? "plan";
  const right = (["3d", "render", "sheet", "plan"] as SliderLayer[]).find((id) => ids.includes(id) && id !== left) ?? left;
  return [left, right];
}

export function fourSliderLayers(features: ViditFeatureMap) {
  return SLIDER_FOUR.filter((layer) => sliderLayerShown(features, layer));
}

export function sameWipe(leftLayer: SliderLayer, left: OptionId, rightLayer: SliderLayer, right: OptionId) {
  if (leftLayer !== rightLayer) return false;
  return leftLayer === "orig" || leftLayer === "before" || leftLayer === "base" || left === right;
}

export function bandClip(index: number, positions: number[], vertical: boolean) {
  const edges = [0, ...positions, 100];
  const start = edges[index];
  const end = edges[index + 1];
  return vertical ? `inset(${start}% 0 ${100 - end}% 0)` : `inset(0 ${100 - end}% 0 ${start}%)`;
}

export function clampSliderPan(pan: { x: number; y: number }, zoom: number, size: { width: number; height: number } | null) {
  if (!size || zoom <= 1) return { x: 0, y: 0 };
  return {
    x: clamp(pan.x, size.width * (1 - zoom), 0),
    y: clamp(pan.y, size.height * (1 - zoom), 0),
  };
}

export function sliderBandName(layer: SliderLayer, option: OptionId, four: boolean, left: OptionId, right: OptionId) {
  const name = SLIDER_LAYER_NAMES[layer];
  if (four || left === right || layer === "orig" || layer === "before" || layer === "base") return name;
  return `${name}, option ${option} ${VIDIT_OPTIONS[option].name}`;
}

export function sliderKeyMove(key: string, vertical: boolean, shift: boolean): { jump: 0 | 100 } | { delta: number } | null {
  if (key === "Home") return { jump: 0 };
  if (key === "End") return { jump: 100 };
  const step = shift ? 10 : 2;
  const delta =
    (!vertical && key === "ArrowLeft") || (vertical && key === "ArrowUp")
      ? -step
      : (!vertical && key === "ArrowRight") || (vertical && key === "ArrowDown")
        ? step
        : 0;
  return delta ? { delta } : null;
}

export function moveSliderSplit(value: number, fourSplits: number[], handle: number, four: boolean) {
  if (!four) return { split: clamp(value, 0, 100), fourSplits };
  const next = [...fourSplits];
  const min = handle === 0 ? 0 : next[handle - 1];
  const max = handle === next.length - 1 ? 100 : next[handle + 1];
  next[handle] = clamp(value, min, max);
  return { split: value, fourSplits: next };
}

export function nearestSliderHandle(value: number, fourSplits: number[]) {
  return fourSplits.reduce((best, item, index) => (Math.abs(item - value) < Math.abs(fourSplits[best] - value) ? index : best), 0);
}

export function followSliderOption(
  previous: OptionId,
  current: OptionId,
  left: OptionId,
  right: OptionId,
  leftLayer: SliderLayer,
  rightLayer: SliderLayer,
) {
  if (previous === current) return { left, right };
  let nextLeft = left === previous ? current : left;
  let nextRight = right === previous ? current : right;
  if (sameWipe(leftLayer, nextLeft, rightLayer, nextRight)) {
    if (left === previous) nextLeft = previous;
    else if (right === previous) nextRight = previous;
  }
  return { left: nextLeft, right: nextRight };
}

export function pickSliderSide(
  side: 0 | 1,
  nextLayer: SliderLayer,
  nextOption: OptionId,
  leftLayer: SliderLayer,
  left: OptionId,
  rightLayer: SliderLayer,
  right: OptionId,
) {
  const currentLayer = side === 0 ? leftLayer : rightLayer;
  const currentOption = side === 0 ? left : right;
  const otherLayer = side === 0 ? rightLayer : leftLayer;
  const otherOption = side === 0 ? right : left;
  if (!sameWipe(nextLayer, nextOption, otherLayer, otherOption)) {
    return side === 0
      ? { leftLayer: nextLayer, left: nextOption, rightLayer, right }
      : { leftLayer, left, rightLayer: nextLayer, right: nextOption };
  }
  return side === 0
    ? { leftLayer: nextLayer, left: nextOption, rightLayer: currentLayer, right: currentOption }
    : { leftLayer: currentLayer, left: currentOption, rightLayer: nextLayer, right: nextOption };
}

export function sliderLayerMarkup(
  layer: SliderLayer,
  option: OptionId,
  state: StudioState,
  shot: string | null,
  before: LayoutDoc | null,
  units: PlanUnits,
  view: { labels?: boolean; dimensions?: boolean },
  look: Look = state.look,
) {
  const doc = layer === "before" && before ? before : state.opt[option];
  if (layer === "orig" && underlayVisible(state.under, option, doc) && state.under) {
    const under = state.under;
    return `<svg viewBox="${floorViewBox(doc)}" aria-label="Uploaded drawing"><rect x="-300" y="-300" width="900" height="900" fill="#fff"/><image href="${under.src}" x="${under.x}" y="${under.y}" width="${under.w}" height="${under.h}" preserveAspectRatio="none"/></svg>`;
  }
  if (layer === "base") return wipeSheetSvg(basePlanOf(state), option, false, units, "Base Plan");
  if (layer === "sheet") return wipeSheetSvg(doc, option, false, units);
  if ((layer === "3d" || layer === "render") && shot) {
    return `<img src="${shot}" alt="${layer === "render" ? "Render" : "3D"} option ${option}" />`;
  }
  if (layer === "3d" || layer === "render") {
    return sliderPlanSvg(doc, look, units, view);
  }
  return `<svg viewBox="${floorViewBox(doc)}" aria-label="${layer === "before" ? "Before" : `Option ${option}`}">${drawPlan(doc, look, { dimensions: view.dimensions !== false, units, labels: view.labels })}</svg>`;
}

export function previousSliderLayout(history: string[], at: number, option: OptionId): LayoutDoc | null {
  if (at <= 0 || at >= history.length) return null;
  try {
    const saved = JSON.parse(history[at - 1]) as { state?: { opt?: Partial<Record<OptionId, LayoutDoc>> } };
    return saved.state?.opt?.[option] ?? null;
  } catch {
    return null;
  }
}
