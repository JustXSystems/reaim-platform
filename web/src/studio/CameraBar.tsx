"use client";

import { FeatureButton } from "./StudioFeature";
import { CAMERA_FEATURE } from "./studioFeatures";

export const CAMERA_PRESETS = [
  ["desk", "Workspace"],
  ["rec", "Reception"],
  ["meet", "Meeting room"],
  ["cabin", "Cabin"],
  ["pantry", "Pantry"],
  ["lounge", "Lounge"],
  ["air", "Aerial"],
] as const;

export type CameraId = (typeof CAMERA_PRESETS)[number][0];

export function CameraBar({
  camera,
  onCamera,
  onReset,
}: {
  camera: CameraId;
  onCamera: (camera: CameraId) => void;
  onReset: () => void;
}) {
  return (
    <div className="studio-tools">
      <FeatureButton feature="scene.reset" type="button" onClick={onReset}>
        Reset view
      </FeatureButton>
      {CAMERA_PRESETS.map(([id, label]) => (
        <FeatureButton key={id} feature={CAMERA_FEATURE[id]} type="button" aria-pressed={camera === id} onClick={() => onCamera(id)}>
          {label}
        </FeatureButton>
      ))}
    </div>
  );
}
