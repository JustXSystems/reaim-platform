import { apiBase } from "@/lib/paths";
import { slimState } from "./document";
import type { StudioState, Underlay } from "./types";

export function cacheKey(projectId?: string) {
  return projectId ? `reaim1:${projectId}` : "reaim1";
}

export function underlayKey(projectId?: string) {
  return projectId ? `reaim1u:${projectId}` : "reaim1u";
}

export function readCache(projectId?: string): Partial<StudioState> | null {
  try {
    const raw = localStorage.getItem(cacheKey(projectId));
    return raw ? (JSON.parse(raw) as Partial<StudioState>) : null;
  } catch {
    return null;
  }
}

export function readUnderlayCache(projectId?: string): Underlay | null {
  try {
    const raw = localStorage.getItem(underlayKey(projectId));
    return raw ? (JSON.parse(raw) as Underlay) : null;
  } catch {
    return null;
  }
}

export function clearStudioCache(projectId?: string) {
  try {
    localStorage.removeItem(cacheKey(projectId));
    localStorage.removeItem(underlayKey(projectId));
  } catch {
    // Browser storage is only a cache; the project record remains the source of truth.
  }
}

export function writeCache(state: StudioState, projectId?: string) {
  try {
    localStorage.setItem(cacheKey(projectId), JSON.stringify(slimState(state)));
    if (state.under) localStorage.setItem(underlayKey(projectId), JSON.stringify(state.under));
    else localStorage.removeItem(underlayKey(projectId));
  } catch {
    // Browser storage is only a cache; the project record remains the source of truth.
  }
}

export async function loadRemoteStudio(projectId: string): Promise<{ document: Partial<StudioState>; underlay: Underlay | null } | null> {
  let response: Response;
  try {
    response = await fetch(`${apiBase}/projects/${projectId}/studio`, { cache: "no-store" });
  } catch {
    throw new Error("The studio document could not be loaded.");
  }
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("The studio document could not be loaded.");
  return (await response.json()) as { document: Partial<StudioState>; underlay: Underlay | null };
}

export async function saveRemoteStudio(projectId: string, state: StudioState) {
  const response = await fetch(`${apiBase}/projects/${projectId}/studio`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ document: slimState(state), underlay: state.under ?? null }),
  });
  if (!response.ok) throw new Error("The layout could not be saved to the project.");
}

export async function clearRemoteStudio(projectId: string) {
  await fetch(`${apiBase}/projects/${projectId}/studio`, { method: "DELETE" });
}
