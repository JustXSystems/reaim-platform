"use client";

import { useRef, useState } from "react";
import { FURNITURE, LIBRARY, ROOMS } from "./catalog";
import { libraryIcon } from "./draw";
import type { FurnitureKind, Look, RoomKind } from "./types";

export type LibraryKind = FurnitureKind | RoomKind;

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

  return (
    <div className="studio-lib">
      <p className="studio-muted">Drag onto the plan, or tap to add at the centre.</p>
      {LIBRARY.map((kind) => (
        <button
          key={kind}
          type="button"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { kind, x: event.clientX, y: event.clientY, moved: false };
          }}
          onPointerMove={(event) => {
            if (!drag.current) return;
            const moved = drag.current.moved || Math.hypot(event.clientX - drag.current.x, event.clientY - drag.current.y) > 6;
            if (moved && !drag.current.moved) {
              drag.current.moved = true;
              onDragBegin?.();
            }
            if (moved) setGhost({ kind: drag.current.kind, x: event.clientX, y: event.clientY });
          }}
          onPointerUp={(event) => {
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
              onPlace(current.kind, event.clientX, event.clientY);
            }
          }}
          onPointerCancel={() => {
            drag.current = null;
            setGhost(null);
          }}
          onClick={() => {
            if (skipClick.current) return;
            onPlace(kind);
          }}
        >
          <span dangerouslySetInnerHTML={{ __html: libraryIcon(kind, look) }} />
          {kind in ROOMS ? ROOMS[kind as RoomKind].n : FURNITURE[kind as FurnitureKind].n}
        </button>
      ))}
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
