import { AppHeader } from "@/components/AppHeader";
import { StudioLoader } from "@/components/StudioLoader";
import type { RulePack } from "@/compliance/types";
import type { KnowledgeSnapshot } from "@/knowledge/runtime";
import { studioFloorFromArea, type Project } from "@/lib/api";
import type { StudioState, Underlay } from "@/studio/types";

export function StudioWorkspace({
  project,
  knowledge,
  compliancePacks,
  initialDocument,
  initialUnderlay,
}: {
  project?: Project;
  knowledge?: KnowledgeSnapshot | null;
  compliancePacks?: RulePack[] | null;
  initialDocument?: Partial<StudioState> | null;
  initialUnderlay?: Underlay | null;
}) {
  const aspect = knowledge?.values.design_map?.topology?.default_aspect;
  const floor = project ? studioFloorFromArea(project.area_sqft, typeof aspect === "number" ? aspect : undefined) : null;

  return (
    <div className="studio-workspace flex h-dvh flex-col overflow-hidden max-[640px]:h-auto max-[640px]:min-h-dvh max-[640px]:overflow-auto">
      <AppHeader current="studio" projectId={project?.id} />
      {project ? (
        <div className="studio-project-bar border-b border-white/10 bg-slate px-6 py-3">
          <p className="text-sm font-medium">{project.name}</p>
          <p className="text-sm text-platinum/60">
            {project.city} · {project.area_sqft.toLocaleString()} sq ft · {project.seats} people · {project.density_sqft || "—"} sq ft/person · {project.finish_level}
          </p>
          {floor?.clamped ? (
            <p className="mt-1 text-xs text-platinum/50">
              Layout Studio draws this brief on a {floor.width} × {floor.depth} m floor, the closest size within studio limits.
            </p>
          ) : null}
        </div>
      ) : null}
      <StudioLoader
        project={
          project
            ? {
                id: project.id,
                name: project.name,
                city: project.city,
                area_sqft: project.area_sqft,
                seats: project.seats,
                density_sqft: project.density_sqft,
                finish_level: project.finish_level,
              }
            : undefined
        }
        knowledge={knowledge ?? null}
        compliancePacks={compliancePacks ?? null}
        initialDocument={initialDocument}
        initialUnderlay={initialUnderlay}
      />
    </div>
  );
}
