"use client";

import { useEffect, useRef, useState } from "react";

export function ToolbarMenus({
  onSaveProject,
  onSaveVersion,
  onOpenProject,
  onExport,
}: {
  onSaveProject: () => void;
  onSaveVersion: () => void;
  onOpenProject: () => void;
  onExport: (kind: "csv" | "xlsx" | "svg" | "blueprint" | "dxf" | "pdf" | "png") => void;
}) {
  const [open, setOpen] = useState<"save" | "export" | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", key);
    };
  }, []);

  return (
    <div className="studio-export" ref={root}>
      <div className="studio-menu">
        <button type="button" aria-haspopup="true" aria-expanded={open === "save"} onClick={() => setOpen((current) => (current === "save" ? null : "save"))}>
          Save
        </button>
        {open === "save" ? (
          <div>
            <button
              type="button"
              onClick={() => {
                onSaveProject();
                setOpen(null);
              }}
            >
              Save project file
            </button>
            <button
              type="button"
              onClick={() => {
                onSaveVersion();
                setOpen(null);
              }}
            >
              Save as version
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenProject();
                setOpen(null);
              }}
            >
              Open project file
            </button>
          </div>
        ) : null}
      </div>
      <div className="studio-menu">
        <button type="button" aria-haspopup="true" aria-expanded={open === "export"} onClick={() => setOpen((current) => (current === "export" ? null : "export"))}>
          Export
        </button>
        {open === "export" ? (
          <div>
            {(
              [
                ["csv", "CSV quantities"],
                ["xlsx", "Excel quantities"],
                ["svg", "Plan SVG"],
                ["blueprint", "Blueprint SVG"],
                ["dxf", "Plan DXF"],
                ["pdf", "Blueprint PDF"],
                ["png", "3D or Render PNG"],
              ] as const
            ).map(([kind, label]) => (
              <button
                key={kind}
                type="button"
                onClick={() => {
                  onExport(kind);
                  setOpen(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
