"use client";

import { furnitureSpec, isRoom, libraryMeta, ROOMS } from "./catalog";
import { entityName } from "./geometry";
import type { DoorSide, DoorSwing, Entity, RoomKind, WallKind } from "./types";

const MOUNT_LABEL = {
  surface: "On a surface",
  under: "Loose floor item",
  mat: "Flat on floor",
  wall: "Wall mounted",
  ceiling: "Ceiling mounted",
  opening: "In an opening",
} as const;

export function Inspector({
  entity,
  attached = [],
  host = null,
  fixed = false,
  onSelect,
  onChange,
  onRotate,
  onAngle,
  onShape,
  onDuplicate,
  onSwap,
  onDelete,
}: {
  entity: Entity;
  attached?: Entity[];
  host?: Entity | null;
  /** A room of the drawn building, whose walls stay as drawn. */
  fixed?: boolean;
  onSelect?: (id: string) => void;
  onChange: (patch: Partial<Entity>) => void;
  onRotate: () => void;
  onAngle: (degrees: number) => void;
  onShape: () => void;
  onDuplicate: () => void;
  onSwap?: () => void;
  onDelete: () => void;
}) {
  const room = isRoom(entity);
  const spec = room ? null : furnitureSpec(entity);
  const groups = new Map<string, { first: Entity; count: number }>();
  for (const item of attached) {
    const group = groups.get(item.k);
    if (group) group.count += 1;
    else groups.set(item.k, { first: item, count: 1 });
  }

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
            Room type
            <select aria-label="Room type" value={entity.k} onChange={(event) => onChange({ k: event.target.value as RoomKind })}>
              {Object.entries(ROOMS).map(([key, value]) => (
                <option key={key} value={key}>
                  {value.n}
                </option>
              ))}
            </select>
          </label>
          {fixed ? <p className="studio-muted">Part of the drawn building, so its walls stay in place. Generate furnishes it by its name and type.</p> : null}
          {fixed ? null : (
          <>
          <label>
            Width, m
            <input
              aria-label="Width in metres"
              type="number"
              min={1.5}
              max={200}
              step={0.1}
              value={Math.round(entity.w * 100) / 100}
              onChange={(event) => onChange({ w: Number(event.target.value) })}
            />
          </label>
          <label>
            Depth, m
            <input
              aria-label="Depth in metres"
              type="number"
              min={1.5}
              max={200}
              step={0.1}
              value={Math.round(entity.d * 100) / 100}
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
          <button type="button" onClick={onRotate}>
            Rotate
          </button>
          {entity.poly ? (
            <p className="studio-muted">Drag a corner to move it, or a midpoint to add one. Double-click a corner to remove it.</p>
          ) : (
            <button type="button" title="Give the room corners you can move, add, and remove" onClick={onShape}>
              Edit corners
            </button>
          )}
          </>
          )}
        </>
      ) : (
        <>
          <strong>
            {spec?.n}
            {spec?.mount ? <span className="studio-muted" style={{ display: "block", fontWeight: 400, fontSize: 11 }}>{MOUNT_LABEL[spec.mount]} · {libraryMeta(entity.k)}</span> : null}
          </strong>
          {spec?.part || spec?.stretch ? (
            <label>
              Length, m
              <input
                aria-label="Length in metres"
                type="number"
                min={spec.mount ? 0.2 : 0.6}
                max={20}
                step={0.1}
                value={entity.len || spec.w}
                onChange={(event) => onChange({ len: Number(event.target.value) })}
              />
            </label>
          ) : null}
          {spec?.stretch && spec.mount === "mat" ? (
            <label>
              Depth, m
              <input
                aria-label="Depth in metres"
                type="number"
                min={0.2}
                max={40}
                step={0.1}
                value={entity.dep || spec.d}
                onChange={(event) => onChange({ dep: Number(event.target.value) })}
              />
            </label>
          ) : null}
          {host && onSelect ? (
            <button type="button" onClick={() => onSelect(host.id)}>
              Select {entityName(host).toLowerCase()}
            </button>
          ) : null}
          <label>
            Angle, °
            <input aria-label="Angle in degrees" type="number" step={5} value={Math.round(entity.r * 900) / 10} onChange={(event) => onAngle(Number(event.target.value))} />
          </label>
          {spec?.part ? null : (
            <button type="button" onClick={onRotate}>
              Rotate
            </button>
          )}
        </>
      )}
      {groups.size && onSelect ? (
        <label>
          Fitted items ({attached.length})
          <select
            aria-label="Fitted items"
            value=""
            onChange={(event) => {
              if (event.target.value) onSelect(event.target.value);
            }}
          >
            <option value="">Choose an item</option>
            {[...groups.values()].map(({ first, count }) => (
              <option key={first.k} value={first.id}>
                {entityName(first)}
                {count > 1 ? ` × ${count}` : ""}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {fixed ? null : (
        <button type="button" onClick={onDuplicate}>
          Duplicate
        </button>
      )}
      {!room && onSwap ? (
        <button type="button" onClick={onSwap}>
          Swap
        </button>
      ) : null}
      {fixed ? null : (
        <button type="button" onClick={onDelete}>
          Delete
        </button>
      )}
    </div>
  );
}
