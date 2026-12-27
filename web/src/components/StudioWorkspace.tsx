import { AppHeader } from "@/components/AppHeader";
import { studioFloorFromArea, studioQuery, type Project } from "@/lib/api";

export function StudioWorkspace({ project }: { project?: Project }) {
  const iframeSrc = project ? `/layout-studio.html?${studioQuery(project)}` : "/layout-studio.html";
  const floor = project ? studioFloorFromArea(project.area_sqft) : null;

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader current="studio" projectId={project?.id} />
      {project ? (
        <div className="border-b border-white/10 bg-slate px-6 py-3">
          <p className="text-sm font-medium">{project.name}</p>
          <p className="text-sm text-platinum/60">
            {project.city} · {project.area_sqft.toLocaleString()} sq ft · {project.seats} seats · {project.finish_level}
          </p>
          {floor?.clamped ? (
            <p className="mt-1 text-xs text-platinum/50">
              Layout Studio draws this brief on a {floor.width} × {floor.depth} m floor, the closest size its generator supports.
            </p>
          ) : null}
        </div>
      ) : null}
      <iframe
        title={project ? `${project.name} design studio` : "ReAIM AI design studio prototype"}
        src={iframeSrc}
        className="min-h-0 w-full flex-1 border-0 bg-midnight"
      />
    </div>
  );
}
