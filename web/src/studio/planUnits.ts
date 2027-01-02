import { SQFT_PER_M2 } from "./catalog";

/** Layout Studio display units. Geometry stays in metres. */
export type PlanUnits = "ft" | "m";

export const M_PER_FT = 0.3048;

export function formatPlanArea(areaM2: number, units?: PlanUnits) {
  if (units === "ft") return `${Math.round(areaM2 * SQFT_PER_M2).toLocaleString("en-IN")} sq ft`;
  if (units === "m") return `${areaM2.toFixed(1)} sq m`;
  return `${areaM2.toFixed(1)} m²`;
}

export function formatPlanLength(metres: number, units?: PlanUnits, digits = 1) {
  if (units === "ft") return `${(metres / M_PER_FT).toFixed(digits)} ft`;
  return `${metres.toFixed(digits)} m`;
}

export function formatPlanFeetInches(metres: number) {
  const ticks = Math.round((metres / M_PER_FT) * 12);
  const feet = Math.floor(ticks / 12);
  const inches = Math.abs(ticks % 12);
  return `${feet}'-${inches}"`;
}

export function formatPlanSize(widthM: number, depthM: number, units?: PlanUnits) {
  if (units === "ft") return `${(widthM / M_PER_FT).toFixed(1)} × ${(depthM / M_PER_FT).toFixed(1)} ft`;
  if (units === "m") return `${widthM.toFixed(2)} × ${depthM.toFixed(2)} m`;
  return `${widthM.toFixed(2)} × ${depthM.toFixed(2)}`;
}

export function formatPlanSpan(widthM: number, depthM: number, units: PlanUnits) {
  if (units === "ft") return `${Math.round(widthM / M_PER_FT)} × ${Math.round(depthM / M_PER_FT)} ft`;
  return `${widthM.toFixed(1)} × ${depthM.toFixed(1)} m`;
}

export function formatBriefArea(areaSqft: number, units: PlanUnits) {
  if (units === "m") {
    const sqm = areaSqft / SQFT_PER_M2;
    return `${sqm.toFixed(sqm < 300 ? 1 : 0)} sq m`;
  }
  return `${Math.round(areaSqft).toLocaleString("en-IN")} sq ft`;
}

export function formatBriefDensity(densitySqft: number, units: PlanUnits) {
  if (units === "m") return `${(densitySqft / SQFT_PER_M2).toFixed(1)} sq m`;
  return `${Math.round(densitySqft).toLocaleString("en-IN")} sq ft`;
}

export function sheetArea(areaM2: number, units?: PlanUnits) {
  if (units === "ft") return Math.round(areaM2 * SQFT_PER_M2).toLocaleString("en-US");
  return areaM2.toFixed(1);
}

export function sheetSize(widthM: number, depthM: number, units?: PlanUnits) {
  if (units === "ft") return `${(widthM / M_PER_FT).toFixed(1)} × ${(depthM / M_PER_FT).toFixed(1)}`;
  return `${widthM.toFixed(2)} × ${depthM.toFixed(2)}`;
}

export function sheetDimension(metres: number, units?: PlanUnits) {
  if (units === "ft") return formatPlanFeetInches(metres);
  return Math.round(metres * 1000).toLocaleString("en-US");
}
