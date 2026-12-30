"use client";

import type { VerifyReport } from "./verifyPlan";

export function VerifyDialog({
  report,
  onConfirm,
  onEdit,
}: {
  report: VerifyReport;
  onConfirm: () => void;
  onEdit: () => void;
}) {
  return (
    <div className="studio-verify" role="dialog" aria-modal="true" aria-labelledby="verify-title">
      <div className="studio-verify-card">
        <h2 id="verify-title">Verify walls, scale and details</h2>
        <p className="studio-muted">
          Scale {report.width.toFixed(2)} × {report.depth.toFixed(2)} m. {report.rooms.length} rooms, {report.walls} walls, {report.doors} doors.
          {report.gross ? ` Gross floor ${report.gross.toFixed(1)} m², measured to the outer face.` : ""}
        </p>
        {report.issues.length ? (
          <div className="studio-verify-issues">
            <strong>Check these on the drawing</strong>
            <ul>
              {report.issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="studio-verify-list" aria-label="Converted room details">
          {report.rooms.map((room) => (
            <div key={room.id} className="studio-metric">
              <span>
                {room.name}
                <small>
                  {room.width.toFixed(2)} × {room.depth.toFixed(2)} m · {room.wall} · {room.door}
                </small>
              </span>
              <strong>{room.area.toFixed(1)} m²</strong>
            </div>
          ))}
        </div>
        <div className="studio-verify-actions">
          <button type="button" className="studio-go" onClick={onConfirm}>
            Confirm walls, scale and details
          </button>
          <button type="button" onClick={onEdit}>
            Keep editing
          </button>
        </div>
      </div>
    </div>
  );
}
