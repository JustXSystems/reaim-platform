"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { deleteProject, getStudioDocument, updateProject, type Project } from "@/lib/api";
import { activateKnowledge } from "@/knowledge/catalogSync";
import { loadKnowledge } from "@/knowledge/load";
import { applyProjectRecord, briefFromProject, createStudioState } from "@/studio/document";
import { saveRemoteStudio } from "@/studio/persist";
import type { StudioState, Underlay } from "@/studio/types";

export function ProjectRow({ project }: { project: Project }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      activateKnowledge(await loadKnowledge());
      const input = {
        name: String(form.get("name") ?? ""),
        city: String(form.get("city") ?? ""),
        area_sqft: Number(form.get("area_sqft") ?? 0),
        seats: Number(form.get("seats") ?? project.seats),
        density_sqft: Number(form.get("density_sqft") ?? project.density_sqft ?? 0),
        finish_level: String(form.get("finish_level") ?? "standard"),
      };
      const payload = { ...input, seats: input.seats || briefFromProject(input).ws };
      const updated = await updateProject(project.id, payload);
      const studio = await getStudioDocument(project.id);
      if (studio?.document) {
        const current = createStudioState(project, {
          ...(studio.document as Partial<StudioState>),
          under: (studio.underlay as Underlay | null) ?? null,
        });
        const briefChanged =
          payload.area_sqft !== project.area_sqft || payload.seats !== project.seats || payload.density_sqft !== project.density_sqft || payload.finish_level !== project.finish_level;
        await saveRemoteStudio(project.id, applyProjectRecord(current, updated, briefChanged, updated.city !== project.city));
      }
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the project");
    } finally {
      setPending(false);
    }
  }

  async function onDelete() {
    if (!window.confirm(`Delete ${project.name}?`)) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await deleteProject(project.id);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the project");
      setPending(false);
    }
  }

  if (editing) {
    return (
      <li className="px-5 py-4">
        <form onSubmit={onSave} className="grid gap-3">
          <label className="grid gap-1 text-sm text-platinum/70">
            Project name
            <input name="name" required defaultValue={project.name} className="rounded-md border border-white/10 bg-midnight px-3 py-2 text-platinum" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm text-platinum/70">
              City
              <input name="city" defaultValue={project.city} className="rounded-md border border-white/10 bg-midnight px-3 py-2 text-platinum" />
            </label>
            <label className="grid gap-1 text-sm text-platinum/70">
              Finish
              <select name="finish_level" defaultValue={project.finish_level} className="rounded-md border border-white/10 bg-midnight px-3 py-2 text-platinum">
                <option value="compact">Compact</option>
                <option value="standard">Standard</option>
                <option value="premium">Premium</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm text-platinum/70">
              Carpet area (sq ft)
              <input name="area_sqft" type="number" min={0} defaultValue={project.area_sqft} className="rounded-md border border-white/10 bg-midnight px-3 py-2 text-platinum" />
            </label>
            <label className="grid gap-1 text-sm text-platinum/70">
              Headcount
              <input name="seats" type="number" min={0} defaultValue={project.seats} className="rounded-md border border-white/10 bg-midnight px-3 py-2 text-platinum" />
            </label>
            <label className="grid gap-1 text-sm text-platinum/70">
              Density (sq ft per person)
              <input name="density_sqft" type="number" min={0} defaultValue={project.density_sqft || ""} className="rounded-md border border-white/10 bg-midnight px-3 py-2 text-platinum" />
            </label>
          </div>
          {error ? <p className="text-sm text-red-300">{error}</p> : null}
          <div className="flex gap-3">
            <button type="submit" disabled={pending} className="rounded-md bg-amber px-3 py-2 text-sm font-semibold text-midnight disabled:opacity-60">
              {pending ? "Saving…" : "Save"}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="text-sm text-platinum/70 hover:underline">
              Cancel
            </button>
          </div>
        </form>
      </li>
    );
  }

  return (
    <li className="flex items-center justify-between gap-4 px-5 py-4">
      <div>
        <p className="font-medium">{project.name}</p>
        <p className="text-sm text-platinum/60">
          {project.city} · {project.area_sqft.toLocaleString()} sq ft · {project.seats} people · {project.density_sqft || "—"} sq ft/person · {project.finish_level}
        </p>
        {error ? <p className="mt-1 text-sm text-red-300">{error}</p> : null}
      </div>
      <div className="flex items-center gap-3 text-sm">
        <button type="button" onClick={() => setEditing(true)} className="text-platinum/70 hover:underline">
          Edit
        </button>
        <button type="button" onClick={onDelete} disabled={pending} className="text-red-300 hover:underline disabled:opacity-60">
          Delete
        </button>
        <Link href={`/studio/${project.id}`} className="text-amber hover:underline">
          Open
        </Link>
      </div>
    </li>
  );
}
