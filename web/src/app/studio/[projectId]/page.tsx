import Link from "next/link";
import { StudioWorkspace } from "@/components/StudioWorkspace";
import { loadKnowledge } from "@/knowledge/load";
import { getProject, getStudioDocument } from "@/lib/api";
import type { StudioState, Underlay } from "@/studio/types";

export default async function ProjectStudioPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;

  let project;
  let message = "Project could not be loaded";

  try {
    project = await getProject(projectId);
  } catch (error) {
    message = error instanceof Error ? error.message : message;
  }

  if (!project) {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-16">
        <h1 className="text-2xl font-semibold">Project not available</h1>
        <p className="text-platinum/70">{message}</p>
        <Link href="/" className="text-sm text-amber hover:underline">
          Back to projects
        </Link>
      </main>
    );
  }

  let studio = null;
  try {
    studio = await getStudioDocument(project.id);
  } catch (error) {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-16">
        <h1 className="text-2xl font-semibold">Studio could not be loaded</h1>
        <p className="text-platinum/70">{error instanceof Error ? error.message : "The studio document is unavailable."}</p>
        <Link href="/" className="text-sm text-amber hover:underline">
          Back to projects
        </Link>
      </main>
    );
  }

  const knowledge = await loadKnowledge();

  return (
    <StudioWorkspace
      project={project}
      knowledge={knowledge}
      initialDocument={(studio?.document as Partial<StudioState> | undefined) ?? null}
      initialUnderlay={(studio?.underlay as Underlay | null | undefined) ?? null}
    />
  );
}
