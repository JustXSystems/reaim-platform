"use client";

export function PlanTools({
  walk,
  dimensions,
  underlay,
  onWalk,
  onDimensions,
  onZoomIn,
  onZoomOut,
  onFit,
  onUnderlay,
  onRemove,
}: {
  walk: boolean;
  dimensions: boolean;
  underlay: number | null;
  onWalk: () => void;
  onDimensions: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onUnderlay: (value: number) => void;
  onRemove: () => void;
}) {
  return (
    <div className="studio-tools">
      {underlay != null ? (
        <>
          <label>
            Drawing strength
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={underlay}
              aria-label="Imported drawing strength"
              onChange={(event) => onUnderlay(Number(event.target.value))}
            />
          </label>
          <button type="button" onClick={onRemove}>
            Remove drawing
          </button>
        </>
      ) : null}
      <button type="button" aria-label="Zoom in" onClick={onZoomIn}>
        +
      </button>
      <button type="button" aria-label="Zoom out" onClick={onZoomOut}>
        −
      </button>
      <button type="button" onClick={onFit}>
        Fit
      </button>
      <button type="button" aria-pressed={dimensions} onClick={onDimensions}>
        Dimensions
      </button>
      <button type="button" aria-pressed={walk} onClick={onWalk}>
        Walk distance
      </button>
    </div>
  );
}
