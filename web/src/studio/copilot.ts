import { ACCENTS, clamp, FINISHES, FLOORS, LIGHTS, LIMITS } from "./catalog";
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

export function clampBriefValue(key: keyof typeof LIMITS, value: number) {
  const [min, max] = LIMITS[key];
  return clamp(key === "budget" ? value : Math.round(value), min, max);
}

export function knownFinish(value: string): value is FinishId {
  return value in FINISHES;
}
