import { getKnowledge } from "@/lib/api";
import { knowledgeSnapshot, type KnowledgeSnapshot } from "./runtime";

export async function loadKnowledge(): Promise<KnowledgeSnapshot | null> {
  try {
    return knowledgeSnapshot(await getKnowledge());
  } catch {
    return null;
  }
}
