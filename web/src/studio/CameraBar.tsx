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
}: {
  camera: CameraId;
  onCamera: (camera: CameraId) => void;
}) {
  return (
    <div className="studio-tools">
      {CAMERA_PRESETS.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={camera === id} onClick={() => onCamera(id)}>
          {label}
        </button>
      ))}
    </div>
  );
}
