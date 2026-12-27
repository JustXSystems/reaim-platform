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
  mirror: boolean;
};

const STUDIOS: Array<Omit<ArchitectScheme, "mirror">> = [
  {
    id: "northline",
    studio: "Northline",
    title: "Quiet spine",
    intent: "Quiet rooms sit on a deep spine, with visitor meetings held at arrival.",
    wrap: false,
    spineEast: false,
    cluster: 6,
    gap: 1.25,
    quietScale: 1.08,
    meetScale: 0.96,
    amenityScale: 0.96,
    meetingLead: "board",
    reverseBand: false,
    campusSplit: "long",
    arrivalBias: 1,
  },
  {
    id: "harbour",
    studio: "Harbour",
    title: "Arrival gallery",
    intent: "A larger arrival gallery holds reception, lounge, and client meetings before the work floor.",
    wrap: false,
    spineEast: true,
    cluster: 5,
    gap: 1.4,
    quietScale: 0.94,
    meetScale: 1.08,
    amenityScale: 1.14,
    meetingLead: "program",
    reverseBand: true,
    campusSplit: "long",
    arrivalBias: 1.18,
  },
  {
    id: "fieldwork",
    studio: "Fieldwork",
    title: "Team clusters",
    intent: "Work sits in smaller team neighbourhoods with collaboration gaps and nearby focus rooms.",
    wrap: true,
    spineEast: false,
    cluster: 4,
    gap: 1.55,
    quietScale: 1,
    meetScale: 1,
    amenityScale: 1,
    meetingLead: "program",
    reverseBand: false,
    campusSplit: "cross",
    arrivalBias: 1.02,
  },
  {
    id: "atrium",
    studio: "Atrium House",
    title: "Social court",
    intent: "Pantry and lounge form a social court between arrival and the quieter rooms.",
    wrap: false,
    spineEast: true,
    cluster: 6,
    gap: 1.35,
    quietScale: 0.96,
    meetScale: 0.94,
    amenityScale: 1.16,
    meetingLead: "board",
    reverseBand: true,
    campusSplit: "cross",
    arrivalBias: 1.12,
  },
  {
    id: "circuit",
    studio: "Circuit",
    title: "Loop circulation",
    intent: "Rooms wrap the side walls so circulation can loop around the work floor.",
    wrap: true,
    spineEast: true,
    cluster: 5,
    gap: 1.3,
    quietScale: 1.02,
    meetScale: 1.02,
    amenityScale: 0.98,
    meetingLead: "program",
    reverseBand: false,
    campusSplit: "long",
    arrivalBias: 1,
  },
  {
    id: "lumen",
    studio: "Lumen",
    title: "Daylight atelier",
    intent: "Open work keeps the long facade, with enclosed rooms set deeper in the plate.",
    wrap: true,
    spineEast: false,
    cluster: 8,
    gap: 1.15,
    quietScale: 1.1,
    meetScale: 0.98,
    amenityScale: 0.94,
    meetingLead: "board",
    reverseBand: true,
    campusSplit: "cross",
    arrivalBias: 0.96,
  },
];

export function architectFor(option: OptionId, variation: number): ArchitectScheme {
  const offset = option === "A" ? 0 : option === "B" ? 2 : 4;
  const safe = Math.max(0, Math.floor(variation));
  const index = (safe + offset) % STUDIOS.length;
  const mirror = Math.floor(safe / STUDIOS.length) % 2 === 1;
  const base = STUDIOS[index];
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
