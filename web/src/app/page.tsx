import Link from "next/link";
import { AppHeader } from "@/components/AppHeader";
import { CreateProjectForm } from "@/components/CreateProjectForm";
import { getHealth, listProjects, type Project } from "@/lib/api";

export default async function HomePage() {
  let projects: Project[] = [];
  let apiStatus = "offline";
  let dbStatus = "unavailable";
  let loadError: string | null = null;

  try {
    const [health, rows] = await Promise.all([getHealth(), listProjects()]);
    projects = rows;
    apiStatus = health.status;
    dbStatus = health.database;
  } catch (error) {
    loadError = error instanceof Error ? error.message : "API is not reachable";
  }

  return (
    <>
      <AppHeader current="projects" />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-6 py-8">
        <section className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-sm text-sage">Phase 1 · Core Layout Studio</p>
            <h1 className="mt-1 text-3xl font-semibold tracking-tight">From brief or floor plan to an approved design</h1>
            <p className="mt-2 max-w-2xl text-platinum/70">
              Create a project, then open the studio to generate layouts, edit in 2D, and preview in 3D.
            </p>
          </div>
          <Link href="/studio" className="rounded-md bg-amber px-4 py-2 text-sm font-semibold text-midnight">
            Open studio
          </Link>
        </section>

        <section className="grid gap-4 sm:grid-cols-3">
          <StatusCard label="API" value={apiStatus} />
          <StatusCard label="Database" value={dbStatus} />
          <StatusCard label="Projects" value={String(projects.length)} />
        </section>

        {loadError ? (
          <p className="rounded-md border border-amber/40 bg-amber/10 px-4 py-3 text-sm text-amber">
            Start Postgres and the API to load live projects. {loadError}
          </p>
        ) : null}

        <section className="grid gap-6 lg:grid-cols-[1.4fr_0.8fr]">
          <div className="rounded-xl border border-white/10 bg-slate">
            <div className="border-b border-white/10 px-5 py-4">
              <h2 className="font-semibold">Projects</h2>
            </div>
            <ul className="divide-y divide-white/10">
              {projects.length === 0 ? (
                <li className="px-5 py-8 text-sm text-platinum/60">No projects yet.</li>
              ) : (
                projects.map((project) => (
                  <li key={project.id} className="flex items-center justify-between gap-4 px-5 py-4">
                    <div>
                      <p className="font-medium">{project.name}</p>
                      <p className="text-sm text-platinum/60">
                        {project.city} · {project.area_sqft.toLocaleString()} sq ft · {project.seats} seats · {project.finish_level}
                      </p>
                    </div>
                    <Link href={`/studio/${project.id}`} className="text-sm text-amber hover:underline">
                      Open
                    </Link>
                  </li>
                ))
              )}
            </ul>
          </div>
          <CreateProjectForm />
        </section>
      </main>
    </>
  );
}

function StatusCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-slate px-5 py-4">
      <p className="text-xs uppercase tracking-wide text-platinum/50">{label}</p>
      <p className="mt-1 text-xl font-semibold capitalize">{value}</p>
    </div>
  );
}
