"use client";

import { furnitureSpec, isRoom, ROOMS } from "./catalog";
import type { DoorSide, DoorSwing, Entity, WallKind } from "./types";

export function Inspector({
  entity,
  onChange,
  onRotate,
  onDuplicate,
  onSwap,
  onDelete,
}: {
  entity: Entity;
  onChange: (patch: Partial<Entity>) => void;
  onRotate: () => void;
  onDuplicate: () => void;
  onSwap?: () => void;
  onDelete: () => void;
}) {
  const room = isRoom(entity);
  const spec = room ? null : furnitureSpec(entity);

  return (
    <div className="studio-inspector">
      {room ? (
        <>
          <label>
            Room name
            <input
              aria-label="Room name"
              maxLength={30}
              value={entity.name || ROOMS[entity.k].n}
              onChange={(event) => onChange({ name: event.target.value })}
            />
          </label>
          <label>
            Width, m
            <input
              aria-label="Width in metres"
              type="number"
              min={1.5}
              max={40}
              step={0.1}
              value={entity.w}
              onChange={(event) => onChange({ w: Number(event.target.value) })}
            />
          </label>
          <label>
            Depth, m
            <input
              aria-label="Depth in metres"
              type="number"
              min={1.5}
              max={40}
              step={0.1}
              value={entity.d}
              onChange={(event) => onChange({ d: Number(event.target.value) })}
            />
          </label>
          <label>
            Walls
            <select aria-label="Walls" value={entity.wall || "solid"} onChange={(event) => onChange({ wall: event.target.value as WallKind })}>
              <option value="glass">Glass walls</option>
              <option value="solid">Solid walls</option>
              <option value="open">Open zone</option>
            </select>
          </label>
          <label>
            Door
            <select aria-label="Door side" value={entity.door || "s"} onChange={(event) => onChange({ door: event.target.value as DoorSide, dp: undefined })}>
              <option value="n">Door top</option>
              <option value="s">Door bottom</option>
              <option value="e">Door right</option>
              <option value="w">Door left</option>
            </select>
          </label>
          {entity.wall !== "open" ? (
            <>
              <label>
                Door width, m
                <input
                  aria-label="Door width in metres"
                  type="number"
                  min={0.5}
                  max={4}
                  step={0.05}
                  value={entity.dw ?? 0.9}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (value >= 0.5 && value <= 4) onChange({ dw: value });
                  }}
                />
              </label>
              <label>
                Swing
                <select aria-label="Door swing" value={entity.ds ?? "in"} onChange={(event) => onChange({ ds: event.target.value as DoorSwing })}>
                  <option value="in">Inward</option>
                  <option value="out">Outward</option>
                  <option value="slide">Sliding</option>
                </select>
              </label>
            </>
          ) : null}
        </>
      ) : (
        <>
          <strong>{spec?.n}</strong>
          {spec?.part ? (
            <label>
              Length, m
              <input
                aria-label="Length in metres"
                type="number"
                min={0.6}
                max={20}
                step={0.1}
                value={entity.len || spec.w}
                onChange={(event) => onChange({ len: Number(event.target.value) })}
              />
            </label>
          ) : (
            <button type="button" onClick={onRotate}>
              Rotate
            </button>
          )}
        </>
      )}
      <button type="button" onClick={onDuplicate}>
        Duplicate
      </button>
      {!room && onSwap ? (
        <button type="button" onClick={onSwap}>
          Swap
        </button>
      ) : null}
      <button type="button" onClick={onDelete}>
        Delete
      </button>
    </div>
  );
}
