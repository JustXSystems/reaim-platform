"use client";

import { useMemo, useRef, useState, type PointerEvent } from "react";
import { LIBRARY, LIBRARY_GROUPS, libraryGroup, libraryMeta, libraryName, librarySearch } from "./catalog";
import { libraryIcon } from "./draw";
import { useStudioFeatures } from "./StudioFeature";
import { featureOn, featureShown } from "./studioFeatures";
import type { FurnitureKind, Look, RoomKind } from "./types";

export type LibraryKind = FurnitureKind | RoomKind;
const SEARCH = new Map(LIBRARY.map((kind) => [kind, librarySearch(kind)]));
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
  const features = useStudioFeatures();
  const canPlace = featureOn(features, "library.place");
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
    if (!canPlace) return;
    remember(kind);
    onPlace(kind, clientX, clientY);
  };

  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const found = LIBRARY.filter((kind) => {
      if (group !== "all" && libraryGroup(kind) !== group) return false;
      if (!words.length) return true;
      const text = SEARCH.get(kind) ?? "";
      return words.every((word) => text.includes(word));
    });
    return found;
  }, [group, query]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(["rooms", "work", "meet"]));
  const folded = group === "all" && !query.trim();
  const icons = useMemo(() => new Map(matches.map((kind) => [kind, libraryIcon(kind, look)])), [matches, look]);
  const icon = (kind: LibraryKind) => icons.get(kind) ?? libraryIcon(kind, look);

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
    <button key={kind} type="button" disabled={!canPlace} title={libraryName(kind)} {...(canPlace ? bind(kind) : {})}>
      <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: icon(kind) }} />
      <strong>{libraryName(kind)}</strong>
      <em>{libraryMeta(kind)}</em>
    </button>
  );

  return (
    <div className="studio-lib">
      <p className="studio-muted">Drag onto the plan, or tap to add. Tapped accessories go on the selected or nearest table.</p>
      {featureShown(features, "library.search") ? (
      <div className="studio-lib-search">
        <input
          aria-label="Search library"
          type="search"
          disabled={!featureOn(features, "library.search")}
          placeholder={`Search ${LIBRARY.length} items`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      ) : null}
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
            {folded ? (
              <button
                type="button"
                className="studio-lib-fold"
                aria-expanded={open.has(section.id)}
                onClick={() =>
                  setOpen((current) => {
                    const next = new Set(current);
                    if (!next.delete(section.id)) next.add(section.id);
                    return next;
                  })
                }
              >
                {open.has(section.id) ? "▾" : "▸"} {section.n}
                <span>{section.items.length}</span>
              </button>
            ) : (
              <h3>
                {section.n}
                <span>{section.items.length}</span>
              </h3>
            )}
            {!folded || open.has(section.id) ? <div className="studio-lib-grid">{section.items.map((kind) => card(kind))}</div> : null}
          </section>
        ))
      ) : (
        <p className="studio-muted studio-lib-empty">No items match that search.</p>
      )}
      {ghost ? (
        <div
          className="studio-ghost"
          style={{ left: ghost.x, top: ghost.y }}
          dangerouslySetInnerHTML={{ __html: icon(ghost.kind) }}
        />
      ) : null}
    </div>
  );
}
