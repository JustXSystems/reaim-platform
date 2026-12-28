import { AppHeader } from "@/components/AppHeader";
import { KnowledgeEditor } from "@/knowledge/KnowledgeEditor";
import type { KnowledgeBase, KnowledgeRevision } from "@/knowledge/types";
import { getKnowledge, listKnowledgeRevisions } from "@/lib/api";

export const metadata = { title: "Knowledge Base · ReAIM AI" };

export default async function KnowledgePage() {
  let base: KnowledgeBase | null = null;
  let revisions: KnowledgeRevision[] = [];
  let error: string | null = null;
  try {
    [base, revisions] = await Promise.all([getKnowledge(), listKnowledgeRevisions()]);
  } catch (err) {
    error = err instanceof Error ? err.message : "The knowledge base could not be loaded.";
  }

  return (
    <>
      <AppHeader current="knowledge" />
      {base ? (
        <KnowledgeEditor initial={base} initialRevisions={revisions} />
      ) : (
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 px-6 py-16">
          <h1 className="text-2xl font-semibold">Knowledge base unavailable</h1>
          <p className="text-platinum/70">Start Postgres and the API to edit the planning knowledge base. {error}</p>
        </main>
      )}
    </>
  );
}
