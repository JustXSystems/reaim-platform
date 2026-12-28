"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { activateKnowledge } from "@/knowledge/catalogSync";
import { loadKnowledge } from "@/knowledge/load";
import { createProject } from "@/lib/api";
import { briefFromProject } from "@/studio/document";

export function CreateProjectForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setPending(true);
    setError(null);
    try {
      activateKnowledge(await loadKnowledge());
      const input = {
        name: String(form.get("name") ?? ""),
        city: String(form.get("city") ?? "Bengaluru"),
        area_sqft: Number(form.get("area_sqft") ?? 0),
        seats: 0,
        finish_level: String(form.get("finish_level") ?? "standard"),
      };
      const project = await createProject({ ...input, seats: briefFromProject(input).ws });
      formElement.reset();
      router.push(`/studio/${project.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the project");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3 rounded-xl border border-white/10 bg-slate p-5">
      <h2 className="text-base font-semibold">New project</h2>
      <label className="grid gap-1 text-sm text-platinum/70">
        Project name
        <input name="name" required className="rounded-md border border-white/10 bg-midnight px-3 py-2 text-platinum" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm text-platinum/70">
          City
          <input name="city" defaultValue="Bengaluru" className="rounded-md border border-white/10 bg-midnight px-3 py-2 text-platinum" />
        </label>
        <label className="grid gap-1 text-sm text-platinum/70">
          Finish
          <select name="finish_level" defaultValue="standard" className="rounded-md border border-white/10 bg-midnight px-3 py-2 text-platinum">
            <option value="compact">Compact</option>
            <option value="standard">Standard</option>
            <option value="premium">Premium</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm text-platinum/70">
          Area (sq ft)
          <input name="area_sqft" type="number" min={0} defaultValue={4200} className="rounded-md border border-white/10 bg-midnight px-3 py-2 text-platinum" />
        </label>
      </div>
      <p className="text-xs text-platinum/55">Seats, rooms, and budget are derived from the planning knowledge base.</p>
      {error ? <p className="text-sm text-red-300">{error}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-amber px-4 py-2 text-sm font-semibold text-midnight disabled:opacity-60"
      >
        {pending ? "Creating…" : "Create project"}
      </button>
    </form>
  );
}
