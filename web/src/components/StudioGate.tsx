"use client";

import { useState, useSyncExternalStore } from "react";
import { StudioLoader } from "./StudioLoader";
import { StudioOnboard } from "@/studio/StudioLaunch";
import { hasEntered, markEntered, setPendingStudioFile } from "@/studio/studioOnboard";
import type { RulePack } from "@/compliance/types";
import type { KnowledgeSnapshot } from "@/knowledge/runtime";
import type { ProjectBriefInput, StudioState, Underlay } from "@/studio/types";

const subscribe = () => () => undefined;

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
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  const [opened, setOpened] = useState(false);

  const loader = (
    <StudioLoader
      project={project}
      knowledge={knowledge}
      compliancePacks={compliancePacks}
      initialDocument={initialDocument}
      initialUnderlay={initialUnderlay}
    />
  );

  if (project) return loader;

  if (!hydrated) {
    return (
      <div role="status" className="grid min-h-60 flex-1 place-content-center gap-3 text-center">
        <span className="text-sm text-platinum/70">Opening Layout Studio</span>
      </div>
    );
  }

  if (!opened && !hasEntered()) {
    return (
      <StudioOnboard
        onOpenStudio={() => {
          markEntered();
          setOpened(true);
        }}
        onOpenFile={(file) => {
          setPendingStudioFile(file);
          markEntered();
          setOpened(true);
        }}
      />
    );
  }

  return loader;
}
