import type { BuildingContext, ComplianceReport } from "@/compliance/types";
import type { FitoutKind } from "./fitout";

export type OptionId = "A" | "B" | "C";
export type FinishId = "essential" | "signature" | "premium";
export type FloorId = "carpet" | "oak" | "tiles" | "terrazzo";
export type AccentId = "sage" | "amber" | "navy" | "clay";
export type LightId = "warm" | "neutral" | "cool";
export type WallKind = "glass" | "solid" | "open";
export type DoorSide = "n" | "s" | "e" | "w";
export type DoorSwing = "in" | "out" | "slide";
export type ViewId = "sheet" | "plan" | "3d" | "render" | "boq" | "compare" | "wipe" | "knowledge" | "settings";
export type ApprovalStatus = "pending" | "approved" | "changes";

export type Brief = {
  W: number;
  D: number;
  ws: number;
  meet: number;
  cab: number;
  booth: number;
  budget: number;
  /** Target density in square feet per person. */
  density: number;
  /** True when someone gave the headcount. Otherwise it follows the floor area and the density. */
  typed?: boolean;
};

export type Look = {
  floor: FloorId;
  acc: AccentId;
  light: LightId;
};

export type FurnitureKind =
  | "desk"
  | "bench"
  | "task"
  | "credenza"
  | "exec"
  | "meet8"
  | "meet4"
  | "huddle"
  | "high"
  | "acoustic"
  | "wboard"
  | "display"
  | "booth"
  | "sofa"
  | "arm"
  | "coffee"
  | "recep"
  | "counter"
  | "fridge"
  | "water"
  | "island"
  | "stool"
  | "dining"
  | "cafe"
  | "store"
  | "locker"
  | "printer"
  | "filing"
  | "lockbank"
  | "coat"
  | "rack"
  | "plant"
  | "pglass"
  | "psolid"
  | "gondola"
  | "exambed"
  | "stall"
  | "waitseat"
  | FitoutKind;

export type RoomKind =
  | "meeting"
  | "cabin"
  | "pantry"
  | "reception"
  | "lounge"
  | "focus"
  | "board"
  | "training"
  | "storeroom"
  | "it"
  | "wc"
  | "menwc"
  | "womenwc"
  | "accessible"
  | "lobby"
  | "staircase"
  | "fireexit"
  | "sitout"
  | "housekeep"
  | "electrical"
  | "wellness"
  | "collab"
  | "printpt"
  | "phonebooth"
  | "classroom"
  | "complab"
  | "faculty"
  | "library"
  | "kitchen"
  | "coldstore"
  | "bar"
  | "pdr"
  | "consult"
  | "exam"
  | "pharmacy"
  | "lab"
  | "nurse"
  | "trial"
  | "stock"
  | "service"
  | "admin"
  | "event"
  | "team"
  | "community"
  | "other";

export const WASHROOM_KINDS = ["wc", "menwc", "womenwc", "accessible"] as const;
export const SERVICE_ROOM_KINDS = ["wc", "menwc", "womenwc", "accessible", "lobby", "staircase", "fireexit", "housekeep", "electrical"] as const;
export const isWashroomKind = (kind: string) => (WASHROOM_KINDS as readonly string[]).includes(kind);
export const isServiceRoomKind = (kind: string) => (SERVICE_ROOM_KINDS as readonly string[]).includes(kind);
export type EntityKind = FurnitureKind | RoomKind;

export type Entity = {
  id: string;
  k: EntityKind;
  x: number;
  y: number;
  r: number;
  w?: number;
  d?: number;
  door?: DoorSide;
  wall?: WallKind;
  name?: string;
  dp?: number;
  dw?: number;
  ds?: DoorSwing;
  /** Stretched length along the item's width. */
  len?: number;
  /** Stretched depth of a rug or other flat item. */
  dep?: number;
  /** Height of the surface an accessory rests on. */
  z?: number;
  /** Id of the furniture or room this item moves with. */
  on?: string;
  /** CAD room outline in studio metres, used when the drawing is a DWG or DXF. */
  poly?: Array<[number, number]>;
};

export type PlanLayers = { kit: boolean; service: boolean };

export type LayoutDoc = {
  W: number;
  D: number;
  ents: Entity[];
  fin: FinishId;
  notes: string[];
  /** Exit positions the generator assumed when none were placed. */
  exits?: Array<{ x: number; y: number; width: number }>;
  /** The building read from a CAD drawing. It is never edited, so every copy shares it. */
  shell?: import("./shell").Shell;
  /** Richness (0-3) of the fittings placed automatically. Absent on layouts made before fittings. */
  fit?: number;
  /** Rooms the generator added inside a drawn building. The next run designs them again. */
  made?: string[];
};

export type VersionRecord = {
  name: string;
  ts: number;
  sample?: number;
  opt: OptionId;
  doc: LayoutDoc;
  ap: Record<string, ApprovalStatus>;
  compliance?: ComplianceReport;
};

export type ChatMessage = {
  w: number;
  t: string;
  s?: string;
};

export type Underlay = {
  src: string;
  name: string;
  o: OptionId;
  W: number;
  D: number;
  x: number;
  y: number;
  w: number;
  h: number;
  op: number;
  labels?: Array<{ text: string; x: number; y: number }>;
  imageWidth?: number;
  imageHeight?: number;
  cad?: import("./cadModel").CadModel;
};

export type StudioState = {
  brief: Brief;
  look: Look;
  rates: Record<string, number>;
  opt: Record<OptionId, LayoutDoc>;
  cur: OptionId;
  vers: VersionRecord[];
  chat: ChatMessage[];
  meta: { proj: string; by: string };
  under?: Underlay | null;
  building?: BuildingContext;
  /** Converted empty building, kept after interiors are generated. */
  base?: LayoutDoc | null;
};

export type Rect = { x: number; y: number; w: number; d: number };

/** Minimums a layout generator must respect, usually derived from building rules. */
export type LayoutLimits = {
  corridor: number;
  aisle: number;
  facade: number;
  door: number;
  exitWidth: number;
  exitCount: number;
  travel: number;
  cabinTravel: number;
  roomMin: number;
  roomArea: number;
  toiletArea: number;
  toiletMin: number;
  pantryArea: number;
  pantryWidth: number;
  deadEnd: number;
  accessibleToilet: { w: number; d: number } | null;
  exits: Array<{ x: number; y: number; width: number }>;
  core: Rect[];
  reserve: boolean;
};

export type Clash = [string, string, string];

export type WalkRoute = {
  id: string;
  metres: number;
  points: Array<[number, number]>;
};

export type WalkResult = {
  g: number;
  nx: number;
  ny: number;
  C: Float32Array;
  max: number;
  cut: string[];
  far: string | null;
  routes: WalkRoute[];
};

export type BoqRow = {
  g: string;
  key: string;
  name: string;
  unit: string;
  q: number;
  rate: number;
  own: boolean;
};

export type BoqResult = {
  rows: BoqRow[];
  sub: number;
  gst: number;
  total: number;
};

export type Metrics = {
  A: number;
  ws: number;
  Q: BoqResult;
  W: WalkResult;
  X: Clash[];
  ms: number;
  per: number;
  use: number;
  parts: [string, number][];
  score: number;
  mr: number;
};

export type ProjectBriefInput = {
  id?: string;
  name: string;
  city?: string;
  area_sqft: number;
  seats: number;
  finish_level: string;
  density_sqft?: number;
};
