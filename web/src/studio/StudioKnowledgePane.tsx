"use client";

import { useEffect, useState } from "react";
import { KnowledgeEditor } from "@/knowledge/KnowledgeEditor";
import { getKnowledge, listKnowledgeRevisions } from "@/lib/api";
import type { KnowledgeBase, KnowledgeRevision } from "@/knowledge/types";

export function StudioKnowledgePane() {
  const [base, setBase] = useState<KnowledgeBase | null>(null);
  const [revisions, setRevisions] = useState<KnowledgeRevision[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([getKnowledge(), listKnowledgeRevisions()])
      .then(([next, history]) => {
        if (!alive) return;
        setBase(next);
        setRevisions(history);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : "The knowledge base could not be loaded.");
      });
    return () => {
      alive = false;
    };
  }, []);

  if (error) {
    return (
      <article className="studio-page-host">
        <h2>Knowledge</h2>
        <p>Start Postgres and the API to edit the planning knowledge base. {error}</p>
      </article>
    );
  }
  if (!base) {
    return (
      <article className="studio-page-host">
        <h2>Knowledge</h2>
        <p>Opening the knowledge base.</p>
      </article>
    );
  }
  return (
    <div className="studio-page-host studio-page-knowledge">
      <KnowledgeEditor initial={base} initialRevisions={revisions} embedded />
    </div>
  );
}
