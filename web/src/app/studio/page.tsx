import { StudioWorkspace } from "@/components/StudioWorkspace";
import { loadKnowledge } from "@/knowledge/load";

export default async function StudioPage() {
  const knowledge = await loadKnowledge();
  return <StudioWorkspace knowledge={knowledge} />;
}
