"use client";

import { FormEvent, useEffect, useRef } from "react";
import { packText } from "@/compliance/export";
import { STATUS_COLORS, summaryText } from "@/compliance/present";
import { thumbnailSvg } from "./draw";
import { Feature, FeatureButton, useStudioFeatures } from "./StudioFeature";
import { featureOn } from "./studioFeatures";
import type { ApprovalStatus, Look, VersionRecord } from "./types";

const roles = ["Client", "Architect", "Finance"] as const;

function versionLabel(approvals: Record<string, ApprovalStatus>) {
  const values = roles.map((role) => approvals[role] ?? "pending");
  if (values.includes("changes")) return "Changes requested";
  if (values.every((value) => value === "approved")) return "Approved";
  return "Waiting";
}

export function VersionPanel({
  versions,
  look,
  focusName,
  onSave,
  onRestore,
  onApprove,
}: {
  versions: VersionRecord[];
  look: Look;
  focusName?: boolean;
  onSave: (name: string) => void;
  onRestore: (version: VersionRecord) => void;
  onApprove: (index: number, role: string, status: ApprovalStatus) => void;
}) {
  const features = useStudioFeatures();
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusName) nameRef.current?.focus();
  }, [focusName]);

  return (
    <>
      <Feature id="version.save">
      <form
        onSubmit={(event: FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          if (!featureOn(features, "version.save")) return;
          const input = event.currentTarget.elements.namedItem("version") as HTMLInputElement;
          onSave(input.value);
          input.value = "";
        }}
      >
        <label>
          Version name
          <input ref={nameRef} name="version" maxLength={60} placeholder={`Version ${versions.length + 1}`} autoComplete="off" disabled={!featureOn(features, "version.save")} />
        </label>
        <button className="studio-go" type="submit" disabled={!featureOn(features, "version.save")}>
          Save version
        </button>
      </form>
      </Feature>
      {versions.map((version, index) => (
        <div key={`${version.name}-${version.ts}`} className="studio-version">
          <div className="studio-metric">
            <strong>{version.name}</strong>
            <span>{versionLabel(version.ap)}</span>
          </div>
          <div dangerouslySetInnerHTML={{ __html: thumbnailSvg(version.doc, version.opt, look) }} />
          <p className="studio-muted">
            Option {version.opt}, {version.doc.ents.filter((entity) => entity.k === "desk").length} seats
            {version.sample ? " · Sample" : ` · ${new Date(version.ts).toLocaleString()}`}
          </p>
          {version.compliance ? (
            <p className="studio-muted compliance-version">
              <i className="studio-dot" style={{ background: version.compliance.counts.fail ? STATUS_COLORS.fail : STATUS_COLORS.pass }} />
              {summaryText(version.compliance)}
              <br />
              {packText(version.compliance)}
            </p>
          ) : null}
          <Feature id="version.approve">
          {roles.map((role) => (
            <label key={role}>
              {role}
              <select
                aria-label={`${role} approval for ${version.name}`}
                value={version.ap[role] ?? "pending"}
                disabled={!featureOn(features, "version.approve")}
                onChange={(event) => onApprove(index, role, event.target.value as ApprovalStatus)}
              >
                <option value="pending">Waiting</option>
                <option value="approved">Approved</option>
                <option value="changes">Changes requested</option>
              </select>
            </label>
          ))}
          </Feature>
          <FeatureButton feature="version.restore" type="button" onClick={() => onRestore(version)}>
            Restore to option {version.opt}
          </FeatureButton>
        </div>
      ))}
    </>
  );
}
