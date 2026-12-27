"use client";

import type { MeasureReport } from "./measurePlan";

export function MeasurementsPanel({
  report,
  onRoom,
}: {
  report: MeasureReport;
  onRoom: (id: string) => void;
}) {
  return (
    <div aria-label="Measurements details">
      <p className="studio-muted">Floor</p>
      <div className="studio-metric">
        <span>Width × depth</span>
        <strong>
          {report.width.toFixed(2)} × {report.depth.toFixed(2)} m
        </strong>
      </div>
      <div className="studio-metric">
        <span>Floor area</span>
        <strong>{report.area.toFixed(1)} m²</strong>
      </div>
      <div className="studio-metric">
        <span>Longest walk to exit</span>
        <strong>{report.longestWalk.toFixed(1)} m</strong>
      </div>
      <div className="studio-metric">
        <span>Workstations with a route</span>
        <strong>{report.routed}</strong>
      </div>
      <div className="studio-metric">
        <span>Workstations with no route</span>
        <strong>{report.blocked}</strong>
      </div>
      <p className="studio-muted">Rooms</p>
      {report.rooms.map((room) => (
        <button key={room.id} type="button" className="studio-measure-room" onClick={() => onRoom(room.id)}>
          <span>
            {room.name}
            <small>
              {room.width.toFixed(2)} × {room.depth.toFixed(2)} m
            </small>
          </span>
          <strong>{room.area.toFixed(1)} m²</strong>
        </button>
      ))}
    </div>
  );
}
