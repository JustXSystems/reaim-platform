"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { useStudioFeatures } from "./StudioFeature";
import {
  FEATURES,
  FEATURE_GROUPS,
  featureOn,
  featureShown,
  patchStudioFeature,
  resetStudioFeatures,
  setGroupFeatures,
  type FeatureDef,
  type FeatureGroupId,
} from "./studioFeatures";
import "./studioSettings.css";

function statusOf(features: ReturnType<typeof useStudioFeatures>, item: FeatureDef) {
  if (!featureShown(features, item.id)) return "Hidden";
  if (!featureOn(features, item.id)) return "Disabled";
  return "On";
}

export function StudioSettings({
  embedded = false,
  onBack,
}: {
  embedded?: boolean;
  onBack?: () => void;
}) {
  const params = useSearchParams();
  const back = params.get("return") || "/studio";
  const features = useStudioFeatures();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<FeatureGroupId | "all">("all");

  const items = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return FEATURES.filter((item) => {
      if (group !== "all" && item.group !== group) return false;
      if (!words.length) return true;
      const text = `${item.label} ${item.hint} ${item.id}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [group, query]);

  const shown = FEATURES.filter((item) => featureShown(features, item.id)).length;
  const live = FEATURES.filter((item) => featureOn(features, item.id)).length;


  return (
    <main className="studio-settings">
      <section className="studio-settings-hero">
        <div>
          <p className="studio-settings-kicker">Layout Studio</p>
          <h1>Settings</h1>
          <p>Show, hide, enable, or disable every studio view, panel, button, and shortcut. Changes apply as soon as you return to the canvas.</p>
        </div>
        <div className="studio-settings-hero-actions">
          {embedded ? (
            <button type="button" className="studio-settings-back" onClick={onBack}>
              Back to studio
            </button>
          ) : (
            <Link href={back} className="studio-settings-back">
              Back to studio
            </Link>
          )}
          <button
            type="button"
            onClick={() => {
              if (!window.confirm("Restore every studio feature to its default?")) return;
              resetStudioFeatures();
            }}
          >
            Restore defaults
          </button>
        </div>
      </section>

      <section className="studio-settings-stats" aria-label="Feature totals">
        <div>
          <strong>{FEATURES.length}</strong>
          <span>Controls</span>
        </div>
        <div>
          <strong>{shown}</strong>
          <span>Visible</span>
        </div>
        <div>
          <strong>{live}</strong>
          <span>Enabled</span>
        </div>
        <div>
          <strong>{FEATURES.length - shown}</strong>
          <span>Hidden</span>
        </div>
      </section>

      <div className="studio-settings-body">
        <aside className="studio-settings-nav" aria-label="Feature groups">
          <button type="button" aria-pressed={group === "all"} onClick={() => setGroup("all")}>
            All features
          </button>
          {FEATURE_GROUPS.map((item) => (
            <button key={item.id} type="button" aria-pressed={group === item.id} onClick={() => setGroup(item.id)}>
              {item.label}
            </button>
          ))}
        </aside>

        <section className="studio-settings-list">
          <div className="studio-settings-tools">
            <label>
              Search
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a view, button, or shortcut" />
            </label>
            {group !== "all" ? (
              <div className="studio-settings-group-actions">
                <button type="button" onClick={() => setGroupFeatures(group, { visible: true, enabled: true })}>
                  Turn group on
                </button>
                <button type="button" onClick={() => setGroupFeatures(group, { enabled: false })}>
                  Disable group
                </button>
                <button type="button" onClick={() => setGroupFeatures(group, { visible: false })}>
                  Hide group
                </button>
              </div>
            ) : null}
          </div>
          <p className="studio-settings-lead">{group === "all" ? "Every studio control is listed here." : FEATURE_GROUPS.find((item) => item.id === group)?.hint}</p>
          <div className="studio-settings-grid">
            {items.map((item) => {
              const state = features[item.id];
              const locked = item.id === "toolbar.settings";
              return (
                <article key={item.id} className={`studio-settings-card${state.visible ? "" : " is-hidden"}`}>
                  <header>
                    <div>
                      <h2>{item.label}</h2>
                      <p>{item.hint}</p>
                    </div>
                    <span>{statusOf(features, item)}</span>
                  </header>
                  <div className="studio-settings-toggles">
                    <label>
                      <input
                        type="checkbox"
                        checked={state.visible}
                        disabled={locked}
                        onChange={(event) => patchStudioFeature(item.id, { visible: event.target.checked })}
                      />
                      Show
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={state.enabled}
                        disabled={locked || item.kind === "layout"}
                        onChange={(event) => patchStudioFeature(item.id, { enabled: event.target.checked })}
                      />
                      Enable
                    </label>
                  </div>
                </article>
              );
            })}
          </div>
          {!items.length ? <p className="studio-settings-empty">No feature matches that search.</p> : null}
        </section>
      </div>
    </main>
  );
}
