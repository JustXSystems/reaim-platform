"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { loadSampleCatalog, type FloorSample, type SampleKind, type SampleOrigin } from "./samples";

const kinds: Array<SampleKind | "all"> = ["all", "image", "pdf", "dxf", "dwg"];
const origins: Array<SampleOrigin | "all"> = ["all", "architect", "cad"];

export function SampleGallery({
  onPick,
  onCancel,
}: {
  onPick: (sample: FloorSample) => void;
  onCancel: () => void;
}) {
  const [samples, setSamples] = useState<FloorSample[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<SampleKind | "all">("all");
  const [origin, setOrigin] = useState<SampleOrigin | "all">("all");

  useEffect(() => {
    void loadSampleCatalog()
      .then(setSamples)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "The sample catalog could not be opened."));
  }, []);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return samples.filter((sample) => {
      if (kind !== "all" && sample.kind !== kind) return false;
      if (origin !== "all" && sample.origin !== origin) return false;
      if (!needle) return true;
      return `${sample.name} ${sample.topology} ${sample.kind} ${sample.origin}`.toLowerCase().includes(needle);
    });
  }, [samples, query, kind, origin]);

  return (
    <div className="studio-samples" role="dialog" aria-modal="true" aria-labelledby="samples-title">
      <div className="studio-samples-head">
        <div>
          <h2 id="samples-title">Sample construction plans</h2>
          <p className="studio-muted">
            {samples.length ? `${samples.length} commercial drawings` : "Loading the sample pack"} · architect scans, CAD images, PDF sheets, DXF, and DWG
          </p>
        </div>
        <button type="button" onClick={onCancel}>
          Close
        </button>
      </div>
      <div className="studio-samples-filters">
        <input
          aria-label="Search sample plans"
          placeholder="Search building, topology, or format"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="studio-seg" aria-label="Sample format">
          {kinds.map((item) => (
            <button key={item} type="button" aria-pressed={kind === item} onClick={() => setKind(item)}>
              {item === "all" ? "All formats" : item.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="studio-seg" aria-label="Sample origin">
          {origins.map((item) => (
            <button key={item} type="button" aria-pressed={origin === item} onClick={() => setOrigin(item)}>
              {item === "all" ? "All sources" : item === "architect" ? "Architect" : "CAD"}
            </button>
          ))}
        </div>
      </div>
      {error ? <p>{error}</p> : null}
      <div className="studio-samples-grid">
        {visible.map((sample) => (
          <button key={sample.id} type="button" className="studio-sample-card" onClick={() => onPick(sample)}>
            <span className="studio-sample-preview">
              {sample.kind === "image" ? (
                <Image src={sample.file} alt="" width={210} height={120} unoptimized />
              ) : (
                <span className="studio-sample-badge">{sample.kind.toUpperCase()}</span>
              )}
            </span>
            <strong>{sample.name}</strong>
            <span className="studio-muted">
              {sample.widthM.toFixed(2)} × {sample.depthM.toFixed(2)} m · {sample.topology} · {sample.origin}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
