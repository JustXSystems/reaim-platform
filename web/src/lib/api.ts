import type { RulePack } from "@/compliance/types";
import type { KnowledgeBase, KnowledgeChange, KnowledgeRevision } from "@/knowledge/types";
import { apiBase, PUBLIC_API } from "./paths";

export type Project = {
  id: string;
  name: string;
  city: string;
  area_sqft: number;
  seats: number;
  density_sqft: number;
  finish_level: string;
  status: string;
  created_at: string;
  updated_at: string;
};

export type Health = {
  status: string;
  service: string;
  database: string;
};

const OFFLINE = process.env.NODE_ENV === "production" ? "The project service is not answering. Try again in a minute." : `Cannot reach the API at ${apiBase}. Start the API on port 8000.`;

/** A page being rendered on the server says the API is not answering instead of waiting for it. */
const limit = () => (typeof window === "undefined" ? AbortSignal.timeout(8000) : undefined);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
      cache: "no-store",
      signal: init?.signal ?? limit(),
    });
  } catch {
    throw new Error(OFFLINE);
  }
  if (!response.ok) {
    if (path.startsWith("/knowledge")) {
      const detail = await response
        .json()
        .then((body: { detail?: unknown }) => (typeof body.detail === "string" ? body.detail : null))
        .catch(() => null);
      if (detail) throw new Error(detail);
    }
    throw new Error(`${path} failed with ${response.status}`);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export function getHealth() {
  return request<Health>("/health");
}

export function listProjects() {
  return request<Project[]>("/projects");
}

export function createProject(payload: {
  name: string;
  city: string;
  area_sqft: number;
  seats: number;
  density_sqft: number;
  finish_level: string;
}) {
  return request<Project>("/projects", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getProject(id: string) {
  return request<Project>(`/projects/${id}`);
}

export function updateProject(
  id: string,
  payload: Partial<{
    name: string;
    city: string;
    area_sqft: number;
    seats: number;
    density_sqft: number;
    finish_level: string;
    status: string;
  }>,
) {
  return request<Project>(`/projects/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteProject(id: string) {
  return request<void>(`/projects/${id}`, {
    method: "DELETE",
  });
}

export type StudioDocumentResponse = {
  project_id: string;
  document: Record<string, unknown>;
  underlay: Record<string, unknown> | null;
  updated_at: string;
};

export async function getStudioDocument(id: string) {
  let response: Response;
  try {
    response = await fetch(`${apiBase}/projects/${id}/studio`, { cache: "no-store", signal: limit() });
  } catch {
    throw new Error(OFFLINE);
  }
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`/projects/${id}/studio failed with ${response.status}`);
  }
  return (await response.json()) as StudioDocumentResponse;
}

export function getComplianceRules(jurisdiction?: string) {
  const query = jurisdiction ? `?jurisdiction=${encodeURIComponent(jurisdiction)}` : "";
  return request<{ jurisdiction: string | null; on: string; packs: RulePack[] }>(`/compliance/rules${query}`);
}

export function getKnowledge() {
  return request<KnowledgeBase>("/knowledge");
}

export function updateKnowledge(changes: KnowledgeChange[], note: string) {
  return request<KnowledgeBase>("/knowledge", { method: "PATCH", body: JSON.stringify({ changes, note }) });
}

export function resetKnowledge(scope: { domain?: string; entry?: string } = {}) {
  return request<KnowledgeBase>("/knowledge/reset", { method: "POST", body: JSON.stringify(scope) });
}

export function listKnowledgeRevisions() {
  return request<KnowledgeRevision[]>("/knowledge/revisions");
}

export function revertKnowledgeRevision(id: number) {
  return request<KnowledgeBase>(`/knowledge/revisions/${id}/revert`, { method: "POST" });
}

export function studioQuery(project: Project) {
  return new URLSearchParams({
    projectId: project.id,
    name: project.name,
    city: project.city,
    area_sqft: String(project.area_sqft),
    seats: String(project.seats),
    density_sqft: String(project.density_sqft ?? 0),
    finish_level: project.finish_level,
    api: PUBLIC_API,
  }).toString();
}

export function studioFloorFromArea(areaSqft: number, aspect = 30 / 18) {
  const squareMetres = Math.max(0.01, areaSqft) * 0.09290304;
  const ratio = Math.abs(aspect - 30 / 18) < 0.001 ? 30 / 18 : aspect;
  const rawWidth = Math.sqrt(squareMetres * ratio);
  const rawDepth = squareMetres / rawWidth;
  const width = Math.min(200, Math.max(6, Math.round(rawWidth * 100) / 100));
  const depth = Math.min(200, Math.max(5, Math.round(rawDepth * 100) / 100));
  return {
    width,
    depth,
    clamped: Math.abs(rawWidth - width) > 0.05 || Math.abs(rawDepth - depth) > 0.05,
  };
}
