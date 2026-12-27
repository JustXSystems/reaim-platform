import { ACCENTS, clamp, FINISHES, FLOOR_LIMITS, FLOORS, LIGHTS, LIMITS } from "./catalog";
import type { AccentId, Brief, FinishId, FloorId, LightId } from "./types";

export type CopilotChange = Partial<Brief> & {
  finish?: FinishId;
  light?: LightId;
  floor?: FloorId;
  accent?: AccentId;
};

export function parseCopilot(text: string): CopilotChange {
  const source = text.toLowerCase();
  const change: CopilotChange = {};
  const number = (pattern: RegExp) => {
    const match = source.match(pattern);
    return match ? Number(match[1]) : null;
  };
  const workstations = number(/(\d+)\s*(?:work\s?stations?|desks?|seats?|people|staff)/);
  if (workstations != null) change.ws = workstations;
  const meetings = number(/(\d+)\s*(?:meeting|conference)/);
  if (meetings != null) change.meet = meetings;
  const cabins = number(/(\d+)\s*(?:executive\s*)?cabins?/);
  if (cabins != null) change.cab = cabins;
  const booths = number(/(\d+)\s*(?:phone\s*)?booths?/);
  if (booths != null) change.booth = booths;
  const lakhs = number(/([\d.]+)\s*(?:lakhs?|lacs?)/);
  if (lakhs != null) change.budget = lakhs * 1e5;
  const crores = number(/([\d.]+)\s*(?:crores?|cr)\b/);
  if (crores != null) change.budget = crores * 1e7;
  const size = source.match(/([\d.]+)\s*(?:m\s*)?[x×]\s*([\d.]+)/);
  if (size) {
    change.W = Number(size[1]);
    change.D = Number(size[2]);
  }
  if (/premium|luxury/.test(source)) change.finish = "premium";
  if (/cheap|save|reduce.*cost|economy|essential/.test(source)) change.finish = "essential";
  for (const key of Object.keys(LIGHTS) as LightId[]) {
    if (new RegExp(`\\b${key}\\b`).test(source)) change.light = key;
  }
  for (const key of Object.keys(FLOORS) as FloorId[]) {
    if (source.includes(key)) change.floor = key;
  }
  for (const key of Object.keys(ACCENTS) as AccentId[]) {
    if (new RegExp(`\\b${key}\\b`).test(source)) change.accent = key;
  }
  return change;
}

export function copilotReply(
  text: string,
  changed: boolean,
  geometry: boolean,
  summary: { ws: number; W: number; D: number; cost: string },
) {
  if (changed) return geometry ? "The layout was redrawn from the updated brief." : "I updated the brief.";
  const source = text.toLowerCase();
  if (/cost|budget|price|boq|estimate/.test(source)) {
    return `The current estimate is ${summary.cost}. Insights and BOQ show the sample rates.`;
  }
  if (/\?|how many|what |which |where /.test(source)) {
    return `This layout has ${summary.ws} workstations on a ${summary.W} × ${summary.D} m floor. Ask me to change seats, rooms, finishes, or the budget.`;
  }
  if (/move|drag|rotate|nudge/.test(source)) {
    return "To move or rotate one item, drag it on the 2D plan or use the inspector.";
  }
  return "I can change seats, rooms, floor size, finishes, lighting, or budget. To move one item, drag it on the plan.";
}

export function clampBriefValue(key: keyof typeof LIMITS, value: number) {
  const [min, max] = key === "W" || key === "D" ? FLOOR_LIMITS[key] : LIMITS[key];
  if (key === "budget") return clamp(value, min, max);
  if (key === "W" || key === "D") return clamp(Math.round(value * 100) / 100, min, max);
  return clamp(Math.round(value), min, max);
}

export function knownFinish(value: string): value is FinishId {
  return value in FINISHES;
}
