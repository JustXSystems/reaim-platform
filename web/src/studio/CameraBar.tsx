"use client";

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
      <button type="button" onClick={onReset}>
        Reset view
      </button>
      {CAMERA_PRESETS.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={camera === id} onClick={() => onCamera(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}
