"use client";

import type { PlanLayers } from "./types";

export function PlanTools({
  walk,
  dimensions,
  layers,
  onLayer,
  underlay,
  onWalk,
  onDimensions,
  onZoomIn,
  onZoomOut,
  onFit,
  onUnderlay,
  onRemove,
  sketching,
  onSketch,
}: {
  walk: boolean;
  dimensions: boolean;
  layers?: PlanLayers;
  onLayer?: (layer: keyof PlanLayers) => void;
  underlay: number | null;
  onWalk: () => void;
  onDimensions: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  onUnderlay: (value: number) => void;
  onRemove: () => void;
  sketching: boolean;
  onSketch: () => void;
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
      <button type="button" aria-pressed={sketching} title="Click each corner of a new room. It can have any shape." onClick={onSketch}>
        Draw room
      </button>
      <button type="button" aria-pressed={dimensions} onClick={onDimensions}>
        Dimensions
      </button>
      <button type="button" aria-pressed={walk} onClick={onWalk}>
        Walk distance
      </button>
      {layers && onLayer ? (
        <>
          <button type="button" aria-pressed={layers.kit} title="Show desk accessories, equipment and decor. Zoom in to pick one." onClick={() => onLayer("kit")}>
            Accessories
          </button>
          <button type="button" aria-pressed={layers.service} title="Show lighting, HVAC, electrical, fire and security points" onClick={() => onLayer("service")}>
            Services
          </button>
        </>
      ) : null}
    </div>
  );
}
