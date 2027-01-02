"use client";

import { useState } from "react";
import { ViditSettingsPane, type SettingsTab } from "./ViditSettingsPane";
import type { PlanUnits } from "./planUnits";

type Theme = "dark" | "light";
type ViditSettings = {
  units: PlanUnits;
  names: boolean;
  areas: boolean;
  grid: boolean;
  quality: "fast" | "std" | "high";
  start: "blueprint" | "2d" | "3d" | "render";
  intro: boolean;
};

const SETTINGS_KEY = "vidit-studio-settings";
const DEFAULT_SETTINGS: ViditSettings = { units: "ft", names: true, areas: true, grid: true, quality: "std", start: "blueprint", intro: true };

function readTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  const saved = window.localStorage.getItem("reaim-theme");
  return saved === "light" || saved === "dark" ? saved : "dark";
}

function readSettings(): ViditSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(window.localStorage.getItem(SETTINGS_KEY) || "{}") as Partial<ViditSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function ViditSettingsRoute({ initialTab = "studio" }: { initialTab?: SettingsTab }) {
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [settings, setSettings] = useState<ViditSettings>(readSettings);
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  const persistSettings = (next: ViditSettings) => {
    setSettings(next);
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  };

  const applyTheme = (next: Theme) => {
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("reaim-theme", next);
  };

  return (
    <div className="vidit-app vidit-settings-route" data-theme={theme}>
      <ViditSettingsPane
        tab={tab}
        onTab={(next) => {
          setTab(next);
          const url = new URL(window.location.href);
          if (next === "studio") url.searchParams.delete("tab");
          else url.searchParams.set("tab", next);
          window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
        }}
        prefs={[
          ["theme", "Appearance", "", [["dark", "Dark"], ["light", "Light"]]],
          ["units", "Measurements", "Used for the area boxes, drawings and option summary.", [["ft", "Feet"], ["m", "Metres"]]],
          ["names", "Room names on plans", "Blueprint, 2D and exported plans.", [[true, "Show"], [false, "Hide"]]],
          ["areas", "Room areas on plans", "Shown under the room name where there is space.", [[true, "Show"], [false, "Hide"]]],
          ["grid", "Blueprint grid", "", [[true, "Show"], [false, "Hide"]]],
          ["quality", "Render quality", "Higher is smoother and takes longer.", [["fast", "Fast"], ["std", "Standard"], ["high", "High"]]],
          ["start", "First view when layouts open", "", [["blueprint", "Blueprint"], ["2d", "2D"], ["3d", "3D"], ["render", "Render"]]],
          ["intro", "Opening animation", "", [[true, "Show"], [false, "Skip"]]],
        ]}
        values={{
          theme,
          units: settings.units,
          names: settings.names,
          areas: settings.areas,
          grid: settings.grid,
          quality: settings.quality,
          start: settings.start,
          intro: settings.intro,
        }}
        onPref={(key, choice) => {
          if (key === "theme") applyTheme(choice as Theme);
          else persistSettings({ ...settings, [key]: choice });
        }}
        onResetPrefs={() => {
          persistSettings(DEFAULT_SETTINGS);
          applyTheme("dark");
        }}
      />
    </div>
  );
}
