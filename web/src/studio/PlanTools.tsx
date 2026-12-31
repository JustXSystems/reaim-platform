"use client";

import { Feature, FeatureButton, useStudioFeatures } from "./StudioFeature";
import { featureOn, featureShown } from "./studioFeatures";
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
  const features = useStudioFeatures();
  return (
    <div className="studio-tools">
      {underlay != null && featureShown(features, "plan.underlay") ? (
        <>
          <label>
            Drawing strength
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={underlay}
              disabled={!featureOn(features, "plan.underlay")}
              aria-label="Imported drawing strength"
              onChange={(event) => onUnderlay(Number(event.target.value))}
            />
          </label>
          <FeatureButton feature="plan.underlay" type="button" onClick={onRemove}>
            Remove drawing
          </FeatureButton>
        </>
      ) : null}
      <Feature id="plan.zoom">
        <FeatureButton feature="plan.zoom" type="button" aria-label="Zoom in" onClick={onZoomIn}>
          +
        </FeatureButton>
        <FeatureButton feature="plan.zoom" type="button" aria-label="Zoom out" onClick={onZoomOut}>
          −
        </FeatureButton>
      </Feature>
      <FeatureButton feature="plan.fit" type="button" onClick={onFit}>
        Fit
      </FeatureButton>
      <FeatureButton feature="plan.draw" type="button" aria-pressed={sketching} title="Click each corner of a new room. It can have any shape." onClick={onSketch}>
        Draw room
      </FeatureButton>
      <FeatureButton feature="plan.dim" type="button" aria-pressed={dimensions} onClick={onDimensions}>
        Dimensions
      </FeatureButton>
      <FeatureButton feature="plan.walk" type="button" aria-pressed={walk} onClick={onWalk}>
        Walk distance
      </FeatureButton>
      {layers && onLayer ? (
        <>
          <FeatureButton feature="plan.kit" type="button" aria-pressed={layers.kit} title="Show desk accessories, equipment and decor. Zoom in to pick one." onClick={() => onLayer("kit")}>
            Accessories
          </FeatureButton>
          <FeatureButton feature="plan.service" type="button" aria-pressed={layers.service} title="Show lighting, HVAC, electrical, fire and security points" onClick={() => onLayer("service")}>
            Services
          </FeatureButton>
        </>
      ) : null}
    </div>
  );
}
