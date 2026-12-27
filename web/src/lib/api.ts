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
