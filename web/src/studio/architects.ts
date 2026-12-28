import { kbBool, kbEntries, kbNum, kbStr } from "@/knowledge/runtime";
import type { OptionId } from "./types";

export type ArchitectScheme = {
  id: string;
  studio: string;
  title: string;
  intent: string;
  wrap: boolean;
  spineEast: boolean;
  cluster: number;
  gap: number;
  quietScale: number;
  meetScale: number;
  amenityScale: number;
  meetingLead: "board" | "program";
  reverseBand: boolean;
  campusSplit: "long" | "cross";
  arrivalBias: number;
  campusGap: number;
  campusShare: number;
  mirror: boolean;
};

export function architectSchemes(): Array<Omit<ArchitectScheme, "mirror">> {
  const keys = kbEntries("design_map").filter((key) => key.startsWith("scheme_"));
  const enabled = keys.filter((key) => kbBool("design_map", key, "enabled"));
  return (enabled.length ? enabled : keys).map((key) => {
    const n = (field: string) => kbNum("design_map", key, field);
    const b = (field: string) => kbBool("design_map", key, field);
    return {
      id: key.slice("scheme_".length),
      studio: kbStr("design_map", key, "studio"),
      title: kbStr("design_map", key, "title"),
      intent: kbStr("design_map", key, "intent"),
      wrap: b("wrap"),
      spineEast: b("spine_east"),
      cluster: n("cluster"),
      gap: n("gap"),
      quietScale: n("quiet_scale"),
      meetScale: n("meet_scale"),
      amenityScale: n("amenity_scale"),
      meetingLead: kbStr<"board" | "program">("design_map", key, "meeting_lead"),
      reverseBand: b("reverse_band"),
      campusSplit: kbStr<"long" | "cross">("design_map", key, "campus_split"),
      arrivalBias: n("arrival_bias"),
      campusGap: n("campus_gap"),
      campusShare: n("campus_share"),
    };
  });
}

export function architectFor(option: OptionId, variation: number): ArchitectScheme {
  const studios = architectSchemes();
  const step = Math.max(1, Math.floor(studios.length / 3));
  const offset = option === "A" ? 0 : option === "B" ? step : step * 2;
  const safe = Math.max(0, Math.floor(variation));
  const index = (safe + offset) % studios.length;
  const mirror = Math.floor(safe / studios.length) % 2 === 1;
  const base = studios[index];
  return {
    ...base,
    spineEast: mirror ? !base.spineEast : base.spineEast,
    reverseBand: mirror ? !base.reverseBand : base.reverseBand,
    campusSplit: mirror ? (base.campusSplit === "long" ? "cross" : "long") : base.campusSplit,
    mirror,
  };
}

export function schemeLabel(scheme: ArchitectScheme) {
  return `${scheme.studio} · ${scheme.title}`;
}

export function schemeFromNotes(notes: string[]) {
  const line = notes.find((note) => note.startsWith("Architect scheme:"));
  return line ? line.replace(/^Architect scheme:\s*/, "").replace(/\.$/, "") : "";
}
