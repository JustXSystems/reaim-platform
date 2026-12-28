import { StudioWorkspace } from "@/components/StudioWorkspace";
import { loadCompliancePacks } from "@/compliance/load";
import { loadKnowledge } from "@/knowledge/load";

export default async function StudioPage() {
  const [knowledge, compliancePacks] = await Promise.all([loadKnowledge(), loadCompliancePacks()]);
  return <StudioWorkspace knowledge={knowledge} compliancePacks={compliancePacks} />;
}
