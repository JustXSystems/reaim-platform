"use client";

import { useMemo, useRef, useState, type PointerEvent } from "react";
import { LIBRARY, LIBRARY_GROUPS, libraryGroup, libraryMeta, libraryName } from "./catalog";
import { libraryIcon } from "./draw";
import type { FurnitureKind, Look, RoomKind } from "./types";

export type LibraryKind = FurnitureKind | RoomKind;
type FilterId = "all" | (typeof LIBRARY_GROUPS)[number]["id"];
export function LibraryPanel({
  look,
  onPlace,
  onDragBegin,
}: {
  look: Look;
  onPlace: (kind: LibraryKind, clientX?: number, clientY?: number) => void;
  onDragBegin?: () => void;
}) {
  const skipClick = useRef(false);
  const drag = useRef<{ kind: LibraryKind; x: number; y: number; moved: boolean } | null>(null);
  const [ghost, setGhost] = useState<{ kind: LibraryKind; x: number; y: number } | null>(null);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<FilterId>("all");
  const [recent, setRecent] = useState<LibraryKind[]>([]);

  const remember = (kind: LibraryKind) => {
    setRecent((current) => [kind, ...current.filter((item) => item !== kind)].slice(0, 6));
  };

  const place = (kind: LibraryKind, clientX?: number, clientY?: number) => {
    remember(kind);
    onPlace(kind, clientX, clientY);
  };

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return LIBRARY.filter((kind) => {
      if (group !== "all" && libraryGroup(kind) !== group) return false;
      if (!needle) return true;
      return libraryName(kind).toLowerCase().includes(needle) || kind.includes(needle);
    });
  }, [group, query]);

  const recentMatches = recent.filter((kind) => matches.includes(kind));

  const sections = useMemo(() => {
    if (group !== "all") {
      const current = LIBRARY_GROUPS.find((item) => item.id === group);
      return current && matches.length ? [{ ...current, items: matches }] : [];
    }
    return LIBRARY_GROUPS.map((item) => ({
      ...item,
      items: matches.filter((kind) => libraryGroup(kind) === item.id),
    })).filter((item) => item.items.length);
  }, [group, matches]);

  const bind = (kind: LibraryKind) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { kind, x: event.clientX, y: event.clientY, moved: false };
    },
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
      if (!drag.current) return;
      const moved = drag.current.moved || Math.hypot(event.clientX - drag.current.x, event.clientY - drag.current.y) > 6;
      if (moved && !drag.current.moved) {
        drag.current.moved = true;
        onDragBegin?.();
      }
      if (moved) setGhost({ kind: drag.current.kind, x: event.clientX, y: event.clientY });
    },
    onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
      const current = drag.current;
      drag.current = null;
      setGhost(null);
      if (!current?.moved) return;
      skipClick.current = true;
      window.setTimeout(() => {
        skipClick.current = false;
      }, 0);
      const stage = document.querySelector(".studio-stage");
      const box = stage?.getBoundingClientRect();
      if (
        box &&
        event.clientX > box.left &&
        event.clientX < box.right &&
        event.clientY > box.top &&
        event.clientY < box.bottom
      ) {
        place(current.kind, event.clientX, event.clientY);
      }
    },
    onPointerCancel: () => {
      drag.current = null;
      setGhost(null);
    },
    onClick: () => {
      if (skipClick.current) return;
      place(kind);
    },
  });

  const card = (kind: LibraryKind) => (
    <button key={kind} type="button" {...bind(kind)}>
      <span dangerouslySetInnerHTML={{ __html: libraryIcon(kind, look) }} />
      <strong>{libraryName(kind)}</strong>
      <em>{libraryMeta(kind)}</em>
    </button>
  );

  return (
    <div className="studio-lib">
      <p className="studio-muted">Drag onto the plan, or tap to add at the centre.</p>
      <div className="studio-lib-search">
        <input
          aria-label="Search library"
          type="search"
          placeholder="Search catalog"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="studio-lib-chips" role="tablist" aria-label="Library categories">
        <button type="button" className="studio-lib-chip" aria-pressed={group === "all"} onClick={() => setGroup("all")}>
          All
        </button>
        {LIBRARY_GROUPS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="studio-lib-chip"
            aria-pressed={group === item.id}
            onClick={() => setGroup(item.id)}
          >
            {item.n}
          </button>
        ))}
      </div>
      {recentMatches.length ? (
        <section className="studio-lib-group" data-group="recent">
          <h3>
            Recent
            <span>{recentMatches.length}</span>
          </h3>
          <div className="studio-lib-grid">{recentMatches.map((kind) => card(kind))}</div>
        </section>
      ) : null}
      {sections.length ? (
        sections.map((section) => (
          <section key={section.id} className="studio-lib-group" data-group={section.id}>
            <h3>
              {section.n}
              <span>{section.items.length}</span>
            </h3>
            <div className="studio-lib-grid">{section.items.map((kind) => card(kind))}</div>
          </section>
        ))
      ) : (
        <p className="studio-muted studio-lib-empty">No items match that search.</p>
      )}
      {ghost ? (
        <div
          className="studio-ghost"
          style={{ left: ghost.x, top: ghost.y }}
          dangerouslySetInnerHTML={{ __html: libraryIcon(ghost.kind, look) }}
        />
      ) : null}
    </div>
  );
}
