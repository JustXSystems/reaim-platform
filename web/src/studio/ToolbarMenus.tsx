"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FeatureButton, useStudioFeatures } from "./StudioFeature";
import { EXPORT_FEATURE, featureOn, featureShown } from "./studioFeatures";

export function ToolbarMenus({
  onSaveProject,
  onSaveVersion,
  onOpenProject,
  onExport,
}: {
  onSaveProject: () => void;
  onSaveVersion: () => void;
  onOpenProject: () => void;
  onExport: (kind: "csv" | "xlsx" | "svg" | "blueprint" | "dxf" | "pdf" | "png" | "png-plan" | "png-sheet" | "compliance") => void;
}) {
  const features = useStudioFeatures();
  const [open, setOpen] = useState<"save" | "export" | null>(null);
  const [place, setPlace] = useState({ top: 0, left: 0 });
  const root = useRef<HTMLDivElement>(null);
  const saveBtn = useRef<HTMLButtonElement>(null);
  const exportBtn = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const button = open === "save" ? saveBtn.current : exportBtn.current;
    if (!button) return;
    const box = button.getBoundingClientRect();
    const panel = document.querySelector(".studio-panel.right")?.getBoundingClientRect();
    const width = 220;
    const limit = panel && panel.top < window.innerHeight - 40 && panel.height > 80 ? panel.left - 8 : window.innerWidth - 8;
    const left = Math.max(8, Math.min(box.right - width, limit - width));
    setPlace({ top: box.bottom + 6, left });
  }, [open]);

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
      {featureShown(features, "toolbar.save") ? (
      <div className="studio-menu">
        <button ref={saveBtn} type="button" disabled={!featureOn(features, "toolbar.save")} aria-haspopup="true" aria-expanded={open === "save"} onClick={() => setOpen((current) => (current === "save" ? null : "save"))}>
          Save
        </button>
        {open === "save" ? (
          <div style={{ top: place.top, left: place.left }}>
            <FeatureButton
              feature="save.project"
              type="button"
              onClick={() => {
                onSaveProject();
                setOpen(null);
              }}
            >
              Save project file
            </FeatureButton>
            <FeatureButton
              feature="save.version"
              type="button"
              onClick={() => {
                onSaveVersion();
                setOpen(null);
              }}
            >
              Save as version
            </FeatureButton>
            <FeatureButton
              feature="save.open"
              type="button"
              onClick={() => {
                onOpenProject();
                setOpen(null);
              }}
            >
              Open project file
            </FeatureButton>
          </div>
        ) : null}
      </div>
      ) : null}
      {featureShown(features, "toolbar.export") ? (
      <div className="studio-menu">
        <button ref={exportBtn} type="button" disabled={!featureOn(features, "toolbar.export")} aria-haspopup="true" aria-expanded={open === "export"} onClick={() => setOpen((current) => (current === "export" ? null : "export"))}>
          Export
        </button>
        {open === "export" ? (
          <div style={{ top: place.top, left: place.left }}>
            {(
              [
                ["csv", "CSV quantities"],
                ["xlsx", "Excel quantities"],
                ["compliance", "Compliance report CSV"],
                ["svg", "Plan SVG"],
                ["blueprint", "Blueprint SVG"],
                ["dxf", "Plan DXF"],
                ["pdf", "Blueprint PDF"],
                ["png-sheet", "Blueprint PNG"],
                ["png-plan", "2D PNG"],
                ["png", "3D or Render PNG"],
              ] as const
            )
              .filter(([kind]) => featureShown(features, EXPORT_FEATURE[kind]))
              .map(([kind, label]) => (
              <FeatureButton
                key={kind}
                feature={EXPORT_FEATURE[kind]}
                type="button"
                onClick={() => {
                  onExport(kind);
                  setOpen(null);
                }}
              >
                {label}
              </FeatureButton>
            ))}
          </div>
        ) : null}
      </div>
      ) : null}
    </div>
  );
}
