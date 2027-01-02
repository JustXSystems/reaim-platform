"use client";

import { useMemo, useState } from "react";
import { resetRuleState } from "@/compliance/ruleState";
import { useViditFeatures } from "./ViditFeature";
import { ViditKnowledgePane } from "./ViditKnowledgePane";
import { ViditRulesPane } from "./ViditRulesPane";
import {
  FEATURES,
  FEATURE_GROUPS,
  featureOn,
  featureShown,
  patchViditFeature,
  resetViditFeatures,
  setGroupFeatures,
  type FeatureDef,
  type FeatureGroupId,
} from "./viditFeatures";

export type SettingsTab = "studio" | "rules" | "knowledge";

type PrefChoice = string | boolean;
type PrefRow = [string, string, string, Array<[PrefChoice, string]>];

function statusOf(features: ReturnType<typeof useViditFeatures>, item: FeatureDef) {
  if (!featureShown(features, item.id)) return "Hidden";
  if (!featureOn(features, item.id)) return "Disabled";
  return "On";
}

export function ViditSettingsPane({
  prefs,
  values,
  onPref,
  onResetPrefs,
  tab: tabPick,
  onTab,
}: {
  prefs: PrefRow[];
  values: Record<string, PrefChoice>;
  onPref: (key: string, choice: PrefChoice) => void;
  onResetPrefs: () => void;
  tab?: SettingsTab;
  onTab?: (tab: SettingsTab) => void;
}) {
  const features = useViditFeatures();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<FeatureGroupId | "all">("all");
  const [tabState, setTabState] = useState<SettingsTab>(tabPick ?? "studio");
  const requested = tabPick ?? tabState;
  const tab =
    requested === "rules" && !featureShown(features, "settings.rules")
      ? "studio"
      : requested === "knowledge" && !featureShown(features, "settings.knowledge")
        ? "studio"
        : requested;
  const setTab = (next: SettingsTab) => {
    setTabState(next);
    onTab?.(next);
  };

  const items = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return FEATURES.filter((item) => {
      if (item.id === "settings.controls" || item.group === "prefs") return false;
      if (group !== "all" && item.group !== group) return false;
      if (!words.length) return true;
      const text = `${item.label} ${item.hint} ${item.id}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [group, query]);

  const tabs = (
    [
      ["studio", "Studio", true],
      ["rules", "Rules", featureShown(features, "settings.rules")],
      ["knowledge", "Knowledge", featureShown(features, "settings.knowledge")],
    ] as Array<[SettingsTab, string, boolean]>
  ).filter((item) => item[2]);

  const catalog = FEATURES.filter((item) => item.id !== "settings.controls" && item.group !== "prefs");
  const shown = catalog.filter((item) => featureShown(features, item.id)).length;
  const live = catalog.filter((item) => featureOn(features, item.id)).length;
  const catalogGroups = FEATURE_GROUPS.filter((item) => item.id !== "prefs");

  return (
    <div className={`page sett vidit-settings${tab === "knowledge" ? " is-knowledge" : ""}`} data-tab={tab}>
      <div className="vidit-settings-head">
        <h2>Settings</h2>
        <p className="lead">Studio controls, NBC Karnataka Bengaluru rules, and the planning knowledge base. Saved in this browser and the knowledge service.</p>
      </div>

      <div className="vidit-settings-tabs" role="tablist" aria-label="Settings sections">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            disabled={id === "rules" ? !featureOn(features, "settings.rules") : id === "knowledge" ? !featureOn(features, "settings.knowledge") : false}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "rules" && featureShown(features, "settings.rules") ? <ViditRulesPane /> : null}
      {tab === "knowledge" && featureShown(features, "settings.knowledge") ? <ViditKnowledgePane /> : null}

      {tab === "studio" ? (
      <>
      <div className="vidit-settings-stats" aria-label="Control totals">
        <div>
          <strong>{catalog.length}</strong>
          <span>Controls</span>
        </div>
        <div>
          <strong>{shown}</strong>
          <span>Visible</span>
        </div>
        <div>
          <strong>{live}</strong>
          <span>On</span>
        </div>
        <div>
          <strong>{catalog.length - shown}</strong>
          <span>Hidden</span>
        </div>
      </div>

      <section className="vidit-settings-prefs" aria-label="Studio preferences">
        <h3>Studio preferences</h3>
        <div className="vidit-settings-pref-grid">
          {prefs
            .filter(([key]) => featureShown(features, `pref.${key}` as FeatureDef["id"]))
            .map(([key, label, help, choices]) => {
              const enabled = featureOn(features, `pref.${key}` as FeatureDef["id"]);
              const value = values[key];
              return (
                <div className="set" key={key}>
                  <div id={`l_${key}`}>
                    <b>{label}</b>
                    {help}
                  </div>
                  <div className="seg" role="radiogroup" aria-labelledby={`l_${key}`}>
                    {choices.map(([choice, text]) => (
                      <button
                        key={String(choice)}
                        type="button"
                        role="radio"
                        aria-checked={value === choice}
                        disabled={!enabled}
                        onClick={() => onPref(key, choice)}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
        </div>
      </section>

      <section className="vidit-settings-catalog" aria-label="Studio controls">
        <h3>Studio controls</h3>
        <p>Show or hide a live studio control, or leave it visible and turn it off. Knowledge editing stays on the Knowledge tab.</p>
        <div className="vidit-settings-studio">
          <aside className="vidit-settings-groups" aria-label="Control groups">
            <button type="button" aria-pressed={group === "all"} onClick={() => setGroup("all")}>
              All controls
            </button>
            {catalogGroups.map((item) => (
              <button key={item.id} type="button" aria-pressed={group === item.id} onClick={() => setGroup(item.id)}>
                {item.label}
              </button>
            ))}
          </aside>
          <div className="vidit-settings-catalog-main">
            <div className="vidit-settings-tools">
              <label>
                Search
                <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a page, button, or Intelligence check" />
              </label>
              {group !== "all" ? (
                <div className="vidit-settings-group-actions">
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
            <p className="fine">{group === "all" ? "Every live studio control is listed here. Preferences stay in the cards above." : FEATURE_GROUPS.find((item) => item.id === group)?.hint}</p>
            <div className="vidit-settings-grid">
              {items.map((item) => {
                const state = features[item.id];
                const locked = Boolean(item.locked);
                return (
                  <article key={item.id} className={`vidit-settings-card${state.visible ? "" : " is-hidden"}`}>
                    <header>
                      <div>
                        <h4>{item.label}</h4>
                        <p>{item.hint}</p>
                      </div>
                      <span>{statusOf(features, item)}</span>
                    </header>
                    <div className="vidit-settings-toggles">
                      <label>
                        <input
                          type="checkbox"
                          checked={state.visible}
                          disabled={locked}
                          onChange={(event) => patchViditFeature(item.id, { visible: event.target.checked })}
                        />
                        Show
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={state.enabled}
                          disabled={locked}
                          onChange={(event) => patchViditFeature(item.id, { enabled: event.target.checked })}
                        />
                        Enable
                      </label>
                    </div>
                  </article>
                );
              })}
            </div>
            {!items.length ? <p className="fine">No control matches that search.</p> : null}
          </div>
        </div>
      </section>

      {featureShown(features, "settings.reset") ? (
        <button
          type="button"
          className="ghost"
          id="resetSet"
          disabled={!featureOn(features, "settings.reset")}
          onClick={() => {
            onResetPrefs();
            resetViditFeatures();
            resetRuleState();
          }}
        >
          Reset settings
        </button>
      ) : null}
      </>
      ) : null}
    </div>
  );
}
