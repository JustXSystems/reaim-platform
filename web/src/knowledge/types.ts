export type KnowledgeValue = number | boolean | string | string[] | number[];

export type KnowledgeParamType = "number" | "integer" | "boolean" | "choice" | "text" | "list" | "numbers";

export type KnowledgeParameter = {
  key: string;
  label: string;
  type: KnowledgeParamType;
  unit: string;
  min?: number | null;
  max?: number | null;
  step?: number | null;
  options?: string[] | null;
  rationale: string;
  value: KnowledgeValue;
  default?: KnowledgeValue;
  refined?: boolean;
  updated_at?: string;
};

export type KnowledgeEntry = {
  key: string;
  name: string;
  summary: string;
  group?: string;
  parameters: KnowledgeParameter[];
};

export type KnowledgeDomain = {
  key: string;
  name: string;
  summary: string;
  entries: KnowledgeEntry[];
};

export type KnowledgeBase = {
  revision?: number;
  domains: KnowledgeDomain[];
};

export type KnowledgeChange = {
  domain: string;
  entry: string;
  key: string;
  value: KnowledgeValue;
};

export type KnowledgeRevision = {
  id: number;
  note: string;
  created_at: string;
  changes: Array<{ domain: string; entry: string; key: string; label: string; from: KnowledgeValue; to: KnowledgeValue }>;
};

export type DomainKey = "facilities" | "allocation" | "dimensions" | "clearance" | "adjacency" | "zoning" | "design_map" | "cost";

export type KnowledgeValues = Record<string, Record<string, Record<string, KnowledgeValue>>>;
