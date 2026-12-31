import type { DoorSide, Rect } from "@/studio/types";

export type Occupancy = "E-1" | "E-2" | "E-3" | "E-4" | "E-5";
export type ConstructionType = "1" | "2" | "3" | "4";
export type Category = "fire" | "access" | "space" | "sanitation" | "services";
export type Severity = "mandatory" | "recommended";
export type Status = "pass" | "fail" | "warning" | "not_applicable" | "needs_input" | "manual_review";

export type ExitKind = "door" | "stair" | "horizontal";

export type ExitPoint = {
  id: string;
  x: number;
  y: number;
  width: number;
  kind: ExitKind;
  swing: "out" | "in" | "slide";
  side?: DoorSide;
  assumed?: boolean;
};

export type CoreKind = "stair" | "lift" | "shaft" | "column" | "core";

export type CoreArea = Rect & { id: string; kind: CoreKind };

export type BuildingContext = {
  jurisdiction: string;
  occupancy: Occupancy;
  construction: ConstructionType;
  buildingHeight?: number;
  floorLevel?: number;
  sprinklered?: boolean;
  airConditioned: boolean;
  ceilingHeight?: number;
  /** Sanitary fixtures are supplied by the base building core. */
  sharedToilets: boolean;
  /** Tenant staircase count. Empty means count stair cores and stair exits from the layout. */
  staircases?: number;
  /** Client headcount used for the tenant staircase check. */
  headcount?: number;
  /** Confirmed counts of existing fixtures. EWC is a European water closet. */
  fixtures?: { wc?: number; ewc?: number; basins?: number; accessible?: number };
  /** Counts read from the labels of the uploaded drawing. */
  drawn?: { wc?: number; ewc?: number; basins?: number; accessible?: number; stairs?: number };
  /** Percentage of women in the headcount, used for sanitary fixtures. */
  femaleShare?: number;
  exits: ExitPoint[];
  core: CoreArea[];
};

export type InputKey = "buildingHeight" | "floorLevel" | "sprinklered" | "ceilingHeight" | "exits" | "staircases" | "fixtures";

export type Condition = {
  occupancy?: Occupancy[];
  construction?: ConstructionType[];
  sprinklered?: boolean;
  airConditioned?: boolean;
  sharedToilets?: boolean;
  minArea?: number;
  maxArea?: number;
  minHeight?: number;
  maxHeight?: number;
  minFloor?: number;
  maxFloor?: number;
  minOccupants?: number;
  any?: Condition[];
};

export type Limit = {
  op: ">=" | "<=" | "==";
  unit: string;
  value?: number;
  table?: { by: "occupancy" | "construction"; values: Record<string, number>; default?: number };
  /** Limit scales with a measured quantity, for example exit width per occupant. */
  per?: { of: "occupants" | "area"; factor: number; min?: number; ceil?: boolean };
  modifiers?: Array<{ when: Condition; multiply?: number; set?: number }>;
};

export type Source = { code: string; clause: string; url?: string };

export type ComplianceRule = {
  topic: string;
  title: string;
  summary: string;
  category: Category;
  severity: Severity;
  source: Source;
  appliesWhen?: Condition;
  requires?: InputKey[];
  measure: string;
  limit?: Limit;
  params?: Record<string, number | string | boolean>;
  merge?: "stricter" | "override";
  suggestion?: string;
};

export type Jurisdiction = { country: string; state?: string; city?: string };

export type RulePack = {
  id: string;
  name: string;
  version: string;
  jurisdiction: Jurisdiction;
  aliases?: string[];
  extends?: string;
  effectiveFrom: string;
  status: "draft" | "published" | "retired";
  reviewedBy?: string;
  rules: ComplianceRule[];
};

export type ResolvedRule = ComplianceRule & {
  packId: string;
  packVersion: string;
  /** Other packs that contributed a rule for the same topic. */
  alsoCited: Source[];
};

export type RuleSet = {
  jurisdiction: string;
  name: string;
  packs: Array<{ id: string; name: string; version: string }>;
  rules: ResolvedRule[];
};

export type Highlight =
  | { kind: "rect"; rect: Rect }
  | { kind: "path"; points: Array<[number, number]> }
  | { kind: "point"; x: number; y: number; r?: number };

/** Where an open guideline on a drawn building comes from. */
export type Cause = "building" | "layout" | "missing";

export type RuleResult = {
  topic: string;
  title: string;
  category: Category;
  severity: Severity;
  status: Status;
  source: Source;
  alsoCited: Source[];
  measured?: number;
  required?: number;
  op?: Limit["op"];
  unit?: string;
  entityIds: string[];
  geometry: Highlight[];
  missingInputs: InputKey[];
  message: string;
  suggestion?: string;
  assumed?: boolean;
  /** Set for open guidelines on a building read from a drawing. */
  cause?: Cause;
  /** The cause in plain words. */
  reason?: string;
};

export type ComplianceReport = {
  jurisdiction: string;
  name: string;
  packs: RuleSet["packs"];
  occupants: number;
  assumedExits: boolean;
  counts: Record<Status, number>;
  results: RuleResult[];
};
