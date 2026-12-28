import type { Facts } from "../facts";
import type { ComplianceRule, Highlight, InputKey, Status } from "../types";

export type Measurement = {
  value?: number;
  required?: number;
  status?: Status;
  entityIds?: string[];
  geometry?: Highlight[];
  missingInputs?: InputKey[];
  message?: string;
  assumed?: boolean;
};

export type Measure = (facts: Facts, rule: ComplianceRule, required: number) => Measurement;

export const round2 = (value: number) => Math.round(value * 100) / 100;

export function param(rule: ComplianceRule, key: string, fallback: number) {
  const value = rule.params?.[key];
  return typeof value === "number" ? value : fallback;
}
