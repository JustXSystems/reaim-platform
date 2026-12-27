export type Project = {
  id: string;
  name: string;
  city: string;
  area_sqft: number;
  seats: number;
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

const apiBase = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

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
    });
  } catch {
    throw new Error(`Cannot reach the API at ${apiBase}. Start the API on port 8000.`);
  }
  if (!response.ok) {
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
    response = await fetch(`${apiBase}/projects/${id}/studio`, { cache: "no-store" });
  } catch {
    throw new Error(`Cannot reach the API at ${apiBase}. Start the API on port 8000.`);
  }
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`/projects/${id}/studio failed with ${response.status}`);
  }
  return (await response.json()) as StudioDocumentResponse;
}

export function studioQuery(project: Project) {
  return new URLSearchParams({
    projectId: project.id,
    name: project.name,
    city: project.city,
    area_sqft: String(project.area_sqft),
    seats: String(project.seats),
    finish_level: project.finish_level,
    api: apiBase,
  }).toString();
}

export function studioFloorFromArea(areaSqft: number) {
  const squareMetres = Math.max(0, areaSqft) * 0.09290304;
  const ratio = 30 / 18;
  const rawWidth = Math.sqrt(squareMetres * ratio);
  const rawDepth = rawWidth ? squareMetres / rawWidth : 18;
  const width = Math.min(50, Math.max(18, Math.round(rawWidth)));
  const depth = Math.min(34, Math.max(14, Math.round(rawDepth)));
  return {
    width,
    depth,
    clamped: Math.round(rawWidth) !== width || Math.round(rawDepth) !== depth,
  };
}
