"use client";

import { StudioLoader } from "./StudioLoader";
import type { RulePack } from "@/compliance/types";
import type { KnowledgeSnapshot } from "@/knowledge/runtime";
import type { ProjectBriefInput, StudioState, Underlay } from "@/studio/types";

export function StudioGate({
  project,
  knowledge,
  compliancePacks,
  initialDocument,
  initialUnderlay,
}: {
  project?: ProjectBriefInput;
  knowledge?: KnowledgeSnapshot | null;
  compliancePacks?: RulePack[] | null;
  initialDocument?: Partial<StudioState> | null;
  initialUnderlay?: Underlay | null;
}) {
  return (
    <StudioLoader
      project={project}
      knowledge={knowledge}
      compliancePacks={compliancePacks}
      initialDocument={initialDocument}
      initialUnderlay={initialUnderlay}
    />
  );
}
