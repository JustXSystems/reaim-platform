"use client";

import { useEffect, useState } from "react";
import { KnowledgeEditor } from "@/knowledge/KnowledgeEditor";
import { KNOWLEDGE_DEFAULTS } from "@/knowledge/runtime";
import type { KnowledgeBase, KnowledgeRevision } from "@/knowledge/types";
import { getKnowledge, listKnowledgeRevisions } from "@/lib/api";

export function ViditKnowledgePane() {
  const [base, setBase] = useState<KnowledgeBase | null>(null);
  const [revisions, setRevisions] = useState<KnowledgeRevision[]>([]);
  const [note, setNote] = useState("Opening the knowledge base.");

  useEffect(() => {
    let alive = true;
    Promise.all([getKnowledge(), listKnowledgeRevisions()])
      .then(([next, history]) => {
        if (!alive) return;
        setBase(next);
        setRevisions(history);
        setNote("");
      })
      .catch((err) => {
        if (!alive) return;
        setBase(KNOWLEDGE_DEFAULTS);
        setRevisions([]);
        setNote(err instanceof Error ? err.message : "The knowledge service is unavailable. Built-in defaults are shown.");
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!base) {
    return (
      <section className="vidit-settings-knowledge" aria-label="Knowledge base">
        <h3>Knowledge base</h3>
        <p className="fine">{note}</p>
      </section>
    );
  }

  return (
    <section className="vidit-settings-knowledge" aria-label="Knowledge base">
      {note ? <p className="fine">{note} Saving needs the knowledge service.</p> : null}
      <KnowledgeEditor initial={base} initialRevisions={revisions} embedded />
    </section>
  );
}
