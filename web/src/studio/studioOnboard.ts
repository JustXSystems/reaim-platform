import { LIMITS, SQFT_PER_M2 } from "./catalog";
import { studioFloorFromArea } from "@/lib/api";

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
