import { FITOUT, type Cover, type FitoutGroup, type FitoutSpec } from "./fitout";
import type { AccentId, Entity, FinishId, FloorId, FurnitureKind, LightId, RoomKind } from "./types";

export type Part = [string, string, number, number, number, number, number, number, number?];

export const SQFT_PER_M2 = 10.76391041671;

export const LIMITS = {
  W: [6, 200] as const,
  D: [5, 200] as const,
  ws: [4, 800] as const,
  meet: [0, 8] as const,
  cab: [0, 8] as const,
  booth: [0, 6] as const,
  budget: [1_000_000, 500_000_000] as const,
  density: [20, 250] as const,
};

export const FLOOR_LIMITS = {
  W: [2, 200] as const,
  D: [2, 200] as const,
};

export function generateBlockReason(width: number, depth: number) {
  if (width < LIMITS.W[0] || depth < LIMITS.D[0]) {
    return `Automatic layouts need a floor of at least 6 × 5 m. This one is ${round1(width)} × ${round1(depth)} m, so place rooms and furniture from the Library instead.`;
  }
  if (width > FLOOR_LIMITS.W[1] || depth > FLOOR_LIMITS.D[1]) {
    return `Automatic layouts support floors up to 200 × 200 m. This one is ${round1(width)} × ${round1(depth)} m.`;
  }
  return null;
}

export const OPTIONS = { A: "Optimized", B: "Balanced", C: "Premium" } as const;
export const OPTION_COLORS = { A: "#629d87", B: "#d9953f", C: "#6f97bf" } as const;

export const FINISHES: Record<FinishId, { n: string; m: number }> = {
  essential: { n: "Essential", m: 0.8 },
  signature: { n: "Signature", m: 1 },
  premium: { n: "Premium", m: 1.35 },
};

export const FLOORS: Record<FloorId, string> = {
  carpet: "Carpet",
  oak: "Wood",
  tiles: "Tiles",
  terrazzo: "Terrazzo",
};

export const FLOOR_RATES: Record<FloorId, number> = {
  carpet: 1450,
  oak: 2600,
  tiles: 2200,
  terrazzo: 3400,
};

export const ACCENTS: Record<AccentId, string> = {
  sage: "#629d87",
  amber: "#d08a35",
  navy: "#33506e",
  clay: "#b4634b",
};

export const LIGHTS: Record<LightId, string> = {
  warm: "Warm 3000K",
  neutral: "Neutral 4000K",
  cool: "Cool 5000K",
};

export type LibraryGroup = "rooms" | FitoutGroup;

export const LIBRARY_GROUPS: Array<{ id: LibraryGroup; n: string }> = [
  { id: "rooms", n: "Rooms" },
  { id: "work", n: "Work" },
  { id: "meet", n: "Meet" },
  { id: "lounge", n: "Lounge" },
  { id: "pantry", n: "Pantry" },
  { id: "storage", n: "Storage" },
  { id: "support", n: "Support" },
  { id: "fitout", n: "Fit-out" },
  { id: "desk", n: "Desk accessories" },
  { id: "av", n: "Audio visual" },
  { id: "itav", n: "IT and network" },
  { id: "elec", n: "Electrical" },
  { id: "light", n: "Lighting" },
  { id: "hvac", n: "HVAC" },
  { id: "safety", n: "Fire and safety" },
  { id: "security", n: "Security" },
  { id: "signage", n: "Signage" },
  { id: "decor", n: "Decor" },
  { id: "hygiene", n: "Hygiene" },
  { id: "wash", n: "Washroom" },
];

export const COVER_LABEL: Record<Cover, string> = {
  light: "In lighting rate",
  hvac: "In HVAC rate",
  elec: "In power rate",
  fire: "In fire rate",
  door: "In doors rate",
  paint: "In finishes rate",
  ceil: "In ceiling rate",
  occupier: "Client supplied",
  shell: "Base building",
};

export const ROOMS: Record<RoomKind, { n: string; c: string; wall: "glass" | "solid" | "open"; w: number; d: number; g: LibraryGroup }> = {
  meeting: { n: "Meeting room", c: "#dbe7e2", wall: "glass", w: 5, d: 4.2, g: "rooms" },
  cabin: { n: "Cabin", c: "#f3e6d3", wall: "glass", w: 3.6, d: 4.2, g: "rooms" },
  pantry: { n: "Pantry", c: "#e4e9ee", wall: "solid", w: 5, d: 4, g: "rooms" },
  reception: { n: "Reception", c: "#f6ecdc", wall: "open", w: 7, d: 4, g: "rooms" },
  lounge: { n: "Lounge", c: "#e0ebe6", wall: "open", w: 6, d: 4, g: "rooms" },
  focus: { n: "Focus room", c: "#d7e4ef", wall: "glass", w: 2.4, d: 2.4, g: "rooms" },
  board: { n: "Boardroom", c: "#d5e3dc", wall: "glass", w: 7, d: 4.8, g: "rooms" },
  training: { n: "Training room", c: "#e8e2d6", wall: "solid", w: 8, d: 6, g: "rooms" },
  storeroom: { n: "Store", c: "#e6e8ea", wall: "solid", w: 3.2, d: 3.2, g: "rooms" },
  it: { n: "IT room", c: "#d9dee6", wall: "solid", w: 3.6, d: 3.2, g: "rooms" },
  wc: { n: "Washroom", c: "#e4eef0", wall: "solid", w: 3.6, d: 3.2, g: "rooms" },
  menwc: { n: "Men's washroom", c: "#dce8f2", wall: "solid", w: 3.8, d: 3.6, g: "rooms" },
  womenwc: { n: "Women's washroom", c: "#f0e4ea", wall: "solid", w: 3.8, d: 3.6, g: "rooms" },
  accessible: { n: "Accessible toilet", c: "#e6eef6", wall: "solid", w: 2.2, d: 2.3, g: "rooms" },
  lobby: { n: "Lift lobby", c: "#ece6dc", wall: "open", w: 4.5, d: 3.6, g: "rooms" },
  staircase: { n: "Stairwell", c: "#e4e6e8", wall: "solid", w: 3, d: 4.8, g: "rooms" },
  fireexit: { n: "Emergency exit", c: "#f3e4dc", wall: "solid", w: 2.4, d: 3.2, g: "rooms" },
  sitout: { n: "Sit-out", c: "#e3efe4", wall: "open", w: 5, d: 3.2, g: "rooms" },
  housekeep: { n: "Housekeeping", c: "#e8e6e2", wall: "solid", w: 2, d: 2, g: "rooms" },
  electrical: { n: "Electrical room", c: "#e6e4dc", wall: "solid", w: 2.4, d: 2.4, g: "rooms" },
  wellness: { n: "Wellness room", c: "#e8e4f0", wall: "solid", w: 3.6, d: 3.6, g: "rooms" },
  collab: { n: "Collaboration", c: "#d3e8d6", wall: "open", w: 4.2, d: 3.6, g: "rooms" },
  printpt: { n: "Print point", c: "#dcdfe1", wall: "open", w: 2.4, d: 2, g: "rooms" },
  phonebooth: { n: "Phone booth", c: "#ddd6ea", wall: "glass", w: 1.8, d: 1.8, g: "rooms" },
  classroom: { n: "Classroom", c: "#cfe0ee", wall: "solid", w: 8, d: 6, g: "rooms" },
  complab: { n: "Computer lab", c: "#ddd6ea", wall: "solid", w: 8, d: 6, g: "rooms" },
  faculty: { n: "Faculty room", c: "#ddd6ea", wall: "solid", w: 4.8, d: 4.2, g: "rooms" },
  library: { n: "Library", c: "#d3e8d6", wall: "solid", w: 6, d: 5, g: "rooms" },
  kitchen: { n: "Kitchen", c: "#dcdfe1", wall: "solid", w: 6, d: 4.5, g: "rooms" },
  coldstore: { n: "Cold store", c: "#dcdfe1", wall: "solid", w: 3, d: 2.8, g: "rooms" },
  bar: { n: "Bar", c: "#d3e8d6", wall: "open", w: 5, d: 3.2, g: "rooms" },
  pdr: { n: "Private dining", c: "#cfe0ee", wall: "glass", w: 5, d: 4.2, g: "rooms" },
  consult: { n: "Consulting room", c: "#ddd6ea", wall: "solid", w: 3.6, d: 3.4, g: "rooms" },
  exam: { n: "Treatment room", c: "#cfe0ee", wall: "solid", w: 3.8, d: 3.4, g: "rooms" },
  pharmacy: { n: "Pharmacy", c: "#dcdfe1", wall: "solid", w: 4.5, d: 3.6, g: "rooms" },
  lab: { n: "Sample lab", c: "#dcdfe1", wall: "solid", w: 4.2, d: 3.6, g: "rooms" },
  nurse: { n: "Nurse station", c: "#f3dcb8", wall: "open", w: 3.6, d: 2.8, g: "rooms" },
  trial: { n: "Trial rooms", c: "#ddd6ea", wall: "solid", w: 4.2, d: 3.2, g: "rooms" },
  stock: { n: "Stock room", c: "#dcdfe1", wall: "solid", w: 5, d: 4, g: "rooms" },
  service: { n: "Customer service", c: "#d3e8d6", wall: "open", w: 4, d: 3.2, g: "rooms" },
  admin: { n: "Admin office", c: "#ddd6ea", wall: "glass", w: 3.6, d: 3.4, g: "rooms" },
  event: { n: "Event area", c: "#cfe0ee", wall: "open", w: 8, d: 6, g: "rooms" },
  team: { n: "Team cabin", c: "#ddd6ea", wall: "glass", w: 4.8, d: 4.2, g: "rooms" },
  community: { n: "Community lounge", c: "#d3e8d6", wall: "open", w: 6, d: 4.5, g: "rooms" },
  other: { n: "Room", c: "#eceff1", wall: "solid", w: 4, d: 4, g: "rooms" },
};

const turn = (x: number, y: number, q: number): [number, number] =>
  ([[x, y], [-y, x], [-x, -y], [y, -x]] as [number, number][])[q & 3];

const chair = (x: number, y: number, q = 0, m = "seat"): Part[] =>
  (
    [
      ["c", "dark", 0, 0, 0, 0.5, 0.5, 0.05],
      ["c", "dark", 0, 0, 0.05, 0.06, 0.06, 0.38],
      ["b", m, 0, 0, 0.43, 0.48, 0.46, 0.08],
      ["b", m, 0, 0.22, 0.5, 0.44, 0.06, 0.45],
    ] as Part[]
  ).map((part) => {
    const [a, b] = turn(part[2], part[3], q);
    return [part[0], part[1], x + a, y + b, part[4], q & 1 ? part[6] : part[5], q & 1 ? part[5] : part[6], part[7]];
  });

const plant = (x: number, y: number, s = 1): Part[] => [
  ["c", "pot", x, y, 0, 0.42 * s, 0.42 * s, 0.45],
  ["s", "leaf", x, y, 0.4, 0.75 * s, 0.75 * s, 0.8],
  ["s", "leaf2", x + 0.1, y - 0.08, 0.75, 0.5 * s, 0.5 * s, 0.6],
];

export type FurnitureSpec = Omit<FitoutSpec, "g"> & {
  n: string;
  w: number;
  d: number;
  rate?: number;
  seats?: number;
  meet?: number;
  part?: "glass" | "solid";
  g: LibraryGroup;
  solid: [number, number, number, number];
  p: Part[];
};

export const FURNITURE: Record<FurnitureKind, FurnitureSpec> = {
  desk: {
    n: "Workstation",
    w: 1.4,
    d: 1.5,
    stretch: true,
    rate: 32000,
    seats: 1,
    g: "work",
    solid: [0, -0.4, 1.4, 0.7],
    p: [
      ["b", "wood", 0, -0.4, 0.71, 1.36, 0.68, 0.04],
      ["b", "dark", -0.62, -0.4, 0, 0.05, 0.6, 0.71],
      ["b", "dark", 0.62, -0.4, 0, 0.05, 0.6, 0.71],
      ["b", "fab", 0, -0.735, 0.7, 1.36, 0.03, 0.42],
      ...chair(0, 0.32),
    ],
  },
  bench: {
    n: "Bench desk, 4 seats",
    w: 5.6,
    d: 1.5,
    rate: 118000,
    seats: 4,
    g: "work",
    solid: [0, -0.4, 5.5, 0.7],
    p: [-2.1, -0.7, 0.7, 2.1].flatMap((x) => [
      ["b", "wood", x, -0.4, 0.71, 1.32, 0.68, 0.04],
      ["b", "dark", x - 0.6, -0.4, 0, 0.05, 0.6, 0.71],
      ["b", "dark", x + 0.6, -0.4, 0, 0.05, 0.6, 0.71],
      ["b", "fab", x, -0.735, 0.7, 1.32, 0.03, 0.42],
      ...chair(x, 0.32),
    ]),
  },
  task: {
    n: "Task chair",
    w: 0.62,
    d: 0.62,
    rate: 9200,
    g: "work",
    solid: [0, 0, 0.5, 0.5],
    p: chair(0, 0),
  },
  credenza: {
    n: "Credenza",
    w: 1.8,
    d: 0.48,
    rate: 46000,
    g: "work",
    solid: [0, 0, 1.8, 0.48],
    p: [
      ["b", "dwood", 0, 0, 0, 1.8, 0.48, 0.72],
      ["b", "wood", 0, 0, 0.72, 1.8, 0.5, 0.03],
      ["b", "dark", -0.45, 0.22, 0.28, 0.7, 0.02, 0.08],
      ["b", "dark", 0.45, 0.22, 0.28, 0.7, 0.02, 0.08],
    ],
  },
  exec: {
    n: "Executive desk",
    w: 2,
    d: 2.4,
    rate: 98000,
    g: "work",
    solid: [0, -0.2, 1.8, 0.85],
    p: [
      ["b", "dwood", 0, -0.2, 0.7, 1.8, 0.85, 0.06],
      ["b", "dwood", -0.8, -0.2, 0, 0.08, 0.8, 0.7],
      ["b", "dwood", 0.8, -0.2, 0, 0.08, 0.8, 0.7],
      ...chair(0, -0.85, 2),
      ...chair(-0.45, 0.75),
      ...chair(0.45, 0.75),
    ],
  },
  meet8: {
    n: "Meeting table, 8 seats",
    w: 3.4,
    d: 2.4,
    rate: 165000,
    meet: 8,
    g: "meet",
    solid: [0, 0, 2.6, 1.1],
    p: [
      ["b", "wood", 0, 0, 0.7, 2.8, 1.1, 0.05],
      ["b", "dark", -0.8, 0, 0, 0.1, 0.7, 0.7],
      ["b", "dark", 0.8, 0, 0, 0.1, 0.7, 0.7],
      ...[-0.9, 0, 0.9].flatMap((x) => [...chair(x, 0.85, 0, "fab"), ...chair(x, -0.85, 2, "fab")]),
      ...chair(1.35, 0, 3, "fab"),
      ...chair(-1.35, 0, 1, "fab"),
    ],
  },
  meet4: {
    n: "Meeting table, 4 seats",
    w: 2.2,
    d: 2.2,
    rate: 82000,
    meet: 4,
    g: "meet",
    solid: [0, 0, 1, 1],
    p: [
      ["c", "wood", 0, 0, 0.7, 1.2, 1.2, 0.05],
      ["c", "dark", 0, 0, 0, 0.12, 0.12, 0.7],
      ...chair(0, 0.78, 0, "fab"),
      ...chair(0, -0.78, 2, "fab"),
      ...chair(0.78, 0, 3, "fab"),
      ...chair(-0.78, 0, 1, "fab"),
    ],
  },
  huddle: {
    n: "Huddle table",
    w: 1.8,
    d: 1.8,
    rate: 54000,
    meet: 4,
    g: "meet",
    solid: [0, 0, 0.9, 0.9],
    p: [
      ["c", "wood", 0, 0, 0.72, 1.05, 1.05, 0.04],
      ["c", "dark", 0, 0, 0, 0.1, 0.1, 0.72],
      ...chair(0, 0.68, 0, "fab"),
      ...chair(0, -0.68, 2, "fab"),
      ...chair(0.68, 0, 3, "fab"),
      ...chair(-0.68, 0, 1, "fab"),
    ],
  },
  high: {
    n: "High collaboration table",
    w: 2.4,
    d: 1.4,
    rate: 72000,
    meet: 4,
    g: "meet",
    solid: [0, 0, 1.8, 0.7],
    p: [
      ["b", "wood", 0, 0, 1.02, 1.9, 0.7, 0.04],
      ["b", "dark", -0.7, 0, 0, 0.08, 0.5, 1.02],
      ["b", "dark", 0.7, 0, 0, 0.08, 0.5, 1.02],
      ["c", "seat", -0.55, 0.58, 0.62, 0.32, 0.32, 0.08],
      ["c", "seat", 0.55, 0.58, 0.62, 0.32, 0.32, 0.08],
      ["c", "seat", -0.55, -0.58, 0.62, 0.32, 0.32, 0.08],
      ["c", "seat", 0.55, -0.58, 0.62, 0.32, 0.32, 0.08],
    ],
  },
  acoustic: {
    n: "Acoustic screen",
    w: 1.6,
    d: 0.08,
    rate: 28000,
    g: "meet",
    solid: [0, 0, 1.6, 0.12],
    p: [
      ["b", "fab", 0, 0, 0.04, 1.6, 0.06, 1.55],
      ["b", "dark", -0.72, 0, 0, 0.05, 0.08, 1.55],
      ["b", "dark", 0.72, 0, 0, 0.05, 0.08, 1.55],
    ],
  },
  wboard: {
    n: "Whiteboard",
    w: 1.8,
    d: 0.08,
    rate: 18500,
    g: "meet",
    solid: [0, 0, 1.8, 0.1],
    p: [
      ["b", "white", 0, 0, 0.7, 1.8, 0.04, 1.1],
      ["b", "dark", 0, 0, 0.68, 1.86, 0.05, 0.04],
    ],
  },
  display: {
    n: "Wall display",
    w: 1.4,
    d: 0.08,
    rate: 64000,
    g: "meet",
    solid: [0, 0, 1.4, 0.1],
    p: [
      ["b", "scr", 0, 0, 0.85, 1.35, 0.05, 0.78],
      ["b", "dark", 0, 0, 0.82, 1.42, 0.06, 0.84],
    ],
  },
  booth: {
    n: "Phone booth",
    w: 1.2,
    d: 1.2,
    rate: 210000,
    meet: 1,
    g: "meet",
    solid: [0, 0, 1.2, 1.2],
    p: [
      ["b", "fab", 0, 0.56, 0, 1.2, 0.08, 2.2],
      ["b", "fab", -0.56, 0, 0, 0.08, 1.2, 2.2],
      ["b", "fab", 0.56, 0, 0, 0.08, 1.2, 2.2],
      ["b", "glass", 0, -0.57, 0, 1.04, 0.03, 2.1],
      ["b", "wood", 0, 0.35, 0.95, 1, 0.35, 0.04],
      ["c", "seat", 0, -0.1, 0.6, 0.36, 0.36, 0.08],
      ["b", "dark", 0, 0, 2.2, 1.2, 1.2, 0.08, 1],
    ],
  },
  sofa: {
    n: "Sofa",
    w: 2,
    d: 0.9,
    rate: 58000,
    g: "lounge",
    solid: [0, 0, 2, 0.9],
    p: [
      ["b", "fab", 0, 0, 0.1, 2, 0.9, 0.32],
      ["b", "fab", 0, 0.36, 0.4, 2, 0.18, 0.4],
      ["b", "fab", -0.92, 0, 0.4, 0.16, 0.9, 0.2],
      ["b", "fab", 0.92, 0, 0.4, 0.16, 0.9, 0.2],
    ],
  },
  arm: {
    n: "Armchair",
    w: 0.8,
    d: 0.8,
    rate: 26000,
    g: "lounge",
    solid: [0, 0, 0.8, 0.8],
    p: [
      ["b", "amb", 0, 0, 0.12, 0.8, 0.8, 0.3],
      ["b", "amb", 0, 0.32, 0.4, 0.8, 0.16, 0.38],
    ],
  },
  coffee: {
    n: "Coffee table",
    w: 1,
    d: 0.6,
    rate: 14000,
    g: "lounge",
    solid: [0, 0, 1, 0.6],
    p: [
      ["b", "wood", 0, 0, 0.34, 1, 0.6, 0.04],
      ["b", "dark", 0, 0, 0, 0.6, 0.3, 0.34],
    ],
  },
  recep: {
    n: "Reception desk",
    w: 2.8,
    d: 1.5,
    rate: 185000,
    g: "lounge",
    solid: [0, 0.3, 2.8, 0.7],
    p: [
      ["b", "dwood", 0, 0.35, 0, 2.8, 0.6, 1.05],
      ["b", "white", 0, 0.35, 1.05, 2.8, 0.66, 0.04],
      ["b", "amb", 0, 0.66, 0.2, 2.4, 0.02, 0.1],
      ...chair(-0.5, -0.4, 2),
    ],
  },
  counter: {
    n: "Pantry counter",
    w: 3,
    d: 0.7,
    rate: 145000,
    g: "pantry",
    solid: [0, 0, 3, 0.7],
    p: [
      ["b", "dwood", 0, 0, 0, 3, 0.66, 0.86],
      ["b", "white", 0, 0, 0.86, 3, 0.7, 0.04],
    ],
  },
  fridge: {
    n: "Fridge",
    w: 0.7,
    d: 0.7,
    rate: 48000,
    g: "pantry",
    solid: [0, 0, 0.7, 0.7],
    p: [
      ["b", "white", 0, 0, 0, 0.7, 0.7, 1.85],
      ["b", "metal", 0, 0.34, 1.05, 0.5, 0.03, 0.08],
      ["b", "dark", 0, 0.02, 1.86, 0.66, 0.66, 0.03],
    ],
  },
  water: {
    n: "Water dispenser",
    w: 0.4,
    d: 0.4,
    rate: 14500,
    g: "pantry",
    solid: [0, 0, 0.4, 0.4],
    p: [
      ["b", "white", 0, 0, 0, 0.38, 0.38, 1.05],
      ["c", "glass", 0, 0, 1.05, 0.28, 0.28, 0.42],
      ["b", "dark", 0, 0.16, 0.72, 0.12, 0.04, 0.08],
    ],
  },
  island: {
    n: "Pantry island",
    w: 2.2,
    d: 0.9,
    rate: 92000,
    g: "pantry",
    solid: [0, 0, 2.2, 0.9],
    p: [
      ["b", "dwood", 0, 0, 0, 2.2, 0.86, 0.9],
      ["b", "white", 0, 0, 0.9, 2.24, 0.9, 0.04],
    ],
  },
  stool: {
    n: "Bar stool",
    w: 0.42,
    d: 0.42,
    rate: 7800,
    g: "pantry",
    solid: [0, 0, 0.38, 0.38],
    p: [
      ["c", "dark", 0, 0, 0, 0.28, 0.28, 0.04],
      ["c", "dark", 0, 0, 0.04, 0.06, 0.06, 0.62],
      ["c", "amb", 0, 0, 0.66, 0.38, 0.38, 0.08],
    ],
  },
  dining: {
    n: "Dining table, 6 seats",
    w: 2.4,
    d: 1.8,
    rate: 68000,
    g: "pantry",
    solid: [0, 0, 1.8, 0.9],
    p: [
      ["b", "wood", 0, 0, 0.72, 1.9, 0.9, 0.04],
      ["b", "dark", -0.6, 0, 0, 0.08, 0.55, 0.72],
      ["b", "dark", 0.6, 0, 0, 0.08, 0.55, 0.72],
      ...[-0.55, 0.55].flatMap((x) => [...chair(x, 0.72, 0, "amb"), ...chair(x, -0.72, 2, "amb")]),
      ...chair(1.12, 0, 3, "amb"),
      ...chair(-1.12, 0, 1, "amb"),
    ],
  },
  cafe: {
    n: "Café table",
    w: 1.7,
    d: 1.7,
    rate: 38000,
    g: "pantry",
    solid: [0, 0, 0.7, 0.7],
    p: [["c", "white", 0, 0, 0.7, 0.8, 0.8, 0.04], ["c", "dark", 0, 0, 0, 0.08, 0.08, 0.7], ...chair(0, 0.58, 0, "amb"), ...chair(0, -0.58, 2, "amb")],
  },
  store: {
    n: "Storage unit",
    w: 1.6,
    d: 0.45,
    rate: 24000,
    g: "storage",
    solid: [0, 0, 1.6, 0.45],
    p: [
      ["b", "white", 0, 0, 0, 1.6, 0.45, 1.1],
      ["b", "wood", 0, 0, 1.1, 1.6, 0.45, 0.03],
    ],
  },
  locker: {
    n: "Personal locker",
    w: 0.45,
    d: 0.5,
    rate: 16500,
    g: "storage",
    solid: [0, 0, 0.45, 0.5],
    p: [
      ["b", "metal", 0, 0, 0, 0.45, 0.5, 1.85],
      ["b", "dark", 0, 0.24, 1.2, 0.08, 0.02, 0.06],
      ["b", "dark", 0, 0.24, 0.55, 0.08, 0.02, 0.06],
    ],
  },
  printer: {
    n: "Multifunction printer",
    w: 0.7,
    d: 0.65,
    rate: 86000,
    g: "support",
    solid: [0, 0, 0.7, 0.65],
    p: [
      ["b", "white", 0, 0, 0, 0.7, 0.65, 1.05],
      ["b", "dark", 0, 0, 1.05, 0.62, 0.55, 0.08],
      ["b", "scr", 0.18, 0.22, 1.13, 0.22, 0.12, 0.04],
    ],
  },
  filing: {
    n: "Filing cabinet",
    w: 0.5,
    d: 0.62,
    rate: 18500,
    g: "support",
    solid: [0, 0, 0.5, 0.62],
    p: [
      ["b", "metal", 0, 0, 0, 0.5, 0.62, 1.25],
      ["b", "dark", 0, 0.3, 0.95, 0.22, 0.02, 0.04],
      ["b", "dark", 0, 0.3, 0.62, 0.22, 0.02, 0.04],
      ["b", "dark", 0, 0.3, 0.29, 0.22, 0.02, 0.04],
    ],
  },
  lockbank: {
    n: "Locker bank",
    w: 1.8,
    d: 0.5,
    rate: 54000,
    g: "support",
    solid: [0, 0, 1.8, 0.5],
    p: [
      ["b", "metal", 0, 0, 0, 1.8, 0.5, 1.85],
      ["b", "dark", -0.6, 0.24, 1.1, 0.08, 0.02, 0.06],
      ["b", "dark", 0, 0.24, 1.1, 0.08, 0.02, 0.06],
      ["b", "dark", 0.6, 0.24, 1.1, 0.08, 0.02, 0.06],
    ],
  },
  coat: {
    n: "Coat stand",
    w: 0.5,
    d: 0.5,
    rate: 6500,
    g: "support",
    solid: [0, 0, 0.35, 0.35],
    p: [
      ["c", "dark", 0, 0, 0, 0.32, 0.32, 0.04],
      ["c", "dwood", 0, 0, 0.04, 0.06, 0.06, 1.55],
      ["b", "dwood", 0, 0, 1.45, 0.42, 0.04, 0.04],
      ["b", "dwood", 0, 0, 1.45, 0.04, 0.42, 0.04],
    ],
  },
  rack: {
    n: "Server rack",
    w: 0.7,
    d: 0.9,
    rate: 125000,
    g: "support",
    solid: [0, 0, 0.7, 0.9],
    p: [
      ["b", "dark", 0, 0, 0, 0.7, 0.9, 2],
      ["b", "scr", 0, 0.42, 0.2, 0.58, 0.04, 1.6],
      ["b", "metal", 0, 0.44, 1.7, 0.2, 0.02, 0.08],
    ],
  },
  plant: { n: "Planter", w: 0.6, d: 0.6, rate: 6500, g: "fitout", solid: [0, 0, 0.5, 0.5], p: plant(0, 0) },
  pglass: {
    n: "Glass partition",
    w: 2.4,
    d: 0.1,
    part: "glass",
    g: "fitout",
    solid: [0, 0, 2.4, 0.3],
    p: [
      ["b", "glass", 0, 0, 0.06, 2.4, 0.04, 2.5],
      ["b", "dark", 0, 0, 0, 2.4, 0.07, 0.06],
      ["b", "dark", 0, 0, 2.56, 2.4, 0.07, 0.06],
    ],
  },
  psolid: {
    n: "Solid partition",
    w: 2.4,
    d: 0.12,
    part: "solid",
    g: "fitout",
    solid: [0, 0, 2.4, 0.3],
    p: [["b", "wall", 0, 0, 0, 2.4, 0.12, 2.7]],
  },
  gondola: {
    n: "Display gondola",
    w: 1.2,
    d: 0.5,
    rate: 28000,
    g: "storage",
    solid: [0, 0, 1.2, 0.5],
    p: [
      ["b", "dark", 0, 0, 0, 1.2, 0.5, 0.12],
      ["b", "white", 0, 0, 0.12, 1.16, 0.46, 0.06],
      ["b", "white", 0, 0, 0.7, 1.16, 0.46, 0.06],
      ["b", "white", 0, 0, 1.28, 1.16, 0.46, 0.06],
      ["b", "metal", 0, 0, 1.52, 1.2, 0.5, 0.08],
    ],
  },
  exambed: {
    n: "Examination bed",
    w: 2,
    d: 0.7,
    rate: 42000,
    g: "support",
    solid: [0, 0, 2, 0.7],
    p: [
      ["b", "white", 0, 0, 0.35, 2, 0.7, 0.28],
      ["b", "fab", 0, 0, 0.63, 1.9, 0.64, 0.08],
      ["b", "dark", -0.85, 0, 0, 0.08, 0.6, 0.35],
      ["b", "dark", 0.85, 0, 0, 0.08, 0.6, 0.35],
    ],
  },
  stall: {
    n: "WC stall",
    w: 0.9,
    d: 1.4,
    rate: 18000,
    g: "wash",
    solid: [0, 0, 0.9, 1.4],
    p: [
      ["b", "white", 0, 0.66, 0, 0.9, 0.08, 2.1],
      ["b", "white", -0.41, 0, 0, 0.08, 1.4, 2.1],
      ["b", "white", 0.41, 0, 0, 0.08, 1.4, 2.1],
      ["b", "white", 0, 0.35, 0, 0.36, 0.5, 0.42],
    ],
  },
  waitseat: {
    n: "Waiting seat",
    w: 0.55,
    d: 0.55,
    rate: 8500,
    g: "lounge",
    solid: [0, 0, 0.5, 0.5],
    p: [
      ["c", "dark", 0, 0, 0, 0.4, 0.4, 0.04],
      ["c", "dark", 0, 0, 0.04, 0.06, 0.06, 0.38],
      ["b", "fab", 0, 0, 0.42, 0.48, 0.46, 0.08],
      ["b", "fab", 0, 0.2, 0.5, 0.44, 0.06, 0.38],
    ],
  },
  ...(FITOUT as Record<keyof typeof FITOUT, FurnitureSpec>),
};

const EXTRA_META: Partial<Record<FurnitureKind, Pick<FurnitureSpec, "icon" | "tag">>> = {
  desk: { tag: "table office" },
  bench: { tag: "linear workstation cluster" },
  task: { icon: "chair", tag: "office chair" },
  credenza: { icon: "credenza", tag: "sideboard storage" },
  exec: { tag: "cabin manager director" },
  booth: { icon: "booth", tag: "pod call" },
  sofa: { icon: "sofa", tag: "couch seating" },
  arm: { icon: "armchair", tag: "lounge seating" },
  recep: { icon: "reception", tag: "front desk counter" },
  counter: { icon: "counter", tag: "kitchen" },
  island: { icon: "counter", tag: "kitchen" },
  stool: { icon: "stool", tag: "seating" },
  wboard: { icon: "whiteboard", tag: "marker" },
  display: { icon: "monitor", tag: "tv screen" },
  acoustic: { icon: "acousticpanel", tag: "divider" },
  fridge: { icon: "fridge", tag: "refrigerator" },
  water: { icon: "cooler", tag: "cooler" },
  store: { icon: "store", tag: "cabinet cupboard" },
  locker: { icon: "locker", tag: "storage" },
  printer: { icon: "printer", tag: "copier xerox" },
  filing: { icon: "filing", tag: "drawers storage" },
  lockbank: { icon: "lockbank", tag: "storage" },
  coat: { icon: "coat", tag: "hanger" },
  rack: { icon: "rack", tag: "it data" },
  plant: { icon: "deskplant", tag: "green pot" },
  pglass: { icon: "glasswall", tag: "wall" },
  psolid: { icon: "solidwall", tag: "wall gypsum" },
  gondola: { tag: "retail shelf display rack" },
  exambed: { tag: "clinic bed treatment" },
  stall: { tag: "toilet cubicle wc" },
  waitseat: { icon: "chair", tag: "clinic waiting chair" },
  execchair: { icon: "execchair" },
  visitor: { icon: "visitor" },
  tallplant: { icon: "deskplant" },
  recepsmall: { icon: "reception" },
  avrack: { icon: "credenza" },
  lowwall: { icon: "lowwall" },
  foldwall: { icon: "foldwall" },
  column: { icon: "column" },
  cubicle: { icon: "cubicle" },
  workbench: { icon: "worktop" },
};
for (const [kind, meta] of Object.entries(EXTRA_META)) Object.assign(FURNITURE[kind as FurnitureKind], meta);

export const LIBRARY: Array<FurnitureKind | RoomKind> = [
  ...(Object.keys(ROOMS) as RoomKind[]),
  ...(Object.keys(FURNITURE) as FurnitureKind[]),
];

export function libraryName(kind: FurnitureKind | RoomKind) {
  return kind in ROOMS ? ROOMS[kind as RoomKind].n : FURNITURE[kind as FurnitureKind].n;
}

export function libraryMeta(kind: FurnitureKind | RoomKind) {
  if (kind in ROOMS) {
    const room = ROOMS[kind as RoomKind];
    return `${room.w.toFixed(1)} × ${room.d.toFixed(1)} m`;
  }
  const spec = FURNITURE[kind as FurnitureKind];
  const small = Boolean(spec.mount) && Math.max(spec.w, spec.d) < 1;
  const size = small ? `${Math.round(spec.w * 100)} × ${Math.round(spec.d * 100)} cm` : `${spec.w.toFixed(1)} × ${spec.d.toFixed(1)} m`;
  if (spec.rate) return `${size} · ${formatInr(spec.rate)}`;
  return spec.cover ? `${size} · ${COVER_LABEL[spec.cover]}` : size;
}

export function librarySearch(kind: FurnitureKind | RoomKind) {
  const group = LIBRARY_GROUPS.find((item) => item.id === libraryGroup(kind))?.n ?? "";
  return `${libraryName(kind)} ${kind} ${group} ${furnitureOf(kind)?.tag ?? ""}`.toLowerCase();
}

/** Furniture that stands on the floor and takes up space. */
export function onFloor(entity: Entity) {
  return !isRoom(entity) && !furnitureSpec(entity)?.mount;
}

export function libraryGroup(kind: FurnitureKind | RoomKind): LibraryGroup {
  return kind in ROOMS ? ROOMS[kind as RoomKind].g : FURNITURE[kind as FurnitureKind].g;
}

export function isRoom(entity: Entity): entity is Entity & { k: RoomKind; w: number; d: number } {
  return entity.k in ROOMS;
}

export function furnitureOf(kind: string): FurnitureSpec | undefined {
  return FURNITURE[kind as FurnitureKind];
}

export function furnitureSpec(entity: Entity) {
  return FURNITURE[entity.k as FurnitureKind];
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function round1(value: number) {
  return Math.round(value * 10) / 10;
}

/** Deep copy. A building's structure is never edited, so copies share it. */
export function clone<T>(value: T): T {
  const shells: unknown[] = [];
  const text = JSON.stringify(value, (key, item) => (key === "shell" && item && typeof item === "object" ? shells.push(item) - 1 : item));
  return JSON.parse(text, (key, item) => (key === "shell" && typeof item === "number" ? shells[item] : item)) as T;
}

export function formatInr(value: number) {
  const full = "₹" + Math.round(value).toLocaleString("en-IN");
  if (value >= 1e7) return "₹" + (value / 1e7).toFixed(2) + " Cr";
  if (value >= 1e5) return "₹" + (value / 1e5).toFixed(1) + " L";
  return full;
}

export function finishFromProject(level: string): FinishId {
  if (level === "premium") return "premium";
  if (level === "compact") return "essential";
  return "signature";
}
