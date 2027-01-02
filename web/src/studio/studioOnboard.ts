import { generateBlockReason, LIMITS, SQFT_PER_M2 } from "./catalog";
import { studioFloorFromArea } from "@/lib/api";
import { formatBriefArea, formatBriefDensity, type PlanUnits } from "./planUnits";
import { FLOOR_SHAPES, floorShapeOf, shapeFill } from "./viditShapes";

export const PROFILE_KEY = "vidit-studio-profile";
export const LAUNCH_KEY = "vidit-studio-launch";
export const ENTERED_KEY = "vidit-studio-entered";
export const THEME_KEY = "reaim-theme";

export type StudioProfile = {
  name: string;
  company: string;
  email: string;
  mobile: string;
  role: string;
};

export type StudioLaunch = {
  name: string;
  by: string;
  areaSqft: number;
  seats: number;
  density: number;
  space: string;
  lengthFt?: number;
  widthFt?: number;
};

export const SPACE_TYPES = [
  { id: "office", name: "Office", project: "Corporate office", unit: "workstations", field: "Workstations", help: "Desks you need", dens: "Carpet area for each person", def: [14000, 100, 130] as const },
  { id: "cowork", name: "Co-working", project: "Co-working space", unit: "hot desks", field: "Hot desks", help: "Open desks, not counting cabins", dens: "Carpet area for each hot desk", def: [10000, 85, 110] as const },
  { id: "training", name: "Training centre", project: "Training centre", unit: "hall seats", field: "Hall seats", help: "Desks in the main hall", dens: "Carpet area for each hall seat", def: [8000, 60, 120] as const },
  { id: "restaurant", name: "Restaurant / cafe", project: "Restaurant", unit: "covers", field: "Covers", help: "Dining seats you need", dens: "Carpet area for each cover, with kitchen", def: [4000, 45, 80] as const },
  { id: "clinic", name: "Clinic", project: "Clinic", unit: "waiting seats", field: "Waiting seats", help: "Chairs in the waiting hall", dens: "Carpet area for each waiting seat", def: [5000, 90, 50] as const },
  { id: "retail", name: "Retail store", project: "Retail store", unit: "racks", field: "Display racks", help: "Shelf units, about 4 ft wide", dens: "Carpet area for each rack", def: [6000, 70, 80] as const },
] as const;

export const PROFILE_ROLES = [
  "Business / Corporate Client",
  "Architect / Interior Designer",
  "Space Planner / Workplace Designer",
  "Real Estate Professional",
  "Facility / Project Manager",
  "Design & Build Contractor",
  "Co-working / Managed Office Provider",
  "Student / Researcher",
  "Other",
];

export function spaceById(id: string) {
  return SPACE_TYPES.find((item) => item.id === id) ?? SPACE_TYPES[0];
}

export function floorFromLaunch(launch: Pick<StudioLaunch, "areaSqft" | "lengthFt" | "widthFt">) {
  if (launch.lengthFt && launch.widthFt) {
    const width = Math.min(200, Math.max(6, Math.round((launch.lengthFt * 0.3048) * 100) / 100));
    const depth = Math.min(200, Math.max(5, Math.round((launch.widthFt * 0.3048) * 100) / 100));
    return { width, depth, clamped: Math.abs(width - launch.lengthFt * 0.3048) > 0.05 || Math.abs(depth - launch.widthFt * 0.3048) > 0.05 };
  }
  return studioFloorFromArea(launch.areaSqft);
}

export function capacityOf(areaSqft: number, density: number) {
  if (!(areaSqft > 0) || !(density > 0)) return 0;
  return Math.floor(areaSqft / density + 1e-6);
}

export type LayoutFeasibility = {
  ok: boolean;
  errors: string[];
  warnings: string[];
};

export type FeasibilityInput = {
  areaSqft: number;
  seats: number;
  density: number;
  lengthFt?: number;
  widthFt?: number;
  drawnWidthM?: number;
  drawnDepthM?: number;
  units?: PlanUnits;
};

function rawFloorSize(input: FeasibilityInput) {
  if (input.drawnWidthM && input.drawnDepthM) return { width: input.drawnWidthM, depth: input.drawnDepthM };
  if (input.lengthFt && input.widthFt) return { width: input.lengthFt * 0.3048, depth: input.widthFt * 0.3048 };
  const squareMetres = Math.max(0.01, input.areaSqft) * 0.09290304;
  const ratio = 30 / 18;
  const width = Math.sqrt(squareMetres * ratio);
  return { width, depth: squareMetres / width };
}

/** Cheap checks that can run while the brief is being typed, before a layout is planned. */
export function checkLayoutFeasibility(input: FeasibilityInput): LayoutFeasibility {
  const errors: string[] = [];
  const warnings: string[] = [];
  const drawn = Boolean(input.drawnWidthM && input.drawnDepthM);
  if (!drawn && !(input.areaSqft > 0) && !(input.lengthFt && input.widthFt)) {
    errors.push("Enter a carpet area, or both length and width, before generating layouts.");
  }
  if (!(input.seats > 0)) errors.push("Enter the number of people before generating layouts.");
  else if (input.seats < LIMITS.ws[0] || input.seats > LIMITS.ws[1]) {
    errors.push(`People must be between ${LIMITS.ws[0]} and ${LIMITS.ws[1]} before generating layouts.`);
  }
  if (!(input.density > 0)) errors.push("Enter the density before generating layouts.");
  else if (input.density < LIMITS.density[0] || input.density > LIMITS.density[1]) {
    errors.push(`Density must be between ${formatBriefDensity(LIMITS.density[0], input.units ?? "ft")} and ${formatBriefDensity(LIMITS.density[1], input.units ?? "ft")} per person.`);
  }
  const size = rawFloorSize(input);
  if (drawn || input.areaSqft > 0 || (input.lengthFt && input.widthFt)) {
    const blocked = generateBlockReason(size.width, size.depth);
    if (blocked) errors.push(blocked);
  }
  const holds = capacityOf(input.areaSqft, input.density);
  if (holds > 0 && input.seats > holds) {
    warnings.push(
      `${Math.round(input.seats)} people need ${formatBriefArea(input.seats * input.density, input.units ?? "ft")} at this density, but the floor is ${formatBriefArea(input.areaSqft, input.units ?? "ft")} and holds ${holds}. Generate Layouts will still plan and report what fits.`,
    );
  }
  return { ok: errors.length === 0, errors, warnings };
}

export function feasibilitySummary(report: LayoutFeasibility) {
  return report.errors[0] || report.warnings[0] || "";
}

export function blankMeasure(value: number | string | null | undefined) {
  if (value === "" || value == null) return true;
  const next = Number(value);
  return !Number.isFinite(next) || next <= 0;
}

export type FloorInputs = {
  areaSqft: number;
  lengthFt: number;
  widthFt: number;
  density: number;
  seats: number;
  shape: string;
};

export type FloorSyncSource = "area" | "length" | "width" | "density" | "seats" | "shape";

export function dimsFromCarpet(areaSqft: number, shape: string, aspect = 30 / 18) {
  const fill = shapeFill(shape);
  const ratio = floorShapeOf(shape) === "rect" ? aspect : FLOOR_SHAPES[floorShapeOf(shape)].ratio;
  const widthFt = Math.sqrt(Math.max(areaSqft, 1) / fill / Math.max(ratio, 0.1));
  return { lengthFt: widthFt * ratio, widthFt };
}

export function carpetFromDims(lengthFt: number, widthFt: number, shape: string) {
  return lengthFt * widthFt * shapeFill(shape);
}

export function seatsFromEngine(areaSqft: number, density: number, seatMin: number = LIMITS.ws[0], seatMax: number = LIMITS.ws[1]) {
  const held = capacityOf(areaSqft, density);
  if (!held) return seatMin;
  return Math.min(seatMax, Math.max(seatMin, held));
}

/** Keeps length, width, carpet area, density, and seats in step. */
export function syncFloorInputs(
  current: FloorInputs,
  source: FloorSyncSource,
  patch: Partial<FloorInputs> = {},
  options: { aspect?: number; densityDefault?: number; seatMin?: number; seatMax?: number } = {},
): FloorInputs {
  let areaSqft = patch.areaSqft ?? current.areaSqft;
  let lengthFt = patch.lengthFt ?? current.lengthFt;
  let widthFt = patch.widthFt ?? current.widthFt;
  let density = patch.density ?? current.density;
  let seats = patch.seats ?? current.seats;
  const shape = patch.shape ?? current.shape;
  const aspect = options.aspect ?? 30 / 18;
  const densityDefault = options.densityDefault ?? 100;

  if (source === "area" || source === "shape") {
    if (source === "shape" && blankMeasure(areaSqft) && !blankMeasure(lengthFt) && !blankMeasure(widthFt)) {
      areaSqft = carpetFromDims(lengthFt, widthFt, shape);
    }
    if (!blankMeasure(areaSqft)) {
      const dims = dimsFromCarpet(areaSqft, shape, aspect);
      lengthFt = dims.lengthFt;
      widthFt = dims.widthFt;
    }
  } else if (source === "length" || source === "width") {
    if (blankMeasure(areaSqft)) {
      if (!blankMeasure(lengthFt) && !blankMeasure(widthFt)) areaSqft = carpetFromDims(lengthFt, widthFt, shape);
    } else if (source === "length" && !blankMeasure(lengthFt)) {
      widthFt = areaSqft / shapeFill(shape) / lengthFt;
    } else if (source === "width" && !blankMeasure(widthFt)) {
      lengthFt = areaSqft / shapeFill(shape) / widthFt;
    }
  }

  const areaJustFilled = (source === "length" || source === "width" || source === "shape") && blankMeasure(current.areaSqft) && !blankMeasure(areaSqft);
  if (!blankMeasure(areaSqft) && (blankMeasure(density) || (source === "area" && !blankMeasure(patch.areaSqft)) || source === "shape" || areaJustFilled)) {
    density = densityDefault;
  }
  if (source === "seats" && !blankMeasure(seats) && !blankMeasure(areaSqft)) {
    density = areaSqft / seats;
  } else if (!blankMeasure(areaSqft) && !blankMeasure(density)) {
    seats = seatsFromEngine(areaSqft, density, options.seatMin, options.seatMax);
  }

  return { areaSqft, lengthFt, widthFt, density, seats, shape };
}

export function clampLaunch(launch: StudioLaunch): StudioLaunch {
  const density = Math.min(LIMITS.density[1], Math.max(LIMITS.density[0], Math.round(launch.density) || LIMITS.density[0]));
  const seats = Math.min(LIMITS.ws[1], Math.max(LIMITS.ws[0], Math.round(launch.seats) || LIMITS.ws[0]));
  const areaSqft = Math.max(100, Math.round(launch.areaSqft) || 100);
  return { ...launch, density, seats, areaSqft, name: launch.name.trim() || spaceById(launch.space).project };
}

export function readProfile(): StudioProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StudioProfile>;
    if (!parsed.name) return null;
    return {
      name: String(parsed.name),
      company: String(parsed.company || ""),
      email: String(parsed.email || ""),
      mobile: String(parsed.mobile || ""),
      role: String(parsed.role || ""),
    };
  } catch {
    return null;
  }
}

export function writeProfile(profile: StudioProfile) {
  window.localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

export function clearProfile() {
  window.localStorage.removeItem(PROFILE_KEY);
}

export function readLaunch(): StudioLaunch | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(LAUNCH_KEY);
    return raw ? (JSON.parse(raw) as StudioLaunch) : null;
  } catch {
    return null;
  }
}

export function writeLaunch(launch: StudioLaunch) {
  window.sessionStorage.setItem(LAUNCH_KEY, JSON.stringify(clampLaunch(launch)));
  window.sessionStorage.setItem(ENTERED_KEY, "1");
}

export function takeLaunch() {
  const launch = readLaunch();
  window.sessionStorage.removeItem(LAUNCH_KEY);
  return launch;
}

export function clearLaunch() {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(LAUNCH_KEY);
}

export function markEntered() {
  window.sessionStorage.setItem(ENTERED_KEY, "1");
}

export function hasEntered() {
  if (typeof window === "undefined") return false;
  return window.sessionStorage.getItem(ENTERED_KEY) === "1";
}

export function leaveStudio() {
  window.sessionStorage.removeItem(ENTERED_KEY);
  window.sessionStorage.removeItem(LAUNCH_KEY);
}

export function carpetFromMetres(width: number, depth: number) {
  return Math.round(width * depth * SQFT_PER_M2);
}

let pendingFile: File | null = null;
export function setPendingStudioFile(file: File | null) {
  pendingFile = file;
}
export function peekPendingStudioFile() {
  return pendingFile;
}

export function takePendingStudioFile() {
  const file = pendingFile;
  pendingFile = null;
  return file;
}
